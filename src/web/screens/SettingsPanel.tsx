/**
 * GUI, Settings panel: the one place where the Player sets Global configuration, on both screens. Its rows, from top
 * to bottom, are the Music playback row, the Music volume row, the Sounds volume row, the Tutorials row, one row for each other
 * setting except those set elsewhere, the Tools row, and the Changed settings row. On
 * both screens it opens from a Settings button as a dialog over a Scrim with no buttons at its bottom, closed with its
 * close control or the Escape key.
 */
import { useEffect, useRef, useState } from 'react';
import { changedSettingLine, changedSettings } from '../changed-settings.ts';
import { askToConfirm } from '../confirm.ts';
import { groupDigits } from '../format.ts';
import { SCREEN_LIMIT_LABEL, SCREEN_LIMIT_SETTING } from '../screen-limit.ts';
import { SCREEN_LIMIT_KEY } from '../screen-limit-key.ts';
import { playSound } from '../sound-player.ts';
import { SOUND, soundSettings } from '../sounds.ts';
import { act, resetAllSettings, resetSetting, theEngine, type Snapshot } from '../store.ts';
import { Button, CloseControl, NumberField, VolumeSlider } from '../ui.tsx';
import { MusicControl, MusicVolumeSlider, Speaker } from './MusicControl.tsx';
import { TutorialsCheckbox } from './TutorialsCheckbox.tsx';

/**
 * GUI, Settings panel: these settings have no rows of their own beyond the Music playback, Music volume, Sounds volume, and
 * Tutorials rows.
 */
const OWN_ROWS = new Set(['musicOn', 'musicVolume', 'soundsOn', 'soundsVolume', 'tutorialsOn']);

/**
 * GUI, Settings panel, Other settings: a setting that a control elsewhere sets where the Player uses it has no row,
 * e.g. Autopilot Turns, the settings of the developer tools, or whether the Side panel is hidden.
 */
const SET_ELSEWHERE = new Set([
  'autopilotTurns',
  'autopilotControlsExpanded',
  'autopilotAi',
  'autopilotQuickCombats',
  'devModeOn',
  'revealHiddenContentOn',
  'combatSimulatorSetup',
  'simulatorsShown',
  'combatSimulatorViewOptions',
  'tacticsSimulatorViewOptions',
  'missionScreenViewOptions',
  'shootingSimulatorOptions',
  'autopilotSimulatorSetup',
  'triedVariant',
  'customCombatMaps',
  'sidePanelHidden',
  'globeDevastationControlsShown',
  'lastTurnsCharts',
  'artworkTuning',
  'combatReplayOptionsShown',
  'combatReplayAttackerMark',
  'agentsHideExhausted',
  'agentsHideRecovering',
  'agentsViewLayout',
  'deployHideExhausted',
  'deployHideRecovering',
  // TUTOR, Tutorials settings: values the GUI records rather than settings the Player sets.
  'playerTurnCount',
  'tutorialProgress',
]);

/** The label of the checkbox of a setting that is on or off; VIS, Screen limit names the Screen limit's. */
const CHECKBOX_LABELS: Readonly<Record<string, string>> = {
  screenLimit: SCREEN_LIMIT_LABEL,
  // CSCR, Autopilot settings, and QSIM, Opening the Quick combat simulator: the checkboxes their Set by columns name.
  autopilotControlsShown: 'Show Autopilot controls',
  combatSimulatorShown: 'Show Quick combat simulator on the Main menu',
};

/**
 * GUI, Changed settings: one line per setting whose stored value overrides its Game build default, with Reset. The row
 * opens collapsed, its toggle giving how many settings are changed; expanding it shows the lines.
 */
function ChangedSettingsRow({ snapshot }: { snapshot: Snapshot }) {
  const { session } = theEngine();
  const changed = changedSettings(snapshot.configuration.settings);
  const stored = snapshot.configuration.settings.filter((setting) => setting.stored);
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="settings-row settings-changed" data-testid="changed-settings">
      <button
        type="button"
        className="changed-settings-toggle"
        aria-expanded={expanded}
        data-testid="changed-settings-toggle"
        // SOUNDS, Select click, Expand or collapse: as the toggle of the Autopilot controls.
        data-sound="select"
        onClick={() => {
          setExpanded(!expanded);
        }}
      >
        {expanded ? '▾' : '▸'} Changed settings ({groupDigits(changed.length)})
      </button>
      {!expanded ? null : changed.length === 0 ? (
        <div className="muted">Every setting is at its default.</div>
      ) : (
        <ul className="changed-settings">
          {changed.map((setting) => (
            <li key={setting.setting} className="changed-setting">
              <span>{changedSettingLine(setting)}</span>
              <Button
                testId={`changed-reset-${setting.setting}`}
                onClick={() => {
                  act(() => session.globalConfiguration.reset(setting.setting));
                }}
              >
                Reset
              </Button>
            </li>
          ))}
        </ul>
      )}
      {/* GUI, Changed settings: the expanded row ends with "Reset all to defaults", which removes every stored value of
          Global configuration, including those the GUI records, so that the game looks as on opening it first. */}
      {!expanded ? null : (
        <div className="changed-settings-reset-all">
          <Button
            kind="danger"
            testId="reset-all-settings"
            disabledReason={stored.length === 0 ? 'Every setting is at its default.' : null}
            onClick={() => {
              void askToConfirm({
                title: 'Reset all settings?',
                body: 'Every setting returns to its default and every Tutorial bubble comes back, as when you first opened the game. Campaign saves stay as they are.',
                confirm: 'Reset all',
                irreversible: true,
              }).then((confirmed) => {
                if (confirmed) {
                  void resetAllSettings();
                }
              });
            }}
          >
            Reset all to defaults
          </Button>
        </div>
      )}
    </div>
  );
}

