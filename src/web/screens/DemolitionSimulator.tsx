/**
 * CSIM, Demolition simulator: one Combatant on a Combat map, whom the Game designer puts on any free Tile and tells which
 * Explosive to use on which, or where to fire a rail weapon, to see how the ground breaks. The Tactical combat behind it is
 * made in `tactical-combat/demolition.ts`, and the shots in `tactical-combat/rail-weapons.ts`; what shows of it are the parts in `fight/`, of which every screen is made on which one
 * shows. The screen keeps nothing, so that it always opens whole, with the time running.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { TIME_UNIT, type CombatMap, type Explosive, type TilePosition } from '../../engine/index.ts';
import { CROWNS_KEY, LEGEND_KEY, LOOK_KEY, ROOFS_KEY, WALLS_KEY } from '../combat-simulator.ts';
import { mapGroupsOf, missionNamesOn } from '../map-selection.ts';
import { playRailSound, startRailMotor } from '../rail-sounds.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import {
  PAUSE_KEY_CODE,
  PLAY_KEY,
  pointedTile,
  sameTile,
  speedOfKey,
  type BlastReadout,
} from '../tactical-combat/combat-model.ts';
import type { CombatView, FigurePose, TileTint } from '../tactical-combat/combat-view.ts';
import {
  DEMOLISHER,
  demolisherIn,
  demolitionExplosives,
  demolitionOn,
  isUsingExplosive,
  openingExplosive,
  ordered,
  putOn,
} from '../tactical-combat/demolition.ts';
import { fightContentOf } from '../tactical-combat/fight-content.ts';
import { mapShown, withHoles } from '../tactical-combat/map-model.ts';
import type { MapPointerEvent, MapSceneHandle } from '../tactical-combat/map-scene.ts';
import {
  NO_RAIL_FIRE,
  RAIL_WEAPONS,
  panOf,
  pulled,
  railAim,
  railPose,
  railTaken,
  type Pointed,
  type RailWeapon,
  type Showing,
} from '../tactical-combat/rail-weapons.ts';
import { NO_ROOF_FALLS, isRoofOpen, roofsFallen, roofsShot } from '../tactical-combat/roof-falls.ts';
import { missing } from '../tactical-combat/voxel-holes.ts';
import {
  OPENING_VIEW_OPTIONS,
  VIEW_OPTIONS_SETTING,
  type ViewOptions,
} from '../tactical-combat/view-options.ts';
import { groupDigits } from '../format.ts';
import { Button } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { CombatMapSelection } from './CombatMapSelection.tsx';
import { FightMapView } from './fight/FightMapView.tsx';
import { useFightKeys } from './fight/use-fight-keys.ts';
import { useFightView } from './fight/use-fight-view.ts';
import { useFight } from './fight/use-fight.ts';
import { useViewOptions } from './fight/use-view-options.ts';
import { SimulatorBar } from './SimulatorBar.tsx';
import { useCustomMaps } from './use-map-editor.tsx';
import { useBuiltInMaps, useSetupContent } from './use-setup-content.ts';

/** The screen opens with the buildings whole, and with none of the marks that tell of a fight. */
const OPENING_OPTIONS: ViewOptions = {
  ...OPENING_VIEW_OPTIONS,
  cutWalls: false,
  gridShown: false,
  legendExpanded: false,
  sightOf: 'off',
  sightLinesOn: false,
  aimLinesOn: false,
  spreadConeOn: false,
  povOn: false,
  contactsOn: false,
  taskSymbolsOn: false,
  exposureSymbolsOn: false,
  healthBarsOn: false,
  strainBarsOn: false,
  namesOn: false,
  goToMarksOn: false,
  jobsOn: false,
  fireTeamsOn: false,
  tacticianMarksOn: false,
  outlinesOn: false,
};

const PLACE_KEY = 'P';
/** The keys that this screen leaves to the camera, to the Run controls, and to how the Map view draws. */
const FIGHT_KEYS: ReadonlySet<string> = new Set([
  'Q',
  'E',
  PLAY_KEY,
  WALLS_KEY,
  LOOK_KEY,
  ROOFS_KEY,
  CROWNS_KEY,
  LEGEND_KEY,
]);

