import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'browser',
  outputDir: 'test-results',
  reporter: 'list',
  forbidOnly: true,
  fullyParallel: true,
  use: {
    channel: 'chrome', // the installed one; none is downloaded
    viewport: { width: 1360, height: 1040 }, // the design's frames
    // Text in grey on every machine. With coloured edges, which some machines ask for, Chrome draws the same text
    // another way on a see-through layer than on a solid one, and no picture of the app is that of its frame.
    launchOptions: { args: ['--disable-lcd-text'] },
  },
});
