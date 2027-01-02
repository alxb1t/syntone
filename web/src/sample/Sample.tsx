import { type ReactNode, useState } from 'react';

import { MOST_TRACKS } from '../make/numbers';
import {
  Button,
  Chip,
  Count,
  Field,
  FilterChip,
  KeyCap,
  Like,
  NewTag,
  Next,
  NotForMe,
  Play,
  Previous,
  PulseControl,
  type PulseStrength,
  ScrubBar,
  SelectionControl,
  SessionPill,
  Volume,
} from '../parts';
import { classes } from '../parts/classes';
import { PulseStep, PulseSteps } from '../parts/PulseControl';
import { NotForMeButton } from '../parts/verdicts';
import styles from './Sample.module.css';

/** Holds a part in a state that otherwise needs a hand on it, or disables it. */
type State = Record<string, unknown> & { 'data-show'?: string; disabled?: boolean };

const STATES: [name: string, state: State][] = [
  ['Rest', {}],
  ['Hover', { 'data-show': 'hover' }],
  ['Pressed', { 'data-show': 'pressed' }],
  ['Focused', { 'data-show': 'focused' }],
  ['Disabled', { disabled: true }],
];

const nothing = () => undefined;

/** Every shared part in every state, laid out as frame 16 of the design so that the two can be compared. */
export function Sample() {
  return (
    <main aria-label="The shared parts" className={styles.page}>
      <div className={styles.frame}>
        <div className={styles.head}>
          <h1>Component</h1>
          {[...STATES.map(([name]) => name), 'On'].map((name) => (
            <h2 key={name}>{name}</h2>
          ))}
        </div>
        <Row name="Chip, filter" on={<FilterChip on>Calm</FilterChip>}>
          {(state) => (
            <FilterChip on={false} {...state}>
              Calm
            </FilterChip>
          )}
        </Row>
        <Row name="Pulse step" on={<TwoSteps on />}>
          {(state) => <TwoSteps on={false} state={state} />}
        </Row>
        <Row name="Like" on={<Like liked onChange={nothing} />}>
          {(state) => <Like liked={false} onChange={nothing} {...state} />}
        </Row>
        <Row name="Not for me" note="On = armed, 4 s" on={<NotForMeButton armed />}>
          {(state) => <NotForMeButton armed={false} {...state} />}
        </Row>
        <Row name="Play / pause" note="On = paused" tall on={<Play playing={false} />}>
          {(state) => <Play playing {...state} />}
        </Row>
        <Row name="Previous, next">{(state) => <Next {...state} />}</Row>
        <Row name="Selection control" note="On = picker open" on={<Selection open />}>
          {(state) => <Selection open={false} state={state} />}
        </Row>
        <Row name="Button, primary">
          {(state) => (
            <Button kind="primary" {...state}>
              Review and rent
            </Button>
          )}
        </Row>
        <Row
          name="Button, secondary"
          note="On = the danger variant"
          on={<Button kind="danger">Stop now</Button>}
        >
          {(state) => (
            <Button kind="secondary" {...state}>
              Give up
            </Button>
          )}
        </Row>
        <Row name="Button, small word">
          {(state) => (
            <Button kind="small" {...state}>
              Rename
            </Button>
          )}
        </Row>
        <Row name="Field" note="On = edited for this run" on={<Tempo edited />}>
          {(state) => <Tempo state={state} />}
        </Row>
        <div className={styles.list}>
          <Name name="Session state" note="in the top bar of every place" />
          <div className={classes(styles.line, styles.pills)}>
            <SessionPill state="idle" />
            <SessionPill state="waiting" />
            <SessionPill state="running" detail="6:14 · $0.02 of $0.25" />
            <SessionPill state="released" detail="$0.04 spent" />
          </div>
          <Name name="Also" />
          <Also />
        </div>
      </div>
      <Beyond />
    </main>
  );
}

interface RowProps {
  name: string;
  note?: string;
  tall?: boolean;
  /** The part in each state but the last column's. */
  children: (state: State) => ReactNode;
  on?: ReactNode;
}

