/**
 * VALUES, The Test team: the Combat tab of the Values screen: what a fight depends on, i.e. the Enemies, the equipment, and
 * who waits at each kind of Mission site, beside the odds that the Test team has there and what its Tactical combats came to.
 */
import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  GAME_BUILD,
  createdEnemyCombatRating,
  gdrsOfVariant,
  ratingOfArmor,
  ratingRulesOf,
  type GdrCatalog,
} from '../../engine/index.ts';
import { ratingAnswer, valuesAnswer } from '../../simulators/result-basis.ts';
import { ratingOfTeam } from '../../simulators/teams.ts';
import {
  damageOf,
  figuresOf,
  siteFigures,
  transportFor,
  type PersonFigures,
  type SiteFigures,
  type TestTeam,
} from '../../simulators/values/combat.ts';
import { ratingParts } from '../../simulators/values/rating.ts';
import {
  siteFights,
  siteOddsWith,
  type SiteFight,
  type SiteOdds,
} from '../../simulators/values/site-fights.ts';
import { groupOf } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { Button, letGo } from '../ui.tsx';
import { rounded, roundedText, shareText } from '../values/answer-lines.ts';
import { LIMITS } from '../values/options.ts';
import { toldOdds } from '../odds/told.ts';
import { tacticalFights, type TacticalStanding } from '../odds/tactical-fights.ts';
import { useTried } from '../variants/tried.ts';
import { wonPercent, wonTone } from '../won-share.ts';
import { ResultBasisTable } from './ResultBasis.tsx';
import { ValueTable, type MadeColumn, type ValueColumn, type ValueRow } from './ValueFields.tsx';
import { GroupValues, OptionLevel, OptionNumber, ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

const damageText = ({ lo, hi }: PersonFigures['damage']): string => `${groupDigits(lo)}–${groupDigits(hi)}`;

export const weaponChoices = ({ weapons }: Pick<GdrCatalog, 'weapons'>) =>
  [...weapons.values()].map(({ id, name }) => ({ value: id, name }));
export const armorChoices = ({ armors }: Pick<GdrCatalog, 'armors'>) =>
  [...armors.values()].map(({ id, name }) => ({ value: id, name }));

/** One column for how many of each Explosive somebody has. */
const explosiveColumns = ({ explosives }: Pick<GdrCatalog, 'explosives'>): readonly ValueColumn[] =>
  explosives.map(({ id, name }) => ({
    name: id,
    path: ['explosives', id],
    note: `How many of the Explosive ${name} each of them carries`,
    zeroIsNone: true,
  }));

/* The Enemies and the equipment */

interface ItemRow extends ValueRow {
  readonly id: string;
}

/** Who has a Weapon or an Armor: Agents as they are hired, and the Enemies. */
function usersOf(field: 'weapon' | 'armor', id: string, gdrs: GdrCatalog): string {
  return [
    ...(gdrs.agentArchetype[field] === id ? ['Agents'] : []),
    ...[...gdrs.enemyArchetypes.values()].filter((enemy) => enemy[field] === id).map(({ name }) => name),
  ].join(', ');
}

function Enemies({ editing, gdrs }: ValuesTabProps) {
  const enemyOf = ({ id }: ItemRow) => gdrs.enemyArchetypes.get(id);
  const made = (
    key: string,
    head: string,
    of: (enemy: NonNullable<ReturnType<typeof enemyOf>>) => string,
  ): MadeColumn<ItemRow> => ({
    key,
    head,
    of: (row) => {
      const enemy = enemyOf(row);
      return enemy === undefined ? null : of(enemy);
    },
  });
  return (
    <ValuesPane title="Enemies">
      <ValueTable<ItemRow>
        editing={editing}
        parts={[
          {
            head: '',
            rows: [...gdrs.enemyArchetypes.values()].map(({ id, name, description }) => ({
              id,
              name,
              title: description,
              place: { group: groupOf('enemy_archetypes', id), path: [] },
            })),
          },
        ]}
        columns={[
          { name: 'level', note: 'Their level in each of the twelve Attributes' },
          { name: 'weapon', choices: weaponChoices(gdrs) },
          { name: 'armor', choices: armorChoices(gdrs) },
          ...explosiveColumns(gdrs),
          {
            name: 'terror',
            note: 'The points of Morale damage that the first sight of them does to each opponent',
            zeroIsNone: true,
          },
        ]}
        made={[
          made('health', 'Health', (enemy) => groupDigits(figuresOf(enemy, gdrs).health)),
          made('armor', 'Armor', (enemy) => groupDigits(figuresOf(enemy, gdrs).armor)),
          made('damage', 'Damage', (enemy) => damageText(figuresOf(enemy, gdrs).damage)),
          made('rating', 'Combat rating', (enemy) => groupDigits(createdEnemyCombatRating(enemy, gdrs))),
        ]}
      />
    </ValuesPane>
  );
}

function Equipment({ editing, gdrs }: ValuesTabProps) {
  const hasPrice =
    (items: ReadonlyMap<string, { readonly price: number | null }>) =>
    ({ id }: ItemRow, column: string): boolean =>
      column !== 'price' || (items.get(id)?.price ?? null) !== null;
  const rowsOf = (kind: string, items: Iterable<{ readonly id: string; readonly name: string }>) => [
    {
      head: '',
      rows: [...items].map(({ id, name }): ItemRow => ({
        id,
        name,
        place: { group: groupOf(kind, id), path: [] },
      })),
    },
  ];
  const usedBy = (field: 'weapon' | 'armor'): MadeColumn<ItemRow> => ({
    key: 'used-by',
    head: 'Used by',
    note: 'Agents as they are hired, and the Enemies',
    of: ({ id }) => <span className="values-users">{usersOf(field, id, gdrs)}</span>,
  });
  return (
    <div className="values-row">
      <div className="values-stack">
        <ValuesPane title="Weapons">
          <ValueTable<ItemRow>
            editing={editing}
            parts={rowsOf('weapons', gdrs.weapons.values())}
            columns={[
              { name: 'base_weapon_damage' },
              { name: 'combat_rating', note: 'That of a Standard Agent who has it' },
              { name: 'price' },
            ]}
            has={hasPrice(gdrs.weapons)}
            made={[
              { key: 'damage', head: 'Damage', of: ({ id }) => damageText(damageOf(id, gdrs)) },
              usedBy('weapon'),
            ]}
          />
        </ValuesPane>
        <ValuesPane title="Every Combat">
          <GroupValues
            editing={editing}
            group="combat_parameters"
            names={[
              'weapon_damage_range',
              'retreat_below_agent_rating_fraction',
              'retreat_at_enemy_to_agent_rating',
            ]}
            notes={{
              weapon_damage_range:
                'By which part of the damage of a Weapon that of a single hit lies below or above it at most',
              retreat_below_agent_rating_fraction:
                'The Agents consider retreating once what is left of their Combat rating is below this part of it',
              retreat_at_enemy_to_agent_rating:
                'They then do where the Combat rating of the Enemies is at least this part of theirs',
            }}
          />
        </ValuesPane>
      </div>
      <div className="values-stack">
        <ValuesPane title="Armors">
          <ValueTable<ItemRow>
            editing={editing}
            parts={rowsOf('armors', gdrs.armors.values())}
            columns={[{ name: 'base_armor' }, { name: 'price' }]}
            has={hasPrice(gdrs.armors)}
            made={[
              {
                key: 'rating',
                head: 'Combat rating',
                note: 'That of a Standard Agent who wears it',
                of: ({ id }) =>
                  groupDigits(ratingOfArmor(gdrs.armors.get(id)?.armor ?? 0, ratingRulesOf(gdrs))),
              },
              usedBy('armor'),
            ]}
          />
        </ValuesPane>
        <ValuesPane title="Explosives">
          <ValueTable<ItemRow>
            editing={editing}
            parts={rowsOf('explosives', gdrs.explosives)}
            columns={[
              { name: 'damage' },
              { name: 'stun' },
              { name: 'blast_radius' },
              { name: 'combat_rating', note: 'That of a Standard Agent who has one' },
              { name: 'price' },
            ]}
          />
        </ValuesPane>
      </div>
    </div>
  );
}

/* The Test team */

const Fact = ({
  label,
  testId,
  help,
  children,
}: {
  label: string;
  testId: string;
  help?: string;
  children: string;
}) => (
  <span className="values-fact" title={help}>
    {label}{' '}
    <b className="figure" data-testid={testId}>
      {children}
    </b>
  </span>
);

function TeamOptions({ gdrs, options, onOptions }: ValuesTabProps) {
  const { team } = options;
  const setTeam = (change: Partial<TestTeam>) => {
    onOptions({ team: { ...team, ...change } });
  };
  const item = (
    field: 'weapon' | 'armor',
    label: string,
    choices: ReturnType<typeof weaponChoices>,
  ): ReactNode => (
    <label className="values-option">
      <span>{label}</span>
      <select
        data-testid={`values-team-${field}`}
        value={team[field]}
        onChange={(event) => {
          setTeam({ [field]: event.target.value });
          letGo(event);
        }}
      >
        {choices.map(({ value, name }) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  const { health, armor, damage } = figuresOf(team, gdrs);
  const parts = ratingParts(team, gdrs);
  const part = (label: string, key: keyof typeof parts, help: string) => (
    <Fact label={label} testId={`values-part-${key}`} help={help}>
      {roundedText(parts[key])}
    </Fact>
  );
  return (
    <>
      <div className="values-options">
        <OptionNumber
          label="Agents"
          testId="values-team-agents"
          value={team.agents}
          limits={LIMITS.agents}
          onValue={(agents) => {
            setTeam({ agents });
          }}
        />
        <OptionLevel
          testId="values-team-level"
          level={team.level}
          onLevel={(level) => {
            setTeam({ level });
          }}
        />
        {item('weapon', 'Weapon', weaponChoices(gdrs))}
        {item('armor', 'Armor', armorChoices(gdrs))}
        {gdrs.explosives.map(({ id, name }) => (
          <OptionNumber
            key={id}
            label={name}
            help="How many of them each Agent carries"
            testId={`values-team-${id}`}
            value={team.explosives[id] ?? 0}
            limits={LIMITS.explosives}
            onValue={(count) => {
              setTeam({ explosives: { ...team.explosives, [id]: count } });
            }}
          />
        ))}
        <OptionNumber
          label="Exhaustion"
          testId="values-team-exhaustion"
          value={team.exhaustion}
          limits={LIMITS.exhaustion}
          onValue={(exhaustion) => {
            setTeam({ exhaustion });
          }}
        />
      </div>
      <p className="values-facts">
        <Fact label="Combat rating" testId="values-team-rating">
          {groupDigits(ratingOfTeam([team], gdrs))}
        </Fact>
        <Fact label="of each" testId="values-one-rating">
          {groupDigits(ratingOfTeam([{ ...team, agents: 1 }], gdrs))}
        </Fact>
        <span className="secondary">
          A Standard Agent has {roundedText(parts.standard)}, or once they are as one of the Test team:
        </span>
        {part('in level', 'level', 'With their level in each of the twelve Attributes')}
        {part('in Weapon', 'weapon', 'With their Weapon')}
        {part('in Health and Armor', 'healthAndArmor', 'With their Health and what they wear')}
        {part('in Explosives', 'explosives', 'With their Explosives')}
        {part('in exhaustion', 'exhaustion', 'With their exhaustion')}
      </p>
      <p className="values-facts">
        <Fact label="Health" testId="values-team-health">
          {groupDigits(health)}
        </Fact>
        <Fact label="armor" testId="values-team-worn">
          {groupDigits(armor)}
        </Fact>
        <Fact label="damage of a hit" testId="values-team-damage">
          {damageText(damage)}
        </Fact>
      </p>
    </>
  );
}

/* The Mission sites */

interface SiteRow extends ValueRow {
  readonly figures: SiteFigures;
  /** How many times as strong its Enemies are as those of the Mission site above it. */
  readonly above: number | null;
}

/** The Mission sites in the order that they have in the game as it is, so that no change moves a row. */
let order: readonly string[] | null = null;
function orderOfSites(): readonly string[] {
  if (order === null) {
    const game = gdrsOfVariant(null);
    order = game.ok ? siteFigures({ agents: 1 }, game.value).map(({ site }) => site.id) : [];
  }
  return order;
}

const KIND_HEADS = { initiative: 'Initiative Mission sites', response: 'Response Mission sites' } as const;

/** How many are Won. */
function Won({ won, fought, children }: { won: number; fought: number; children?: ReactNode }) {
  const percent = wonPercent(won, fought);
  return (
    <span className={wonTone(percent)}>
      {percent}%{children}
    </span>
  );
}

/** What the Test team has come to at a Mission site in Tactical combats, or the button that has it fight them there. */
function TacticalCell({
  name,
  site,
  standing,
  count,
}: {
  name: string;
  site: string;
  standing: TacticalStanding | undefined;
  count: number;
}) {
  if (standing === undefined || (standing.fought === 0 && standing.open === 0)) {
    return (
      <Button
        className="values-fight"
        testId={`values-fight-${site}`}
        tooltip={`Have the Test team fight ${groupDigits(count)} Tactical combats at ${name}`}
        onClick={() => {
          tacticalFights.fight(count, site);
        }}
      >
        Fight
      </Button>
    );
  }
  const { fought, won, open } = standing;
  return (
    <span className="values-fought">
      {fought === 0 ? '…' : <Won won={won} fought={fought} />}{' '}
      <small>
        {open === 0 ? 'of' : `${groupDigits(fought)} of`} {groupDigits(fought + open)}
      </small>
    </span>
  );
}

/** What stands where the odds know nothing of the fight. */
const NoOdds = () => (
  <span title="The odds know nothing of what the team has, or of a value that is tried here">–</span>
);

function Odds({ odds }: { odds: number }) {
  const { label, number, tone } = toldOdds(odds);
  return (
    <span className={tone} title={label}>
      {number}
    </span>
  );
}

function siteColumns({
  gdrs,
  options,
  known,
  tactical,
}: Pick<ValuesTabProps, 'gdrs' | 'options'> & {
  /** What the odds tell, by the identifier of the Mission site; null where they know nothing of the fight. */
  known: ReadonlyMap<string, SiteOdds | null>;
  tactical: ReadonlyMap<string, TacticalStanding>;
}): readonly MadeColumn<SiteRow>[] {
  const { team, tacticalCombats } = options;
  const ratingOf = (agents: number): number => ratingOfTeam([{ ...team, agents }], gdrs);
  const one = ratingOf(1);
  const oddsAt = ({ figures }: SiteRow): SiteOdds | null => known.get(figures.site.id) ?? null;
  /** The team that is needed at a Mission site; what stands there where none is enough. */
  const needed = (row: SiteRow, told: (need: number) => ReactNode, none: ReactNode = '–'): ReactNode => {
    const at = oddsAt(row);
    return at === null ? <NoOdds /> : at.need === null ? none : told(at.need);
  };
  return [
    { key: 'level', head: 'Level', of: ({ figures }) => figures.level ?? '' },
    { key: 'enemies', head: 'Enemies', of: ({ figures }) => groupDigits(figures.enemies) },
    {
      key: 'rating',
      head: 'Combat rating',
      note: 'Of all the Enemies together',
      of: ({ figures }) => groupDigits(figures.rating),
    },
    {
      key: 'above',
      head: '× above',
      note: 'How many times as strong the Enemies are as those of the Mission site above',
      of: ({ above }) => (above === null ? '' : `×${roundedText(above, 2)}`),
    },
    {
      key: 'share',
      head: 'Team to theirs',
      note: 'The Combat rating of the Test team, or of as many of it as the Team limit lets come, as a part of that of the Enemies',
      of: ({ figures }) => shareText((figures.agents * one) / figures.rating),
    },
    {
      key: 'odds',
      head: 'Odds of a Mission',
      note: 'Those of the Test team, or of as many of it as the Team limit lets come',
      of: (row) => {
        const at = oddsAt(row);
        return at === null ? <NoOdds /> : <Odds odds={at.odds} />;
      },
    },
    {
      key: 'tactical-wins',
      head: 'Tactical combats won',
      of: ({ figures, name }) => (
        <TacticalCell
          name={name}
          site={figures.site.id}
          standing={tactical.get(figures.site.id)}
          count={tacticalCombats}
        />
      ),
    },
    {
      key: 'tactical-dead',
      head: 'Agents dead',
      note: 'In each Tactical combat, on average',
      of: ({ figures }) => {
        const own = tactical.get(figures.site.id);
        return own === undefined || own.fought === 0 ? '' : rounded(own.dead / own.fought).toFixed(1);
      },
    },
    {
      key: 'need',
      head: 'Team needed',
      note: `The smallest number of such Agents whose odds are at least ${options.odds}%`,
      of: (row) => needed(row, groupDigits, `>${groupDigits(row.figures.site.teamLimit)}`),
    },
    {
      key: 'need-rating',
      head: 'Its Combat rating',
      of: (row) => needed(row, (need) => groupDigits(ratingOf(need))),
    },
    {
      key: 'need-share',
      head: 'To theirs',
      note: 'The Combat rating of the team that is needed as a part of that of the Enemies',
      of: (row) => needed(row, (need) => shareText(ratingOf(need) / row.figures.rating)),
    },
    {
      key: 'transport',
      head: 'Transport cap',
      note: 'How many Upgrades of the Transport cap bring that team there, and what they cost',
      of: (row) =>
        needed(row, (need) => {
          const transport = transportFor(need, gdrs);
          return transport === null
            ? 'Never'
            : transport.upgrades === 0
              ? ''
              : `${groupDigits(transport.upgrades)} · ${groupDigits(transport.price)}`;
        }),
    },
  ];
}

/** Whom the Test team meets at each Mission site, made anew only when something of it changes. */
export const useSiteFights = (gdrs: GdrCatalog, team: TestTeam): readonly SiteFight[] =>
  useMemo(() => siteFights(gdrs, team), [gdrs, team]);

function MissionSites({ editing, gdrs, options, onOptions }: ValuesTabProps) {
  const { chosen } = useTried();
  const { team, odds, tacticalCombats } = options;
  const fights = useSiteFights(gdrs, team);
  const known = useMemo(() => {
    const oddsAt = siteOddsWith(gdrs, chosen ?? { values: {} }, odds / 100);
    return new Map(fights.map((fight) => [fight.site, oddsAt(fight)]));
  }, [gdrs, chosen, odds, fights]);
  const tactical = useSyncExternalStore(tacticalFights.subscribe, tacticalFights.now);
  const played = valuesAnswer(chosen, GAME_BUILD);
  const figures = new Map(siteFigures(team, gdrs).map((each) => [each.site.id, each]));
  const rowsOf = (kind: keyof typeof KIND_HEADS): readonly SiteRow[] => {
    const sites = orderOfSites()
      .flatMap((id) => figures.get(id) ?? [])
      .filter(({ site }) => site.kind === kind);
    return sites.map((each, at) => {
      const before = sites[at - 1];
      return {
        figures: each,
        above: before === undefined ? null : each.rating / before.rating,
        name: each.site.name,
        place: { group: groupOf('mission_site_archetypes', each.site.id), path: [] },
      };
    });
  };
  return (
    <ValuesPane
      title="Mission sites"
      aside={
        <>
          <OptionNumber
            label="Odds of the team needed, %"
            help="The team that is needed is the smallest number of such Agents whose odds are at least so good"
            testId="values-odds"
            value={odds}
            limits={LIMITS.odds}
            onValue={(percent) => {
              onOptions({ odds: percent });
            }}
          />
          <OptionNumber
            label="Tactical combats at each"
            help="How many Tactical combats the Test team fights at a Mission site once they are asked for"
            testId="values-tactical-combats"
            value={tacticalCombats}
            limits={LIMITS.tacticalCombats}
            onValue={(count) => {
              onOptions({ tacticalCombats: count });
            }}
          />
          {tactical.open === 0 ? (
            <Button
              testId="values-fight-all"
              tooltip="Have the Test team fight Tactical combats at every Mission site, in the background; those that are over soonest come first"
              onClick={() => {
                tacticalFights.fight(tacticalCombats, null);
              }}
            >
              Fight all
            </Button>
          ) : (
            <Button
              testId="values-fight-stop"
              tooltip="Stop the Tactical combats that are not over"
              onClick={() => {
                tacticalFights.stop();
              }}
            >
              Stop
            </Button>
          )}
          <span className="secondary values-state" data-testid="values-state">
            {tactical.open === 0 ? '' : `${groupDigits(tactical.open)} Tactical combats to go`}
          </span>
          {tactical.failure === null ? null : (
            <span className="tone-bad">A Tactical combat could not be fought: {tactical.failure}</span>
          )}
        </>
      }
    >
      <ValueTable<SiteRow>
        editing={editing}
        parts={(['initiative', 'response'] as const).map((kind) => ({
          head: KIND_HEADS[kind],
          rows: rowsOf(kind),
        }))}
        columns={[
          { name: 'expires_in_turns' },
          ...[...gdrs.enemyArchetypes.values()].map(({ id, name }) => ({
            name: id,
            path: ['enemies', id],
            note: `How many Enemies ${name} are there`,
            zeroIsNone: true,
          })),
          { name: 'team_limit' },
        ]}
        made={siteColumns({ gdrs, options, known, tactical: tactical.standings })}
      />
      <ResultBasisTable
        testId="values-team-basis"
        bases={[
          { part: 'The odds and the team needed', combatMode: ['Modeled odds'], values: played },
          {
            part: 'The Tactical combats',
            combatMode: ['Tactical – Simultaneous', `${groupDigits(tacticalCombats)} at each`],
            rating: ratingAnswer(chosen),
            values: played,
          },
        ]}
      />
    </ValuesPane>
  );
}

export const ValuesCombat = (props: ValuesTabProps) => (
  <div className="values-row values-tab-combat">
    <div className="values-stack">
      <Enemies {...props} />
      <Equipment {...props} />
    </div>
    <div className="values-stack">
      <ValuesPane title="Test team">
        <TeamOptions {...props} />
      </ValuesPane>
      <MissionSites {...props} />
    </div>
  </div>
);
