import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { isAbsolute } from 'node:path';

// A minimal bounded text-cell terminal screen. Script's PTY handles line
// discipline, job control and shell input; this class handles display output.
export class TerminalScreen {
  constructor(columns=80,rows=24) {
    this.columns=Math.max(8,Math.min(500,Math.floor(columns)));
    this.rows=Math.max(2,Math.min(250,Math.floor(rows)));
    this.lines=Array.from({length:this.rows},()=>[]);
    this.x=0;this.y=0;this.state='normal';this.params='';
    this.decoder=new StringDecoder('utf8');
  }
  resize(columns,rows) {
    const w=Math.max(8,Math.min(500,Math.floor(columns))),h=Math.max(2,Math.min(250,Math.floor(rows)));
    this.lines=this.lines.slice(-h).map(line=>line.slice(0,w));
    while(this.lines.length<h)this.lines.push([]);
    this.columns=w;this.rows=h;
    this.x=Math.min(this.x,w-1);this.y=Math.min(this.y,h-1);
  }
  move(row,col) {
    this.y=Math.max(0,Math.min(this.rows-1,row));
    this.x=Math.max(0,Math.min(this.columns-1,col));
  }
  newline() {this.y++;if(this.y>=this.rows){this.lines.shift();this.lines.push([]);this.y=this.rows-1;}}
  put(ch) {
    if(this.x>=this.columns){this.x=0;this.newline();}
    if(this.y<0||this.y>=this.rows)return;
    this.lines[this.y][this.x]=ch;this.x++;
  }
  csi(final) {
    const args=this.params.replace(/^[?><!]/,'').split(';').map(s=>Number(s)||0);
    const count=Math.max(1,args[0]||1);
    switch(final) {
      case 'A':this.y=Math.max(0,this.y-count);break;
      case 'B':this.y=Math.min(this.rows-1,this.y+count);break;
      case 'C':this.x=Math.min(this.columns-1,this.x+count);break;
      case 'D':this.x=Math.max(0,this.x-count);break;
      case 'E':this.y=Math.min(this.rows-1,this.y+count);this.x=0;break;
      case 'F':this.y=Math.max(0,this.y-count);this.x=0;break;
      case 'G':this.x=Math.max(0,Math.min(this.columns-1,(args[0]||1)-1));break;
      case 'H':case 'f':this.move((args[0]||1)-1,(args[1]||1)-1);break;
      case 'K':
        if(args[0]===2)this.lines[this.y]=[];
        else if(args[0]===1){for(let i=0;i<=this.x;i++)this.lines[this.y][i]=' ';}
        else this.lines[this.y].length=Math.min(this.lines[this.y].length,this.x);
        break;
      case 'J':
        if(args[0]===2){this.lines=Array.from({length:this.rows},()=>[]);this.x=0;this.y=0;}
        else if(args[0]===0){
          this.lines[this.y].length=Math.min(this.lines[this.y].length,this.x);
          for(let y=this.y+1;y<this.rows;y++)this.lines[y]=[];
        }
        break;
      // 'm': SGR styling is currently removed, but output text is preserved.
    }
  }
  write(chunk) {
    const text=this.decoder.write(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));
    for(const ch of text){
      if(this.state==='escape'){
        if(ch==='['){this.params='';this.state='csi';}
        else if(ch===']'||ch==='P'||ch==='_'){this.state='string';}
        else{this.state='normal';}
        continue;
      }
      if(this.state==='csi'){
        if(ch>='@'&&ch<='~'){this.csi(ch);this.state='normal';}
        else if(this.params.length<96)this.params+=ch;
        else this.state='normal';
        continue;
      }
      if(this.state==='string'){
        if(ch==='\x07')this.state='normal';
        else if(ch==='\x1b')this.state='string-esc';
        continue;
      }
      if(this.state==='string-esc'){this.state=ch==='\\'?'normal':'string';continue;}
      if(ch==='\x1b'){this.state='escape';continue;}
      if(ch==='\r'){this.x=0;continue;}
      if(ch==='\n'){this.newline();continue;}
      if(ch==='\b'){this.x=Math.max(0,this.x-1);continue;}
      if(ch==='\t'){this.x=Math.min(this.columns-1,(Math.floor(this.x/8)+1)*8);continue;}
      if(ch>=' '&&ch!=='\x7f')this.put(ch);
    }
  }
  render(){return this.lines.map(row=>row.map(ch=>ch??' ').join('').replace(/\s+$/,''));}
  text(){return this.render().join('\n');}
}

const isShellPath=s=>typeof s==='string'&&isAbsolute(s)&&/^[A-Za-z0-9_./-]+$/.test(s);

// Linux util-linux script provides a REAL PTY. It is not a fake shell over
// ordinary pipes and requires no Electron, browser, or native npm addon.
export class TerminalSession extends EventEmitter {
  constructor({root,columns=80,rows=24,shell=process.env.SHELL}={}) {
    super();
    this.root=root;this.screen=new TerminalScreen(columns,rows);
    this.shell=isShellPath(shell)?shell:'/bin/sh';
    this.child=null;this.alive=false;this.closed=false;
  }
  start(){
    if(this.child)throw new Error('Terminal already started');
    const command=this.shell+' -i';
    const child=spawn('script',['-q','-e','-f','-c',command,'/dev/null'],{
      cwd:this.root,stdio:['pipe','pipe','pipe'],
      env:{...process.env,TERM:'xterm-256color',COLUMNS:String(this.screen.columns),
        LINES:String(this.screen.rows)}
    });
    this.child=child;this.alive=true;this.lastError='';
    child.stdout.on('data',chunk=>{this.screen.write(chunk);this.emit('data',chunk);});
    child.stderr.on('data',chunk=>{this.lastError=(this.lastError+String(chunk)).slice(-2048);});
    child.once('error',error=>{this.lastError=error.message;this.alive=false;this.emit('failure',error);});
    child.once('exit',(code,signal)=>{this.alive=false;this.emit('exit',code,signal);});
    child.stdin.on('error',()=>{});
    return this;
  }
  write(chunk){if(!this.alive||this.closed||!this.child?.stdin.writable)return false;return this.child.stdin.write(chunk);}
  resize(columns,rows){this.screen.resize(columns,rows);this.emit('resize',columns,rows);}
  close(){
    if(this.closed)return;
    this.closed=true;this.alive=false;
    if(this.child){
      this.child.stdin.end();
      this.child.kill('SIGTERM');
    }
  }
}
