import { useState } from 'react';

import { Background } from '../background/Background';
import { classes } from '../parts/classes';
import { Place, Pulse, Transport, Verdicts, VolumeSlider } from '../player/Controls';
import { Away } from '../player/NoLibrary';
import { Notice } from '../player/Notice';
import { usePlayed, usePlayer } from '../player/PlayerProvider';
import { clockFace } from '../player/sitting';
import { useKeptFocus } from '../shell/useKeptFocus';
import styles from './Listen.module.css';
import { NoTrack } from './NoTrack';
import { Picker } from './Picker';
import { TrackName } from './TrackName';

export function Listen() {
  const { library, track, fade, playing } = usePlayer();
  const [picking, setPicking] = useState(false);
  const kept = useKeptFocus();
  const category = library?.categories.find(({ name }) => name === track?.category);
  return (
    <main aria-label="Listen" data-surface="glass" className={styles.page} {...kept}>
      <title>Listen – Syntone</title>
      <Away />
      {library && (
        <Background
          id={track?.id}
          hue={category?.hue ?? 0}
          playing={playing || !track}
          dark={picking}
        />
      )}
      {library && (
        <div className={classes(styles.player, picking && styles.picking)}>
          <div className={styles.columns}>
            <div className={styles.sitting}>
              <Picker library={library} open={picking} onOpen={setPicking} />
              <Notice className={styles.notice} />
              <SessionClock />
            </div>
            <div className={styles.track}>
              {track ? (
                <>
                  <TrackName track={track} fade={fade} />
                  <Pulse className={styles.pulse} />
                  <div className={styles.verdicts}>
                    <Verdicts />
                  </div>
                </>
              ) : (
                <NoTrack library={library} />
              )}
            </div>
          </div>
          <div className={styles.controls}>
            <Place className={styles.place} />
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
  const { library, playing } = usePlayer();
  const played = usePlayed();
  // In an empty library nothing was paused.
  const isPaused = !playing && library?.tracks.length !== 0;
  return (
    <div className={classes(styles.clock, !playing && styles.paused)}>
      <div role="timer" aria-label="Session clock">
        {clockFace(played)}
      </div>
      <div className={styles.caption}>{isPaused ? 'paused' : 'this sitting'}</div>
    </div>
  );
}
