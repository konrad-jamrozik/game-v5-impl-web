/**
 * AVIEW, Equipment picker and Assignment picker: a dropdown whose list hangs in a layer over the whole window, so that
 * a table's scroll box, e.g. the Agents table's, never clips it. It opens below the cell it hangs from, or above it when
 * there is more room there, and closes on a press outside it, on the Escape key, and when what it hangs from moves.
 * ASIM, Recordings: so does the list of a column's filter, which hangs from the header row.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { currentScreenSpan } from '../screen-limit.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';

export function useDropdown() {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const from = useRef<Element | null>(null);
  const open = anchor !== null;
  const root = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (anchor === null) {
      return undefined;
    }
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (root.current?.contains(target) !== true && list.current?.contains(target) !== true) {
        setAnchor(null);
      }
    };
    // The list is fixed to the window, so it closes when what it hangs from moves. A header row stays where it is while
    // the rows below it scroll, and so does its list.
    const dismiss = (event: Event) => {
      const place = from.current?.getBoundingClientRect();
      const stays = place?.top === anchor.top && place.left === anchor.left;
      if (event.type === 'resize' || !stays) {
        setAnchor(null);
      }
    };
    // VIS, Close controls, Escape: it closes the picker alone, before the Campaign screen sees the key.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        playSound(SOUND.back);
        setAnchor(null);
      }
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [anchor]);
  // VIS, Screen limit: the room is that of the area the screen is drawn in.
  const span = currentScreenSpan();
  const below = anchor === null || span.bottom - anchor.bottom >= Math.min(anchor.top - span.top, 260);
  // A list that hangs from the right half of the window ends at the right edge of what it hangs from and grows
  // leftwards, so that it keeps its width instead of being squeezed against the window's edge.
  const leftwards = anchor !== null && anchor.left > window.innerWidth / 2;
  const horizontal: CSSProperties =
    anchor === null
      ? {}
      : leftwards
        ? { left: 'auto', right: window.innerWidth - anchor.right, maxWidth: anchor.right - 8 }
        : { left: anchor.left, maxWidth: window.innerWidth - anchor.left - 8 };
  const placement: CSSProperties =
    anchor === null
      ? {}
      : below
        ? { position: 'fixed', top: anchor.bottom + 4, ...horizontal }
        : { position: 'fixed', bottom: window.innerHeight - anchor.top + 4, top: 'auto', ...horizontal };
  const toggle = (element: Element) => {
    from.current = element;
    setAnchor(open ? null : element.getBoundingClientRect());
  };
  const close = () => {
    setAnchor(null);
  };
  return { open, root, list, placement, toggle, close };
}
