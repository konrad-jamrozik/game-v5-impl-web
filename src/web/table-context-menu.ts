/**
 * VIS, Tables: a right-click on a table never opens the browser's menu. A cell that gives the right-click a meaning,
 * e.g. a Weapon or Armor cell, answers it first; anywhere else in a table it does nothing. A field to type in keeps the
 * browser's menu, which edits its text.
 */
export function installTableContextMenu(target: Document): () => void {
  const listener = (event: MouseEvent): void => {
    const element = event.target instanceof Element ? event.target : null;
    if (element === null || element.closest('table') === null) {
      return;
    }
    if (element.closest('input, textarea, [contenteditable="true"]') !== null) {
      return;
    }
    event.preventDefault();
  };
  target.addEventListener('contextmenu', listener);
  return () => {
    target.removeEventListener('contextmenu', listener);
  };
}
