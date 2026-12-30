// Förarbetet i skyddad(): arbete efter behörigheten men före transaktionen, och städningen av det som det lade upp.
// Lagret nedan är en mängd i minnet. Efter varje anrop ska det bara ha de filer som databasen pekar på.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { SakertFel, type Databaspool, type Klient, type Las, type Svar as Databassvar, type Tx } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { fastKlocka, ID, laggInFixtur } from '@scout/prov-fixtur';
import { lasOmAktor } from '../aktor.ts';
import { KontoFel } from '../fel.ts';
import type { Yta } from '../roller.ts';
import { oppen, skyddad } from '../skydd.ts';
import { svar } from '../svar.ts';
import type { Aktor, App, Forarbetat, KravMedForarbete, Rutt, Svar } from '../typer.ts';
import { nyApp, sessionskaka, URSPRUNG } from './hjalp.ts';

const EGNA = { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
const CHEF = ID.konton.scout;
const OK = svar(200, { ok: true });
const SKRIV = { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.andra', tak: 'inbjudan' } as const;

type Kropp = { nyckel: string };
type Fil = { readonly adress: string };
type Uppdrag = { aktor: Aktor; indata: Kropp; tx: Tx };
type Gor = (a: Uppdrag & { forarbetat: Fil }) => Promise<Svar | (() => Promise<Svar>)>;
type Varld = Awaited<ReturnType<typeof varld>>;

async function varld(t: TestContext) {
  const db = await nyPglite(t);
  const admin = db.pool;
  await laggInFixtur(admin);
  // Svaren sparas per konto och nyckel, som i en riktig domän.
  await admin.query(`CREATE SCHEMA provet;
    CREATE TABLE provet.sparat (konto uuid, nyckel text, adress text NOT NULL, PRIMARY KEY (konto, nyckel));
    GRANT USAGE ON SCHEMA provet TO webb;
    GRANT SELECT, INSERT ON provet.sparat TO webb`);
  const webb = db.som('webb');
  const antal = { anslutningar: 0, oppna: 0 };
  let foreTransaktionen: (() => Promise<unknown>) | undefined;
  let vidCommit: ((klient: Klient) => Promise<Databassvar>) | undefined;
  let tillbakaFaller = false;
  const pool: Databaspool = {
    query: (sql, varden) => {
      if (tillbakaFaller && sql.startsWith('UPDATE identity.login_attempts')) {
        tillbakaFaller = false;
        return Promise.reject(Object.assign(new Error('bruten'), { code: '08006' }));
      }
      return webb.query(sql, varden);
    },
    async connect() {
      const fore = foreTransaktionen;
      foreTransaktionen = undefined;
      await fore?.();
      const klient = await webb.connect();
      antal.anslutningar += 1;
      antal.oppna += 1;
      return {
        query: ((sql: string, varden?: readonly unknown[]) => {
          const commit = sql === 'COMMIT' ? vidCommit : undefined;
          if (commit) vidCommit = undefined;
          return commit ? commit(klient) : klient.query(sql, varden);
        }) as Klient['query'],
        release(kasta) {
          antal.oppna -= 1;
          klient.release(kasta);
        },
      };
    },
    end: async () => {},
  };
  const klocka = fastKlocka();
  const rader: string[] = [];
  const app = nyApp(pool, { klocka: klocka.nu, logg: (rad) => rader.push(rad) });
  return {
    app, admin, antal, klocka, rader,
    /** Det som har hänt i rutten, i ordning. */
    handelser: [] as string[],
    /** Adresserna som ligger uppe. */
    lager: new Set<string>(),
    /** Körs en gång, precis innan nästa transaktion öppnas. */
    fore: (gor: () => Promise<unknown>) => (foreTransaktionen = gor),
    /** Tar nästa COMMIT en gång. */
    commit: (gor: (klient: Klient) => Promise<Databassvar>) => (vidCommit = gor),
    /** Nästa gång ett försök ska lämnas tillbaka svarar databasen inte. */
    tillbakaFaller: () => void (tillbakaFaller = true),
    loggaIn: (kontoId: string = CHEF, yta: Yta = 'scout'): Promise<string> => sessionskaka(webb, kontoId, yta),
    async nyttKonto(roll: 'admin' | 'developer'): Promise<string> {
      const { rows } = await admin.query<{ id: string }>(
        "INSERT INTO identity.accounts (role, display_name, password_salt, password_hash) VALUES ($1, 'Provkonto', $2, $3) RETURNING id",
        [roll, 'ab'.repeat(16), 'cd'.repeat(64)],
      );
      return rows[0]!.id;
    },
    sparat: async (): Promise<string[]> =>
      (await admin.query<{ adress: string }>('SELECT adress FROM provet.sparat ORDER BY adress')).rows.map((rad) => rad.adress),
    forsok: async (): Promise<number[]> =>
      (await admin.query<{ failures: number }>('SELECT failures FROM identity.login_attempts')).rows.map((rad) => rad.failures),
  };
}

const spara = async (tx: Las, a: Omit<Uppdrag, 'tx'>, fil: Fil): Promise<void> =>
  void (await tx.query('INSERT INTO provet.sparat (konto, nyckel, adress) VALUES ($1, $2, $3)', [a.aktor.kontoId, a.indata.nyckel, fil.adress]));

/** Som en uppladdning: letar efter svaret, lägger upp en fil med egen adress, sparar raden och svarar med adressen. */
function delar(v: Varld, val: { under?: (adress: string) => Promise<unknown>; gor?: Gor; stada?: () => Promise<void> } = {}) {
  let nr = 0;
  return {
    indata: (ra: unknown): Kropp | null => (typeof (ra as Kropp).nyckel === 'string' ? (ra as Kropp) : null),
    async redan({ tx, aktor, indata }: Uppdrag): Promise<Svar | null> {
      v.handelser.push('redan');
      const { rows } = await tx.query<Fil>('SELECT adress FROM provet.sparat WHERE konto = $1 AND nyckel = $2', [aktor.kontoId, indata.nyckel]);
      return rows[0] ? svar(200, { adress: rows[0].adress }) : null;
    },
    async forarbete(): Promise<Forarbetat<Fil>> {
      const adress = `fil-${(nr += 1)}`;
      v.handelser.push('forarbete');
      v.lager.add(adress);
      await val.under?.(adress);
      return {
        varde: { adress },
        stada: val.stada ?? (async () => {
          assert.equal(v.antal.oppna, 0, 'transaktionen är stängd innan städningen börjar');
          // Städningen tar tid. Svaret ska vänta på den.
          await v.admin.query('SELECT 1');
          v.lager.delete(adress);
          v.handelser.push(`stada ${adress}`);
        }),
      };
    },
    async gor(a: Uppdrag & { forarbetat: Fil }): Promise<Svar | (() => Promise<Svar>)> {
      v.handelser.push('gor');
      if (val.gor) return val.gor(a);
      await lasOmAktor(a.tx, a.aktor);
      await spara(a.tx, a, a.forarbetat);
      return svar(200, a.forarbetat);
    },
  };
}
function uppladdning(v: Varld, val?: Parameters<typeof delar>[1]): Rutt {
  const { gor, ...krav } = delar(v, val);
  return skyddad(v.app, { ...SKRIV, ...krav }, gor);
}
/** Som gor i de flesta rutter: läser om aktören, sparar raden och gör sedan det som provet handlar om. */
const sparaOch = (sedan: (a: Uppdrag) => Promise<Svar | (() => Promise<Svar>)>): Gor => async (a) => {
  await lasOmAktor(a.tx, a.aktor);
  await spara(a.tx, a, a.forarbetat);
  return sedan(a);
};

const skicka = (rutt: Rutt, cookie = '', val: { kropp?: string; huvuden?: Record<string, string>; metod?: string } = {}): Promise<Response> => {
  const method = val.metod ?? 'POST';
  return rutt(new Request(`${URSPRUNG}/api/prov`, {
    method, headers: { ...EGNA, cookie, ...val.huvuden }, ...(method === 'GET' ? {} : { body: val.kropp ?? '{"nyckel":"n1"}' }),
  }), { params: Promise.resolve({}) });
};
const nej = async (ut: Response): Promise<[number, unknown]> => [ut.status, ((await ut.json()) as { kod: unknown }).kod];
const ja = async (ut: Response): Promise<[number, unknown]> => [ut.status, await ut.json()];

// Rätten först --------------------------------------------------------------------------------------------------

test('en nekad startar aldrig förarbetet, och får aldrig fråga efter ett sparat svar', async (t) => {
  const v = await varld(t);
  const rutt = uppladdning(v);
  const kaka = await v.loggaIn();
  for (const [vad, svaret, vantat] of [
    ['utan kaka', () => skicka(rutt), [401, 'ej_inloggad']],
    ['bolagets kaka', async () => skicka(rutt, await v.loggaIn(ID.konton.aAdmin, 'operator')), [401, 'ej_inloggad']],
    ['spelarens kaka', async () => skicka(rutt, await v.loggaIn(ID.spelare.a1, 'player')), [401, 'ej_inloggad']],
    ['fel roll', async () => skicka(rutt, await v.loggaIn(await v.nyttKonto('developer'))), [403, 'nekad']],
    ['främmande ursprung', () => skicka(rutt, kaka, { huvuden: { origin: 'https://annan.example' } }), [403, 'nekad']],
    ['fel metod', () => skicka(rutt, kaka, { metod: 'GET' }), [405, 'fel_metod']],
    ['trasig kropp', () => skicka(rutt, kaka, { kropp: '{trasig}' }), [400, 'felformad']],
    ['ogiltig kropp', () => skicka(rutt, kaka, { kropp: '{"nyckel":1}' }), [422, 'ogiltigt']],
  ] as const) {
    assert.deepEqual(await nej(await svaret()), vantat, vad);
    assert.deepEqual([v.handelser, await v.forsok()], [[], []], vad);
  }
  assert.deepEqual(await ja(await skicka(rutt, kaka)), [200, { adress: 'fil-1' }]);
  assert.deepEqual(v.handelser, ['redan', 'forarbete', 'gor']);
});

test('när taket är nått körs inget förarbete, men ett svar som redan finns går ut', async (t) => {
  const v = await varld(t);
  const rutt = uppladdning(v);
  const kaka = await v.loggaIn();
  for (let nr = 1; nr <= 5; nr += 1) assert.equal((await skicka(rutt, kaka, { kropp: `{"nyckel":"n${nr}"}` })).status, 200);
  v.handelser.length = 0;
  assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp: '{"nyckel":"n6"}' })), [429, 'for_manga']);
  assert.equal(v.handelser.includes('forarbete') || v.handelser.includes('gor'), false);
  assert.deepEqual(await ja(await skicka(rutt, kaka, { kropp: '{"nyckel":"n2"}' })), [200, { adress: 'fil-2' }]);
  v.klocka.stega(60 * 60 * 1000);
  assert.equal((await skicka(rutt, kaka, { kropp: '{"nyckel":"n6"}' })).status, 200);
});

