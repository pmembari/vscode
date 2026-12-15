// Build-time only: convert the upstream VS Code Codicon font into small,
// self-contained PNGs, embedded in the native Node TUI bundle.
// Runtime requires no npm icon package, graphics library, external fonts,
// browser process, or additional server.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'..');
const library=await readFile(resolve(root,'../src/vs/base/common/codiconsLibrary.ts'),'utf8');
const fontPath=resolve(root,'node_modules/@vscode/codicons/dist/codicon.ttf');
if(!GlobalFonts.registerFromPath(fontPath,'vscode-codicon')) {
  throw new Error('Cannot register the original VS Code Codicon font: '+fontPath);
}
const names=['files','search','source-control','debug-alt','extensions','beaker','remote','terminal','settings-gear'];
const shades={active:'#ffffff',normal:'#9da5af',disabled:'#626a75'};
const encoded={};
for(const name of names) {
  const match=library.match(new RegExp("register\\('"+name+"',\\s*(0x[0-9a-fA-F]+|[0-9]+)\\)"));
  if(!match) throw new Error('Original VS Code Codicon not defined: '+name);
  const glyph=String.fromCodePoint(Number(match[1]));
  encoded[name]={};
  for(const [tone,color] of Object.entries(shades)) {
    const canvas=createCanvas(40,40);
    const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,40,40);
    ctx.font='32px vscode-codicon';
    ctx.fillStyle=color;
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText(glyph,20,20);
    const png=canvas.toBuffer('image/png');
    if(png.length<80) throw new Error('Codicon image is unexpectedly empty: '+name);
    encoded[name][tone]=png.toString('base64');
  }
}
const destination=resolve(root,'generated/kitty-codicons.mjs');
await mkdir(dirname(destination),{recursive:true});
await writeFile(destination,'// Generated from upstream @vscode/codicons; do not hand-edit.\nexport const KITTY_CODICONS = '+JSON.stringify(encoded)+';\n');
console.log('Generated original VS Code Codicons for Kitty: '+names.length+' icons in 3 tones');
