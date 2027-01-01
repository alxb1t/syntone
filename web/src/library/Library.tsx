import { useMemo, useState } from 'react';

import { ChevronIcon } from '../parts';
import { Control } from '../parts/Control';
import unseen from '../parts/unseen.module.css';
import type { Library as Known, Track } from '../player/library';
import { Away, NoTracksYet } from '../player/NoLibrary';
import { usePlayerPart } from '../player/PlayerProvider';
import { Filters } from './Filters';
import styles from './Library.module.css';
import { Removed } from './Removed';
import { Row, type RowProps } from './Row';
import { useRowFocus } from './useRowFocus';
import { type Column, shown, sortedBy, useView } from './view';

/** Every track, to be found by filters and by sorting. The player has them, so that a change shows here and there at once. */
export function Library() {
  const library = usePlayerPart(({ library }) => library);
  const { view } = useView();
  const [named, setNamed] = useState<ReadonlySet<string>>(new Set());
  const focus = useRowFocus();
  const tracks = library && shown(library, view, named);
  return (
    <main aria-label="Library" className={styles.page} {...focus}>
      <title>Library – Syntone</title>
      <Away />
      {library?.tracks.length === 0 ? (
        <div className={styles.empty}>
          <NoTracksYet />
        </div>
      ) : (
        <h1 tabIndex={-1} className={unseen.unseen}>
          Library
        </h1>
      )}
      {library && library.tracks.length > 0 && tracks && (
        <>
          <Filters categories={library.categories} moods={library.moods} count={tracks.length} />
          <Tracks
            tracks={tracks}
            categories={library.categories}
            moods={library.moods}
            onNaming={setNamed}
          />
          {tracks.length === 0 && <p className={styles.nothing}>Nothing matches</p>}
        </>
      )}
      {library && <Removed tracks={library.not_for_me} />}
    </main>
  );
}

function Tracks({
  tracks,
  categories,
  moods,
  onNaming,
}: Pick<Known, 'categories' | 'moods'> & { tracks: Track[] } & Pick<RowProps, 'onNaming'>) {
  const names = useMemo(() => categories.map(({ name }) => name), [categories]);
  return (
    <div className={styles.wide}>
      <table aria-label="Tracks" className={styles.tracks}>
        <thead>
          <tr>
            <td />
            <Heading column="name">Name</Heading>
            <Heading column="category">Category</Heading>
            <Heading column="mood">Mood</Heading>
            <Heading column="tempo">Tempo</Heading>
            <Heading column="length">Length</Heading>
            <Heading column="made_at">Made</Heading>
            <Heading column="liked">Liked</Heading>
            <td />
          </tr>
        </thead>
        <tbody>
          {tracks.map((track) => (
            <Row key={track.id} {...track} categories={names} moods={moods} onNaming={onNaming} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A click sorts by this column, a second one turns the order. */
function Heading({ column, children }: { column: Column; children: string }) {
  const { view, change } = useView();
  const order = view.by === column ? view.order : undefined;
  return (
    <th scope="col" aria-sort={order}>
      <Control
        className={styles.heading}
        onClick={() => {
          change((view) => sortedBy(view, column));
        }}
      >
        {children}
        {order && <ChevronIcon size={10} />}
      </Control>
    </th>
  );
}
