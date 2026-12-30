// Raderna över vilka arbetare som har haft ett jobbs filer på sin disk. En öppen rad betyder att filer kan ligga kvar, och
// raderingen av en person väntar på svaret. Mappen själv hör till dealerworkern: här skrivs bara det den säger.
import type { Las } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { MITT, mitt } from './ko.ts';
import { kravId } from './las.ts';
import type { Hamtat } from './typer.ts';

/**
 * Öppnar jobbets rad. Anropas och sparas innan den första filen skrivs. Är jobbet inte arbetarens blir det forlorat, och då
 * får inget skrivas. Tar samma arbetare om jobbet blir raden öppen igen, och opened_at står kvar som första gången.
 */
export async function oppnaMapp(db: Las, hamtat: Hamtat, nu: Date): Promise<void> {
  // Låset gör att ingen hinner ta jobbet ifrån arbetaren mellan beviset och raden.
  const { rows } = await db.query(
    `WITH mitt AS (SELECT j.id, j.worker_id FROM studio.jobs j WHERE ${MITT} FOR SHARE OF j)
     INSERT INTO studio.job_workdirs (job_id, worker_id, opened_at) SELECT mitt.id, mitt.worker_id, $5 FROM mitt
     ON CONFLICT (job_id, worker_id) DO UPDATE SET cleared_at = NULL RETURNING job_id`,
    [...mitt(hamtat), nu],
  );
  if (rows.length === 0) throw new JobbFel('forlorat');
}

/**
 * Svarar att mappen är tom. Anropas först när det är läst tillbaka från disken, och går också när jobbet är förlorat.
 * En rad som redan är svarad, eller som aldrig har öppnats, rörs inte. Går klockan efter blir tiden den då raden öppnades.
 */
export async function svaraTom(db: Las, { jobbId, arbetare, nu }: { jobbId: string; arbetare: string; nu: Date }): Promise<void> {
  kravId(jobbId, 'jobbId');
  await db.query(
    `UPDATE studio.job_workdirs SET cleared_at = greatest(opened_at, $3)
     WHERE job_id = $1 AND worker_id = $2 AND cleared_at IS NULL`,
    [jobbId, arbetare, nu],
  );
}

/** Jobben vars mappar arbetaren inte har svarat för, den äldsta först. */
export async function lasOppnaMappar(db: Las, arbetare: string): Promise<readonly string[]> {
  const { rows } = await db.query<{ job_id: string }>(
    'SELECT job_id FROM studio.job_workdirs WHERE worker_id = $1 AND cleared_at IS NULL ORDER BY opened_at, job_id',
    [arbetare],
  );
  return rows.map((rad) => rad.job_id);
}
