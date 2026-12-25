import { useEffect, useState } from 'react';

import { Button, Chip, Count } from '../parts';
import { getOffers, getPresets, type News, type Offers, type Preset } from '../session/api';
import { useSession } from '../session/useSession';
import { dollars, tracks } from '../session/words';
import { Confirm } from './Confirm';
import { estimate, HIGHEST_PRICE, LIMIT, limitMinutes, offerFor, SETUP_MINUTES } from './estimate';
import styles from './Make.module.css';
import { Practice } from './Practice';

interface ChooseProps {
  /** How many tracks of each ticked preset, by its name. */
  counts: Record<string, number>;
  onChange: (counts: Record<string, number>) => void;
}

/** What the server answers, once it has. */
function useAnswer<T>(ask: () => Promise<T>): { answer?: T; failed: boolean } {
  const [got, setGot] = useState<{ answer?: T; failed: boolean }>({ failed: false });
  useEffect(() => {
    let there = true;
    ask().then(
      (answer) => {
        if (there) setGot({ answer, failed: false });
      },
      () => {
        if (there) setGot({ failed: true });
      },
    );
    return () => {
      there = false;
    };
  }, [ask]);
  return got;
}

export function Choose({ counts, onChange }: ChooseProps) {
  const { news } = useSession();
  const presets = useAnswer(getPresets);
  const offers = useAnswer(getOffers);
  const [reviewing, setReviewing] = useState(false);

  const change = (name: string, count: number | undefined) => {
    const others = Object.entries(counts).filter(([other]) => other !== name);
    onChange(Object.fromEntries(count ? [...others, [name, count]] : others));
  };
  // In the order of the presets, not of the ticks.
  const ticked = (presets.answer ?? []).flatMap((preset) => {
    const count = counts[preset.name];
    return count ? [{ preset, count }] : [];
  });
  const offer = offerFor(offers.answer?.offers ?? [], HIGHEST_PRICE);
  const about = estimate(
    ticked.map(({ preset, count }) => ({ length: preset.length, count })),
    offer?.price ?? 0,
  );
  const whyNot =
    whyNotNow(news) ??
    whyNoGpu(offers) ??
    (about.tracks === 0 ? 'Tick a preset to make tracks of it.' : null);

  return (
    <>
      <div className={styles.presets}>
        <header className={styles.over}>
          <h1>Presets</h1>
          {presets.answer && (
            <span>
              {ticked.length} of {presets.answer.length} ticked
            </span>
          )}
        </header>
        {presets.failed && <p role="alert">The presets could not be read.</p>}
        {presets.answer?.map((preset) => (
          <PresetCard
            key={preset.name}
            preset={preset}
            count={counts[preset.name]}
            onChange={(count) => {
              change(preset.name, count);
            }}
          />
        ))}
      </div>

      <div className={styles.beside}>
        <aside aria-label="This batch" className={styles.batch}>
          <h2>This batch</h2>
          <div>
            <div className={styles.figure}>{dollars(about.tracks ? about.cost : 0)}</div>
            {about.tracks > 0 && (
              <div className={styles.under}>
                about, for {tracks(about.tracks)} in about {Math.ceil(about.minutes)} min
              </div>
            )}
          </div>
          {ticked.length > 0 && (
            <dl>
              {ticked.map(({ preset, count }) => (
                <Fact key={preset.name} name={preset.name} value={tracks(count)} />
              ))}
            </dl>
          )}
          {offer && (
            <dl>
              <Fact name="Set-up" value={`about ${String(SETUP_MINUTES)} min`} />
              <Fact name="GPU" value={offer.gpu} />
              <Fact name="Price" value={`${dollars(offer.price)} an hour`} />
              <Fact name="Spend limit" value={dollars(LIMIT)} />
            </dl>
          )}
          {offer && (
            <p>
              The session cannot pass it. At {dollars(offer.price)} an hour it is reached after{' '}
              {limitMinutes(LIMIT, offer.price)} min, and the GPU is released.
            </p>
          )}
          <Button
            kind="primary"
            disabled={whyNot !== null}
            onClick={() => {
              setReviewing(true);
            }}
          >
            Review and rent
          </Button>
          <p className={styles.note}>{whyNot ?? 'Nothing is rented yet.'}</p>
        </aside>
        {news?.practice && <Practice />}
      </div>

      {reviewing && offer && (
        <Confirm
          about={about}
          offer={offer}
          batch={{
            limit: LIMIT,
            highest_price: HIGHEST_PRICE,
            tracks: ticked.map(({ preset: { name, ...asked }, count }) => ({
              preset: name,
              ...asked,
              count,
            })),
          }}
          onBack={() => {
            setReviewing(false);
          }}
        />
      )}
    </>
  );
}

/** Why nothing is rented before an earlier GPU is known to be released. */
function whyNotNow(news: News | null): string | null {
  if (news?.release.unconfirmed) return 'The GPU before is not confirmed as released.';
  if (news?.release.asking) return 'Asking the provider whether the GPU before is released.';
  return null;
}

/** Why nothing can be rented now, whatever is ticked. */
function whyNoGpu({ answer, failed }: { answer?: Offers; failed: boolean }): string | null {
  if (failed) return 'The price of a GPU could not be read.';
  if (!answer) return 'Reading the price of a GPU.';
  if (answer.why_none !== null) return answer.why_none;
  if (offerFor(answer.offers, HIGHEST_PRICE)) return null;
  return `No GPU costs ${dollars(HIGHEST_PRICE)} an hour or less.`;
}

interface PresetCardProps {
  preset: Preset;
  /** How many tracks of it; none while it is not ticked. */
  count: number | undefined;
  onChange: (count: number | undefined) => void;
}

function PresetCard({ preset, count, onChange }: PresetCardProps) {
  return (
    <article aria-label={preset.name} className={styles.card} data-ticked={count !== undefined}>
      <div className={styles.head}>
        <label>
          <input
            type="checkbox"
            checked={count !== undefined}
            onChange={(event) => {
              onChange(event.target.checked ? 1 : undefined);
            }}
          />
          {preset.name}
        </label>
        <Chip>{preset.category}</Chip>
        <Chip>{preset.mood}</Chip>
        <Chip>{preset.tempo} bpm</Chip>
        {count !== undefined && (
          <div className={styles.count}>
            <Count count={count} onChange={onChange} aria-label={`Tracks of ${preset.name}`} />
            <span>{count === 1 ? 'track' : 'tracks'}</span>
          </div>
        )}
      </div>
      <p>{preset.prompt}</p>
    </article>
  );
}

export function Fact({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </>
  );
}
