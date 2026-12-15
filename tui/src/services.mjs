import { CommandsRegistry, getWordAtText, DEFAULT_WORD_REGEXP, matchesFuzzy } from '../generated/core.mjs';

// Terminal actions use the upstream registry and fuzzy matcher. No extension activation.
export class TerminalCommands {
  constructor(actions) {
    this.entries = actions.map(([id,label,run]) => ({id,label,registration:CommandsRegistry.registerCommand(id, () => run())}));
  }
  search(query) {
    return this.entries.filter(e => !query || matchesFuzzy(query,e.label) || matchesFuzzy(query,e.id));
  }
  async execute(id) {
    if (!this.entries.some(e=>e.id===id)) throw new Error('Command unavailable');
    return CommandsRegistry.getCommand(id).handler(undefined);
  }
  dispose() { for (const e of this.entries) e.registration.dispose(); }
}
export function wordAtCursor(buffer) {
  return getWordAtText(buffer.column+1, DEFAULT_WORD_REGEXP, buffer.line(buffer.row), 0);
}
