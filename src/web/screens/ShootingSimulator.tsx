/**
 * SSIM: the Shooting simulator. The Map view of the Combat simulator V2 takes the left half of the screen and the
 * Shooting panel the right half, with the Sights view and the readout above its tabs; one row of controls stands above
 * both. The Panel button gives the Shooting panel the whole screen under the row, with the Map view and the Sights view
 * as small views in its bottom right corner, and Enlarge sights swaps the places of the Sights view and the Map view.
 * It has no Campaign.
 *
 * Everything it shows is what a Tactical combat would do, because it is one: `shooting/measure.ts` builds the ground
 * round the target, starts the Tactical combat with the Shooting values, places the two Combatants in Placement, and
 * asks the operations of `session.combatSimulator` for the Spread and the Hit chance. This component holds the
 * controls, which the Global configuration setting Shooting simulator options keeps, and draws what those operations
 * answer.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  FACINGS,
  FACING_NAMES,
  SHOOTING_EDGES,
  SHOOTING_GROUND_SIZE,
  STEP_TYPES,
  STEP_TYPE_NAMES,
  TIME_UNIT,
  bodyBuildOf,
  bodyHoldOf,
  rotatedFacing,
  shootingGround,
  weaponPoint,
  type BodyFigure,
  type CombatSimulatorContent,
  type Direction,
  type Facing,
  type ShootingEdge,
  type ShotPicture,
  type Side,
  type StepType,
  type TacticalBody,
  type TacticalCombatState,
  type TilePosition,
  type VoxelPoint,
} from '../../engine/index.ts';
import { seedFrom } from '../combat-simulator.ts';
import { lookButtonLabel, nextLook } from '../combat-simulator-v2.ts';
import {
  NO_READINGS,
  NO_SELECTION,
  PLAY_ON_TIME,
  TIME_UNITS_A_SECOND,
  combatViewAt,
  heardShotsFrom,
  pointedTile,
  tileUnder,
  type ShotOf,
} from '../combat-v2/combat-model.ts';
import {
  scenePointOfVoxels,
  type CombatView,
  type FigurePose,
  type ScenePoint,
  type ShotMark,
  type TileTint,
} from '../combat-v2/combat-view.ts';
import { TacticalRunner } from '../combat-v2/tactical-runner.ts';
import { fireVolleys, type FireOrder, type FiredShot, type FiredVolley } from '../shooting/fire.ts';
import { heightOfVoxels, mapShown, pieceCatalogOfTools } from '../combat-v2/map-model.ts';
import { seenFrom } from '../combat-v2/pov.ts';
import { landsAfter } from '../combat-v2/shot-effects.ts';
import { webgl2Offered, type MapPointerEvent, type MapSceneHandle } from '../combat-v2/map-scene.ts';
import { bodyOutlineBoxes, type OutlineBox } from '../combat-v2/piece-catalogue.ts';
import { playShotSounds } from '../combat-v2/shot-sounds.ts';
import type { ShotKind } from '../combat-replay.ts';
import { sliderFill } from '../slider.ts';
import { playReplaySound, playSound } from '../sound-player.ts';
import { SOUND, shotSoundName } from '../sounds.ts';
import {
  firstFireTime,
  playEndsOf,
  playedPose,
  playedShots,
  spreadAt,
  volleyPlayOf,
  widestSpread,
} from '../shooting/playback.ts';
import { setSetting, settingValue, theEngine, useSnapshot } from '../store.ts';
import {
  HAND_SPREAD_LEAST,
  HAND_SPREAD_MOST,
  HAND_SPREAD_STEP,
  NO_EDITS,
  SHOOTING_OPTIONS_SETTING,
  SHOOTING_TABS,
  ACCURACY_LEAST,
  ACCURACY_MOST,
  keptEdits,
  shootingOptionsOf,
  shootingOptionsText,
  shootingValuesOf,
  type ShootingControls,
  type ShootingEdits,
  type ShootingOptions,
  type ShootingTab,
  type ShootingValues,
} from '../shooting/options.ts';
import {
  aimedSpread,
  distanceToTarget,
  observedOf,
  permittedEdits,
  placedCombat,
  secondMayStand,
  shooterMayStand,
  shotPictureOf,
  volleyHitCounts,
  type PlacedCombat,
} from '../shooting/measure.ts';
import {
  CONDITION_TOOLTIPS,
  EDGE_NAMES,
  LEAN_OPTION_NAMES,
  PLACEMENT_SEED,
  distanceText,
  handlingOf,
  percentText,
  ringTints,
  sameTile,
  shootingSetup,
  shotTypeOf,
  spreadDegreesText,
} from '../shooting/shot.ts';
import { Button, CloseControl, NumberField, typingIn } from '../ui.tsx';
import { ShotTypeButtons } from './ShotTypeButtons.tsx';
import { HelpNote, type HelpPart, type HelpSymbol } from './HelpNote.tsx';
import { MapView } from './MapView.tsx';
import { ChartsTab } from './ShootingCharts.tsx';
import { FireButtons, FireResults, HitCountsTable } from './ShootingFire.tsx';
import { ValuesTab } from './ShootingValues.tsx';
import { VolleyPlayback } from './ShootingPlayback.tsx';
import { SightsView } from './SightsView.tsx';

/** SSIM, Layout: the names of the tabs of the Shooting panel. */
const TAB_NAMES: Readonly<Record<ShootingTab, string>> = { shot: 'Shot', charts: 'Charts', values: 'Values' };

/** SSIM, Layout, Help: the note tells how the Combatants are placed and turned and the Aim point set. */
const HELP_TITLE = 'Pointer and keys';
const HELP_PARTS: readonly HelpPart[] = [
  {
    heading: 'Shooter',
    text: 'Click a Tile of the Map view to place the shooter there, facing the target, or drag the shooter to a Tile.',
  },
  {
    heading: 'Second Agent',
    text: 'Turn it on in the Shot tab to see how its body stands in the way of the shot. It stays next to the shooter, toward the target, until you drag it to another Tile. The Voxels checkbox outlines its body, and the readout says how many shots hit it.',
  },
  {
    heading: 'Target',
    text: 'Drag the target on the Map view to move it to another Tile; the ground is built round it again. Press Q or E to turn it by 45° to the left or to the right.',
  },
  {
    heading: 'Aim point',
    text: 'Click in the Sights view to aim at the point under the pointer. Aim automatically gives the Aim point back to the rules.',
  },
  {
    heading: 'Camera',
    text: 'Drag the Map view to move it, drag it with the right mouse button to turn it, and turn the mouse wheel to zoom. In the Sights view, the mouse wheel zooms toward the pointer, and a drag with the right mouse button moves the zoomed view.',
  },
  {
    heading: 'Panel',
    text: 'Press P to give the Shooting panel the whole screen, or half of it again.',
  },
];
const HELP_SYMBOLS_TITLE = 'Sights view';
const HELP_SYMBOLS: readonly HelpSymbol[] = [
  { symbol: null, accent: false, heading: 'Circle', text: 'The Spread of the shot.' },
  {
    symbol: null,
    accent: false,
    heading: 'Dashed circle',
    text: 'Half the Spread, within which half the shots fall.',
  },
  { symbol: null, accent: false, heading: 'Cross', text: 'The Aim point.' },
];

/** SSIM, Shooter and target, Target: the words of the Facing select of the target. */
const TOWARD_THE_SHOOTER = 'Toward the shooter';
const facingOptionName = (facing: Facing): string =>
  `${FACING_NAMES[facing].charAt(0).toUpperCase()}${FACING_NAMES[facing].slice(1)}`;

/** The Map view shows no Tile marked by a check. */
const NO_MARKS: readonly { x: number; y: number }[] = [];
const NO_TINTS: readonly TileTint[] = [];
const NO_BODIES: readonly TacticalBody[] = [];
const NO_VOLLEYS: readonly FiredVolley[] = [];
const NO_SHOTS: readonly FiredShot[] = [];

/**
 * SSIM, Fire mode, Marks: the Volleys fired since the marks were last cleared, with the key of the ground, the
 * Combatants, the Shooting values, and the Shot type they were fired with; a change of any of these clears them.
 */
interface FiredSet {
  readonly key: string;
  readonly volleys: readonly FiredVolley[];
  /** How many of them, at their end, the last press fired. */
  readonly last: number;
}
const NOTHING_FIRED: FiredSet = { key: '', volleys: NO_VOLLEYS, last: 0 };

/** SSIM, Fire mode, Firing: "Fire ×1" plays its Volley on the Map view, Tick by Tick, at the Speed 1×. */
interface Playback {
  readonly key: string;
  readonly states: readonly TacticalCombatState[];
  readonly volleys: readonly FiredVolley[];
}

/** SSIM, Layout, Voxels: the body of one Combatant whose Voxels are outlined. */
interface OutlinedBody {
  readonly combatant: string;
  readonly side: Side;
  readonly tile: TilePosition;
  readonly facing: Facing;
  readonly kneeling: boolean;
  readonly kneelsUp: boolean;
  readonly lean: Direction | null;
  readonly figure: BodyFigure;
}

