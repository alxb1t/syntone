import { PlayTrack } from '../player/Controls';
import { usePlayerPart } from '../player/PlayerProvider';
import type { Session, SessionTrack } from '../session/api';
import { Bar } from './Bar';
import styles from './Make.module.css';
import { progress } from './steps';

/** A row for each track of the batch, and where it is. */
export function Tracks({ session }: { session: Session }) {
  const { tracks } = session;
  const landed = tracks.filter(({ state }) => state === 'made').length;
  return (
    <section>
      <header className={styles.over}>
        <h2 id="tracks">Tracks</h2>
        <span>{`${String(landed)} of ${String(tracks.length)} landed`}</span>
      </header>
      <ol aria-labelledby="tracks" className={styles.tracks}>
        {tracks.map((track) => (
          <Row
            key={track.number}
            track={track}
            place={placeOf(track, tracks)}
            share={track.state === 'making' ? progress(session) : null}
          />
        ))}
      </ol>
    </section>
  );
}

/** `2 of 3`: which one it is of those with the same prompt. */
function placeOf(track: SessionTrack, all: SessionTrack[]): string {
  const same = all.filter(
    ({ preset, prompt }) => preset === track.preset && prompt === track.prompt,
  );
  return `${String(same.indexOf(track) + 1)} of ${String(same.length)}`;
}

interface RowProps {
  track: SessionTrack;
  place: string;
  /** How much of it is made. */
  share: number | null;
}

function Row({ track, place, share }: RowProps) {
  const preset = track.preset ?? 'New prompt';
  // Once the player has it, and no more when it has left the library.
  const landed = usePlayerPart(({ library }) =>
    library?.tracks.find(({ id }) => id === track.track),
  );
  const cell = `${track.category} · ${track.mood}`;
  // One that was made has its name for as long as it is not deleted.
  const state = track.state === 'made' && track.name === null ? 'deleted' : track.state;
  return (
    <li data-state={state} data-new={track.is_new}>
      <span className={styles.number}>{track.number}</span>
      <span className={styles.track}>
        <span>{track.name ?? `${preset} · ${place}`}</span>
        <span>{track.name ? `${preset} · ${cell}` : cell}</span>
      </span>
      {share !== null && (
        <Bar
          share={share}
          label={`Making, about ${String(Math.round(share * 100))}% done`}
          className={styles.progress}
        />
      )}
      <span className={styles.state}>{track.is_new ? 'new' : state}</span>
      {landed && <PlayTrack id={landed.id} name={landed.name} />}
    </li>
  );
}
