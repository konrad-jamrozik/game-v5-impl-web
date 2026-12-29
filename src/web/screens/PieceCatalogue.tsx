/**
 * PCAT: the Piece catalogue of the Combat simulator: what the Map view shows while it is open, what a click on the
 * Map view breaks, and its panel, which stands in the place of the Combat panel. What is shown and how a click is read
 * are decided in `tactical-combat/piece-catalogue.ts`; a Piece is broken by `getPieceBreaking`, and a Blast is drawn and
 * sounded by what draws and sounds one in a fight.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BrokenPiece,
  CombatMap,
  Explosive,
  PieceCatalog,
  PieceKind,
  TacticalBlastBreak,
  BodyFigure,
  BodyStance,
  BodyVoxels,
  Direction,
  Facing,
  VoxelPoint,
} from '../../engine/index.ts';
import type { BlastEffect } from '../tactical-combat/blast-effects.ts';
import { playBlastSounds } from '../tactical-combat/blast-sounds.ts';
import { combatViewOf, type CombatView } from '../tactical-combat/combat-view.ts';
import { mapShown, type MapShown } from '../tactical-combat/map-model.ts';
import type { MapPointerEvent } from '../tactical-combat/map-scene.ts';
import {
  BREAK_NOTHING,
  CATALOGUE_FIGURE,
  CLOCK_RUNS_ON,
  CLOCK_TIME_UNITS_A_SECOND,
  SHOW_CHOICES,
  allKindsGround,
  blastPointAt,
  bodyOutlineBoxes,
  breakChoices,
  breakWithOf,
  FIGURE_FACING,
  brokenWith,
  catalogueBlast,
  catalogueFigures,
  catalogueKinds,
  figureTiles,
  kindFacts,
  oneKindGround,
  pieceOfKind,
  selectedKind,
  type BreakChoice,
  type CatalogueGround,
  type OutlineBox,
  type ShowChoice,
} from '../tactical-combat/piece-catalogue.ts';
import type { ViewOptions } from '../tactical-combat/view-options.ts';
import { Button } from '../ui.tsx';
import { PiecePicture, QuarterTurnButton, VariantSelect } from './PieceControls.tsx';

/** What an operation of `session.combatSimulator` answers: its value, or a rejection. */
type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

/** The operations of `session.combatSimulator` by which the Piece catalogue has a body and breaks a Piece. */
interface CatalogueTools {
  getBodyVoxels(
    facing: Facing,
    stance: BodyStance,
    lean: Direction | null,
    figure: BodyFigure,
  ): Answer<BodyVoxels>;
  getPieceBreaking(
    combatMap: CombatMap,
    broken: readonly BrokenPiece[],
    point: VoxelPoint,
    breachRadius: number,
  ): Answer<readonly TacticalBlastBreak[]>;
}

/** A frame that comes late, e.g. after the window was hidden, lets no more time pass than this, in milliseconds. */
const LONGEST_FRAME_MILLISECONDS = 100;

/** What is broken on one ground: the Voxel columns, and the Blasts of the clicks, by which the rubble and the scorch are drawn. */
interface Wreck {
  /** Which ground it is of; another ground has nothing broken. */
  readonly scope: string;
  readonly broken: readonly BrokenPiece[];
  readonly effects: readonly BlastEffect[];
}

const NO_BROKEN: readonly BrokenPiece[] = [];
const NO_EFFECTS: readonly BlastEffect[] = [];
const NO_OUTLINES: readonly OutlineBox[] = [];