/** SSIM, Fire mode, Marks: the colour of the mark of a shot, by what it hit where it ended. */
const toneOf = (hit: FiredShot['hit']): ShotMark['tone'] =>
  hit === 'target' ? 'positive' : hit === 'piece' ? 'secondary' : 'danger';
const markOf = (shot: FiredShot, faint: boolean): ShotMark => ({
  point: scenePointOfVoxels(shot.at),
  tone: toneOf(shot.hit),
  faint,
});

/** How far beside the middle of its Tile the Sights view keeps the target's body in sight, in metres, for a Lean. */
const TARGET_REACH = 0.7;

/** SSIM, Shooter and target, Target: the Tile a drag of the target would move it to is tinted so strongly. */
const DRAG_TINT_STRENGTH = 0.8;

/** How many Ticks of a Tactical combat pass in a second at the Speed 1×. */
const TICKS_A_SECOND = TIME_UNITS_A_SECOND * TIME_UNIT;

/**
 * The most seconds a playback moves on by between two frames: a shot is seen for less than a tenth of a second at the
 * Speed 1×, so a frame that the browser was late with, e.g. the first one, must not skip it.
 */
const FRAME_MOST = 0.05;

/** The property of the TacticalCombatParameters that holds the times of each Step type. */
const STEP_TIMES = {
  cautious: 'cautiousStep',
  standard: 'standardStep',
  sprint: 'sprintStep',
} as const satisfies Record<StepType, string>;

/**
 * SSIM, Shooter and target, Target crossing: the target walks on the spot as if it had covered this much ground first,
 * in Tiles, so that it is in its gait from the start.
 */
const WALK_COVERED = 100;

/** SSIM, Volley playback: the playback shown, with the key of what it was played for, its time in Ticks, and whether it plays. */
interface Played {
  readonly key: string;
  readonly time: number;
  readonly playing: boolean;
}

/** The seconds since `running` became true, told again at each frame while it stays true; 0 while it is false. */
function useFrameClock(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) {
      setSeconds(0);
      return undefined;
    }
    let request = 0;
    let started: number | null = null;
    const step = (now: number) => {
      started ??= now;
      setSeconds((now - started) / 1000);
      request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(request);
    };
  }, [running]);
  return seconds;
}