test('kravet är låst när rutten är skapad, och ett otillåtet krav kastar vid start', async (t) => {
  const v = await varld(t);
  const { gor, ...mer } = delar(v);
  const krav = { ...SKRIV, ...mer };
  const rutt = skyddad(v.app, krav, gor);
  const bytt = () => Promise.reject(new Error('den bytta funktionen kördes'));
  Object.assign(krav, { redan: bytt, forarbete: bytt });
  assert.equal((await skicka(rutt, await v.loggaIn())).status, 200);
  assert.deepEqual(v.handelser, ['redan', 'forarbete', 'gor']);

  const { redan, forarbete } = mer;
  const LAS = { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'konto.lasa' };
  const skapa = skyddad as unknown as (app: App, krav: object, gor: () => Promise<Svar>) => Rutt;
  const skapaOppen = oppen as unknown as typeof skapa;
  for (const [vad, starta] of [
    ['läsande rutt', () => skapa(v.app, { ...LAS, redan: null, forarbete }, async () => OK)],
    ['öppen läsande rutt', () => skapaOppen(v.app, { slag: 'las', redan: null, forarbete }, async () => OK)],
    ['öppen skrivande rutt', () => skapaOppen(v.app, { slag: 'skriv', redan: null, forarbete }, async () => OK)],
    ['förarbete utan redan', () => skapa(v.app, { ...SKRIV, forarbete }, async () => OK)],
    ['redan utan förarbete', () => skapa(v.app, { ...SKRIV, redan }, async () => OK)],
    ['redan utan förarbete i en läsande rutt', () => skapa(v.app, { ...LAS, redan }, async () => OK)],
    ['förarbetet är ingen funktion', () => skapa(v.app, { ...SKRIV, redan: null, forarbete: 'x' }, async () => OK)],
    ['redan är ingen funktion', () => skapa(v.app, { ...SKRIV, redan: 'x', forarbete }, async () => OK)],
  ] as const) assert.throws(starta, /förarbete/i, vad);

  // Typerna säger det redan innan: npm run typer fäller raderna om fälten blir frivilliga.
  // @ts-expect-error Städningen går inte att glömma.
  const utanStada: Forarbetat<number> = { varde: 1 };
  // @ts-expect-error Den som inte har något att leta efter skriver null.
  const utanRedan: KravMedForarbete<'scout', undefined, number> = { ...SKRIV, forarbete: async () => ({ varde: 1, stada: null }) };
  assert.ok(utanStada && utanRedan);
});