/** What the Combat simulator shows of the Piece catalogue while it is open. */
interface PieceCatalogueView {
  /** What the Map view shows in place of the Combat map of the Combat map select: by this the camera opens anew. */
  readonly id: string;
  readonly map: MapShown;
  /** Whether what the Map view shows has Starting areas: a Combat map has, and a ground of the catalogue has none. */
  readonly startingAreas: boolean;
  /** The figures, the names on the floor, and the Blasts, drawn as a Tactical combat is. */
  readonly combat: CombatView;
  /** PCAT, Panel, Voxel outlines: the outlines of the bodies of the figures, or null while the checkbox is off. */
  readonly outlines: readonly OutlineBox[] | null;
  /** PCAT, Panel, Kinds: the point of the floor to which the camera moves; another value moves it again. */
  readonly lookAt: { readonly x: number; readonly z: number } | null;
  /** What the pointer does on the Map view: a click of the primary mouse button breaks. */
  readonly onPointer: (event: MapPointerEvent) => boolean;
  /** PCAT, Panel, Quarter turn: turns the kind selected, where "One kind" shows a Tile object. */
  readonly turn: (() => void) | null;
  readonly panel: React.ReactNode;
}

/**
 * PCAT: the Piece catalogue while it is open, and null while it is closed. `combatMap` is the Combat map of the Combat
 * map select, which "Combat map" shows, and `options` are the view options, which hold what its controls were last set
 * to.
 */