/** SOUNDS, Sound settings: the Sounds toggle and the Sounds volume slider, in one row labelled Sounds volume. */
function SoundsRow({ snapshot }: { snapshot: Snapshot }) {
  const { session } = theEngine();
  const { on, volume } = soundSettings(snapshot.configuration.settings);
  const [dragging, setDragging] = useState<number | null>(null);
  return (
    <div className="settings-row">
      <div>Sounds volume</div>
      <div className="settings-input">
        {/* SOUNDS, Main click: turning Sounds on plays main-click, and turning them off plays no Sound. */}
        <button
          type="button"
          className="btn btn-plain speaker-toggle"
          aria-label={on ? 'Sounds on' : 'Sounds off'}
          aria-pressed={on}
          title={on ? 'Turn Sounds off' : 'Turn Sounds on'}
          data-testid="sounds-toggle"
          data-sound="none"
          onClick={() => {
            if (!on) {
              playSound(SOUND.main, { volume });
            }
            act(() => session.globalConfiguration.set('soundsOn', !on));
          }}
        >
          <Speaker off={!on} />
        </button>
        <VolumeSlider
          label="Sounds volume"
          testId="sounds-volume"
          value={dragging ?? volume}
          onDrag={setDragging}
          onRelease={() => {
            if (dragging === null) {
              return;
            }
            const value = dragging;
            setDragging(null);
            // SOUNDS, Sound settings: on release main-click plays at the new Sounds volume, unless Sounds are off.
            if (on) {
              playSound(SOUND.main, { volume: value });
            }
            if (value !== volume) {
              // A rejected value leaves the row showing the previous one, which the snapshot still holds.
              act(() => session.globalConfiguration.set('soundsVolume', value));
            }
          }}
        />
      </div>
    </div>
  );
}

const ENGAGED = 'Unavailable while Autopilot is engaged.';

/** GUI, Settings panel, Tools: what its buttons open; `onDeveloper` is null on the Main menu. */
interface SettingsTools {
  readonly onShortcuts: () => void;
  readonly onDeveloper: (() => void) | null;
}

