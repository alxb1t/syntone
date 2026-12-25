import { FilterChip, HeartIcon } from '../parts';
import type { Library } from '../player/library';
import { tracks } from '../session/words';
import styles from './Library.module.css';
import { useView } from './view';

/** What the table shows of the library, and how many that are. They leave alone what is listened to. */
export function Filters({
  categories,
  moods,
  count,
}: Pick<Library, 'categories' | 'moods'> & { count: number }) {
  const { view, change } = useView();
  return (
    <div className={styles.filters}>
      <OneOf
        label="Category"
        choices={categories.map(({ name }) => name)}
        chosen={view.category}
        onChange={(category) => {
          change((view) => ({ ...view, category }));
        }}
      />
      <OneOf
        label="Mood"
        choices={moods}
        chosen={view.mood}
        onChange={(mood) => {
          change((view) => ({ ...view, mood }));
        }}
      />
      <FilterChip
        on={view.favourites}
        onClick={() => {
          change((view) => ({ ...view, favourites: !view.favourites }));
        }}
      >
        <HeartIcon size={13} />
        Favourites
      </FilterChip>
      <span className={styles.count} aria-live="polite">
        {tracks(count)}
      </span>
    </div>
  );
}

interface OneOfProps {
  label: string;
  choices: string[];
  /** Null is any of them. */
  chosen: string | null;
  onChange: (choice: string | null) => void;
}

function OneOf({ label, choices, chosen, onChange }: OneOfProps) {
  return (
    <div role="group" aria-label={label} className={styles.chips}>
      {[null, ...choices].map((choice) => (
        <FilterChip
          key={choice}
          on={choice === chosen}
          onClick={() => {
            onChange(choice);
          }}
        >
          {choice ?? `Any ${label.toLowerCase()}`}
        </FilterChip>
      ))}
    </div>
  );
}