// Utanför transaktionen -----------------------------------------------------------------------------------------

test('förarbetet körs utan öppen transaktion, och dess värde når gor som samma objekt, aldrig som något ur kroppen', async (t) => {
  const v = await varld(t);
  const varde = Object.freeze({ adress: 'ur-forarbetet' });
  const sett: unknown[] = [];
  const falt = (a: object) => Object.keys(a).sort();
  const rutt = skyddad(v.app, {
    ...SKRIV,
    indata: (ra) => ra as Kropp & { forarbetat: string },
    redan: async (a) => {
      sett.push(['redan', a.tx.lage, v.antal.oppna, falt(a)]);
      return null;
    },
    forarbete: async (a) => {
      await Promise.resolve();
      sett.push(['forarbete', v.antal.oppna, falt(a), a.aktor.kontoId, a.indata.nyckel]);
      return { varde, stada: null };
    },
  }, async (a) => {
    await lasOmAktor(a.tx, a.aktor);
    sett.push(['gor', a.tx.lage, v.antal.oppna, falt(a), a.forarbetat === varde, a.indata.forarbetat]);
    return OK;
  });
  assert.equal((await skicka(rutt, await v.loggaIn(), { kropp: '{"nyckel":"n1","forarbetat":"ur kroppen"}' })).status, 200);
  const alla = ['aktor', 'begaran', 'delar', 'indata', 'nu', 'sok'];
  assert.deepEqual(sett, [
    ['redan', 'las', 1, [...alla, 'tx']],
    ['forarbete', 0, alla, CHEF, 'n1'],
    ['gor', 'skriv', 1, ['aktor', 'begaran', 'delar', 'forarbetat', 'indata', 'nu', 'sok', 'tx'], true, 'ur kroppen'],
  ]);
});

