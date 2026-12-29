import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import { FOLDER_VARIABLE } from './scripts/folder-here.ts';

/**
 * The tests have a server of their own, at a port at which nobody opens the game. It gives the game a folder that is
 * empty at first in place of that of the Game designer, and only to a page at localhost. So a test that is not about the
 * folder never meets it. The processes of Playwright all read this file. The first one makes the folder, and removes it
 * when it ends.
 */
const PORT = 5177;
const FOLDER = (process.env['GAME_V5_E2E_FOLDER'] ??= madeFolder());

function madeFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'game-v5-e2e-'));
  process.once('exit', () => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  // Every test has a browser context of its own, so they run side by side, eight at once on the laptop of the Game
  // designer, with 32 processors: all of them then take a minute, and the Game designer can go on working.
  fullyParallel: true,
  workers: Math.max(1, Math.floor(availableParallelism() / 4)),
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1500, height: 950 },
    // Without a GPU, the browser draws the WebGL globe in software, and every frame of it then takes about a third of a
    // second, which slows every action of a test to seconds. No browser test is about the globe, so WebGL is turned
    // off and the globe shows that it needs WebGL 2 instead.
    // On Linux, e.g. in the daily full check, the headless browser hints its fonts, which rounds each character to whole
    // px, so that a text is a few px wider or narrower than on Windows and a column that fits there cuts it short.
    // Without hinting, a text is as wide on both.
    launchOptions: { args: ['--disable-3d-apis', '--font-render-hinting=none'] },
  },
  webServer: {
    command: `npm run web:build && npm run web:preview -- --host 127.0.0.1 --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    env: { [FOLDER_VARIABLE]: FOLDER },
    // Another server at this port, e.g. of another worktree, would serve another game than the one to be tested.
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
