// A deliberately small terminal element model for compiler-translated VS Code UI.
// No global document, browser, canvas or CSS polyfill is installed.
export const SUPPORTED_TAGS=new Set(['div','span','section','header','footer','label','button','input','p','ul','li']);

export class TerminalEvent {
  constructor(type, properties={}) {this.type=type;this.defaultPrevented=false;this.propagationStopped=false;Object.assign(this,properties);}
  preventDefault(){this.defaultPrevented=true;}
  stopPropagation(){this.propagationStopped=true;}
}
export class TerminalElement {
  constructor(tagName,ownerDocument) {
    if(!SUPPORTED_TAGS.has(tagName))throw new Error('Unsupported terminal tag: '+tagName);
    this.tagName=tagName.toUpperCase();this.ownerDocument=ownerDocument;
    this.parentNode=null;this.children=[];this.style={};this.attributes=new Map();
    this.listeners=new Map();this._text='';this.value='';this.disabled=false;
    this.box=null;
  }
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  set textContent(value){for(const c of this.children)c.parentNode=null;this.children=[];this._text=String(value??'');}
  get id(){return this.getAttribute('id')||'';}
  set id(value){this.setAttribute('id',value);}
  get className(){return this.getAttribute('class')||'';}
  set className(value){this.setAttribute('class',value);}
  get classList(){return {
    add:(...names)=>this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...names])].join(' '),
    remove:(...names)=>this.className=this.className.split(/\s+/).filter(n=>n&&!names.includes(n)).join(' '),
    contains:name=>this.className.split(/\s+/).includes(name)
  };}
  setAttribute(name,value){this.attributes.set(String(name),String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
  appendChild(child){
    if(!(child instanceof TerminalElement)||child===this)throw new TypeError('Expected another terminal element');
    for(let p=this;p;p=p.parentNode)if(p===child)throw new Error('Cyclic terminal element tree');
    if(child.parentNode)child.parentNode.removeChild(child);
    this.children.push(child);child.parentNode=this;return child;
  }
  removeChild(child){const i=this.children.indexOf(child);if(i<0)throw new Error('Not a child');this.children.splice(i,1);child.parentNode=null;return child;}
  addEventListener(type,listener){if(typeof listener!=='function')throw new TypeError('Event handler must be a function');
    if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(listener);
  }
  removeEventListener(type,listener){this.listeners.get(type)?.delete(listener);}
  dispatchEvent(event){
    if(typeof event==='string')event=new TerminalEvent(event);
    if(!(event instanceof TerminalEvent))event=new TerminalEvent(event.type,event);
    if(!event.target)event.target=this;
    event.currentTarget=this;
    for(const fn of [...this.listeners.get(event.type)||[]])fn(event);
    if(!event.propagationStopped&&this.parentNode)this.parentNode.dispatchEvent(event);
    return !event.defaultPrevented;
  }
  focus(){this.ownerDocument.activeElement=this;}
  click(){if(!this.disabled)this.dispatchEvent('click');}
}
export class TerminalDocument {
  constructor(){this.activeElement=null;this.body=new TerminalElement('div',this);}
  createElement(tag){return new TerminalElement(String(tag).toLowerCase(),this);}
  getElementById(id){let result=null;const walk=e=>{if(e.id===id){result=e;return;}for(const c of e.children)if(!result)walk(c);};walk(this.body);return result;}
}
const fit=(value,width)=>Array.from(String(value)).slice(0,width).join('').padEnd(width,' ');
function numberOfCells(value,fallback){if(typeof value==='number')return Math.max(0,Math.floor(value));
  const match=/^(\d+)(?:ch|px)?$/.exec(String(value));return match?Number(match[1]):fallback;}
export class VirtualDomHost {
  constructor(document=new TerminalDocument()){this.document=document;this.hitBoxes=[];}
  render(width=40,height=12){
    width=Math.max(1,Math.floor(width));height=Math.max(1,Math.floor(height));
    const screen=Array.from({length:height},()=>Array(width).fill(' '));this.hitBoxes=[];
    const intrinsicHeight=element=>element.children.length && element.style.flexDirection!=='row'
      ?element.children.reduce((sum,child)=>sum+numberOfCells(child.style.height,intrinsicHeight(child)),0):1;
    const draw=(element,x,y,w,h,depth=0)=>{
      if(w<=0||h<=0||x>=width||y>=height)return;
      element.box={x,y,width:w,height:h};
      this.hitBoxes.push({element,x,y,w,h,depth});
      let label=element.tagName==='INPUT'?element.value:element._text;
      if(element.tagName==='BUTTON')label='[ '+label+' ]';
      if(label){const visible=fit(label,Math.max(0,Math.min(w,width-x)));
        for(let i=0;i<visible.length&&y>=0&&y<height;i++)if(x+i>=0&&x+i<width)screen[y][x+i]=visible[i];}
      if(!element.children.length)return;
      const horizontal=element.style.flexDirection==='row';
      let offset=0;
      for(const child of element.children){
        const defaultW=horizontal?Math.max(1,Math.floor(w/element.children.length)):w;
        const childW=Math.min(w-offset,numberOfCells(child.style.width,defaultW));
        const childH=Math.min(h-offset,numberOfCells(child.style.height,intrinsicHeight(child)));
        if(horizontal){draw(child,x+offset,y,childW,h,depth+1);offset+=childW;}
        else{draw(child,x,y+offset,w,childH,depth+1);offset+=childH;}
      }
    };
    draw(this.document.body,0,0,width,height);
    return screen.map(row=>row.join(''));
  }
  pointerDown(x,y){
    for(const hit of [...this.hitBoxes].reverse()){
      if(x>=hit.x&&x<hit.x+hit.w&&y>=hit.y&&y<hit.y+hit.h){
        if(hit.element.disabled) return false;
        if(hit.element.tagName==='INPUT'||hit.element.tagName==='BUTTON')hit.element.focus();
        hit.element.dispatchEvent(new TerminalEvent('click',{x,y}));return true;
      }
    }
    return false;
  }
  keypress(key){
    const target=this.document.activeElement;
    if(!target)return false;
    if(target.tagName==='INPUT'){
      if(key==='Backspace')target.value=target.value.slice(0,-1);
      else if(key.length===1)target.value+=key;
      else return false;
      target.dispatchEvent(new TerminalEvent('input',{value:target.value}));return true;
    }
    if(target.tagName==='BUTTON'&&(key==='Enter'||key===' ')){target.click();return true;}
    return false;
  }
}
export function createTuiBridge(document=new TerminalDocument()){return {document};}
