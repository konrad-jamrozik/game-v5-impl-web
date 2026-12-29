/**
 * Tests of CSIM: Opening the Combat simulator, the Camera of the Map view, and the Crowns, on the modules that
 * decide them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  type GlobalConfigurationReport,
  type PieceKind,
  type PieceMaterial,
  type PiecePart,
} from '../../src/engine/index.ts';
import { isCrown, mapBoxes, mapShown, type DrawOptions } from '../../src/web/tactical-combat/map-model.ts';
import { oneKindGround } from '../../src/web/tactical-combat/piece-catalogue.ts';
import { boxPart, piecesWith } from '../helpers/tactical-combat.ts';
import { GlobalConfiguration, SETTINGS } from '../../src/engine/session/global-configuration.ts';
import { opensQuickCombats, simulatorAt } from '../../src/simulators/addresses.ts';
import { musicControlShownAt, musicPlaysAt } from '../../src/web/combat-simulator.ts';
import { offeredSimulators } from '../../src/web/simulators.ts';
import {
  CLICK_TRAVEL_PIXELS,
  CLOSEST_VIEW_TILES,
  ELEVATION,
  KEY_TURN_RATE,
  keyTurn,
  keyTurnDirection,
  OPENING_AZIMUTH,
  ZOOM_STEP,
  cameraDragOf,
  mouseButtonOf,
  moved,
  openingView,
  staysClick,
  turned,
  wholeMapViewHeight,
  zoomed,
} from '../../src/web/tactical-combat/camera.ts';

function configuration(values: Readonly<Record<string, boolean>>): GlobalConfigurationReport {
  return {
    settings: SETTINGS.map((descriptor) => ({
      setting: descriptor.setting,
      name: descriptor.name,
      effectiveValue: values[descriptor.setting] ?? descriptor.gameBuildDefault,
      gameBuildDefault: descriptor.gameBuildDefault,
      stored: descriptor.setting in values,
      permitted: descriptor.permitted,
    })),
    problems: [],
  };
}

describe('CSIM: Opening the Combat simulator', () => {
  it('MENU, Simulators: none is offered but while their setting, which is off by default, and Dev mode are both on', () => {
    const offered = (values: Readonly<Record<string, boolean>>): number =>
      offeredSimulators(configuration(values)).length;
    expect(offered({})).toBe(0);
    expect(offered({ simulatorsShown: true })).toBe(0);
    expect(offered({ devModeOn: true })).toBe(0);
    expect(offered({ simulatorsShown: true, devModeOn: true })).toBeGreaterThan(1);
  });

  it('opens at the screen for an address whose query holds combat-simulator, and for no other', () => {
    expect(simulatorAt('?combat-simulator')).toBe('combatSimulator');
    expect(simulatorAt('?seed=1&combat-simulator')).toBe('combatSimulator');
    expect(opensQuickCombats('?combat-simulator')).toBe(false);
    expect(simulatorAt('')).toBeNull();
  });

  it('QSIM: opens at the same screen with Quick combats for quick-combat-simulator', () => {
    expect(simulatorAt('?quick-combat-simulator')).toBe('combatSimulator');
    expect(opensQuickCombats('?quick-combat-simulator')).toBe(true);
  });

  it('keeps what was set, and opens a kept link, from before the screen had its name of today', () => {
    expect(simulatorAt('?combat-simulator-v2')).toBe('combatSimulator');
    const kept = new GlobalConfiguration();
    kept.load(
      JSON.stringify({ combatSimulatorV2Shown: true, combatSimulatorV2ViewOptions: '{"look":"flat"}' }),
    );
    expect(kept.effective('simulatorsShown')).toBe(true);
    expect(kept.effective('combatSimulatorViewOptions')).toBe('{"look":"flat"}');
    // What was set since then wins, whichever stands first in the stored text.
    kept.load(JSON.stringify({ simulatorsShown: false, combatSimulatorV2Shown: true }));
    expect(kept.effective('simulatorsShown')).toBe(false);
  });
});

describe('MUSIC: Playback', () => {
  it('Silent address: a GUI opened at the Combat simulator plays no music, whatever Music on is', () => {
    expect(musicPlaysAt('?combat-simulator', true)).toBe(false);
    expect(musicPlaysAt('?combat-simulator', false)).toBe(false);
    // Every other address follows Music on.
    expect(musicPlaysAt('', true)).toBe(true);
    expect(musicPlaysAt('?shooting-simulator', true)).toBe(true);
    expect(musicPlaysAt('', false)).toBe(false);
  });

  it('Music control on the Map view: not shown in a Session opened at the Silent address', () => {
    expect(musicControlShownAt('?combat-simulator')).toBe(false);
    expect(musicControlShownAt('')).toBe(true);
  });
});

describe('CSIM: Camera', () => {
  const size = { width: 40, height: 32 };
  const aspect = 16 / 9;

  it('pans with the primary and the middle mouse button, and turns with the secondary one', () => {
    expect(mouseButtonOf(0)).toBe('primary');
    expect(mouseButtonOf(1)).toBe('middle');
    expect(mouseButtonOf(2)).toBe('secondary');
    // A fourth button of a mouse does nothing on the Map view.
    expect(mouseButtonOf(3)).toBeNull();
    expect(cameraDragOf('primary')).toBe('pan');
    expect(cameraDragOf('middle')).toBe('pan');
    expect(cameraDragOf('secondary')).toBe('turn');
  });

  it('tells a click from a drag: a click stays within 4 pixels of where the button was pressed', () => {
    expect(CLICK_TRAVEL_PIXELS).toBe(4);
    expect(staysClick(0, 0)).toBe(true);
    // Exactly 4 pixels away is not more than 4 pixels.
    expect(staysClick(4, 0)).toBe(true);
    expect(staysClick(0, -4)).toBe(true);
    expect(staysClick(5, 0)).toBe(false);
    expect(staysClick(0, 5)).toBe(false);
    // The distance counts, not each direction alone: 3 right and 3 down is √18 pixels, more than 4.
    expect(staysClick(3, 3)).toBe(false);
    // And 2 left and 3 up is √13 pixels, less than 4.
    expect(staysClick(-2, -3)).toBe(true);
  });

  it('turns at a steady 90° a second while the Q key or the E key is held, and not while both are', () => {
    expect(KEY_TURN_RATE).toBeCloseTo(Math.PI / 2);
    // Q turns it to the left, E to the right, and both or none not at all.
    expect(keyTurnDirection({ left: true, right: false })).toBe(1);
    expect(keyTurnDirection({ left: false, right: true })).toBe(-1);
    expect(keyTurnDirection({ left: true, right: true })).toBe(0);
    expect(keyTurnDirection({ left: false, right: false })).toBe(0);
    // 90° a second: half a second is 45°, and one frame of a 60 Hz display 1.5°.
    expect(keyTurn(1, 0.5)).toBeCloseTo(Math.PI / 4);
    expect(keyTurn(-1, 0.5)).toBeCloseTo(-Math.PI / 4);
    expect(keyTurn(1, 1 / 60)).toBeCloseTo((1.5 * Math.PI) / 180);
    expect(keyTurn(0, 3)).toBeCloseTo(0);
    // By time, not by frame: thirty frames of a sixtieth of a second turn as far as one step of half a second.
    let frames = 0;
    for (let frame = 0; frame < 30; frame += 1) {
      frames += keyTurn(1, 1 / 60);
    }
    expect(frames).toBeCloseTo(keyTurn(1, 0.5));
    // A clock that steps back turns nothing.
    expect(keyTurn(1, -1)).toBeCloseTo(0);
  });

  it('turns around the point it looks at', () => {
    const KEY_TURN = Math.PI / 4;
    const view = openingView(size, aspect);
    const left = turned(view, KEY_TURN);
    expect([left.targetX, left.targetZ, left.viewHeight]).toEqual([
      view.targetX,
      view.targetZ,
      view.viewHeight,
    ]);
    expect(left.azimuth).toBeCloseTo(OPENING_AZIMUTH + Math.PI / 4);
    expect(turned(left, -KEY_TURN).azimuth).toBeCloseTo(view.azimuth);
    // Eight steps come round, and the angle stays within one turn.
    let round = view;
    for (let step = 0; step < 8; step += 1) {
      round = turned(round, KEY_TURN);
      expect(round.azimuth).toBeGreaterThanOrEqual(0);
      expect(round.azimuth).toBeLessThan(2 * Math.PI);
    }
    expect(Math.cos(round.azimuth)).toBeCloseTo(Math.cos(view.azimuth));
    expect(Math.sin(round.azimuth)).toBeCloseTo(Math.sin(view.azimuth));
  });

  it('zooms between the whole Combat map in view and 6 Tiles across the height of the Map view', () => {
    expect(CLOSEST_VIEW_TILES).toBe(6);
    const view = openingView(size, aspect);
    const whole = wholeMapViewHeight(size, aspect);
    expect(zoomed(view, -5, size, aspect).viewHeight).toBe(whole);
    expect(zoomed(view, 1, size, aspect).viewHeight).toBeCloseTo(whole / ZOOM_STEP);
    expect(zoomed(view, 1000, size, aspect).viewHeight).toBe(CLOSEST_VIEW_TILES);
    expect(zoomed(zoomed(view, 3, size, aspect), -3, size, aspect).viewHeight).toBeCloseTo(whole);
  });

  it('moves the point it looks at so that the floor follows the pointer', () => {
    // Looking north from the south: the camera's right is east.
    const south = { ...openingView(size, aspect), azimuth: Math.PI / 2, viewHeight: 10 };
    const pixels = 1000;
    const right = moved(south, 100, 0, pixels, size);
    // A drag of 100 pixels is 1 metre across; the floor goes right, so the point looked at goes west.
    expect(right.targetX).toBeCloseTo(south.targetX - 1);
    expect(right.targetZ).toBeCloseTo(south.targetZ);
    // A drag down pulls the floor toward the camera, so the point looked at goes north, by more than a metre.
    const down = moved(south, 0, 100, pixels, size);
    expect(down.targetX).toBeCloseTo(south.targetX);
    expect(down.targetZ).toBeCloseTo(south.targetZ - 1 / Math.sin(ELEVATION));
  });

  it('never moves the point it looks at past the rim of the Combat map', () => {
    const view = { ...openingView(size, aspect), viewHeight: 10 };
    for (const [dx, dy] of [
      [1e6, 0],
      [-1e6, 0],
      [0, 1e6],
      [0, -1e6],
      [1e6, -1e6],
    ] as const) {
      const far = moved(view, dx, dy, 1000, size);
      expect(far.targetX).toBeGreaterThanOrEqual(0);
      expect(far.targetX).toBeLessThanOrEqual(size.width);
      expect(far.targetZ).toBeGreaterThanOrEqual(0);
      expect(far.targetZ).toBeLessThanOrEqual(size.height);
    }
  });
});

describe('CSIM: Drawing of the Pieces, Crown', () => {
  const foliage: PieceMaterial = {
    id: 'test_foliage',
    name: 'Test foliage',
    covers: 'piece',
    stopsShots: false,
    color: '#4f8a3a',
    pattern: 'leaves',
    breaksAs: 'foliage',
  };
  const bark: PieceMaterial = {
    ...foliage,
    id: 'test_bark',
    name: 'Test bark',
    stopsShots: true,
    pattern: 'bark',
  };
  const objectKind = (id: string, parts: readonly PiecePart[]): PieceKind => ({
    id,
    name: id,
    standsOn: 'tiles',
    size: [1, 1],
    movement: null,
    sight: 'blocked',
    shelters: false,
    opensAs: null,
    parts,
    // A variant that puts bark in place of the foliage, so that the part stops a shot.
    variants: [{ id: 'bare', name: 'Bare', materials: [['test_foliage', 'test_bark']] }],
  });
  const crown = boxPart([-6, 30, -6], [21, 50, 21], 'test_foliage');
  const trunk = boxPart([6, 0, 6], [9, 40, 9], 'test_bark');
  const leaves = boxPart([1, 0, 1], [14, 12, 14], 'test_foliage');
  const tree = objectKind('test_tree', [crown, trunk]);
  const bush = objectKind('test_bush', [leaves]);
  const pieces = piecesWith([tree, bush], [foliage, bark]);

  it('is a part of a Tile object that stops no shot and reaches out over the Tiles around those it fills', () => {
    expect(isCrown(pieces, tree, null, crown)).toBe(true);
    // The trunk stops a shot, and the leaves of the bush stay over its Tile.
    expect(isCrown(pieces, tree, null, trunk)).toBe(false);
    expect(isCrown(pieces, bush, null, leaves)).toBe(false);
    // As the variant puts its PieceMaterial in place.
    expect(isCrown(pieces, tree, 'bare', crown)).toBe(false);
    // An Edge piece has none, e.g. the pane of a Wall with window, which stops no shot.
    const window = pieces.kind('wall_with_window')!;
    expect(window.parts.some((part) => isCrown(pieces, window, null, part))).toBe(false);
  });

  it('is drawn while the Crowns are shown, and while they are hidden the rest of its Piece stands as it is', () => {
    const shown = mapShown(oneKindGround(pieces, tree, null, 0).map, pieces);
    const drawn = { cutWalls: false, view: { x: 1, z: 1 } };
    const materials = (options: DrawOptions): string[] =>
      [...new Set(mapBoxes(shown, options).map((box) => box.material))].sort();
    // The Crowns are drawn where the options leave them out.
    expect(materials(drawn)).toEqual(['test_bark', 'test_foliage']);
    expect(materials({ ...drawn, crowns: true })).toEqual(['test_bark', 'test_foliage']);
    expect(materials({ ...drawn, crowns: false })).toEqual(['test_bark']);
    const height = (crowns: boolean): number =>
      Math.max(
        ...mapBoxes(shown, { ...drawn, crowns })
          .filter((box) => box.material === 'test_bark')
          .map((box) => box.y + box.sizeY / 2),
      );
    expect(height(false)).toBe(height(true));
  });
});
