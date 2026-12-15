// Raw stdin/stdout retained by the parent TUI Platform suspend() handshake.
import { emitKeypressEvents } from 'node:readline';
import { LocalWorkspace } from './workspace.mjs';

const CLEAR = '\x1b[2J\x1b[H';
const HIDE = '\x1b[?25l';
const SHOW = '\x1b[?25h';
const RESTORE = '\x1b[0m';
const BG = '\x1b[48;2;16;21;28m';
const PANEL = '\x1b[48;2;23;29;37m';
const TEAL = '\x1b[38;2;94;234;212m';
const DIM = '\x1b[38;2;160;170;184m';
const WHITE = '\x1b[38;2;229;231;235m';

const clip = (value, n) => [...String(value)].slice(0, Math.max(0, n)).join('');
const paint = (text, width) => clip(text, width).padEnd(width);
const safe = (value) => String(value).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');

// Compare the previous painted terminal rows, not editor strings. Only
// changed rows are transmitted through Kitty's PTY on a keystroke.
export function changedFrameRows(previous, next, reset = false) {
  const changed = [];
  for (let i = 0; i < next.length; i++) {
    if (reset || previous?.[i] !== next[i]) changed.push(i);
  }
  return changed;
}

export class TerminalWorkbench {
  constructor(workspace) {
    this.workspace = new LocalWorkspace(workspace);
    this.focus = 'editor';
    this.panel = 'explorer';
    this.files = [];
    this.selected = 0;
    this.status = 'Ready · Ctrl+O Open · Ctrl+S Save · Ctrl+G Git · Ctrl+Q Back';
    this.closed = false;
    this.pending = null;
    this.scrollRow = 0;
    this.previousFrame = [];
    this.previousSize = '';
  }
  async run() {
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdout.write('\x1b[?1049h' + HIDE);
    try {
      await this.refreshFiles();
      this.repaint();
      this.handle = (_, key) => { void this.keypress(key); };
      process.stdin.on('keypress', this.handle);
      this.resize = () => this.repaint();
      process.stdout.on('resize', this.resize);
    } catch (error) {
      this.close();
      throw error;
    }
  }
  async refreshFiles() {
    this.files = await this.workspace.list();
    this.selected = Math.min(this.selected, Math.max(0, this.files.length - 1));
  }
  async keypress(key) {
    if (this.closed || !key) return;
    try {
      if (key.ctrl && key.name === 'q') return this.close();
      if (key.ctrl && key.name === 's') {
        await this.workspace.save(); this.status='Saved'; return this.repaint();
      }
      if (key.ctrl && key.name === 'r') {
        await this.refreshFiles(); this.status='Explorer refreshed'; return this.repaint();
      }
      if (key.ctrl && key.name === 'g') {
        this.panel = 'git'; this.status = (await this.workspace.gitStatus()).split('\n').slice(0, 3).join('  ·  ');
        return this.repaint();
      }
      if (key.ctrl && key.name === 'e') { this.panel = 'explorer'; return this.repaint(); }
      if (key.ctrl && key.name === 'o') { this.focus = 'explorer'; this.panel='explorer'; return this.repaint(); }
      if (key.name === 'escape') { this.focus = 'editor'; return this.repaint(); }
      if (this.focus === 'explorer') {
        if (key.name === 'up') this.selected = Math.max(0, this.selected - 1);
        if (key.name === 'down') this.selected = Math.min(this.files.length-1, this.selected+1);
        if (key.name === 'return') {
          const entry = this.files[this.selected];
          if (entry?.isFile()) {
            await this.workspace.open(entry.name); this.focus='editor';
          } else if(entry) this.status='Directory navigation follows in a later milestone';
        }
      } else if (this.workspace.opened) {
        const b=this.workspace.opened.buffer;
        if(key.name==='up') b.move(-1,0);
        else if(key.name==='down') b.move(1,0);
        else if(key.name==='left') b.move(0,-1);
        else if(key.name==='right') b.move(0,1);
        else if(key.name==='home') b.setCursor(b.row,0);
        else if(key.name==='end') b.setCursor(b.row,b.line(b.row).length);
        else if(key.name==='backspace') b.backspace();
        else if(key.name==='delete') b.del();
        else if(key.name==='return') b.newline();
        else if(key.name==='tab') b.insert('    ');
        else if(!key.ctrl&&!key.meta&&key.sequence&&key.sequence.length===1&&key.sequence>=' ') b.insert(key.sequence);
      }
    } catch(error) { this.status='Error: '+safe(error.message); }
    this.repaint();
  }
  repaint() {
    if (this.closed) return;
    const w=Math.max(40, process.stdout.columns||100);
    const h=Math.max(14, process.stdout.rows||28);
    const sidebar=Math.min(32,Math.max(20,Math.floor(w*.24)));
    const main=w-sidebar-3;
    const opened=this.workspace.opened;
    const lines=[];
    if (opened) {
      const visible=Math.max(1,h-4);
      this.scrollRow=Math.max(0, Math.min(this.scrollRow, opened.buffer.row));
      if (opened.buffer.row >= this.scrollRow + visible) {
        this.scrollRow=opened.buffer.row-visible+1;
      }
    } else this.scrollRow=0;
    lines.push(PANEL+TEAL+paint('  VS CODE  /  TERMINAL WORKBENCH',w)+RESTORE);
    lines.push(PANEL+WHITE+paint('  Explorer  │  Search  │  Source Control  │  Extensions',w)+RESTORE);
    for(let i=0;i<h-4;i++){
      const item=this.files[i];
      const label=item?(item.isDirectory()?'▸ ':'  ')+safe(item.name):'';
      const left=paint((i===this.selected?'› ':'  ')+label,sidebar);
      const source=opened?.buffer.line(i+this.scrollRow)??'';
      const lineno=opened?String(i+1+this.scrollRow).padStart(4)+' │ ':'      ';
      const right=paint(lineno+safe(source),main);
      lines.push(PANEL+(i===this.selected?TEAL:DIM)+left+RESTORE+BG+WHITE+'│ '+right+RESTORE);
    }
    lines.push(PANEL+TEAL+paint('  '+(opened?(opened.buffer.dirty?'● ':'')+opened.name:'Welcome to VS Code TUI'),w)+RESTORE);
    lines.push(PANEL+DIM+paint('  '+safe(this.status),w)+RESTORE);
    const dimensions = `${w}x${h}`;
    const reset = dimensions !== this.previousSize;
    const updated = changedFrameRows(this.previousFrame, lines, reset);
    if (reset) process.stdout.write(CLEAR);
    if (updated.length) {
      // Address terminal rows explicitly instead of repainting the entire
      // workspace. Only the changed lines cross the PTY.
      process.stdout.write(
        HIDE + updated.map(i => `\x1b[${i + 1};1H${lines[i]}`).join('')
      );
    }
    this.previousFrame = lines;
    this.previousSize = dimensions;
    if(opened&&this.focus==='editor'){
      const b=opened.buffer;
      const row=Math.min(h-5,Math.max(0,b.row-this.scrollRow));
      const col=Math.min(main-1,sidebar+3+6+b.column);
      process.stdout.write(`\x1b[${row+3};${col+1}H`+SHOW);
    }else process.stdout.write(HIDE);
  }
  close() {
    if(this.closed)return;
    this.closed=true;
    if(this.handle)process.stdin.off('keypress',this.handle);
    if(this.resize)process.stdout.off('resize',this.resize);
    if(process.stdin.isTTY)process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write(RESTORE+SHOW+'\x1b[?1049l');
  }
}
