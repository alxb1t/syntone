import { Navigate, Outlet, Route, Routes } from 'react-router';

import { Library } from './library/Library';
import { Listen } from './listen/Listen';
import { Make } from './make/Make';
import { PlayerProvider } from './player/PlayerProvider';
import { Sample } from './sample/Sample';
import { TopBar } from './shell/TopBar';

/**
 * The three places behind one top bar, which stays when the place changes, as the player does; and the sample page,
 * without it.
 */
export function App() {
  return (
    <PlayerProvider>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/listen" element={<Listen />} />
          <Route path="/library" element={<Library />} />
          <Route path="/make" element={<Make />} />
        </Route>
        <Route path="/sample" element={<Sample />} />
        <Route path="*" element={<Navigate to="/listen" replace />} />
      </Routes>
    </PlayerProvider>
  );
}

function Shell() {
  return (
    <>
      <TopBar />
      <Outlet />
    </>
  );
}
