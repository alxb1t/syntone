import { type ReactNode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { Button, Chip, Count } from '../parts';
import { type Preset, removePreset, whyNot } from '../session/api';
import { ownName } from './batch';
import { changed, type OwnPrompt, useChoice } from './choice';
import styles from './Make.module.css';
import { inMinutes, MOST_TRACKS } from './numbers';
import { TwoSteps } from './TwoSteps';

const USUAL_LENGTH = 300;

/** What is known of the tracks beside the prompt. The length only when it is not the usual one. */
function Facts({ category, mood, tempo, length }: Omit<Preset, 'name' | 'prompt'>) {
  return (
    <>
      <Chip>{category}</Chip>
      <Chip>{mood}</Chip>
      <Chip>{tempo} bpm</Chip>
      {length !== USUAL_LENGTH && <Chip>{inMinutes(length / 60)}</Chip>}
    </>
  );
}

interface HowManyProps {
  count: number;
  onChange: (count: number) => void;
  /** `Tracks of Glass grid` */
  label: string;
}

export function HowMany({ count, onChange, label }: HowManyProps) {
  return (
    <div className={styles.count}>
      <Count count={count} most={MOST_TRACKS} onChange={onChange} aria-label={label} />
      <span>{count === 1 ? 'track' : 'tracks'}</span>
    </div>
  );
}

interface PresetCardProps {
  preset: Preset;
  /** With the presets that are left. */
  onRemoved: (presets: Preset[]) => void;
}

export function PresetCard({ preset, onRemoved }: PresetCardProps) {
  const { name, prompt } = preset;
  const { choice, change } = useChoice();
  const count = choice.counts.get(name);
  const ticked = count !== undefined;
  const edit = ticked ? choice.edits.get(name) : undefined;
  const field = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const setCount = (count: number | undefined) => {
    change(({ counts }) => ({ counts: changed(counts, name, count) }));
  };
  const setEdit = (edit: string | undefined) => {
    change(({ edits }) => ({ edits: changed(edits, name, edit) }));
  };
  const remove = async () => {
    setFailed(null);
    try {
      const presets = await removePreset(name);
      setCount(undefined);
      setEdit(undefined);
      onRemoved(presets);
    } catch (wrong) {
      setFailed(whyNot(wrong));
    }
  };
  const away = <TwoSteps word="Remove" subject={name} onSecond={() => void remove()} />;

  let below: ReactNode = null;
  if (edit !== undefined) {
    below = (
      <>
        <Button
          kind="small"
          onClick={() => {
            flushSync(() => {
              setEdit(undefined);
            });
            editButton.current?.focus();
          }}
        >
          Back to the saved prompt
        </Button>
        <span className={styles.aside}>The saved preset is not changed.</span>
      </>
    );
  } else if (ticked) {
    below = (
      <Button
        kind="small"
        ref={editButton}
        onClick={() => {
          flushSync(() => {
            setEdit(prompt);
          });
          field.current?.focus();
        }}
      >
        Edit for this run
      </Button>
    );
  }

  return (
    <article aria-label={name} className={styles.card} data-ticked={ticked}>
      <div className={styles.row}>
        <label className={styles.name}>
          <input
            type="checkbox"
            checked={ticked}
            onChange={(event) => {
              setCount(event.target.checked ? 1 : undefined);
            }}
          />
          {name}
        </label>
        <Facts {...preset} />
        {edit !== undefined && <Chip on>Edited for this run</Chip>}
        {ticked ? <HowMany count={count} onChange={setCount} label={`Tracks of ${name}`} /> : away}
      </div>
      {edit === undefined ? (
        <p>{prompt}</p>
      ) : (
        <textarea
          ref={field}
          aria-label={`Prompt for ${name}, this run only`}
          rows={3}
          className={styles.edited}
          value={edit}
          onChange={(event) => {
            setEdit(event.target.value);
          }}
        />
      )}
      {below && (
        <div className={styles.row}>
          {below}
          {away}
        </div>
      )}
      {failed && <p role="alert">It was not removed. {failed}</p>}
    </article>
  );
}

/** A prompt that was added without a preset. */
export function OwnCard({ own, onGone }: { own: OwnPrompt; onGone: () => void }) {
  const { change } = useChoice();
  const name = ownName(own);
  return (
    <article aria-label={name} className={styles.card} data-ticked>
      <div className={styles.row}>
        <span className={styles.name}>{name}</span>
        <Facts {...own} />
        <HowMany
          count={own.count}
          onChange={(count) => {
            change((choice) => ({
              own: choice.own.map((one) => (one.id === own.id ? { ...one, count } : one)),
            }));
          }}
          label={`Tracks of ${name}`}
        />
      </div>
      <p>{own.prompt}</p>
      <div className={styles.row}>
        <TwoSteps
          word="Take out"
          subject={name}
          onSecond={() => {
            change((choice) => ({ own: choice.own.filter(({ id }) => id !== own.id) }));
            onGone();
          }}
        />
      </div>
    </article>
  );
}
