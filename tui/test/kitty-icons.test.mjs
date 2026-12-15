import test from 'node:test';
import assert from 'node:assert/strict';
import { KITTY_CODICONS } from '../generated/kitty-codicons.mjs';
import { isKittyGraphics, kittyImage, activityImages } from '../src/kitty-graphics.mjs';
import { ACTIVITY_VIEWS } from '../src/activity-views.mjs';

test('every activity icon is generated from original Codicon font',()=>{
 for(const view of ACTIVITY_VIEWS) {
   const icon=KITTY_CODICONS[view.codicon];
   assert.ok(icon,view.id);
   for(const tone of ['active','normal','disabled']){
     const data=Buffer.from(icon[tone],'base64');
     assert.deepEqual([...data.subarray(0,8)],[137,80,78,71,13,10,26,10]);
     assert.ok(data.length>100);
   }
 }
});
test('Kitty graphics is opt-in based on terminal capability and user override',()=>{
 assert.equal(isKittyGraphics({KITTY_WINDOW_ID:'1'}, {isTTY:true}),true);
 assert.equal(isKittyGraphics({TERM:'xterm-kitty'}, {isTTY:true}),true);
 assert.equal(isKittyGraphics({KITTY_WINDOW_ID:'1',VSCODE_TUI_GRAPHICS:'0'}, {isTTY:true}),false);
 assert.equal(isKittyGraphics({TERM:'xterm'}, {isTTY:true}),false);
 assert.equal(isKittyGraphics({KITTY_WINDOW_ID:'1'}, {isTTY:false}),false);
});
test('graphic transmission is bounded, cursor-preserving and uses original icons',()=>{
 const str=kittyImage(KITTY_CODICONS.files.normal,5010);
 assert.match(str,/\x1b_Ga=T,f=100,t=d,C=1,q=2,i=5010/);
 assert.ok(str.endsWith('\x1b\\'));
 const painted=activityImages(50,'explorer');
 assert.match(painted,/\x1b_Ga=d,d=A,q=2/);
 assert.ok(painted.includes('\x1b[4;2H'));
 assert.ok(painted.endsWith('\x1b8'));
});
