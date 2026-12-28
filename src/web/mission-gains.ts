/**
 * What each resolved Mission brought, as the Turn summary (TSUM, Summary events) and the Turn Report View (TRVIEW, Sections)
 * show it: the Mission site title, the Consequences lines, and the Recovered and Spent equipment with their
 * Sale values. Pure presentation; no gameplay rule.
 */
import type { ConsequenceRecord, ConsequenceView, MissionSiteView, TurnReport } from '../engine/index.ts';
import { decimalText, groupDigits } from './format.ts';
import { saleValue, type TradeTerms } from './trade-values.ts';

type MissionResult = TurnReport['missions'][number];

/** GUI, Mission site titles: e.g. "Apprehend member" and "Red Dawn · Initiative · #3", the name in Text. */
export interface MissionSiteTitle {
  readonly name: string;
  readonly details: string;
}

/** GUI, Mission site titles: the number that ends an Instance ID, e.g. "3" for mission-site-3. */
export function instanceNumber(id: string): string {
  return /(\d+)$/.exec(id)?.[1] ?? id;
}

export function missionSiteTitle(
  id: string,
  site: MissionSiteView | undefined,
  fallback: { readonly name: string; readonly kind: string },
  factionName: (faction: string) => string,
): MissionSiteTitle {
  const faction = site === undefined ? null : factionName(site.targetFaction);
  return {
    name: site?.name ?? fallback.name,
    details: [faction, site?.kind ?? fallback.kind, `#${instanceNumber(id)}`]
      .filter((part) => part !== null && part !== '')
      .join(' · '),
  };
}

/** The text of a Mission site title on one line, e.g. "Apprehend member · Red Dawn · Initiative · #3". */
export function missionSiteTitleText(title: MissionSiteTitle): string {
  return `${title.name} · ${title.details}`;
}

/** One Consequence, a rise in the Contracting cap, or, from `joinedLines`, Consequences joined on one line. */
export interface GainLine {
  readonly text: string;
  readonly tone: 'good' | 'bad';
  /** TRVIEW, Sections, Consequences: the rise in the Contracting cap takes a line of its own. */
  readonly ownLine?: boolean;
  /** VIS, Consequences: the Consequences a joined line holds, each in its own tone. */
  readonly parts?: readonly GainLine[];
}

function signed(value: number): string {
  return value > 0 ? `+${groupDigits(value)}` : `−${groupDigits(-value)}`;
}

/** Each Consequence that applied, as its own line, e.g. "+50 money", "−30 funding", or "Panic −1.00". */
function consequenceLines(c: ConsequenceRecord, factionName: (faction: string) => string): GainLine[] {
  const lines: GainLine[] = [];
  if (c.money !== 0) {
    lines.push({ text: `${signed(c.money)} money`, tone: c.money > 0 ? 'good' : 'bad' });
  }
  if (c.fundingChange !== 0) {
    lines.push({ text: `${signed(c.fundingChange)} funding`, tone: c.fundingChange > 0 ? 'good' : 'bad' });
  }
  if (c.panicReductionHundredths !== 0) {
    lines.push({ text: `Panic −${decimalText(c.panicReductionHundredths)}`, tone: 'good' });
  }
  if (c.panicIncreaseHundredths !== 0) {
    lines.push({ text: `Panic +${decimalText(c.panicIncreaseHundredths)}`, tone: 'bad' });
  }
  if (c.eliminatedFaction !== null) {
    lines.push({ text: `${factionName(c.eliminatedFaction)} eliminated`, tone: 'good' });
  }
  if (c.defeat) {
    lines.push({ text: 'Campaign lost', tone: 'bad' });
  }
  return lines;
}

/** TSUM, Summary events, Mission: a Won Mission's rise in the Contracting cap, with its first win phrase. */
function capRiseLines(mission: MissionResult, firstWinPhrase: string | null): GainLine[] {
  if (mission.result !== 'Won' || mission.contractingCapRise <= 0) {
    return [];
  }
  const reason = firstWinPhrase === null ? '' : ` for ${firstWinPhrase}`;
  return [
    {
      text: `Reputation increased${reason}: our Contracting network expands by ${groupDigits(mission.contractingCapRise)}`,
      tone: 'good',
      ownLine: true,
    },
  ];
}

/**
 * TRVIEW, Sections, Consequences: the Consequences a Mission applied, Won or Lost, then its rise in the Contracting
 * cap, e.g. "Reputation increased for first apprehension: our Contracting network expands by 4".
 */
export function missionConsequenceLines(
  mission: MissionResult,
  firstWinPhrase: string | null,
  factionName: (faction: string) => string,
): GainLine[] {
  return [...consequenceLines(mission.consequence, factionName), ...capRiseLines(mission, firstWinPhrase)];
}

/**
 * TRVIEW, Sections and TSUM, Summary events, Mission: the lines that are not `ownLine` joined on one line, e.g. "+50
 * money, −5 funding", each keeping its tone in `parts`, then each `ownLine` line, e.g. a rise in the Contracting cap.
 */
export function joinedLines(lines: readonly GainLine[]): GainLine[] {
  const joined = lines.filter((line) => line.ownLine !== true);
  const first = joined[0];
  return [
    ...(first === undefined
      ? []
      : [{ text: joined.map((line) => line.text).join(', '), tone: first.tone, parts: joined }]),
    ...lines.filter((line) => line.ownLine === true),
  ];
}

