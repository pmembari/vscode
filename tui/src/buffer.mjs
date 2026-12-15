import { PieceTreeTextBufferBuilder, Range } from '../generated/core.mjs';

// Terminal cursor adapter; all document storage and edits use upstream VS Code.
export class DocumentBuffer {
  constructor(text = '') {
    const builder = new PieceTreeTextBufferBuilder();
    builder.acceptChunk(text);
    this.model = builder.finish().create(1).textBuffer;
    this.row = 0;
    this.column = 0;
    this.dirty = false;
  }
  get text() {
    const snapshot = this.model.createSnapshot(true);
    let result = '', chunk;
    while ((chunk = snapshot.read()) !== null) result += chunk;
    return result;
  }
  get lineCount() { return this.model.getLineCount(); }
  line(row) { return row >= 0 && row < this.lineCount ? this.model.getLineContent(row+1) : ''; }
  clamp() {
    this.row = Math.max(0, Math.min(this.row, this.lineCount-1));
    this.column = Math.max(0, Math.min(this.column, this.line(this.row).length));
  }
  move(dr, dc) { this.setCursor(this.row+dr, this.column+dc); }
  setCursor(row, column) { this.row=row; this.column=column; this.clamp(); }
  edit(r,c,er,ec,text) {
    this.model.applyEdits([{range:new Range(r+1,c+1,er+1,ec+1),text,forceMoveMarkers:false}],false,false);
    this.dirty=true;
  }
  insert(text) {
    this.edit(this.row,this.column,this.row,this.column,text);
    const parts=text.split(/\r\n|\r|\n/);
    if(parts.length>1) this.setCursor(this.row+parts.length-1,parts.at(-1).length);
    else this.setCursor(this.row,this.column+text.length);
  }
  newline() { this.insert('\n'); }
  backspace() {
    const r=this.row,c=this.column;
    if(c>0) { this.edit(r,c-1,r,c,''); this.setCursor(r,c-1); }
    else if(r>0) { const end=this.line(r-1).length; this.edit(r-1,end,r,0,''); this.setCursor(r-1,end); }
  }
  del() {
    const r=this.row,c=this.column;
    if(c<this.line(r).length) this.edit(r,c,r,c+1,'');
    else if(r+1<this.lineCount) this.edit(r,c,r+1,0,'');
  }
  dispose() { this.model.dispose(); }
}
