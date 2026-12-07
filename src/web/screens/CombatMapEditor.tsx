/**
 * MAPED: the panel of the Map editor, at the right side of the Map view, and its two dialogs. From top to bottom it
 * holds the map controls, the Brushes in their groups with the controls that say which of several a Brush puts, Undo
 * and Redo, the checks, and Export and Import. It draws what the Combat simulator V2 hands it and reports what the
 * Game designer asks for; the rules are in `combat-v2/map-editor.ts`.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { COMBAT_MAP_MAX_SIZE, type CombatMap, type PieceCatalog } from '../../engine/index.ts';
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
} from '../combat-v2/map-editor.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button } from '../ui.tsx';
import { PiecePicture, QuarterTurnButton, VariantSelect } from './PieceControls.tsx';

/** MAPED, Opening the Map editor: the line that stands at the top of the panel for a CombatMap of the Game build. */
export const NOT_EDITED_LINE = 'A Combat map of the Game build is not edited. Duplicate it to edit a copy.';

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
  checks: readonly MapCheck[];
  canUndo: boolean;
  canRedo: boolean;
  onBrush: (brush: BrushId) => void;
  /** The heading of a group is pressed, which selects a Brush of that group. */
  onGroup: (group: BrushGroup) => void;
  onVariant: (variant: string | null) => void;
  onRoofMaterial: (material: string) => void;
  onTurn: () => void;
  onNew: () => void;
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
        {BRUSH_GROUPS.map((group) => {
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
                  {props.brushes
                    .filter((brush) => brush.group === group.id)
                    .map((brush) => (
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
                          picture={brushPicture(
                            brush,
                            selected.id === brush.id,
                            props.settings,
                            props.pieces,
                          )}
                          pieces={props.pieces}
                        />
                        {brush.name}
                      </button>
                    ))}
                </div>
              ) : null}
            </div>
          );
        })}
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

/**
 * A dialog of the Map editor (VIS, Dialogs). While it is open the screen beneath takes no keyboard shortcut; the
 * Escape key and a click on the Scrim close it, as a Go back.
 */
function EditorDialog(props: {
  title: string;
  testId: string;
  onClose: () => void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        playSound(SOUND.back);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return (
    <div
      className="scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          onClose();
        }
      }}
    >
      <div
        className="dialog map-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        data-testid={props.testId}
      >
        <header className="dialog-head">
          <h2>{props.title}</h2>
        </header>
        <div className="dialog-body">{props.children}</div>
        <div className="dialog-actions">{props.actions}</div>
      </div>
    </div>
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
