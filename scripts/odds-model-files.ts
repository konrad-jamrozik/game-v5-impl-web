/**
 * ODDS: the two files with the numbers that were found in the Tactical combats of an Odds sample, as the folder
 * `content/odds-of-a-mission` of the Spec repo holds them: `odds_model.yaml` and `aftermath_model.yaml`.
 */
import type { AftermathNumbers, GdrCatalog, OddsNumbers, SideFares } from '../src/gdr/index.ts';
import { must } from '../src/kernel/index.ts';

/** Whether an Agent of a Campaign can come by a Weapon or an Explosive. */
export const isSold = ({
  price,
  unlockedBy,
}: {
  readonly price: number | null;
  readonly unlockedBy: readonly string[] | null;
}): boolean => price !== null && unlockedBy?.length !== 0;

/** A number as a GDR holds it, i.e. never with an exponent. */
const text = (value: number): string =>
  /e/.test(String(value)) ? value.toFixed(12).replace(/0+$/, '') : String(value);

const headOf = (id: string, type: string, sample: string): readonly string[] => [
  '# `npm run odds:fit` of the Implementation writes this whole file: it finds the numbers in the Tactical combats of an Odds',
  '# sample.',
  `id: ${id}`,
  `type: ${type}`,
  `learned_from: ${sample}`,
];

/** The numbers as `odds_model.yaml` holds them, learned from the Odds sample of the name `sample`. */
export function oddsModelText(model: OddsNumbers, sample: string, gdrs: GdrCatalog): string {
  // Whoever has nobody's Weapon in a Campaign needs no number for it; the knife is what is left without another one.
  const { fallbackWeapon } = gdrs.combatParameters;
  const weapons = [...gdrs.weapons.values()].filter(
    (weapon) => isSold(weapon) || weapon.id === fallbackWeapon,
  );
  const explosives = gdrs.explosives.filter(isSold);
  return [
    ...headOf('odds_model', 'OddsModel', sample),
    `base_level: ${model.baseLevel}`,
    `base_health: ${model.baseHealth}`,
    `level: ${text(model.level)} # how many times as strong twice the level in every Attribute makes an Agent`,
    `health: ${text(model.health)} # and twice as many points of Health and of armor together`,
    `exhaustion: ${text(model.exhaustion)} # and each 10 points of exhaustion beyond the free ones`,
    `exhaustion_free_points: ${model.exhaustionFreePoints}`,
    'weapons: # how many times as strong each makes an Agent as the Weapon of the Standard Agent does',
    ...weapons.map(({ id }) => `  ${id}: ${text(must(model.weapons[id], id))}`),
    'explosives: # how much strength the first one adds to that of whoever carries it, and how much each further one',
    ...explosives.map(({ id }) => {
      const { first, further } = must(model.explosives[id], id);
      return `  ${id}: { first: ${text(first)}, further: ${text(further)} }`;
    }),
    'mission_sites: # which Odds strength wins every second Mission there, and how steeply the odds rise with it',
    ...gdrs.missionSiteArchetypes.map(({ id }) => {
      const { even, slope } = must(model.missionSites[id], id);
      return `  ${id}: { even: ${text(even)}, slope: ${text(slope)} }`;
    }),
    '',
  ].join('\n');
}

/** The six ways in which a side can come out of a fight, and whether it is beaten, i.e. all of it is out of the fight. */
const FARES = [
  { side: 'agents', end: 'won', beaten: false },
  { side: 'agents', end: 'retreated', beaten: false },
  { side: 'agents', end: 'wiped', beaten: true },
  { side: 'enemies', end: 'won', beaten: true },
  { side: 'enemies', end: 'retreated', beaten: false },
  { side: 'enemies', end: 'wiped', beaten: false },
] as const;

const faresText = (fares: SideFares, beaten: boolean): string => {
  const numbers: readonly (readonly [string, number])[] = [
    ...(beaten
      ? []
      : ([
          ['hurt', fares.hurt],
          ['out', fares.out],
        ] as const)),
    ['dead', fares.dead],
    ['strength', fares.strength],
    ['alone', fares.alone],
    ...(beaten ? [] : ([['alone_hurt', fares.aloneHurt]] as const)),
    ['toughness', fares.toughness],
    ['harshness', fares.harshness],
  ];
  return `{ ${numbers.map(([name, value]) => `${name}: ${text(value)}`).join(', ')} }`;
};

/** The numbers as `aftermath_model.yaml` holds them. */
export function aftermathModelText(model: AftermathNumbers, sample: string, gdrs: GdrCatalog): string {
  const { exhaustion, rounds, explosives } = model;
  const shooting = [...gdrs.weapons.values()].filter((weapon) => isSold(weapon) && weapon.ammoType !== null);
  return [
    ...headOf('aftermath_model', 'AftermathModel', sample),
    `wiped: ${text(model.wiped)} # which part of the Lost fights of a very large team ends with all of it out of the fight`,
    '# How likely somebody is to be at least hurt, to be out of the fight, and to be dead, in a very large team that wins every',
    '# second Mission; then how many times as great the odds of that are for a team of twice the strength, for a single Agent,',
    '# for a single Agent only to be hurt, and for somebody with twice the Health and armor of the others; and how much more',
    '# harmful some fights are than others. A side that is beaten is out of the fight as a whole.',
    ...FARES.map(({ side, end, beaten }) => `${side}_${end}: ${faresText(model[side][end], beaten)}`),
    `health_left: ${text(model.healthLeft)} # which part of the Health that they could lose whoever is only hurt has left`,
    'exhaustion: # how many points a Won fight brings, and how many times as many it is for a team of twice the strength',
    `  strength: ${text(exhaustion.strength)}`,
    `  lost: ${text(exhaustion.lost)} # how many times as many a Lost fight brings`,
    `  out: ${text(exhaustion.out)} # and to whoever is Incapacitated`,
    `  spread: ${text(exhaustion.spread)}`,
    '  mission_sites:',
    ...gdrs.missionSiteArchetypes.map(
      ({ id }) => `    ${id}: ${text(must(exhaustion.missionSites[id], id))}`,
    ),
    'rounds: # how many an Agent of a very large team shoots in a Won fight, and how many times as many a single Agent does',
    `  alone: ${text(rounds.alone)}`,
    `  lost: ${text(rounds.lost)}`,
    '  weapons:',
    ...shooting.map(({ id }) => `    ${id}: ${text(must(rounds.weapons[id], id))}`),
    `explosives: { agents: ${text(explosives.agents)}, enemies: ${text(explosives.enemies)} } # for how many a single Agent has a use, and which part the Enemies use`,
    '',
  ].join('\n');
}
