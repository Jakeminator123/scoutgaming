// Scouts egna konton: lista, bjud in, skicka om, byt roll och ta bort. Varje funktion prövar rätten själv, också när
// rutten redan har gjort det. Ingen ändrar sig själv, och den sista administratören går inte att ta bort.
import type { Las, Tx } from '@scout/grund-databas';
import { kravScoutratt, lasOmAktor } from './aktor.ts';
import { KontoFel } from './fel.ts';
import { kontotsEpost, lasKontoEnsamt, NAMNLOS, UUID } from './konto.ts';
import { skapaInbjudet, skapaLank } from './lank.ts';
import { maskeraEpost, normaliseraEpost } from './regler.ts';
import { type Ratt, type Roll, ytaFor } from './roller.ts';
import { stangSessioner } from './session.ts';
import type { Brev, Inloggningskonto, Journalskrivare, Konto, ScoutAktor } from './typer.ts';

/** Den enda roll som går att dela ut. chief och developer finns i databasen men delas inte ut än. */
const UTDELAD = 'admin';

export async function lasScoutkonton(db: Las, aktor: ScoutAktor): Promise<readonly (Konto & { epost: string | null })[]> {
  kravScoutratt(db, aktor, 'konto.lasa');
  const { rows } = await db.query<Konto & { epost: string | null }>(
    `SELECT a.id, a.role AS roll, a.status, a.display_name AS visningsnamn, a.password_hash IS NOT NULL AS klart,
       (SELECT min(l.name_key) FROM identity.account_logins l WHERE l.account_id = a.id AND l.kind = 'email') AS epost
     FROM identity.accounts a
     WHERE a.role IN ('admin', 'chief', 'developer') AND a.status <> 'closed'
     ORDER BY a.created_at, a.id`,
  );
  return rows;
}

/**
 * Visningsnamnen på de av id:na som är Scouts egna konton, för studions listor över vem som beställde och godkände. Ett annat id
 * saknas i svaret: en spelares och ett bolags konto går inte att skilja från ett som inte finns. Ett stängt konto är med, för
 * raden pekar på det. null är ett Scoutkonto som inte har valt ett namn, och det gäller varje inbjudet konto: säg aldrig
 * platshållaren som ett namn. Inloggningsnamn läser den aldrig, och ett visningsnamn som är en e-postadress maskeras.
 */
export async function lasScoutnamn(db: Las, aktor: ScoutAktor, ids: readonly string[]): Promise<ReadonlyMap<string, string | null>> {
  kravScoutratt(db, aktor, 'innehall.lasa');
  const { rows } = await db.query<{ id: string; visningsnamn: string }>(
    `SELECT a.id, a.display_name AS visningsnamn FROM identity.accounts a
     WHERE a.id = ANY($1::uuid[]) AND a.role IN ('admin', 'chief', 'developer')`,
    [ids.filter((id) => UUID.test(id))],
  );
  const namnet = (namn: string): string | null => {
    if (namn === NAMNLOS) return null;
    return normaliseraEpost(namn) === null ? namn : maskeraEpost(namn);
  };
  return new Map(rows.map(({ id, visningsnamn }) => [id, namnet(visningsnamn)]));
}

export async function bjudInScout(
  tx: Tx,
  aktor: ScoutAktor,
  u: { epost: string; roll: Roll },
  journal: Journalskrivare,
): Promise<Brev> {
  const epost = normaliseraEpost(u.epost);
  if (epost === null || u.roll !== UTDELAD) throw new KontoFel('ogiltigt');
  const nu = await oppna(tx, aktor, 'konto.bjud_in');
  const { konto, lank } = await skapaInbjudet(tx, { epost, roll: UTDELAD, skapadAv: aktor.kontoId, nu });
  await skriv(tx, aktor, journal, 'account.invited', konto.id, { epost: maskeraEpost(epost), roll: UTDELAD });
  return { till: epost, slag: 'invite', lank, mottagare: 'scout' };
}

/** En ny inbjudan till den som inte har valt lösenord, annars en återställning. Den gamla länken slutar gälla. */
export async function skickaOm(tx: Tx, aktor: ScoutAktor, u: { kontoId: string }, journal: Journalskrivare): Promise<Brev> {
  const nu = await oppna(tx, aktor, 'konto.bjud_in');
  const mal = await lasMal(tx, u.kontoId);
  if (mal.status !== 'active') throw new KontoFel('stangt');
  const till = await kontotsEpost(tx, mal.id);
  if (till === null) throw new KontoFel('ogiltigt');
  const slag = mal.sparat ? 'reset' : 'invite';
  const lank = await skapaLank(tx, { kontoId: mal.id, slag, skapadAv: aktor.kontoId, nu });
  await skriv(tx, aktor, journal, 'account.link_sent', mal.id, { epost: maskeraEpost(till), slag });
  return { till, slag, lank, mottagare: 'scout' };
}

