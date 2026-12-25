import { Link } from 'react-router';

import { Button, PlayIcon } from '../parts';
import type { Library } from '../player/library';
import { usePlayer } from '../player/PlayerProvider';
import { countOf, instead, labelOf, whyNothing } from '../player/selection';
import { inWords } from './Picker';
import styles from './NoTrack.module.css';

/** Stands in the track's place when there is none: with what else to play, or in an empty library where to make some. */
export function NoTrack({ library }: { library: Library }) {
  const { player } = usePlayer();
  return (
    <div className={styles.place}>
      <h1 className={styles.title}>{whyNothing(library)}</h1>
      {library.tracks.length === 0 ? (
        <p className={styles.line}>
          Tracks are made in <Link to="/make">Make</Link>.
        </p>
      ) : (
        <>
          <div className={styles.word}>Nearest with tracks</div>
          <div data-surface="solid" className={styles.offers}>
            {instead(library).map((selection, i) => (
              <Button
                key={labelOf(selection)}
                kind={i === 0 ? 'primary' : 'secondary'}
                className={i === 0 ? styles.nearest : styles.wider}
                onClick={() => {
                  player.choose(selection);
                  player.play();
                }}
              >
                <PlayIcon size={16} />
                <span>{labelOf(selection)}</span>{' '}
                <span>{inWords(countOf(library.tracks, selection))}</span>
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
