import { Navigate, Outlet, Route, Routes, useMatch } from 'react-router';

import { Audition } from './audition/Audition';
import { AuditionProvider } from './audition/AuditionProvider';
import { Library } from './library/Library';
import { ViewProvider } from './library/ViewProvider';
import { Listen } from './listen/Listen';
import { ChoiceProvider } from './make/ChoiceProvider';
import { Make } from './make/Make';
import { QuestionProvider } from './parts';
import { useKeys } from './player/keys';
import { NewTracks } from './player/NewTracks';
import { PlayerBar } from './player/PlayerBar';
import { PlayerProvider } from './player/PlayerProvider';
import { Sample } from './sample/Sample';
import { SessionProvider } from './session/SessionProvider';
import { TopBar } from './shell/TopBar';
import { usePlaceFocus } from './shell/usePlaceFocus';

/**
 * The three places behind one top bar, which stays when the place changes, as the player does; and the sample page,
 * without it. The player has a bar where the page is not the player itself.
 */
export function App() {
  return (
    <PlayerProvider>
      <QuestionProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/listen" element={<Listen />} />
            <Route path="/library" element={<Library />} />
            <Route path="/make" element={<Make />} />
            <Route path="/make/audition" element={<Audition />} />
          </Route>
          <Route path="/sample" element={<Sample />} />
          <Route path="*" element={<Navigate to="/listen" replace />} />
        </Routes>
      </QuestionProvider>
    </PlayerProvider>
  );
}

function Shell() {
  useKeys();
  usePlaceFocus();
  const isListen = useMatch('/listen');
  return (
    <SessionProvider>
      <NewTracks />
      <ChoiceProvider>
        <AuditionProvider>
          <TopBar />
          <ViewProvider>
            <Outlet />
          </ViewProvider>
          {!isListen && <PlayerBar />}
        </AuditionProvider>
      </ChoiceProvider>
    </SessionProvider>
  );
}
