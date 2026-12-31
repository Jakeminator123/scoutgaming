// Hjälpen till klickproven av registreringen i spelaren.test.ts: läser vad som sparades, som migrator. Filen har inga egna prov.
import type { Databaspool } from '@scout/grund-databas';

export type Sparad = {
  konto: { roll: string; sprak: string | null; bolag: string; valuta: string; saldo: number; status: string };
  /** Varje rad i bokföringen, i ordning. En ny spelare har exakt en. */
  rader: readonly { slag: string; belopp: number; efter: number }[];
};

/** Startkrediten, skriven en gång till här: hade provet läst den ur koden hade fel belopp aldrig synts. */
export const STARTKREDIT = 100_000;
/** Raderna som en ny spelare ska ha. En startkredit till är en rad till. */
export const EN_STARTKREDIT = [{ slag: 'start_credit', belopp: STARTKREDIT, efter: STARTKREDIT }] as const;

/** Spelaren bakom ett användarnamn, med bolagets adress i lobbyn. null: namnet är ledigt eller hör till ett annat slags konto. */
export async function lasSparad(pool: Databaspool, namn: string): Promise<Sparad | null> {
  const { rows } = await pool.query<Sparad['konto'] & { id: string }>(
    `SELECT a.id, a.role AS roll, a.locale AS sprak, o.slug AS bolag, p.currency AS valuta, p.balance_minor AS saldo, p.status
     FROM identity.account_logins l JOIN identity.accounts a ON a.id = l.account_id
       JOIN play.players p ON p.id = a.id JOIN identity.operators o ON o.id = p.operator_id
     WHERE l.name_key = $1`,
    [namn],
  );
  const [rad] = rows;
  if (!rad) return null;
  const { id, ...konto } = rad;
  const { rows: rader } = await pool.query<Sparad['rader'][number]>(
    'SELECT kind AS slag, amount_minor AS belopp, balance_after_minor AS efter FROM play.ledger WHERE player_id = $1 ORDER BY id',
    [id],
  );
  return { konto, rader };
}

export type Allt = Readonly<Record<'konton' | 'namn' | 'sessioner' | 'journal' | 'spelare' | 'rader' | 'saldon', number>>;

/** Allt en registrering kan lämna efter sig, i hela databasen. Försöksräkningen är inte med: den ska växa också vid ett nej. */
export async function raknaAllt(pool: Databaspool): Promise<Allt> {
  const { rows } = await pool.query<Allt>(`SELECT
    (SELECT count(*) FROM identity.accounts)::int AS konton, (SELECT count(*) FROM identity.account_logins)::int AS namn,
    (SELECT count(*) FROM identity.sessions)::int AS sessioner, (SELECT count(*) FROM identity.journal)::int AS journal,
    (SELECT count(*) FROM play.players)::int AS spelare, (SELECT count(*) FROM play.ledger)::int AS rader,
    (SELECT coalesce(sum(balance_minor), 0) FROM play.players)::float8 AS saldon`);
  return rows[0]!;
}

/** Så mycket mer det ska finnas efter en ny spelare, med en inloggning. */
export const medEnTill = (fore: Allt): Allt => ({
  konton: fore.konton + 1, namn: fore.namn + 1, sessioner: fore.sessioner + 1, journal: fore.journal + 1,
  spelare: fore.spelare + 1, rader: fore.rader + 1, saldon: fore.saldon + STARTKREDIT,
});

export async function sattBolagslage(pool: Databaspool, slug: string, lage: 'suspended' | 'removed'): Promise<void> {
  const { rowCount } = await pool.query('UPDATE identity.operators SET status = $2 WHERE slug = $1', [slug, lage]);
  if (rowCount !== 1) throw new Error(`Bolaget ${slug} finns inte.`);
}

/** Tillbaka till öppet. Databasen släpper aldrig tillbaka ett borttaget bolag, så spärren är av medan raden ställs om. */
export async function oppnaBolagetIgen(pool: Databaspool, slug: string): Promise<void> {
  const uttag = await pool.connect();
  try {
    await uttag.query('BEGIN');
    await uttag.query('ALTER TABLE identity.operators DISABLE TRIGGER operator_guard');
    await uttag.query("UPDATE identity.operators SET status = 'active' WHERE slug = $1", [slug]);
    await uttag.query('ALTER TABLE identity.operators ENABLE TRIGGER operator_guard');
    await uttag.query('COMMIT');
  } catch (fel) {
    await uttag.query('ROLLBACK').catch(() => {});
    throw fel;
  } finally {
    uttag.release();
  }
}
