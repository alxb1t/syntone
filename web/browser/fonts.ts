import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import { expect, type Page } from '@playwright/test';

const { resolve } = createRequire(import.meta.url);
const FILES = {
  'Inter Variable': '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'JetBrains Mono Variable':
    '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
};

/**
 * Draws a page with the font files of the dev dependencies, whatever fonts the machine has. The app
 * and the frames of the design name their fonts only as `--font` and `--mono`. Call it on each page
 * whose text is measured or compared, once the page is there.
 */
export async function useTestFonts(page: Page) {
  const families = Object.keys(FILES);
  const faces = await Promise.all(
    Object.entries(FILES).map(async ([family, file]) => {
      const data = await readFile(resolve(file), 'base64');
      return `@font-face {
        font-family: '${family}';
        font-weight: 100 900;
        src: url(data:font/woff2;base64,${data}) format('woff2');
      }`;
    }),
  );
  await page.addStyleTag({
    content: `
      ${faces.join('\n')}
      :root { --font: 'Inter Variable' !important; --mono: 'JetBrains Mono Variable' !important }
    `,
  });
  const loaded = await page.evaluate(async (families) => {
    await Promise.all(families.map((family) => document.fonts.load(`12px '${family}'`)));
    return [...document.fonts].map(
      ({ family, status }) => `${family.replaceAll(/['"]/g, '')} ${status}`,
    );
  }, families);
  // Only these: a page that fetched others would be drawn with them on some machines.
  expect(loaded).toEqual(families.map((family) => `${family} loaded`));
}
