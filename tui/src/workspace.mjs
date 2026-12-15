import { readdir, readFile, writeFile, stat, realpath } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { DocumentBuffer } from './buffer.mjs';

const SKIP = new Set(['.git', 'node_modules', '.venv', 'venv', 'dist', 'build', '__pycache__', '.cache']);
const LIMIT_FILES = 2000;
const LIMIT_RESULTS = 100;
const MAX_SEARCH_BYTES = 1024 * 1024;
const MAX_EDIT_BYTES = 4 * 1024 * 1024;

export class LocalWorkspace {
  constructor(root) { this.root = resolve(root); this.opened = null; this.documents = []; }
  resolveWithin(path) {
    const full = resolve(this.root, path);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error('File is outside workspace');
    }
    return full;
  }
  async list(folder = '.') {
    const path = this.resolveWithin(folder);
    const physical = await realpath(path);
    if (physical !== this.root && !physical.startsWith(this.root + sep)) {
      throw new Error('Symlink leaves workspace');
    }
    const entries = await readdir(physical, { withFileTypes: true });
    return entries.filter(e => !e.name.startsWith('.') && !e.isSymbolicLink())
      .sort((a,b) => Number(b.isDirectory())-Number(a.isDirectory()) || a.name.localeCompare(b.name));
  }
  async open(file, line = 1) {
    const path = this.resolveWithin(file);
    const physical = await realpath(path);
    if (physical !== this.root && !physical.startsWith(this.root + sep)) {
      throw new Error('Symlink leaves workspace');
    }
    const info = await stat(physical);
    if (!info.isFile() || info.size > MAX_EDIT_BYTES) throw new Error('File unavailable or too large');
    const data = await readFile(physical);
    if (data.includes(0)) throw new Error('Binary files cannot be edited');
    let document = this.documents.find(doc => doc.path === physical);
    if (!document) {
      document = { path: physical, name: relative(this.root, physical),
        buffer: new DocumentBuffer(data.toString('utf8')) };
      this.documents.push(document);
    }
    this.opened = document;
    this.opened.buffer.setCursor(Math.max(0, line-1), this.opened.buffer.column);
    return this.opened;
  }
  activate(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.documents.length) return false;
    this.opened = this.documents[index];
    return true;
  }
  cycleTab(delta = 1) {
    if (!this.documents.length) return false;
    const index = this.documents.indexOf(this.opened);
    return this.activate((index + delta + this.documents.length) % this.documents.length);
  }
  closeTab(index = this.documents.indexOf(this.opened)) {
    if (index < 0 || index >= this.documents.length) return false;
    const [closed] = this.documents.splice(index, 1);
    // Do not silently discard unsaved modifications.
    if (closed.buffer.dirty) {
      this.documents.splice(index, 0, closed);
      throw new Error('Save changes before closing this tab');
    }
    closed.buffer.dispose();
    this.opened = this.documents[Math.min(index, this.documents.length - 1)] || null;
    return true;
  }
  dispose() {
    for (const doc of this.documents) doc.buffer.dispose();
    this.documents = [];
    this.opened = null;
  }
  async save() {
    if (!this.opened) return false;
    await writeFile(this.opened.path, this.opened.buffer.text, 'utf8');
    this.opened.buffer.dirty = false;
    return true;
  }
  async search(query, { maxFiles = LIMIT_FILES, maxResults = LIMIT_RESULTS } = {}) {
    const needle = String(query).trim().toLocaleLowerCase();
    if (!needle) return [];
    const queue = ['.'], matches = [];
    let scanned = 0;
    while (queue.length && scanned < maxFiles && matches.length < maxResults) {
      const current = queue.shift();
      for (const entry of await this.list(current)) {
        const path = current === '.' ? entry.name : current + '/' + entry.name;
        if (entry.isDirectory()) {
          if (!SKIP.has(entry.name)) queue.push(path);
          continue;
        }
        if (!entry.isFile() || ++scanned > maxFiles) break;
        const full = this.resolveWithin(path);
        const info = await stat(full);
        if (info.size > MAX_SEARCH_BYTES) continue;
        const bytes = await readFile(full);
        if (bytes.includes(0)) continue;
        const lines = bytes.toString('utf8').split(/\r?\n/);
        for (let i=0;i<lines.length && matches.length<maxResults;i++) {
          const index = lines[i].toLocaleLowerCase().indexOf(needle);
          if (index >= 0) matches.push({ path, line: i+1, column: index+1, preview: lines[i].trim().slice(0,160) });
        }
        if (matches.length >= maxResults) break;
      }
    }
    return matches;
  }
  async replaceMatches(query, replacement, paths = null) {
    const matches = await this.search(query, {maxResults: 10000});
    const selected = paths ? new Set(paths) : null;
    const groups = new Map();
    for (const match of matches) {
      if (selected && !selected.has(match.path)) continue;
      groups.set(match.path, (groups.get(match.path) || 0) + 1);
    }
    const needle = String(query);
    if (!needle.trim()) return {files:0,replacements:0};
    let replacements=0,files=0;
    for (const file of groups.keys()) {
      const full=this.resolveWithin(file);
      const physical=await realpath(full);
      if (physical!==this.root && !physical.startsWith(this.root+sep)) throw new Error('Symlink leaves workspace');
      const opened=this.documents.find(doc=>doc.path===physical);
      if(opened?.buffer.dirty) throw new Error('Save edited files before replacing: '+file);
      const source=await readFile(physical,'utf8');
      const escaped=needle.split('').map(ch => /[.*+?^${}()|\[\]\\]/.test(ch) ? '\\'+ch : ch).join('');
      const pattern=new RegExp(escaped,'gi');
      let count=0;
      const changed=source.replace(pattern,()=>{count++;return String(replacement);});
      if(!count)continue;
      await writeFile(physical,changed,'utf8');
      if(opened) {
        const {row,column}=opened.buffer;
        opened.buffer.dispose();
        opened.buffer=new DocumentBuffer(changed);
        opened.buffer.setCursor(row,column);
      }
      replacements+=count;files++;
    }
    return {files,replacements};
  }
  async gitCommand(args) {
    return new Promise((resolveCommand, rejectCommand) => {
      const child=spawn('git',args,{cwd:this.root,stdio:['ignore','pipe','pipe']});
      const out=[],errs=[];
      let size=0,settled=false;
      const fail=error=>{if(settled)return;settled=true;rejectCommand(error);};
      const consume=target=>chunk=>{
        size+=chunk.length;
        if(size>1024*1024){child.kill();fail(new Error('Git output exceeds 1 MiB'));return;}
        target.push(chunk);
      };
      child.stdout.on('data',consume(out));child.stderr.on('data',consume(errs));
      child.once('error',fail);
      child.once('close',code=>{
        if(settled)return;
        settled=true;
        const err=Buffer.concat(errs).toString('utf8').trim();
        if(code!==0)rejectCommand(new Error(err||'Git operation failed'));
        else resolveCommand(Buffer.concat(out).toString('utf8'));
      });
    });
  }
  gitFile(file) {
    if(typeof file!=='string'||!file.trim()||file.includes(String.fromCharCode(0)))throw new Error('Invalid Git file');
    const full=this.resolveWithin(file);
    const rel=relative(this.root,full);
    if(!rel||rel.startsWith('..'))throw new Error('Git file must be inside workspace');
    return rel;
  }
  async gitStatus() {
    try{return (await this.gitCommand(['status','--short','--branch']))||'Clean working tree';}
    catch{return 'Source Control unavailable: this workspace is not a Git repository or Git failed';}
  }
  async gitStage(file) {return this.gitCommand(['add','--',this.gitFile(file)]);}
  async gitUnstage(file) {return this.gitCommand(['reset','-q','--',this.gitFile(file)]);}
  async gitDiff(file) {
    const path=this.gitFile(file);
    const [unstaged,staged]=await Promise.all([
      this.gitCommand(['diff','--',path]),this.gitCommand(['diff','--cached','--',path])
    ]);
    return [unstaged,staged].filter(Boolean).join('\n')||
      'No diff available for '+path+' (untracked files must be staged first)';
  }
}
