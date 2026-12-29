/**
 * QSIM: the Quick combat simulator, which the Combat simulator shows for Quick combats. Its two teams fight on the ground of
 * a Combat map: one Quick combat, which its replay then shows on the whole screen, or a hundred, whose odds it tells.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  SIDES,
  type CombatOutcome,
  type QuickCombatReport,
  type QuickCombatTotals,
  type RulesVariant,
  type Side,
} from '../../engine/index.ts';
import { isPlayedAlike } from '../../simulators/variants/variant.ts';
import { groupDigits } from '../format.ts';
import {
  foughtOf,
  heldBySeed,
  holdsSetupSeed,
  optionsOfSetup,
  setupOfOptions,
  simulatorContentOf,
  withNewSeed,
  withSeed,
  withSide,
  type HeldBySeed,
  type SimulatorContent,
  type SimulatorSetup,
} from '../quick-combat/simulator.ts';
import { ratingsRatioText } from '../quick-combat/replay.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { fightContentOf, type FightContent } from '../tactical-combat/fight-content.ts';
import { VIEW_OPTIONS_SETTING, type ViewOptions } from '../tactical-combat/view-options.ts';
import { Button, CloseControl, letGo, typingIn } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { CombatKindSwitch } from './CombatKindSwitch.tsx';
import { TeamSide } from './CombatSetup.tsx';
import { useViewOptions } from './fight/use-view-options.ts';
import { QuickCombatOnScreen } from './QuickCombatReplay.tsx';
import { VariantChoice } from './VariantChoice.tsx';

/** QSIM, Odds: how many Quick combats its button fights. */
const ODDS_FIGHTS = 100;

const OUTCOMES: readonly { readonly outcome: CombatOutcome; readonly tone: string }[] = [
  { outcome: 'Won', tone: 'tone-good' },
  { outcome: 'Retreated', tone: 'tone-warning' },
  { outcome: 'Wiped', tone: 'tone-bad' },
];

const SIDE_WORDS: Readonly<Record<Side, string>> = { agents: 'Agents', enemies: 'Enemies' };

