import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inspectSource,inspectDependencyGraph,transpileCompatible} from '../compiler/compatibility.mjs';
import {TerminalDocument,VirtualDomHost,createTuiBridge} from '../adapters/virtual-dom.mjs';

test('original TypeScript classes and pure logic survive compilation',()=>{
 const source='export class Counter { count = 0; increment() { return ++this.count; } }';
 const result=transpileCompatible(source,'counter.ts');
 assert.equal(result.report.classification,'native');
 assert.match(result.code,/class Counter/);
 assert.match(result.code,/increment\(\)/);
});
test('supported DOM construction translates while preserving listeners',()=>{
 const source=`export function build(tui, run) { const b=document.createElement('button'); b.textContent='Search'; b.addEventListener('click',run); return b; }`;
 const result=transpileCompatible(source,'view.ts');
 assert.equal(result.report.classification,'adapter');
 assert.match(result.code,/tui\.document\.createElement\('button'\)/);
 const doc=new TerminalDocument();const button=doc.createElement('button');let clicks=0;
 button.textContent='Search';button.addEventListener('click',()=>clicks++);
 doc.body.appendChild(button);const host=new VirtualDomHost(doc);
 assert.match(host.render(30,5)[0],/Search/);
 assert.equal(host.pointerDown(3,0),true);assert.equal(clicks,1);
});
test('unsupported browser APIs and platform imports fail closed',()=>{
 for(const source of ['document.querySelector("#x")','window.location.href','import { ipcRenderer } from "electron";','document.createElement(name)','document[method]("div")']){
  assert.equal(inspectSource(source).classification,'blocked',source);
  assert.throws(()=>transpileCompatible(source),/Unsupported VS Code APIs/,source);
 }
});
test('input, event bubbling, focus and class tokens are interactive',()=>{
 const doc=new TerminalDocument(),input=doc.createElement('input');
 const parent=doc.createElement('section');parent.appendChild(input);doc.body.appendChild(parent);
 input.classList.add('search','focused');input.classList.remove('focused');
 assert.equal(input.classList.contains('search'),true);
 let hits=0;parent.addEventListener('input',()=>hits++);
 const host=new VirtualDomHost(doc);host.render(30,4);
 assert.equal(host.pointerDown(0,0),true);assert.equal(host.keypress('A'),true);
 assert.equal(host.keypress('Backspace'),true);assert.equal(input.value,'');assert.equal(hits,2);
});
test('dependency graph follows relative TypeScript imports and reports blockers',async()=>{
 const root=await mkdtemp(join(tmpdir(),'compat-graph-'));
 try{
  await mkdir(join(root,'src'));
  await writeFile(join(root,'src','first.ts'),"import './second.js'; export const okay=1;");
  await writeFile(join(root,'src','second.ts'),"const el = document.createElement('div'); window.alert('x');");
  const graph=await inspectDependencyGraph({root,entries:['src/first.ts'],maxModules:10});
  assert.equal(graph.scanned,2);assert.equal(graph.summary.blocked,1);
  assert.equal(graph.modules[1].issues[0].code,'browser-global');
 }finally{await rm(root,{recursive:true,force:true});}
});
test('bridge never registers global document and does not provide Chromium',()=>{
 const bridge=createTuiBridge();
 assert.equal(bridge.document instanceof TerminalDocument,true);
 assert.equal('window' in bridge,false);
 assert.equal('renderer' in bridge,false);
});
test('compiled search view routes a real click and input through the native host', async()=>{
 const {createSearchControls}=await import('../generated/search-view.mjs');
 const document=new TerminalDocument();let query='',searched='';
 const node=createSearchControls(createTuiBridge(document),{query:'initial',onInput:x=>query=x,onSearch:x=>searched=x});
 document.body.appendChild(node);
 const host=new VirtualDomHost(document);
 assert.match(host.render(36,5)[0],/initial/);
 assert.match(host.render(36,5)[1],/Find in Files/);
 host.pointerDown(2,0);host.keypress('!');
 assert.equal(query,'initial!');
 host.pointerDown(3,1);
 assert.equal(searched,'initial!');
});
