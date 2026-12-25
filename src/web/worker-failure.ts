/**
 * What to tell the Player when a Web Worker fails. One that crashed says why. One whose file could not be loaded says
 * nothing, e.g. since a newer Game build is out and the server no longer has the files of the build the page is from.
 */
export const workerFailure = (event: ErrorEvent): string =>
  event.message ? event.message : 'A file of this version of the game could not be loaded. Reload the page.';
