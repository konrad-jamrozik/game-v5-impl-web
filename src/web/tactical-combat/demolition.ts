/**
 * CSIM, Demolition simulator: the Tactical combat behind it, in which one Combatant breaks a Combat map. It goes by the
 * rules, and only what would end the show is taken away: the Combatant is invincible, their Explosives never run out, and
 * the time limit is never reached. The Combatant also has Explosives that the Game build does not have; the weapons of
 * which that holds are in `rail-weapons.ts`. The rules know no Tactical combat with one side alone, so an opponent stands
 * somewhere on the Combat map whom nothing shows and who does nothing. Nothing here reads a browser.
 */
import {
  LEVEL_MAX,
  combatantOfArchetype,
  layoutOf,
  startingAreaTiles,
  tileDistance,
  tileObjectAt,
  type CombatMap,
  type CombatTools,
  type CombatantArchetype,
  type Explosive,
  type PieceCatalog,
  type Result,
  type Side,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalOrderRequest,
  type TilePosition,
} from '../../engine/index.ts';
import type { SetupContent } from '../../simulators/team-rows.ts';
import { sameTile } from './combat-model.ts';

/** The Combatant who is seen, and the opponent without whom there is no Tactical combat. */
export const DEMOLISHER = 'agents-1';
const OPPONENT = 'enemies-1';

/** How many of each Explosive the Combatant carries at every order: one to use, and one by which the next is shown. */
const CARRIED = 2;

/** A time limit that no demonstration reaches, in Ticks: the latest time that a Tactical combat may have. */
const NO_TIME_LIMIT = 1_000_000_000;

/** The random outcomes do not matter here: the Combatant throws as exactly as anybody can. */
const SEED = '1';

/**
 * The Explosives of this screen alone: each is an Explosive of the Game build of which the Blast reaches so many times as
 * far as that of the C4 charge. They are no GDRs, since what the game has of them, e.g. a price, nobody has decided.
 */
const ELERIUM = [
  { id: 'elerium_grenade', name: 'Elerium grenade', thrownAs: 'frag_grenade', larger: 1.5 },
  { id: 'elerium_bomb', name: 'Elerium bomb', thrownAs: 'c4_charge', larger: 2 },
] as const;
const LARGER_THAN = 'c4_charge';

/** The Explosives that the Combatant has: those of the Game build, and those of this screen alone. */
export function demolitionExplosives(ofGame: readonly Explosive[]): readonly Explosive[] {
  const charge = ofGame.find(({ id }) => id === LARGER_THAN);
  return [
    ...ofGame,
    ...ELERIUM.flatMap(({ id, name, thrownAs, larger }): Explosive[] => {
      const thrown = ofGame.find((explosive) => explosive.id === thrownAs);
      return thrown === undefined || charge === undefined
        ? []
        : [
            {
              ...thrown,
              id,
              name,
              breachRadius: charge.breachRadius * larger,
              blastRadius: charge.blastRadius * larger,
              damage: charge.damage,
              stun: charge.stun,
              blast: charge.blast,
            },
          ];
    }),
  ];
}

const carriedOf = (explosives: readonly Explosive[]): Readonly<Record<string, number>> =>
  Object.fromEntries(explosives.map(({ id }) => [id, CARRIED]));

/** The setup on a Combat map; null where the Game build has no Combatant archetype for one of the sides. */
function demolitionSetup(content: SetupContent, map: CombatMap): TacticalCombatSetup | null {
  const first = (side: Side): CombatantArchetype | undefined =>
    content.archetypes.find((archetype) => archetype.side === side);
  const agent = first('agents');
  const enemy = first('enemies');
  return agent === undefined || enemy === undefined
    ? null
    : {
        map,
        agents: [
          {
            ...combatantOfArchetype(agent, agent.name),
            attributes: { throwingAccuracy: LEVEL_MAX },
            explosives: carriedOf(content.explosives),
            invincible: true,
          },
        ],
        enemies: [{ ...combatantOfArchetype(enemy, enemy.name), explosives: {}, invincible: true }],
        seed: SEED,
        parameters: { ...content.rules, timeLimit: NO_TIME_LIMIT },
      };
}

const combatantIn = (state: TacticalCombatState, id: string): TacticalCombatant | null =>
  state.combatants.find((combatant) => combatant.id === id) ?? null;

/** The Combatant who is seen. */
export const demolisherIn = (state: TacticalCombatState): TacticalCombatant | null =>
  combatantIn(state, DEMOLISHER);

/** Whether the Combatant still has an Explosive to send, so that the next one waits. */
export const isUsingExplosive = (state: TacticalCombatState): boolean =>
  demolisherIn(state)?.order?.kind === 'bomb';

const withCombatant = (
  state: TacticalCombatState,
  id: string,
  change: Partial<TacticalCombatant>,
): TacticalCombatState => ({
  ...state,
  combatants: state.combatants.map((combatant) =>
    combatant.id === id ? { ...combatant, ...change } : combatant,
  ),
});

/** What somebody has who stands on a Tile and has done nothing yet. */
const standingOn = (tile: TilePosition): Partial<TacticalCombatant> => ({
  tile,
  kneeling: false,
  lean: null,
  action: null,
  settled: null,
  lastStep: null,
  left: null,
  order: null,
});

/** What the rules say of a Go to a Tile, which they refuse where a Tile object stands on it, and not once it fell. */
const askedToStandOn = (tools: CombatTools, state: TacticalCombatState, tile: TilePosition) =>
  tools.applyTacticalInput(state, {
    kind: 'order',
    combatant: DEMOLISHER,
    order: { kind: 'goTo', tile, stepType: 'standard' },
  });

