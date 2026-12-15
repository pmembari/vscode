import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { basename, resolve, sep } from 'node:path';
import { realpath } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { DocumentBuffer } from './buffer.mjs';

export class LocalWorkspace {
  constructor(root) { this.root = resolve(root); this.opened = null; }
  resolveWithin(path) {
    const full = resolve(this.root, path);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error('File is outside workspace');
    }
    return full;
  }
  async list() {
    const entries = await readdir(this.root, { withFileTypes: true });
    return entries.filter(e => !e.name.startsWith('.')).sort((a,b) =>
      Number(b.isDirectory())-Number(a.isDirectory()) || a.name.localeCompare(b.name));
  }
  async open(file) {
    const path = this.resolveWithin(file);
    const physical = await realpath(path);
    if (physical !== this.root && !physical.startsWith(this.root + sep)) {
      throw new Error('Symlink leaves workspace');
    }
    const info = await stat(physical);
    if (!info.isFile() || info.size > 4 * 1024 * 1024) throw new Error('File unavailable or too large');
    const data = await readFile(physical);
    if (data.includes(0)) throw new Error('Binary files cannot be edited');
    const buffer = new DocumentBuffer(data.toString('utf8'));
    this.opened = { path: physical, name: basename(physical), buffer };
    return this.opened;
  }
  async save() {
    if (!this.opened) return false;
    await writeFile(this.opened.path, this.opened.buffer.text, 'utf8');
    this.opened.buffer.dirty = false;
    return true;
  }
  async gitStatus() {
    return new Promise(resolve => {
      const child = spawn('git', ['status','--short','--branch'], {
        cwd: this.root, stdio: ['ignore','pipe','ignore'] });
      const chunks = [];
      child.stdout.on('data', data => chunks.push(data));
      child.once('error', () => resolve('Git unavailable'));
      child.once('close', () => resolve(Buffer.concat(chunks).toString('utf8') || 'Clean working tree'));
    });
  }
}