test('gor får tiden efter förarbetet, inte tiden då begäran kom', async (t) => {
  const v = await varld(t);
  const borjan = v.klocka.nu().getTime();
  const sett: number[] = [];
  const { gor, ...krav } = delar(v, { under: async () => v.klocka.stega(10 * 60 * 1000) });
  const rutt = skyddad(v.app, { ...SKRIV, ...krav, redan: async (a) => {
    sett.push(a.nu.getTime() - borjan);
    return krav.redan(a);
  } }, async (a) => {
    sett.push(a.nu.getTime() - borjan);
    return gor(a);
  });
  assert.equal((await skicka(rutt, await v.loggaIn())).status, 200);
  assert.deepEqual(sett, [0, 10 * 60 * 1000]);
});

test('utan förarbete öppnar en skrivande rutt en enda transaktion, och gor får inget nytt fält', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  const anslutningar = async (rutt: Rutt): Promise<number> => {
    const fore = v.antal.anslutningar;
    assert.equal((await skicka(rutt, kaka)).status, 200);
    return v.antal.anslutningar - fore;
  };
  const { indata, forarbete, gor } = delar(v);
  assert.equal(await anslutningar(skyddad(v.app, { ...SKRIV, indata }, async (a) => {
    assert.equal('forarbetat' in a, false);
    await lasOmAktor(a.tx, a.aktor);
    return OK;
  })), 1);
  assert.equal(await anslutningar(skyddad(v.app, { ...SKRIV, indata, redan: null, forarbete }, gor)), 1);
});

test('redan får bara läsa och svarar med ett svar eller null, annars körs inget förarbete', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  const { gor, ...krav } = delar(v);
  for (const [vad, redan, vantat] of [
    ['skriver', async ({ tx, ...a }: Uppdrag) => {
      await spara(tx, a, { adress: 'skriven i redan' });
      return null;
    }, [503, 'otillganglig']],
    ['glömmer svaret', async () => undefined as unknown as null, [503, 'lagring']],
    ['bygger svaret själv', async () => ({ status: 200 }), [503, 'lagring']],
    ['nekar', () => Promise.reject(new KontoFel('saknas')), [404, 'saknas']],
  ] as const) {
    assert.deepEqual(await nej(await skicka(skyddad(v.app, { ...SKRIV, ...krav, redan }, gor), kaka)), vantat, vad);
    assert.deepEqual([v.handelser, await v.sparat(), await v.forsok()], [[], [], []], vad);
  }
});

