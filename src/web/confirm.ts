/**
 * VIS, Dialogs: the GUI asks the Player to confirm in a dialog of its own, never in a dialog of the browser. This
 * module holds the one open confirmation; `ConfirmHost` of confirm-dialog.tsx draws it.
 */
import { useSyncExternalStore } from 'react';
import { playSound } from './sound-player.ts';
import { SOUND } from './sounds.ts';

/** What a confirmation asks. */
export interface ConfirmRequest {
  /** The action as a question, e.g. "Dismiss 3 Agents?". */
  readonly title: string;
  /** What the action does; its line breaks are kept. */
  readonly body: string;
  /** The label of the confirming button, e.g. Dismiss. */
  readonly confirm: string;
  /** True when the action cannot be undone: the confirming button is then destructive, and primary otherwise. */
  readonly irreversible: boolean;
}

let open: ConfirmRequest | null = null;
let settle: ((confirmed: boolean) => void) | null = null;
const listeners = new Set<() => void>();

function show(next: ConfirmRequest | null): void {
  open = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function current(): ConfirmRequest | null {
  return open;
}

/**
 * Asks the Player to confirm `request`; resolves to true when the Player confirms. A confirmation asked while another
 * is open declines the earlier one.
 */
export function askToConfirm(request: ConfirmRequest): Promise<boolean> {
  settle?.(false);
  return new Promise((resolve) => {
    settle = resolve;
    show(request);
  });
}

/** Closes the open confirmation, confirming it or not. */
export function answerConfirmation(confirmed: boolean): void {
  const resolve = settle;
  settle = null;
  show(null);
  resolve?.(confirmed);
}

/** SOUNDS, Go back: declining a confirmation by the Escape key or a click on the Scrim plays `go-back-click`. */
export function declineConfirmation(): void {
  playSound(SOUND.back);
  answerConfirmation(false);
}

/** The open confirmation, or null. */
export function useConfirmation(): ConfirmRequest | null {
  return useSyncExternalStore(subscribe, current);
}
