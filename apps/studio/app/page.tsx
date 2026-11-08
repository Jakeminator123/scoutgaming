// /studio: Studios ingång, i samma ram och kolumn som Ny dealer (/studio/snabb). Det enda verktyget här är Ny dealer;
// bordsstandarden och snabbkedjan gör jobbet. Den gamla adressen /skapa leder hit (next.config.mjs).
import { studioUrl } from '../lib/base-path.mjs';
import { ADMIN_HOME, StudioShell } from './studio-shell';
import styles from './snabb/snabb.module.css';

export const dynamic = 'force-dynamic';

export default function Overview() {
  return <StudioShell>
    <section className={`${styles.view} ${styles.home}`}>
      <p className={styles.eyebrow}>Studio</p>
      <h1 className={styles.title}>Gör en ny dealer</h1>
      <p className={styles.lead}>Ett foto eller några ord blir en dealer med alla klipp. Sedan sätter du dealern vid ett bord i Admin.</p>
      <div className={styles.actions}>
        <a className={styles.primary} href={studioUrl('/snabb')}>Ny dealer</a>
        <a className={styles.secondary} href={ADMIN_HOME}>Till Admin</a>
      </div>
      <p className={styles.hint}>Bakgrund, bord och stol väljer du i Admin.</p>
    </section>
  </StudioShell>;
}
