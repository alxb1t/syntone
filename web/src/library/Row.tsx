import { memo, useRef } from 'react';

import { Button, Field, Like, NewTag, NotForMe } from '../parts';
import { PlayTrack } from '../player/Controls';
import type { Track } from '../player/library';
import { usePlayerPart, useThePlayer } from '../player/PlayerProvider';
import { clock, day } from '../session/words';
import styles from './Library.module.css';
import { Menu } from './Menu';
import { useRename } from './useRename';

export interface RowProps extends Track {
  /** All that there are. New lists come only when the library is read. */
  categories: string[];
  moods: string[];
  /** Is told while the track gets another name: until that is saved or left, the row is to stay. */
  onNaming: (change: (ids: ReadonlySet<string>) => ReadonlySet<string>) => void;
}

/**
 * There are hundreds of these. The parts of a track are given one by one, and only what a row itself needs is read of
 * the player, so that a row is drawn again only when something of its own has changed.
 */
export const Row = memo(function Row(track: RowProps) {
  const { id, name, category, mood, tempo, length, made_at, liked, heard, preset } = track;
  const { categories, moods } = track;
  const player = useThePlayer();
  const isCurrent = usePlayerPart(({ track }) => track?.id === id);
  const isNotSaved = usePlayerPart(({ notSaved }) => notSaved.has(id));
  const isSilent = usePlayerPart(({ cannotPlay }) => cannotPlay.has(id));
  const row = useRef<HTMLTableRowElement>(null);
  const rename = useRename(track, row, track.onNaming);
  const form = `rename-${id}`;
  // Beside the name, whichever change of the track it was: only there is the room for it.
  const words = (
    <>
      {/* No alert: the notice is the one for this. */}
      {isSilent && <span className={styles.trouble}>Cannot be played</span>}
      {isNotSaved && (
        <span role="alert" className={styles.trouble}>
          Not saved
        </span>
      )}
    </>
  );
  return (
    <tr ref={row} aria-current={isCurrent || undefined}>
      <td>
        <PlayTrack id={id} name={name} />
      </td>
      <th scope="row">
        {rename.typed === null ? (
          <div className={styles.named}>
            <span>
              <span>{name}</span>
              {preset && <span className={styles.preset}>{`from ${preset}`}</span>}
            </span>
            {!heard && !liked && <NewTag />}
            {words}
          </div>
        ) : (
          // As a form it is not sent by the Return that ends a composition.
          <form
            id={form}
            className={styles.named}
            onSubmit={(event) => {
              event.preventDefault();
              rename.save();
            }}
          >
            <Field
              ref={markAll}
              aria-label={`Rename ${name}`}
              className={styles.name}
              value={rename.typed}
              readOnly={rename.isSaving}
              onChange={(event) => {
                rename.setTyped(event.target.value);
              }}
              onKeyDown={rename.onKeyDown}
            />
            {words}
          </form>
        )}
      </th>
      <td>
        <Menu
          label={`Category of ${name}`}
          choices={categories}
          chosen={category}
          onChange={(category) => {
            player.setCategory(id, category);
          }}
        />
      </td>
      <td>
        <Menu
          label={`Mood of ${name}`}
          choices={moods}
          chosen={mood}
          onChange={(mood) => {
            player.setMood(id, mood);
          }}
        />
      </td>
      <td>{tempo !== null && `${String(Math.round(tempo))} bpm`}</td>
      <td>{clock(length)}</td>
      <td>{day(made_at)}</td>
      <td>
        <Like
          size={32}
          aria-label={`Like ${name}`}
          liked={liked}
          onChange={(liked) => {
            player.setLiked(id, liked);
          }}
        />
      </td>
      <td>
        <div className={styles.buttons}>
          {rename.typed === null ? (
            <>
              <Button
                key="Rename" // not one of the other two: the click that brings Save would press it too
                kind="small"
                aria-label={`Rename ${name}`}
                autoFocus={rename.takesFocus}
                onClick={rename.open}
              >
                Rename
              </Button>
              <NotForMe
                key="Not for me"
                size={32}
                track={id}
                name={name}
                onRemove={(id) => {
                  void player.notForMe(id);
                }}
              />
            </>
          ) : (
            <>
              <Button
                key="Save"
                kind="small"
                type="submit"
                form={form}
                className={styles.save}
                onKeyDown={rename.onKeyDown}
              >
                Save
              </Button>
              <Button kind="small" onKeyDown={rename.onKeyDown} onClick={rename.cancel}>
                Cancel
              </Button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
});

/** Given to a field, it runs once, as the field comes. */
const markAll = (field: HTMLInputElement | null) => {
  field?.focus();
  field?.select();
};
