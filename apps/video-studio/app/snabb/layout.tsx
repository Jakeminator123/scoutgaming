import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Ambient, Mark } from '../../scene/chrome';
import styles from './snabb.module.css';

// /skapa/snabb (kort adress /snabb): en egen tunn ram utan studions paneler. Rotlayouten ger typsnitt och färger.
// Länken ut ur studion till Admin (utanför basePath /skapa, därför inte via skapaUrl).
const ADMIN_HOME = '/admin';

export const metadata: Metadata = { title: 'Ny dealer · Scoutgaming', description: 'Skapa en dealer ur ett foto eller en beskrivning.' };

export default function SnabbLayout({ children }: { children: ReactNode }) {
  return <div className={styles.shell}>
    <Ambient />
    <header className={styles.top}>
      <a className={styles.brand} href={ADMIN_HOME}><Mark /><span>Scoutgaming</span></a>
      <span className={styles.topNote}>Ny dealer</span>
    </header>
    <main className={styles.main}>{children}</main>
  </div>;
}
