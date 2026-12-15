// The terminal surface uses a small, isolated local document adapter.
// VS Code's piece-tree model remains in src/vs/editor/common/model and is not
// yet linked into this stand-alone Node ESM entry point.
export class DocumentBuffer {
  constructor(text = '') {
    this.lines = text.replace(/\r\n/g, '\n').split('\n');
    this.row = 0;
    this.column = 0;
    this.dirty = false;
  }
  get text() { return this.lines.join('\n'); }
  get lineCount() { return this.lines.length; }
  clamp() {
    this.row = Math.max(0, Math.min(this.row, this.lines.length - 1));
    this.column = Math.max(0, Math.min(this.column, this.lines[this.row].length));
  }
  move(dr, dc) { this.row += dr; this.column += dc; this.clamp(); }
  setCursor(row, column) { this.row = row; this.column = column; this.clamp(); }
  insert(text) {
    const line = this.lines[this.row];
    const left = line.slice(0, this.column), right = line.slice(this.column);
    const chunks = text.split('\n');
    if (chunks.length === 1) {
      this.lines[this.row] = left + chunks[0] + right;
      this.column += chunks[0].length;
    } else {
      this.lines.splice(this.row, 1, left + chunks[0], ...chunks.slice(1, -1), chunks.at(-1) + right);
      this.row += chunks.length - 1;
      this.column = chunks.at(-1).length;
    }
    this.dirty = true;
  }
  newline() { this.insert('\n'); }
  backspace() {
    if (this.column > 0) {
      const row = this.lines[this.row];
      this.lines[this.row] = row.slice(0, this.column - 1) + row.slice(this.column);
      this.column -= 1;
    } else if (this.row > 0) {
      const prev = this.lines[this.row - 1];
      this.column = prev.length;
      this.lines.splice(this.row - 1, 2, prev + this.lines[this.row]);
      this.row--;
    } else return;
    this.dirty = true;
  }
  del() {
    const row = this.lines[this.row];
    if (this.column < row.length) {
      this.lines[this.row] = row.slice(0, this.column) + row.slice(this.column + 1);
    } else if (this.row + 1 < this.lines.length) {
      this.lines.splice(this.row, 2, row + this.lines[this.row + 1]);
    } else return;
    this.dirty = true;
  }
}
