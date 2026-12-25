import { useEffect } from 'react';

import { PULSE_STRENGTHS } from '../parts';
import type { Player } from './player';
import { usePlayer } from './PlayerProvider';

/** A select chooses by keys too, but for one that opens with Up, Down and Space alone and says so. */
const TYPED_IN =
  'textarea, select:not([data-opens-only]), [contenteditable], input:not([type="range"], [type="checkbox"], [type="radio"])';
/** Space does something to these by itself. */
const PRESSED_BY_SPACE = 'button, select, summary, input:not([type="range"])';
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

/** The keys of the player, on every place that calls this: spec.md, sections 5.6 and 6.5. */
export function useKeys() {
  const { player } = usePlayer();
  useEffect(() => {
    /**
     * What got the focus by keyboard, and not by a click. It has to be asked then: at the next key the browser shows
     * the focus also where a click has left it. On a select it shows it at the click itself, when that is active.
     */
    let isReached = false;
    /**
     * What has the focus. The events alone do not tell: there is one more when the window is come back to, and one that
     * comes late from a control that another has replaced.
     */
    let focused: Element | null = null;
    const onFocus = () => {
      if (document.activeElement === focused) return;
      focused = document.activeElement;
      isReached = !!focused?.matches(':focus-visible:not(:active)');
    };
    const onKey = (event: KeyboardEvent) => {
      const action = actionOf(event, player, isReached && event.target === focused);
      if (!action) return;
      // Space would scroll the page, or press the button that was clicked last.
      event.preventDefault();
      if (!event.repeat) action();
    };
    window.addEventListener('focusin', onFocus);
    window.addEventListener('focusout', onFocus);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('focusout', onFocus);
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
  if (event.defaultPrevented || hasModifier(event)) return undefined;
  if (document.querySelector('dialog[open]')) return undefined; // the page behind it is out of reach
  const isOn = (selector: string) =>
    event.target instanceof Element && event.target.matches(selector);
  if (isOn(TYPED_IN)) return undefined;

  const { library, track, playing } = player.getState();
  if (!library) return undefined;
  switch (event.key) {
    case ' ':
      if (isReached && isOn(PRESSED_BY_SPACE)) return undefined;
      return playing ? player.pause : player.play;
    case 'ArrowRight':
      return isOn(MOVED_BY_ARROWS) ? undefined : player.next;
    case 'ArrowLeft':
      return isOn(MOVED_BY_ARROWS) ? undefined : player.previous;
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
