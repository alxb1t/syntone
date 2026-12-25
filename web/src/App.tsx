import { Navigate, Outlet, Route, Routes } from 'react-router';

import { Library } from './library/Library';
import { Listen } from './listen/Listen';
import { ChoiceProvider } from './make/ChoiceProvider';
import { Make } from './make/Make';
import { Sample } from './sample/Sample';
import { SessionProvider } from './session/SessionProvider';
import { TopBar } from './shell/TopBar';

/** The three places behind one top bar, which stays when the place changes; and the sample page, without it. */
export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/listen" element={<Listen />} />
        <Route path="/library" element={<Library />} />
        <Route path="/make" element={<Make />} />
      </Route>
      <Route path="/sample" element={<Sample />} />
      <Route path="*" element={<Navigate to="/listen" replace />} />
    </Routes>
  );
}

function Shell() {
  return (
    <SessionProvider>
      <ChoiceProvider>
        <TopBar />
        <Outlet />
      </ChoiceProvider>
    </SessionProvider>
  );
}
