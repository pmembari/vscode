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
  constructor(root) { this.root = resolve(root); this.opened = null; }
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
    // Preserve the existing buffer when selecting the same open document.
    if (this.opened?.path !== physical) {
      this.opened?.buffer.dispose();
      this.opened = { path: physical, name: relative(this.root, physical), buffer: new DocumentBuffer(data.toString('utf8')) };
    }
    this.opened.buffer.setCursor(Math.max(0, line-1), 0);
    return this.opened;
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
  async gitStatus() {
    return new Promise(resolveStatus => {
      const child = spawn('git', ['status','--short','--branch'], {
        cwd: this.root, stdio: ['ignore','pipe','ignore'] });
      const chunks = [];
      child.stdout.on('data', data => chunks.push(data));
      child.once('error', () => resolveStatus('Git unavailable'));
      child.once('close', () => resolveStatus(Buffer.concat(chunks).toString('utf8') || 'Clean working tree'));
    });
  }
}
