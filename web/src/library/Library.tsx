import { memo, useMemo, useState } from 'react';

import { ChevronIcon } from '../parts';
import { Control } from '../parts/Control';
import type { Library as Known, Track } from '../player/library';
import { Away, NoTracksYet } from '../player/NoLibrary';
import { usePlayerPart } from '../player/PlayerProvider';
import { Filters } from './Filters';
import styles from './Library.module.css';
import { Removed } from './Removed';
import { Row, type RowProps } from './Row';
import { useRows } from './useRows';
import { useRowFocus } from './useRowFocus';
import { type Column, shown, sortedBy, useView } from './view';

/** Before the library is there. */
const NOTHING: Pick<Known, 'categories' | 'moods' | 'tracks'> = {
  categories: [],
  moods: [],
  tracks: [],
};

/** Every track, to be found by filters and by sorting. The player has them, so that a change shows here and there at once. */
export function Library() {
  const library = usePlayerPart(({ library }) => library);
  const { view } = useView();
  const [named, setNamed] = useState<ReadonlySet<string>>(new Set());
  const focus = useRowFocus();
  const { categories, moods, tracks: all } = library ?? NOTHING;
  const tracks = useMemo(
    () => shown({ tracks: all, categories, moods }, view, named),
    [all, categories, moods, view, named],
  );
  return (
    <main aria-label="Library" className={styles.page} {...focus}>
      <title>Library – Syntone</title>
      <Away />
      {library && all.length === 0 ? (
        <div className={styles.empty}>
          <NoTracksYet />
        </div>
      ) : (
        <h1 tabIndex={-1} className={styles.title}>
          Library
        </h1>
      )}
      {all.length > 0 && (
        <>
          <Filters categories={categories} moods={moods} count={tracks.length} />
          <Tracks tracks={tracks} categories={categories} moods={moods} onNaming={setNamed} />
          {tracks.length === 0 && <p className={styles.nothing}>Nothing matches</p>}
        </>
      )}
      {library && <Removed tracks={library.not_for_me} />}
    </main>
  );
}

/** By itself, for a library may change in something that no row shows. */
const Tracks = memo(function Tracks({
  tracks,
  categories,
  moods,
  onNaming,
}: Pick<Known, 'categories' | 'moods'> & { tracks: Track[] } & Pick<RowProps, 'onNaming'>) {
  const names = useMemo(() => categories.map(({ name }) => name), [categories]);
  const current = usePlayerPart(({ track }) => track?.id);
  const notSaved = usePlayerPart(({ notSaved }) => notSaved);
  const cannotPlay = usePlayerPart(({ cannotPlay }) => cannotPlay);
  const { isNear, isWritten, anew, turn, body } = useRows(tracks);
  return (
    <div className={styles.wide}>
      <table aria-label="Tracks" className={styles.tracks}>
        <thead>
          <tr>
            <td />
            <Heading column="name" onSort={anew}>
              Name
            </Heading>
            <Heading column="category" onSort={anew}>
              Category
            </Heading>
            <Heading column="mood" onSort={anew}>
              Mood
            </Heading>
            <Heading column="tempo" onSort={anew}>
              Tempo
            </Heading>
            <Heading column="length" onSort={anew}>
              Length
            </Heading>
            <Heading column="made_at" onSort={anew}>
              Made
            </Heading>
            <Heading column="liked" onSort={anew}>
              Liked
            </Heading>
            <td />
          </tr>
        </thead>
        <tbody key={turn} {...body}>
          {tracks.map((track, i) =>
            isWritten(i) ? (
              <Row
                key={track.id}
                {...track}
                isNear={isNear(i)}
                isCurrent={track.id === current}
                isNotSaved={notSaved.has(track.id)}
                isSilent={cannotPlay.has(track.id)}
                categories={names}
                moods={moods}
                onNaming={onNaming}
              />
            ) : (
              <tr key={track.id} className={styles.blank} />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
});

/** A click sorts by this column, a second one turns the order. */
function Heading({
  column,
  onSort,
  children,
}: {
  column: Column;
  onSort: () => void;
  children: string;
}) {
  const { view, change } = useView();
  const order = view.by === column ? view.order : undefined;
  return (
    <th scope="col" aria-sort={order}>
      <Control
        className={styles.heading}
        onClick={() => {
          change((view) => sortedBy(view, column));
          onSort();
        }}
      >
        {children}
        {order && <ChevronIcon size={10} />}
      </Control>
    </th>
  );
}
