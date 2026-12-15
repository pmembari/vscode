// Terminal workbench rail definition: draw, mouse targeting and keyboard actions
// share this table. Unported services are visible but never fake success.
export const ACTIVITY_VIEWS = Object.freeze([
  { id: 'explorer', art: ["╭──╮","│▤ │","╰──╯"], label: 'Explorer', glyph: '▤', shortcut: 'Ctrl+O', available: true },
  { id: 'search', art: ["╭──╮","│◯ │","╰─╱╯"], label: 'Search', glyph: '⌕', shortcut: 'Ctrl+F', available: true },
  { id: 'source', art: ["●──●","│  │","●──●"], label: 'Source Control', glyph: '⑂', shortcut: 'Ctrl+G', available: true },
  { id: 'debug', art: ["╭▷ ╮","│  │","╰──╯"], label: 'Run and Debug', glyph: '▷', available: false },
  { id: 'extensions', art: ["╭┬─╮","├┼─┤","╰┴─╯"], label: 'Extensions', glyph: '▦', available: false },
  { id: 'testing', art: ["╭──╮","│ ✓│","╰──╯"], label: 'Testing', glyph: '◈', available: false },
  { id: 'remote', art: ["╭──╮","│◇ │","╰──╯"], label: 'Remote Explorer', glyph: '◇', available: false },
  { id: 'terminal', art: ["╭──╮","│›_│","╰──╯"], label: 'Terminal', glyph: '▣', available: false },
  { id: 'settings', art: ["╭──╮","│⚙ │","╰──╯"], label: 'Settings', glyph: '⚙', available: false },
]);
export const RAIL_WIDTH = 6;
export const RAIL_START_ROW = 3;
export const RAIL_ITEM_ROWS = 3;
export function activityViewAt(row, height = 28) {
  if (!Number.isInteger(row) || row < RAIL_START_ROW || row >= height - 2) return null;
  // Settings is always pinned to the bottom, as in desktop VS Code.
  if (row >= height - 4) return ACTIVITY_VIEWS.at(-1);
  // Compact mode keeps all reachable actions visible on medium-height windows.
  const rowSize=height < 35 ? 2 : RAIL_ITEM_ROWS;
  const index = Math.floor((row - RAIL_START_ROW) / rowSize);
  return ACTIVITY_VIEWS[index] && index < ACTIVITY_VIEWS.length - 1
    ? ACTIVITY_VIEWS[index] : null;
}
export function activityGlyphAt(row, height = 28) {
  const view = activityViewAt(row, height);
  if (!view) return '';
  if (view.id === 'settings') return row === height - 3 ? view.glyph : '';
  const rowSize=height < 35 ? 2 : RAIL_ITEM_ROWS;
  return (row - RAIL_START_ROW) % rowSize === 1 ? view.glyph : '';
}
export function unavailableViewMessage(view) {
  return view.available ? '' : view.label + ' requires original VS Code services not yet ported to the terminal';
}

export function activityArtAt(row, height = 28) {
  const view = activityViewAt(row, height);
  if (!view) return '';
  if (view.id === 'settings') return view.art[row-(height-4)];
  const rowSize=height < 35 ? 2 : RAIL_ITEM_ROWS;
  return view.art[(row - RAIL_START_ROW) % rowSize];
}
