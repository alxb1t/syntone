import { type ReactNode, useMemo, useState } from 'react';

import { START, ViewContext } from './view';

/** Keeps the filters and the order of the table while another place is shown. A reload begins anew. */
export function ViewProvider({ children }: { children: ReactNode }) {
  const [view, change] = useState(START);
  const value = useMemo(() => ({ view, change }), [view]);
  return <ViewContext value={value}>{children}</ViewContext>;
}
