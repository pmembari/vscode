import { KITTY_CODICONS } from '../generated/kitty-codicons.mjs';
import { ACTIVITY_VIEWS, activityViewAt, activityGlyphAt } from './activity-views.mjs';

export const isKittyGraphics = (env=process.env, stdout=process.stdout) =>
  Boolean(stdout.isTTY && env.VSCODE_TUI_GRAPHICS!=='0' &&
    (env.KITTY_WINDOW_ID || String(env.TERM||'').includes('kitty')));

export function kittyImage(pngBase64, id, cells=4, rows=2) {
  // Native Kitty Graphics Protocol, PNG payload, direct transmission/display.
  // C=1 preserves the cursor; q=2 suppresses success responses in stdin.
  const chunks=pngBase64.match(/.{1,4096}/g) || [];
  return chunks.map((data,i) => {
    const first=i===0;
    const more=i<chunks.length-1 ? 1:0;
    return '\x1b_G'+(first ? 'a=T,f=100,t=d,C=1,q=2,i='+id+',c='+cells+',r='+rows+',m='+more
                                 : 'm='+more)+';'+data+'\x1b\\';
  }).join('');
}
export function activityImages(height, activeId, {enabled=true}={}) {
  if(!enabled)return '';
  let output='\x1b7\x1b_Ga=d,d=A,q=2;\x1b\\'; // remove prior placements in alternate screen
  for(let row=3;row<height-2;row++) {
    const view=activityViewAt(row,height);
    if(!view||activityGlyphAt(row,height)!==view.fallback)continue;
    const tone=view.id===activeId?'active':view.available?'normal':'disabled';
    const png=KITTY_CODICONS[view.codicon]?.[tone];
    if(!png) continue;
    const top=Math.max(4,row);
    const id=5000+ACTIVITY_VIEWS.indexOf(view)*3+({active:0,normal:1,disabled:2}[tone]);
    output+='\x1b['+top+';2H'+kittyImage(png,id,4,2);
  }
  return output+'\x1b8';
}
