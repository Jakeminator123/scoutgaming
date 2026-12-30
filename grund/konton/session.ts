// Utfärdar, läser och tar bort rader i identity.sessions. En aktör kommer bara härifrån.
import { randomUUID } from 'node:crypto';
import type { Las, Losenordshash, Tx } from '@scout/grund-databas';
import { markeraLast } from './aktor.ts';
import { KontoFel } from './fel.ts';
import { avtryck, lasKaka, LIVSLANGD, nyNyckel, sattKaka } from './kaka.ts';
import { type Vy, vyerFor, type Yta, ytaFor } from './roller.ts';
import type { Aktor, AktorFor } from './typer.ts';

/** Tar kontots lås och sedan raden, båda delat. Med sparat jämförs lösenordets avtryck igen, så att ett byte mellan prövning och session märks. */
export async function utfardaSession(
  tx: Tx,
  u: { kontoId: string; yta: Yta; nu: Date; sparat?: Losenordshash },
): Promise<{ kaka: string }> {
  // Kontots lås först, som i lasOmAktor. Annars går en ny inloggning före utloggningen eller lösenordsbytet som väntar.
  await tx.query('SELECT pg_advisory_xact_lock_shared(8, hashtext($1))', [u.kontoId.toLowerCase()]);
  const [konto] = (await tx.query(
    'SELECT role, status, epoch, password_salt, password_hash FROM identity.accounts WHERE id = $1 FOR SHARE', [u.kontoId],
  )).rows;
  if (!konto || konto.status !== 'active' || ytaFor(konto.role) !== u.yta
    // Utan lösenord är kontot en öppen inbjudan.
    || konto.password_hash === null
    || (u.sparat && (konto.password_salt !== u.sparat.salt || konto.password_hash !== u.sparat.hash))) {
    throw new KontoFel('ej_inloggad');
  }
  const nyckel = nyNyckel();
  await tx.query('INSERT INTO identity.sessions (digest, account_id, surface, epoch, expires_at) VALUES ($1, $2, $3, $4, $5)', [
    avtryck(u.yta, nyckel), u.kontoId, u.yta, konto.epoch, new Date(u.nu.getTime() + LIVSLANGD[u.yta] * 1000),
  ]);
  return { kaka: sattKaka(u.yta, nyckel) };
}

type Sessionsrad = {
  account_id: string;
  epoch: number;
  expires_at: Date;
  role: string;
  status: string;
  kontots_epok: number;
  display_name: string;
};

/** Kastar ej_inloggad, eller nekad för en vy som rollen saknar. Ett databasfel går vidare: det är aldrig utloggad. */
export async function lasAktor<Y extends Yta>(
  db: Las,
  huvuden: Headers,
  val: { nu: Date; begaran?: string } & (Y extends 'scout' ? { yta: Y; vy: Vy | 'valfri' } : { yta: Y }),
): Promise<AktorFor<Y>> {
  const nyckel = lasKaka(huvuden, val.yta);
  if (nyckel === null) throw new KontoFel('ej_inloggad');
  const session = avtryck(val.yta, nyckel);
  // En enda fråga, så att kontot och sessionen är lästa i samma ögonblick.
  const [rad] = (await db.query<Sessionsrad>(
    `SELECT s.account_id, s.epoch, s.expires_at, a.role, a.status, a.epoch AS kontots_epok, a.display_name
     FROM identity.sessions s JOIN identity.accounts a ON a.id = s.account_id
     WHERE s.digest = $1 AND s.surface = $2 AND s.expires_at > $3`,
    [session, val.yta, val.nu],
  )).rows;
  if (!rad || rad.status !== 'active' || rad.epoch !== rad.kontots_epok || ytaFor(rad.role) !== val.yta) {
    throw new KontoFel('ej_inloggad');
  }
  const grund = {
    slag: val.yta,
    kontoId: rad.account_id,
    namn: rad.display_name,
    session,
    epok: rad.epoch,
    gallerTill: rad.expires_at,
    begaran: val.begaran ?? randomUUID(),
  };
  const vy = val.yta === 'scout' ? { roll: rad.role, vy: valjVy(rad.role, (val as { vy?: unknown }).vy) } : {};
  const aktor = Object.freeze({ ...grund, ...vy }) as Aktor;
  markeraLast(db, aktor);
  return aktor as AktorFor<Y>;
}

function valjVy(roll: string, begard: unknown): Vy {
  const vyer = vyerFor(roll);
  const vy = begard === 'valfri' ? vyer[0] : vyer.find((egen) => egen === begard);
  if (vy === undefined) throw new KontoFel('nekad');
  return vy;
}

/** session är avtrycket ur aktören, aldrig nyckeln. Med kontoId är kontot redan låst ensamt. */
export async function stangSessioner(tx: Tx, val: { kontoId: string } | { session: string }): Promise<void> {
  if ('session' in val) await tx.query('DELETE FROM identity.sessions WHERE digest = $1', [val.session]);
  else await tx.query('DELETE FROM identity.sessions WHERE account_id = $1', [val.kontoId]);
}