const HELP = [
  {
    heading: 'Pointer',
    text: 'A click on a Tile has the Combatant use the chosen Explosive on it. Clicks made meanwhile wait, and are followed one after another. With a rail weapon, hold the mouse button: the Combatant fires at the pointer for as long as it is held, also while the pointer moves. A right-click on a Tile sends the Combatant there on foot, and drops the clicks that wait.',
  },
  {
    heading: 'Explosives',
    text: 'The Elerium grenade and the Elerium bomb are not in the game: their Blasts reach 1.5 times and twice as far as that of the C4 charge. The Map view shows what the Blast would do at the Tile under the pointer: the ring in Accent marks how far it would break Voxel columns, and the thinner ring in Danger how far it would harm Combatants. Each Voxel column that would break is tinted in Danger, and each Tile that would burn in Warning. A Rocket bursts on the first Piece in its way, and a thrown Explosive flies over every Piece.',
  },
  {
    heading: 'Rail weapons',
    text: 'The Rail gun and the Rail minigun are not in the game. A shot of theirs goes through the very point under the pointer, and on through everything behind it to the rim of the Combat map. It leaves a hole in each Piece, and a pane of glass shatters whole. What nothing holds up any more falls, e.g. a tree once its trunk is cut through, or what stands over a wide hole. Pointed at the floor, the weapon fires level. A shot of any other Weapon is stopped by a Piece and breaks nothing.',
  },
  {
    heading: 'Combatant',
    text: `Place Combatant, or ${PLACE_KEY}: the next click puts the Combatant on a Tile at once, e.g. nearer to a building or behind it, and everything broken stays broken. Nothing harms them, and their Explosives never run out.`,
  },
  {
    heading: 'Combat map',
    text: 'A Blast breaks whole Voxel columns, and a rail weapon single Voxels. A roof falls in over each wall that falls, and comes down whole once more than half of what carries it has fallen. Restore map makes everything whole again and leaves the Combatant where they stand. The button with the name of the Combat map selects another one.',
  },
  { heading: 'Run', text: 'Space: Play or Pause. 1 to 8: the Speeds, from 0.1× to 16×. Backquote: Pause.' },
  {
    heading: 'View',
    text: `${WALLS_KEY}: Walls. ${LOOK_KEY}: Look. ${ROOFS_KEY}: Roofs. ${CROWNS_KEY}: Crowns. ${LEGEND_KEY}: Legend. Q, E: turn the camera.`,
  },
];

/** A Use explosive that waits until the one before it is done. */
interface UseExplosive {
  readonly explosive: string;
  readonly tile: TilePosition;
}

const NOTHING_WAITS: readonly UseExplosive[] = [];

