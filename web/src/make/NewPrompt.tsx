import { type ComponentProps, useRef, useState } from 'react';

import { Button, Field } from '../parts';
import { getKinds, type Preset, savePreset, whyNot } from '../session/api';
import { HowMany } from './cards';
import { changed, type Draft, NEW_DRAFT, useChoice } from './choice';
import styles from './Make.module.css';
import { MINUTES, minutes, TEMPO, tempo } from './numbers';
import { useAnswer } from './useAnswer';

interface NewPromptProps {
  presets: Preset[];
  onSaved: (presets: Preset[]) => void;
}

/** Writes a prompt, and adds it to the batch: by itself, or as a preset that is ticked. */
export function NewPrompt({ presets, onSaved }: NewPromptProps) {
  const { choice, change } = useChoice();
  const { draft } = choice;
  const kinds = useAnswer(getKinds);
  const field = useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const write = (changes: Partial<Draft>) => {
    setFailed(null);
    change((choice) => ({ draft: { ...choice.draft, ...changes } }));
  };
  const wrong = wrongWith(draft, presets);
  const asked = {
    prompt: draft.prompt.trim(),
    category: draft.category ?? kinds.answer?.categories[0],
    mood: draft.mood ?? kinds.answer?.moods[0],
    tempo: tempo(draft.tempo),
    length: (minutes(draft.minutes) ?? 0) * 60,
  };

  const add = async () => {
    const { category, mood, tempo } = asked;
    if (!category || !mood || tempo === null) return;
    const track = { ...asked, category, mood, tempo };
    if (draft.save) {
      const name = draft.name.trim();
      setSaving(true);
      setFailed(null);
      try {
        onSaved(await savePreset({ name, ...track }));
      } catch (wrong) {
        setFailed(`It was not saved. ${whyNot(wrong)}`);
        return;
      } finally {
        setSaving(false);
      }
      change(({ counts }) => ({ counts: changed(counts, name, draft.count), draft: NEW_DRAFT }));
    } else {
      change(({ own }) => ({
        own: [...own, { id: (own.at(-1)?.id ?? 0) + 1, count: draft.count, ...track }],
        draft: NEW_DRAFT,
      }));
    }
    field.current?.focus(); // the button is disabled now
  };

  const number = (label: string, name: 'tempo' | 'minutes', { least, most }: typeof TEMPO) => (
    <label>
      {label}
      <Field
        type="number"
        min={least}
        max={most}
        value={draft[name]}
        className={styles[name]}
        onChange={(event) => {
          write({ [name]: event.target.value });
        }}
      />
    </label>
  );
  return (
    <>
      <h2 className={styles.new}>New prompt</h2>
      <div className={styles.card}>
        <textarea
          ref={field}
          aria-label="New prompt"
          rows={3}
          placeholder="Describe the music"
          className={styles.text}
          value={draft.prompt}
          onChange={(event) => {
            write({ prompt: event.target.value });
          }}
        />
        <div className={styles.fields}>
          <Kind
            label="Category"
            kinds={kinds.answer?.categories}
            value={asked.category}
            className={styles.category}
            onChange={(event) => {
              write({ category: event.target.value });
            }}
          />
          <Kind
            label="Mood"
            kinds={kinds.answer?.moods}
            value={asked.mood}
            className={styles.mood}
            onChange={(event) => {
              write({ mood: event.target.value });
            }}
          />
          {number('Tempo, bpm', 'tempo', TEMPO)}
          {number('Length, minutes', 'minutes', MINUTES)}
          <HowMany
            count={draft.count}
            onChange={(count) => {
              write({ count });
            }}
            label="Tracks of the new prompt"
          />
        </div>
        <div className={styles.row}>
          <label className={styles.save}>
            <input
              type="checkbox"
              checked={draft.save}
              onChange={(event) => {
                write({ save: event.target.checked });
              }}
            />
            Save as a preset named
          </label>
          <Field
            aria-label="Preset name"
            placeholder="Name"
            className={styles.preset}
            value={draft.name}
            onChange={(event) => {
              write({ name: event.target.value, save: event.target.value !== '' });
            }}
          />
          <Button
            kind="small"
            className={styles.add}
            disabled={!asked.prompt || wrong !== null || !kinds.answer || saving}
            onClick={() => void add()}
          >
            Add to the batch
          </Button>
        </div>
        {wrong && <p role="status">{wrong}</p>}
        {failed && <p role="alert">{failed}</p>}
        {kinds.failed && <p role="alert">The categories and moods could not be read.</p>}
      </div>
    </>
  );
}

/** Why it cannot be added, apart from a prompt that is still to be written. */
function wrongWith(draft: Draft, presets: Preset[]): string | null {
  if (tempo(draft.tempo) === null) {
    return `A tempo is ${String(TEMPO.least)} to ${String(TEMPO.most)} bpm.`;
  }
  if (minutes(draft.minutes) === null) {
    return `A length is ${String(MINUTES.least)} to ${String(MINUTES.most)} minutes.`;
  }
  if (!draft.save) return null;
  const name = draft.name.trim();
  if (!name) return 'The preset needs a name.';
  const taken = presets.some((preset) => preset.name === name);
  return taken ? `There is a preset named ${name} already.` : null;
}

interface KindProps extends ComponentProps<'select'> {
  label: string;
  kinds: string[] | undefined;
}

function Kind({ label, kinds, className, ...rest }: KindProps) {
  return (
    <label>
      {label}
      <select {...rest} className={className} disabled={!kinds}>
        {kinds?.map((kind) => (
          <option key={kind}>{kind}</option>
        ))}
      </select>
    </label>
  );
}
