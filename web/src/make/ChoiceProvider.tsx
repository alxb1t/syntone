import { type ReactNode, useCallback, useMemo, useState } from 'react';

import { type Choice, ChoiceContext, NOTHING_CHOSEN } from './choice';

/** Keeps what is chosen on Make while another place is shown, or a session. A reload begins anew. */
export function ChoiceProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(NOTHING_CHOSEN);
  const change = useCallback((changes: (choice: Choice) => Partial<Choice>) => {
    setChoice((choice) => ({ ...choice, ...changes(choice) }));
  }, []);
  const value = useMemo(() => ({ choice, change }), [choice, change]);
  return <ChoiceContext value={value}>{children}</ChoiceContext>;
}
