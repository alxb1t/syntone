import { type RefObject, useEffect, useRef } from 'react';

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

/**
 * What a key counts as: a letter from A to Z, in lower case also with Caps Lock, or a digit, where it types one. Where
 * it types another character, as on a Cyrillic keyboard, it is what a US keyboard has in its place, and so it is with
 * the digits that want Shift on a French one. A key with a name, such as `ArrowLeft`, is that one.
 */
export function keyOf({ key, code }: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (/^[a-z\d]/i.test(key)) return key.length === 1 ? key.toLowerCase() : key;
  return /^(?:Key|Digit|Numpad)([A-Z\d])$/.exec(code)?.[1]?.toLowerCase() ?? key;
}

/** With one of these a key is the browser's or the system's, or types another character. Caps Lock is none. */
export const hasModifier = (
  event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'getModifierState'>,
) =>
  event.ctrlKey ||
  event.metaKey ||
  event.altKey ||
  event.shiftKey ||
  event.getModifierState('AltGraph'); // none of the others tells of AltGr

/** The key is for the input method, which writes for example Japanese. */
export const isComposing = (event: KeyboardEvent) =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- in Safari the key that ends it has only this number
  event.isComposing || event.keyCode === 229;

const isOn = ({ target }: Event, selector: string) =>
  target instanceof Element && target.matches(selector);

/** Whether a key can be one of the page: no text is typed with it, and no dialog keeps the page out of reach. */
export const isForThePage = (event: KeyboardEvent) =>
  !event.defaultPrevented &&
  !hasModifier(event) &&
  !isComposing(event) &&
  !document.querySelector('dialog[open]') &&
  !isOn(event, TYPED_IN);

/**
 * What got the focus by keyboard, and not by a click. It has to be asked then: at the next key the browser shows the
 * focus also where a click has left it. On a select it shows it at the click itself, when that is active.
 */
export function useReached(): RefObject<Element | null> {
  const reached = useRef<Element>(null);
  useEffect(() => {
    /**
     * What has the focus. The events alone do not tell: there is one more when the window is come back to, and one that
     * comes late from a control that another has replaced.
     */
    let focused: Element | null = null;
    const onFocus = () => {
      if (document.activeElement === focused) return;
      focused = document.activeElement;
      reached.current = focused?.matches(':focus-visible:not(:active)') ? focused : null;
    };
    window.addEventListener('focusin', onFocus);
    window.addEventListener('focusout', onFocus);
    return () => {
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('focusout', onFocus);
    };
  }, []);
  return reached;
}

/** Whether Space presses the control that shows the focus, and is no key of the page. */
export const isPressBySpace = (event: KeyboardEvent, reached: RefObject<Element | null>) =>
  event.key === ' ' && event.target === reached.current && isOn(event, PRESSED_BY_SPACE);

/** The keys of the player, on every place that calls this: spec.md, sections 5.6 and 6.5. */
export function useKeys() {
  const { player } = usePlayer();
  const reached = useReached();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isForThePage(event) || isPressBySpace(event, reached)) return;
      const action = actionOf(event, player);
      if (!action) return;
      // Space would scroll the page, or press the button that was clicked last.
      event.preventDefault();
      if (!event.repeat) action();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [player, reached]);
}

/** Undefined when the key is not the player's: it has none, or it belongs to what has the focus. */
function actionOf(event: KeyboardEvent, player: Player): (() => void) | undefined {
  const { library, track, playing } = player.getState();
  if (!library) return undefined;
  const key = keyOf(event);
  switch (key) {
    case ' ':
      return playing ? player.pause : player.play;
    case 'ArrowRight':
      return isOn(event, MOVED_BY_ARROWS) ? undefined : player.next;
    case 'ArrowLeft':
      return isOn(event, MOVED_BY_ARROWS) ? undefined : player.previous;
    case 'l':
      return () => {
        if (track) player.setLiked(track.id, !track.liked);
      };
    default: {
      const strength = PULSE_STRENGTHS[Number(key) - 1];
      return (
        strength &&
        (() => {
          player.setPulse(strength);
        })
      );
    }
  }
}