// Rätten igen ---------------------------------------------------------------------------------------------------

test('en rätt som försvinner under förarbetet ger 401: gor körs aldrig och filen städas en gång', async (t) => {
  const v = await varld(t);
  const annan = await v.nyttKonto('admin');
  const konto = (andring: string) => () => v.admin.query(`UPDATE identity.accounts SET ${andring} WHERE id = $1`, [CHEF]);
  let under: () => Promise<unknown> = async () => {};
  const rutt = uppladdning(v, { under: () => under() });
  let nr = 0;
  // Kontot först: då skiljer inget annat än kontots id.
  for (const [vad, andra, aterstall] of [
    ['kontot bakom sessionen', () => v.admin.query('UPDATE identity.sessions SET account_id = $1', [annan]), () => v.admin.query('DELETE FROM identity.sessions')],
    ['sessionen', () => v.admin.query('DELETE FROM identity.sessions'), null],
    ['rollen', konto("role = 'developer'"), konto("role = 'admin'")],
    ['spärren', konto("status = 'blocked'"), konto("status = 'active'")],
    ['lösenordet', konto(`(password_salt, password_hash) = ('${'ef'.repeat(16)}', '${'ef'.repeat(64)}')`), null],
  ] as const) {
    v.handelser.length = 0;
    const kaka = await v.loggaIn();
    under = andra;
    assert.deepEqual(await nej(await skicka(rutt, kaka)), [401, 'ej_inloggad'], vad);
    assert.deepEqual(v.handelser, ['redan', 'forarbete', `stada fil-${(nr += 1)}`], vad);
    assert.deepEqual([[...v.lager], await v.sparat(), await v.forsok()], [[], [], [0]], vad);
    await aterstall?.();
  }
  // En ändring som inte rör rätten stoppar inget.
  under = konto("display_name = 'Nytt namn'");
  assert.equal((await skicka(rutt, await v.loggaIn())).status, 200);
  assert.deepEqual([[...v.lager], await v.sparat()], [['fil-6'], ['fil-6']]);
});

test('omläsningen före gor tar inget lås, och ersätter aldrig den som gor själv ska göra', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  /** Lås utöver en vanlig läsning. FOR SHARE syns som RowShareLock på tabellen, kontots lås som advisory. */
  const las = async (tx: Tx): Promise<number> => (await tx.query(
    "SELECT 1 FROM pg_locks WHERE pid = pg_backend_pid() AND locktype IN ('relation', 'advisory') AND mode <> 'AccessShareLock'",
  )).rows.length;
  const antal: number[] = [];
  const omlast = uppladdning(v, { gor: async ({ tx, aktor }) => {
    antal.push(await las(tx));
    await lasOmAktor(tx, aktor);
    antal.push(await las(tx));
    return OK;
  } });
  assert.equal((await skicka(omlast, kaka)).status, 200);
  assert.equal(antal[0], 0);
  assert.ok(antal[1]! > 0, 'mätningen ser låsen när de finns');

  v.lager.clear();
  v.handelser.length = 0;
  v.rader.length = 0;
  const glomd = uppladdning(v, { gor: async (a) => {
    await spara(a.tx, a, a.forarbetat);
    return OK;
  } });
  assert.deepEqual(await nej(await skicka(glomd, kaka)), [503, 'lagring']);
  assert.deepEqual([v.handelser, [...v.lager], await v.sparat()], [['redan', 'forarbete', 'gor', 'stada fil-1'], [], []]);
  assert.equal(v.rader.length, 1);
});

// Städningen ----------------------------------------------------------------------------------------------------

