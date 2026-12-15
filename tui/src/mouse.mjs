// Kitty/xterm SGR mouse protocol (1006). Only bounded, validated cell events.
export class SgrMouseDecoder {
  constructor() { this.pending=''; }
  feed(chunk) {
    this.pending += chunk.toString('utf8');
    const events=[];
    while(this.pending.length) {
      const start=this.pending.indexOf('\x1b[<');
      if(start<0) {
        this.pending=this.pending.slice(-2);
        break;
      }
      if(start>0) this.pending=this.pending.slice(start);
      const match=/^\x1b\[<(\d{1,5});(\d{1,5});(\d{1,5})([Mm])/.exec(this.pending);
      if(!match) {
        if(this.pending.length>40 || /^\x1b\[<[^\d;]/.test(this.pending)) this.pending=this.pending.slice(3);
        break;
      }
      this.pending=this.pending.slice(match[0].length);
      const code=Number(match[1]),x=Number(match[2])-1,y=Number(match[3])-1;
      if(x<0||y<0||x>65534||y>65534)continue;
      const wheel=(code&64)!==0, motion=(code&32)!==0;
      events.push({x,y,code,button:code&3,shift:!!(code&4),ctrl:!!(code&16),
        type:wheel?'wheel':match[4]==='m'?'up':motion?'drag':'down',
        delta:wheel?((code&1)?1:-1):0});
    }
    return events;
  }
}
export function geometry(width,height,showSidebar=true,override=null) {
  const w=Math.max(40,width||100),h=Math.max(14,height||28),activity=6;
  const sidebar=showSidebar?Math.min(w-activity-12,override??Math.min(38,Math.max(20,Math.floor(w*.24)))):0;
  return {w,h,activity,sidebar,editorStart:activity+sidebar+1,rows:Math.max(1,h-5)};
}
export function tabHit(documents, x) {
  let offset=2; // The tabs row has a two-cell left margin.
  for(let i=0;i<documents.length;i++) {
    const doc=documents[i];
    const label='▱ '+(doc.buffer.dirty?'● ':'')+doc.name.split('/').at(-1)+' ×';
    const end=offset+[...label].length;
    if(x>=offset&&x<end)return {index:i,close:x===end-1};
    offset=end+2;
  }
  return null;
}
