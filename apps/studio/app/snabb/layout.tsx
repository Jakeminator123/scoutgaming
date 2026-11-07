import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import styles from './snabb.module.css';

// /studio/snabb (kort adress /snabb): en egen tunn ram utan studions paneler. Rotlayouten ger typsnitt och färger.
// Länken ut ur studion till Admin (utanför basePath /studio, därför inte via studioUrl).
const ADMIN_HOME = '/admin';

export const metadata: Metadata = { title: 'Ny dealer · Scoutgaming', description: 'Skapa en dealer ur ett foto eller en beskrivning.' };

export default function SnabbLayout({ children }: { children: ReactNode }) {
  return <div className={styles.shell}>
    <header className={styles.top}>
      <a className={styles.brand} href={ADMIN_HOME}>Scoutgaming</a>
      <span className={styles.topNote}>Ny dealer</span>
    </header>
    <main className={styles.main}>{children}</main>
  </div>;
}