test('rullas transaktionen tillbaka städas filen en gång, och försöket lämnas tillbaka', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  const kasta = (fel: Error) => sparaOch(() => Promise.reject(fel));
  const fall: readonly (readonly [string, Gor, number, string])[] = [
    ['ett kast', kasta(new KontoFel('upptaget')), 409, 'upptaget'],
    ['ett fel i koden', kasta(new TypeError('fel i koden')), 503, 'lagring'],
    ['ett returnerat nej', sparaOch(async () => svar(409, { kod: 'eget' })), 409, 'eget'],
    ['ett svar som inte är ett svar', sparaOch(async () => ({ status: 200 })), 503, 'lagring'],
    ['anslutningen bryts innan gor är klar', kasta(Object.assign(new Error('bruten'), { code: '08006' })), 503, 'otillganglig'],
    ['ett fel vid commit', sparaOch(async ({ tx }) => {
      // Kopplingen mellan konto och spelare prövas först vid commit.
      await tx.query("INSERT INTO identity.accounts (role, display_name) VALUES ('player', 'Utan spelare')");
      return OK;
    }), 422, 'ogiltig_data'],
    ['databasen svarar ROLLBACK på COMMIT', sparaOch(async () => {
      v.commit((klient) => klient.query('ROLLBACK'));
      return OK;
    }), 503, 'ogiltig_transaktion'],
  ];
  for (const [vad, gor, status, kod] of fall) {
    v.handelser.length = 0;
    assert.deepEqual(await nej(await skicka(uppladdning(v, { gor }), kaka)), [status, kod], vad);
    assert.deepEqual(v.handelser, ['redan', 'forarbete', 'gor', 'stada fil-1'], vad);
    assert.deepEqual([[...v.lager], await v.sparat(), await v.forsok()], [[], [], [0]], vad);
  }
});

test('går försöket inte att lämna tillbaka städas filen ändå, och svaret är det första felet', async (t) => {
  const v = await varld(t);
  v.tillbakaFaller();
  const rutt = uppladdning(v, { gor: sparaOch(() => Promise.reject(new KontoFel('upptaget'))) });
  assert.deepEqual(await nej(await skicka(rutt, await v.loggaIn())), [409, 'upptaget']);
  assert.deepEqual(v.handelser, ['redan', 'forarbete', 'gor', 'stada fil-1']);
  // Försöket står kvar: frågan som lämnar tillbaka det föll verkligen.
  assert.deepEqual([[...v.lager], await v.sparat(), await v.forsok()], [[], [], [1]]);
});

test('efter commit städas aldrig något, inte heller när funktionen efter commit faller', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  assert.equal((await skicka(uppladdning(v), kaka)).status, 200);
  assert.deepEqual([v.handelser, [...v.lager], await v.sparat()], [['redan', 'forarbete', 'gor'], ['fil-1'], ['fil-1']]);
  for (const [nyckel, efter, status] of [
    ['n2', async () => OK, 200],
    ['n3', () => Promise.reject(new Error('mejlet gick inte')), 503],
    ['n4', async () => svar(409, { kod: 'eget' }), 409],
  ] as const) {
    v.handelser.length = 0;
    v.lager.clear();
    const fore = (await v.sparat()).length;
    assert.equal((await skicka(uppladdning(v, { gor: sparaOch(async () => efter) }), kaka, { kropp: `{"nyckel":"${nyckel}"}` })).status, status);
    assert.deepEqual([v.handelser, [...v.lager], (await v.sparat()).length - fore], [['redan', 'forarbete', 'gor'], ['fil-1'], 1], nyckel);
  }
  assert.deepEqual(await v.forsok(), [4]);
});

test('är det okänt om commit gick igenom städas inget, och det syns i loggen', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  let kod: string | undefined;
  const rutt = uppladdning(v, { gor: sparaOch(async () => {
    // Databasen sparar, men svaret kommer aldrig fram.
    v.commit(async (klient) => {
      await klient.query('COMMIT');
      throw Object.assign(new Error('anslutningen till lager.prov.example bröts'), kod === undefined ? {} : { code: kod });
    });
    return OK;
  }) });
  let nr = 0;
  for (kod of [undefined, 'ECONNRESET', 'EPIPE', '08006', '57P01', '40003']) {
    nr += 1;
    v.handelser.length = 0;
    v.rader.length = 0;
    assert.equal((await skicka(rutt, kaka, { kropp: `{"nyckel":"n${nr}"}` })).status, 503, kod);
    assert.deepEqual(v.handelser, ['redan', 'forarbete', 'gor'], kod);
    // Raden finns, så filen måste också finnas.
    assert.deepEqual([...v.lager].sort(), await v.sparat(), kod);
    assert.equal(v.lager.size, nr);
    assert.equal(v.rader.filter((rad) => /ostädat/i.test(rad)).length, 1, kod);
    assert.doesNotMatch(v.rader.join('\n'), /prov\.example|fil-\d/);
  }
});

