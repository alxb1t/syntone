import type { ComponentProps } from 'react';

import { Button } from '../parts';

interface AskProps extends ComponentProps<typeof Button> {
  onClick: () => void;
  /** The server has not answered yet, or does what it was asked. */
  waits: boolean;
}

/** A button that asks something of the server, once at a time. While it waits it keeps the focus: a disabled one would
 * lose it. */
export function Ask({ waits, onClick, children, ...rest }: AskProps) {
  return (
    <Button {...rest} aria-disabled={waits} onClick={waits ? undefined : onClick}>
      <span>{children}</span>
    </Button>
  );
}
