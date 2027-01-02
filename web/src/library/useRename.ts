import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react';

import { isComposing } from '../player/keys';
import type { Track } from '../player/library';
import { useThePlayer } from '../player/PlayerProvider';
import type { RowProps } from './Row';

/** The name of a track as a field in its row: Return saves it, Esc leaves it as it was. */
export function useRename(
  { id, name }: Pick<Track, 'id' | 'name'>,
  row: RefObject<Element | null>,
  onNaming: RowProps['onNaming'],
) {
  const player = useThePlayer();
  /** What is in the field. Null while there is none. */
  const [typed, setTyped] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /** Rename, which is there while the field is not. */
  const opener = useRef<HTMLButtonElement>(null);
  /** It is to get the focus as the field closes, and not when it comes again with its row. */
  const takesFocus = useRef(false);

  const isOpen = typed !== null;
  useLayoutEffect(() => {
    if (isOpen || !takesFocus.current) return;
    takesFocus.current = false;
    opener.current?.focus();
  }, [isOpen]);
  // Before the browser draws, so that a row that is to leave then is not seen again.
  useLayoutEffect(() => {
    if (!isOpen) return;
    onNaming((ids) => new Set(ids).add(id));
    return () => {
      onNaming((ids) => new Set([...ids].filter((other) => other !== id)));
    };
  }, [isOpen, id, onNaming]);

  const close = () => {
    const at = document.activeElement;
    // Unless that is at work elsewhere by now.
    takesFocus.current = at === document.body || !!row.current?.contains(at);
    setTyped(null);
  };
  const cancel = () => {
    if (isSaving) return;
    player.forgetNotSaved(id);
    close();
  };
  const save = async () => {
    if (isSaving || typed === null) return;
    if (typed.trim() === name) {
      cancel();
      return;
    }
    setIsSaving(true);
    const isSaved = await player.rename(id, typed);
    setIsSaving(false);
    if (isSaved) close();
  };
  return {
    typed,
    setTyped,
    isSaving,
    opener,
    open: () => {
      player.forgetNotSaved(id);
      setTyped(name);
    },
    cancel,
    save: () => void save(),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isComposing(event.nativeEvent)) cancel();
    },
  };
}