test('en städning som faller ändrar inte svaret, men syns i loggen utan adress eller namn', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  const fel = () => new Error('gick inte: https://lager.example/privat/fil-1, privat-fil.webp, för person@prov.example');
  const stadningar = {
    'kastar direkt': () => {
      throw fel();
    },
    'lovar och faller': () => Promise.reject(fel()),
  };
  for (const [vad, gor, status, kod, vanliga] of [
    ['ett nej', sparaOch(() => Promise.reject(new KontoFel('upptaget'))), 409, 'upptaget', 0],
    ['ett returnerat nej', sparaOch(async () => svar(409, { kod: 'eget' })), 409, 'eget', 0],
    ['ett fel', sparaOch(() => Promise.reject(new TypeError('fel i koden'))), 503, 'lagring', 1],
  ] as const) {
    for (const [hur, stada] of [['går bra', undefined], ...Object.entries(stadningar)] as const) {
      v.rader.length = 0;
      const ut = await skicka(uppladdning(v, { gor, ...(stada ? { stada } : {}) }), kaka);
      assert.deepEqual(await nej(ut), [status, kod], `${vad}, ${hur}`);
      assert.equal(v.rader.length, vanliga + (stada ? 1 : 0), `${vad}, ${hur}`);
      for (const privat of ['lager.example', 'privat', 'person', 'Scout administratör', CHEF, kaka.split('=')[1]!]) {
        assert.equal(v.rader.join('\n').includes(privat), false, `${vad}, ${hur}: ${privat}`);
      }
      assert.deepEqual([await v.sparat(), await v.forsok()], [[], [0]], `${vad}, ${hur}`);
    }
  }
});

test('raden om en städning som faller har felets kod och stack', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  for (const [vad, fel, kod] of [
    ['ett säkert fel, som ur filerna', new SakertFel('inaktuell', 409), 'inaktuell'],
    ['ett fel med kod', Object.assign(new Error('privat-fil.webp är låst'), { code: 'EACCES' }), 'EACCES'],
    ['ett fel utan kod', new Error('privat-fil.webp är låst'), 'OKAND'],
  ] as const) {
    v.rader.length = 0;
    const rutt = uppladdning(v, { gor: async () => svar(409, { kod: 'eget' }), stada: () => Promise.reject(fel) });
    assert.deepEqual(await nej(await skicka(rutt, kaka)), [409, 'eget'], vad);
    assert.equal(v.rader.length, 1, vad);
    const { orsak } = JSON.parse(v.rader[0]!) as { orsak: { kod: string; stack: string[] } | null };
    assert.equal(orsak?.kod, kod, vad);
    assert.ok(orsak.stack.length > 0, vad);
    assert.equal(v.rader[0]!.includes('privat'), false, vad);
  }
});

// Samma begäran två gånger ----------------------------------------------------------------------------------------

test('samma nyckel igen ger samma svar, utan nytt förarbete och utan ett räknat försök', async (t) => {
  const v = await varld(t);
  const rutt = uppladdning(v);
  const kaka = await v.loggaIn();
  const forsta = await ja(await skicka(rutt, kaka));
  v.handelser.length = 0;
  assert.deepEqual([await ja(await skicka(rutt, kaka)), forsta], [[200, { adress: 'fil-1' }], [200, { adress: 'fil-1' }]]);
  assert.deepEqual([v.handelser, await v.forsok(), [...v.lager]], [['redan'], [1], ['fil-1']]);
  assert.equal((await skicka(rutt, kaka, { kropp: '{"nyckel":"n2"}' })).status, 200);
  assert.deepEqual([v.handelser, await v.forsok()], [['redan', 'redan', 'forarbete', 'gor'], [2]]);
});

test('två samtidiga med samma nyckel: den som kommer sist städar sin egen fil och aldrig den andras', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  let inre: Response | undefined;
  const rutt: Rutt = uppladdning(v, { under: async (adress) => {
    if (adress === 'fil-1') inre = await skicka(rutt, kaka);
  } });
  assert.deepEqual(await nej(await skicka(rutt, kaka)), [409, 'konflikt']);
  assert.deepEqual(await ja(inre!), [200, { adress: 'fil-2' }]);
  assert.deepEqual([[...v.lager], await v.sparat(), await v.forsok()], [['fil-2'], ['fil-2'], [1]]);
});

test('en återkallad session får aldrig det sparade svaret, inte heller när den återkallas efter första prövningen', async (t) => {
  const v = await varld(t);
  const rutt = uppladdning(v);
  const kaka = await v.loggaIn();
  assert.equal((await skicka(rutt, kaka)).status, 200);
  v.handelser.length = 0;
  v.fore(() => v.admin.query('DELETE FROM identity.sessions'));
  assert.deepEqual(await nej(await skicka(rutt, kaka)), [401, 'ej_inloggad']);
  assert.deepEqual(await nej(await skicka(rutt, kaka)), [401, 'ej_inloggad']);
  assert.deepEqual([v.handelser, await v.forsok()], [[], [1]]);
});

