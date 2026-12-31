/**
 * OSIM: the One-on-one simulator. Two Combatants are set up side by side, their Compared Stats stand line by line between
 * them, and below these the counts of their Duels tell who wins how often. What a Duel is and how it is fought is in
 * `simulators/duels/duels.ts`; the Duels are fought in Web Workers by `duels/duel-fights.ts`.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ATTRIBUTES,
  ATTRIBUTE_NAMES,
  COMBAT_MODES,
  COMBAT_MODE_NAMES,
  EXPLOSIVES_CARRIED_MAX,
  GAME_BUILD,
  LEVEL_MAX,
  SIDE_NAMES,
  levelWord,
  type Attribute,
  type CombatMode,
  type TacticalStrain,
} from '../../engine/index.ts';
import {
  DUEL_DISTANCE_LEAST,
  DUEL_DISTANCE_MOST,
  EXHAUSTION_MOST,
  archetypeOf,
  comparedStats,
  countsOf,
  duelCombatantOf,
  leastLevel,
  type ComparedStats,
  type DuelCombatant,
  type DuelSetup,
  type DuelSide,
} from '../../simulators/duels/duels.ts';
import { valuesAnswer, type ResultBasis } from '../../simulators/result-basis.ts';
import {
  MISSIONS_MOST,
  explosiveCountOfText,
  offeredArchetypes,
  type SetupContent,
} from '../../simulators/team-rows.ts';
import { ATTRIBUTE_NOTES, levelText, levelTone } from '../attributes.ts';
import { AttributeIcon } from '../attribute-icon.tsx';
import { barShare, betterOf, comparedLines } from '../duels/compared-lines.ts';
import { fightDuels, stopDuels, useDuels, type DuelsShown } from '../duels/duel-fights.ts';
import { DUEL_COUNTS, DUEL_OPTIONS_SETTING, duelOptionsOf, type DuelOptions } from '../duels/options.ts';
import { groupDigits } from '../format.ts';
import { setSetting, settingValue, useSnapshot } from '../store.ts';
import { fightContentOf } from '../tactical-combat/fight-content.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import { Button, CloseControl, letGo } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { ResultBasisTable } from './ResultBasis.tsx';
import { useSetupContent } from './use-setup-content.ts';
import { VariantChoice } from './VariantChoice.tsx';

/** OSIM, Layout: the side for which each of the two fights. */
const SIDE_OF = { first: 'agents', second: 'enemies' } as const;
const TITLES: Readonly<Record<DuelSide, string>> = { first: 'First Combatant', second: 'Second Combatant' };

/** RBASIS, Combat modes: the name of the Combat mode in which the Duels were fought. */
const BASIS_MODES = { simultaneous: 'Tactical – Simultaneous', turnBased: 'Tactical – Turn-based' } as const;

const SET = ' combat-set';

/**
 * A number field that takes each value that `parse` makes of what is typed, at once, and keeps the text as typed while it
 * has the focus, e.g. a level of "5." on its way to "5.5".
 */
function DraftField(props: {
  label: string;
  testId: string;
  text: string;
  parse: (text: string) => number | null;
  onValue: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  set?: boolean;
  title?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      className={`simulator-number${props.set === true ? SET : ''}`}
      aria-label={props.label}
      title={props.title}
      data-testid={props.testId}
      step={props.step}
      min={props.min}
      max={props.max}
      value={draft ?? props.text}
      onChange={(event) => {
        setDraft(event.target.value);
        const value = props.parse(event.target.value);
        if (value !== null) {
          props.onValue(value);
        }
      }}
      onBlur={() => {
        setDraft(null);
      }}
    />
  );
}

/** What a field holds as a whole number from `least` to `most`; null for anything else. */
const wholeIn =
  (least: number, most: number) =>
  (text: string): number | null => {
    const value = text.trim() === '' ? Number.NaN : Number(text);
    return Number.isInteger(value) && value >= least && value <= most ? value : null;
  };

