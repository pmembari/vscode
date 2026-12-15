// VS Code Codicon identities from src/vs/base/common/codicons.ts.
// The font is not available in Node's terminal renderer, so this module provides
// restrained fallback characters without decorative boxes or fake interactivity.
export const ACTIVITY_VIEWS = Object.freeze([
  { id: 'explorer', label: 'Explorer', codicon: 'files', fallback: '▤', shortcut: 'Ctrl+O', available: true },
  { id: 'search', label: 'Search', codicon: 'search', fallback: '⌕', shortcut: 'Ctrl+F', available: true },
  { id: 'source', label: 'Source Control', codicon: 'source-control', fallback: '⑂', shortcut: 'Ctrl+G', available: true },
  { id: 'debug', label: 'Run and Debug', codicon: 'debug-alt', fallback: '▷', available: false },
  { id: 'extensions', label: 'Extensions', codicon: 'extensions', fallback: '▦', available: false },
  { id: 'testing', label: 'Testing', codicon: 'beaker', fallback: '◈', available: false },
  { id: 'remote', label: 'Remote Explorer', codicon: 'remote', fallback: '◇', available: false },
  { id: 'terminal', label: 'Terminal', codicon: 'terminal', fallback: '›_', available: false },
  { id: 'settings', label: 'Settings', codicon: 'settings-gear', fallback: '⚙', available: false },
]);
export const RAIL_WIDTH = 6;
export const RAIL_START_ROW = 3;
export const RAIL_ITEM_ROWS = 3;
export function activityViewAt(row, height = 28) {
  if (!Number.isInteger(row) || row < RAIL_START_ROW || row >= height - 2) return null;
  if (row >= height - 4) return ACTIVITY_VIEWS.at(-1);
  const rowSize = height < 35 ? 2 : RAIL_ITEM_ROWS;
  const index = Math.floor((row - RAIL_START_ROW) / rowSize);
  return ACTIVITY_VIEWS[index] && index < ACTIVITY_VIEWS.length - 1
    ? ACTIVITY_VIEWS[index] : null;
}
export function activityGlyphAt(row, height = 28) {
  const view = activityViewAt(row, height);
  if (!view) return '';
  if (view.id === 'settings') return row === height - 3 ? view.fallback : '';
  const rowSize = height < 35 ? 2 : RAIL_ITEM_ROWS;
  return (row - RAIL_START_ROW) % rowSize === Math.floor(rowSize / 2) ? view.fallback : '';
}
export function activityArtAt(row, height = 28) {
  return activityGlyphAt(row, height);
}
export function unavailableViewMessage(view) {
  return view.available ? '' : view.label + ' requires original VS Code services not yet ported to the terminal';
}