// Bolagsgränsen ---------------------------------------------------------------------------------------------------

// Medlemskapet och rätten i bolaget läses av grund/bolag. De provas i grund/bolag/prov/forarbete.test.ts.
test('två bolag med samma nyckel får aldrig varandras svar eller värde, och andra ytors kakor nekas', async (t) => {
  const v = await varld(t);
  const kakor = { a: await v.loggaIn(ID.konton.aAdmin, 'operator'), b: await v.loggaIn(ID.konton.bAdmin, 'operator') };
  const sett: string[] = [];
  let inre: Response | undefined;
  const { gor, ...krav } = delar(v, { under: async (adress) => {
    // B:s hela anrop går mellan A:s förarbete och A:s transaktion. Då syns ett värde som rutten delar mellan anropen.
    if (adress === 'fil-1') v.fore(async () => (inre = await skicka(rutt, kakor.b)));
  } });
  const rutt: Rutt = skyddad(v.app, { slag: 'skriv', yta: 'operator', ...krav }, async (a) => {
    sett.push(`${a.aktor.kontoId} ${a.forarbetat.adress}`);
    return gor(a);
  });
  assert.deepEqual(await ja(await skicka(rutt, kakor.a)), [200, { adress: 'fil-1' }]);
  assert.deepEqual(await ja(inre!), [200, { adress: 'fil-2' }]);
  assert.deepEqual(sett, [`${ID.konton.bAdmin} fil-2`, `${ID.konton.aAdmin} fil-1`]);
  assert.deepEqual(await ja(await skicka(rutt, kakor.a)), [200, { adress: 'fil-1' }]);
  assert.deepEqual(await ja(await skicka(rutt, kakor.b)), [200, { adress: 'fil-2' }]);

  v.handelser.length = 0;
  for (const [vem, kaka] of [
    ['Scout', await v.loggaIn()], ['spelaren', await v.loggaIn(ID.spelare.a1, 'player')],
    ['Scouts nyckel på bolagets kaka', (await v.loggaIn()).replace('__Host-scout', '__Host-bolag')],
  ] as const) {
    assert.deepEqual(await nej(await skicka(rutt, kaka)), [401, 'ej_inloggad'], vem);
  }
  assert.deepEqual(v.handelser, []);
});

// Förarbetet faller -----------------------------------------------------------------------------------------------

test('ett fel ur förarbetet går ut som ett fel ur gor, och något annat än värde och städning ger 503', async (t) => {
  const v = await varld(t);
  const kaka = await v.loggaIn();
  const { gor, indata } = delar(v);
  const kasta = (fel: Error) => () => Promise.reject(fel);
  const lamna = (utfall: unknown) => async () => utfall as Forarbetat<Fil>;
  const varde = { adress: 'x' };
  for (const [vad, forarbete, status, kod] of [
    ['ett säkert fel', kasta(new SakertFel('bilden_for_stor', 413)), 413, 'bilden_for_stor'],
    ['ett nej', kasta(new KontoFel('ogiltigt')), 422, 'ogiltigt'],
    ['ett fel i koden', kasta(new Error('lagret svarar inte')), 503, 'lagring'],
    ['inget', lamna(undefined), 503, 'lagring'],
    ['null', lamna(null), 503, 'lagring'],
    ['bara värdet', lamna(varde), 503, 'lagring'],
    ['utan städning', lamna({ varde }), 503, 'lagring'],
    ['glömd städning', lamna({ varde, stada: undefined }), 503, 'lagring'],
    ['en städning som inte går att köra', lamna({ varde, stada: 'x' }), 503, 'lagring'],
  ] as const) {
    v.rader.length = 0;
    const fore = v.antal.anslutningar;
    const rutt = skyddad(v.app, { ...SKRIV, indata, redan: null, forarbete }, gor);
    assert.deepEqual(await nej(await skicka(rutt, kaka)), [status, kod], vad);
    assert.deepEqual([v.handelser, v.antal.anslutningar - fore, await v.forsok()], [[], 0, [0]], vad);
    assert.equal(v.rader.length, status >= 500 ? 1 : 0, vad);
  }
});
