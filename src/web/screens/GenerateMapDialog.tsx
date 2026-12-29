/**
 * MAPED, Generate dialog: the dialog in which the Map generator makes a Custom Combat map, from a Biome, a Generation
 * method, a size, a Map seed, and a number of Drafts, with a bar of how far a generation has come and a Cancel button
 * while it runs.
 */
import { useEffect, useRef, useState } from 'react';
import {
  GENERATED_SIZE_MAX,
  GENERATED_SIZE_MIN,
  GENERATION_METHODS,
  MAP_SEED_MAX,
  MAP_SEED_MIN,
  type Biome,
  type GeneratedCombatMap,
  type GenerationMethod,
  type PieceKinds,
} from '../../engine/index.ts';
import { MapGenerationRun } from '../tactical-combat/map-generation-runner.ts';
import {
  DRAFT_CHOICES,
  GENERATION_METHOD_NAMES,
  draftProgress,
  generatedMapName,
  generatedSizeOf,
  generationRequestOf,
  mapSeedOf,
  type GenerationValues,
} from '../tactical-combat/map-generation.ts';
import { Button } from '../ui.tsx';
import { EditorDialog } from './EditorDialog.tsx';

/** What a field of a whole number holds: the text typed. */
interface Typed {
  readonly width: string;
  readonly height: string;
  readonly seed: string;
}

export function GenerateMapDialog(props: {
  /** Every Biome, by its `name`. */
  biomes: readonly Biome[];
  pieces: PieceKinds;
  /** The values the dialog opens with. */
  opening: GenerationValues;
  /** Takes the Combat map kept, named after its Biome, its Generation method, and its Map seed. */
  onGenerated: (generated: GeneratedCombatMap, values: GenerationValues) => void;
  onClose: () => void;
}) {
  const { opening, onClose } = props;
  const [biome, setBiome] = useState(opening.biome);
  const [method, setMethod] = useState<GenerationMethod>(opening.method);
  const [drafts, setDrafts] = useState(opening.drafts);
  const [typed, setTyped] = useState<Typed>({
    width: String(opening.width),
    height: String(opening.height),
    seed: String(opening.seed),
  });
  const [progress, setProgress] = useState<{ made: number; of: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useRef<MapGenerationRun | null>(null);
  // MAPED, Generate dialog, Cancel: closing the dialog stops a generation under way, which then makes nothing.
  useEffect(
    () => () => {
      run.current?.cancel();
    },
    [],
  );
  const width = generatedSizeOf(typed.width);
  const height = generatedSizeOf(typed.height);
  const seed = mapSeedOf(typed.seed);
  const chosen = props.biomes.find((each) => each.id === biome) ?? null;
  const reason =
    chosen === null
      ? 'The Game build has no Biome'
      : width === null || height === null
        ? `Width and Height are each a whole number from ${GENERATED_SIZE_MIN} to ${GENERATED_SIZE_MAX}`
        : seed === null
          ? `The Map seed is a whole number from ${MAP_SEED_MIN} to ${MAP_SEED_MAX}`
          : null;
  const generating = progress !== null;
  const start = () => {
    if (chosen === null || width === null || height === null || seed === null) {
      return;
    }
    const values: GenerationValues = { biome: chosen.id, method, width, height, seed, drafts };
    const name = generatedMapName(chosen, method, seed);
    setProblem(null);
    setProgress({ made: 0, of: drafts });
    run.current = new MapGenerationRun(
      generationRequestOf(values, chosen, 'custom:generated', name),
      props.pieces,
      (answer) => {
        if (answer.kind === 'draft') {
          setProgress({ made: answer.made, of: answer.of });
        } else if (answer.kind === 'done') {
          run.current = null;
          props.onGenerated(answer.generated, values);
        } else {
          run.current = null;
          setProgress(null);
          setProblem(answer.message);
        }
      },
    );
  };
  const cancel = () => {
    run.current?.cancel();
    run.current = null;
    setProgress(null);
  };
  const shown = progress === null ? null : draftProgress(progress.made, progress.of);
  const field = (key: keyof Typed, label: string, testId: string, min: number, max: number) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        data-testid={testId}
        disabled={generating}
        min={min}
        max={max}
        value={typed[key]}
        onChange={(event) => {
          setTyped({ ...typed, [key]: event.target.value });
        }}
      />
    </label>
  );
  return (
    <EditorDialog
      title="Generate Combat map"
      testId="maped-generate-dialog"
      onClose={() => {
        cancel();
        onClose();
      }}
      actions={
        shown === null ? (
          <Button kind="primary" testId="maped-generate-ok" disabledReason={reason} onClick={start}>
            Generate
          </Button>
        ) : (
          <div className="map-generate-progress" data-testid="maped-generate-progress">
            <div
              className="map-generate-bar"
              role="progressbar"
              aria-label="Drafts made"
              aria-valuemin={0}
              aria-valuemax={progress?.of ?? 0}
              aria-valuenow={progress?.made ?? 0}
            >
              <div className="map-generate-bar-fill" style={{ width: `${shown.share * 100}%` }} />
            </div>
            <span className="map-generate-line" data-testid="maped-generate-line">
              {shown.line}
            </span>
            <Button testId="maped-generate-cancel" sound="back" onClick={cancel}>
              Cancel
            </Button>
          </div>
        )
      }
    >
      <div className="map-generate-fields">
        <label className="field">
          <span>Biome</span>
          <select
            data-testid="maped-generate-biome"
            disabled={generating}
            value={biome}
            onChange={(event) => {
              setBiome(event.target.value);
            }}
          >
            {props.biomes.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Method</span>
          <select
            data-testid="maped-generate-method"
            disabled={generating}
            value={method}
            onChange={(event) => {
              setMethod(event.target.value as GenerationMethod);
            }}
          >
            {GENERATION_METHODS.map((each) => (
              <option key={each} value={each}>
                {GENERATION_METHOD_NAMES[each]}
              </option>
            ))}
          </select>
        </label>
        {field('width', 'Width', 'maped-generate-width', GENERATED_SIZE_MIN, GENERATED_SIZE_MAX)}
        {field('height', 'Height', 'maped-generate-height', GENERATED_SIZE_MIN, GENERATED_SIZE_MAX)}
        {field('seed', 'Map seed', 'maped-generate-seed', MAP_SEED_MIN, MAP_SEED_MAX)}
        <label className="field">
          <span>Drafts</span>
          <select
            data-testid="maped-generate-drafts"
            disabled={generating}
            value={drafts}
            onChange={(event) => {
              setDrafts(Number(event.target.value));
            }}
          >
            {DRAFT_CHOICES.map((each) => (
              <option key={each} value={each}>
                {each}
              </option>
            ))}
          </select>
        </label>
      </div>
      {problem === null ? null : (
        <p className="tone-bad map-editor-problem" data-testid="maped-generate-problem">
          {problem}
        </p>
      )}
    </EditorDialog>
  );
}
