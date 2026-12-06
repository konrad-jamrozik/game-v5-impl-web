/**
 * VIS, Screen limit: Ctrl+X turns the Screen limit on and off on every screen, except while a text field has the
 * focus, where Ctrl+X cuts its text. The Window check swallows every key while its dialog stands, this one too.
 */
import { SCREEN_LIMIT_SETTING, screenLimitOn } from './screen-limit.ts';
import { setSetting, snapshot } from './store.ts';

/** VIS, Keyboard shortcuts: how a tooltip names the key, e.g. "Limit the screen to 1,408 × 784 · Shortcut: Ctrl+X". */
export const SCREEN_LIMIT_KEY = 'Ctrl+X';

/** Whether a key press is Ctrl+X, the Command key standing for Ctrl on a Mac. */
export function isScreenLimitKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): boolean {
  return (
    (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'x'
  );
}

export function installScreenLimitKey(target: Document): () => void {
  const listener = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !isScreenLimitKey(event)) {
      return;
    }
    const element = event.target instanceof Element ? event.target : null;
    if (
      element?.closest(
        'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]',
      )
    ) {
      return;
    }
    event.preventDefault();
    void setSetting(SCREEN_LIMIT_SETTING, !screenLimitOn(snapshot().configuration.settings));
  };
  target.addEventListener('keydown', listener);
  return () => {
    target.removeEventListener('keydown', listener);
  };
}
