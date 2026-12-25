import { useState } from 'react';

import { Button, TickIcon } from '../parts';
import { leaveSummary, type Session, type SessionTrack } from '../session/api';
import { useSession } from '../session/useSession';
import { clock, dollars, timeOfDay, tracks } from '../session/words';
import styles from './Make.module.css';
import { stepsShown } from './steps';

/** The session as the server last told it: its steps, its clock and cost, and its tracks. */
export function Running({ session }: { session: Session }) {
  const released = session.state === 'released';
  const made = session.tracks.filter((track) => track.state === 'made').length;
  return (
    <>
      <section className={styles.steps}>
        <h1 id="steps">Session</h1>
        <ol aria-labelledby="steps">
          {stepsShown(session).map(({ name, words, state, seconds }) => (
            <li key={name} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
              <span aria-hidden="true" className={styles.sign}>
                {state === 'done' && <TickIcon size={10} />}
              </span>
              <span className={styles.words}>{words}</span>
              <span className={styles.seconds}>{seconds === null ? '' : clock(seconds)}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className={styles.session}>
        <div className={styles.figures}>
          <div>
            <div className={styles.big}>{clock(session.clock)}</div>
            <div className={styles.under}>{released ? 'ran for' : 'session clock'}</div>
          </div>
          <div>
            <div>
              <span className={styles.big}>{dollars(session.cost)}</span>{' '}
              <span className={styles.limit}>of {dollars(session.limit)}</span>
            </div>
            <div className={styles.under}>{costNote(session)}</div>
          </div>
        </div>

        {session.over && <Summary session={session} made={made} />}

        <section>
          <header className={styles.over}>
            <h2 id="tracks">Tracks</h2>
            <span>
              {made} of {session.tracks.length} landed
            </span>
          </header>
          <ol aria-labelledby="tracks" className={styles.tracks}>
            {session.tracks.map((track) => (
              <TrackRow key={track.number} track={track} place={placeOf(track, session.tracks)} />
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}

function costNote({ state, price }: Session): string {
  if (price === null) return 'nothing charged';
  return state === 'released' ? 'final' : `so far, at ${dollars(price)} an hour`;
}

function Summary({ session, made }: { session: Session; made: number }) {
  const { read } = useSession();
  const [failed, setFailed] = useState(false);
  const leave = async () => {
    try {
      await leaveSummary(session);
      await read();
    } catch {
      setFailed(true);
    }
  };
  const cost = `${tracks(made)} made in ${clock(session.clock)} for ${dollars(session.cost)}.`;
  const release = session.released_at && ` GPU released at ${timeOfDay(session.released_at)}.`;
  return (
    <section aria-label="Summary" className={styles.card}>
      <p>
        {cost}
        {release}
      </p>
      {session.why && <p role="alert">{session.why}</p>}
      {failed && <p role="alert">The server did not answer.</p>}
      <div>
        <Button kind="secondary" onClick={() => void leave()}>
          Make more
        </Button>
      </div>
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

function TrackRow({ track, place }: { track: SessionTrack; place: string }) {
  const preset = track.preset ?? 'New prompt';
  const cell = `${track.category} · ${track.mood}`;
  return (
    <li data-state={track.state}>
      <span className={styles.number}>{track.number}</span>
      <span className={styles.track}>
        <span>{track.name ?? `${preset} · ${place}`}</span>
        <span>{track.name ? `${preset} · ${cell}` : cell}</span>
      </span>
      <span className={styles.state}>{track.state === 'made' ? 'new' : track.state}</span>
    </li>
  );
}
