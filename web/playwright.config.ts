import { defineConfig } from '@playwright/test';

const isMac = process.platform === 'darwin';

export default defineConfig({
  testDir: 'browser',
  outputDir: 'test-results',
  reporter: 'list',
  forbidOnly: true,
  fullyParallel: true,
  workers: '75%', // of the cores; half of them is the default, but most tests of a session only wait for it
  use: {
    channel: 'chrome', // the installed one; none is downloaded
    viewport: { width: 1360, height: 1040 }, // the design's frames
    // Text in grey on every machine. With coloured edges, which some machines ask for, Chrome draws the same text
    // another way on a see-through layer, or in a dialog, than on the page, and no picture of the app is that of its frame.
    // On a Mac the graphics card draws round edges a little differently in each place; the processor, as on Linux, does not.
    launchOptions: {
      args: ['--disable-lcd-text', ...(isMac ? ['--disable-gpu-rasterization'] : [])],
    },
  },
});
