/** What a browser test reads of the Global configuration that Game storage holds. */
import type { Page } from '@playwright/test';

/**
 * The Global configuration text that Game storage holds in the browser, or an empty text while it holds none. The GUI
 * shows a setting at once and stores it a moment later, so a test that reloads the page waits for the text first.
 */
export const storedConfiguration = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const opening = indexedDB.open('game-v5-impl-web');
        opening.onerror = () => {
          reject(new Error('Game storage cannot be opened'));
        };
        opening.onsuccess = () => {
          const database = opening.result;
          const reading = database
            .transaction('configuration', 'readonly')
            .objectStore('configuration')
            .get('global');
          reading.onerror = () => {
            database.close();
            reject(new Error('Global configuration cannot be read'));
          };
          reading.onsuccess = () => {
            database.close();
            resolve(typeof reading.result === 'string' ? reading.result : '');
          };
        };
      }),
  );