/** The opponent makes room where they stand on `tile`, since nobody sees why it is taken. */
function withRoomOn(
  state: TacticalCombatState,
  tile: TilePosition,
  pieces: PieceCatalog,
): TacticalCombatState {
  const opponent = combatantIn(state, OPPONENT);
  const own = demolisherIn(state);
  if (opponent === null || own === null || !sameTile(opponent.tile, tile)) {
    return state;
  }
  const layout = layoutOf(state.map, pieces);
  const elsewhere = startingAreaTiles(layout, 'enemies').find(
    (other) => !sameTile(other, tile) && !sameTile(other, own.tile),
  );
  return elsewhere === undefined ? state : withCombatant(state, OPPONENT, standingOn(elsewhere));
}

/**
 * Puts the Combatant on a Tile at once. What is broken stays broken, and an Explosive that is on its way flies on. The
 * rules refuse a Tile on which a Tile object stands.
 */
export function putOn(
  tools: CombatTools,
  state: TacticalCombatState,
  tile: TilePosition,
  pieces: PieceCatalog,
): Result<TacticalCombatState> {
  const roomy = withRoomOn(state, tile, pieces);
  const asked = askedToStandOn(tools, roomy, tile);
  // By no Tick, so that the rules check the state once and then hold it for one of their own.
  return asked.ok
    ? tools.advanceTacticalCombat(withCombatant(roomy, DEMOLISHER, standingOn(tile)), 0)
    : asked;
}

/** Gives the Combatant a Tactical order, with their Explosives made up first, so that they never run out. */
export function ordered(
  tools: CombatTools,
  state: TacticalCombatState,
  order: Extract<TacticalOrderRequest, { kind: 'goTo' | 'bomb' }>,
  pieces: PieceCatalog,
): Result<TacticalCombatState> {
  const roomy = order.kind === 'goTo' ? withRoomOn(state, order.tile, pieces) : state;
  const carried = demolisherIn(state)?.explosives ?? {};
  const made = roomy.explosives.every(({ id }) => carried[id] === CARRIED)
    ? roomy
    : withCombatant(roomy, DEMOLISHER, { explosives: carriedOf(roomy.explosives) });
  return tools.applyTacticalInput(made, { kind: 'order', combatant: DEMOLISHER, order });
}

const breaksSomething = ({ breachRadius }: Explosive): boolean => breachRadius > 0;

/**
 * Where the Combatant stands as the demonstration opens: where every Explosive that breaks something reaches the middle
 * of the Combat map, and under no roof, which would hide them. Of those Tiles it is the nearest to the Starting area of
 * the Agents' side, so that they come from where a fight would bring them.
 */
function openingTile(
  map: CombatMap,
  pieces: PieceCatalog,
  explosives: readonly Explosive[],
): TilePosition | null {
  const middle = { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const nearest = (tiles: readonly TilePosition[], to: TilePosition): TilePosition | null =>
    tiles.toSorted((a, b) => tileDistance(a, to) - tileDistance(b, to))[0] ?? null;
  const layout = layoutOf(map, pieces);
  const start = nearest(startingAreaTiles(layout, 'agents'), middle);
  const reach = Math.min(...explosives.filter(breaksSomething).map(({ range }) => range ?? 0));
  const near: TilePosition[] = [];
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const tile = { x, y };
      if (
        tileDistance(tile, middle) <= reach &&
        !map.roofs.some(
          (roof) => x >= roof.x && x < roof.x + roof.width && y >= roof.y && y < roof.y + roof.depth,
        ) &&
        tileObjectAt(layout, tile) === null
      ) {
        near.push(tile);
      }
    }
  }
  return start === null ? null : (nearest(near, start) ?? start);
}

/**
 * The demonstration on a Combat map that nothing has broken yet, right after Begin, in which no Tactical AI plays. The
 * Combatant stands on `at`, or where the demonstration opens where `at` is null or a Tile object stands on it. It is
 * refused where the Combat map is not valid; null where the Game build has nobody to show.
 */
export function demolitionOn(
  tools: CombatTools,
  content: SetupContent,
  map: CombatMap,
  pieces: PieceCatalog,
  at: TilePosition | null,
): Result<TacticalCombatState> | null {
  const setup = demolitionSetup(content, map);
  if (setup === null) {
    return null;
  }
  let begun = tools.startTacticalCombat(setup);
  for (const input of [
    { kind: 'begin' },
    { kind: 'setTacticalAi', side: 'agents', on: false },
    { kind: 'setTacticalAi', side: 'enemies', on: false },
  ] as const) {
    begun = begun.ok ? tools.applyTacticalInput(begun.value, input) : begun;
  }
  if (!begun.ok) {
    return begun;
  }
  // A setup takes only Explosives of the Game build, so the others are added to the state.
  const explosives = demolitionExplosives(begun.value.explosives);
  begun = tools.advanceTacticalCombat(
    withCombatant({ ...begun.value, explosives }, DEMOLISHER, { explosives: carriedOf(explosives) }),
    0,
  );
  if (!begun.ok) {
    return begun;
  }
  for (const tile of [at, openingTile(map, pieces, content.explosives)]) {
    const put = tile === null ? null : putOn(tools, begun.value, tile, pieces);
    if (put?.ok === true) {
      return put;
    }
  }
  return begun;
}

/** The Explosive with which the demonstration opens: the one that reaches farthest of those that break something. */
export const openingExplosive = (explosives: readonly Explosive[]): string | null =>
  explosives.filter(breaksSomething).toSorted((a, b) => (b.range ?? 0) - (a.range ?? 0))[0]?.id ?? null;
