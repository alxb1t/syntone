import {
  type FocusEvent,
  type PointerEvent,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

/** The height of a row, as `Library.module.css` has it. None is less. */
const ROW = 49;
/** The rows near the view change by so many, and not at each one that is scrolled past. */
const STEP = 20;
/** So many rows get their words at once, which holds the page too short to be felt. */
const AT_ONCE = 500;

/**
 * How much there is of each row of a long table. All of it, with its controls, near the view, and where the keys may lead
 * from there: the row in use, those beside it, and both ends of the table. Its words alone anywhere else, for the
 * browser's search and for a screen reader. And nothing but its height for a moment after many rows have come, so that
 * those in view come first.
 */
export function useRows(tracks: { id: string }[]) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const [view, setView] = useState(() => near(0, ROW));
  /** The row that the focus or a press was in last. */
  const [used, setUsed] = useState({ id: '', index: 0 });
  const [written, setWritten] = useState<ReadonlySet<string>>(new Set());
  const [turn, setTurn] = useState(0);

  const look = useCallback(() => {
    const body = ref.current;
    if (!body) return;
    // With larger text the rows are higher, and all the same.
    const row = Math.max(ROW, body.rows[0]?.getBoundingClientRect().height ?? 0);
    const now = near(-body.getBoundingClientRect().top, row);
    setView((view) => (view.from === now.from && view.to === now.to ? view : now));
  }, []);
  // After each draw, as what is above this table may have another height now, and no scroll tells of that: the list not
  // for me is drawn with each change of the tracks above it.
  useLayoutEffect(look);
  useLayoutEffect(() => {
    const lookAtOnce = () => {
      flushSync(look); // in the same picture
    };
    window.addEventListener('scroll', lookAtOnce, { passive: true });
    window.addEventListener('resize', lookAtOnce);
    return () => {
      window.removeEventListener('scroll', lookAtOnce);
      window.removeEventListener('resize', lookAtOnce);
    };
  }, [look]);

  const last = tracks.length - 1;
  const index = tracks.findIndex(({ id }) => id === used.id);
  if (index >= 0 && index !== used.index) setUsed({ ...used, index });
  /** When the row in use has left, it is the one in its place, which is to get the focus. */
  const inUse = index >= 0 ? index : Math.min(used.index, last);
  const isNear = (i: number) =>
    i === 0 || i === last || (i >= view.from && i < view.to) || Math.abs(i - inUse) <= 1;

  useEffect(() => {
    let room = AT_ONCE;
    const next = tracks.filter(({ id }, i) => written.has(id) || isNear(i) || room-- > 0);
    if (next.length === written.size && next.every(({ id }) => written.has(id))) return;
    startTransition(() => {
      setWritten(new Set(next.map(({ id }) => id)));
    });
  });

  const onUse = ({ target }: FocusEvent | PointerEvent) => {
    const index = (target as Element).closest('tr')?.sectionRowIndex ?? -1;
    const track = tracks[index];
    if (track && track.id !== used.id) setUsed({ id: track.id, index });
  };

  return {
    isNear,
    isWritten: (i: number) => isNear(i) || written.has(tracks[i]?.id ?? ''),
    /**
     * For when all rows get another place: to begin anew takes half as long as to move each of them. But not under
     * somebody's hands.
     */
    anew: () => {
      if (ref.current?.querySelector(':focus, form')) return;
      setTurn(turn + 1);
      setWritten(new Set());
    },
    turn,
    body: { ref, onFocus: onUse, onPointerDown: onUse },
  };
}

/**
 * The rows around the view, with two views more above and below, when so many pixels of the table are above it. With only
 * one, rows that have no controls come near enough for the browser to draw them, and scrolling costs it twice as much.
 * `row` is the height of each.
 */
function near(above: number, row: number) {
  const { innerHeight } = window;
  const step = row * STEP;
  return {
    from: Math.floor((above - 2 * innerHeight) / step) * STEP,
    to: Math.ceil((above + 3 * innerHeight) / step) * STEP,
  };
}
