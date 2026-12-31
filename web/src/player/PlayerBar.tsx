import { Place, Pulse, Transport, Verdicts, VolumeSlider } from './Controls';
import styles from './PlayerBar.module.css';
import { usePlayer } from './PlayerProvider';
import { whyNothing } from './selection';

/** The player at the bottom of the places that are not Listen. */
export function PlayerBar() {
  const { library, track, isAudition } = usePlayer();
  const kind = track && [isAudition && 'Audition', track.category, track.mood].filter(Boolean);
  if (!library) return null;
  return (
    <footer aria-label="Player" className={styles.bar}>
      <div className={styles.transport}>
        <Transport small />
      </div>
      <div className={styles.track}>
        <div className={styles.name}>{track ? track.name : whyNothing(library)}</div>
        {kind && <div className={styles.kind}>{kind.join(' · ')}</div>}
      </div>
      {/* An audition has its own, larger, on its page. */}
      {!isAudition && <Place className={styles.place} />}
      <div className={styles.verdicts}>
        <Verdicts small />
      </div>
      <Pulse className={styles.pulse} />
      <VolumeSlider className={styles.volume} />
    </footer>
  );
}
