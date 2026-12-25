import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Page } from '@playwright/test';

import { useTestFonts } from './fonts';

const DESIGN = join(import.meta.dirname, '../../docs/design/html');

/** A frame of the design, in the fonts of the tests. Its own come from the network, so they are not fetched. */
export async function openFrame(page: Page, name: string) {
  await page.route(/^https:/, (route) => route.abort());
  await page.goto(pathToFileURL(join(DESIGN, name)).href);
  await useTestFonts(page);
  // Where spec.md, section 3, overrules the frame: all numbers use tabular figures, and the count in
  // the selection control is a label, of weight 500, as frame 07 has it.
  await page.addStyleTag({
    content: `
      * { font-variant-numeric: tabular-nums !important }
      .g button > span:nth-child(2) { font-weight: 500 !important }
    `,
  });
}

/** A part of the page to look at. */
export interface Place {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The places at which two pictures of the page are not the same, each with the number of values that differ by more
 * than the tolerance. A value is one of the colours of a pixel, 0 to 255.
 */
export function differences(
  page: Page,
  drawn: Buffer,
  built: Buffer,
  places: Place[],
  tolerance = 2,
) {
  return page.evaluate(
    async ({ drawn, built, places, tolerance }) => {
      const pixels = async (png: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no canvas');
        context.drawImage(image, 0, 0);
        return ({ x, y, width, height }: (typeof places)[number]) =>
          context.getImageData(x, y, width, height).data;
      };
      const [one, other] = await Promise.all([pixels(drawn), pixels(built)]);
      return places.flatMap((place) => {
        const [a, b] = [one(place), other(place)];
        const isOther = (value: number, index: number) =>
          Math.abs(value - (b[index] ?? 0)) > tolerance;
        const count = a.filter(isOther).length;
        return count ? [`${place.name}: ${String(count)}`] : [];
      });
    },
    { drawn: drawn.toString('base64'), built: built.toString('base64'), places, tolerance },
  );
}

/** The colour of the page at each of these spots, as red, green and blue. */
export async function coloursAt(page: Page, spots: { x: number; y: number }[]) {
  const shot = await page.screenshot();
  return page.evaluate(
    async ({ shot, spots }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      if (!context) throw new Error('no canvas');
      context.drawImage(image, 0, 0);
      return spots.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    },
    { shot: shot.toString('base64'), spots },
  );
}
