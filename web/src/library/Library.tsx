import { Like } from '../parts';
import { PlayTrack } from '../player/Controls';
import type { Track } from '../player/library';
import { usePlayer } from '../player/PlayerProvider';
import { clock, day } from '../session/words';
import styles from './Library.module.css';

/** Every track, the newest first. The player has them, so that a change shows here and there at once. */
export function Library() {
  const { library } = usePlayer();
  return (
    <main aria-label="Library" className={styles.page}>
      {library && <Tracks tracks={library.tracks} />}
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
            <th scope="col">Name</th>
            <th scope="col">Category</th>
            <th scope="col">Mood</th>
            <th scope="col">Tempo</th>
            <th scope="col">Length</th>
            <th scope="col">Made</th>
            <th scope="col">Liked</th>
            <td />
          </tr>
        </thead>
        <tbody>
          {tracks.map((track) => (
            <Row key={track.id} track={track} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ track }: { track: Track }) {
  const { player, track: current } = usePlayer();
  const { id, name, category, mood, tempo, length, made_at, liked } = track;
  return (
    <tr aria-current={id === current?.id || undefined}>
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
}
