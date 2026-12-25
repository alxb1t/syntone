import { useState } from 'react';

import { Button, TickIcon } from '../parts';
import { leaveSummary, type Session, type SessionTrack, stopSession } from '../session/api';
import { usePress } from '../session/usePress';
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

        <Now session={session} made={made} />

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

/** What goes on beside the steps, and what can be done about it; in the end the summary. */
function Now({ session, made }: { session: Session; made: number }) {
  if (session.over) return <Summary session={session} made={made} />;
  if (session.state === 'released') return <p>Measuring what was copied.</p>;
  // `NotReleased` is over the page.
  if (session.state === 'unconfirmed') return null;
  if (session.ending) return <p>Releasing the GPU.</p>;
  if (session.state === 'waiting' && session.tries > 0) return <NoStock session={session} />;
  return (
    <div className={styles.stop}>
      <Stop session={session} kind="danger" words="Stop now" />
      <p>Releases the GPU. Keeps what is already made.</p>
    </div>
  );
}

function NoStock({ session }: { session: Session }) {
  const { started_at, tries } = session;
  return (
    <section aria-labelledby="no-stock" className={styles.notice} data-kind="accent">
      <h2 id="no-stock">No GPU in stock</h2>
      <p>
        Trying again every 30 seconds since {timeOfDay(started_at)}. {tries}{' '}
        {tries === 1 ? 'try' : 'tries'} so far. Nothing is rented and nothing is charged while
        waiting.
      </p>
      <Stop session={session} kind="secondary" words="Give up" />
    </section>
  );
}

interface StopProps {
  session: Session;
  kind: 'danger' | 'secondary';
  words: string;
}

function Stop({ session, kind, words }: StopProps) {
  const { state, press } = usePress(() => stopSession(session));
  return (
    <>
      <div className={styles.buttons}>
        <Button kind={kind} disabled={state === 'asking' || state === 'asked'} onClick={press}>
          {words}
        </Button>
      </div>
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
    </>
  );
}

const ENDINGS = {
  done: 'Done',
  stopped: 'Stopped',
  limit: 'The spend limit was reached',
  failed: 'Failed',
  quit: 'Syntone was quit',
  'given up': 'Given up',
};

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
  const ending = session.ending ?? 'done';
  const count = session.tracks.length;
  const broken = session.tracks.find((track) => track.state === 'failed');
  const title =
    ending === 'failed' && broken
      ? `Failed on track ${String(broken.number)} of ${String(count)}`
      : ENDINGS[ending];
  const what = made === count ? `${tracks(made)} made` : `${String(made)} of ${tracks(count)} made`;
  return (
    <section
      aria-labelledby="summary"
      className={styles.notice}
      data-kind={ending === 'failed' ? 'danger' : undefined}
    >
      <h2 id="summary">{title}</h2>
      {session.price === null ? (
        <p>{what}. Nothing was rented and nothing was charged.</p>
      ) : (
        <p>
          {what} in {clock(session.clock)} for {dollars(session.cost)}.
          {session.released_at && ` GPU released at ${timeOfDay(session.released_at)}.`}
        </p>
      )}
      {session.why && <p role="alert">{session.why}</p>}
      {failed && <p role="alert">Syntone did not answer. Press it again.</p>}
      <div className={styles.buttons}>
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
