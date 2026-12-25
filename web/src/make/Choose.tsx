import { useRef } from 'react';

import { getPresets } from '../session/api';
import { useSession } from '../session/useSession';
import { partsOf } from './batch';
import { BatchSummary } from './BatchSummary';
import { OwnCard, PresetCard } from './cards';
import { useChoice } from './choice';
import styles from './Make.module.css';
import { NewPrompt } from './NewPrompt';
import { Practice } from './Practice';
import { useAnswer } from './useAnswer';

/** Chooses the next batch: presets, as they are or edited for this run, and prompts of its own. */
export function Choose() {
  const { news } = useSession();
  const { choice } = useChoice();
  const presets = useAnswer(getPresets);
  const title = useRef<HTMLHeadingElement>(null);
  const shown = presets.answer ?? [];
  // Where the focus goes when the card that had it is gone.
  const toTitle = () => title.current?.focus();

  return (
    <>
      <div className={styles.presets}>
        <header className={styles.over}>
          <h1 ref={title} tabIndex={-1}>
            Presets
          </h1>
          {presets.answer && (
            <span>
              {shown.filter(({ name }) => choice.counts.has(name)).length} of {shown.length} ticked
            </span>
          )}
        </header>
        {presets.failed && <p role="alert">The presets could not be read.</p>}
        {shown.map((preset) => (
          <PresetCard
            key={preset.name}
            preset={preset}
            onRemoved={(left) => {
              presets.tell(left);
              toTitle();
            }}
          />
        ))}
        {choice.own.map((own) => (
          <OwnCard key={own.id} own={own} onGone={toTitle} />
        ))}
        <NewPrompt presets={shown} onSaved={presets.tell} />
      </div>

      <div className={styles.beside}>
        <BatchSummary parts={partsOf(shown, choice)} />
        {news?.practice && <Practice />}
      </div>
    </>
  );
}
