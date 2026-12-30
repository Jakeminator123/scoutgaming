// Engångslänkarna i identity.account_tokens, det inbjudna kontot och valet av lösenord med länk.
import { randomBytes } from 'node:crypto';
import { hashaLosenord, transaktion, type Tx } from '@scout/grund-databas';
import { inre } from './app.ts';
import { KontoFel } from './fel.ts';
import { raknaForsok, slappKonto } from './forsok.ts';
import { avtryck, taBortKaka } from './kaka.ts';
import { hittaKonto, lasKontoEnsamt, namnkrock } from './konto.ts';
import { natnyckel } from './nat.ts';
import { losenordDuger, normaliseraEpost } from './regler.ts';
import { type Yta, ytaFor } from './roller.ts';
import { stangSessioner } from './session.ts';
import { svar } from './svar.ts';
import type { App, Konto, Svar } from './typer.ts';

const TIMME = 3_600_000;
const GILTIG = { invite: 72 * TIMME, reset: 2 * TIMME } as const;
/** 32 byte som base64url. */
const NYCKEL = /^[A-Za-z0-9_-]{43}$/;

/** Bara för grund/bolag. Visningsnamnet är "Inbjuden" tills personen valt ett eget: databasen kräver 2 till 40 tecken. */
export async function skapaInbjudet(
  tx: Tx,
  u: { epost: string; roll: 'admin' | 'operator'; skapadAv: string; nu: Date },
): Promise<{ konto: Konto; lank: string }> {
  const epost = normaliseraEpost(u.epost);
  if (epost === null) throw new KontoFel('ogiltigt');
  const visningsnamn = 'Inbjuden';
  const { rows } = await tx.query<{ id: string }>(
    'INSERT INTO identity.accounts (role, display_name) VALUES ($1, $2) RETURNING id', [u.roll, visningsnamn],
  );
  const { id } = rows[0]!;
  try {
    await tx.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, id]);
  } catch (fel) {
    throw namnkrock(fel);
  }
  const lank = await skapaLank(tx, { kontoId: id, slag: 'invite', skapadAv: u.skapadAv, nu: u.nu });
  return { konto: { id, roll: u.roll, status: 'active', visningsnamn, klart: false }, lank };
}

/**
 * Bara för grund/bolag: en ny länk till ett bolagskonto som inte har valt lösenord. null: lösenordet är redan valt.
 * Kontot låses ensamt, så att en ny inbjudan och ett val av lösenord aldrig korsar varandra.
 */
export async function fornyaInbjudan(tx: Tx, u: { kontoId: string; skapadAv: string; nu: Date }): Promise<string | null> {
  const konto = await lasKontoEnsamt(tx, u.kontoId);
  if (konto?.roll !== 'operator' || konto.status !== 'active') throw new KontoFel('saknas');
  if (konto.sparat !== null) return null;
  return skapaLank(tx, { kontoId: konto.id, slag: 'invite', skapadAv: u.skapadAv, nu: u.nu });
}

const duger = (losenord: string, yta: Yta | null): boolean =>
  yta !== null && losenordDuger(losenord, yta === 'player' ? 'player' : 'personal');

/**
 * Bara för grund/bolag: ytan anropar valjLosenord där. efter är obligatorisk och körs i samma transaktion.
 * En okänd, använd, ersatt eller utgången länk och fel yta ger samma saknas. Ett nej förbrukar aldrig länken.
 */
export async function valjMedLank(
  app: App,
  u: { nyckel: string; losenord: string; ytor: readonly Yta[]; begaran: Request },
  efter: (tx: Tx, konto: Konto, nu: Date) => Promise<void>,
): Promise<Svar> {
  // Vem länken gäller är inte känt än. Här räcker det att lösenordet duger på någon av ytorna.
  if (!u.ytor.some((yta) => duger(u.losenord, yta))) throw new KontoFel('ogiltigt');
  if (!NYCKEL.test(u.nyckel)) throw new KontoFel('saknas');
  const appen = inre(app);
  const nu = appen.nu();
  const pool = await appen.pool();
  const nat = natnyckel(appen.klientadress(u.begaran));
  await raknaForsok(pool, { tak: 'lank.nat', ...nat, nu });
  await raknaForsok(pool, { tak: 'lank.val', nyckel: u.nyckel, nu });
  // Räknas ut innan en anslutning lånas.
  const { salt, hash } = await hashaLosenord(u.losenord);
  const { yta, kontoId } = await transaktion(pool, async (tx) => {
    const digest = avtryck('lank', u.nyckel);
    const [lank] = (await tx.query<{ account_id: string; kind: string }>(
      'SELECT account_id, kind FROM identity.account_tokens WHERE digest = $1 AND expires_at > $2', [digest, nu],
    )).rows;
    const mal = lank ? await lasKontoEnsamt(tx, lank.account_id) : null;
    const malyta = ytaFor(mal?.roll);
    // En inbjudan gäller bara så länge kontot saknar lösenord.
    if (!lank || !mal || mal.status !== 'active' || malyta === null || !u.ytor.includes(malyta)
      || (lank.kind === 'invite' && mal.sparat !== null)) throw new KontoFel('saknas');
    if (!duger(u.losenord, malyta)) throw new KontoFel('ogiltigt');
    // Kontot är låst. Den som väntade på låset med samma länk hittar ingen rad här.
    const { rows } = await tx.query(
      'DELETE FROM identity.account_tokens WHERE digest = $1 AND expires_at > $2 AND account_id = $3 RETURNING digest', [digest, nu, mal.id],
    );
    if (rows.length !== 1) throw new KontoFel('saknas');
    // Databasens trigger höjer epoken, så att kontots sessioner slutar gälla. Raderna tas bort direkt efter.
    await tx.query('UPDATE identity.accounts SET password_salt = $2, password_hash = $3 WHERE id = $1', [mal.id, salt, hash]);
    await stangSessioner(tx, { kontoId: mal.id });
    const konto = await hittaKonto(tx, { id: mal.id });
    if (!konto) throw new KontoFel('lagring');
    await efter(tx, konto, nu);
    return { yta: malyta, kontoId: mal.id };
  });
  // Länken visar att det är ägaren. Lösenordet är redan bytt, så ett fel här ändrar inte svaret.
  await slappKonto(pool, { kontoId, nat: nat.nyckel }).catch(() => {});
  return svar(200, { ok: true }, { kakor: [taBortKaka(yta)] });
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Ger länkens nyckel. Den som anropar har kontot låst ensamt. En äldre länk ersätts med DELETE och INSERT. */
export async function skapaLank(
  tx: Tx,
  u: { kontoId: string; slag: 'invite' | 'reset'; skapadAv: string; nu: Date },
): Promise<string> {
  const nyckel = randomBytes(32).toString('base64url');
  await tx.query('DELETE FROM identity.account_tokens WHERE account_id = $1', [u.kontoId]);
  await tx.query(
    'INSERT INTO identity.account_tokens (digest, account_id, kind, expires_at, created_by) VALUES ($1, $2, $3, $4, $5)',
    [avtryck('lank', nyckel), u.kontoId, u.slag, new Date(u.nu.getTime() + GILTIG[u.slag]), u.skapadAv],
  );
  return nyckel;
}
