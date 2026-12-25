/**
 * MAPED, Generate dialog: one generation, made in the Web Worker of `map-generation-worker.ts` so that the screen
 * answers throughout it, or, where the browser offers no Worker, on the page at once, answered in the same way.
 */
import { generateCombatMap, type GenerationRequest, type PieceKinds } from '../../engine/index.ts';
import type { GenerationAnswer, GenerationAsk } from './map-generation.ts';
import { workerFailure } from '../worker-failure.ts';

export class MapGenerationRun {
  private readonly worker: Worker | null;
  private ended = false;

  /** Starts the generation of `request`; `hear` hears each answer until the run ends or is cancelled. */
  constructor(request: GenerationRequest, pieces: PieceKinds, hear: (answer: GenerationAnswer) => void) {
    const tell = (answer: GenerationAnswer): void => {
      if (this.ended) {
        return;
      }
      if (answer.kind !== 'draft') {
        this.end();
      }
      hear(answer);
    };
    if (typeof Worker === 'undefined') {
      this.worker = null;
      queueMicrotask(() => {
        try {
          const generated = generateCombatMap(request, pieces, (made, of) => {
            tell({ kind: 'draft', made, of });
          });
          tell({ kind: 'done', generated });
        } catch (error) {
          tell({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
        }
      });
      return;
    }
    this.worker = new Worker(new URL('./map-generation-worker.ts', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (event: MessageEvent<GenerationAnswer>) => {
      tell(event.data);
    });
    this.worker.addEventListener('error', (event: ErrorEvent) => {
      tell({ kind: 'failed', message: workerFailure(event) });
    });
    this.worker.postMessage({ request } satisfies GenerationAsk);
  }

  /** MAPED, Generate dialog, Cancel: stops the generation, which then makes nothing. */
  cancel(): void {
    this.end();
  }

  private end(): void {
    this.ended = true;
    this.worker?.terminate();
  }
}
