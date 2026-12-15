// Search controls written using a browser-style subset of VS Code's view code.
// This source is compiled to terminal elements at BUILD TIME, not at launch.
export function createSearchControls(tui: unknown, actions: {
  query: string;
  onInput: (query: string) => void;
  onSearch: (query: string) => void;
}) {
  const root = document.createElement('section');
  const input = document.createElement('input');
  input.value = actions.query;
  input.addEventListener('input', () => actions.onInput(input.value));
  const button = document.createElement('button');
  button.textContent = 'Find in Files';
  button.addEventListener('click', () => actions.onSearch(input.value));
  root.appendChild(input);
  root.appendChild(button);
  return root;
}
