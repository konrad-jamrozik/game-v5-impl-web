/**
 * Tests of CSIM2, Symbols: the symbols of the Tasks and of the Exposure over the Combatants, the Go to marks on the
 * floor, and what the line above the Map view tells of each side, on the modules that decide them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { TacticalCombatState, TacticalCombatant } from '../../src/engine/index.ts';
import {
  GO_TO_CHOICES,
  NO_READINGS,
  SYMBOL_LOOKS,
  combatViewAt,
  nextGoToChoice,
  sideCommand,
  taskSymbolLook,
  type ViewReadings,
} from '../../src/web/combat-v2/combat-model.ts';
import {
  STANCE_SYMBOLS,
  SYMBOLS,
  TASK_SYMBOLS,
  dangerScaleHex,
  exposureOpacity,
  exposureSeverity,
  healthBarHex,
} from '../../src/web/combat-v2/symbols.ts';
import { PIECES, at, begunByHand, field, goTo, ordered, scene } from '../helpers/tactical-combat.ts';

const noShot = (): null => null;

/**
 * A fight by hand on a field: three Agents in the west and two Soldiers in the east. On so small a field the sides
 * are in Bounding overwatch at Begin, so the state is given back as it is before that: no Fire team makes a Bound, and
 * every Combatant is Advancing.
 */
function fight(): TacticalCombatState {
  const begun = fightAtBegin();
  return {
    ...begun,
    tacticians: {
      agents: { ...begun.tacticians.agents, bounding: null, boundSince: 0 },
      enemies: { ...begun.tacticians.enemies, bounding: null, boundSince: 0 },
    },
    combatants: begun.combatants.map((item) => ({ ...item, task: 'advancing', boundFrom: null })),
  };
}

function fightAtBegin(): TacticalCombatState {
  return begunByHand(
    scene(
      field(),
      [
        { tile: at(2, 2), setup: { name: 'Agent 1' }, values: { facing: 'east' } },
        { tile: at(0, 5), setup: { name: 'Agent 2' }, values: { facing: 'east' } },
        { tile: at(0, 7), setup: { name: 'Agent 3' }, values: { facing: 'east' } },
      ],
      [
        { tile: at(10, 6), setup: { name: 'Soldier 1' }, values: { facing: 'west' } },
        { tile: at(8, 3), setup: { name: 'Soldier 2' }, values: { facing: 'west' } },
      ],
    ),
  );
}

/** The same state with some values of one Combatant changed. */
const withCombatant = (
  state: TacticalCombatState,
  id: string,
  values: Partial<TacticalCombatant>,
): TacticalCombatState => ({
  ...state,
  combatants: state.combatants.map((item) => (item.id === id ? { ...item, ...values } : item)),
});

const viewOf = (
  state: TacticalCombatState,
  readings: Partial<ViewReadings>,
  selected: string | null = null,
) =>
  combatViewAt({
    state,
    pieces: PIECES,
    time: state.time,
    selected,
    shotOf: noShot,
    readings: { ...NO_READINGS, ...readings },
  });

