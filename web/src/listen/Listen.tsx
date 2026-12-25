import { Background } from '../background/Background';
import { Chip, SelectionControl } from '../parts';
import { classes } from '../parts/classes';
import { Pulse, Transport, Verdicts, VolumeSlider } from '../player/Controls';
import { usePlayed, usePlayer } from '../player/PlayerProvider';
import { chosen, labelOf } from '../player/selection';
import { clockFace } from '../player/sitting';
import styles from './Listen.module.css';

export function Listen() {
  const { library, track, playing } = usePlayer();
  const count = library && chosen(library).length;
  const category = library?.categories.find(({ name }) => name === track?.category);
  return (
    <main aria-label="Listen" data-surface="glass" className={styles.page}>
      {library && <Background id={track?.id} hue={category?.hue ?? 0} playing={playing} />}
      {library && (
        <div className={styles.player}>
          <div className={styles.columns}>
            <div className={styles.sitting}>
              <SelectionControl
                label={labelOf(library.selection)}
                count={`${String(count)} ${count === 1 ? 'track' : 'tracks'}`}
                open={false}
                className={styles.selection}
              />
              <SessionClock />
            </div>
            <div className={styles.track}>
              <h1>{track?.name}</h1>
              <div className={styles.chips}>
                {track && (
                  <>
                    <Chip>{track.category}</Chip>
                    <Chip>{track.mood}</Chip>
                  </>
                )}
              </div>
              <Pulse className={styles.pulse} />
              <div className={styles.verdicts}>
                <Verdicts />
              </div>
            </div>
          </div>
          <div className={styles.controls}>
            <div className={styles.transport}>
              <Transport />
            </div>
            <VolumeSlider className={styles.volume} />
          </div>
        </div>
      )}
    </main>
  );
}

/** By itself, so that each second draws nothing else. */
function SessionClock() {
  const { playing } = usePlayer();
  const played = usePlayed();
  return (
    <div className={classes(styles.clock, !playing && styles.paused)}>
      <div role="timer" aria-label="Session clock">
        {clockFace(played)}
      </div>
      <div className={styles.caption}>{playing ? 'this sitting' : 'paused'}</div>
    </div>
  );
}
