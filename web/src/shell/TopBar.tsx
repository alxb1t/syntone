import { NavLink } from 'react-router';

import { SessionPill } from '../parts';
import styles from './TopBar.module.css';

export function TopBar() {
  return (
    <header className={styles.bar}>
      <div className={styles.wordmark}>syntone</div>
      <nav aria-label="Places" className={styles.places}>
        <NavLink to="/listen">Listen</NavLink>
        <NavLink to="/library">Library</NavLink>
        <NavLink to="/make">Make</NavLink>
      </nav>
      <div className={styles.session}>
        <SessionPill state="idle" />
      </div>
    </header>
  );
}
