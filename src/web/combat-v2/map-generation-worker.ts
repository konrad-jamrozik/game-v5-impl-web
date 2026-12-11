/// <reference lib="webworker" />
/**
 * MAPED, Generate dialog: the Web Worker in which the Map generator makes a Combat map, so that the screen answers
 * throughout a generation. It answers each generation asked for with each Draft once it is made, then with the Combat
 * map it keeps; Cancel ends the Worker itself.
 */
import { createMapGeneratorTools } from '../../engine/index.ts';
import type { GenerationAnswer, GenerationAsk } from './map-generation.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tools = createMapGeneratorTools();

scope.onmessage = (event: MessageEvent<GenerationAsk>) => {
  const result = tools.generateCombatMap(event.data.request, (made, of) => {
    scope.postMessage({ kind: 'draft', made, of } satisfies GenerationAnswer);
  });
  scope.postMessage(
    (result.ok
      ? { kind: 'done', generated: result.value }
      : { kind: 'failed', message: result.error.message }) satisfies GenerationAnswer,
  );
};
