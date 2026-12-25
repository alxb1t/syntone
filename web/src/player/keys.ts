import { useEffect } from 'react';

import { PULSE_STRENGTHS } from '../parts';
import type { Player } from './player';
import { usePlayer } from './PlayerProvider';

const TYPED_IN =
  'textarea, select, [contenteditable], input:not([type="range"], [type="checkbox"], [type="radio"])';
/** Space does something to these by itself. */
const PRESSED_BY_SPACE = 'button, summary, input:not([type="range"])';
/** The arrows move these. */
const MOVED_BY_ARROWS = 'input';

/** With one of these a key is the browser's or the system's. */
export const hasModifier = ({
  ctrlKey,
  metaKey,
  altKey,
  shiftKey,
}: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>) =>
  ctrlKey || metaKey || altKey || shiftKey;

const isOn = ({ target }: Event, selector: string) =>
  target instanceof Element && target.matches(selector);

/** Whether a key can be one of the page: no text is typed with it, and no dialog keeps the page out of reach. */
export const isForThePage = (event: KeyboardEvent) =>
  !event.defaultPrevented &&
  !hasModifier(event) &&
  !document.querySelector('dialog[open]') &&
  !isOn(event, TYPED_IN);

/** The keys of the player, on every place that calls this: spec.md, sections 5.6 and 6.5. */
export function useKeys() {
  const { player } = usePlayer();
  useEffect(() => {
    /**
     * What got the focus by keyboard, and not by a click. It has to be asked then: at the next key the browser shows
     * the focus also where a click has left it.
     */
    let reached: EventTarget | null = null;
    const onFocus = ({ target }: FocusEvent) => {
      reached = target instanceof Element && target.matches(':focus-visible') ? target : null;
    };
    const onKey = (event: KeyboardEvent) => {
      const action = actionOf(event, player, event.target === reached);
      if (!action) return;
      // Space would scroll the page, or press the button that was clicked last.
      event.preventDefault();
      if (!event.repeat) action();
    };
    window.addEventListener('focusin', onFocus);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('keydown', onKey);
    };
  }, [player]);
}

/** Undefined when the key is not the player's: it has none, or it belongs to what has the focus. */
function actionOf(
  event: KeyboardEvent,
  player: Player,
  isReached: boolean,
): (() => void) | undefined {
  if (!isForThePage(event)) return undefined;

  const { library, track, playing } = player.getState();
  if (!library) return undefined;
  switch (event.key) {
    case ' ':
      if (isReached && isOn(event, PRESSED_BY_SPACE)) return undefined;
      return playing ? player.pause : player.play;
    case 'ArrowRight':
      return isOn(event, MOVED_BY_ARROWS) ? undefined : player.next;
    case 'ArrowLeft':
      return isOn(event, MOVED_BY_ARROWS) ? undefined : player.previous;
    case 'l':
    case 'L': // with Caps Lock
      return () => {
        if (track) player.setLiked(track.id, !track.liked);
      };
    default: {
      const strength = PULSE_STRENGTHS[Number(event.key) - 1];
      return (
        strength &&
        (() => {
          player.setPulse(strength);
        })
      );
    }
  }
}
