import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

import {
  Button,
  Chip,
  HeartIcon,
  KeyCap,
  NewTag,
  NotForMeIcon,
  Play,
  ScrubBar,
  TickIcon,
} from '../parts';
import { Control } from '../parts/Control';
import { useIsAskedAfter } from '../player/Notice';
import { usePlayer } from '../player/PlayerProvider';
import { useSession } from '../session/useSession';
import { clock, COST_NOT_KNOWN, dollars, timeOfDay, tracks as countOf } from '../session/words';
import { useKeptFocus } from '../shell/useKeptFocus';
import styles from './Audition.module.css';
import type { AuditionNews } from './api';
import { type AuditionTrack, currentOf, heardOf, toNextNew, type Verdict } from './rule';
import { useAudition, useAuditionPlace, useHearing } from './AuditionProvider';
import { useAuditionKeys } from './keys';

/** The new tracks, judged one after another: spec.md, section 6.4. */
export function Audition() {
  const { judging, audition, session, isThere, unread, trouble } = useAudition();
  const { library, judged } = usePlayer();
  const { isPlaying, toggle } = useHearing();
  const kept = useKeptFocus();
  useAuditionKeys(judging, toggle);

  // Before the next page is on screen: that has to show the music again.
  useLayoutEffect(() => {
    judging.open();
    return judging.close;
  }, [judging]);

  // The player reads the library again when there is another track, and when the page is seen again.
  useEffect(() => {
    judging.readAgain();
  }, [judging, library, judged]);

  const { tracks } = audition;
  return (
    <main aria-label="Audition" className={styles.page} {...kept}>
      <title>Audition – Syntone</title>
      <header className={styles.header}>
        <h1 tabIndex={-1}>Audition</h1>
        {tracks.length > 0 && (
          <span>{`${String(heardOf(audition))} of ${String(tracks.length)} heard`}</span>
        )}
        {session && <span className={styles.session}>{factsOf(session)}</span>}
      </header>
      {unread && (
        <p role="alert">
          {unread} {isThere && 'This is what it said last.'}
        </p>
      )}
      {tracks.length > 0 && (
        <div role="group" aria-label="Tracks" className={styles.cards}>
          {tracks.map((track) => (
            <Card
              key={track.id}
              track={track}
              isCurrent={track.id === audition.current}
              isPlaying={isPlaying && track.id === audition.current}
              onChoose={judging.goTo}
            />
          ))}
        </div>
      )}
      {isThere && <Current />}
      {trouble && <p role="alert">{trouble}</p>}
    </main>
  );
}

/** What the summary would have said, when all of the batch was made. */
function factsOf({ made, clock: ran, cost, released_at }: NonNullable<AuditionNews['session']>) {
  const price = cost === null ? `, ${COST_NOT_KNOWN}` : ` for ${dollars(cost)}`;
  const released = released_at === null ? '' : ` GPU released at ${timeOfDay(released_at)}.`;
  return `${countOf(made)} made in ${clock(ran)}${price}.${released}`;
}

interface CardProps {
  track: AuditionTrack;
  isCurrent: boolean;
  isPlaying: boolean;
  onChoose: (id: string) => void;
}

function Card({ track, isCurrent, isPlaying, onChoose }: CardProps) {
  const { id, name, category, mood, tempo, length, verdict } = track;
  const card = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isCurrent) card.current?.scrollIntoView({ block: 'nearest' });
  }, [isCurrent]);
  return (
    <Control
      ref={card}
      aria-current={isCurrent}
      data-verdict={verdict}
      className={styles.card}
      onClick={() => {
        onChoose(id);
      }}
    >
      <span className={styles.name}>{name}</span>
      <span className={styles.fact}>{`${category} · ${mood}`}</span>
      <span className={styles.fact}>
        {[tempo !== null && bpm(tempo), clock(length)].filter(Boolean).join(' · ')}
      </span>
      <span className={styles.verdict}>
        {VERDICTS[verdict]}
        {verdict !== 'new' && verdict}
        {isPlaying && <span className={styles.playing}>playing</span>}
      </span>
    </Control>
  );
}

const VERDICTS: Record<Verdict, ReactNode> = {
  new: <NewTag />,
  liked: <HeartIcon size={14} filled />,
  kept: <TickIcon size={14} />,
  'not for me': <NotForMeIcon size={14} />,
};

