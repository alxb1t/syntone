import { useEffect, useRef, useState } from 'react';

import { useQuestion } from './QuestionProvider';

const BY_MOUSE_MS = 4000;

interface Armed<T> {
  subject: T;
  /** By a key or a screen reader, which have all the time there is. */
  byKey: boolean;
}

/**
 * A press that takes two steps: the first arms it, the second does it. Armed with the mouse it stays so for 4 seconds;
 * by a key or a screen reader, for as long as the focus stays on the button. Esc or a click anywhere else disarm it in
 * both cases. It is armed for one `subject`: when another takes its place, such as the next track, the first step has
 * to be made again. A double click is one press.
 *
 * `question` is read out at the first step, so it says what it is about, also where the button does not.
 */
export function useTwoSteps<T extends string | number>(
  subject: T,
  question: string,
  onSecond: (subject: T) => void,
) {
  const [first, setFirst] = useState<Armed<T> | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const armed = first?.subject === subject;
  const byKey = armed && first.byKey;

  // Another subject disarms for good, also when the first one comes back.
  if (first !== null && !armed) setFirst(null);

  useQuestion(armed ? question : null);
  useEffect(() => {
    if (!armed) return;
    const at = button.current;
    const disarm = () => {
      setFirst(null);
    };
    const click = (event: MouseEvent) => {
      if (!at?.contains(event.target as Node)) disarm();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') disarm();
    };
    const blur = () => {
      // When it is the window that loses the focus, the button still has it, and gets it again with the window.
      if (byKey && document.activeElement !== at) disarm();
    };
    const timer = byKey ? undefined : setTimeout(disarm, BY_MOUSE_MS);
    // On the way down: a click that its target stops counts too.
    window.addEventListener('click', click, true);
    window.addEventListener('keydown', key, true);
    at?.addEventListener('blur', blur);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', click, true);
      window.removeEventListener('keydown', key, true);
      at?.removeEventListener('blur', blur);
    };
  }, [armed, byKey]);

  return {
    armed,
    /** For the one button that takes both steps. */
    button: {
      ref: button,
      onClick: (event: React.MouseEvent) => {
        if (event.detail > 1) return;
        const byKey = event.detail === 0; // a mouse counts its clicks
        // A screen reader can press what has not the focus, and then nothing would leave it.
        if (byKey) button.current?.focus();
        setFirst(armed ? null : { subject, byKey });
        if (armed) onSecond(subject);
      },
      // Enter held down presses again and again: that is still the first step.
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.repeat && event.key === 'Enter') event.preventDefault();
      },
    },
  };
}
