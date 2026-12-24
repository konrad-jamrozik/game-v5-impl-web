/**
 * Tests of CSIM2, What each side knows: which Combatants the Map view shows, and where, by the Show select, and where
 * the pointer finds them. What a side knows is for the engine to say, so the tests set it on the state.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { TacticalCombatState, TacticalContact, TilePosition } from '../../src/engine/index.ts';
import {
  NO_READINGS,
  NO_SELECTION,
  combatViewAt,
  combatantOn,
} from '../../src/web/combat-v2/combat-model.ts';
import { commandMarksOf, sideCommand } from '../../src/web/combat-v2/commands.ts';
import { stateShown, type KnowledgeChoice } from '../../src/web/combat-v2/known-view.ts';
import {
  PIECES,
  after,
  at,
  begun,
  begunByHand,
  combatant,
  field,
  scene,
  withValues,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
/** An Enemy that the Agents' side has Spotted. */
const SPOTTED = 'enemies-1';
/** One that it has not Spotted, and takes to be where it no longer is. */
const MOVED = 'enemies-2';
/** One of which it knows nothing. */
const UNKNOWN = 'enemies-3';
/** One that fell, of which it has no Contact. */
const FALLEN = 'enemies-4';

/** Where the Agents' side takes the Enemy that has gone on to be. */
const CONTACT_TILE = at(8, 6);

const placing = (): TacticalCombatState =>
  scene(
    field(14, 10),
    [{ tile: at(1, 1) }],
    [{ tile: at(9, 1) }, { tile: at(11, 4) }, { tile: at(12, 7) }, { tile: at(6, 8) }],
  );

/** A fight in which the Agents' side knows of each Enemy what its name above says. */
function fight(): TacticalCombatState {
  const state = begunByHand(placing());
  const contact: TacticalContact = {
    tile: CONTACT_TILE,
    facing: 'west',
    kneeling: false,
    lean: null,
    ducking: false,
    healthHundredths: 3000,
    currentArmor: 0,
    at: 0,
    by: 'saw',
    lookedBy: [],
  };
  const told = [
    [SPOTTED, { spotted: true, contact: null }],
    [MOVED, { spotted: false, contact }],
    [UNKNOWN, { spotted: false, contact: null }],
    [FALLEN, { spotted: false, contact: null, condition: 'incapacitated' }],
  ] as const;
  return told.reduce((now, [id, values]) => withValues(now, id, values), state);
}

/** The Tile each Combatant that the Map view shows is shown on. */
const shownOn = (state: TacticalCombatState, knowledge: KnowledgeChoice): Record<string, TilePosition> =>
  Object.fromEntries(
    combatViewAt({
      state,
      pieces: PIECES,
      time: state.time,
      selection: NO_SELECTION,
      shotOf: () => null,
      readings: NO_READINGS,
      knowledge,
    }).figures.map((figure) => [figure.id, at(figure.x, figure.y)]),
  );

const tilesOf = (state: TacticalCombatState): Record<string, TilePosition> =>
  Object.fromEntries(state.combatants.map((item) => [item.id, item.tile]));

describe('CSIM2: What each side knows', () => {
  it('shows an opponent of the side as it is while it is Spotted, and else as its Contact shows it, or not at all', () => {
    const state = fight();
    const { [UNKNOWN]: _unknown, ...others } = tilesOf(state);
    expect(shownOn(state, 'agents')).toEqual({ ...others, [MOVED]: CONTACT_TILE });
    // The side whose knowledge is shown is shown as it is, and so is each Combatant while everything is shown.
    expect(shownOn(state, 'enemies')).toEqual(tilesOf(state));
    expect(shownOn(state, 'everything')).toEqual(tilesOf(state));
  });

  it('outlines each Combatant shown that is Able to fight, and the figure of a Contact, while the outlines are on', () => {
    const outlined = (knowledge: KnowledgeChoice, outlines: boolean): readonly string[] => {
      const state = fight();
      const view = combatViewAt({
        state,
        pieces: PIECES,
        time: state.time,
        selection: NO_SELECTION,
        shotOf: () => null,
        readings: { ...NO_READINGS, outlines },
        knowledge,
      });
      return [...(view.outlined ?? [])].sort();
    };
    expect(outlined('everything', true)).toEqual([A1, SPOTTED, MOVED, UNKNOWN]);
    expect(outlined('agents', true)).toEqual([A1, SPOTTED, MOVED]);
    expect(outlined('everything', false)).toEqual([]);
  });

  it('tells the Plans and Jobs of a side unless only what the other side knows is shown', () => {
    const state = after(begun(placing()), 200);
    const told = (knowledge: KnowledgeChoice): readonly string[] => {
      const marks = commandMarksOf({
        state,
        time: state.time,
        knowledge,
        fireTeams: true,
        tactician: true,
        jobs: true,
      });
      const marked = [...(marks?.lines ?? []), ...(marks?.outlines ?? []), ...(marks?.texts ?? [])];
      const lines = (['agents', 'enemies'] as const).filter(
        (side) => sideCommand(state, side, knowledge).plans !== null,
      );
      return [...new Set([...marked.map(({ side }) => side), ...lines])].sort();
    };
    expect(told('everything')).toEqual(['agents', 'enemies']);
    expect(told('agents')).toEqual(['agents']);
    expect(told('enemies')).toEqual(['enemies']);
  });

  it('shows everything during Placement', () => {
    const state = withValues(placing(), UNKNOWN, { spotted: false, contact: null });
    expect(shownOn(state, 'agents')).toEqual(tilesOf(state));
  });

  it('the pointer finds each Combatant where the Map view shows it', () => {
    const state = fight();
    const found = (tile: TilePosition, knowledge: KnowledgeChoice): string | null =>
      combatantOn(stateShown(state, knowledge), tile)?.id ?? null;
    const tileOf = (id: string): TilePosition => combatant(state, id).tile;
    expect(found(tileOf(A1), 'agents')).toBe(A1);
    expect(found(tileOf(SPOTTED), 'agents')).toBe(SPOTTED);
    expect(found(CONTACT_TILE, 'agents')).toBe(MOVED);
    expect(found(tileOf(MOVED), 'agents')).toBeNull();
    expect(found(tileOf(UNKNOWN), 'agents')).toBeNull();
    expect(found(tileOf(MOVED), 'everything')).toBe(MOVED);
    expect(found(CONTACT_TILE, 'everything')).toBeNull();
  });
});
