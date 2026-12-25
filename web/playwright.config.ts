import { defineConfig } from '@playwright/test';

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
    // Text with grey edges on every machine. Where the system asks for coloured ones, Chrome draws them on the page but
    // not in a dialog, which is a layer of its own, and the same text would not be the same picture.
    launchOptions: { args: ['--disable-lcd-text'] },
  },
});