function Row({ name, note, tall, children, on }: RowProps) {
  return (
    <section aria-label={name} className={classes(styles.row, tall && styles.tall)}>
      <Name name={name} note={note} />
      {STATES.map(([column, state]) => (
        <div key={column} className={styles.cell}>
          {children(state)}
        </div>
      ))}
      <div className={styles.cell}>{on}</div>
    </section>
  );
}

function Name({ name, note }: { name: string; note?: string }) {
  return (
    <span className={styles.name}>
      {name}
      {note && (
        <>
          <br />
          <span className={styles.note}>{note}</span>
        </>
      )}
    </span>
  );
}

function TwoSteps({ on, state }: { on: boolean; state?: State }) {
  return (
    <PulseSteps className={styles.twoSteps}>
      <PulseStep on={on} {...state}>
        Low
      </PulseStep>
      <PulseStep on={false} disabled={state?.disabled}>
        High
      </PulseStep>
    </PulseSteps>
  );
}

function Selection({ open, state }: { open: boolean; state?: State }) {
  return (
    <SelectionControl label="Calm" count="13" open={open} className={styles.selection} {...state} />
  );
}

function Tempo({ edited, state }: { edited?: boolean; state?: State }) {
  return (
    <Field
      aria-label="Tempo"
      defaultValue="96"
      edited={edited}
      className={styles.field}
      {...state}
    />
  );
}

function Noted({
  note,
  volume,
  children,
}: {
  note: string;
  volume?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={classes(styles.noted, volume && styles.volume)}>
      {children}
      <span className={styles.note}>{note}</span>
    </div>
  );
}

function Also() {
  const [volume, setVolume] = useState(62);
  const [count, setCount] = useState(3);
  return (
    <div className={styles.line}>
      <Noted note="chip, quiet">
        <Chip>Cinematic</Chip>
      </Noted>
      <Noted note="tag">
        <NewTag />
      </Noted>
      <Noted note="key, audition only">
        <KeyCap>N</KeyCap>
      </Noted>
      <Noted note="volume" volume>
        <Volume volume={volume} onChange={setVolume} />
      </Noted>
      <Noted note={`count, 1 to ${String(MOST_TRACKS)}`}>
        <Count count={count} most={MOST_TRACKS} onChange={setCount} aria-label="Tracks" />
      </Noted>
    </div>
  );
}

/** What the design has and frame 16 does not draw. These work, as they do on their pages. */
function Beyond() {
  return (
    <div className={classes(styles.list, styles.beyond)}>
      <Name name="Working" note="four steps, two presses" />
      <div className={styles.line}>
        <Player />
      </div>
      <Name name="Smaller" note="player bar, table row" />
      <div className={styles.line}>
        <Previous size={40} />
        <Play playing size={48} />
        <Next size={40} />
        <Play playing size={44} />
        <Play playing={false} size={32} />
        <Play playing size={32} />
        {([40, 32] as const).map((size) => (
          <Verdicts key={size} size={size} />
        ))}
      </div>
      <Name name="More states" />
      <div className={styles.line}>
        <SessionPill state="unconfirmed" />
        <SessionPill state="unknown" detail="no answer yet" />
        <Chip on>Edited for this run</Chip>
      </div>
      <Name name="Position" note="audition only" />
      <Position />
      <Name name="On glass" note="on the drawn background" />
      <div data-surface="glass" className={classes(styles.line, styles.glass)}>
        <SelectionControl label="Cinematic · Calm" count="4 tracks" open={false} />
        <Chip>Cinematic</Chip>
        <Player />
        <Button kind="secondary">Everything</Button>
      </div>
    </div>
  );
}

function Position() {
  const [place, setPlace] = useState(52);
  return (
    <ScrubBar
      track="sample"
      name="Thin Wire"
      place={place}
      length={297}
      onSeek={setPlace}
      className={styles.position}
    />
  );
}

function Player() {
  const [strength, setStrength] = useState<PulseStrength>('Medium');
  return (
    <>
      <PulseControl strength={strength} onChange={setStrength} className={styles.fourSteps} />
      <Verdicts size={44} />
    </>
  );
}

function Verdicts({ size }: { size: 44 | 40 | 32 }) {
  const [liked, setLiked] = useState(true);
  return (
    <>
      <Like liked={liked} onChange={setLiked} size={size} />
      <NotForMe track="sample" onRemove={nothing} size={size} />
    </>
  );
}
