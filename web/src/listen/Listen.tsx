import { Next, Play, Previous, PulseControl } from '../parts';
import { usePlayer } from '../player/PlayerProvider';
import styles from './Listen.module.css';

export function Listen() {
  const { player, library, track, hasPrevious, playing, pulse } = usePlayer();
  return (
    <main aria-label="Listen">
      {library && (
        <div className={styles.player}>
          <h1>{track?.name}</h1>
          <div className={styles.pulse}>
            <span>Pulse</span>
            <PulseControl strength={pulse} onChange={player.setPulse} />
          </div>
          <div className={styles.transport}>
            <Previous disabled={!hasPrevious} onClick={player.previous} />
            <Play
              playing={playing}
              disabled={!track}
              onClick={playing ? player.pause : player.play}
            />
            <Next disabled={!track} onClick={player.next} />
          </div>
        </div>
      )}
    </main>
  );
}