export function usePieceCatalogue(input: {
  open: boolean;
  tools: CatalogueTools;
  pieces: PieceCatalog;
  explosives: readonly Explosive[];
  combatMap: CombatMap | null;
  options: ViewOptions;
  setOptions: (change: Partial<ViewOptions>) => void;
}): PieceCatalogueView | null {
  const { open, tools, pieces, explosives, combatMap, options, setOptions } = input;
  const show = options.catalogueShow;
  const kinds = useMemo(() => catalogueKinds(pieces), [pieces]);
  const kind = useMemo(() => selectedKind(pieces, options.catalogueKind), [pieces, options.catalogueKind]);
  const kindId = kind?.id ?? '';
  /** PCAT, Panel, Variant and Quarter turn: which variant the kind selected shows, and how it is turned. */
  const [looks, setLooks] = useState<{ kind: string; variant: string | null; turns: 0 | 1 | 2 | 3 }>({
    kind: '',
    variant: null,
    turns: 0,
  });
  // Another kind stands as the Map editor first puts it: "Standard", and unturned.
  const variant = looks.kind === kindId ? looks.variant : null;
  const turns = looks.kind === kindId && kind?.standsOn === 'tiles' ? looks.turns : 0;

  const ground = useMemo((): CatalogueGround | null => {
    if (!open) {
      return null;
    }
    if (show === 'oneKind') {
      return kind === null ? null : oneKindGround(pieces, kind, variant, turns);
    }
    if (show === 'allKinds') {
      return allKindsGround(pieces);
    }
    return combatMap === null ? null : { map: combatMap, places: [] };
  }, [open, show, kind, variant, turns, pieces, combatMap]);
  /** The Pieces as the ground has them, from which a broken Piece has its variant and a Tile object its turns. */
  const plain = useMemo(() => (ground === null ? null : mapShown(ground.map, pieces)), [ground, pieces]);

  /** What the Map view shows: by this the camera opens anew. */
  const showing = !open
    ? ''
    : show === 'oneKind'
      ? `one:${kindId}`
      : show === 'allKinds'
        ? 'all'
        : `map:${combatMap?.id ?? ''}`;
  // PCAT, Breaking a Piece: what is broken stays broken until Restore is pressed, another kind is selected in "One
  // kind", or the Show select changes. Another Combat map has nothing broken either, and nor has the catalogue once
  // it was closed. Another variant of the kind, and the kind turned, is another Piece, of other Voxel columns, so it
  // stands whole as well.
  const scope = show === 'oneKind' && open ? `${showing}:${variant ?? ''}:${String(turns)}` : showing;
  const [held, setHeld] = useState<Wreck>({ scope: '', broken: NO_BROKEN, effects: NO_EFFECTS });
  const wreck = held.scope === scope && scope !== '' ? held : null;
  const broken = wreck?.broken ?? NO_BROKEN;
  const effects = wreck?.effects ?? NO_EFFECTS;
  const shown = useMemo(
    () => (ground === null ? null : mapShown(ground.map, pieces, [], broken)),
    [ground, pieces, broken],
  );

  // The clock of the catalogue, in Time Units: it runs while a Blast is seen, at the pace of a fight at the Speed 1×,
  // and the Sounds of a Blast are heard as it moves on.
  const clock = useRef({ time: 0, heard: 0 });
  const [time, setTime] = useState(0);
  const effectsNow = useRef(effects);
  effectsNow.current = effects;
  const lastBurst = effects[effects.length - 1]?.burstsAt ?? null;
  const running = open && lastBurst !== null && time < lastBurst + CLOCK_RUNS_ON;
  useEffect(() => {
    if (!running) {
      return undefined;
    }
    let last = performance.now();
    let frame = requestAnimationFrame(function onFrame(now) {
      const passed = Math.min(LONGEST_FRAME_MILLISECONDS, Math.max(0, now - last));
      last = now;
      const to = clock.current.time + (passed / 1000) * CLOCK_TIME_UNITS_A_SECOND;
      playBlastSounds(effectsNow.current, clock.current.heard, to);
      clock.current = { time: to, heard: to };
      setTime(to);
      frame = requestAnimationFrame(onFrame);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [running]);

  const breakWith = breakWithOf(options.catalogueBreak, explosives);
  const figures = useMemo(
    () => (open && show === 'oneKind' && kind !== null ? catalogueFigures(kind, turns) : []),
    [open, show, kind, turns],
  );
  const names = useMemo(
    () =>
      show === 'allKinds' && ground !== null
        ? ground.places.map((place) => ({
            at: place.name,
            name: pieces.kind(place.kind)?.name ?? place.kind,
            framed: false,
            onFloor: true,
          }))
        : [],
    [show, ground, pieces],
  );
  const combat = useMemo(
    (): CombatView => ({ ...combatViewOf(figures), time, labels: names, blasts: effects }),
    [figures, time, names, effects],
  );
  // PCAT, Panel, Voxel outlines: over each figure the outline of every Voxel of its body, as the rules have it.
  const outlines = useMemo((): readonly OutlineBox[] | null => {
    if (!open || !options.catalogueOutlines) {
      return null;
    }
    if (show !== 'oneKind' || kind === null) {
      return NO_OUTLINES;
    }
    const tiles = figureTiles(kind, turns);
    const bodyOn = (kneeling: boolean): OutlineBox[] => {
      const body = tools.getBodyVoxels(
        FIGURE_FACING,
        kneeling ? 'kneeling' : 'standing',
        null,
        CATALOGUE_FIGURE,
      );
      return body.ok ? bodyOutlineBoxes(body.value, kneeling ? tiles.kneeling : tiles.standing) : [];
    };
    return [...bodyOn(false), ...bodyOn(true)];
  }, [open, options.catalogueOutlines, show, kind, turns, tools]);

  // PCAT, Panel, Kinds: in "All kinds" and in "Combat map", selecting a kind moves the camera to a Piece of it.
  const [lookAt, setLookAt] = useState<{ readonly x: number; readonly z: number } | null>(null);
  const selectKind = (next: PieceKind) => {
    setOptions({ catalogueKind: next.id });
    if (show === 'oneKind' || shown === null) {
      return;
    }
    const at =
      show === 'allKinds'
        ? (ground?.places.find((place) => place.kind === next.id)?.at ?? null)
        : pieceOfKind(shown.layout, next.id);
    if (at !== null) {
      setLookAt({ x: at.x, z: at.z });
    }
  };

  if (!open || ground === null || shown === null || plain === null) {
    return null;
  }

  /** PCAT, Breaking a Piece: a click bursts at the point under the pointer, on the floor or on a Piece. */
  const onPointer = (event: MapPointerEvent): boolean => {
    if (event.kind !== 'click' || event.button !== 'primary' || event.point === null || breakWith === null) {
      return false;
    }
    const bursts = effects.map((effect) => ({
      x: effect.point.x,
      z: effect.point.z,
      breachRadius: effect.breachRadius,
      blastRadius: effect.blastRadius,
    }));
    const point = blastPointAt(shown, { cutWalls: options.cutWalls, bursts }, event.point, event.lean);
    const result = tools.getPieceBreaking(ground.map, broken, point, breakWith.breachRadius);
    if (!result.ok) {
      return false;
    }
    const at = clock.current.time;
    const effect = catalogueBlast(
      plain,
      result.value,
      { index: effects.length, time: at, point, breakWith },
      bursts,
    );
    // The Sounds of this Blast are heard from the next frame on, and nothing of it from before it burst.
    clock.current = { time: at, heard: at - 0.001 };
    setHeld({ scope, broken: brokenWith(broken, result.value), effects: [...effects, effect] });
    return false;
  };

  const restore = () => {
    setHeld({ scope, broken: NO_BROKEN, effects: NO_EFFECTS });
  };
  const turn =
    show === 'oneKind' && kind?.standsOn === 'tiles'
      ? () => {
          setLooks({ kind: kindId, variant, turns: ((turns + 1) % 4) as 0 | 1 | 2 | 3 });
        }
      : null;

  return {
    id: `piece-catalogue:${showing}`,
    map: shown,
    startingAreas: show === 'combatMap',
    combat,
    outlines,
    lookAt,
    onPointer,
    turn,
    panel: (
      <PieceCataloguePanel
        pieces={pieces}
        kinds={kinds}
        kind={kind}
        show={show}
        variant={variant}
        turns={turns}
        outlinesOn={options.catalogueOutlines}
        breakChoice={breakWith === null ? BREAK_NOTHING : options.catalogueBreak}
        explosives={explosives}
        nothingBroken={effects.length === 0}
        onShow={(next) => {
          setOptions({ catalogueShow: next });
        }}
        onKind={selectKind}
        onVariant={(next) => {
          setLooks({ kind: kindId, variant: next, turns });
        }}
        onTurn={turn}
        onOutlines={(on) => {
          setOptions({ catalogueOutlines: on });
        }}
        onBreak={(next) => {
          setOptions({ catalogueBreak: next });
        }}
        onRestore={restore}
      />
    ),
  };
}

/** PCAT, Panel: the panel of the Piece catalogue, from top to bottom. */
function PieceCataloguePanel(props: {
  pieces: PieceCatalog;
  kinds: readonly PieceKind[];
  kind: PieceKind | null;
  show: ShowChoice;
  variant: string | null;
  turns: number;
  outlinesOn: boolean;
  breakChoice: BreakChoice;
  explosives: readonly Explosive[];
  nothingBroken: boolean;
  onShow: (show: ShowChoice) => void;
  onKind: (kind: PieceKind) => void;
  onVariant: (variant: string | null) => void;
  onTurn: (() => void) | null;
  onOutlines: (on: boolean) => void;
  onBreak: (choice: BreakChoice) => void;
  onRestore: () => void;
}) {
  const { kind } = props;
  const facts = kind === null ? null : kindFacts(props.pieces, kind);
  return (
    <aside className="map-editor piece-catalogue" data-testid="piece-catalogue" aria-label="Piece catalogue">
      <section className="map-editor-part" aria-label="Show">
        <label className="field">
          <span>Show</span>
          <select
            data-testid="pcat-show"
            value={props.show}
            onChange={(event) => {
              const next = SHOW_CHOICES.find((item) => item.choice === event.target.value);
              if (next !== undefined) {
                props.onShow(next.choice);
              }
              event.currentTarget.blur();
            }}
          >
            {SHOW_CHOICES.map((item) => (
              <option key={item.choice} value={item.choice}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </section>

      {/* PCAT, Panel, Kinds: every PieceKind by its `name`, the Edge pieces first and then the Tile objects. */}
      <section className="map-editor-part" aria-label="Kinds">
        <h2 className="label">Kinds</h2>
        <div
          className="map-editor-brushes map-editor-brushes-two pcat-kinds"
          role="radiogroup"
          aria-label="Kinds"
          data-testid="pcat-kinds"
        >
          {props.kinds.map((each) => (
            <button
              key={each.id}
              type="button"
              role="radio"
              aria-checked={kind?.id === each.id}
              className={`map-editor-brush${kind?.id === each.id ? ' selected' : ''}`}
              data-testid={`pcat-kind-${each.id}`}
              data-sound="select"
              onClick={() => {
                props.onKind(each);
              }}
            >
              <PiecePicture
                pieces={props.pieces}
                kind={each.id}
                variant={kind?.id === each.id ? props.variant : null}
              />
              {each.name}
            </button>
          ))}
        </div>
        {/* Variant and Quarter turn: the controls of the Map editor by those names, while "One kind" is shown. */}
        {props.show === 'oneKind' ? (
          <div className="map-editor-puts" data-testid="pcat-puts">
            <VariantSelect
              kind={kind}
              variant={props.variant}
              testId="pcat-variant"
              onVariant={props.onVariant}
            />
            {props.onTurn === null ? null : (
              <QuarterTurnButton turns={props.turns} testId="pcat-turn" onTurn={props.onTurn} />
            )}
          </div>
        ) : null}
      </section>

      {/* PCAT, Panel, Facts: what the rules know of the kind selected. */}
      {facts === null ? null : (
        <section className="map-editor-part" aria-label="Facts">
          <h2 className="label">Facts</h2>
          <dl className="pcat-facts" data-testid="pcat-facts">
            <dt>Name</dt>
            <dd data-testid="pcat-fact-name">{facts.name}</dd>
            <dt>Identifier</dt>
            <dd data-testid="pcat-fact-id">{facts.id}</dd>
            <dt>Stands as</dt>
            <dd data-testid="pcat-fact-stands">{facts.stands}</dd>
            {facts.movement === null ? null : (
              <>
                <dt>Movement</dt>
                <dd data-testid="pcat-fact-movement">{facts.movement}</dd>
              </>
            )}
            <dt>Sight</dt>
            <dd data-testid="pcat-fact-sight">{facts.sight}</dd>
            <dt>Shelters</dt>
            <dd data-testid="pcat-fact-shelters">{facts.shelters}</dd>
            {facts.opensAs === null ? null : (
              <>
                <dt>Opens as</dt>
                <dd data-testid="pcat-fact-opens-as">{facts.opensAs}</dd>
              </>
            )}
            <dt>Top</dt>
            <dd data-testid="pcat-fact-top">{facts.top}</dd>
            <dt>Voxels</dt>
            <dd data-testid="pcat-fact-voxels">{facts.voxels}</dd>
          </dl>
          <ul className="pcat-materials" data-testid="pcat-materials" aria-label="PieceMaterials">
            {facts.materials.map((material) => (
              <li key={material.id}>
                <span className="map-legend-colour" style={{ color: material.colour }} />
                <span>{material.name}</span>
                <span className="muted">{material.stopsShots ? 'Stops a shot' : 'Stops no shot'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="map-editor-part" aria-label="Voxel outlines and breaking">
        <label className="inline">
          <input
            type="checkbox"
            data-testid="pcat-outlines"
            checked={props.outlinesOn}
            onChange={(event) => {
              props.onOutlines(event.target.checked);
              event.currentTarget.blur();
            }}
          />
          <span>Voxel outlines</span>
        </label>
        <div className="map-editor-puts">
          <label className="field">
            <span>Break</span>
            <select
              data-testid="pcat-break"
              value={props.breakChoice}
              onChange={(event) => {
                props.onBreak(event.target.value);
                event.currentTarget.blur();
              }}
            >
              {breakChoices(props.explosives).map((item) => (
                <option key={item.choice} value={item.choice}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            testId="pcat-restore"
            sound="select"
            disabledReason={props.nothingBroken ? 'Nothing is broken' : null}
            onClick={props.onRestore}
          >
            Restore
          </Button>
        </div>
      </section>
    </aside>
  );
}
