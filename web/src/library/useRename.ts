import { type KeyboardEvent, type RefObject, useLayoutEffect, useState } from 'react';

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
  /** Rename is to get the focus when it comes back, unless that is at work elsewhere by then. */
  const [takesFocus, setTakesFocus] = useState(false);

  const isOpen = typed !== null;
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
    setTakesFocus(at === document.body || !!row.current?.contains(at));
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
    takesFocus,
    open: () => {
      player.forgetNotSaved(id);
      setTyped(name);
    },
    cancel,
    save: () => void save(),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isComposing(event)) cancel();
    },
  };
}

/** The key is for the input method, which writes for example Japanese. */
const isComposing = ({ nativeEvent }: KeyboardEvent) =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- in Safari the key that ends it has only this number
  nativeEvent.isComposing || nativeEvent.keyCode === 229;
