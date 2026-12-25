import { memo } from 'react';

import { ChevronIcon, Like } from '../parts';
import { Control } from '../parts/Control';
import { PlayTrack } from '../player/Controls';
import type { Track } from '../player/library';
import { usePlayerPart, useThePlayer } from '../player/PlayerProvider';
import { clock, day } from '../session/words';
import { Filters } from './Filters';
import styles from './Library.module.css';
import { type Column, shown, sortedBy, useView } from './view';

/** Every track, to be found by filters and by sorting. The player has them, so that a change shows here and there at once. */
export function Library() {
  const library = usePlayerPart(({ library }) => library);
  const { view } = useView();
  const tracks = library && shown(library, view);
  return (
    <main aria-label="Library" className={styles.page}>
      {library && tracks && (
        <>
          <Filters categories={library.categories} moods={library.moods} count={tracks.length} />
          <Tracks tracks={tracks} />
        </>
      )}
    </main>
  );
}

function Tracks({ tracks }: { tracks: Track[] }) {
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
            <Row key={track.id} {...track} />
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

/**
 * There are hundreds of these. The parts of a track are given one by one, and only what a row itself needs is read of
 * the player, so that a row is drawn again only when something of its own has changed.
 */
const Row = memo(function Row({ id, name, category, mood, tempo, length, made_at, liked }: Track) {
  const player = useThePlayer();
  const isCurrent = usePlayerPart(({ track }) => track?.id === id);
  return (
    <tr aria-current={isCurrent || undefined}>
      <td>
        <PlayTrack id={id} name={name} />
      </td>
      <th scope="row">{name}</th>
      <td>{category}</td>
      <td>{mood}</td>
      <td>{tempo !== null && `${String(Math.round(tempo))} bpm`}</td>
      <td>{clock(length)}</td>
      <td>{day(made_at)}</td>
      <td>
        <Like
          size={32}
          aria-label={`Like ${name}`}
          liked={liked}
          onChange={(liked) => {
            player.setLiked(id, liked);
          }}
        />
      </td>
      <td />
    </tr>
  );
});
