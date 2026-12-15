// Shared VS Code Dark+ terminal color tokens. All output is native ANSI/Kitty.
export const COLORS = Object.freeze({
  title:'#181818', activity:'#181818', activityActive:'#252526',
  sidebar:'#252526', editor:'#1f1f1f', panelHeader:'#252526',
  input:'#3c3c3c', inputBorder:'#555555', focus:'#007fd4',
  hover:'#2a2d2e', selection:'#04395e', tabActive:'#1f1f1f',
  tabInactive:'#2d2d2d', text:'#cccccc', muted:'#969696',
  bright:'#ffffff', accent:'#4fc1ff', status:'#007acc',
  match:'#613214', matchText:'#e5b26e', gutter:'#858585',
  keyword:'#569cd6', string:'#ce9178', comment:'#6a9955', number:'#b5cea8'
});
export function rgb(hex,background=false){
 const h=hex.slice(1);const c=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));
 return '\x1b['+(background?'48':'38')+';2;'+c.join(';')+'m';
}
export const style=(fg=COLORS.text,bg=COLORS.editor,bold=false)=>rgb(bg,true)+rgb(fg)+(bold?'\x1b[1m':'');
export const reset='\x1b[0m';
export function stripControls(s){return String(s??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ');}
export function cellWidth(s){return Array.from(String(s)).length;}
export function clipCell(s,n){return Array.from(String(s)).slice(0,Math.max(0,n)).join('');}
export function line(s,n){return clipCell(s,n).padEnd(n,' ');}
export function searchGroups(matches,collapsed=new Set()){
 const groups=[];const byPath=new Map();
 for(let i=0;i<matches.length;i++){
  const m=matches[i];let group=byPath.get(m.path);
  if(!group){
   group={path:m.path,count:0,results:[],collapsed:collapsed.has(m.path)};
   byPath.set(m.path,group);groups.push(group);
  }
  group.count++;group.results.push({...m,index:i});
 }
 const rows=[];
 for(const group of groups){
  rows.push({kind:'file',path:group.path,count:group.count,text:(group.collapsed?'▸ ':'▾ ')+group.path+'  ('+group.count+')'});
  if(!group.collapsed)for(const m of group.results)rows.push({
    kind:'match',path:m.path,resultIndex:m.index,line:m.line,preview:m.preview,
    text:'    '+m.line+': '+m.preview
  });
 }
 return rows;
}
export function formatSearchSidebar({query='',replacement='',replaceOpen=false,results=[],collapsed=new Set(),focus='',field='query'}={}){
 const rows=[
  {kind:'heading',text:'SEARCH'},
  {kind:'query',text:'⌕ '+(query||'Search')+(focus==='search'&&field==='query'?'█':'')},
  {kind:'replace',text:replaceOpen?'⇄ '+(replacement||'Replace')+(focus==='search'&&field==='replacement'?'█':''):'▸ Replace'},
  {kind:'submit',text:'[ Find in Files ]'},
  {kind:'help',text:replaceOpen?'Ctrl+Enter  Replace All':'Ctrl+H  Show Replace'},
  {kind:'section',text:'▾ SEARCH RESULTS     '+results.length+' matches'}
 ];
 return rows.concat(searchGroups(results,collapsed));
}
export function fileIcon(name,isDirectory=false){
 if(isDirectory)return '▸';
 const ext=String(name).split('.').pop().toLowerCase();
 if(['ts','tsx','js','jsx','mjs','cjs'].includes(ext))return 'TS';
 if(['json','jsonc'].includes(ext))return '{}';
 if(['md','markdown'].includes(ext))return '◇';
 if(['css','scss','less'].includes(ext))return '#';
 if(['py'].includes(ext))return 'Py';
 if(['html','htm'].includes(ext))return '<>';
 return '·';
}
export function fileColor(name){
 const ext=String(name).split('.').pop().toLowerCase();
 if(['ts','tsx'].includes(ext))return '#4fc1ff';
 if(['js','jsx','mjs','cjs'].includes(ext))return '#dcdcaa';
 if(['json','jsonc'].includes(ext))return '#ce9178';
 if(['md','markdown'].includes(ext))return '#569cd6';
 if(['py'].includes(ext))return '#e5c07b';
 return COLORS.muted;
}
export function tokenizeLine(text,language=''){
 const source=stripControls(text);
 if(!/^(?:ts|tsx|js|jsx|mjs|cjs|json|jsonc|py|css|html)$/i.test(language))return [{value:source,color:COLORS.text}];
 const regex=/(\/\/.*$|#[^\n]*$|\b(?:const|let|var|function|return|class|export|import|from|async|await|if|else|new|interface|type|public|private|def|print)\b|\b\d+(?:\.\d+)?\b|"[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60)/gm;
 let index=0,match;const out=[];
 while((match=regex.exec(source))){
  if(match.index>index)out.push({value:source.slice(index,match.index),color:COLORS.text});
  const v=match[0];const color=v.startsWith('//')||v.startsWith('#')?COLORS.comment:
    /^[\d]/.test(v)?COLORS.number:/^["'\x60]/.test(v)?COLORS.string:COLORS.keyword;
  out.push({value:v,color});index=regex.lastIndex;
 }
 if(index<source.length)out.push({value:source.slice(index),color:COLORS.text});
 return out.length?out:[{value:'',color:COLORS.text}];
}
export function paintCodeLine(text,width,language=''){
 let output='',remaining=width;
 for(const token of tokenizeLine(text,language)){
  if(remaining<=0)break;
  const v=clipCell(token.value,remaining);
  output+=rgb(token.color)+v;remaining-=cellWidth(v);
 }
 return output+rgb(COLORS.text)+' '.repeat(Math.max(0,remaining));
}
