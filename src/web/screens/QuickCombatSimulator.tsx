/**
 * QSIM: the Quick combat simulator. Two teams, given as the rows of the Combat simulator, fight on the ground of a
 * Combat map: one Quick combat, which its replay then shows on the whole screen, or a hundred, whose odds it tells. It
 * has no Campaign and keeps nothing but its setup, in Global configuration.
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
  encodeSetup,
  firstSetup,
  foughtOf,
  heldBySeed,
  holdsSetupSeed,
  keptSetup,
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
import { setSetting, settingValue, useSnapshot } from '../store.ts';
import { fightContentOf, type FightContent } from '../tactical-combat/fight-content.ts';
import { Button, CloseControl, letGo, typingIn } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { TeamSide } from './CombatSetup.tsx';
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

export function QuickCombatSimulator({ onClose }: { onClose: () => void }) {
  const { rules } = useTried();
  const { tools } = fightContentOf(rules);
  const content = useMemo(() => simulatorContentOf(tools), [tools]);
  return content === null ? (
    <main className="simulator">
      <CloseControl testId="simulator-close" onClose={onClose} />
      <p className="warning-text">The Quick combat simulator could not read the Game build.</p>
    </main>
  ) : (
    <Simulator tools={tools} rules={rules} content={content} onClose={onClose} />
  );
}

function Simulator({
  tools,
  rules,
  content,
  onClose,
}: {
  tools: FightContent['tools'];
  /** VARIANT: what is tried, whose the tools and the content are; null for the game as it is. */
  rules: RulesVariant | null;
  content: SimulatorContent;
  onClose: () => void;
}) {
  // QSIM, Teams: it opens with its setup as the Player last left it.
  const configuration = useSnapshot().configuration;
  const [setup, setSetup] = useState<SimulatorSetup>(() =>
    keptSetup(content, settingValue(configuration, 'combatSimulatorSetup')),
  );
  const encoded = encodeSetup(setup);
  const [kept, setKept] = useState(encoded);
  useEffect(() => {
    if (encoded !== kept) {
      setKept(encoded);
      void setSetting('combatSimulatorSetup', encoded === encodeSetup(firstSetup(content)) ? '' : encoded);
    }
  }, [content, encoded, kept]);

  const [fought, setFought] = useState<{ number: number; report: QuickCombatReport } | null>(null);
  const [replayShown, setReplayShown] = useState(false);
  // What the setup and the Variant were when the odds were told or a Fight was rejected: neither says anything of others.
  const asked = `${encoded} ${JSON.stringify(rules)}`;
  const [odds, setOdds] = useState<{ of: string; totals: QuickCombatTotals } | null>(null);
  const [problem, setProblem] = useState<{ of: string; message: string } | null>(null);

  // QSIM, Opening the Quick combat simulator: the Escape key closes the replay, or else the simulator.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !typingIn(event.target)) {
        event.preventDefault();
        playSound(SOUND.back);
        if (replayShown) {
          setReplayShown(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, replayShown]);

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
      <CloseControl testId="simulator-close" title="Back to the Main menu" onClose={onClose} />
      <header className="simulator-head">
        <h1>Quick combat simulator</h1>
        <VariantChoice />
      </header>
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
                  setSetup((was) => withSide(content, was, side, next));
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
                  const map = event.target.value;
                  playSound(SOUND.select);
                  setSetup((was) => ({ ...was, map }));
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
                const text = event.target.value;
                setSetup((was) => withSeed(content, was, text, rules));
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
                setSetup((was) => withNewSeed(was, Math.random()));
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