describe('CSIM2: Symbols', () => {
  it('each Task has a symbol of its own, and each Stance that of the Task named after it', () => {
    const symbols = Object.values(TASK_SYMBOLS);
    expect(new Set(symbols).size).toBe(5);
    expect(symbols).not.toContain('triangle');
    for (const symbol of [...symbols, 'triangle' as const]) {
      expect(SYMBOLS[symbol].stroke + SYMBOLS[symbol].fill).not.toBe('');
    }
    expect(STANCE_SYMBOLS).toEqual({
      advance: TASK_SYMBOLS.advancing,
      holdPosition: TASK_SYMBOLS.holding,
      fallBack: TASK_SYMBOLS.fallingBack,
    });
  });

  it('Exposure symbols: the severity is the share of the current health that the Exposure takes in 20 Time Units', () => {
    // A current health of 24 and an Exposure of 0.60: 0.60 × 20 / 24 = 50%.
    expect(exposureSeverity(60, 2400)).toBe(50);
    expect(exposureSeverity(0, 2400)).toBe(0);
    expect(exposureSeverity(300, 2400)).toBe(100);
    // The opacity runs from 40% to 100%, and the colour follows the Danger scale.
    expect(exposureOpacity(0)).toBeCloseTo(0.4);
    expect(exposureOpacity(50)).toBeCloseTo(0.7);
    expect(exposureOpacity(100)).toBeCloseTo(1);
    expect(dangerScaleHex(0)).toBe('#e8e4d8');
    expect(dangerScaleHex(25)).toBe('#e3c14b');
    expect(dangerScaleHex(50)).toBe('#ff8a33');
    expect(dangerScaleHex(75)).toBe('#ff7f78');
    expect(dangerScaleHex(100)).toBe('#a3271f');
    // 12.5% is halfway between Text and Warning.
    expect(dangerScaleHex(12.5)).toBe('#e6d392');
  });

  it('Names: a name stands under the selected Combatant, the one under the pointer, and each a pressed line names, and under every one Able to fight while Names are on', () => {
    const state = withCombatant(fight(), 'enemies-2', { condition: 'dead' });
    const agent = state.combatants[0]!;
    const dead = state.combatants.find((item) => item.id === 'enemies-2')!;
    expect(viewOf(state, {}).labels).toEqual([]);
    expect(viewOf(state, {}, agent.id).labels).toEqual([
      { at: { x: 2.5, z: 2.5 }, name: agent.name, framed: false },
    ]);
    // The frame stands around a Combatant that a pressed line names, also one that is not Able to fight.
    const marked = combatViewAt({
      state,
      pieces: PIECES,
      time: state.time,
      selected: null,
      shotOf: noShot,
      readings: NO_READINGS,
      hovered: agent.id,
      marked: [dead.id],
    }).labels;
    expect(marked.map((label) => [label.name, label.framed])).toEqual([
      [agent.name, false],
      [dead.name, true],
    ]);
    // Names: every Combatant Able to fight, and no other.
    const all = viewOf(state, { names: true }).labels;
    expect(all).toHaveLength(4);
    expect(all.map((label) => label.name)).not.toContain(dead.name);
  });

  it('the Map view is told the symbol of the Task and the severity of the Exposure of each Combatant Able to fight', () => {
    const state = withCombatant(fight(), 'enemies-2', { condition: 'dead' });
    expect(viewOf(state, {}).symbols).toEqual([]);
    const agent = state.combatants[0]!;
    const view = viewOf(state, {
      taskSymbols: true,
      exposures: [{ combatant: agent.id, exposure: 60 }],
    });
    // The Combatant that is not Able to fight has none.
    expect(view.symbols).toHaveLength(4);
    expect(view.symbols[0]).toEqual({
      at: { x: 2.5, z: 2.5 },
      task: TASK_SYMBOLS[agent.task],
      ...taskSymbolLook(agent),
      severity: exposureSeverity(60, agent.healthHundredths),
      health: null,
    });
    // Health bars: the share of its health and of its armor that a Combatant has left; none for an armor of 0.
    const hurt = withCombatant(state, agent.id, {
      healthHundredths: (agent.maxHealth * 100) / 2,
      armor: 10,
      currentArmor: 4,
    });
    const bars = viewOf(hurt, { healthBars: true }).symbols;
    expect(bars[0]).toMatchObject({ task: null, severity: null, health: { health: 0.5, armor: 0.4 } });
    expect(
      viewOf(withCombatant(state, agent.id, { armor: 0, currentArmor: 0 }), { healthBars: true }).symbols[0]!
        .health,
    ).toEqual({
      health: 1,
      armor: null,
    });
    // Its colour runs from Positive at full health over the Danger scale to Danger deep at none.
    expect(healthBarHex(1)).toBe('#b7c77a');
    expect(healthBarHex(0.5)).toBe('#ff8a33');
    expect(healthBarHex(0)).toBe('#a3271f');
    // A Combatant with an Exposure of 0 has no triangle.
    expect(view.symbols[1]!.severity).toBeNull();
    // Task symbols off: the triangles alone.
    const alone = viewOf(state, { exposures: [{ combatant: agent.id, exposure: 60 }] });
    expect(alone.symbols.every((item) => item.task === null)).toBe(true);
    expect(alone.symbols[0]!.severity).not.toBeNull();
    // The symbol of a Bounding Combatant that has made its move of the Bound is faded.
    const bounding = withCombatant(state, agent.id, { task: 'bounding', boundFrom: agent.tile });
    expect(viewOf(bounding, { taskSymbols: true }).symbols[0]).toMatchObject({
      task: 'chevrons',
      faded: false,
    });
    const moved = withCombatant(state, agent.id, { task: 'bounding', boundFrom: null });
    expect(viewOf(moved, { taskSymbols: true }).symbols[0]).toMatchObject({
      task: 'chevrons',
      faded: true,
    });
    // Its colour tells what the Combatant does with its weapon: lowered, raised, or shooting.
    const doing = (kind: string) => ({ kind }) as unknown as TacticalCombatant['action'];
    expect(taskSymbolLook({ ...agent, raised: false, action: null }).colour).toBe('text');
    expect(taskSymbolLook({ ...agent, raised: true, action: null }).colour).toBe('warning');
    expect(taskSymbolLook({ ...agent, raised: false, action: doing('raise') }).colour).toBe('text');
    for (const kind of ['aim', 'fire', 'recover']) {
      expect(taskSymbolLook({ ...agent, raised: true, action: doing(kind) }).colour).toBe('accent');
    }
    expect(SYMBOL_LOOKS.map((look) => look.name)).toEqual([
      'Weapon lowered',
      'Weapon raised',
      'Shoots',
      'Bounding: move of the Bound made',
    ]);
  });

  it('Go to marks: the Tile that the Go to of each Combatant names, and with Paths the line of the Path to it', () => {
    const state = ordered(fight(), 'agents-1', goTo(at(5, 2)));
    expect(GO_TO_CHOICES.map((item) => item.label)).toEqual(['Off', 'Tiles', 'Tiles and Paths']);
    expect(nextGoToChoice('off')).toBe('tiles');
    expect(nextGoToChoice('tiles')).toBe('paths');
    expect(nextGoToChoice('paths')).toBe('off');
    expect(viewOf(state, { goToMarks: 'off' }).goTos).toEqual([]);
    const marks = viewOf(state, { goToMarks: 'tiles' }).goTos.filter((mark) => mark.side === 'agents');
    expect(marks).toEqual([{ side: 'agents', tile: at(5, 2), path: [] }]);
    // The Tile of the selected Combatant is left to its mark in Accent.
    const selected = viewOf(state, { goToMarks: 'tiles' }, 'agents-1').goTos;
    expect(selected.find((mark) => mark.side === 'agents')?.tile).toBeNull();
    // Tiles and Paths: one stretch of the line for each Tile of the Path.
    const goToPaths = new Map([['agents-1', [at(3, 2), at(4, 2), at(5, 2)]]]);
    const withPaths = viewOf(state, { goToMarks: 'paths', goToPaths }).goTos;
    expect(withPaths.find((mark) => mark.side === 'agents')?.path).toHaveLength(3);
    // With Tiles alone no Path is drawn, whatever Paths are known.
    const tilesOnly = viewOf(state, { goToMarks: 'tiles', goToPaths }).goTos;
    expect(tilesOnly.find((mark) => mark.side === 'agents')?.path).toEqual([]);
  });

  it('the line above the Map view tells the Stance of a side, its Bound, and its retreat', () => {
    const state = fight();
    // At Begin each Combatant has Advance, left to the Tactical AI, and no side is in Bounding overwatch.
    expect(sideCommand(state, 'agents')).toEqual({
      side: 'agents',
      name: "Agents' side",
      stance: 'advance',
      stanceSymbol: 'arrow',
      stanceText: 'Advance',
      ai: true,
      fireTeam: null,
      retreating: false,
    });
    // Bounding overwatch: the Fire team that makes the Bound, "Fire team 1" for the first.
    const bounding: TacticalCombatState = {
      ...state,
      tacticians: { ...state.tacticians, enemies: { ...state.tacticians.enemies, bounding: 1 } },
    };
    expect(sideCommand(bounding, 'enemies').fireTeam).toBe('Fire team 2');
    expect(sideCommand(bounding, 'agents').fireTeam).toBeNull();
    // A Stance that was set for all of them is no longer marked AI.
    let held = state;
    for (const id of ['agents-1', 'agents-2', 'agents-3']) {
      held = withCombatant(held, id, { stance: 'holdPosition', stanceChoice: 'holdPosition' });
    }
    expect(sideCommand(held, 'agents')).toMatchObject({
      stance: 'holdPosition',
      stanceSymbol: 'shield',
      stanceText: 'Hold position',
      ai: false,
    });
    // Where their Stances differ it reads "Mixed Stances", without a symbol.
    const mixed = withCombatant(state, 'agents-1', { stance: 'fallBack', stanceChoice: 'fallBack' });
    expect(sideCommand(mixed, 'agents')).toMatchObject({
      stance: 'mixed',
      stanceSymbol: null,
      stanceText: 'Mixed Stances',
      ai: false,
    });
    // Retreating: for the Agents' side alone.
    const retreating = { ...state, retreating: true };
    expect(sideCommand(retreating, 'agents').retreating).toBe(true);
    expect(sideCommand(retreating, 'enemies').retreating).toBe(false);
    // A side with no Combatant Able to fight reads its name alone.
    let fallen = state;
    for (const id of ['enemies-1', 'enemies-2']) {
      fallen = withCombatant(fallen, id, { condition: 'dead' });
    }
    expect(sideCommand(fallen, 'enemies')).toMatchObject({ stance: null, stanceText: null, fireTeam: null });
  });
});