/** QSIM, Odds: how the Quick combats of the same two teams ended, and what they cost each side on average. */
function Odds({ totals }: { totals: QuickCombatTotals }) {
  const { fought, outcomes, fallen } = totals;
  const mean = (count: number): string => (count / fought).toFixed(2);
  return (
    <>
      <table className="quick-odds" data-testid="sim-odds">
        <tbody>
          {OUTCOMES.map(({ outcome, tone }) => (
            <tr key={outcome}>
              <th scope="row">{outcome}</th>
              <td className={`figure ${tone}`}>
                {groupDigits(outcomes[outcome])} of {groupDigits(fought)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="quick-odds" data-testid="sim-fallen">
        <thead>
          <tr>
            <th scope="col">On average</th>
            <th scope="col">Dead</th>
            <th scope="col">Incapacitated</th>
          </tr>
        </thead>
        <tbody>
          {SIDES.map((side) => (
            <tr key={side}>
              <th scope="row">{SIDE_WORDS[side]}</th>
              <td className="figure">{mean(fallen[side].dead)}</td>
              <td className="figure">{mean(fallen[side].incapacitated)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** QSIM, Seed: what the Seed field holds in place of the rows, and why the rows do not hold it. */
function heldText(held: HeldBySeed, map: string, tried: RulesVariant | null): string {
  const { agents, enemies, variant } = held;
  const who = `The Seed field holds a Tactical setup seed of ${groupDigits(agents)} Agents and ${groupDigits(enemies)} Enemies on ${map}.`;
  return isPlayedAlike(variant, tried)
    ? `${who} No row can make all of them, e.g. an Agent who has trained, so they fight just as it holds them.`
    : `${who} They fight as it says, with ${variant === null ? 'the game as it is' : `the Variant ${variant.name}`}.`;
}

interface OnScreen {
  /** Switches to Tactical combats of what is set up here. */
  readonly onTactical: (shared: Partial<ViewOptions>) => void;
  readonly onClose: () => void;
}

export function QuickCombatSimulator(on: OnScreen) {
  const { rules } = useTried();
  const { tools } = fightContentOf(rules);
  const content = useMemo(() => simulatorContentOf(tools), [tools]);
  return content === null ? (
    <main className="simulator">
      <CloseControl testId="combat-simulator-close" escape={false} onClose={on.onClose} />
      <p className="warning-text">The Quick combat simulator could not read the Game build.</p>
    </main>
  ) : (
    <Simulator tools={tools} rules={rules} content={content} {...on} />
  );
}

function Simulator({
  tools,
  rules,
  content,
  onTactical,
  onClose,
}: OnScreen & {
  tools: FightContent['tools'];
  /** VARIANT: what is tried, whose the tools and the content are; null for the game as it is. */
  rules: RulesVariant | null;
  content: SimulatorContent;
}) {
  // QSIM, Teams: the setup is that of the Combat simulator, which opens as it was last left.
  const { options, setOptions } = useViewOptions(VIEW_OPTIONS_SETTING);
  const setup = useMemo(() => setupOfOptions(content, options), [content, options]);
  const setSetup = (next: SimulatorSetup) => {
    setOptions(optionsOfSetup(setup, next));
  };

  const [fought, setFought] = useState<{ number: number; report: QuickCombatReport } | null>(null);
  const [replayShown, setReplayShown] = useState(false);
  // What the setup and the Variant were when the odds were told or a Fight was rejected: neither says anything of others.
  const asked = JSON.stringify([setup, rules]);
  const [odds, setOdds] = useState<{ of: string; totals: QuickCombatTotals } | null>(null);
  const [problem, setProblem] = useState<{ of: string; message: string } | null>(null);

  // QSIM, Layout, and CSIM, Opening the Combat simulator: the Escape key closes the replay, and never the screen.
  useEffect(() => {
    if (!replayShown) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !typingIn(event.target)) {
        event.preventDefault();
        playSound(SOUND.back);
        setReplayShown(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [replayShown]);

  const inForce = useMemo(() => foughtOf(content, setup), [content, setup]);
  const rated = useMemo(() => tools.rateSides(inForce), [tools, inForce]);
  const ratings = rated.ok ? rated.value : null;
  const heldAsItIs = holdsSetupSeed(setup) ? heldBySeed(setup.seed) : null;
  const mapName = (id: string): string => content.maps.find((map) => map.id === id)?.name ?? id;

  const fight = () => {
    const result = tools.fightQuickCombat(inForce);
    if (!result.ok) {
      setProblem({ of: asked, message: result.error.message });
      return;
    }
    setProblem(null);
    setFought({ number: (fought?.number ?? 0) + 1, report: result.value });
    setReplayShown(true);
  };
  const tellOdds = () => {
    const result = tools.fightQuickCombats(inForce, ODDS_FIGHTS);
    if (!result.ok) {
      setProblem({ of: asked, message: result.error.message });
      return;
    }
    setProblem(null);
    setOdds({ of: asked, totals: result.value });
  };

  if (replayShown && fought !== null) {
    return (
      <main className="simulator" data-testid="quick-combat-simulator">
        <QuickCombatOnScreen
          report={fought.report}
          combatKey={fought.number}
          closeTitle="Back to the teams"
          onClose={() => {
            setReplayShown(false);
          }}
        />
      </main>
    );
  }

  return (
    <main className="simulator quick-simulator" data-testid="quick-combat-simulator">
      {/* The same row of controls as over the Map view, so that the switch stays where it was pressed. */}
      <div className="sim2-bar">
        <div className="sim2-stack">
          <h1>Combat simulator</h1>
          <CombatKindSwitch
            shown="quick"
            onOther={() => {
              // A Combat map that was chosen for the Tactical combats stays theirs, also where no Mission is fought on it.
              onTactical({ teams: setup.teams, ...(options.mapId === '' ? { mapId: setup.map } : {}) });
            }}
          />
        </div>
        <VariantChoice />
        <div className="sim2-stack sim2-stack-right">
          <div className="sim2-stack-row sim2-corner">
            <CloseControl
              testId="combat-simulator-close"
              title="Back to the Main menu"
              escape={false}
              onClose={onClose}
            />
          </div>
        </div>
      </div>
      <div className="quick-simulator-columns">
        <section className="pane quick-simulator-teams" aria-label="Teams">
          {holdsSetupSeed(setup) ? (
            <p data-testid="sim-held-seed">
              {heldAsItIs === null
                ? 'The Seed field holds a Tactical setup seed that cannot be read.'
                : heldText(heldAsItIs, mapName(heldAsItIs.map), rules)}
            </p>
          ) : (
            SIDES.map((side) => (
              <TeamSide
                key={side}
                content={content.setup}
                side={side}
                setup={setup.teams[side]}
                onSetup={(next) => {
                  setSetup(withSide(content, setup, side, next));
                }}
              />
            ))
          )}
        </section>
        <section className="pane quick-simulator-fight" aria-label="Fight">
          {holdsSetupSeed(setup) ? null : (
            <label className="field">
              <span title="What the Quick combat takes from it: how far apart the sides are, how much cover they have, how many of a side can shoot at once, and how often each side shoots first">
                Combat map
              </span>
              <select
                data-testid="sim-map"
                value={setup.map}
                onChange={(event) => {
                  playSound(SOUND.select);
                  setSetup({ ...setup, map: event.target.value });
                  letGo(event);
                }}
              >
                {content.maps.map((map) => (
                  <option key={map.id} value={map.id}>
                    {map.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span title="The same teams with the same seed fight the same Quick combat. A Tactical setup seed, e.g. of a Mission, sets both teams, the Combat map, and the seed">
              Seed
            </span>
            <input
              data-testid="sim-seed"
              value={setup.seed}
              onChange={(event) => {
                setSetup(withSeed(content, setup, event.target.value, rules));
              }}
            />
          </label>
          <div className="quick-simulator-buttons">
            <Button kind="primary" testId="sim-fight" onClick={fight}>
              Fight
            </Button>
            <Button
              testId="sim-new-seed"
              tooltip="Puts another seed into the Seed field, chosen at random"
              onClick={() => {
                setSetup(withNewSeed(setup, Math.random()));
              }}
            >
              New seed
            </Button>
            <Button
              testId="sim-fight-many"
              tooltip={`Fights ${groupDigits(ODDS_FIGHTS)} Quick combats of these two teams, each with a seed of its own, and tells how they ended`}
              onClick={tellOdds}
            >
              Fight {groupDigits(ODDS_FIGHTS)}
            </Button>
          </div>
          {problem === null || problem.of !== asked ? null : (
            <p className="warning-text" data-testid="sim-problem">
              {problem.message}
            </p>
          )}
          <table className="quick-odds" data-testid="sim-ratings">
            <tbody>
              {SIDES.map((side) => (
                <tr key={side}>
                  <th scope="row">Combat rating of the {SIDE_WORDS[side]}</th>
                  <td
                    className={`figure ${side === 'agents' ? 'tone-good' : 'tone-bad'}`}
                    data-testid={`sim-rating-${side}`}
                  >
                    {ratings === null ? '–' : groupDigits(ratings[side])}
                  </td>
                </tr>
              ))}
              <tr>
                <th scope="row">Agents / Enemies</th>
                <td className="figure" data-testid="sim-rating-ratio">
                  {ratings === null ? '–' : ratingsRatioText(ratings)}
                </td>
              </tr>
            </tbody>
          </table>
          {odds === null || odds.of !== asked ? null : <Odds totals={odds.totals} />}
        </section>
      </div>
    </main>
  );
}
