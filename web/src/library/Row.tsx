import { memo, useRef } from 'react';

import { Button, Field, Like, NewTag, NotForMe } from '../parts';
import { PlayTrack } from '../player/Controls';
import type { Track } from '../player/library';
import { useThePlayer } from '../player/PlayerProvider';
import { clock, day } from '../session/words';
import styles from './Library.module.css';
import { Menu } from './Menu';
import { useRename } from './useRename';

export interface RowProps extends Track {
  /** Near the view, or in use. Another one is its words alone, and listens to nothing. */
  isNear: boolean;
  isCurrent: boolean;
  isNotSaved: boolean;
  isSilent: boolean;
  /** All that there are. New lists come only when the library is read. */
  categories: string[];
  moods: string[];
  /** Is told while the track gets another name: until that is saved or left, the row is to stay. */
  onNaming: (change: (ids: ReadonlySet<string>) => ReadonlySet<string>) => void;
}

/**
 * There are thousands of these. What a row shows is given to it part by part, so that it is drawn again only when
 * something of its own has changed. It is the same row, with the same text in it, before and after its controls come: the
 * browser's search may have marked it.
 */
export const Row = memo(function Row(track: RowProps) {
  const { id, name, category, mood, tempo, length, made_at, liked, heard, preset } = track;
  const { categories, moods, isCurrent, isNotSaved, isSilent } = track;
  const player = useThePlayer();
  const row = useRef<HTMLTableRowElement>(null);
  const rename = useRename(track, row, track.onNaming);
  /** A name that is typed is not let go. */
  const hasControls = track.isNear || rename.typed !== null;
  const form = `rename-${id}`;
  // Beside the name, whichever change of the track it was: only there is the room for it.
  const words = (
    <>
      {/* No alerts: the notice is the one for these. */}
      {isSilent && <span className={styles.trouble}>Cannot be played</span>}
      {isNotSaved && <span className={styles.trouble}>Not saved</span>}
    </>
  );
  return (
    <tr
      ref={row}
      aria-current={isCurrent || undefined}
      className={hasControls ? undefined : styles.far}
    >
      <td>{hasControls && <PlayTrack id={id} name={name} />}</td>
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
          isPlain={!hasControls}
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
          isPlain={!hasControls}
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
        {hasControls && (
          <Like
            size={32}
            aria-label={`Like ${name}`}
            liked={liked}
            onChange={(liked) => {
              player.setLiked(id, liked);
            }}
          />
        )}
      </td>
      <td>
        {hasControls && (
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
        )}
      </td>
    </tr>
  );
});

/** Given to a field, it runs once, as the field comes. */
const markAll = (field: HTMLInputElement | null) => {
  field?.focus();
  field?.select();
};
