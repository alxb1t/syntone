import { Navigate, Route, Routes } from 'react-router';

import { Library } from './library/Library';
import { Listen } from './listen/Listen';
import { Make } from './make/Make';
import { TopBar } from './shell/TopBar';

/** The three places behind one top bar. The bar stays when the place changes. */
export function App() {
  return (
    <>
      <TopBar />
      <Routes>
        <Route path="/listen" element={<Listen />} />
        <Route path="/library" element={<Library />} />
        <Route path="/make" element={<Make />} />
        <Route path="*" element={<Navigate to="/listen" replace />} />
      </Routes>
    </>
  );
}