/**
 * TSUM, Summary events, New Mission site: the rewards or penalties of a Mission site, as the Consequences they would
 * apply, joined on one line, e.g. "+50 money, Panic −1.00".
 */
export function siteConsequenceLines(
  c: ConsequenceView,
  targetFaction: string,
  factionName: (faction: string) => string,
): GainLine[] {
  return joinedLines(
    consequenceLines(
      {
        money: c.money,
        fundingChange: c.fundingChange,
        panicIncreaseHundredths: c.panicIncreaseHundredths,
        panicReductionHundredths: c.panicReductionHundredths,
        eliminatedFaction: c.eliminatesTargetFaction ? targetFaction : null,
        defeat: c.defeat,
      },
      factionName,
    ),
  );
}

interface Priced {
  readonly id: string;
  readonly name: string;
  readonly price: number | null;
}

/** The Items and AmmoTypes of the Game build in authored order, with their `name` and `price`. */
type PricedItems = Readonly<Record<'weapons' | 'armors' | 'explosives' | 'ammoTypes', readonly Priced[]>>;

/** EQUIP, Selling Items: what the lists need to name Items and AmmoTypes and to tell their Sale value. */
export interface EquipmentCatalog extends PricedItems {
  readonly terms: TradeTerms;
}

export function equipmentCatalog(
  gameData: PricedItems | null | undefined,
  terms: TradeTerms,
): EquipmentCatalog | null {
  return gameData == null
    ? null
    : {
        weapons: gameData.weapons,
        armors: gameData.armors,
        explosives: gameData.explosives,
        ammoTypes: gameData.ammoTypes,
        terms,
      };
}

export interface EquipmentEntry {
  readonly id: string;
  readonly name: string;
  readonly count: number;
  readonly round: boolean;
}

/** TRVIEW, Sections, Equipment: one list, each entry an Item or AmmoType with its count, and its Sale value. */
export interface EquipmentList {
  readonly entries: readonly EquipmentEntry[];
  readonly items: number;
  readonly rounds: number;
  readonly value: number;
}

export interface MissionEquipment {
  readonly recovered: EquipmentList;
  readonly spent: EquipmentList;
}

function add(into: Map<string, number>, counts: Readonly<Record<string, number>>): void {
  for (const [id, count] of Object.entries(counts)) {
    if (count > 0) {
      into.set(id, (into.get(id) ?? 0) + count);
    }
  }
}

/**
 * One list, with its Sale value: Weapons, then Armors, Explosives, and AmmoTypes, each in authored order; an identifier
 * the catalog lacks follows them, named by itself.
 */
function equipmentList(counts: Map<string, number>, catalog: EquipmentCatalog | null): EquipmentList {
  const items = [...(catalog?.weapons ?? []), ...(catalog?.armors ?? []), ...(catalog?.explosives ?? [])];
  const known = [
    ...items.map((item) => ({ ...item, round: false })),
    ...(catalog?.ammoTypes ?? []).map((item) => ({ ...item, round: true })),
  ].flatMap(({ id, name, price, round }) => {
    const count = counts.get(id) ?? 0;
    return count > 0 ? [{ entry: { id, name, count, round }, price: price ?? 0 }] : [];
  });
  const entries: EquipmentEntry[] = known.map(({ entry }) => entry);
  for (const [id, count] of counts) {
    if (!entries.some((entry) => entry.id === id)) {
      entries.push({ id, name: id, count, round: false });
    }
  }
  const sold = known.map(({ entry, price }) => ({ price, count: entry.count, rounds: entry.round }));
  return {
    entries,
    items: entries.filter((entry) => !entry.round).reduce((sum, entry) => sum + entry.count, 0),
    rounds: entries.filter((entry) => entry.round).reduce((sum, entry) => sum + entry.count, 0),
    value: catalog === null ? 0 : saleValue(sold, catalog.terms),
  };
}

/**
 * TRVIEW, Sections, Equipment: Recovered is the Spoils of war and the Recovered Items; Spent is the rounds and Explosives
 * used up and the Items lost. MVIEW, Concluded Mission site: the same, from the History entry's record of the Mission.
 */
export function missionEquipment(
  mission: { readonly equipment: MissionResult['equipment'] },
  catalog: EquipmentCatalog | null,
): MissionEquipment {
  const recovered = new Map<string, number>();
  add(recovered, mission.equipment.spoils);
  add(recovered, mission.equipment.returned);
  const spent = new Map<string, number>();
  add(spent, mission.equipment.used);
  add(spent, mission.equipment.lost);
  return { recovered: equipmentList(recovered, catalog), spent: equipmentList(spent, catalog) };
}

const counted = (count: number, word: string) => `${groupDigits(count)} ${word}${count === 1 ? '' : 's'}`;

/** TSUM, Summary events, Mission: e.g. "3 Items, 11 rounds · worth 165". */
export function equipmentText(list: EquipmentList): string {
  const parts = [
    ...(list.items > 0 ? [counted(list.items, 'Item')] : []),
    ...(list.rounds > 0 ? [counted(list.rounds, 'round')] : []),
  ];
  return `${parts.join(', ')} · worth ${groupDigits(list.value)}`;
}
