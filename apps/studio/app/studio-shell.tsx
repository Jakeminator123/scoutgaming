import type { ReactNode } from 'react';
import { studioUrl } from '../lib/base-path.mjs';
import styles from './snabb/snabb.module.css';

// Studios ram, delad av startsidan och Ny dealer: Studio (till startsidan), sidans namn och Till Admin.
// Länken till Admin ligger utanför basePath /studio, därför inte via studioUrl.
export const ADMIN_HOME = '/admin';

export function StudioShell({ note, children }: { note?: string; children: ReactNode }) {
  return <div className={styles.shell}>
    <header className={styles.top}>
      {/* Märket vänds till ett liggande spelkort (packages/ui/motion.css); baksidan är dekor, namnet är länkens text. */}
      <a className={`${styles.brand} sg-flip-host`} href={studioUrl('/')}>
        <span className="sg-flip sg-flip--wide"><span className="sg-flip__card">
          <span className="sg-flip__face">Studio</span>
          <span className="sg-flip__back sg-card-back sg-card-back--wide" aria-hidden="true">
            <span className="sg-card-back__index">A<span className="sg-card-back__suit">♠</span></span>
            <svg className="sg-card-back__pip" viewBox="0 0 100 100" focusable="false">
              <path d="M8 22 V8 H22" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M78 8 H92 V22" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M92 78 V92 H78" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M22 92 H8 V78" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M68 36 C68 28, 60 24, 50 24 C40 24, 32 28, 32 36 C32 50, 68 50, 68 64 C68 72, 60 76, 50 76 C40 76, 32 72, 32 64" fill="none" stroke="currentColor" strokeWidth="9.5" strokeLinecap="square" />
            </svg>
            <span className="sg-card-back__index sg-card-back__index--end">A<span className="sg-card-back__suit">♠</span></span>
          </span>
        </span></span>
      </a>
      {note && <span className={styles.topNote}>{note}</span>}
      <a className={styles.topLink} href={ADMIN_HOME}>Till Admin</a>
    </header>
    <main className={styles.main}>{children}</main>
  </div>;
}
