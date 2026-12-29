/** What the Web Workers that have Quick combats fought share: the Combats of a Variant, and how they answer. */
import { createCombatTools, type CombatTools, type RulesVariant } from '../engine/index.ts';

/** What a Worker was asked to work out, or what is wrong with it. */
export type WorkerAnswer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

/** The Combats of the Variant that was asked for last, which is the same for many asks. */
let last: { readonly text: string; readonly tools: CombatTools } | null = null;

/** The Combats of a Variant, or those of the game as it is for null. */
function toolsOf(variant: RulesVariant | null): CombatTools {
  const text = JSON.stringify(variant);
  if (last?.text !== text) {
    const tools = createCombatTools(variant);
    if (!tools.ok) {
      throw new Error(tools.error.message);
    }
    last = { text, tools: tools.value };
  }
  return last.tools;
}

/** Works something out with the Combats of a Variant. */
export function answerWith<T>(variant: RulesVariant | null, of: (tools: CombatTools) => T): WorkerAnswer<T> {
  try {
    return { ok: true, value: of(toolsOf(variant)) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
