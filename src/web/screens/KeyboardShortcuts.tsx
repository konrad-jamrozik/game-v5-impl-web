/**
 * CSCR, Keyboard shortcuts: the dialog that lists every keyboard shortcut of the Campaign screen, opened from the Tools
 * row of the Settings panel on both screens, and by the ? key on the Campaign screen.
 */
import { Fragment } from 'react';
import { CloseControl } from '../ui.tsx';

/**
 * CSCR, Keyboard shortcuts: every keyboard shortcut of the Campaign screen, one row each: its keys, each drawn in a
 * keycap, the text between two keys, "/" for keys that share one description, and what the keys do.
 */
const SHORTCUTS: readonly {
  readonly keys: readonly string[];
  readonly between?: string;
  readonly what: string;
}[] = [
  { keys: ['N'], what: 'Advance turn' },
  {
    keys: ['U', 'R'],
    what: 'Undo or redo one action, or, when no action of this Turn is left to undo or redo, a whole Turn or Autopilot engagement',
  },
  { keys: ['R'], what: 'While the Quick combat replay is shown: play the last step again, in place of redo' },
  { keys: ['F5'], what: 'Save the Campaign' },
  {
    keys: ['Esc'],
    what: 'Close the topmost open view, or go back to the place a Detail view was reached from',
  },
  { keys: ['V'], what: 'Hide or show the Side panel' },
  { keys: ['Ctrl+X'], what: 'Limit the screen to 1,408 × 784, or stop limiting it' },
  {
    keys: ['1', '0'],
    between: 'to',
    what: 'Open or close a Detail view, in the order of the navigation: 1 to 9, then 0',
  },
  { keys: ['H'], what: 'Hire an Agent' },
  { keys: ['S', 'C', 'T'], what: 'Assign the selected Agents to Standby, Contracting, or Training' },
  {
    keys: ['A'],
    what: 'Check or uncheck Select all in the Agents View or the deployment table of the Missions View',
  },
  { keys: ['Q', 'W'], what: 'Show the previous or next article of the Compendium Article history' },
  { keys: ['S'], what: 'Search article titles in the Compendium; Enter shows the first match' },
  { keys: ['`'], what: 'Developer tools' },
  { keys: ['?'], what: 'Keyboard shortcuts' },
];

/**
 * CSCR, Keyboard shortcuts: a dialog titled Keyboard shortcuts, with its close control and no buttons at its bottom,
 * like the Settings panel. It takes the full width a dialog may have and never scrolls sideways.
 */
export function KeyboardShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="scrim">
      <div
        className="dialog shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        data-testid="shortcuts"
      >
        <header className="dialog-head">
          <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        </header>
        <CloseControl testId="close-shortcuts" onClose={onClose} />
        <div className="dialog-body shortcuts-body">
          <dl className="shortcuts">
            {SHORTCUTS.map((shortcut) => (
              <div key={shortcut.keys.join(' ')} className="shortcut-row">
                <dt>
                  {shortcut.keys.map((key, index) => (
                    <Fragment key={key}>
                      {index === 0 ? null : <span className="keycap-between">{shortcut.between ?? '/'}</span>}
                      <kbd className="keycap">{key}</kbd>
                    </Fragment>
                  ))}
                </dt>
                <dd>{shortcut.what}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
