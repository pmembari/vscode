// Native terminal presentation. Reuses upstream VS Code's piece-tree document model.
import { emitKeypressEvents } from 'node:readline';
import { PassThrough } from 'node:stream';
import { TerminalInputRouter } from './input-router.mjs';
import { TerminalSession } from './terminal-session.mjs';
import { LocalWorkspace } from './workspace.mjs';
import { TerminalCommands, wordAtCursor } from './services.mjs';
import { SgrMouseDecoder, geometry, tabHit } from './mouse.mjs';
import { ACTIVITY_VIEWS, activityViewAt, activityArtAt, unavailableViewMessage } from './activity-views.mjs';
import { isKittyGraphics, activityImages } from './kitty-graphics.mjs';
import { TerminalDocument, VirtualDomHost, createTuiBridge } from '../adapters/virtual-dom.mjs';
import { createSearchControls } from '../generated/search-view.mjs';
import { COLORS, rgb, style, reset, line, clipCell, searchGroups, formatSearchSidebar, fileIcon, fileColor, paintCodeLine } from './workbench-theme.mjs';

const CLEAR = '\x1b[2J\x1b[H', HIDE = '\x1b[?25l', SHOW = '\x1b[?25h';
const RESTORE = '\x1b[0m', BG = '\x1b[48;2;16;21;28m', PANEL = '\x1b[48;2;23;29;37m';
const TEAL = '\x1b[38;2;94;234;212m', DIM = '\x1b[38;2;160;170;184m', WHITE = '\x1b[38;2;229;231;235m';
const ACTIVE = '\x1b[48;2;31;36;44m';
const BLUE = '\x1b[48;2;0;122;204m';
const clip = (value, n) => [...String(value)].slice(0, Math.max(0, n)).join('');
const paint = (text, width) => clip(text, width).padEnd(width);
const safe = (value) => String(value).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');

