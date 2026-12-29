/**
 * TREC, Folder: asks the browser not to clear what the game keeps in it when the disk is full. That holds for all of it,
 * the Campaigns among it. Some browsers ask the user for it, so it is asked for only once the game keeps something that a
 * simulator played, and never of a Player.
 */
let asked = false;

export function askToKeepStorage(): void {
  if (asked) {
    return;
  }
  asked = true;
  const storage = (globalThis.navigator as Partial<Navigator> | undefined)?.storage as
    | Partial<StorageManager>
    | undefined;
  void storage?.persist?.().catch(() => false);
}
