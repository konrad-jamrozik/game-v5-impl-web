import { availableParallelism } from 'node:os';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  // Every test has a browser context of its own, so they run side by side, eight at once on the laptop of the Game
  // designer, with 32 processors: all of them then take a minute, and the Game designer can go on working.
  fullyParallel: true,
  workers: Math.max(1, Math.floor(availableParallelism() / 4)),
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5176',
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
    command: 'npm run web:build && npm run web:preview -- --host 127.0.0.1',
    url: 'http://127.0.0.1:5176',
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