/** `musicShown`: whether the Music control on the Map view is shown. */
export function DemolitionSimulator({ musicShown, onClose }: { musicShown: boolean; onClose: () => void }) {
  const { rules } = useTried();
  const content = fightContentOf(rules);
  const { tools, pieces } = content;
  const builtIn = useBuiltInMaps(tools);
  const customs = useCustomMaps();
  const setupContent = useSetupContent(content);
  const explosives = useMemo(() => demolitionExplosives(setupContent?.explosives ?? []), [setupContent]);
  const [options, setAllOptions] = useState(OPENING_OPTIONS);
  const setOptions = (change: Partial<ViewOptions>) => {
    setAllOptions((was) => ({ ...was, ...change }));
  };
  const scene = useRef<MapSceneHandle | null>(null);

  // It opens on the Combat map that the Combat simulator showed last.
  const mapOfCombats = useViewOptions(VIEW_OPTIONS_SETTING).options.mapId;
  const [mapChosen, setMapChosen] = useState<string | null>(null);
  const [isSelectingMap, setSelectingMap] = useState(false);
  const wanted = mapChosen ?? mapOfCombats;
  const map = [...builtIn, ...customs].find((item) => item.id === wanted) ?? builtIn[0] ?? null;
  const mapPlain = useMemo(() => (map === null ? null : mapShown(map, pieces)), [map, pieces]);
  const mapGroups = useMemo(
    () => (isSelectingMap ? mapGroupsOf(content.content, builtIn, customs) : []),
    [isSelectingMap, content.content, builtIn, customs],
  );

  const [chosen, setChosen] = useState<string | null>(null);
  const rail = RAIL_WEAPONS.find(({ id }) => id === chosen) ?? null;
  const explosive = rail === null ? (chosen ?? openingExplosive(explosives)) : null;
  /** Where the pointer is, the rail weapon that is fired at it, and what the rail weapons have done. */
  const pointed = useRef<Pointed | null>(null);
  const firing = useRef<RailWeapon | null>(null);
  const railFire = useRef(NO_RAIL_FIRE);
  /** What has come down of the roofs. */
  const roofFalls = useRef(NO_ROOF_FALLS);
  /** The Combatant as the Map view drew them last, by whose weapon the shots go. */
  const figureDrawn = useRef<FigurePose | null>(null);
  /** Stops the motor of the rail minigun; null while it stands still. */
  const motor = useRef<(() => void) | null>(null);
  const cease = () => {
    firing.current = null;
    motor.current?.();
    motor.current = null;
  };
  /** The pointer is on what shows: on no roof that is hidden, and on no wall above its stub. */
  const showing: Showing = {
    cutWalls: options.cutWalls,
    roofs: options.roofsShown && !options.cutWalls && options.look === 'textured',
    isRoofOpen: (x, z) => isRoofOpen(roofFalls.current.holes, x, z),
  };
  const [isPlacing, setPlacing] = useState(false);
  const [waiting, setWaiting] = useState(NOTHING_WAITS);
  /** Why the Combat map cannot be fought on, e.g. one of the Game designer that is not done yet. */
  const [refusal, setRefusal] = useState<string | null>(null);

  const held = useFight({
    variant: rules,
    speed: options.speed,
    scene,
    recording: { content: setupContent, screen: 'combatSimulator', onMission: false, records: false },
    onTicks: (ticked) => {
      if (mapPlain === null) {
        return ticked;
      }
      const weapon = firing.current;
      const at = pointed.current;
      const drawn = figureDrawn.current;
      const { state, fire, heard, roofs } = railTaken(
        tools,
        ticked,
        mapPlain,
        weapon === null || at === null || drawn === null
          ? null
          : { weapon, pointed: at, figure: drawn, showing },
        railFire.current,
      );
      railFire.current = fire;
      for (const { sound, at: from, size } of heard) {
        playRailSound(sound, drawn === null || at === null ? 0 : panOf(from, drawn, at.lean), size);
      }
      const now = state.time / TIME_UNIT;
      roofFalls.current = roofsFallen(
        mapPlain,
        state.broken,
        fire.holes,
        roofsShot(mapPlain, roofFalls.current, roofs, weapon?.radius ?? 0, now),
        now,
      );
      return state;
    },
  });
  const { tactical, orders } = held;

  /** Shows a Combat map that nothing has broken yet, with the Combatant on `at` where they can stand there. */
  const begin = (on: CombatMap, at: TilePosition | null) => {
    if (setupContent === null) {
      return;
    }
    const begun = demolitionOn(tools, setupContent, on, pieces, at);
    setWaiting(NOTHING_WAITS);
    setPlacing(false);
    cease();
    railFire.current = NO_RAIL_FIRE;
    roofFalls.current = NO_ROOF_FALLS;
    setRefusal(begun === null || begun.ok ? null : begun.error.message);
    if (begun?.ok !== true) {
      held.drop();
      return;
    }
    held.openBegun(begun.value, true);
    orders.select(DEMOLISHER);
    held.setRun(true);
  };
  useEffect(() => {
    if (map !== null) {
      begin(map, null);
    }
  }, [tools, setupContent, map, pieces]);

  // Whoever leaves the window while they fire does not release the mouse button over it.
  useEffect(() => {
    window.addEventListener('blur', cease);
    return () => {
      window.removeEventListener('blur', cease);
      cease();
    };
  }, []);

  // The Explosive stays marked for the pointer, click after click, but for while the Combatant is put somewhere.
  const fightNumber = held.fight?.number ?? null;
  useEffect(() => {
    if (explosive === null || isPlacing) {
      orders.unmark();
    } else {
      orders.markExplosive(explosive, false);
    }
  }, [explosive, isPlacing, fightNumber]);

  /** Shows what comes of something done to the Tactical combat, or says why the rules refuse it. */
  const take = (next: ReturnType<typeof putOn>): void => {
    const now = held.fightNow.current;
    orders.setRejection(next.ok ? null : next.error.message);
    if (next.ok && now !== null) {
      held.showFight({ ...now, combat: next.value });
    }
  };
  // One Use explosive waits for the next: each is given once the Combatant has sent the Explosive of the one before.
  useEffect(() => {
    const now = held.fightNow.current;
    const [next] = waiting;
    if (next !== undefined && now !== null && !isUsingExplosive(now.combat)) {
      setWaiting((was) => was.slice(1));
      take(ordered(tools, now.combat, { kind: 'bomb', ...next }, pieces));
    }
  }, [tactical, waiting]);

  const view = useFightView({ held, options, isOpen: true, hidesEnemies: false, lone: DEMOLISHER });
  const { hover, setHover } = orders;

  /** A click on a Tile: puts the Combatant there, sends them there, or has them use the Explosive on it. */
  const clicked = (tile: TilePosition, isPrimary: boolean) => {
    const now = held.fightNow.current;
    if (now === null) {
      return;
    }
    playSound(SOUND.select);
    if (isPlacing && isPrimary) {
      const put = putOn(tools, now.combat, tile, pieces);
      take(put);
      if (put.ok) {
        setWaiting(NOTHING_WAITS);
        setPlacing(false);
      }
    } else if (!isPrimary) {
      setPlacing(false);
      setWaiting(NOTHING_WAITS);
      take(ordered(tools, now.combat, { kind: 'goTo', tile, stepType: 'standard' }, pieces));
    } else if (explosive !== null) {
      const blast = tools.getTacticalBlast(now.combat, DEMOLISHER, explosive, tile);
      if (blast.ok && !blast.value.allowed) {
        orders.setRejection(blast.value.message);
      } else {
        orders.setRejection(null);
        setWaiting((was) => [...was, { explosive, tile }]);
      }
    }
  };
  const onPointer = useRef<(event: MapPointerEvent) => boolean>(() => false);
  onPointer.current = (event) => {
    if (view.shown === null) {
      return false;
    }
    const tile =
      event.kind === 'cancel' ? null : pointedTile(view.inView(view.shown), event.point, event.lean);
    setHover((was) => (was !== null && tile !== null && sameTile(was, tile) ? was : tile));
    if (event.point !== null) {
      pointed.current = { point: event.point, lean: event.lean };
    }
    if (event.kind === 'release' || event.kind === 'cancel') {
      cease();
    }
    if (event.kind === 'press' && rail !== null && !isPlacing) {
      orders.setRejection(null);
      cease();
      firing.current = rail;
      if (rail.spinUp > 0 && held.running) {
        motor.current = startRailMotor();
      }
      railFire.current = pulled(railFire.current, rail, view.shown.time);
      return true;
    }
    if (event.kind === 'click' && tile !== null) {
      clicked(tile, event.button === 'primary');
    }
    return false;
  };

  const togglePlacing = () => {
    orders.setRejection(null);
    setPlacing((was) => !was);
  };
  useFightKeys({
    held,
    view,
    options,
    setOptions,
    scene,
    isOpen: true,
    records: false,
    own: {
      plain: (event, key) => {
        if (key === PLACE_KEY && tactical !== null) {
          event.preventDefault();
          playSound(SOUND.select);
          togglePlacing();
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setPlacing(false);
          return true;
        }
        // Nothing else of a fight is on this screen, e.g. a replay that a key could step through.
        return !FIGHT_KEYS.has(key) && event.code !== PAUSE_KEY_CODE && speedOfKey(event.key) === null;
      },
    },
  });

  // What the Map view marks besides: the Tiles that the Combatant still has to see to, and the one they would be put on.
  const order = tactical === null ? null : (demolisherIn(tactical)?.order ?? null);
  const orderTile = order !== null && 'tile' in order ? order.tile : null;
  const marked = useMemo(
    () => [...(orderTile === null ? [] : [orderTile]), ...waiting.map(({ tile }) => tile)],
    [orderTile?.x, orderTile?.y, waiting],
  );
  const placeTints = useMemo(
    (): readonly TileTint[] =>
      isPlacing && hover !== null ? [{ tile: hover, colour: 'positive', strength: 1 }] : [],
    [isPlacing, hover],
  );
  // A rail weapon is held at the shoulder and pointed at the pointer, and its shots and what they broke are drawn.
  const [figure] = view.combat?.figures ?? [];
  const time = view.combat?.time ?? 0;
  figureDrawn.current = figure ?? null;
  const { holes, ground: groundShot } = railFire.current;
  const aim =
    rail === null || isPlacing || figure === undefined || pointed.current === null || groundShot === null
      ? null
      : railAim(groundShot, railFire.current, figure, rail, pointed.current, showing);
  const ground = useMemo(() => {
    const whole = view.ground ?? mapPlain;
    return whole === null || holes.pieces.size === 0 ? whole : withHoles(whole, holes);
  }, [view.ground, mapPlain, holes]);
  const broken = useMemo(
    () => (tactical === null || mapPlain === null ? null : missing(mapPlain, tactical.broken, holes)),
    [tactical?.broken, mapPlain, holes],
  );
  /** What a fight shows besides, e.g. which side of a Tile gives cover, tells nothing here. */
  const combat: CombatView | null =
    view.combat === null
      ? null
      : {
          ...view.combat,
          figures:
            rail === null || figure === undefined || (figure.release ?? null) !== null
              ? view.combat.figures
              : [railPose(figure, rail, aim, railFire.current, time)],
          shots: [],
          rail: railFire.current.effects,
          thrown: [...railFire.current.thrown, ...roofFalls.current.thrown],
          roofHoles: roofFalls.current.holes,
          destinationTiles: marked,
          tints: placeTints,
          bars: [],
          harms: [],
          blastPreview: hover === null ? null : view.combat.blastPreview,
        };

  const mapMission = map === null ? '' : missionNamesOn(content.content, map.id) || 'No Mission';
  const mapName = map?.name ?? 'No Combat map';
  return (
    <main className="simulator tactical-screen" data-testid="demolition-simulator">
      <SimulatorBar
        title="Demolition simulator"
        held={held}
        view={view}
        options={options}
        setOptions={setOptions}
        scene={scene}
        play={null}
        ground={
          <button
            type="button"
            className="btn btn-plain sim2-map"
            data-testid="sim2-map"
            data-map={map?.id}
            data-sound="select"
            title={`${mapName} · ${mapMission}. Select another Combat map`}
            onClick={(event) => {
              event.currentTarget.blur();
              setSelectingMap(true);
            }}
          >
            <span className="sim2-map-name">{mapName}</span>
            <span className="sim2-map-mission">{mapMission}</span>
          </button>
        }
        helpParts={HELP}
        isWatched={false}
        onClose={onClose}
      />
      <div className="tactical-screen-body">
        <div className="map-column">
          <FightMapView
            held={held}
            view={{ ...view, combat }}
            pointer={{ onPointer }}
            options={options}
            setOptions={setOptions}
            scene={scene}
            map={map}
            ground={ground}
            startingAreas={false}
            musicShown={musicShown}
          >
            <p className="map-view-message warning-text">The Game build has no CombatMap.</p>
          </FightMapView>
        </div>
        <DemolitionPanel
          explosives={explosives}
          explosive={explosive}
          rail={rail}
          onChoose={(id) => {
            orders.setRejection(null);
            setChosen(id);
            setPlacing(false);
          }}
          isPlacing={isPlacing}
          onPlacing={togglePlacing}
          onRestore={() => {
            if (map !== null) {
              begin(map, tactical === null ? null : (demolisherIn(tactical)?.tile ?? null));
            }
          }}
          broken={broken}
          refusal={refusal ?? orders.rejection}
          blast={hover === null ? null : (view.blast?.readout ?? null)}
        />
      </div>
      {isSelectingMap ? (
        <CombatMapSelection
          groups={mapGroups}
          pieces={content.pieces}
          shown={map?.id ?? null}
          hasTeams={false}
          onUse={(entry) => {
            setMapChosen(entry.map.id);
            setSelectingMap(false);
          }}
          onClose={() => {
            setSelectingMap(false);
          }}
        />
      ) : null}
    </main>
  );
}