/** What a field of a level of an Attribute holds, in hundredths, Round down; null for what is no level of it. */
const levelOfText =
  (attribute: Attribute) =>
  (text: string): number | null => {
    const value = text.trim() === '' ? Number.NaN : Number(text);
    const level = Math.floor(value * 100 + 1e-6);
    return Number.isFinite(value) && level >= leastLevel(attribute) && level <= LEVEL_MAX ? level : null;
  };

/** OSIM, Setting up a Combatant: one column, from the Combatant archetype down to the Health left. */
function CombatantColumn(props: {
  content: SetupContent;
  side: DuelSide;
  combatant: DuelCombatant;
  strain: TacticalStrain | null;
  onCombatant: (combatant: DuelCombatant) => void;
}) {
  const { content, side, combatant, onCombatant } = props;
  const archetype = archetypeOf(content, combatant.archetype);
  const isAgent = archetype.side === 'agents';
  const given = duelCombatantOf(content, combatant.archetype, combatant.missions);
  const testId = `osim-${side}`;
  const change = (next: Partial<DuelCombatant>) => {
    onCombatant({ ...combatant, ...next });
  };
  const setLevel = (attribute: Attribute, level: number) => {
    change({ attributes: { ...combatant.attributes, [attribute]: level } });
  };
  return (
    <section className="pane osim-combatant" aria-label={TITLES[side]} data-testid={testId}>
      <h2 className="pane-title">
        {TITLES[side]}{' '}
        <span className="osim-side" style={{ color: MAP_PALETTE.areas[SIDE_OF[side]] }}>
          {SIDE_NAMES[SIDE_OF[side]]}
        </span>
      </h2>
      <div className="osim-who">
        <select
          aria-label={`Combatant archetype of the ${TITLES[side]}`}
          title={archetype.description}
          data-testid={`${testId}-archetype`}
          value={combatant.archetype}
          onChange={(event) => {
            // OSIM, Setting up a Combatant: another Combatant archetype sets everything to what it gives.
            onCombatant(duelCombatantOf(content, event.target.value, 0));
            letGo(event);
          }}
        >
          {offeredArchetypes(content, SIDE_OF[side]).map((group) => (
            <optgroup key={group.side} label={SIDE_NAMES[group.side]}>
              {group.archetypes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {isAgent ? (
          <label className="osim-field" title="How many Missions the Agent has survived">
            <span className="label">Missions</span>
            <DraftField
              label={`Missions of the ${TITLES[side]}`}
              testId={`${testId}-missions`}
              text={String(combatant.missions)}
              parse={wholeIn(0, MISSIONS_MOST)}
              onValue={(missions) => {
                // The Missions give the levels that they make of the Agent, in every Attribute.
                change({
                  missions,
                  attributes: duelCombatantOf(content, combatant.archetype, missions).attributes,
                });
              }}
              min={0}
              max={MISSIONS_MOST}
            />
          </label>
        ) : null}
      </div>
      <table className="simulator-table osim-levels">
        <tbody>
          {ATTRIBUTES.map((attribute) => {
            const level = combatant.attributes[attribute];
            return (
              <tr key={attribute} title={ATTRIBUTE_NOTES[attribute]}>
                <td className="osim-attribute">
                  <AttributeIcon attribute={attribute} />
                  {ATTRIBUTE_NAMES[attribute]}
                </td>
                <td>
                  <DraftField
                    label={`${ATTRIBUTE_NAMES[attribute]} of the ${TITLES[side]}`}
                    testId={`${testId}-${attribute}`}
                    text={levelText(level)}
                    parse={levelOfText(attribute)}
                    onValue={(next) => {
                      setLevel(attribute, next);
                    }}
                    step={0.1}
                    min={leastLevel(attribute) / 100}
                    max={LEVEL_MAX / 100}
                    set={level !== given.attributes[attribute]}
                  />
                </td>
                <td className={`osim-word ${levelTone(level)}`} data-testid={`${testId}-${attribute}-word`}>
                  {levelWord(attribute, level)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="osim-gear">
        <label className="osim-field">
          <span className="label">Weapon</span>
          <select
            className={combatant.weapon === given.weapon ? undefined : SET.trim()}
            aria-label={`Weapon of the ${TITLES[side]}`}
            data-testid={`${testId}-weapon`}
            value={combatant.weapon}
            onChange={(event) => {
              change({ weapon: event.target.value });
              letGo(event);
            }}
          >
            {content.weapons.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="osim-field">
          <span className="label">Armor</span>
          <select
            className={combatant.armor === given.armor ? undefined : SET.trim()}
            aria-label={`Armor of the ${TITLES[side]}`}
            data-testid={`${testId}-armor`}
            value={combatant.armor}
            onChange={(event) => {
              change({ armor: event.target.value });
              letGo(event);
            }}
          >
            {content.armors.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div className="osim-explosives">
          {content.explosives.map((explosive) => (
            <label
              key={explosive.id}
              className="osim-field"
              title={`How many of the ${explosive.name} they carry`}
            >
              <span className="label">{explosive.name}</span>
              <input
                type="number"
                className={`simulator-number${(combatant.explosives[explosive.id] ?? 0) === (given.explosives[explosive.id] ?? 0) ? '' : SET}`}
                aria-label={`${explosive.name} of the ${TITLES[side]}`}
                data-testid={`${testId}-${explosive.id}`}
                min={0}
                max={EXPLOSIVES_CARRIED_MAX}
                step={1}
                value={combatant.explosives[explosive.id] ?? 0}
                onChange={(event) => {
                  const { [explosive.id]: _had, ...others } = combatant.explosives;
                  const count = explosiveCountOfText(event.target.value);
                  change({ explosives: count === 0 ? others : { ...others, [explosive.id]: count } });
                }}
              />
            </label>
          ))}
        </div>
        <label className="osim-field" title="Their exhaustion, in points">
          <span className="label">Exhaustion</span>
          <DraftField
            label={`Exhaustion of the ${TITLES[side]}`}
            testId={`${testId}-exhaustion`}
            text={String(combatant.exhaustion)}
            parse={wholeIn(0, EXHAUSTION_MOST)}
            onValue={(exhaustion) => {
              change({ exhaustion });
            }}
            min={0}
            max={EXHAUSTION_MOST}
            set={combatant.exhaustion !== 0}
          />
        </label>
        <label
          className="osim-field"
          title="The Health that they have left, as a share of the most that they can have"
        >
          <span className="label">Health left, %</span>
          <DraftField
            label={`Health left of the ${TITLES[side]}`}
            testId={`${testId}-health`}
            text={String(combatant.health)}
            parse={wholeIn(1, 100)}
            onValue={(health) => {
              change({ health });
            }}
            min={1}
            max={100}
            set={combatant.health !== 100}
          />
        </label>
        {props.strain === null ? null : (
          <p className="osim-load muted" data-testid={`${testId}-load`}>
            Carries {groupDigits(Math.floor(props.strain.weightHundredths / 10) / 10)} of{' '}
            {groupDigits(Math.floor(props.strain.carryingCapacityHundredths / 10) / 10)} kg
          </p>
        )}
      </div>
    </section>
  );
}

/** OSIM, Compared Stats: one line for each Stat, with a bar from the middle toward each side. */
function ComparedColumn(props: { compared: ComparedStats | null; message: string | null; distance: number }) {
  const lines = props.compared === null ? [] : comparedLines(props.compared, props.distance);
  return (
    <section className="pane osim-compared" aria-label="Compared Stats" data-testid="osim-compared">
      <h2 className="pane-title">Compared Stats</h2>
      {props.message === null ? null : (
        <p className="warning-text" data-testid="osim-compared-message">
          {props.message}
        </p>
      )}
      {lines.map((line) => {
        const better = betterOf(line);
        const bar = (side: DuelSide) => (
          <span
            className={`osim-bar osim-bar-${side}${better === side ? ' osim-better' : ''}`}
            data-testid={`osim-${side}-${line.attribute}-${line.name}`}
          >
            <i style={{ width: `${(100 * barShare(line, side)).toFixed(1)}%` }} />
            <b>{line.texts[side]}</b>
          </span>
        );
        return (
          <div
            key={`${line.attribute}-${line.name}`}
            className="osim-line"
            title={ATTRIBUTE_NOTES[line.attribute]}
          >
            {bar('first')}
            <span className="osim-stat">
              <span className="osim-stat-name">
                <AttributeIcon attribute={line.attribute} />
                {line.name}
              </span>
              <small>
                {line.unit}
                {line.lessIsBetter ? '; less is better' : ''}
              </small>
            </span>
            {bar('second')}
          </div>
        );
      })}
    </section>
  );
}

/** OSIM, Duels: the counts of the Duels that were fought, and how they came about. */
function DuelCounts(props: { duels: DuelsShown; names: Readonly<Record<DuelSide, string>>; old: boolean }) {
  const { asked, fought, running, failure } = props.duels;
  if (asked === null) {
    return null;
  }
  const counts = countsOf(fought);
  const shareOf = (count: number): string =>
    counts.fought === 0 ? '0%' : `${Math.round((100 * count) / counts.fought)}%`;
  const basis: ResultBasis = {
    part: 'Duels',
    combatMode: [BASIS_MODES[asked.setup.mode], `${groupDigits(counts.fought)} Duels`],
    values: valuesAnswer(asked.variantName === null ? null : { name: asked.variantName }, GAME_BUILD),
  };
  const segment = (key: string, count: number) => (
    <i key={key} className={`osim-count-${key}`} style={{ flexGrow: count }} />
  );
  return (
    <div className={`osim-counts${props.old ? ' osim-old' : ''}`} data-testid="osim-counts">
      <p className="osim-progress" data-testid="osim-progress">
        {groupDigits(counts.fought)} of {groupDigits(asked.count)} Duels fought
        {running ? '…' : ''}
        {props.old ? (
          <span className="osim-old-mark" title="These counts are of another setup or of another Variant">
            Old
          </span>
        ) : null}
      </p>
      {failure === null ? null : (
        <p className="warning-text" data-testid="osim-failure">
          {failure}
        </p>
      )}
      {counts.fought === 0 ? null : (
        <>
          <div className="osim-count-bar" aria-hidden="true">
            {segment('first', counts.first)}
            {segment('neither', counts.neither)}
            {segment('second', counts.second)}
          </div>
          <div className="osim-count-lines">
            <span data-testid="osim-first-won">
              {props.names.first} won {groupDigits(counts.first)}, {shareOf(counts.first)}
            </span>
            <span
              data-testid="osim-neither-won"
              title="The first retreated, or the Duel went on too long and was stopped"
            >
              Neither won {groupDigits(counts.neither)}, {shareOf(counts.neither)}
            </span>
            <span data-testid="osim-second-won">
              {props.names.second} won {groupDigits(counts.second)}, {shareOf(counts.second)}
            </span>
            <span data-testid="osim-won-rounds">
              {counts.wonRounds === null
                ? 'No Duel was won.'
                : `A won Duel took ${groupDigits(Math.round(counts.wonRounds * 10) / 10)} Combat rounds on average.`}
            </span>
          </div>
          <p className="muted">The Tactical AI played both sides.</p>
          <ResultBasisTable bases={[basis]} testId="osim-basis" />
        </>
      )}
    </div>
  );
}

export function OneOnOneSimulator({ onClose }: { onClose: () => void }) {
  const { chosen, rules } = useTried();
  const fightContent = fightContentOf(rules);
  const content = useSetupContent(fightContent);
  const { configuration } = useSnapshot();
  const stored = settingValue(configuration, DUEL_OPTIONS_SETTING);
  const options = useMemo(
    () => (content === null ? null : duelOptionsOf(stored, content)),
    [stored, content],
  );
  const setOptions = (next: DuelOptions) => {
    void setSetting(DUEL_OPTIONS_SETTING, JSON.stringify(next));
  };
  const setSetup = (change: Partial<DuelSetup>) => {
    if (options !== null) {
      setOptions({ ...options, setup: { ...options.setup, ...change } });
    }
  };
  const { tools, pieces } = fightContent;
  const setup = options?.setup ?? null;
  // OSIM, Compared Stats: worked out again at every change of a setup, from the start of the first Duel.
  const compared = useMemo(() => {
    if (content === null || setup === null) {
      return { stats: null, message: null };
    }
    try {
      return { stats: comparedStats({ tools, content, pieces }, setup), message: null };
    } catch (error) {
      return { stats: null, message: error instanceof Error ? error.message : String(error) };
    }
  }, [tools, content, pieces, setup]);
  const duels = useDuels();
  // The Duels under way stop when the screen closes; their counts stay.
  useEffect(() => stopDuels, []);

  if (content === null || options === null || setup === null) {
    return (
      <main className="simulator" data-testid="one-on-one-simulator">
        <CloseControl testId="osim-close" onClose={onClose} escape={false} />
        <p className="warning-text">The Game build gives nothing that a Duel can be set up with.</p>
      </main>
    );
  }
  const names = {
    first: archetypeOf(content, setup.first.archetype).name,
    second: archetypeOf(content, setup.second.archetype).name,
  };
  const old =
    duels.asked !== null &&
    (JSON.stringify(duels.asked.setup) !== JSON.stringify(setup) ||
      JSON.stringify(duels.asked.variant) !== JSON.stringify(rules));
  return (
    <main className="simulator one-on-one-simulator" data-testid="one-on-one-simulator">
      <CloseControl testId="osim-close" onClose={onClose} escape={false} />
      <header className="simulator-head">
        <h1>One-on-one simulator</h1>
        <VariantChoice />
      </header>
      <div className="osim-body">
        <CombatantColumn
          content={content}
          side="first"
          combatant={setup.first}
          strain={compared.stats?.first.strain ?? null}
          onCombatant={(first) => {
            setSetup({ first });
          }}
        />
        <ComparedColumn compared={compared.stats} message={compared.message} distance={setup.distance} />
        <CombatantColumn
          content={content}
          side="second"
          combatant={setup.second}
          strain={compared.stats?.second.strain ?? null}
          onCombatant={(second) => {
            setSetup({ second });
          }}
        />
      </div>
      <section className="pane osim-duels" aria-label="Duels" data-testid="osim-duels">
        <div className="osim-duels-controls">
          <label className="osim-field" title="How many Tiles apart the two stand when a Duel begins">
            <span className="label">Duel distance</span>
            <DraftField
              label="Duel distance"
              testId="osim-distance"
              text={String(setup.distance)}
              parse={wholeIn(DUEL_DISTANCE_LEAST, DUEL_DISTANCE_MOST)}
              onValue={(distance) => {
                setSetup({ distance });
              }}
              min={DUEL_DISTANCE_LEAST}
              max={DUEL_DISTANCE_MOST}
            />
            <span className="muted">Tiles</span>
          </label>
          <label className="osim-field">
            <span className="label">Combat mode</span>
            <select
              data-testid="osim-mode"
              value={setup.mode}
              onChange={(event) => {
                const mode = COMBAT_MODES.find((each) => each === event.target.value);
                if (mode !== undefined) {
                  setSetup({ mode: mode satisfies CombatMode });
                }
                letGo(event);
              }}
            >
              {COMBAT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {COMBAT_MODE_NAMES[mode]}
                </option>
              ))}
            </select>
          </label>
          <label className="osim-field">
            <span className="label">Duels</span>
            <select
              data-testid="osim-count"
              value={options.count}
              onChange={(event) => {
                const count = DUEL_COUNTS.find((each) => String(each) === event.target.value);
                if (count !== undefined) {
                  setOptions({ ...options, count });
                }
                letGo(event);
              }}
            >
              {DUEL_COUNTS.map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
          <Button
            kind="primary"
            testId="osim-fight"
            tooltip={`Both fight ${groupDigits(options.count)} Duels, each with the next seed from 1 on`}
            disabledReason={compared.message}
            onClick={() => {
              fightDuels({ setup, variant: rules, variantName: chosen?.name ?? null, count: options.count });
            }}
          >
            Fight
          </Button>
          {duels.running ? (
            <Button testId="osim-stop" onClick={stopDuels}>
              Stop
            </Button>
          ) : null}
        </div>
        <DuelCounts duels={duels} names={names} old={old} />
      </section>
    </main>
  );
}
