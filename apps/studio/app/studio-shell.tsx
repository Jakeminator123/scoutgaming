import type { ReactNode } from 'react';
import { studioUrl } from '../lib/base-path.mjs';
import styles from './snabb/snabb.module.css';

// Studios ram, delad av startsidan och Ny dealer: Studio (till startsidan), sidans namn och Till Admin.
// Länken till Admin ligger utanför basePath /studio, därför inte via studioUrl.
export const ADMIN_HOME = '/admin';

export function StudioShell({ note, children }: { note?: string; children: ReactNode }) {
  return <div className={styles.shell}>
    <header className={styles.top}>
      <a className={styles.brand} href={studioUrl('/')}>Studio</a>
      {note && <span className={styles.topNote}>{note}</span>}
      <a className={styles.topLink} href={ADMIN_HOME}>Till Admin</a>
    </header>
    <main className={styles.main}>{children}</main>
  </div>;
}
