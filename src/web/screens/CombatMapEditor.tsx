/**
 * MAPED: the panel of the Map editor, at the right side of the Map view, and its Export and Import dialogs. From top
 * to bottom it holds the map controls; the Brushes in their groups, with the Find field and the Recent row above them
 * and the controls that say which of several a Brush puts under them; the Region part while a Region is marked; Undo
 * and Redo; the checks; the Measures; Export and Import; and Try it. It draws what the Combat simulator hands it and
 * reports what the Game designer asks for; the rules are in `tactical-combat/map-editor.ts`, `tactical-combat/map-regions.ts`, and
 * `tactical-combat/map-generation.ts`.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { COMBAT_MAP_MAX_SIZE, type Biome, type CombatMap, type PieceCatalog } from '../../engine/index.ts';
import { MAKE_CHOICES, type Make } from '../tactical-combat/map-generation.ts';
import {
  BRUSH_GROUPS,
  brushHasMaterial,
  brushOf,
  brushPicture,
  brushTurns,
  checkLine,
  materialsCovering,
  roofMaterialOf,
  variantKindOf,
  type Brush,
  type BrushGroup,
  type BrushId,
  type BrushPicture,
  type BrushSettings,
  type MapCheck,
} from '../tactical-combat/map-editor.ts';
import {
  MIRRORS,
  brushesFound,
  regionSizeLine,
  type ActsOn,
  type MirrorAxis,
  type RecentBrush,
  type Region,
} from '../tactical-combat/map-regions.ts';
import { FIND_KEY, REGION_KEYS } from '../combat-simulator.ts';
import { Button, withShortcut } from '../ui.tsx';
import { EditorDialog } from './EditorDialog.tsx';
import { PiecePicture, QuarterTurnButton, VariantSelect } from './PieceControls.tsx';

/** MAPED, Opening the Map editor: the line that stands at the top of the panel for a CombatMap of the Game build. */
const NOT_EDITED_LINE = 'A Combat map of the Game build is not edited. Duplicate it to edit a copy.';

const NOT_CUSTOM = 'A Combat map of the Game build is not edited';