function SettingsRows(props: { snapshot: Snapshot; tools: SettingsTools }) {
  const { snapshot, tools } = props;
  const { session } = theEngine();
  const onCampaign = tools.onDeveloper !== null;
  // CSCR, Autopilot settings: the "Show Autopilot controls" checkbox is disabled while an Autopilot engagement is
  // active, so that the Stop button never leaves the screen while it is needed.
  const lockedBy = (name: string): string | null =>
    name === 'autopilotControlsShown' && snapshot.status.autopilot !== null ? ENGAGED : null;
  return (
    <>
      {/* MUSIC, Music control in the Settings panel: the Music playback row, on both screens. */}
      <div className="settings-row settings-music">
        <div>Music playback</div>
        <MusicControl snapshot={snapshot} testIdPrefix="settings-" />
      </div>
      {/* MUSIC, Music volume slider: the Music volume row holds the Music volume slider alone. */}
      <div className="settings-row">
        <div>Music volume</div>
        <div className="settings-input">
          <MusicVolumeSlider snapshot={snapshot} />
        </div>
      </div>
      <SoundsRow snapshot={snapshot} />
      {/* TUTOR, Tutorials settings: the Tutorials checkbox, then the neutral button that empties Tutorial progress, so
          that every bubble is new again; it leaves the Player Turn count as it is. */}
      <div className="settings-row">
        <div>Tutorials</div>
        <div className="settings-input">
          <TutorialsCheckbox snapshot={snapshot} label="Tutorials enabled" testId="settings-tutorials" />
          <Button
            testId="reset-tutorials"
            onClick={() => {
              void resetSetting('tutorialProgress');
            }}
          >
            Reset tutorials
          </Button>
        </div>
      </div>
      {snapshot.configuration.settings
        .filter((setting) => !OWN_ROWS.has(setting.setting) && !SET_ELSEWHERE.has(setting.setting))
        // GUI, Settings panel, Other settings: the settings that are on or off first, then those with a number; the
        // sort is stable, so each keeps the order of the Global configuration table.
        .toSorted(
          (a, b) =>
            Number(typeof b.gameBuildDefault === 'boolean') - Number(typeof a.gameBuildDefault === 'boolean'),
        )
        .map((setting) => (
          <div key={setting.setting} className="settings-row">
            {typeof setting.gameBuildDefault === 'boolean' ? null : (
              <div>
                {setting.name}
                <span className="hint">{setting.permitted}</span>
              </div>
            )}
            {typeof setting.gameBuildDefault === 'boolean' ? (
              // A setting that is on or off is set with a checkbox; the Changed settings row resets it. VIS, Inputs: the
              // row holds the checkbox alone, at its left, so that its label is the only name of the setting.
              <label
                className="check-label"
                title={
                  lockedBy(setting.setting) ??
                  // VIS, Screen limit: the tooltip of its checkbox names Ctrl+X.
                  (setting.setting === SCREEN_LIMIT_SETTING
                    ? `${SCREEN_LIMIT_LABEL} · Shortcut: ${SCREEN_LIMIT_KEY}`
                    : undefined)
                }
              >
                <input
                  type="checkbox"
                  data-testid={`setting-${setting.setting}`}
                  checked={setting.effectiveValue === true}
                  disabled={lockedBy(setting.setting) !== null}
                  onChange={(event) => {
                    act(() => session.globalConfiguration.set(setting.setting, event.target.checked));
                  }}
                />
                {CHECKBOX_LABELS[setting.setting] ?? setting.name}
              </label>
            ) : (
              <div className="actions">
                {setting.stored ? (
                  <Button
                    onClick={() => {
                      act(() => session.globalConfiguration.reset(setting.setting));
                    }}
                  >
                    Reset to{' '}
                    {typeof setting.gameBuildDefault === 'number'
                      ? groupDigits(setting.gameBuildDefault)
                      : setting.gameBuildDefault}
                  </Button>
                ) : null}
                <NumberField
                  label={setting.name}
                  testId={`setting-${setting.setting}`}
                  stored={String(setting.effectiveValue)}
                  onCommit={(text) => {
                    act(() =>
                      text === ''
                        ? session.globalConfiguration.reset(setting.setting)
                        : session.globalConfiguration.set(setting.setting, Number(text)),
                    );
                  }}
                />
              </div>
            )}
          </div>
        ))}
      <div className="settings-row">
        <div>Tools</div>
        <div className="actions">
          {/* VIS, Buttons: the ? and ` keys open the same views from the Campaign screen, so only there do the buttons
              show them. */}
          <Button
            testId="open-shortcuts"
            {...(onCampaign ? { keyHint: '?' } : {})}
            onClick={tools.onShortcuts}
          >
            Keyboard shortcuts
          </Button>
          {/* GUI, Settings panel, Tools: on the Main menu the developer tools button is disabled, because the
              developer tools act on the Current campaign. */}
          <Button
            testId="open-developer"
            {...(onCampaign ? { keyHint: '`' } : {})}
            disabledReason={tools.onDeveloper === null ? 'Start or load a Campaign first.' : null}
            onClick={() => {
              tools.onDeveloper?.();
            }}
          >
            Developer tools
          </Button>
        </div>
      </div>
      <ChangedSettingsRow snapshot={snapshot} />
      {snapshot.configuration.problems.map((problem) => (
        <p key={problem} className="warning-text">
          {problem}
        </p>
      ))}
    </>
  );
}

/** GUI, Settings panel: the cogwheel of a Settings button. */
export function Cogwheel() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

/**
 * GUI, Settings panel: the dialog opened from the Settings button of the Main menu's header or the Campaign screen's
 * status bar, the same on both screens but for the developer tools button, disabled on the Main menu.
 */
export function SettingsDialog(props: { snapshot: Snapshot; onClose: () => void; tools: SettingsTools }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialog.current?.querySelector<HTMLButtonElement>('.close-control')?.focus();
  }, []);
  return (
    <div className="scrim">
      <div
        ref={dialog}
        className="dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        data-testid="settings"
      >
        <header className="dialog-head">
          <h2 id="settings-title">Settings</h2>
        </header>
        <CloseControl testId="close-settings" onClose={props.onClose} />
        <div className="dialog-body settings-body">
          <SettingsRows snapshot={props.snapshot} tools={props.tools} />
        </div>
      </div>
    </div>
  );
}