const BUTTONS = [
  { verdict: 'liked', keyCap: 'L', Icon: HeartIcon, words: 'Like' },
  { verdict: 'kept', keyCap: 'K', Icon: TickIcon, words: 'Keep' },
  { verdict: 'not for me', keyCap: 'X', Icon: NotForMeIcon, words: 'Not for me' },
] as const;

const bpm = (tempo: number) => `${String(Math.round(tempo))} bpm`;

/** The current track, and all that can be said of it. Its buttons stay when there is none, so that none loses the focus. */
function Current() {
  const { judging, audition } = useAudition();
  const { isAudition } = usePlayer();
  const { isPlaying, toggle } = useHearing();
  const navigate = useNavigate();
  const track = currentOf(audition);
  const isDone = heardOf(audition) === audition.tracks.length;
  const isAlone = toNextNew(audition).current === audition.current;
  return (
    <section aria-label="Now auditioning" className={styles.current}>
      <div className={styles.top}>
        <Play playing={isPlaying} aria-disabled={!track} onClick={toggle} />
        <div aria-live="polite" className={styles.track}>
          <h2>{track ? track.name : 'No track is new'}</h2>
          {track && (
            <div className={styles.chips}>
              <Chip>{track.category}</Chip>
              <Chip>{track.mood}</Chip>
              {track.tempo !== null && <Chip>{bpm(track.tempo)}</Chip>}
              {track.preset && (
                <Chip>{`from ${track.preset}${track.edited ? ', edited' : ''}`}</Chip>
              )}
            </div>
          )}
        </div>
        {track && <Position track={track} />}
        {isDone && (
          <Button kind="primary" onClick={() => void navigate('/make')}>
            Make more
          </Button>
        )}
      </div>
      <div className={styles.buttons}>
        {BUTTONS.map(({ verdict, keyCap, Icon, words }) => (
          <Large
            key={verdict}
            keyCap={keyCap}
            icon={<Icon size={20} />}
            isIdle={!track}
            onPress={() => {
              judging.judge(verdict);
            }}
          >
            {words}
          </Large>
        ))}
        <span className={styles.space} />
        <Large keyCap="Z" isQuiet isIdle={!audition.given.length} onPress={judging.takeBack}>
          Undo
        </Large>
        <Large
          keyCap="N"
          isQuiet
          isIdle={!track || (isAlone && isAudition)}
          onPress={judging.toNextNew}
        >
          Next new
        </Large>
      </div>
      {!isDone && <p>A verdict moves on to the next new track, which starts 45 seconds in.</p>}
      {track && <WhyStopped track={track} />}
    </section>
  );
}

/** While its track cannot be played. The player's notice leaves that to this page. */
function WhyStopped({ track: { name } }: { track: AuditionTrack }) {
  const { unread } = useAudition();
  const { isAudition, isBroken, isByServer } = usePlayer();
  const isAsked = useIsAskedAfter(isBroken);
  const { trouble } = useSession();
  if (!isAudition || !isBroken || (isByServer && !isAsked)) return null;
  if (!isByServer || !trouble) return <p role="alert">{name} cannot be played.</p>;
  return unread ? null : <p role="alert">{trouble}</p>; // the page has said already why it could not be read
}

/** By itself, so that each second draws nothing else. */
function Position({ track: { id, name, length } }: { track: AuditionTrack }) {
  const { judging } = useAudition();
  const place = useAuditionPlace();
  return (
    <ScrubBar
      track={id}
      name={name}
      place={place}
      length={length}
      onSeek={judging.seek}
      className={styles.position}
    />
  );
}

interface LargeProps {
  keyCap: string;
  icon?: ReactNode;
  /** It judges nothing. */
  isQuiet?: boolean;
  /** There is nothing that it could do. It keeps the focus: a disabled one would lose it. */
  isIdle: boolean;
  onPress: () => void;
  children: string;
}

/** A large button, with the key that does the same. */
function Large({ keyCap, icon, isQuiet = false, isIdle, onPress, children }: LargeProps) {
  return (
    <Control aria-disabled={isIdle} data-quiet={isQuiet} className={styles.large} onClick={onPress}>
      {icon} <span>{children}</span> <KeyCap>{keyCap}</KeyCap>
    </Control>
  );
}
