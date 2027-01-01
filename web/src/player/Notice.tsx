import { useEffect, useRef, useState } from 'react';

import { Button } from '../parts';
import { classes } from '../parts/classes';
import { useSession } from '../session/useSession';
import styles from './Notice.module.css';
import { usePlayer } from './PlayerProvider';
import { toldOf } from './told';

/** What is wrong with the server, as a sentence, when it is: then no track is at fault. */
export function useServerFault(): string | undefined {
  const { lost } = useSession();
  return lost ? 'Syntone does not answer.' : undefined;
}

/**
 * What went wrong with the music, while something did: spec.md, section 4.1. `className` gives it its place, which it
 * takes only then.
 */
export function Notice({ className }: { className?: string }) {
  const { player, ...state } = usePlayer();
  const atFault = useServerFault();
  const isKnown = useIsAskedAfter(state.isBroken);
  const isBroken = state.isBroken && (isKnown || state.isAudition);
  const { text, isForOK } = toldOf({ ...state, isBroken }, atFault);

  const wasAtFault = useRef(atFault);
  useEffect(() => {
    if (wasAtFault.current && !atFault) player.serverIsBack();
    wasAtFault.current = atFault;
  }, [player, atFault]);

  return (
    <div data-surface="glass" data-told={text !== ''} className={classes(styles.notice, className)}>
      {/* It is always here: of one that came with its text in it a screen reader says nothing. */}
      <p role="alert">{text}</p>
      {isForOK && (
        <Button kind="small" onClick={player.noticeSeen}>
          OK
        </Button>
      )}
    </div>
  );
}

/**
 * Whether the server was asked since the music stopped. It may have been quit just before, and until that is known the
 * tracks would seem to be at fault.
 */
export function useIsAskedAfter(isBroken: boolean): boolean {
  const { read } = useSession();
  const [isAsked, setAsked] = useState(false);
  useEffect(() => {
    if (!isBroken) return;
    let isOver = false;
    void read().then(() => {
      if (!isOver) setAsked(true);
    });
    return () => {
      isOver = true;
      setAsked(false);
    };
  }, [isBroken, read]);
  return isAsked;
}
