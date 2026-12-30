// Försökstaken i identity.login_attempts. Räkningen görs på poolen, aldrig inne i en öppen transaktion.
//
// Försöket räknas innan något prövas, i en enda sats. Därför ger en tillbakarullad inloggning aldrig en gissning till,
// två samtidiga försök får aldrig samma plats, och två nycklar kan inte låsa fast varandra. Ett databasfel nekar.
import { createHash } from 'node:crypto';
import type { Databaspool } from '@scout/grund-databas';
import { KontoFel } from './fel.ts';
import type { Raknat, Taknamn } from './typer.ts';

const MINUT = 60_000;

/**
 * Fönstret börjar vid det första försöket och flyttas inte av nästa.
 * Ett konto har två tak vid inloggningen: ett från varje nät och ett högre från alla tillsammans. Med bara ett kunde vem
 * som helst låsa ut ägaren genom att gissa fel tio gånger i kvarten.
 */
const TAK: Readonly<Record<Taknamn, { readonly hogst: number; readonly fonster: number }>> = {
  'inloggning.konto': { hogst: 50, fonster: 15 * MINUT },
  'inloggning.kontonat': { hogst: 10, fonster: 15 * MINUT },
  'inloggning.nat': { hogst: 100, fonster: 15 * MINUT },
  'lank.begaran': { hogst: 3, fonster: 15 * MINUT },
  'lank.val': { hogst: 10, fonster: 15 * MINUT },
  'lank.nat': { hogst: 10, fonster: 15 * MINUT },
  'registrering.skapade': { hogst: 20, fonster: 60 * MINUT },
  'registrering.forsok': { hogst: 60, fonster: 60 * MINUT },
  'inbjudan.person': { hogst: 5, fonster: 60 * MINUT },
};
const LANGSTA_FONSTER = Math.max(...Object.values(TAK).map(({ fonster }) => fonster));

/** Alla som saknar en läsbar adress delar på ett tak. */
const OKANT_GANGER = 10;
const STADA_HOGST = 100;

/** Takets namn ingår, så att två tak aldrig delar rad. Tabellen visar varken namn, id eller adress. */
const avtryck = (tak: Taknamn, nyckel: string): string => createHash('sha256').update(`${tak}:${nyckel}`).digest('hex');

/** Namnet och e-posten för samma konto ger samma nyckel. Ett okänt namn räknas på namnet. */
export const kontonyckel = (vem: { id: string } | { namn: string }): string => ('id' in vem ? `konto:${vem.id}` : `namn:${vem.namn}`);

/** Kontot från ett visst nät. nat är nyckeln ur natnyckel. */
export const kontonatnyckel = (konto: string, nat: string): string => `${konto}|${nat}`;

/** En rad som är äldre än det längsta fönstret betyder ingenting längre. Rader som någon annan håller hoppas över. */
async function stadaUtgangna(pool: Databaspool, nu: Date): Promise<void> {
  await pool.query(
    `DELETE FROM identity.login_attempts WHERE key_digest IN (
       SELECT key_digest FROM identity.login_attempts WHERE window_started_at <= $1
       ORDER BY window_started_at LIMIT ${STADA_HOGST} FOR UPDATE SKIP LOCKED)`,
    [new Date(nu.getTime() - LANGSTA_FONSTER)],
  );
}

/** Kastar for_manga när taket är nått. Ett okänt nät delas av alla och får tio gånger så mycket. */
export async function raknaForsok(
  pool: Databaspool,
  u: { tak: Taknamn; nyckel: string; nu: Date; okant?: boolean },
): Promise<Raknat> {
  const { hogst, fonster } = TAK[u.tak];
  const antal = u.okant ? hogst * OKANT_GANGER : hogst;
  const raknat: Raknat = { tak: u.tak, avtryck: avtryck(u.tak, u.nyckel) };
  // Räknaren stannar ett steg över taket. Den är därför aldrig lägre än antalet försök som har släppts fram.
  const { rows } = await pool.query<{ failures: number; window_started_at: Date }>(
    `INSERT INTO identity.login_attempts AS rad (key_digest, failures, window_started_at) VALUES ($1, 1, $2)
     ON CONFLICT (key_digest) DO UPDATE SET
       failures = CASE WHEN rad.window_started_at <= $3 THEN 1 ELSE LEAST(rad.failures, $4::integer) + 1 END,
       window_started_at = CASE WHEN rad.window_started_at <= $3 THEN $2 ELSE rad.window_started_at END
     RETURNING failures, window_started_at`,
    [raknat.avtryck, u.nu, new Date(u.nu.getTime() - fonster), antal],
  );
  const rad = rows[0];
  if (!rad) throw new KontoFel('lagring');
  if (rad.failures > antal) {
    const kvar = rad.window_started_at.getTime() + fonster - u.nu.getTime();
    throw new KontoFel('for_manga', { vanta: Math.max(1, Math.ceil(kvar / 1000)) });
  }
  // Tabellen växer bara när ett fönster börjar, så då räcker det att städa.
  if (rad.failures === 1) await stadaUtgangna(pool, u.nu);
  return raknat;
}

/** Ett försök mindre. */
export async function lamnaTillbaka(pool: Databaspool, raknat: Raknat): Promise<void> {
  await pool.query('UPDATE identity.login_attempts SET failures = failures - 1 WHERE key_digest = $1 AND failures > 0', [
    raknat.avtryck,
  ]);
}

export async function nollstall(pool: Databaspool, raknat: Raknat): Promise<void> {
  await pool.query('DELETE FROM identity.login_attempts WHERE key_digest = $1', [raknat.avtryck]);
}

/** Efter ett nytt lösenord: inloggningens två räkningar på kontot börjar om, den från det egna nätet och den från alla. */
export async function slappKonto(pool: Databaspool, u: { kontoId: string; nat: string }): Promise<void> {
  const konto = kontonyckel({ id: u.kontoId });
  await pool.query('DELETE FROM identity.login_attempts WHERE key_digest = ANY($1::text[])', [
    [avtryck('inloggning.konto', konto), avtryck('inloggning.kontonat', kontonatnyckel(konto, u.nat))],
  ]);
}