export async function bytRoll(
  tx: Tx,
  aktor: ScoutAktor,
  u: { kontoId: string; roll: Roll },
  journal: Journalskrivare,
): Promise<void> {
  if (u.roll !== UTDELAD) throw new KontoFel('ogiltigt');
  await oppna(tx, aktor, 'konto.roll');
  const mal = await lasMal(tx, u.kontoId, aktor);
  if (mal.roll === u.roll) return;
  // Databasens trigger höjer epoken, så att kontots sessioner slutar gälla. Raderna tas bort direkt efter.
  await tx.query('UPDATE identity.accounts SET role = $2 WHERE id = $1', [mal.id, u.roll]);
  await stangSessioner(tx, { kontoId: mal.id });
  await skriv(tx, aktor, journal, 'account.role', mal.id, { fran: mal.roll, till: u.roll });
}

/** Raden finns kvar som stängd, eftersom journalen pekar på den. E-posten blir ledig för en ny inbjudan. */
export async function taBortScout(tx: Tx, aktor: ScoutAktor, u: { kontoId: string }, journal: Journalskrivare): Promise<void> {
  await oppna(tx, aktor, 'konto.tabort');
  const mal = await lasMal(tx, u.kontoId, aktor);
  if (kanLoggaInSomAdmin(mal) && (await andraAdmin(tx, mal.id)) === 0) throw new KontoFel('sista_admin');
  const epost = await kontotsEpost(tx, mal.id);
  await tx.query("UPDATE identity.accounts SET status = 'closed', closed_at = now() WHERE id = $1", [mal.id]);
  await tx.query('DELETE FROM identity.account_tokens WHERE account_id = $1', [mal.id]);
  await stangSessioner(tx, { kontoId: mal.id });
  await tx.query('DELETE FROM identity.account_logins WHERE account_id = $1', [mal.id]);
  await skriv(tx, aktor, journal, 'account.removed', mal.id, { roll: mal.roll, epost: epost && maskeraEpost(epost) });
}

/**
 * Först låset som alla ändringar av Scouts konton köar på, sedan aktörens konto och session. Utan kön kunde två
 * administratörer ta bort varandra och lämna Scout utan någon. Ger databasens tid, som länkens giltighet räknas från.
 */
async function oppna(tx: Tx, aktor: ScoutAktor, ratt: Ratt): Promise<Date> {
  await tx.query('SELECT pg_advisory_xact_lock(2, 0)');
  await lasOmAktor(tx, aktor);
  kravScoutratt(tx, aktor, ratt);
  const { rows } = await tx.query<{ nu: Date }>('SELECT clock_timestamp() AS nu');
  return rows[0]!.nu;
}

/** Låser målkontot. Med aktör nekas den som pekar på sig själv. Ett konto utanför Scout finns inte härifrån sett. */
async function lasMal(tx: Tx, kontoId: string, aktor?: ScoutAktor): Promise<Inloggningskonto> {
  const mal = await lasKontoEnsamt(tx, kontoId);
  if (!mal || ytaFor(mal.roll) !== 'scout') throw new KontoFel('saknas');
  if (mal.id === aktor?.kontoId) throw new KontoFel('nekad');
  if (mal.status === 'closed') throw new KontoFel('stangt');
  return mal;
}

const kanLoggaInSomAdmin = ({ roll, status, sparat }: Inloggningskonto): boolean =>
  roll === 'admin' && status === 'active' && sparat !== null;

async function andraAdmin(tx: Tx, utom: string): Promise<number> {
  const { rows } = await tx.query<{ antal: number }>(
    `SELECT count(*) AS antal FROM identity.accounts
     WHERE role = 'admin' AND status = 'active' AND password_hash IS NOT NULL AND id <> $1`,
    [utom],
  );
  return rows[0]!.antal;
}

const skriv = (tx: Tx, aktor: ScoutAktor, journal: Journalskrivare, handling: string, id: string, detalj: object): Promise<void> =>
  journal(tx, {
    operatorId: null, aktor, handling, slag: 'account', id, fore: null, efter: null, detalj, requestId: aktor.begaran,
  });
