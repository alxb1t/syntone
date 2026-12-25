import { useEffect, useRef, useState } from 'react';

const ARMED_MS = 4000;

/**
 * A press that takes two steps: the first arms it, the second does it. 4 seconds, Esc or a click
 * anywhere else disarm it. It is armed for one `subject`: when another takes its place, such as the
 * next track, the first step has to be made again. A double click is one press.
 */
export function useTwoSteps<T extends string | number>(subject: T, onSecond: (subject: T) => void) {
  const [armedFor, setArmedFor] = useState<T | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const armed = armedFor === subject;

  // Another subject disarms for good, also when the first one comes back.
  if (armedFor !== null && !armed) setArmedFor(null);

  useEffect(() => {
    if (!armed) return;
    const disarm = () => {
      setArmedFor(null);
    };
    const click = (event: MouseEvent) => {
      if (!button.current?.contains(event.target as Node)) disarm();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') disarm();
    };
    const timer = setTimeout(disarm, ARMED_MS);
    // On the way down: a click that its target stops counts too.
    window.addEventListener('click', click, true);
    window.addEventListener('keydown', key, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', click, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [armed]);

  return {
    armed,
    /** For the one button that takes both steps. */
    button: {
      ref: button,
      onClick: (event: React.MouseEvent) => {
        if (event.detail > 1) return;
        setArmedFor(armed ? null : subject);
        if (armed) onSecond(subject);
      },
      // Enter held down presses again and again: that is still the first step.
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.repeat && event.key === 'Enter') event.preventDefault();
      },
    },
  };
}