export function ShootingSimulator({ onClose }: { onClose: () => void }) {
  const { session } = theEngine();
  const tools = session.combatSimulator;
  const snapshot = useSnapshot();

  // SSIM, Values: the screen opens as it was left, by the Global configuration setting Shooting simulator options.
  const optionsValue = settingValue(snapshot.configuration, SHOOTING_OPTIONS_SETTING);
  const options = useMemo(() => shootingOptionsOf(optionsValue), [optionsValue]);
  const optionsNow = useRef<ShootingOptions>(options);
  optionsNow.current = options;
  const store = (next: ShootingOptions) => {
    optionsNow.current = next;
    void setSetting(SHOOTING_OPTIONS_SETTING, shootingOptionsText(next));
  };
  /** Sets some controls, and keeps them in the setting. */
  const setControls = (change: Partial<ShootingControls>) => {
    store({ ...optionsNow.current, controls: { ...optionsNow.current.controls, ...change } });
  };
  const setControlsNow = useRef(setControls);
  setControlsNow.current = setControls;
  /** SSIM, Values, Edits: sets the edits of the Shooting values, and keeps them in the setting. */
  const setEdits = (edits: ShootingEdits) => {
    store({ ...optionsNow.current, edits });
  };
  const { controls } = options;

  // What the screen reads of the Game build once: the Weapons and the archetype of an Agent, the kinds of Piece, and
  // the Shooting values of the Game build.
  const content = useMemo<CombatSimulatorContent | null>(() => {
    const result = tools.getContent();
    return result.ok ? result.value : null;
  }, [tools]);
  const pieces = useMemo(() => pieceCatalogOfTools(tools), [tools]);
  const base = useMemo<ShootingValues | null>(() => {
    const handlings = tools.getWeaponHandlings();
    const parameters = tools.getTacticalCombatParameters();
    return handlings.ok && parameters.ok
      ? { handlings: handlings.value, parameters: parameters.value }
      : null;
  }, [tools]);
  // SSIM, Glossary, Shooting values: those of the Game build with the edits in place of the values they change. Edits
  // of a Weapon or a property that the Game build no longer has are dropped, and so are those its GDR does not permit.
  // They are read by their text, so that a change of a control alone keeps the same Shooting values.
  const editsText = JSON.stringify(options.edits);
  const edits = useMemo(
    () =>
      base === null
        ? NO_EDITS
        : permittedEdits(tools, base, keptEdits(base, JSON.parse(editsText) as ShootingEdits)),
    [tools, base, editsText],
  );
  const values = useMemo(() => (base === null ? null : shootingValuesOf(base, edits)), [base, edits]);
  const handling = values === null ? null : handlingOf(controls, values.handlings);
  const shotType = handling === null ? null : shotTypeOf(controls, handling);
  const shotOf = useMemo<ShotOf>(() => {
    const shots = new Map(content?.weapons.map((weapon) => [weapon.id, weapon.shot]));
    return (weapon) => shots.get(weapon) ?? null;
  }, [content]);
  const weaponName = (weapon: string): string =>
    content?.weapons.find((item) => item.id === weapon)?.name ?? weapon;

  // SSIM, Ground: the Combat map that the screen builds round the target's Tile, with the Pieces the controls put round
  // the target. The Tile is read by its column and row, so that a change of another control keeps the same ground.
  const { sandbags, edge, wallToLeanFrom } = controls;
  const { x: targetX, y: targetY } = controls.targetTile;
  const targetTile = useMemo(() => ({ x: targetX, y: targetY }), [targetX, targetY]);
  const ground = useMemo(
    () => shootingGround(pieces, targetTile, { sandbags, edge, wallToLeanFrom }),
    [pieces, targetTile, sandbags, edge, wallToLeanFrom],
  );
  const groundShown = useMemo(() => mapShown(ground, pieces), [ground, pieces]);

  // SSIM, Shooter and target: the Tactical combat in Placement, with the Combatants placed.
  const { shootingAccuracy, shooterKneeling, shooterLean } = controls;
  const { secondAgent, secondKneeling } = controls;
  // The Tile it was dragged to is read by its text, so that a change of another control keeps the same Tactical combat.
  const secondTileText = JSON.stringify(controls.secondTile);
  const { targetKneeling, targetLean, targetFacing } = controls;
  const { lastStep, targetCrossing, spreadByHand, handSpread } = controls;
  // The Tile is read by its column and row, so that a change of another control keeps the same Tactical combat.
  const { x: shooterX, y: shooterY } = controls.shooterTile;
  const combat = useMemo<PlacedCombat | null>(() => {
    if (content === null || values === null || handling === null) {
      return null;
    }
    return placedCombat(tools, content, ground, values, handling, {
      shootingAccuracy,
      shooterTile: { x: shooterX, y: shooterY },
      shooterKneeling,
      shooterLean,
      targetTile,
      targetFacing,
      targetKneeling,
      targetLean,
      targetCrossing,
      secondAgent,
      secondKneeling,
      secondTile: JSON.parse(secondTileText) as TilePosition | null,
    });
  }, [
    tools,
    content,
    ground,
    values,
    handling,
    shootingAccuracy,
    shooterX,
    shooterY,
    shooterKneeling,
    shooterLean,
    targetTile,
    targetFacing,
    targetKneeling,
    targetLean,
    targetCrossing,
    secondAgent,
    secondKneeling,
    secondTileText,
  ]);
  const placedTile = combat?.ok === true ? combat.shooterTile : controls.shooterTile;
  const distance = distanceToTarget(placedTile, targetTile);
  // SSIM, Shooter and target, Target: where the shooter may no longer stand once the target moved, it stands on the
  // Tile the placement gave it, and the setting keeps that Tile.
  const placedX = placedTile.x;
  const placedY = placedTile.y;
  useEffect(() => {
    const now = optionsNow.current.controls.shooterTile;
    if (now.x !== placedX || now.y !== placedY) {
      setControlsNow.current({ shooterTile: { x: placedX, y: placedY } });
    }
  }, [placedX, placedY]);
  // SSIM, Shooter and target, Second Agent: where it may no longer stand on the Tile it was dragged to, it stays next to
  // the shooter again, and the setting keeps no Tile for it.
  const secondLost = combat?.ok === true && combat.second?.follows === true && secondTileText !== 'null';
  useEffect(() => {
    if (secondLost) {
      setControlsNow.current({ secondTile: null });
    }
  }, [secondLost]);

  // SSIM, Spread and Hit chance: the Spread of the first Fire of a Volley of the Shot type, or the one set by hand.
  // The Aim point is read by its text, so that a change of another control keeps the same one.
  const aimPointText = JSON.stringify(controls.aimPoint);
  const aimPoint = useMemo(() => JSON.parse(aimPointText) as VoxelPoint | null, [aimPointText]);
  const aimed = useMemo(() => {
    if (values === null || handling === null || shotType === null) {
      return null;
    }
    return aimedSpread(
      tools,
      values,
      handling,
      shotType,
      { shootingAccuracy, shooterKneeling, lastStep, targetCrossing },
      distance,
    );
  }, [
    tools,
    values,
    handling,
    shotType,
    shootingAccuracy,
    shooterKneeling,
    lastStep,
    targetCrossing,
    distance,
  ]);
  const spread = spreadByHand ? handSpread : aimed?.ok === true ? aimed.spread : null;

  // SSIM, Spread and Hit chance, Readout: where a shot of that Spread would end.
  const pictured = useMemo(
    () => (combat === null || spread === null ? null : shotPictureOf(tools, combat, spread, aimPoint)),
    [tools, combat, spread, aimPoint],
  );
  const picture = pictured?.ok === true ? pictured.picture : null;

  // CSIM2, Combatants on the Map view, Kneeling and Lean: what the rules hold of the body of each Combatant.
  const bodies = useMemo(() => {
    if (combat === null || !combat.ok) {
      return NO_BODIES;
    }
    const result = tools.getTacticalBodies(combat.state);
    return result.ok ? result.value : NO_BODIES;
  }, [tools, combat]);

  // SSIM, Hit counts: where a Volley of the Shot type makes more than one shot.
  const hitCounts = useMemo(
    () =>
      values === null || handling === null || shotType === null || combat === null
        ? null
        : volleyHitCounts(
            tools,
            values,
            handling,
            shotType,
            { shootingAccuracy, shooterKneeling, lastStep, targetCrossing },
            combat,
            aimPoint,
          ),
    [
      tools,
      values,
      handling,
      shotType,
      shootingAccuracy,
      shooterKneeling,
      lastStep,
      targetCrossing,
      combat,
      aimPoint,
    ],
  );

  // SSIM, Spread and Hit chance, Volley playback: one Volley of the Shot type from a lowered weapon, as `getVolleys`
  // gives it.
  const volley = useMemo(
    () =>
      values === null || handling === null || shotType === null
        ? null
        : volleyPlayOf(
            tools,
            values,
            handling,
            shotType,
            { shootingAccuracy, shooterKneeling, lastStep, targetCrossing },
            distance,
          ),
    [
      tools,
      values,
      handling,
      shotType,
      shootingAccuracy,
      shooterKneeling,
      lastStep,
      targetCrossing,
      distance,
    ],
  );
  const volleyPlay = volley?.ok === true ? volley.play : null;
  // SSIM, Volley playback, End: once any control of the shot changes, the views show the Spread of the first Fire again.
  const playKey = JSON.stringify({
    ...controls,
    look: null,
    gridShown: null,
    tab: null,
    panelWhole: null,
    sightsEnlarged: null,
    voxelsShown: null,
    playbackSpeed: null,
    ringShown: null,
    ringDistance: null,
    chartAim: null,
    chartDistance: null,
    chartsHidden: null,
    aimAgain: null,
    edits: editsText,
  });
  const [played, setPlayed] = useState<Played | null>(null);
  const shownPlay = played !== null && played.key === playKey && volleyPlay !== null ? played : null;
  const playTime = shownPlay?.time ?? (volleyPlay === null ? 0 : firstFireTime(volleyPlay));
  const volleyPlaying = shownPlay?.playing === true;
  // A playback that a change ended stays ended when the change is taken back.
  useEffect(() => {
    setPlayed((was) => (was === null || was.key === playKey ? was : null));
  }, [playKey]);
  const playSpeed = useRef(controls.playbackSpeed);
  playSpeed.current = controls.playbackSpeed;
  const playTimeNow = useRef(playTime);
  playTimeNow.current = playTime;
  // SSIM, Volley playback: the time moves on at the Speed, and each Fire is heard as a Tactical combat's is: by the
  // Sound of its Weapon. Its shot ends nowhere, so no Sound of a hit or a miss follows it.
  const shooterShot = useRef<ShotKind | null>(null);
  shooterShot.current = handling === null ? null : shotOf(handling.weapon);
  useEffect(() => {
    if (!volleyPlaying || volleyPlay === null) {
      return undefined;
    }
    let request = 0;
    let last: number | null = null;
    const step = (now: number) => {
      const from = playTimeNow.current;
      const elapsed = last === null ? 0 : Math.min(FRAME_MOST, (now - last) / 1000);
      last = now;
      const to = Math.min(volleyPlay.end, from + elapsed * TICKS_A_SECOND * playSpeed.current);
      const shot = shooterShot.current;
      volleyPlay.fires.forEach((fire, index) => {
        if (shot !== null && fire.time > from && fire.time <= to) {
          playReplaySound(shotSoundName(shot), index);
        }
      });
      playTimeNow.current = to;
      // SSIM, Volley playback, End: at the end of the Volley the playback stops at its last time.
      setPlayed({ key: playKey, time: to, playing: to < volleyPlay.end });
      if (to < volleyPlay.end) {
        request = requestAnimationFrame(step);
      }
    };
    request = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(request);
    };
  }, [volleyPlaying, volleyPlay, playKey]);
  /** SSIM, Volley playback: "Play Volley" plays, "Pause" holds, and at the end the views show the first Fire again. */
  const pressPlay = () => {
    if (volleyPlay === null) {
      return;
    }
    if (shownPlay === null) {
      setPlayed({ key: playKey, time: 0, playing: true });
    } else if (shownPlay.playing) {
      setPlayed({ ...shownPlay, playing: false });
    } else if (shownPlay.time >= volleyPlay.end) {
      setPlayed({ key: playKey, time: 0, playing: true });
    } else {
      setPlayed({ ...shownPlay, playing: true });
    }
  };
  // SSIM, Volley playback, Views: where a shot of each Spread of the Volley would end, asked once it is played.
  const playShown = shownPlay !== null;
  const playEnds = useMemo(
    () =>
      !playShown || volleyPlay === null || combat === null || !combat.ok
        ? null
        : playEndsOf(tools, combat.state, combat.shooter, combat.target, volleyPlay, aimPoint),
    [playShown, volleyPlay, combat, tools, aimPoint],
  );
  const playSpread = shownPlay === null || volleyPlay === null ? null : spreadAt(volleyPlay, shownPlay.time);
  const spreadShown = playSpread ?? spread;
  const pictureShown = useMemo(() => {
    const ends = playSpread === null ? undefined : playEnds?.get(playSpread);
    return picture === null || ends === undefined ? picture : { ...picture, ends: [ends] };
  }, [picture, playEnds, playSpread]);

  // SSIM, Shooter and target, Target crossing: while it is not "Stays", the target's figure walks on the spot.
  const [offered] = useState(webgl2Offered);
  const walkSeconds = useFrameClock(offered && targetCrossing !== null);
  const walkStepTime =
    values === null || targetCrossing === null
      ? null
      : values.parameters[STEP_TIMES[targetCrossing]].stepTime;

  // SSIM, Fire mode, Marks: any change of the ground, the Combatants, the Shooting values, or the Shot type clears the
  // marks, so they are kept with the key of all of these.
  const firingKey = JSON.stringify({
    ground: ground.id,
    sandbags,
    edge,
    wallToLeanFrom,
    placed: combat?.ok === true ? combat.places : null,
    shootingAccuracy,
    weapon: handling?.weapon ?? null,
    shotType,
    edits: editsText,
  });
  const firingKeyNow = useRef(firingKey);
  firingKeyNow.current = firingKey;
  const [fired, setFired] = useState<FiredSet>(NOTHING_FIRED);
  const volleys = fired.key === firingKey ? fired.volleys : NO_VOLLEYS;
  const addFired = (key: string, added: readonly FiredVolley[]) => {
    if (key !== firingKeyNow.current) {
      return;
    }
    setFired((was) => ({
      key,
      volleys: was.key === key ? [...was.volleys, ...added] : added,
      last: added.length,
    }));
  };
  const addFiredNow = useRef(addFired);
  addFiredNow.current = addFired;
  const observed = useMemo(() => observedOf(tools, volleys), [tools, volleys]);

  // SSIM, Fire mode: the Seed field opens at a seed chosen at random, and is kept by no setting; each press is counted
  // from 1 for the seed it was made with.
  const [seed, setSeed] = useState(() => seedFrom(Math.random()));
  const presses = useRef({ seed: '', count: 0 });
  const [lastPress, setLastPress] = useState<string | null>(null);
  const [fireFailure, setFireFailure] = useState<string | null>(null);
  const [firing, setFiring] = useState(false);
  const [playback, setPlayback] = useState<Playback | null>(null);
  const playing = playback !== null && playback.key === firingKey ? playback : null;
  const [frame, setFrame] = useState(0);
  // What a change cleared or broke off stays so when the change is taken back.
  useEffect(() => {
    setFired((was) => (was === NOTHING_FIRED || was.key === firingKey ? was : NOTHING_FIRED));
    setPlayback((was) => (was === null || was.key === firingKey ? was : null));
  }, [firingKey]);
  const runner = useRef<TacticalRunner | null>(null);
  useEffect(() => {
    const made = new TacticalRunner(tools);
    runner.current = made;
    return () => {
      made.close();
      runner.current = null;
    };
  }, [tools]);
  // SSIM, Fire mode, Firing: "Fire ×1" plays its Volley on the Map view at the Speed 1×, and its Volley counts as fired
  // once it is played. SOUNDS, Tactical combat Sounds: its shots are heard as the time moves on.
  const shotOfNow = useRef(shotOf);
  shotOfNow.current = shotOf;
  useEffect(() => {
    if (playing === null) {
      return undefined;
    }
    let request = 0;
    let last: number | null = null;
    let passed = 0;
    let heardAt = playing.states[0]?.time ?? 0;
    const step = (now: number) => {
      passed += last === null ? 0 : Math.min(FRAME_MOST, (now - last) / 1000);
      last = now;
      const tick = Math.floor(passed * TICKS_A_SECOND);
      if (tick >= playing.states.length) {
        addFiredNow.current(playing.key, playing.volleys);
        setPlayback(null);
        setFrame(0);
        return;
      }
      const shown = playing.states[tick];
      if (shown !== undefined && shown.time > heardAt) {
        playShotSounds(
          heardShotsFrom(shown, heardAt, shotOfNow.current),
          heardAt / TIME_UNIT,
          shown.time / TIME_UNIT,
        );
        heardAt = shown.time;
      }
      setFrame(tick);
      request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(request);
    };
  }, [playing]);
  const playedState =
    playing === null ? null : (playing.states[Math.min(frame, playing.states.length - 1)] ?? null);
  // SSIM, Fire mode, Marks: while "Fire ×1" is played, each of its shots has its mark from the moment it lands. The marks
  // of the last press stand out: those of the presses before it are faint, and so is every mark while the Volley playback
  // is shown, since it made none of them.
  const flying = useMemo(
    () => (playing === null ? NO_SHOTS : playing.volleys.flatMap((fired) => fired.shots)),
    [playing],
  );
  const flight = shooterShot.current === null ? 0 : landsAfter(shooterShot.current) * TIME_UNIT;
  const landed =
    playedState === null ? 0 : flying.filter((shot) => shot.firedAt + flight <= playedState.time).length;
  const standingOut = playing !== null || playShown ? 0 : fired.last;
  const shotMarks = useMemo<readonly ShotMark[]>(
    () => [
      ...volleys.flatMap((made, place) =>
        made.shots.map((shot) => markOf(shot, place < volleys.length - standingOut)),
      ),
      ...flying.slice(0, landed).map((shot) => markOf(shot, false)),
    ],
    [volleys, standingOut, flying, landed],
  );
  // CSIM2, Combatants on the Map view, Kneeling and Lean, and Aim: what the rules hold of the bodies at the time played.
  const playedBodies = useMemo(() => {
    if (playedState === null) {
      return NO_BODIES;
    }
    const result = tools.getTacticalBodies(playedState);
    return result.ok ? result.value : NO_BODIES;
  }, [tools, playedState]);

  /** SSIM, Fire mode, Firing: what a press fires, with the seed of the press; null where nothing can be fired. */
  const fireOrder = (count: number): FireOrder | null => {
    if (
      content === null ||
      values === null ||
      handling === null ||
      shotType === null ||
      combat?.ok !== true
    ) {
      return null;
    }
    if (presses.current.seed !== seed) {
      presses.current = { seed, count: 0 };
    }
    presses.current = { seed, count: presses.current.count + 1 };
    const pressSeed = `${seed}#${presses.current.count}`;
    setLastPress(pressSeed);
    return {
      setup: shootingSetup(
        content,
        ground,
        values,
        handling.weapon,
        shootingAccuracy,
        secondAgent,
        PLACEMENT_SEED,
      ),
      places: combat.places,
      shooter: combat.shooter,
      target: combat.target,
      shotType,
      volleys: count,
      aimAgain: controls.aimAgain,
      seed: pressSeed,
    };
  };
  const fire = (count: number) => {
    const order = fireOrder(count);
    if (order === null) {
      return;
    }
    setFireFailure(null);
    const key = firingKey;
    if (count === 1) {
      // The one Volley is fired at once, and its states are played after.
      const states: TacticalCombatState[] = [];
      const result = fireVolleys(tools, order, (state) => {
        states.push(state);
      });
      if (!result.ok) {
        setFireFailure(result.message);
        return;
      }
      let last = states.at(-1);
      for (let tick = 0; last !== undefined && last.stage === 'fight' && tick < PLAY_ON_TIME; tick += 1) {
        const advanced = tools.advanceTacticalCombat(last, 1);
        if (!advanced.ok) {
          break;
        }
        last = advanced.value;
        states.push(last);
      }
      setFrame(0);
      setPlayback({ key, states, volleys: result.volleys });
      // SSIM, Volley playback, End: the views show the Volley fired in place of the one played.
      setPlayed(null);
      return;
    }
    const worker = runner.current;
    if (worker === null) {
      return;
    }
    setFiring(true);
    void worker.fire(order).then((result) => {
      setFiring(false);
      if (!result.ok) {
        setFireFailure(result.error.message);
        return;
      }
      addFired(key, result.value);
    });
  };
  // SSIM, Fire mode, When it fires: what a Volley fired would not follow, each with how to undo it.
  const notFollowed = [
    aimPoint === null ? null : 'the Aim point you set (press Aim automatically)',
    spreadByHand ? 'Set Spread by hand (turn it off)' : null,
    lastStep === null ? null : 'Last Step (set it to None)',
    targetCrossing === null ? null : 'Target crossing (set it to Stays)',
  ].filter((item) => item !== null);
  const fireBusy =
    combat?.ok !== true
      ? 'The shooter has no place to shoot from'
      : notFollowed.length > 0
        ? `A Volley fired does not follow ${notFollowed.join(', ')}`
        : playing !== null
          ? 'A Volley is being played'
          : firing
            ? 'Volleys are being fired'
            : null;

  // SSIM, Shooter and target: the Tile a drag of a Combatant would move it to, tinted while it is dragged.
  const [dragTo, setDragTo] = useState<{ readonly tile: TilePosition; readonly side: Side } | null>(null);
  const dragging = useRef<'shooter' | 'second' | 'target' | null>(null);

  // SSIM, Shooter and target, Distance ring: the Tiles as far from the target as the shooter, or as "Ring here" kept.
  const { ringShown, ringDistance } = controls;
  const ringAt = ringShown ? (ringDistance ?? distance) : null;
  const ring = useMemo(
    () => (ringAt === null ? NO_TINTS : ringTints(SHOOTING_GROUND_SIZE, ringAt, targetTile)),
    [ringAt, targetTile],
  );
  const tints = useMemo(
    () =>
      dragTo === null
        ? ring
        : [...ring, { tile: dragTo.tile, colour: dragTo.side, strength: DRAG_TINT_STRENGTH }],
    [ring, dragTo],
  );

  // SSIM, Spread and Hit chance, On the Map view: the Aim lines of the Sight part, from the shooter's weapon to the Aim
  // point and at the Spread to either side, with a faint fill between them. The Aim point is that of a shot with the
  // Spread shown, which moves as an Aim narrows the Spread.
  const aimShown = pictureShown?.ends[0]?.aimPoint ?? null;
  const aimScene = useMemo(() => (aimShown === null ? null : scenePointOfVoxels(aimShown)), [aimShown]);
  // SSIM, Layout, Voxels: over each Combatant the outline of every Voxel of its body, as the rules hold it at the time
  // shown, in its Side colour; the Sights view leaves out the shooter, from whose Weapon voxel it sees. The shooter's
  // weapon is raised as its figure is drawn: from the end of the Raise on while a Volley is played, and at the first Fire
  // otherwise.
  const { voxelsShown } = controls;
  const volleyRaised =
    shownPlay === null || volleyPlay === null ? aimShown !== null : shownPlay.time >= volleyPlay.starts.aim;
  const outlinedText = useMemo(() => {
    if (!voxelsShown || combat === null || !combat.ok) {
      return null;
    }
    const held = playedState === null ? bodies : playedBodies;
    return JSON.stringify(
      (playedState ?? combat.state).combatants.map((combatant): OutlinedBody => {
        const shot = shotOf(combatant.weapon);
        return {
          combatant: combatant.id,
          side: combatant.side,
          tile: combatant.tile,
          facing: combatant.facing,
          kneeling: combatant.kneeling,
          kneelsUp: held.find((item) => item.combatant === combatant.id)?.kneelsUp ?? false,
          lean: combatant.lean,
          figure: {
            build: bodyBuildOf(combatant.effectiveArmor),
            hold: shot === null ? 'longWeapon' : bodyHoldOf(shot),
            raised: playedState === null && combatant.id === combat.shooter ? volleyRaised : combatant.raised,
          },
        };
      }),
    );
  }, [voxelsShown, combat, playedState, bodies, playedBodies, shotOf, volleyRaised]);
  // The bodies are read by their text, so that a frame that changes none of them forms no outline again.
  const bodyOutlines = useMemo(
    () =>
      outlinedText === null
        ? null
        : (JSON.parse(outlinedText) as OutlinedBody[]).map((body) => {
            const voxels = tools.getBodyVoxels(
              body.facing,
              body.kneeling,
              body.kneelsUp,
              body.lean,
              body.figure,
            );
            return {
              combatant: body.combatant,
              boxes: voxels.ok ? bodyOutlineBoxes(voxels.value, body.tile, body.side) : [],
            };
          }),
    [outlinedText, tools],
  );
  const mapOutlines = useMemo<readonly OutlineBox[] | null>(
    () => bodyOutlines?.flatMap((outline) => outline.boxes) ?? null,
    [bodyOutlines],
  );
  const sightsOutlines = useMemo<readonly OutlineBox[] | null>(
    () =>
      bodyOutlines
        ?.filter((outline) => combat?.ok !== true || outline.combatant !== combat.shooter)
        .flatMap((outline) => outline.boxes) ?? null,
    [bodyOutlines, combat],
  );

  const placedView = useMemo<CombatView | null>(() => {
    if (combat === null || !combat.ok) {
      return null;
    }
    // SSIM, Fire mode, Firing: the Volley of "Fire ×1" drawn as the Combat simulator V2 draws a Tactical combat.
    if (playedState !== null) {
      return combatViewAt({
        state: playedState,
        pieces,
        time: playedState.time,
        selection: NO_SELECTION,
        shotOf,
        readings: { ...NO_READINGS, tints },
        aimLines: true,
        bodies: playedBodies,
      });
    }
    return combatViewAt({
      state: combat.state,
      pieces,
      time: combat.state.time,
      selection: NO_SELECTION,
      shotOf,
      readings: { ...NO_READINGS, tints },
      aimLines: true,
      bodies,
    });
  }, [combat, playedState, pieces, shotOf, tints, bodies, playedBodies]);
  const shooterDamage =
    combat?.ok === true
      ? (combat.state.combatants.find((item) => item.id === combat.shooter)?.weaponDamage ?? 0)
      : 0;
  const mapCombat = useMemo<CombatView | null>(() => {
    if (placedView === null || combat === null || !combat.ok) {
      return null;
    }
    // SSIM, Shooter and target, Target crossing: the target walks on the spot in the gait of the Step type, as far as
    // the time since it began to cross lets it go at the time of a Step of that Step type.
    const walked = (pose: FigurePose): FigurePose =>
      pose.id !== combat.target || targetCrossing === null || walkStepTime === null
        ? pose
        : {
            ...pose,
            stride: {
              stepType: targetCrossing,
              covered: WALK_COVERED + (walkSeconds * TICKS_A_SECOND) / walkStepTime,
              ahead: null,
            },
          };
    if (playedState !== null) {
      return { ...placedView, figures: placedView.figures.map(walked) };
    }
    const shooterPose = placedView.figures.find((pose) => pose.id === combat.shooter);
    // SSIM, Volley playback, Views: the shooter's figure raising, aiming, firing with its flash, and recovering.
    if (shownPlay !== null && volleyPlay !== null && shooterPose !== undefined && playSpread !== null) {
      return {
        ...placedView,
        time: shownPlay.time / TIME_UNIT,
        shots: playedShots(
          shooterPose,
          volleyPlay,
          shownPlay.time,
          aimScene,
          shooterPose.shot,
          shooterDamage,
        ),
        figures: placedView.figures.map((pose) =>
          pose.id === combat.shooter
            ? playedPose(pose, volleyPlay, shownPlay.time, aimScene, playSpread)
            : walked(pose),
        ),
      };
    }
    return {
      ...placedView,
      figures: placedView.figures.map((pose) =>
        pose.id !== combat.shooter || aimScene === null || spread === null
          ? walked(pose)
          : {
              ...pose,
              raised: 1,
              facing: Math.atan2(aimScene.x - (pose.x + 0.5), aimScene.z - (pose.y + 0.5)),
              aim: { target: aimScene, spread, fill: true, half: true },
            },
      ),
    };
  }, [
    placedView,
    combat,
    playedState,
    targetCrossing,
    walkStepTime,
    walkSeconds,
    shownPlay,
    volleyPlay,
    playSpread,
    aimScene,
    shooterDamage,
    spread,
  ]);

  const eye = useMemo<ScenePoint | null>(() => {
    if (combat === null || !combat.ok) {
      return null;
    }
    const shooter = combat.state.combatants.find((item) => item.id === combat.shooter);
    const body = bodies.find((item) => item.combatant === combat.shooter);
    return shooter === undefined
      ? null
      : scenePointOfVoxels(
          weaponPoint(
            shooter.tile,
            { kneeling: shooter.kneeling, lean: shooter.lean },
            shooter.facing,
            body?.kneelsUp ?? false,
          ),
        );
  }, [combat, bodies]);
  // SSIM, Sights view: the same Tactical combat without the shooter, from whose Weapon voxel it is seen.
  const sightsCombat = useMemo<CombatView | null>(
    () =>
      mapCombat === null || eye === null || combat === null || !combat.ok
        ? null
        : { ...seenFrom(mapCombat, combat.shooter, eye), tints: NO_TINTS },
    [mapCombat, combat, eye],
  );
  const targetHeight = heightOfVoxels(
    bodies.find((item) => combat?.ok === true && item.combatant === combat.target)?.height ?? 0,
  );
  const targetPoints = useMemo<readonly ScenePoint[]>(() => {
    const x = targetTile.x + 0.5;
    const z = targetTile.y + 0.5;
    const middle = targetHeight / 2;
    return [
      { x, y: 0, z },
      { x, y: targetHeight, z },
      { x: x - TARGET_REACH, y: middle, z },
      { x: x + TARGET_REACH, y: middle, z },
      { x, y: middle, z: z - TARGET_REACH },
      { x, y: middle, z: z + TARGET_REACH },
    ];
  }, [targetHeight, targetTile]);
  // Where the shooter sees nothing of the target, the Sights view looks at the middle of the target's body.
  const sightsAim = useMemo<ScenePoint | null>(
    () =>
      aimScene ?? {
        x: targetTile.x + 0.5,
        y: targetHeight / 2,
        z: targetTile.y + 0.5,
      },
    [aimScene, targetHeight, targetTile],
  );

  // SSIM, Shooter and target: a click on a Tile of the Map view that the shooter may stand on places it there, and
  // dragging the shooter, the Second Agent, or the target to a Tile moves it there.
  const scene = useRef<MapSceneHandle | null>(null);
  const combatNow = useRef(combat);
  combatNow.current = combat;
  /** Moves a Combatant to a Tile where it stands on another and may stand there. */
  const moveTo = (
    now: PlacedCombat & { readonly ok: true },
    who: 'shooter' | 'second' | 'target',
    tile: TilePosition,
  ) => {
    if (who === 'target' && !sameTile(tile, now.targetTile)) {
      playSound(SOUND.select);
      // The Aim point a click set lies on the target where it stood, so the rules choose it again.
      setControls({ targetTile: tile, aimPoint: null, chartDistance: null });
    } else if (who === 'shooter' && !sameTile(tile, now.shooterTile) && shooterMayStand(tools, now, tile)) {
      playSound(SOUND.select);
      // SSIM, Charts: the Distance slider follows the shooter.
      setControls({ shooterTile: tile, chartDistance: null });
    } else if (who === 'second' && now.second !== null && !sameTile(tile, now.second.tile)) {
      if (secondMayStand(tools, now, tile)) {
        playSound(SOUND.select);
        setControls({ secondTile: tile });
      }
    }
  };
  const onPointer = useRef<(event: MapPointerEvent) => boolean>(() => false);
  onPointer.current = (event) => {
    const now = combatNow.current;
    if (now === null || !now.ok) {
      return false;
    }
    const map = now.state.map;
    if (event.kind === 'press') {
      // The press is taken where it is on the figure of a Combatant, and the camera stays where it stands.
      const on = pointedTile(now.state, event.point, event.lean);
      const who =
        on === null
          ? null
          : sameTile(on, now.targetTile)
            ? 'target'
            : sameTile(on, now.shooterTile)
              ? 'shooter'
              : now.second !== null && sameTile(on, now.second.tile)
                ? 'second'
                : null;
      if (on === null || who === null) {
        return false;
      }
      playSound(SOUND.select);
      dragging.current = who;
      setDragTo({ tile: on, side: who === 'target' ? 'enemies' : 'agents' });
      return true;
    }
    const dragged = dragging.current;
    if (dragged !== null) {
      const tile = tileUnder(map, event.point);
      if (event.kind === 'move') {
        setDragTo(tile === null ? null : { tile, side: dragged === 'target' ? 'enemies' : 'agents' });
      } else if (event.kind === 'release' || event.kind === 'cancel') {
        dragging.current = null;
        setDragTo(null);
        if (event.kind === 'release' && tile !== null) {
          moveTo(now, dragged, tile);
        }
      }
      return false;
    }
    if (event.kind !== 'click' || event.button !== 'primary' || event.point === null) {
      return false;
    }
    moveTo(now, 'shooter', { x: Math.floor(event.point.x), y: Math.floor(event.point.z) });
    return false;
  };

  // SSIM, Shooter and target, Target: the Q and E keys turn the target by 45° to the left and to the right, from the
  // Facing it has, unless it crosses the line from the shooter.
  const turnTarget = (eighths: -1 | 1) => {
    const now = combatNow.current;
    const held = optionsNow.current.controls;
    if (held.targetCrossing !== null || now === null || !now.ok) {
      return;
    }
    playSound(SOUND.select);
    setControls({ targetFacing: rotatedFacing(held.targetFacing ?? now.targetFacing, eighths) });
  };
  /** SSIM, Layout, Panel: steps the Shooting panel between half the screen and the whole of it. */
  const stepPanel = () => {
    setControls({ panelWhole: !optionsNow.current.controls.panelWhole });
  };
  const keysNow = useRef({ turnTarget, stepPanel });
  keysNow.current = { turnTarget, stepPanel };

  // SSIM, Opening the Shooting simulator: the close control and the Escape key show the Main menu again.
  const close = useCallback(() => {
    playSound(SOUND.back);
    onClose();
  }, [onClose]);
  // Before the screen is painted, so that no key pressed as soon as the screen is seen is lost.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (typingIn(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (key === 'q' || key === 'e') {
        event.preventDefault();
        keysNow.current.turnTarget(key === 'q' ? -1 : 1);
      } else if (key === 'p' && !event.repeat) {
        event.preventDefault();
        playSound(SOUND.select);
        keysNow.current.stepPanel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [close]);

  const message =
    content === null || values === null || handling === null
      ? 'The Game build has no Weapon handling.'
      : combat !== null && !combat.ok
        ? combat.message
        : null;

  const layout = `ssim-body ${controls.panelWhole ? 'ssim-whole' : 'ssim-half'}${controls.sightsEnlarged ? ' ssim-enlarged' : ''}`;

  return (
    <main className="simulator shooting-simulator" data-testid="shooting-simulator">
      {/* SSIM, Layout: one row above the Map view and the Shooting panel. */}
      <div className="ssim-bar">
        <h1>Shooting simulator</h1>
        <div className="ssim-bar-controls">
          <Button
            testId="ssim-look"
            sound="select"
            onClick={() => {
              setControls({ look: nextLook(controls.look) });
            }}
          >
            {lookButtonLabel(controls.look)}
          </Button>
          <label className="inline" title="Show the grid of Tiles on the floor">
            <input
              type="checkbox"
              data-testid="ssim-grid"
              checked={controls.gridShown}
              onChange={(event) => {
                setControls({ gridShown: event.target.checked });
                event.currentTarget.blur();
              }}
            />
            <span>Grid</span>
          </label>
          <Button
            testId="ssim-reset-view"
            sound="select"
            onClick={() => {
              scene.current?.resetView();
            }}
          >
            Reset view
          </Button>
          {/* SSIM, Layout, Voxels: draws the outline of every Voxel of the Pieces and of the bodies. */}
          <label
            className="inline"
            title="Outline every Voxel of each Piece and of the body of each Combatant, in its Side colour"
          >
            <input
              type="checkbox"
              data-testid="ssim-voxels"
              checked={controls.voxelsShown}
              onChange={(event) => {
                setControls({ voxelsShown: event.target.checked });
                event.currentTarget.blur();
              }}
            />
            <span>Voxels</span>
          </label>
          <Button
            testId="ssim-panel"
            sound="select"
            shortcut="P"
            tooltip={
              controls.panelWhole
                ? 'Give the Shooting panel half the screen'
                : 'Give the Shooting panel the whole screen'
            }
            className={controls.panelWhole ? 'ssim-pressed' : undefined}
            onClick={stepPanel}
          >
            Panel
          </Button>
          <div className="sim2-help">
            <HelpNote
              title={HELP_TITLE}
              parts={HELP_PARTS}
              symbolsTitle={HELP_SYMBOLS_TITLE}
              symbols={HELP_SYMBOLS}
              testId="ssim-help"
            />
          </div>
          <CloseControl testId="shooting-simulator-close" title="Back to the Main menu" onClose={onClose} />
        </div>
      </div>

      {/* SSIM, Layout: the Map view, the Sights view, the readout, and the Shooting panel with its tabs. Each keeps its
          element in every layout, so that neither view is drawn anew when the Panel or Enlarge sights moves it. */}
      <div
        className={layout}
        data-testid="ssim-body"
        data-panel={controls.panelWhole ? 'whole' : 'half'}
        data-sights={controls.sightsEnlarged ? 'enlarged' : 'small'}
      >
        <section className="map-view ssim-map" aria-label="Map view">
          <MapView
            shown={{
              id: ground.id,
              map: groundShown,
              cutWalls: false,
              look: controls.look,
              roofs: true,
              grid: controls.gridShown,
              editing: false,
              marks: NO_MARKS,
              acting: true,
              boxing: false,
              combat: mapCombat,
              outlines: mapOutlines,
              lookAt: null,
              shotMarks,
              startingAreas: false,
            }}
            scene={scene}
            onPointer={onPointer}
          />
        </section>
        <SightsView
          ground={{ id: ground.id, map: groundShown, look: controls.look, grid: controls.gridShown }}
          combat={sightsCombat}
          eye={eye}
          aim={sightsAim}
          spread={spreadShown ?? 0}
          fitSpread={playShown && volleyPlay !== null ? widestSpread(volleyPlay) : (spread ?? 0)}
          outlines={sightsOutlines}
          target={targetPoints}
          onAim={(point: VoxelPoint) => {
            setControls({ aimPoint: point });
          }}
          shotMarks={shotMarks}
          enlarged={controls.sightsEnlarged}
          onEnlarge={() => {
            setControls({ sightsEnlarged: !controls.sightsEnlarged });
          }}
        />
        <Readout
          picture={pictureShown}
          failure={message ?? (pictured?.ok === false ? pictured.message : null)}
          spread={spreadShown}
          distance={distance}
          secondAgent={secondAgent}
          aimedByHand={aimPoint !== null}
          onAimAutomatically={() => {
            setControls({ aimPoint: null });
          }}
        />
        {/* SSIM, Layout, Panel: over the whole screen the Hit counts stand under the readout, in the column on the left. */}
        {controls.panelWhole && hitCounts !== null ? (
          <div className="ssim-side-counts">
            <HitCountsTable counts={hitCounts} />
          </div>
        ) : null}
        <aside className="shooting-panel" aria-label="Shooting panel">
          <div className="ssim-tabs" role="tablist">
            {SHOOTING_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={controls.tab === tab}
                className={`compendium-tab${controls.tab === tab ? ' compendium-tab-on' : ''}`}
                data-testid={`ssim-tab-${tab}`}
                data-sound="select"
                onClick={() => {
                  setControls({ tab });
                }}
              >
                {TAB_NAMES[tab]}
              </button>
            ))}
          </div>
          <div className="ssim-tab-body">
            {controls.tab === 'shot' ? (
              <ShotTab
                controls={controls}
                values={values}
                weaponName={weaponName}
                combat={combat}
                distance={distance}
                aimed={aimed}
                setControls={setControls}
                fireButtons={
                  <FireButtons
                    aimAgain={controls.aimAgain}
                    onAimAgain={(on) => {
                      setControls({ aimAgain: on });
                    }}
                    onFire={fire}
                    busy={fireBusy}
                    onClear={() => {
                      setFired(NOTHING_FIRED);
                    }}
                    marked={volleys.length > 0}
                  />
                }
                playback={
                  <VolleyPlayback
                    play={volleyPlay}
                    failure={volley?.ok === false ? volley.message : null}
                    time={playTime}
                    playing={volleyPlaying}
                    speed={controls.playbackSpeed}
                    busy={
                      combat?.ok !== true
                        ? 'The shooter has no place to shoot from'
                        : playing !== null
                          ? 'A Volley is being fired'
                          : null
                    }
                    onPlay={pressPlay}
                    onSpeed={(speed) => {
                      setControls({ playbackSpeed: speed });
                    }}
                    onSeek={(time) => {
                      setPlayed({ key: playKey, time, playing: false });
                    }}
                  />
                }
              >
                {hitCounts === null || controls.panelWhole ? null : <HitCountsTable counts={hitCounts} />}
                <FireResults
                  seed={seed}
                  onSeed={setSeed}
                  onNewSeed={() => {
                    setSeed(seedFrom(Math.random()));
                  }}
                  lastPress={lastPress}
                  failure={fireFailure}
                  observed={observed}
                />
              </ShotTab>
            ) : controls.tab === 'charts' ? (
              values === null || handling === null || shotType === null ? (
                <div className="ssim-charts" data-testid="ssim-charts" />
              ) : (
                <ChartsTab
                  tools={tools}
                  values={values}
                  handling={handling}
                  shotType={shotType}
                  controls={controls}
                  combat={combat}
                  target={targetTile}
                  distance={distance}
                  weaponName={weaponName}
                  setControls={setControls}
                />
              )
            ) : base === null || values === null ? (
              <div className="ssim-values" data-testid="ssim-values" />
            ) : (
              <ValuesTab
                tools={tools}
                base={base}
                edits={edits}
                values={values}
                weaponName={weaponName}
                setEdits={setEdits}
              />
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

/** A share of the readout: its name, a bar of it, and it as a percentage. */
function Share(props: { name: string; title?: string; thousandths: number; tone: string; testId: string }) {
  return (
    <div className="ssim-share">
      <span title={props.title}>{props.name}</span>
      <span className="ssim-share-bar" aria-hidden="true">
        <span
          className={`ssim-share-fill ${props.tone}`}
          style={{ width: `${Math.min(100, props.thousandths / 10)}%` }}
        />
      </span>
      <span className="figure" data-testid={props.testId}>
        {percentText(props.thousandths)}
      </span>
    </div>
  );
}

/**
 * SSIM, Spread and Hit chance, Readout: from `getShotPicture`, the Hit chance, the share that hits the Second Agent
 * while there is one, the share stopped by a Piece, and the share that goes past, each as a percentage beside a bar; the Spread in degrees; and the distance in Tiles. Where the
 * shooter sees nothing of the target, the Hit chance reads "None" and the readout says that the shooter has no shot.
 */
function Readout(props: {
  picture: ShotPicture | null;
  failure: string | null;
  spread: number | null;
  distance: number;
  secondAgent: boolean;
  aimedByHand: boolean;
  onAimAutomatically: () => void;
}) {
  const { picture } = props;
  const ends = picture?.ends[0];
  const sees = picture !== null && picture.seesTarget && ends !== undefined;
  return (
    <div className="ssim-readout" data-testid="ssim-readout">
      <div className="ssim-readout-head">
        <span>
          Spread{' '}
          <span className="figure" data-testid="ssim-spread">
            {props.spread === null ? '–' : spreadDegreesText(props.spread)}
          </span>
        </span>
        <span>
          Distance{' '}
          <span className="figure" data-testid="ssim-distance">
            {distanceText(picture?.distance ?? props.distance)}
          </span>
        </span>
        {/* SSIM, Sights view: "Aim automatically" gives the Aim point back to the rules. */}
        <Button
          testId="ssim-aim-automatically"
          sound="select"
          disabledReason={props.aimedByHand ? null : 'The rules choose the Aim point'}
          onClick={props.onAimAutomatically}
        >
          Aim automatically
        </Button>
      </div>
      {props.failure !== null ? (
        <p className="warning-text" data-testid="ssim-failure">
          {props.failure}
        </p>
      ) : sees ? (
        <>
          <Share
            name="Hit chance"
            thousandths={ends.hitChance}
            tone="ssim-fill-positive"
            testId="ssim-hit-chance"
          />
          {props.secondAgent ? (
            <Share
              name="Second Agent"
              title="Hits the Second Agent"
              thousandths={ends.combatant}
              tone="ssim-fill-danger"
              testId="ssim-second-agent-hit"
            />
          ) : null}
          <Share
            name="Stopped by a Piece"
            thousandths={ends.piece}
            tone="ssim-fill-secondary"
            testId="ssim-piece"
          />
          <Share
            name="Past the target"
            title="Ends at the ground or at the rim"
            thousandths={ends.groundOrRim}
            tone="ssim-fill-danger"
            testId="ssim-past"
          />
        </>
      ) : (
        <>
          <div className="ssim-share">
            <span>Hit chance</span>
            <span className="ssim-share-bar" aria-hidden="true" />
            <span className="figure" data-testid="ssim-hit-chance">
              None
            </span>
          </div>
          <p className="secondary" data-testid="ssim-no-shot">
            The shooter sees nothing of the target, so it has no shot.
          </p>
        </>
      )}
    </div>
  );
}

/** A labelled control of the Shot tab, whose label may have a tooltip. */
function Field(props: { label: string; children: ReactNode; title?: string }) {
  return (
    <label className="ssim-field">
      <span className="label" title={props.title}>
        {props.label}
      </span>
      {props.children}
    </label>
  );
}

/**
 * SSIM, Shooter and target: the Shot tab. It opens with all that makes a shot, one under the other: the row of the
 * Weapon, the Fire mode buttons, and "Clear marks"; the Shot types; and the Volley playback. Under them stand two
 * columns: the first holds the shooter's conditions, the target's Facing, the Postures, and the Distance ring; the second
 * the controls of the ground, Set Spread by hand, and then its children: the Hit counts, and what Fire mode observed.
 */
function ShotTab(props: {
  controls: ShootingControls;
  values: ShootingValues | null;
  weaponName: (weapon: string) => string;
  combat: PlacedCombat | null;
  /** The distance from the shooter to the target, in Tiles. */
  distance: number;
  aimed: ReturnType<typeof aimedSpread> | null;
  setControls: (change: Partial<ShootingControls>) => void;
  /** SSIM, Fire mode: the Fire buttons, in the row that opens the tab. */
  fireButtons: ReactNode;
  /** SSIM, Volley playback, under the Shot types. */
  playback: ReactNode;
  /** SSIM, Hit counts, and Fire mode: the end of the second column. */
  children: ReactNode;
}) {
  const { controls, values, setControls, combat } = props;
  const handling = values === null ? null : handlingOf(controls, values.handlings);
  const shotType = handling === null ? null : shotTypeOf(controls, handling);
  const placed = combat?.ok === true ? combat : null;
  /** A select's change, written to the controls, and the select let go of the focus, so that keys act on the screen. */
  const blurred = (event: { currentTarget: HTMLElement }) => {
    event.currentTarget.blur();
  };
  const leanSelect = (
    who: 'shooter' | 'target',
    offered: readonly Direction[],
    lean: Direction | null,
    set: (lean: Direction | null) => void,
  ) => (
    <select
      data-testid={`ssim-${who}-lean`}
      aria-label={`Lean of the ${who}`}
      value={lean ?? ''}
      onChange={(event) => {
        set(event.target.value === '' ? null : (event.target.value as Direction));
        blurred(event);
      }}
    >
      <option value="">None</option>
      {offered.map((direction) => (
        <option key={direction} value={direction}>
          {LEAN_OPTION_NAMES[direction]}
        </option>
      ))}
    </select>
  );
  const crossing = controls.targetCrossing !== null;
  return (
    <div className="ssim-shot" data-testid="ssim-shot">
      {/* SSIM, Shooter and target: the row of the Weapon, the Fire mode buttons, and "Clear marks", and the Shot types. */}
      <div className="ssim-part ssim-row ssim-shot-row">
        <Field label="Weapon">
          <select
            data-testid="ssim-weapon"
            value={handling?.weapon ?? ''}
            onChange={(event) => {
              // SSIM, Charts: the Aim slider opens at the Aim of the Shot type again.
              setControls({ weapon: event.target.value, chartAim: null });
              blurred(event);
            }}
          >
            {(values?.handlings ?? []).map((item) => (
              <option key={item.weapon} value={item.weapon}>
                {props.weaponName(item.weapon)}
              </option>
            ))}
          </select>
        </Field>
        {props.fireButtons}
        <ShotTypeButtons
          offered={handling?.shotTypes ?? []}
          selected={shotType}
          weaponName={handling === null ? 'Weapon' : props.weaponName(handling.weapon)}
          tooltip={CONDITION_TOOLTIPS.shotType}
          onSelect={(item) => {
            setControls({ shotType: item, chartAim: null });
          }}
        />
      </div>
      {props.playback}

      <div className="ssim-shot-columns">
        <div className="ssim-shot-column">
          {/* SSIM, Shooter and target: the shooter's Shooting accuracy and Last Step, the Target crossing, and the target's
              Facing. */}
          <div className="ssim-part ssim-grid">
            <Field label="Shooting accuracy" title={CONDITION_TOOLTIPS.shootingAccuracy}>
              <NumberField
                label="Shooting accuracy"
                testId="ssim-shooting-accuracy"
                stored={String(controls.shootingAccuracy)}
                onCommit={(text) => {
                  const accuracy = Number(text);
                  if (Number.isInteger(accuracy) && accuracy >= ACCURACY_LEAST && accuracy <= ACCURACY_MOST) {
                    setControls({ shootingAccuracy: accuracy });
                  }
                }}
              />
            </Field>
            <Field label="Last Step" title={CONDITION_TOOLTIPS.lastStep}>
              <select
                data-testid="ssim-last-step"
                value={controls.lastStep ?? ''}
                onChange={(event) => {
                  setControls({
                    lastStep: event.target.value === '' ? null : (event.target.value as StepType),
                  });
                  blurred(event);
                }}
              >
                <option value="">None</option>
                {STEP_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {STEP_TYPE_NAMES[item]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Target crossing" title={CONDITION_TOOLTIPS.targetCrossing}>
              <select
                data-testid="ssim-target-crossing"
                value={controls.targetCrossing ?? ''}
                onChange={(event) => {
                  setControls({
                    targetCrossing: event.target.value === '' ? null : (event.target.value as StepType),
                  });
                  blurred(event);
                }}
              >
                <option value="">Stays</option>
                {STEP_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {STEP_TYPE_NAMES[item]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Target Facing" title={CONDITION_TOOLTIPS.targetFacing}>
              <select
                data-testid="ssim-target-facing"
                value={crossing ? (placed?.targetFacing ?? '') : (controls.targetFacing ?? '')}
                disabled={crossing}
                title={crossing ? 'The target faces across the line from the shooter' : undefined}
                onChange={(event) => {
                  setControls({
                    targetFacing: event.target.value === '' ? null : (event.target.value as Facing),
                  });
                  blurred(event);
                }}
              >
                <option value="">{TOWARD_THE_SHOOTER}</option>
                {FACINGS.map((item) => (
                  <option key={item} value={item}>
                    {facingOptionName(item)}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {/* SSIM, Shooter and target, Postures: each Lean offers only the directions a Lean out on that Tile allows. */}
          <div className="ssim-part ssim-postures">
            {(['shooter', 'target'] as const).map((who) => (
              <div key={who} className="ssim-posture">
                <span className="label">{who === 'shooter' ? 'Shooter' : 'Target'}</span>
                <label className="inline">
                  <input
                    type="checkbox"
                    data-testid={`ssim-${who}-kneeling`}
                    checked={who === 'shooter' ? controls.shooterKneeling : controls.targetKneeling}
                    onChange={(event) => {
                      setControls(
                        who === 'shooter'
                          ? { shooterKneeling: event.target.checked }
                          : { targetKneeling: event.target.checked },
                      );
                      blurred(event);
                    }}
                  />
                  <span
                    title={
                      who === 'shooter'
                        ? CONDITION_TOOLTIPS.shooterKneeling
                        : CONDITION_TOOLTIPS.targetKneeling
                    }
                  >
                    Kneeling
                  </span>
                </label>
                <span className="ssim-lean">
                  <span className="label" title={CONDITION_TOOLTIPS.lean}>
                    Lean
                  </span>
                  {who === 'shooter'
                    ? leanSelect(
                        'shooter',
                        placed?.shooterLeans ?? [],
                        placed?.shooterLean ?? null,
                        (lean) => {
                          setControls({ shooterLean: lean });
                        },
                      )
                    : leanSelect('target', placed?.targetLeans ?? [], placed?.targetLean ?? null, (lean) => {
                        setControls({ targetLean: lean });
                      })}
                </span>
              </div>
            ))}
          </div>

          {/* SSIM, Shooter and target, Distance ring. */}
          <div className="ssim-part ssim-row">
            <label className="inline">
              <input
                type="checkbox"
                data-testid="ssim-ring"
                checked={controls.ringShown}
                onChange={(event) => {
                  // Turning the ring off lets it follow the shooter again once it is turned on.
                  setControls({ ringShown: event.target.checked, ringDistance: null });
                  blurred(event);
                }}
              />
              <span>Distance ring</span>
            </label>
            <Button
              testId="ssim-ring-here"
              sound="select"
              tooltip="Keep the ring at this distance while the shooter moves"
              disabledReason={controls.ringShown ? null : 'The Distance ring is off'}
              onClick={() => {
                setControls({ ringDistance: props.distance });
              }}
            >
              Ring here
            </Button>
          </div>
        </div>

        <div className="ssim-shot-column">
          {/* SSIM, Ground: the Pieces round the target, and the Second Agent. */}
          <div className="ssim-part">
            <label className="inline">
              <input
                type="checkbox"
                data-testid="ssim-sandbags"
                checked={controls.sandbags}
                onChange={(event) => {
                  setControls({ sandbags: event.target.checked });
                  blurred(event);
                }}
              />
              <span>Sandbags</span>
            </label>
            <label className="inline">
              <input
                type="checkbox"
                data-testid="ssim-wall-to-lean-from"
                checked={controls.wallToLeanFrom}
                onChange={(event) => {
                  setControls({ wallToLeanFrom: event.target.checked });
                  blurred(event);
                }}
              />
              <span>Wall to lean from</span>
            </label>
            <Field label="Edge">
              <select
                data-testid="ssim-edge"
                value={controls.edge}
                disabled={controls.wallToLeanFrom}
                title={controls.wallToLeanFrom ? 'The Wall to lean from stands on that Edge' : undefined}
                onChange={(event) => {
                  setControls({ edge: event.target.value as ShootingEdge });
                  blurred(event);
                }}
              >
                {SHOOTING_EDGES.map((item) => (
                  <option key={item} value={item}>
                    {EDGE_NAMES[item]}
                  </option>
                ))}
              </select>
            </Field>
            {/* SSIM, Shooter and target, Second Agent. */}
            <div className="ssim-second-agent">
              <label className="inline">
                <input
                  type="checkbox"
                  data-testid="ssim-second-agent"
                  checked={controls.secondAgent}
                  onChange={(event) => {
                    // Each time it comes on it stands next to the shooter again.
                    setControls({ secondAgent: event.target.checked, secondTile: null });
                    blurred(event);
                  }}
                />
                <span title={CONDITION_TOOLTIPS.secondAgent}>Second Agent</span>
              </label>
              <label className="inline">
                <input
                  type="checkbox"
                  data-testid="ssim-second-agent-kneeling"
                  checked={controls.secondKneeling}
                  disabled={!controls.secondAgent}
                  onChange={(event) => {
                    setControls({ secondKneeling: event.target.checked });
                    blurred(event);
                  }}
                />
                <span title={CONDITION_TOOLTIPS.secondKneeling}>Kneeling</span>
              </label>
            </div>
          </div>

          {/* SSIM, Spread and Hit chance: "Set Spread by hand" enables a slider and a field whose Spread stands in place. */}
          <div className="ssim-part ssim-row">
            <label className="inline">
              <input
                type="checkbox"
                data-testid="ssim-spread-by-hand"
                checked={controls.spreadByHand}
                onChange={(event) => {
                  setControls({ spreadByHand: event.target.checked });
                  blurred(event);
                }}
              />
              <span>Set Spread by hand</span>
            </label>
            <span
              className="slider ssim-spread-slider"
              style={
                {
                  '--fill': sliderFill(controls.handSpread, HAND_SPREAD_LEAST, HAND_SPREAD_MOST),
                } as CSSProperties
              }
            >
              <input
                type="range"
                min={HAND_SPREAD_LEAST}
                max={HAND_SPREAD_MOST}
                step={HAND_SPREAD_STEP}
                value={controls.handSpread}
                disabled={!controls.spreadByHand}
                aria-label="Spread set by hand"
                data-testid="ssim-hand-spread-slider"
                onChange={(event) => {
                  setControls({ handSpread: Number(event.target.value) });
                }}
              />
            </span>
            <span className="ssim-hand-spread-field">
              {controls.spreadByHand ? (
                <NumberField
                  label="Spread set by hand, in degrees"
                  testId="ssim-hand-spread"
                  stored={String(controls.handSpread)}
                  onCommit={(text) => {
                    const spread = Math.round(Number(text) / HAND_SPREAD_STEP) * HAND_SPREAD_STEP;
                    if (
                      Number.isFinite(spread) &&
                      spread >= HAND_SPREAD_LEAST &&
                      spread <= HAND_SPREAD_MOST
                    ) {
                      setControls({ handSpread: Number(spread.toFixed(1)) });
                    }
                  }}
                />
              ) : (
                <input
                  type="number"
                  disabled
                  aria-label="Spread set by hand, in degrees"
                  value={controls.handSpread}
                />
              )}
              °
            </span>
          </div>
          {props.aimed !== null && !props.aimed.ok ? (
            <p className="warning-text" data-testid="ssim-spread-failure">
              {props.aimed.message}
            </p>
          ) : null}

          {props.children}
        </div>
      </div>
    </div>
  );
}