/** How many shots a rail weapon makes, as the panel tells it. */
const shotsText = ({ every }: RailWeapon): string =>
  every > TIME_UNIT
    ? `1 every ${every / TIME_UNIT} Time Units`
    : `${Math.round((10 * TIME_UNIT) / every)} every 10 Time Units`;

const tilesText = (hundredths: number): string => `${hundredths / 100} Tiles`;

/** What is chosen, what can be done beside the clicks on the Map view, and what came of them. */
function DemolitionPanel(props: {
  explosives: readonly Explosive[];
  explosive: string | null;
  rail: RailWeapon | null;
  /** An Explosive or a rail weapon is chosen. */
  onChoose: (id: string) => void;
  isPlacing: boolean;
  onPlacing: () => void;
  onRestore: () => void;
  /** How many Pieces are broken, and how many of their Voxels are gone; null while nobody is there to break them. */
  broken: { readonly pieces: number; readonly voxels: number } | null;
  refusal: string | null;
  blast: BlastReadout | null;
}) {
  const { broken, blast, refusal } = props;
  const chosen = props.explosives.find(({ id }) => id === props.explosive) ?? null;
  const noCombat = broken === null ? 'Nobody is on this Combat map' : null;
  const choice = (id: string, name: string, isChosen: boolean, testId: string) => (
    <button
      key={id}
      type="button"
      role="radio"
      className={`map-editor-brush${isChosen ? ' selected' : ''}`}
      aria-checked={isChosen}
      data-testid={testId}
      data-sound="select"
      onClick={(event) => {
        event.currentTarget.blur();
        props.onChoose(id);
      }}
    >
      {name}
    </button>
  );
  return (
    <aside className="map-editor" data-testid="demolition-panel" aria-label="Demolition">
      <section className="map-editor-part" aria-label="Explosive">
        <h2 className="label">Explosive</h2>
        <div className="map-editor-brushes" role="radiogroup" aria-label="Explosive">
          {props.explosives.map(({ id, name }) =>
            choice(id, name, id === props.explosive, `demolition-explosive-${id}`),
          )}
        </div>
        {chosen === null ? null : (
          <dl className="pcat-facts" data-testid="demolition-facts">
            <dt title="How far the Combatant sends it at most">Range</dt>
            <dd>{chosen.range === null ? 'Own Tile' : `${chosen.range} Tiles`}</dd>
            <dt title="How far from its Blast point the Blast breaks Voxel columns">Breaks within</dt>
            <dd>{chosen.breachRadius === 0 ? 'Breaks nothing' : tilesText(chosen.breachRadius)}</dd>
            <dt title="How far from its Blast point the Blast harms Combatants and shatters glass">
              Harms within
            </dt>
            <dd>{tilesText(chosen.blastRadius)}</dd>
            {chosen.burnRadius === null ? null : (
              <>
                <dt title="How far from its Blast point the Blast leaves flames">Burns within</dt>
                <dd>{tilesText(chosen.burnRadius)}</dd>
              </>
            )}
          </dl>
        )}
      </section>
      <section className="map-editor-part" aria-label="Rail weapon">
        <h2 className="label">Rail weapon</h2>
        <div className="map-editor-brushes" role="radiogroup" aria-label="Rail weapon">
          {RAIL_WEAPONS.map(({ id, name }) =>
            choice(id, name, id === props.rail?.id, `demolition-rail-${id}`),
          )}
        </div>
        {props.rail === null ? null : (
          <dl className="pcat-facts" data-testid="demolition-rail-facts">
            <dt title="How far a shot goes, through everything on its way">Range</dt>
            <dd>To the rim</dd>
            <dt title="About how wide the hole is that a shot leaves in a Piece">Hole</dt>
            <dd>{tilesText(200 * props.rail.radius)}</dd>
            <dt title="How often it fires while the mouse button is held">Shots</dt>
            <dd>{shotsText(props.rail)}</dd>
          </dl>
        )}
      </section>
      <section className="map-editor-part" aria-label="Combatant and Combat map">
        <div className="map-editor-buttons">
          <Button
            testId="demolition-place"
            sound="select"
            shortcut={PLACE_KEY}
            pressed={props.isPlacing}
            tooltip="The next click puts the Combatant on that Tile at once"
            disabledReason={noCombat}
            onClick={props.onPlacing}
          >
            Place Combatant
          </Button>
          <Button
            testId="demolition-restore"
            tooltip="Make everything on the Combat map whole again"
            disabledReason={noCombat ?? (broken?.voxels === 0 ? 'Nothing is broken' : null)}
            onClick={props.onRestore}
          >
            Restore map
          </Button>
        </div>
      </section>
      <section className="map-editor-part" aria-label="Broken">
        <h2 className="label">Broken</h2>
        <dl className="pcat-facts">
          <dt>Pieces</dt>
          <dd className="figure" data-testid="demolition-broken-pieces">
            {groupDigits(broken?.pieces ?? 0)}
          </dd>
          <dt>Voxels</dt>
          <dd className="figure" data-testid="demolition-broken-voxels">
            {groupDigits(broken?.voxels ?? 0)}
          </dd>
        </dl>
      </section>
      <section className="map-editor-part" aria-label="Blast" aria-live="polite">
        {refusal === null ? null : (
          <p className="tone-warning" data-testid="demolition-refusal">
            {refusal}
          </p>
        )}
        {blast === null || blast.text === refusal ? null : (
          <p className={blast.refused ? 'muted' : undefined} data-testid="demolition-blast">
            {blast.text}
          </p>
        )}
      </section>
    </aside>
  );
}
