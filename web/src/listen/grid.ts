import type { Library } from '../player/library';
import { countOf, isSame, type Selection } from '../player/selection';

/** One choice of the picker. Without a track it cannot be chosen. */
export interface Cell {
  selection: Selection;
  count: number;
}

/** The picker's rows: Favourites alone, then any and each category, each with any and each mood. */
export function gridOf({
  categories,
  moods,
  tracks,
}: Pick<Library, 'categories' | 'moods' | 'tracks'>): Cell[][] {
  const cell = (selection: Selection) => ({ selection, count: countOf(tracks, selection) });
  return [
    [cell({ favourites: true, category: null, mood: null })],
    ...[null, ...categories.map(({ name }) => name)].map((category) =>
      [null, ...moods].map((mood) => cell({ favourites: false, category, mood })),
    ),
  ];
}

const STEPS = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 };
export type Arrow = keyof typeof STEPS;
export const isArrow = (key: string): key is Arrow => key in STEPS;

/** The next cell that way which can be chosen, or the same one when there is none. */
export function step(grid: Cell[][], from: Cell, key: Arrow): Cell {
  const row = grid.findIndex((cells) => cells.includes(from));
  const column = grid[row]?.indexOf(from) ?? 0;
  const isAcross = key === 'ArrowLeft' || key === 'ArrowRight';
  // Favourites is as wide as all columns.
  const line = isAcross ? (grid[row] ?? []) : grid.map((cells) => cells[column] ?? cells[0]);
  const at = isAcross ? column : row;
  const way = STEPS[key] < 0 ? line.slice(0, at).reverse() : line.slice(at + 1);
  return way.find((cell) => cell && cell.count > 0) ?? from;
}

/** The current one, or the first that can be chosen. */
export function startOf(grid: Cell[][], selection: Selection): Cell | undefined {
  const able = grid.flat().filter(({ count }) => count > 0);
  return able.find((cell) => isSame(cell.selection, selection)) ?? able[0];
}
