import { Place, Pulse, Transport, Verdicts, VolumeSlider } from './Controls';
import { Notice } from './Notice';
import styles from './PlayerBar.module.css';
import { usePlayer } from './PlayerProvider';
import { whyNothing } from './selection';

/** The player at the bottom of the places that are not Listen. */
export function PlayerBar() {
  const { library, track, isAudition } = usePlayer();
  const kind = track && [isAudition && 'Audition', track.category, track.mood].filter(Boolean);
  if (!library) return null;
  return (
    <div ref={tellHeight} className={styles.foot}>
      <Notice className={styles.notice} />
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
    </div>
  );
}

/**
 * For what has to stay above the player. Not a rule of the style sheet with `:has`: by that Play and Pause would wait
 * for the style of all rows of Library.
 */
function tellHeight(foot: HTMLElement | null) {
  if (!foot) return;
  const { style } = document.documentElement;
  const observer = new ResizeObserver(() => {
    style.setProperty('--player', `${String(foot.offsetHeight)}px`);
  });
  observer.observe(foot);
  return () => {
    observer.disconnect();
  };
}