export class TerminalWorkbench {
  constructor(root) {
    this.workspace = new LocalWorkspace(root);
    this.focus = 'explorer';
    this.panel = 'explorer';
    this.folder = '.';
    this.files = [];
    this.results = [];
    this.selected = 0;
    this.searchQuery = '';
    this.replaceQuery = '';
    this.searchField = 'query';
    this.searchReplaceOpen = false;
    this.searchBusy = false;
    this.collapsedSearchFiles=new Set();
    this.searchRows=[];
    // These controls originate in browser-style TypeScript, translated by the AST build step.
    this.compatSearchDocument = new TerminalDocument();
    this.compatSearchHost = new VirtualDomHost(this.compatSearchDocument);
    this.compatSearchControls = createSearchControls(createTuiBridge(this.compatSearchDocument), {
      query: this.searchQuery,
      onInput: query => { this.searchQuery = query; },
      onSearch: query => { this.searchQuery = query; this.pendingSearch = this.runSearch(); },
    });
    this.compatSearchDocument.body.appendChild(this.compatSearchControls);
    this.compatSearchInput = this.compatSearchControls.children[0];
    this.status = 'Ctrl+O Explorer · Ctrl+F Search · Ctrl+S Save · Ctrl+G Git · Ctrl+Q Back';
    this.closed = false;
    this.scrollRow = 0;
    this.sidebarOffset = 0;
    this.commandQuery = '';
    this.showSidebar = true;
    this.sidebarWidth = null;
    this.dragSidebar = false;
    this.mouseDecoder = new SgrMouseDecoder();
    this.terminalSession = null;
    this.terminalPaintTimer = null;
    this.kittyGraphics = isKittyGraphics();
    this.activeView = 'explorer';
    this.lastUnavailable = null;
    this.viewAnnouncement = '';
    this.commands = new TerminalCommands([
      ['tui.explorer','View: Explorer',()=>this.keypress({ctrl:true,name:'o'})],
      ['tui.search','Search: Find in Files',()=>this.keypress({ctrl:true,name:'f'})],
      ['tui.save','File: Save',()=>this.keypress({ctrl:true,name:'s'})],
      ['tui.git','View: Source Control',()=>this.keypress({ctrl:true,name:'g'})],
      ['tui.terminal','Terminal: New Terminal',()=>this.activateView('terminal')],
      ['tui.refresh','Explorer: Refresh',()=>this.keypress({ctrl:true,name:'r'})],
      ['tui.word','Editor: Inspect Word',()=>{
        const b=this.workspace.opened?.buffer;
        const word=b && wordAtCursor(b);
        this.status=word ? 'Word: '+word.word+' · columns '+word.startColumn+'–'+word.endColumn : 'No word at cursor';
      }],
    ]);
  }
  // A single router owns stdin. readline only receives demultiplexed keyboard
  // bytes, so mouse replies cannot be interpreted as editable text.
  dispatchKeyboard(text) {
    if(this.closed)return;
    if(this.focus==='terminal'&&this.terminalSession?.alive) {
      if(text.includes('\x11')){this.close();return;}
      this.terminalSession.write(text);return;
    }
    this.keyboardInput?.write(text);
  }
  async run() {
    this.keyboardInput=new PassThrough();
    emitKeypressEvents(this.keyboardInput);
    this.keyboardInput.resume();
    this.handle=(_,key)=>{void this.keypress(key);};
    this.keyboardInput.on('keypress',this.handle);
    this.inputRouter=new TerminalInputRouter({
      onKeyboard:text=>this.dispatchKeyboard(text),
      onPaste:text=>this.dispatchKeyboard(text),
      onMouse:event=>{void this.handleMouse(event);}
    });
    this.mouseInput=data=>this.inputRouter.feed(data);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdout.write('\x1b[?1049h\x1b[?1000h\x1b[?1002h\x1b[?1006h' + HIDE);
    try {
      await this.refreshFiles();
      this.repaint();
      process.stdin.on('data',this.mouseInput);
      this.resize=()=>{
        if(this.terminalSession) {
          const g=geometry(process.stdout.columns,process.stdout.rows,this.showSidebar,this.sidebarWidth);
          this.terminalSession.resize(Math.max(8,g.w-g.activity-g.sidebar-2),Math.max(2,g.h-5));
        }
        this.repaint();
      };
      process.stdout.on('resize',this.resize);
    } catch (error) {
      this.close();
      throw error;
    }
  }
  async openTerminal() {
    if(!this.terminalSession || !this.terminalSession.alive) {
      const g=geometry(process.stdout.columns,process.stdout.rows,this.showSidebar,this.sidebarWidth);
      this.terminalSession=new TerminalSession({
        root:this.workspace.root,
        columns:Math.max(8,g.w-g.activity-g.sidebar-2),
        rows:Math.max(2,g.h-5)
      });
      this.terminalSession.on('data',()=>{
        if(this.closed||this.panel!=='terminal'||this.terminalPaintTimer)return;
        this.terminalPaintTimer=setTimeout(()=>{
          this.terminalPaintTimer=null;
          if(!this.closed&&this.panel==='terminal')this.repaint();
        },16);
      });
      this.terminalSession.on('failure',error=>{
        this.status='Terminal unavailable: '+safe(error.message);this.repaint();
      });
      this.terminalSession.on('exit',(code,signal)=>{
        this.status='Terminal exited ('+(signal||code)+') · click Terminal to restart';
        this.repaint();
      });
      this.terminalSession.start();
    }
    this.activeView='terminal';this.panel='terminal';this.focus='terminal';
    this.sidebarOffset=0;this.selected=0;
    this.status='Interactive PTY shell · click another section to switch · Ctrl+Q Back';
    this.repaint();
  }
  async refreshFiles() {
    this.files = await this.workspace.list(this.folder);
    this.selected = Math.min(this.selected, Math.max(0, this.files.length-1));
  }
  async enterExplorer() {
    const entry = this.files[this.selected];
    if (!entry) return;
    const next = this.folder === '.' ? entry.name : this.folder + '/' + entry.name;
    if (entry.isDirectory()) {
      this.folder = next;
      this.selected = 0;
      this.sidebarOffset = 0;
      await this.refreshFiles();
      this.status = 'Explorer: ' + this.folder;
    } else if (entry.isFile()) {
      await this.workspace.open(next);
      this.focus = 'editor';
      this.status = 'Opened ' + next;
    }
  }
  async parentFolder() {
    if (this.folder === '.') return;
    const bits = this.folder.split('/');
    bits.pop();
    this.folder = bits.join('/') || '.';
    this.selected = 0;
    this.sidebarOffset = 0;
    await this.refreshFiles();
  }
  async activateView(id) {
    const view=ACTIVITY_VIEWS.find(item=>item.id===id);
    if (!view) throw new Error('Unknown activity view');
    if (!view.available) {
      this.lastUnavailable=id;
      this.status=unavailableViewMessage(view);
      this.viewAnnouncement=this.status;
      return false;
    }
    this.lastUnavailable=null;
    this.viewAnnouncement='';
    this.activeView=id;
    if(id==='explorer') await this.keypress({ctrl:true,name:'o'});
    if(id==='search') await this.keypress({ctrl:true,name:'f'});
    if(id==='source') await this.keypress({ctrl:true,name:'g'});
    if(id==='terminal') await this.openTerminal();
    return true;
  }
  gitPathFromStatus(line) {
    if(!line||line.startsWith('##')||line.length<4)return null;
    const name=line.slice(3).trim();
    return name.includes(' -> ')?name.split(' -> ').at(-1):name;
  }
  async refreshGit() {
    this.gitLines=(await this.workspace.gitStatus()).split('\n').filter(Boolean);
    this.selected=Math.min(this.selected,Math.max(0,this.gitLines.length-1));
  }
  async runSearch() {
    this.results = await this.workspace.search(this.searchQuery);
    this.collapsedSearchFiles.clear();
    this.panel = 'search-results';
    this.focus = 'results';
    this.selected = 0;
    this.sidebarOffset = 0;
    this.status = this.results.length + ' matching lines · Enter to open · Tab to edit query · Ctrl+H replace';
  }
  async keypress(key) {
    if (this.closed || !key) return;
    try {
      if (key.ctrl && key.name === 'q') return this.close();
      if (key.ctrl && (key.name === '\x60' || key.name === 'grave')) return this.activateView('terminal');
      if (key.ctrl && key.name === 'tab') {
        this.workspace.cycleTab(key.shift ? -1 : 1);
        this.focus = this.workspace.opened ? 'editor' : 'explorer';
        return this.repaint();
      }
      if (key.ctrl && key.name === 'w') {
        try {
          this.workspace.closeTab();
          this.status = 'Tab closed';
        } catch (error) {
          this.status = error.message;
        }
        this.focus = this.workspace.opened ? 'editor' : 'explorer';
        return this.repaint();
      }
      if (key.ctrl && key.name === 'b') {
        this.showSidebar = !this.showSidebar;
        return this.repaint();
      }
      if (key.name === 'f1' || (key.ctrl && key.name === 'p')) {
        this.panel='commands'; this.focus='commands'; this.commandQuery='';
        this.selected=0; this.sidebarOffset=0;
        this.status='Command Palette · type to filter · Enter to run';
        return this.repaint();
      }
      if (this.focus==='commands' && key.name!=='escape') {
        if (key.name==='up') this.selected=Math.max(0,this.selected-1);
        else if (key.name==='down') this.selected=Math.min(Math.max(0,this.commands.search(this.commandQuery).length-1),this.selected+1);
        else if (key.name==='return') {
          const entry=this.commands.search(this.commandQuery)[this.selected];
          if(entry) {
            this.panel='explorer'; this.focus=this.workspace.opened?'editor':'explorer';
            this.selected=0; this.sidebarOffset=0;
            await this.commands.execute(entry.id);
          }
        } else if (key.name==='backspace' || (!key.ctrl && !key.meta && key.sequence?.length===1 && key.sequence>=' ')) {
          this.commandQuery=key.name==='backspace'?this.commandQuery.slice(0,-1):this.commandQuery+key.sequence;
          this.selected=0; this.sidebarOffset=0;
        }
        return this.repaint();
      }
      if (key.ctrl && key.name === 's') {
        this.status = await this.workspace.save() ? 'Saved' : 'No document open';
        return this.repaint();
      }
      if (key.ctrl && key.name === 'h') {
        this.activeView='search'; this.searchReplaceOpen=true;
        if(this.panel!=='search-results')this.panel='search-input';
        this.focus='search';this.searchField='replacement';
        this.status='Replace: type replacement · Ctrl+Enter replace all · Tab switch fields';
        return this.repaint();
      }
      if (key.ctrl && key.name === 'f') {
        this.activeView='search';
        this.panel = 'search-input'; this.focus = 'search'; this.searchField='query';
        this.compatSearchInput.focus();
        this.status = 'Type search text · Enter to search · Esc to cancel';
        return this.repaint();
      }
      if (key.ctrl && key.name === 'o') {
        this.activeView='explorer';
        this.panel = 'explorer'; this.focus = 'explorer'; this.selected = 0; this.sidebarOffset = 0;
        return this.repaint();
      }
      if (key.ctrl && key.name === 'r') {
        await this.refreshFiles(); this.status='Explorer refreshed'; return this.repaint();
      }
      if (key.ctrl && key.name === 'g') {
        this.activeView='source';
        this.panel = 'git'; this.focus = 'git'; this.selected=0;
        await this.refreshGit();
        this.status='Git: ↑↓ select · A stage · U unstage · Enter diff · R refresh';
        return this.repaint();
      }
      if (key.name === 'escape') {
        if(this.panel==='git-diff'){this.panel='git';this.focus='git';return this.repaint();}
        this.panel = 'explorer';
        this.focus = this.workspace.opened ? 'editor' : 'explorer';
        return this.repaint();
      }
      if (this.focus === 'search') {
        if (key.ctrl && key.name === 'return' && this.searchReplaceOpen) {
          const outcome=await this.workspace.replaceMatches(this.searchQuery,this.replaceQuery);
          await this.runSearch();
          this.status='Replaced '+outcome.replacements+' occurrences in '+outcome.files+' files';
        } else if (key.name === 'return') await this.runSearch();
        else if (key.name === 'tab') {
          this.searchField=this.searchField==='query'&&this.searchReplaceOpen?'replacement':'query';
          if(this.searchField==='query')this.compatSearchInput.focus();
        }
        else if (key.name === 'backspace') {
          if(this.searchField==='query' && this.compatSearchHost.keypress('Backspace')) { /* event updated query */ }
          else this[this.searchField==='query'?'searchQuery':'replaceQuery']=this[this.searchField==='query'?'searchQuery':'replaceQuery'].slice(0,-1);
        }
        else if (!key.ctrl && !key.meta && key.sequence?.length===1 && key.sequence >= ' ') {
          if(this.searchField==='query' && this.compatSearchHost.keypress(key.sequence)) { /* event updated query */ }
          else this[this.searchField==='query'?'searchQuery':'replaceQuery'] += key.sequence;
        }
        return this.repaint();
      }
      if(this.panel==='search-results' && this.focus==='results' && key.name==='tab') {
        this.focus='search';this.searchField='query';this.compatSearchInput.focus();return this.repaint();
      }
      if (this.focus === 'git') {
        if(key.name==='up')this.selected=Math.max(0,this.selected-1);
        else if(key.name==='down')this.selected=Math.min(Math.max(0,(this.gitLines?.length||1)-1),this.selected+1);
        else if(key.name==='r')await this.refreshGit();
        else if(['a','u','return'].includes(key.name)){
          const path=this.gitPathFromStatus(this.gitLines?.[this.selected]||'');
          if(!path)this.status='Select a changed file, not the branch heading';
          else if(key.name==='a'){
            await this.workspace.gitStage(path);await this.refreshGit();this.status='Staged '+path;
          }else if(key.name==='u'){
            await this.workspace.gitUnstage(path);await this.refreshGit();this.status='Unstaged '+path;
          }else{
            this.diffLines=(await this.workspace.gitDiff(path)).split('\n');
            this.diffPath=path;this.panel='git-diff';this.focus='git-diff';this.scrollRow=0;
            this.status='Diff: '+path+' · Esc to Source Control';
          }
        }
        return this.repaint();
      }
      if(this.focus==='git-diff'){
        if(key.name==='up')this.scrollRow=Math.max(0,this.scrollRow-1);
        if(key.name==='down')this.scrollRow=Math.min(Math.max(0,(this.diffLines?.length||1)-1),this.scrollRow+1);
        return this.repaint();
      }
      if (this.focus === 'results' && (key.name === 'left' || key.name === 'right')) {
        const row=this.searchRows.find(r=>r.kind==='match'&&r.resultIndex===this.selected);
        if(row){if(key.name==='left')this.collapsedSearchFiles.add(row.path);
          else this.collapsedSearchFiles.delete(row.path);}
        return this.repaint();
      }
      if (this.focus === 'explorer' || this.focus === 'results') {
        const entries = this.focus === 'explorer' ? this.files : this.results;
        if (key.name === 'up') this.selected = Math.max(0,this.selected-1);
        else if (key.name === 'down') this.selected = Math.min(Math.max(0,entries.length-1),this.selected+1);
        else if (key.name === 'backspace' && this.focus==='explorer') await this.parentFolder();
        else if (key.name === 'return') {
          if (this.focus==='explorer') await this.enterExplorer();
          else {
            const match = this.results[this.selected];
            if (match) {
              await this.workspace.open(match.path,match.line);
              this.focus = 'editor';
              this.status = 'Opened ' + match.path + ':' + match.line;
            }
          }
        }
        return this.repaint();
      }
      if (this.focus === 'editor' && this.workspace.opened) {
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
  async handleMouse(event) {
    if(this.closed)return;
    const g=geometry(process.stdout.columns,process.stdout.rows,this.showSidebar,this.sidebarWidth);
    const {x,y,type}=event;
    try {
      if(type==='up') {this.dragSidebar=false;return;}
      if(type==='drag'&&this.dragSidebar) {
        this.sidebarWidth=Math.max(12,Math.min(g.w-g.activity-12,x-g.activity));
        return this.repaint();
      }
      if(type==='wheel') {
        if(this.panel==='git-diff'&&x>=g.editorStart){this.scrollRow=Math.max(0,this.scrollRow+event.delta*3);return this.repaint();}
        const panel=x<g.editorStart?'sidebar':'editor';
        if(panel==='editor'&&this.workspace.opened)
          this.scrollRow=Math.max(0,Math.min(this.workspace.opened.buffer.lineCount-1,this.scrollRow+event.delta*3));
        else this.sidebarOffset=Math.max(0,this.sidebarOffset+event.delta*3);
        return this.repaint();
      }
      if(type!=='down'||event.button!==0)return;
      if(this.panel==='commands') {
        const width=Math.max(16,Math.min(g.w-8,72)),start=Math.floor((g.w-width)/2);
        if(x>=start&&x<start+width&&y>=6&&y<13) {
          const index=y-6,match=this.commands.search(this.commandQuery)[index];
          if(match) {
            this.selected=index;
            this.panel='explorer';
            this.focus=this.workspace.opened?'editor':'explorer';
            await this.commands.execute(match.id);
          }
          return this.repaint();
        }
      }
      if(y===0) {
        const text='  VS CODE  |  File  Edit  Selection  View  Go  Run  Terminal  Help';
        const menuFilters={File:'File:',Edit:'Editor:',Selection:'Editor:',
          View:'View:',Go:'Explorer:'};
        for(const name of ['File','Edit','Selection','View','Go','Run','Terminal','Help']){
          const start=text.indexOf(name);
          if(x>=start&&x<start+name.length) {
            if(Object.hasOwn(menuFilters,name)){
              await this.keypress({ctrl:true,name:'p'});
              this.commandQuery=menuFilters[name];
              this.selected=0;
              this.status=name+' commands · Enter to run · Esc to close';
            } else if(name==='Terminal')await this.activateView('terminal');
            else this.status=name+' menu has no native actions yet';
            return this.repaint();
          }
        }
      }
      if(y===2) {
        const target=tabHit(this.workspace.documents,x);
        if(target) {
          if(target.close) {
            try {this.workspace.closeTab(target.index);}
            catch(error) {this.status=error.message;}
          } else this.workspace.activate(target.index);
          this.focus=this.workspace.opened?'editor':'explorer';
        }
        return this.repaint();
      }
      if(y>=3&&y<g.h-2&&x===g.activity+g.sidebar&&this.showSidebar){
        this.dragSidebar=true;return;
      }
      if(y>=3&&y<g.h-2&&x<g.activity) {
        const view=activityViewAt(y,g.h);
        if(view) await this.activateView(view.id);
        return this.repaint();
      }
      if(y>=3&&y<g.h-2&&this.showSidebar&&x<g.editorStart){
        const index=this.sidebarOffset+y-3;
        if(this.panel==='search-input'||this.panel==='search-results'){
          // Recompute hit regions on the click itself (also handles resize/repaint races).
          this.compatSearchInput.value=this.searchQuery;
          this.compatSearchHost.render(Math.max(8,g.sidebar-4),2);
          if(index===1){
            this.compatSearchHost.pointerDown(Math.max(0,x-g.activity-4),0);
            this.focus='search';this.searchField='query';return this.repaint();
          }
          if(index===2){this.searchReplaceOpen=true;this.focus='search';this.searchField='replacement';return this.repaint();}
          if(index===3){
            this.compatSearchHost.pointerDown(Math.max(0,x-g.activity-2),1);
            if(this.pendingSearch)await this.pendingSearch;
            return this.repaint();
          }
          if(index===4&&this.searchReplaceOpen){
            const outcome=await this.workspace.replaceMatches(this.searchQuery,this.replaceQuery);
            await this.runSearch();this.status='Replaced '+outcome.replacements+' occurrences in '+outcome.files+' files';
            return this.repaint();
          }
          if(index>=6){
            // Group headings use the chevron as their toggle hit target. The
            // remaining heading area opens the first matching location, which
            // also preserves earlier single-click Search behavior.
            if(!this.searchRows.length)this.sidebarEntries();
            const row=this.searchRows[index-6];
            if(row?.kind==='file'&&x===g.activity+1){
              if(this.collapsedSearchFiles.has(row.path))this.collapsedSearchFiles.delete(row.path);
              else this.collapsedSearchFiles.add(row.path);
            } else if(row?.kind==='match'||row?.kind==='file'){
              const match=row.kind==='match'?this.results[row.resultIndex]:
                this.results.find(r=>r.path===row.path);
              if(match){this.selected=this.results.indexOf(match);await this.workspace.open(match.path,match.line);this.focus='editor';this.status='Opened '+match.path+':'+match.line;}
            }
          }
          return this.repaint();
        }
        if(this.panel==='explorer') {
          if(index>=0&&index<this.files.length) {
            this.selected=index;
            await this.enterExplorer();
          }
        } else if(this.panel==='search-results'){
          const match=this.results[index];
          if(match){await this.workspace.open(match.path,match.line);this.focus='editor';}
        } else if(this.panel==='git') {this.focus='git';this.selected=Math.min(index,Math.max(0,(this.gitLines?.length||1)-1));}
        return this.repaint();
      }
      if(y>=3&&y<g.h-2&&x>=g.editorStart&&this.panel==='terminal'){
        this.focus='terminal';return this.repaint();
      }
      if(y>=3&&y<g.h-2&&x>=g.editorStart&&this.workspace.opened){
        const b=this.workspace.opened.buffer;
        b.setCursor(this.scrollRow+y-3,Math.max(0,x-g.editorStart-6));
        this.focus='editor';
        return this.repaint();
      }
    } catch(error){this.status='Error: '+safe(error.message);this.repaint();}
  }
  sidebarEntries() {
    if(this.panel==='commands')return this.commands.search(this.commandQuery).map(e=>e.label);
    if(this.panel==='search-results'||this.panel==='search-input'){
      // Keep the compiled DOM input in charge of the actual editable value.
      this.compatSearchInput.value=this.searchQuery;
      const g=geometry(process.stdout.columns,process.stdout.rows,this.showSidebar,this.sidebarWidth);
      this.compatSearchHost.render(Math.max(8,g.sidebar-4),2);
      this.searchRows=formatSearchSidebar({
        query:this.searchQuery,replacement:this.replaceQuery,
        replaceOpen:this.searchReplaceOpen,results:this.results,
        collapsed:this.collapsedSearchFiles,focus:this.focus,field:this.searchField
      }).slice(6);
      return [
        'SEARCH',
        '⌕ '+this.searchQuery+(this.focus==='search'&&this.searchField==='query'?'█':''),
        this.searchReplaceOpen?'⇄ '+this.replaceQuery+(this.focus==='search'&&this.searchField==='replacement'?'█':''):'▸ Replace',
        '[ Find in Files ]',
        this.searchReplaceOpen?'Ctrl+Enter  Replace All':'Ctrl+H  Show Replace',
        '▾ SEARCH RESULTS     '+this.results.length+' matches',
        ...this.searchRows.map(r=>r.text)
      ];
    }
    if(this.panel==='git'||this.panel==='git-diff')return this.gitLines||['Loading git status'];
    if(this.panel==='terminal')return ['INTEGRATED TERMINAL',this.terminalSession?.shell||'',
      '', 'Interactive shell in workspace', 'Mouse: switch VS Code views',
      'Ctrl+Q: Close VS Code TUI','',this.terminalSession?.alive?'● Running':'○ Stopped'];
    return this.files.map(e=>(e.isDirectory()?'▸ ':'  ')+e.name);
  }
  repaint() {
    if(this.closed)return;
    const w=Math.max(40,process.stdout.columns||100);
    const h=Math.max(14,process.stdout.rows||28);
    const {activity,sidebar}=geometry(w,h,this.showSidebar,this.sidebarWidth);
    const main=Math.max(1,w-activity-sidebar-2);
    const opened=this.workspace.opened;
    const lines=[];
    if(opened&&this.panel!=='git-diff'&&this.panel!=='terminal'){
      const visible=Math.max(1,h-5);
      if(opened.buffer.row<this.scrollRow)this.scrollRow=opened.buffer.row;
      if(opened.buffer.row>=this.scrollRow+visible)this.scrollRow=opened.buffer.row-visible+1;
    }else this.scrollRow=0;
    // The title and menu coordinates remain stable for mouse hit testing.
    lines.push(style(COLORS.text,COLORS.title)+line('  VS CODE  |  File  Edit  Selection  View  Go  Run  Terminal  Help',w)+reset);
    const section=this.panel==='commands'?'COMMAND PALETTE · '+this.commandQuery+'█':
      this.panel==='explorer'?'EXPLORER · '+this.folder:
      this.panel==='git'?'SOURCE CONTROL':this.panel==='git-diff'?'DIFF · '+this.diffPath:
      this.panel==='terminal'?'TERMINAL':this.panel==='search-input'?'SEARCH':'SEARCH RESULTS';
    lines.push(style(COLORS.bright,COLORS.panelHeader)+line('  '+section+'     Ctrl+P Commands  Ctrl+B Sidebar  Ctrl+Tab Tabs',w)+reset);
    const tabs=this.workspace.documents.map(doc=>(doc===opened?'▰ ':'▱ ')+(doc.buffer.dirty?'● ':'')+doc.name.split('/').at(-1)+' ×').join('  ');
    lines.push(style(COLORS.text,COLORS.tabInactive)+line('  '+(tabs||'Get Started  ·  Open a file from Explorer'),w)+reset);
    const entries=this.panel==='commands'?this.files.map(e=>(e.isDirectory()?'▸ ':'  ')+e.name):this.sidebarEntries();
    if(this.panel==='terminal'&&this.terminalSession&&
       (this.terminalSession.screen.columns!==main||this.terminalSession.screen.rows!==h-5))
      this.terminalSession.resize(Math.max(8,main),Math.max(2,h-5));
    const terminalLines=this.panel==='terminal'?this.terminalSession?.screen.render()||[]:null;
    const available=Math.max(1,h-5);
    const searchPanel=this.panel==='search-input'||this.panel==='search-results';
    const resultRow=this.searchRows.findIndex(r=>r.kind==='match'&&r.resultIndex===this.selected);
    const selectedRow=(this.panel==='search-results'&&this.focus==='results'&&resultRow>=0)
      ?resultRow+6:this.selected;
    if(selectedRow>=0&&selectedRow<this.sidebarOffset)this.sidebarOffset=selectedRow;
    if(selectedRow>=this.sidebarOffset+available)this.sidebarOffset=selectedRow-available+1;
    const language=opened?(opened.name.split('.').at(-1)||'txt'):'txt';
    for(let i=0;i<h-5;i++){
      const n=i+this.sidebarOffset;
      const item=entries[n]??'';
      const row=searchPanel&&n>=6?this.searchRows[n-6]:null;
      const selected=searchPanel?row?.kind==='match'&&row.resultIndex===this.selected:
        this.focus==='explorer'&&n===this.selected;
      const rail=this.kittyGraphics?'':activityArtAt(i+3,h);
      const view=activityViewAt(i+3,h);
      const active=view&&this.activeView===view.id;
      const railText=line(view?(active?'▌':' ')+'  '+rail:'',activity);
      const railStyled=style(active?COLORS.bright:COLORS.muted,COLORS.activity)+railText+reset;
      let left='';
      if(this.showSidebar){
        const header=searchPanel&&(n===0||n===5);
        const focused=searchPanel&&((n===1&&this.focus==='search'&&this.searchField==='query')||
          (n===2&&this.focus==='search'&&this.searchField==='replacement'));
        const bg=selected?COLORS.selection:focused?COLORS.input:header?COLORS.panelHeader:COLORS.sidebar;
        const foreground=selected?COLORS.bright:row?.kind==='file'?COLORS.accent:
          header?COLORS.bright:focused?COLORS.bright:COLORS.muted;
        let label='  '+item;
        if(!searchPanel&&this.panel==='explorer'){
          const entry=this.files[n];
          if(entry){
            const icon=fileIcon(entry.name,entry.isDirectory());
            label='  '+icon+' '+entry.name;
          }
        }
        const shown=line(label,sidebar);
        left=style(foreground,bg,header)+shown+reset;
        if(row?.kind==='match'&&this.searchQuery){
          // A matching result remains a normal hit-target, with contrast for its filename group.
          left=style(selected?COLORS.bright:COLORS.text,bg)+shown+reset;
        }
      }
      const source=this.panel==='terminal'?(terminalLines?.[i]??''):
        this.panel==='git-diff'?(this.diffLines?.[i+this.scrollRow]??''):(opened?.buffer.line(i+this.scrollRow)??'');
      const code= this.panel==='terminal'?line(source,main):
        this.panel==='git-diff'?line(source,main):
        opened?(line(String(i+1+this.scrollRow).padStart(4)+' │ ',6)+
          line(source,Math.max(0,main-6))):line('',main);
      const editorRight=opened&&this.panel!=='terminal'&&this.panel!=='git-diff'?
        style(COLORS.gutter,COLORS.editor)+line(String(i+1+this.scrollRow).padStart(4)+' │ ',6)+
        rgb(COLORS.editor,true)+paintCodeLine(source,Math.max(0,main-6),language)+reset:
        style(COLORS.text,COLORS.editor)+code+reset;
      lines.push(railStyled+left+
        style(COLORS.muted,COLORS.editor)+'│ '+reset+editorRight);
    }
    if(this.panel==='commands'){
      const width=Math.max(16,Math.min(w-8,72)),start=Math.max(0,Math.floor((w-width)/2));
      const matches=this.commands.search(this.commandQuery).slice(0,7);
      const overlay=(text,selected=false)=>{
        const prefix=' '.repeat(start),content=line(text,width),right=' '.repeat(Math.max(0,w-start-width));
        return style(COLORS.text,COLORS.sidebar)+prefix+
          style(selected?COLORS.bright:COLORS.text,selected?COLORS.selection:COLORS.input)+content+
          style(COLORS.text,COLORS.sidebar)+right+reset;
      };
      for(let j=0;j<Math.min(9,Math.max(0,h-8));j++){
        const text=j===0?'> '+this.commandQuery+'█':j===1?'  Command Palette':
          matches[j-2]?'  '+(j-2===this.selected?'› ':'  ')+matches[j-2].label:'';
        if(4+j<lines.length)lines[4+j]=overlay(text,j-2===this.selected);
      }
    }
    lines.push(style(COLORS.muted,COLORS.panelHeader)+line('  '+this.status,w)+reset);
    const position=opened?'Ln '+(opened.buffer.row+1)+', Col '+(opened.buffer.column+1):'';
    lines.push(style(COLORS.bright,COLORS.status)+line('  ◇ VS Code TUI    '+position+'     UTF-8     '+(opened?language:'Plain Text')+'    Ctrl+Q Back',w)+reset);
    process.stdout.write(CLEAR+lines.join('\n'));
    if(this.kittyGraphics)process.stdout.write(activityImages(h,this.activeView));
    if(opened&&this.focus==='editor'){
      const b=opened.buffer;
      const row=Math.min(h-6,Math.max(0,b.row-this.scrollRow));
      const col=Math.min(w,Math.max(1,activity+sidebar+2+6+b.column));
      process.stdout.write(`\x1b[${row+4};${col+1}H`+SHOW);
    }else if(this.panel==='terminal'&&this.terminalSession?.alive){
      const b=this.terminalSession.screen;
      const row=Math.min(h-6,Math.max(0,b.y));
      const col=Math.min(w,Math.max(1,activity+sidebar+2+b.x));
      process.stdout.write(`\x1b[${row+4};${col+1}H`+SHOW);
    }else process.stdout.write(HIDE);
  }
  close() {
    if(this.closed)return;
    this.closed=true;
    this.commands.dispose();
    if(this.mouseInput)process.stdin.off('data',this.mouseInput);
    this.inputRouter?.close();
    if(this.terminalPaintTimer)clearTimeout(this.terminalPaintTimer);
    this.terminalSession?.close();
    this.workspace.dispose();
    if(this.handle)this.keyboardInput?.off('keypress',this.handle);
    this.keyboardInput?.destroy();
    if(this.resize)process.stdout.off('resize',this.resize);
    if(process.stdin.isTTY)process.stdin.setRawMode(false);
    process.stdin.pause();
    if(this.kittyGraphics) process.stdout.write('\x1b_Ga=d,d=A,q=2;\x1b\\');
    process.stdout.write(RESTORE+SHOW+'\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?1049l');
  }
}
