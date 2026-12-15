import { StringDecoder } from 'node:string_decoder';
import { SgrMouseDecoder } from './mouse.mjs';

// The ONLY reader of raw stdin. Never attach readline to stdin: readline
// otherwise converts the tail of SGR mouse replies into ordinary key presses.
export class TerminalInputRouter {
  constructor({onKeyboard=()=>{},onMouse=()=>{},onPaste=()=>{}}={}) {
    this.onKeyboard=onKeyboard;this.onMouse=onMouse;this.onPaste=onPaste;
    this.decoder=new StringDecoder('utf8');
    this.pending='';this.pasting=false;this.escapeTimer=null;
    this.mouseDecoder=new SgrMouseDecoder();
  }
  emitKeyboard(text) {if(text)this.onKeyboard(text);}
  feed(chunk) {
    this.pending+=this.decoder.write(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));
    this.drain();
  }
  flushEscape() {
    if(this.pending==='\x1b') {
      this.pending='';
      this.emitKeyboard('\x1b');
    }
  }
  drain() {
    if(this.escapeTimer){clearTimeout(this.escapeTimer);this.escapeTimer=null;}
    while(this.pending.length){
      if(this.pasting){
        const end=this.pending.indexOf('\x1b[201~');
        if(end>=0){this.onPaste(this.pending.slice(0,end));this.pending=this.pending.slice(end+6);this.pasting=false;continue;}
        // Preserve the tail in case the closing delimiter is split across chunks.
        const count=Math.max(0,this.pending.length-5);
        if(count){this.onPaste(this.pending.slice(0,count));this.pending=this.pending.slice(count);}
        break;
      }
      const first=this.pending.indexOf('\x1b');
      if(first!==0){
        const normal=first<0?this.pending:this.pending.slice(0,first);
        this.pending=this.pending.slice(normal.length);
        this.emitKeyboard(normal);
        continue;
      }
      if(this.pending.length===1){
        this.escapeTimer=setTimeout(()=>{this.escapeTimer=null;this.flushEscape();},35);
        this.escapeTimer.unref?.();
        break;
      }
      if(this.pending.startsWith('\x1b[<')){
        const match=/^\x1b\[<(\d{1,5});(\d{1,5});(\d{1,5})([Mm])/.exec(this.pending);
        if(match){
          this.pending=this.pending.slice(match[0].length);
          for(const event of this.mouseDecoder.feed(match[0]))this.onMouse(event);
          continue;
        }
        // Keep incomplete SGR sequences, but never leak malformed ones to keys.
        const done=/^\x1b\[<[^\x1b]*?([A-Za-z~])/.exec(this.pending);
        if(done){this.pending=this.pending.slice(done[0].length);continue;}
        if(this.pending.length>80){this.pending=this.pending.slice(3);continue;}
        break;
      }
      if(this.pending.startsWith('\x1b_G')||this.pending.startsWith('\x1bP')||
         this.pending.startsWith('\x1b]')||this.pending.startsWith('\x1b^')){
        const terminator=this.pending.indexOf('\x1b\\',2);
        const bell=this.pending[1]===']'?this.pending.indexOf('\x07',2):-1;
        const end=terminator>=0&&bell>=0?Math.min(terminator,bell):Math.max(terminator,bell);
        if(end<0){
          if(this.pending.length>8192)this.pending='';
          break;
        }
        this.pending=this.pending.slice(end+(end===bell?1:2));continue;
      }
      if(this.pending.startsWith('\x1b[')){
        const complete=/^\x1b\[([0-9;:?><]*)([@-~])/.exec(this.pending);
        if(!complete){
          if(this.pending.length>96){this.pending=this.pending.slice(2);continue;}
          break;
        }
        this.pending=this.pending.slice(complete[0].length);
        if(complete[0]==='\x1b[200~'){this.pasting=true;continue;}
        if(complete[0]==='\x1b[201~')continue;
        // Only actual keyboard sequences reach readline. CPR, DA, color, and
        // unsupported terminal replies are deliberately ignored.
        if(/^(?:[ABCDHFZ]|[1-8]~|(?:1;[2-8])?[ABCDHF])$/.test(complete[1]+complete[2]))
          this.emitKeyboard(complete[0]);
        continue;
      }
      // Alt+key or ESC alone; do not strip normal keyboard modifiers.
      const char=this.pending[1];
      if(char==='\x1b'){this.pending=this.pending.slice(1);this.emitKeyboard('\x1b');continue;}
      this.pending=this.pending.slice(0,0)+this.pending.slice(2);
      this.emitKeyboard('\x1b'+char);
    }
  }
  close(){
    if(this.escapeTimer){clearTimeout(this.escapeTimer);this.escapeTimer=null;}
    this.pending='';this.decoder.end();
  }
}
