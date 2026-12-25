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
  },
});
