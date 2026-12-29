/** SSIM and CSIM, Layout, Voxels: the outlines of the bodies of Combatants, for the views that draw them. */
import { useMemo, useRef } from 'react';
import {
  bodyOutlinesOf,
  type BodyOutline,
  type BodyTools,
  type OutlinedBody,
} from '../tactical-combat/body-outlines.ts';
import type { OutlineBox } from '../tactical-combat/piece-catalogue.ts';

/** The outline of each of `bodies`, which stays the same while nothing of them changes; null for null. */
export function useBodyOutlines(
  tools: BodyTools,
  bodies: readonly OutlinedBody[] | null,
): readonly BodyOutline[] | null {
  const kept = useRef(new Map<string, readonly OutlineBox[]>());
  // The bodies are read by their text, so that a frame that changes none of them forms no outline again.
  const text = bodies === null ? null : JSON.stringify(bodies);
  return useMemo(
    () =>
      text === null ? null : bodyOutlinesOf(tools, JSON.parse(text) as readonly OutlinedBody[], kept.current),
    [text, tools],
  );
}

/** The boxes of the outlines of the Combatants `shown`, which stay the same while neither changes; null for null. */
export function useOutlineBoxes(
  outlines: readonly BodyOutline[] | null,
  shown: readonly string[],
): readonly OutlineBox[] | null {
  const text = JSON.stringify(shown);
  return useMemo(() => {
    const ids = new Set(JSON.parse(text) as readonly string[]);
    return (
      outlines?.filter((outline) => ids.has(outline.combatant)).flatMap((outline) => outline.boxes) ?? null
    );
  }, [outlines, text]);
}
