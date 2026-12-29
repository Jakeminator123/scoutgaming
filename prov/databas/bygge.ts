// Stegen från en tom server till en färdig databas. PGlite och den riktiga servern går samma väg.
import type { Databaspool, Fragare } from '@scout/grund-databas';
import { installera } from '@scout/grund-databas/installera';
import { lasRollfil } from '@scout/grund-databas/roller';

/** Får skapa roller och databaser men är inte superanvändare, precis som ägarkontot i molnet. */
export const MOLNAGARE = 'provagare';

/** Skapar de sex rollerna i en ny server. som() ger en pool som är inloggad som rollen. */
export async function skapaRoller(admin: Fragare, molnagare: Fragare, verifierare?: string): Promise<void> {
  const losenord = verifierare === undefined ? '' : ` PASSWORD '${verifierare}'`;
  await admin.query(`CREATE ROLE ${MOLNAGARE} LOGIN CREATEROLE CREATEDB NOSUPERUSER${losenord}`);
  await molnagare.query(await lasRollfil('01-roller'));
}

/** Ger databasen till migrator och stänger den för alla andra. Följer inte med en kopia av mallen. */
export async function overlamna(molnagare: Fragare): Promise<void> {
  await molnagare.query(await lasRollfil('02-overlamning'));
}

export async function laggInSchemat(migrator: Databaspool, vard: string, databas: string): Promise<void> {
  const plan = await installera(migrator, {
    mal: { vard, databas, roll: 'migrator' },
    bekrafta: true,
    commit: '0'.repeat(40),
  });
  if (!plan.klar) {
    throw new Error(`Grundschemat blev inte klart: ${[...plan.hinder, ...plan.rattigheter].join('; ')}`);
  }
}