/** A field that hands its text over when it loses the focus or Enter is pressed; a text not taken gives way again. */
function CommitField(props: {
  label: string;
  stored: string;
  disabled: boolean;
  testId: string;
  numeric?: boolean;
  /** Takes the text, or refuses it by returning false. */
  onCommit: (text: string) => boolean;
}) {
  // What is typed and not handed over yet; without it the field shows the stored text, also after Undo changed it.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? props.stored;
  const commit = () => {
    if (draft !== null && draft.trim() !== props.stored) {
      props.onCommit(draft.trim());
    }
    setDraft(null);
  };
  return (
    <input
      type={props.numeric === true ? 'number' : 'text'}
      aria-label={props.label}
      data-testid={props.testId}
      disabled={props.disabled}
      value={text}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

const sizeOf = (text: string): number | null => {
  const value = Number(text);
  return /^\d+$/.test(text.trim()) && value >= 1 && value <= COMBAT_MAP_MAX_SIZE ? value : null;
};

/** MAPED, Map controls, Size: a Width field, a Height field, and the Resize button that applies them. */
function SizeControls(props: {
  map: CombatMap;
  disabled: boolean;
  onResize: (width: number, height: number) => void;
}) {
  // What is typed and not applied yet; without it the fields show the size of the Combat map, also after Undo.
  const [draft, setDraft] = useState<{ width: string | null; height: string | null }>({
    width: null,
    height: null,
  });
  const width = draft.width ?? String(props.map.width);
  const height = draft.height ?? String(props.map.height);
  const size = { width: sizeOf(width), height: sizeOf(height) };
  const reason = props.disabled
    ? NOT_CUSTOM
    : size.width === null || size.height === null
      ? `Each is a whole number from 1 to ${COMBAT_MAP_MAX_SIZE}`
      : size.width === props.map.width && size.height === props.map.height
        ? 'The Combat map has this size'
        : null;
  return (
    <div className="map-editor-size">
      <label className="field">
        <span>Width</span>
        <input
          type="number"
          data-testid="maped-width"
          disabled={props.disabled}
          min={1}
          max={COMBAT_MAP_MAX_SIZE}
          value={width}
          onChange={(event) => {
            setDraft({ ...draft, width: event.target.value });
          }}
        />
      </label>
      <label className="field">
        <span>Height</span>
        <input
          type="number"
          data-testid="maped-height"
          disabled={props.disabled}
          min={1}
          max={COMBAT_MAP_MAX_SIZE}
          value={height}
          onChange={(event) => {
            setDraft({ ...draft, height: event.target.value });
          }}
        />
      </label>
      <Button
        testId="maped-resize"
        sound="select"
        disabledReason={reason}
        onClick={() => {
          if (size.width !== null && size.height !== null) {
            props.onResize(size.width, size.height);
            setDraft({ width: null, height: null });
          }
        }}
      >
        Resize
      </Button>
    </div>
  );
}

/** MAPED, Brushes: the small picture of what a Brush puts, beside its name. */
function BrushPictureView(props: { picture: BrushPicture; pieces: PieceCatalog }) {
  const { picture } = props;
  if (picture.kind === 'piece') {
    return <PiecePicture pieces={props.pieces} kind={picture.piece} variant={picture.variant} />;
  }
  return (
    <span className="piece-picture">
      {picture.kind === 'erase' ? (
        <span className="map-legend-colour map-editor-erase" />
      ) : (
        <span
          className={`map-editor-shape map-editor-shape-${picture.shape}`}
          style={{ color: picture.colour }}
        />
      )}
    </span>
  );
}

/**
 * MAPED, Regions: the Region part of the panel: the size of the Region marked, "Acts on", and the operations, with
 * Paste while there is a Stamp. It shows also while a Paste is under way with no Region marked, so that Turn and the
 * Mirror buttons are at hand for the Stamp. `children` is one more row of controls at its end.
 */
export function RegionPart(props: {
  /** The Region marked, or null while only a Paste is under way. */
  region: Region | null;
  /** Whether the Combat map shown is a Custom Combat map; on a CombatMap of the Game build only Copy is enabled. */
  custom: boolean;
  actsOn: ActsOn;
  onActsOn: (part: BrushGroup, on: boolean) => void;
  /** Why Fill is disabled for the selected Brush, e.g. Acts on leaves out what it puts; null while it is not. */
  fillBlocked: string | null;
  /** Why Turn is disabled for the Region, i.e. it would leave the Combat map; null while it is not. */
  turnBlocked: string | null;
  /** MAPED, Stamps: whether there is a Stamp, which shows Paste, and whether a Paste is under way. */
  stamp: boolean;
  pasting: boolean;
  onCopy: () => void;
  onCut: () => void;
  onDelete: () => void;
  onFill: () => void;
  onTurn: () => void;
  onMirror: (axis: MirrorAxis) => void;
  onPaste: () => void;
  children?: ReactNode;
}) {
  const locked = props.custom ? null : NOT_CUSTOM;
  const unmarked = props.region === null ? 'No Region is marked' : null;
  // While a Paste is under way, Turn and the Mirror buttons act on the Stamp.
  const onStamp = props.pasting ? null : unmarked;
  return (
    <section className="map-editor-part" aria-label="Region" data-testid="maped-region">
      <h2 className="label">Region</h2>
      {props.region === null ? null : (
        <p className="map-editor-region-size" data-testid="maped-region-size">
          {regionSizeLine(props.region)}
        </p>
      )}
      <fieldset className="map-editor-acts-on">
        <legend>Acts on</legend>
        {BRUSH_GROUPS.map((group) => (
          <label key={group.id} className="inline">
            <input
              type="checkbox"
              data-testid={`maped-acts-on-${group.id}`}
              checked={props.actsOn[group.id]}
              onChange={(event) => {
                props.onActsOn(group.id, event.target.checked);
                event.currentTarget.blur();
              }}
            />
            <span>{group.name}</span>
          </label>
        ))}
      </fieldset>
      <div className="map-editor-buttons">
        <Button
          testId="maped-copy"
          sound="select"
          keyHint={REGION_KEYS.copy}
          disabledReason={unmarked}
          onClick={props.onCopy}
        >
          Copy
        </Button>
        <Button
          testId="maped-cut"
          keyHint={REGION_KEYS.cut}
          disabledReason={locked ?? unmarked}
          onClick={props.onCut}
        >
          Cut
        </Button>
        <Button
          testId="maped-region-delete"
          keyHint={REGION_KEYS.delete}
          disabledReason={locked ?? unmarked}
          onClick={props.onDelete}
        >
          Delete
        </Button>
        <Button
          testId="maped-fill"
          disabledReason={locked ?? unmarked ?? props.fillBlocked}
          onClick={props.onFill}
        >
          Fill
        </Button>
        <Button
          testId="maped-region-turn"
          keyHint={REGION_KEYS.turn}
          disabledReason={locked ?? (props.pasting ? null : (unmarked ?? props.turnBlocked))}
          onClick={props.onTurn}
        >
          Turn
        </Button>
        {MIRRORS.map((mirror) => (
          <Button
            key={mirror.axis}
            testId={`maped-mirror-${mirror.axis}`}
            disabledReason={locked ?? onStamp}
            onClick={() => {
              props.onMirror(mirror.axis);
            }}
          >
            {mirror.name}
          </Button>
        ))}
        {props.stamp ? (
          <Button
            testId="maped-paste"
            sound="select"
            keyHint={REGION_KEYS.paste}
            disabledReason={locked ?? (props.pasting ? 'A Paste is under way' : null)}
            onClick={props.onPaste}
          >
            Paste
          </Button>
        ) : null}
      </div>
      {props.children}
    </section>
  );
}

/**
 * MAPED, Regions, Regenerate: the Make select, of Fitting and the five Parcel kinds; the Biome select, of every Biome by
 * its name; and the Regenerate button, with which the Map generator remakes the Region as one Parcel.
 */
export function RegenerateControls(props: {
  /** Every Biome, by its `name`. */
  biomes: readonly Biome[];
  /** Whether the Combat map shown is a Custom Combat map, and whether a Region is marked. */
  custom: boolean;
  marked: boolean;
  make: Make;
  /** The identifier of the Biome selected. */
  biome: string;
  onMake: (make: Make) => void;
  onBiome: (biome: string) => void;
  onRegenerate: () => void;
}) {
  const reason = !props.custom
    ? NOT_CUSTOM
    : !props.marked
      ? 'No Region is marked'
      : props.biomes.length === 0
        ? 'The Game build has no Biome'
        : null;
  return (
    <div className="map-editor-regenerate" data-testid="maped-regenerate-part">
      <label className="field">
        <span>Make</span>
        <select
          data-testid="maped-make"
          value={props.make}
          onChange={(event) => {
            props.onMake(event.target.value as Make);
            event.currentTarget.blur();
          }}
        >
          {MAKE_CHOICES.map((choice) => (
            <option key={choice.make} value={choice.make}>
              {choice.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Biome</span>
        <select
          data-testid="maped-regenerate-biome"
          value={props.biome}
          onChange={(event) => {
            props.onBiome(event.target.value);
            event.currentTarget.blur();
          }}
        >
          {props.biomes.map((biome) => (
            <option key={biome.id} value={biome.id}>
              {biome.name}
            </option>
          ))}
        </select>
      </label>
      <Button testId="maped-regenerate" disabledReason={reason} onClick={props.onRegenerate}>
        Regenerate
      </Button>
    </div>
  );
}

export function CombatMapEditorPanel(props: {
  map: CombatMap;
  /** Whether the Combat map shown is a Custom Combat map; a CombatMap of the Game build is not edited. */
  custom: boolean;
  /** The kinds of Piece and the PieceMaterials of the Game build, from which the Brushes and their pictures are made. */
  pieces: PieceCatalog;
  /** MAPED, Brushes: the Brushes, the one selected, and which of several it puts. */
  brushes: readonly Brush[];
  brush: BrushId;
  settings: BrushSettings;
  /** MAPED, Finding a Brush, Find: the field, in which the Slash key puts the focus. */
  findField: RefObject<HTMLInputElement | null>;
  /** MAPED, Finding a Brush, Recent: the Brushes with which a change was made last, the newest first. */
  recent: readonly RecentBrush[];
  /** A Brush of the Recent row is pressed, by its place in the row from 0. */
  onRecent: (index: number) => void;
  /** MAPED, Regions: the Region part, while a Region is marked or a Paste is under way; null while it is not shown. */
  regionPart: ReactNode;
  checks: readonly MapCheck[];
  /** MAPED, Measures: the Map score of the Combat map shown with the measures it is made of. */
  measures: string;
  canUndo: boolean;
  canRedo: boolean;
  onBrush: (brush: BrushId) => void;
  /** The heading of a group is pressed, which selects a Brush of that group. */
  onGroup: (group: BrushGroup) => void;
  onVariant: (variant: string | null) => void;
  onRoofMaterial: (material: string) => void;
  onTurn: () => void;
  onNew: () => void;
  /** MAPED, Map controls, Generate: opens the Generate dialog. */
  onGenerate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Takes the new name, or refuses it by returning false. */
  onRename: (name: string) => boolean;
  onResize: (width: number, height: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onExport: () => void;
  onImport: () => void;
  /** MAPED, Try it: why the button is disabled, or null while it is not. */
  tryItBlocked: string | null;
  onTryIt: () => void;
}) {
  const locked = props.custom ? null : NOT_CUSTOM;
  const selected = brushOf(props.brushes, props.brush);
  const roofMaterial = roofMaterialOf(props.settings, props.pieces);
  /** MAPED, Finding a Brush, Find: what the field holds. */
  const [find, setFind] = useState('');
  const brushButton = (brush: Brush) => (
    <button
      key={brush.id}
      type="button"
      role="radio"
      aria-checked={selected.id === brush.id}
      className={`map-editor-brush${selected.id === brush.id ? ' selected' : ''}`}
      data-testid={`maped-brush-${brush.id}`}
      data-sound="select"
      disabled={!props.custom}
      title={props.custom ? undefined : NOT_CUSTOM}
      onClick={() => {
        props.onBrush(brush.id);
      }}
    >
      <BrushPictureView
        picture={brushPicture(brush, selected.id === brush.id, props.settings, props.pieces)}
        pieces={props.pieces}
      />
      {brush.name}
    </button>
  );
  return (
    <aside className="map-editor" data-testid="map-editor" aria-label="Map editor">
      {props.custom ? null : (
        <p className="map-editor-note" data-testid="maped-not-edited">
          {NOT_EDITED_LINE}
        </p>
      )}

      <section className="map-editor-part" aria-label="Map controls">
        <div className="map-editor-buttons">
          <Button testId="maped-new" onClick={props.onNew}>
            New
          </Button>
          <Button testId="maped-generate" sound="select" onClick={props.onGenerate}>
            Generate
          </Button>
          <Button testId="maped-duplicate" onClick={props.onDuplicate}>
            Duplicate
          </Button>
          <Button kind="danger" testId="maped-delete" disabledReason={locked} onClick={props.onDelete}>
            Delete
          </Button>
        </div>
        <label className="field">
          <span>Name</span>
          <CommitField
            key={props.map.id}
            label="Name"
            testId="maped-name"
            stored={props.map.name}
            disabled={!props.custom}
            onCommit={props.onRename}
          />
        </label>
        <SizeControls key={props.map.id} map={props.map} disabled={!props.custom} onResize={props.onResize} />
      </section>

      {/* MAPED, Brushes: five groups, each under its heading, of which only that of the selected Brush shows its
          Brushes, each by its name beside a small picture of what it puts. */}
      <section className="map-editor-part" aria-label="Brushes">
        <h2 className="label">Brushes</h2>
        {/* MAPED, Finding a Brush, Find: the Escape key in the field empties it, and in an empty field gives the keys
            back to the screen. */}
        <label className="field" title={withShortcut(props.custom ? null : NOT_CUSTOM, FIND_KEY)}>
          <span>Find</span>
          <input
            ref={props.findField}
            type="text"
            data-testid="maped-find"
            disabled={!props.custom}
            value={find}
            onChange={(event) => {
              setFind(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                if (find === '') {
                  event.currentTarget.blur();
                } else {
                  setFind('');
                }
              }
            }}
          />
        </label>
        {/* MAPED, Finding a Brush, Recent: each Brush by its small picture, as it was used, with its name and its key
            in a tooltip. */}
        {props.recent.length === 0 ? null : (
          <div className="map-editor-recent" role="group" aria-label="Recent" data-testid="maped-recent">
            {props.recent.map((entry, index) => {
              const brush = props.brushes.find((each) => each.id === entry.brush);
              return brush === undefined ? null : (
                <button
                  key={entry.brush}
                  type="button"
                  className="map-editor-recent-brush"
                  data-testid={`maped-recent-${index + 1}`}
                  data-sound="select"
                  aria-label={brush.name}
                  disabled={!props.custom}
                  title={props.custom ? withShortcut(brush.name, String(index + 1)) : NOT_CUSTOM}
                  onClick={() => {
                    props.onRecent(index);
                  }}
                >
                  <BrushPictureView
                    picture={brushPicture(brush, true, entry.settings, props.pieces)}
                    pieces={props.pieces}
                  />
                </button>
              );
            })}
          </div>
        )}
        {find.trim() === '' ? (
          BRUSH_GROUPS.map((group) => {
            const open = selected.group === group.id;
            return (
              <div key={group.id} className="map-editor-group">
                <button
                  type="button"
                  className="map-editor-group-heading"
                  data-testid={`maped-group-${group.id}`}
                  data-sound="select"
                  aria-expanded={open}
                  disabled={!props.custom}
                  title={props.custom ? undefined : NOT_CUSTOM}
                  onClick={() => {
                    props.onGroup(group.id);
                  }}
                >
                  {`${open ? '▾' : '▸'} ${group.name}`}
                </button>
                {open ? (
                  <div
                    className={`map-editor-brushes${group.id === 'objects' || group.id === 'ground' ? ' map-editor-brushes-two' : ''}`}
                    role="radiogroup"
                    aria-label={group.name}
                  >
                    {props.brushes.filter((brush) => brush.group === group.id).map(brushButton)}
                  </div>
                ) : null}
              </div>
            );
          })
        ) : (
          // While Find holds text, the groups give way to every Brush whose name holds it.
          <div
            className="map-editor-brushes"
            role="radiogroup"
            aria-label="Brushes found"
            data-testid="maped-found"
          >
            {brushesFound(props.brushes, find).map(brushButton)}
          </div>
        )}
        {/* Under the groups: which of several the selected Brush puts, each shown only while it has a use for it. */}
        {props.custom ? (
          <div className="map-editor-puts" data-testid="maped-puts">
            <VariantSelect
              kind={variantKindOf(selected, props.settings, props.pieces)}
              variant={props.settings.variant}
              testId="maped-variant"
              onVariant={props.onVariant}
            />
            {brushHasMaterial(selected) && roofMaterial !== null ? (
              <label className="field">
                <span>Material</span>
                <select
                  data-testid="maped-material"
                  value={roofMaterial.id}
                  onChange={(event) => {
                    props.onRoofMaterial(event.target.value);
                    event.currentTarget.blur();
                  }}
                >
                  {materialsCovering(props.pieces, 'roof').map((material) => (
                    <option key={material.id} value={material.id}>
                      {material.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {brushTurns(selected) ? (
              <QuarterTurnButton turns={props.settings.turns} testId="maped-turn" onTurn={props.onTurn} />
            ) : null}
          </div>
        ) : null}
      </section>

      {props.regionPart}

      <section className="map-editor-part" aria-label="Undo and redo">
        <div className="map-editor-buttons">
          <Button
            testId="maped-undo"
            sound="select"
            keyHint="Ctrl+Z"
            disabledReason={locked ?? (props.canUndo ? null : 'No step to take back')}
            onClick={props.onUndo}
          >
            Undo
          </Button>
          <Button
            testId="maped-redo"
            sound="select"
            keyHint="Ctrl+Y"
            disabledReason={locked ?? (props.canRedo ? null : 'No step taken back')}
            onClick={props.onRedo}
          >
            Redo
          </Button>
        </div>
      </section>

      <section className="map-editor-part" aria-label="Checks">
        <h2 className="label">Checks</h2>
        <ul className="map-editor-checks" data-testid="maped-checks">
          {props.checks.map((check) => (
            <li
              key={check.key}
              className={check.holds ? 'tone-good' : 'tone-bad'}
              data-testid={`maped-check-${check.key}`}
            >
              {checkLine(check)}
            </li>
          ))}
        </ul>
      </section>

      {/* MAPED, Measures: the Map score of the Combat map shown, of either kind, which follows every change at once. */}
      <section className="map-editor-part" aria-label="Measures">
        <h2 className="label">Measures</h2>
        <p className="map-editor-measures" data-testid="maped-measures">
          {props.measures}
        </p>
      </section>

      <section className="map-editor-part" aria-label="Export and import">
        <div className="map-editor-buttons">
          <Button testId="maped-export" sound="select" onClick={props.onExport}>
            Export
          </Button>
          <Button testId="maped-import" sound="select" onClick={props.onImport}>
            Import
          </Button>
        </div>
      </section>

      {/* MAPED, Try it: starts a Tactical combat on the Combat map shown, of either kind. */}
      <section className="map-editor-part" aria-label="Try it">
        <div className="map-editor-buttons">
          <Button testId="maped-try-it" disabledReason={props.tryItBlocked} onClick={props.onTryIt}>
            Try it
          </Button>
        </div>
      </section>
    </aside>
  );
}

/** MAPED, Export: the Combat map shown as the read-only text of one CombatMap GDR file, with a Copy button. */
export function ExportMapDialog(props: { text: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    area.current?.focus();
    area.current?.select();
  }, []);
  return (
    <EditorDialog
      title="Export Combat map"
      testId="maped-export-dialog"
      onClose={props.onClose}
      actions={
        <>
          <Button
            testId="maped-export-copy"
            sound="select"
            onClick={() => {
              void navigator.clipboard.writeText(props.text).then(
                () => {
                  setCopied(true);
                },
                () => {
                  // Where the browser withholds the clipboard, the text is selected, ready for Ctrl+C.
                  area.current?.focus();
                  area.current?.select();
                },
              );
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button kind="primary" testId="maped-export-close" sound="back" onClick={props.onClose}>
            Close
          </Button>
        </>
      }
    >
      <textarea
        ref={area}
        className="map-editor-text"
        data-testid="maped-export-text"
        aria-label="The text of the CombatMap GDR file"
        readOnly
        spellCheck={false}
        value={props.text}
      />
    </EditorDialog>
  );
}

/**
 * MAPED, Import: an empty text field and an Import button, which makes a Custom Combat map from the text of one
 * CombatMap GDR file. `onImport` returns what is wrong with a text it does not take, or null once it took it.
 */
export function ImportMapDialog(props: { onImport: (text: string) => string | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    area.current?.focus();
  }, []);
  return (
    <EditorDialog
      title="Import Combat map"
      testId="maped-import-dialog"
      onClose={props.onClose}
      actions={
        <>
          <Button testId="maped-import-cancel" sound="back" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            kind="primary"
            testId="maped-import-ok"
            disabledReason={text.trim() === '' ? 'Paste the text of a CombatMap GDR file first' : null}
            onClick={() => {
              setProblem(props.onImport(text));
            }}
          >
            Import
          </Button>
        </>
      }
    >
      <textarea
        ref={area}
        className="map-editor-text"
        data-testid="maped-import-text"
        aria-label="The text of a CombatMap GDR file"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
      />
      {problem === null ? null : (
        <p className="tone-bad map-editor-problem" data-testid="maped-import-problem">
          {problem}
        </p>
      )}
    </EditorDialog>
  );
}
