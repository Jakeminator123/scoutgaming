// Det som flera provfiler här delar: fixturen i en databas, en app, riktiga aktörer och anrop genom en rutt.
import type { TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { type Databaspool, type Rad, type Roll, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { type Aktor, type App, type Brev, type Rutt, skapaApp, type Vy } from '@scout/grund-konton';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { laggInFixtur } from '@scout/prov-fixtur';
import { provaktor, type Provperson } from '@scout/prov-fixtur/aktor';

export const URSPRUNG = 'https://prov.example';
const LANKVAG = '/valj-losenord';

export type Varld = {
  /** Ordnar data och läser facit. Bevisar aldrig en rättighet. */
  admin: Databaspool;
  webb: Databaspool;
  /** Går som webb, med riktig klocka. Fixturens klocka är 2030, men länkarnas tid kommer ur databasens. */
  app: App;
  /** Breven som appens mejl har fått, i ordning. */
  brev: Brev[];
  /** I PostgreSQL ger varje anrop en ny pool med högst åtta anslutningar. */
  som(roll: Roll): Databaspool;
  /** En ny riktig inloggning varje gång, och den tar en stund. Spara aktören i provet. */
  aktor(vem: Provperson, vy?: Vy): Promise<{ aktor: Aktor; huvuden: Headers }>;
};

/** PGlite, eller en egen databas i PostgreSQL med riktig. Lås och samtidighet syns bara där. */
export async function varld(t: TestContext, val: { riktig?: boolean } = {}): Promise<Varld> {
  let db: { admin: Databaspool; som(roll: Roll): Databaspool };
  if (val.riktig) db = await nyProvdatabas(t);
  else {
    const { pool, som } = await nyPglite(t);
    db = { admin: pool, som };
  }
  await laggInFixtur(db.admin);

  const webb = db.som('webb');
  const brev: Brev[] = [];
  const app = skapaApp({
    ursprung: URSPRUNG,
    pool: async () => webb,
    mejl: {
      async skicka(ett) {
        brev.push(ett);
        return { skickat: true };
      },
    },
    lankvag: LANKVAG,
    sidor: [{ vag: LANKVAG, sok: ['t'] }, { vag: '/spelbolag/[bolag]', sok: [] }],
    klientadress: () => '203.0.113.1',
    logg: () => {},
  });
  // Inloggningarna går genom samma pool som resten av provet.
  const inloggning = { som: () => webb };
  return {
    admin: db.admin, webb, app, brev, som: (roll) => db.som(roll),
    aktor: (vem, vy) => provaktor(inloggning, vem, vy ? { vy } : {}),
  };
}

/** En skrivande transaktion som rollen webb, utan det globala låset. */
export const skriver = <T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(v.webb, arbete);

/** En läsande ögonblicksbild som rollen webb. */
export const laser = <T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(v.webb, arbete, { lage: 'las' });

/**
 * Anropar en rutt från det egna ursprunget. Med kropp blir det POST, annars GET. En skrivande rutt utan kropp behöver
 * metod. delar är platshållarna i vägen, till exempel { bolag: 'bolag-a' }.
 */
export async function anropa(
  rutt: Rutt,
  u: { kropp?: unknown; huvuden?: Headers; metod?: string; delar?: Record<string, string> } = {},
): Promise<{ status: number; kod: unknown; kropp: unknown }> {
  const harKropp = u.kropp !== undefined;
  const huvuden = new Headers(u.huvuden);
  huvuden.set('origin', URSPRUNG);
  if (harKropp) huvuden.set('content-type', 'application/json');
  const begaran = new Request(`${URSPRUNG}/api/prov`, {
    method: u.metod ?? (harKropp ? 'POST' : 'GET'),
    headers: huvuden,
    ...(harKropp ? { body: JSON.stringify(u.kropp) } : {}),
  });
  const svar = await rutt(begaran, { params: Promise.resolve(u.delar ?? {}) });
  const text = await svar.text();
  const kropp = (text === '' ? null : JSON.parse(text)) as { kod?: unknown } | null;
  return { status: svar.status, kod: kropp?.kod, kropp };
}

/** ja, eller nejet: koden om inget annat sägs. Allt annat än ett säkert fel fäller provet. */
export async function utfall(arbete: () => Promise<unknown>, visa: (nej: SakertFel) => string = ({ kod }) => kod): Promise<string> {
  try {
    await arbete();
    return 'ja';
  } catch (fel) {
    if (!(fel instanceof SakertFel)) throw fel;
    return visa(fel);
  }
}

/** Alla rader, i ordning. Kolumnerna heter som i databasen. */
export async function journalen(v: Varld): Promise<readonly Rad[]> {
  const { rows } = await v.admin.query(
    `SELECT id, at, operator_id, actor_id, action, subject_kind, subject_id, revision_before, revision_after, detail, request_id
     FROM identity.journal ORDER BY id`,
  );
  return rows;
}

/** Bolag, medlemmar, konton, länkar och journal. Två lika avtryck betyder att inget är skrivet däremellan. */
export async function avtryck(v: Varld): Promise<unknown> {
  const rader = async (sql: string): Promise<readonly Rad[]> => (await v.admin.query(sql)).rows;
  return {
    bolag: await rader('SELECT id, slug, name, status, is_house, default_currency, revision FROM identity.operators ORDER BY id'),
    medlemmar: await rader(
      'SELECT operator_id, account_id, role, status, revision FROM identity.operator_memberships ORDER BY operator_id, account_id',
    ),
    // Databasen höjer epoken när lösenordet, rollen eller läget ändras.
    konton: await rader('SELECT id, role, display_name, status, epoch, password_hash IS NOT NULL AS klart FROM identity.accounts ORDER BY id'),
    namn: await rader('SELECT name_key, account_id, kind FROM identity.account_logins ORDER BY name_key, account_id'),
    lankar: await rader('SELECT digest, account_id, kind, expires_at, created_by FROM identity.account_tokens ORDER BY digest'),
    journal: await journalen(v),
  };
}

/** Väntar tills minst så många anslutningar i provets databas står på ett lås. Högst två sekunder, sedan fel. */
export async function vantarPaLas(v: Varld, antal: number): Promise<void> {
  const slut = performance.now() + 2_000;
  let nu = 0;
  while (performance.now() < slut) {
    const { rows } = await v.admin.query<{ antal: number }>(
      "SELECT count(*)::int AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    nu = rows[0]!.antal;
    if (nu >= antal) return;
    await setTimeout(10);
  }
  throw new Error(`${nu} av ${antal} anslutningar väntade på ett lås efter två sekunder.`);
}
