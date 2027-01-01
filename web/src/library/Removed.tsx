import { useState } from 'react';

import { Button, ChevronIcon, useTwoSteps } from '../parts';
import { Control } from '../parts/Control';
import type { RemovedTrack } from '../player/library';
import { useThePlayer } from '../player/PlayerProvider';
import { day } from '../session/words';
import styles from './Library.module.css';

/** Those that are not for me, the last removed first: closed under the table, and not there while there are none. */
export function Removed({ tracks }: { tracks: RemovedTrack[] }) {
  const [isOpen, setIsOpen] = useState(false);
  if (tracks.length === 0) return null;
  return (
    <section className={styles.removed}>
      <Control
        className={styles.disclosure}
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        <ChevronIcon size={14} />
        <span>Not for me</span>
        <span>{tracks.length}</span>
      </Control>
      {isOpen && (
        <div className={styles.wide}>
          <table aria-label="Not for me" className={styles.list}>
            <tbody>
              {tracks.map((track) => (
                <Row key={track.id} track={track} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Row({ track: { id, name, category, mood, removed_at } }: { track: RemovedTrack }) {
  const player = useThePlayer();
  const [failed, setFailed] = useState<string | null>(null);
  const tell = async (isDone: Promise<boolean>, otherwise: string) => {
    setFailed(null);
    if (!(await isDone)) setFailed(otherwise);
  };
  const { armed, button } = useTwoSteps(id, `Delete file? ${name}`, (id) => {
    void tell(player.deleteTrack(id), 'Not deleted');
  });
  const says = armed ? 'Delete file?' : 'Delete file';
  return (
    <tr>
      <th scope="row">
        <div className={styles.named}>
          <span>{name}</span>
          {failed && (
            <span role="alert" className={styles.notSaved}>
              {failed}
            </span>
          )}
        </div>
      </th>
      <td>{category}</td>
      <td>{mood}</td>
      <td>removed {day(removed_at)}</td>
      <td>
        <div className={styles.buttons}>
          <Button
            kind="small"
            {...button}
            aria-label={`${says} ${name}`}
            data-armed={armed || undefined}
            className={styles.delete}
          >
            {says}
          </Button>
          <Button
            kind="small"
            aria-label={`Bring back ${name}`}
            onClick={() => {
              void tell(player.bringBack(id), 'Not brought back');
            }}
          >
            Bring back
          </Button>
        </div>
      </td>
    </tr>
  );
}
