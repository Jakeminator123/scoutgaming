// Pengaproven: ett kommando från rutten och inåt, mot riktig PostgreSQL. Ett sparat kommando gäller en enda gång, vad som än
// händer med svaret, förbindelsen eller bolaget. Kanalens anslutningar är låtsade här, och klockan går inga egna varv.
// Där det står "Gammalt" är provet ett av de tre fall som togs in ur det gamla provet postgres-shared-command.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { sattBolagslage } from '@scout/grund-bolag';
import { type Databaspool, type Las, type Svar, transaktion } from '@scout/grund-databas';
import type { Aktor, SpelarAktor } from '@scout/grund-konton/kanal';
import { sattLage } from '@scout/grund-publicering';
import { skapaBordslager } from '@scout/grund-spelbord';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import { ID } from '@scout/prov-fixtur';
import { type Provperson, provaktor } from '@scout/prov-fixtur/aktor';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Bordskanal } from '../kanal/bordskanal.ts';
import { svaraKommando } from '../kanal/kommando.ts';
import { behorig } from '../kanal/tilltrade.ts';
import { type Kanaldelar, skapaKanaltjanst } from '../kanal/tjanst.ts';
import { speltyp } from '../spellista.ts';
import type { Speltyp } from '../typer.ts';
import { kommandoId, PUBLIK, START } from './hjalp.ts';
import { nyBas, type Provbas, startaSpelserver } from './starta.ts';

const { oppet: BORDET, pausat: ANDRA_BORDET } = ID.bord;
const { a1: A1 } = ID.spelare;
/** Startkrediten i fixturen. */
const SALDO = 100_000;

// Poolen där provet står mellan koden och databasen -----------------------------------------------------------------

/** klient är null för en fråga direkt på poolen. Annars är det anslutningen som transaktionen håller. */
type Fraga = Readonly<{ sql: string; klient: (Las & { nr: number }) | null }>;
type Krok = (fraga: Fraga, vidare: () => Promise<Svar>) => Promise<Svar>;

function krokad(pool: Databaspool, krok: Krok): Databaspool {
  let nr = 0;
  return {
    query: ((sql: string, varden?: readonly unknown[]) => krok({ sql, klient: null }, () => pool.query(sql, varden))) as Databaspool['query'],
    async connect() {
      const klient = await pool.connect();
      const min = { nr: ++nr, query: klient.query.bind(klient) as Las['query'] };
      return {
        query: ((sql: string, varden?: readonly unknown[]) => krok({ sql, klient: min }, () => klient.query(sql, varden))) as Las['query'],
        release: (kasta) => klient.release(kasta),
        getTransactionStatus: () => (klient as { getTransactionStatus?: () => unknown }).getTransactionStatus?.(),
      } as Awaited<ReturnType<Databaspool['connect']>>;
    },
    end: () => pool.end(),
  };
}

/** Som när databasen eller nätet försvinner. Drivrutinens fel bär adressen i texten, och den får aldrig ut. */
const avbrott = (): Error => Object.assign(new Error('Connection terminated: db.example.test'), { code: 'ECONNRESET' });

// Bordet --------------------------------------------------------------------------------------------------------------

type Falt = Record<string, unknown>;
type Vid = { bordId?: string; commandId?: string };

/** En tjänst mot en egen databas. krok gäller från det att provet sätter den. */
async function bordet(t: TestContext, val: { typ?: Partial<Speltyp>; globaltLas?: false } = {}) {
  const bas = await nyBas(t);
  const lage: { krok: Krok | null; nummer: number } = { krok: null, nummer: 0 };
  const fragor: Fraga[] = [];
  const pool = krokad(bas.som('spelserver'), (fraga, vidare) => {
    fragor.push(fraga);
    return lage.krok ? lage.krok(fraga, vidare) : vidare();
  });
  const logg: Falt[] = [];
  const notiser: unknown[][] = [];
  const bordskanal: Bordskanal = {
    anslut: () => assert.fail('ingen ansluter i provet'),
    sparat: (bordId) => notiser.push(['sparat', bordId]),
    spelareAndrad: (spelare, { utom } = {}) => notiser.push(['spelare', ...spelare, utom]),
    annatBordAndrat: () => {},
    observerat: () => {},
    harLyssnare: () => false,
    antal: 0,
    stang: () => {},
  };
  const delar: Partial<Kanaldelar> = {
    skapaBordskanal: () => bordskanal,
    skapaAnslutning: () => ({ uppgradera: () => assert.fail('ingen ansluter i provet'), stang: async () => {} }),
    korningsdelar: {
      setTimer: () => ({}),
      clearTimer: () => {},
      ...(val.globaltLas === false ? { store: skapaBordslager({ pool, behorig, globaltLas: false }) } : {}),
    },
  };
  const typ = { ...speltyp('blackjack'), ...val.typ };
  const tjanst = skapaKanaltjanst({
    kanal: { pool, ursprung: PUBLIK, klocka: () => new Date(START), logg: () => {} },
    pool, typ, slump: deterministicRandom('pengaproven'), klocka: { nu: () => START }, commit: null, karnsumma: null,
    logga: (rad) => logg.push(rad),
  }, delar);
  bas.servrar.add(() => tjanst.stang());
  await tjanst.starta();
  const svara = svaraKommando(tjanst, typ.felkoder);

  const aktorer = new Map<Provperson, Promise<SpelarAktor>>();
  const spelaren = (vem: Provperson): Promise<SpelarAktor> => {
    const fore = aktorer.get(vem) ?? provaktor(bas, vem).then(({ aktor }) => {
      assert.ok(aktor.slag === 'player');
      return aktor;
    });
    aktorer.set(vem, fore);
    return fore;
  };
  /** Innanför skyddad, som rutten anropar det. Ett nej är ett SakertFel med svarets kod och status. */
  async function skicka(vem: Provperson, op: string, falt: Falt = {}, vid: Vid = {}): Promise<Kommandosvar> {
    const { bordId = BORDET, commandId = kommandoId(++lage.nummer) } = vid;
    const svar = await svara(await spelaren(vem), new Request(`${PUBLIK}/api/shared-room/${bordId}/command`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, commandId, ...falt }),
    }));
    return (await svar.json()) as Kommandosvar;
  }
  /** Spelaren tar platsen. Svaret bär fönstret som insatserna läggs i. */
  async function satt(vem: Provperson, plats: number, vid?: Vid): Promise<string> {
    const { snapshot } = await skicka(vem, 'join', { memberGen: 0, seats: [plats], seatGens: { [plats]: 0 } }, vid);
    return snapshot.windowId;
  }
  return {
    bas, tjanst, fragor, logg, notiser, skicka, satt, spelaren,
    set krok(ny: Krok | null) {
      lage.krok = ny;
    },
  };
}

const nekas = (lofte: Promise<unknown>, kod: string, status: number): Promise<void> =>
  assert.rejects(lofte, (fel: Error & { kod?: unknown; status?: unknown }) => {
    assert.deepEqual([fel.kod, fel.status], [kod, status], fel.stack);
    return true;
  });

/** Allt som ett kommando får spara, utan databasens egna tider, så att två databaser går att jämföra. */
async function sparat({ admin }: Provbas): Promise<Record<string, unknown[]>> {
  const fragor = {
    spelare: 'SELECT id, balance_minor, wallet_gen FROM play.players ORDER BY id',
    rorelser: 'SELECT id, player_id, table_id, round_id, kind, amount_minor, balance_after_minor, source_key FROM play.ledger ORDER BY id',
    reserverat: 'SELECT * FROM play.wallet_reservations ORDER BY reservation_id',
    hander: 'SELECT * FROM play.wallet_hands ORDER BY table_id, player_id',
    kvitton: 'SELECT table_id, player_id, command_id, input_fingerprint, response FROM play.table_receipts ORDER BY table_id, player_id, command_id',
    bord: 'SELECT id, phase, open_round_id, version, state, presentation_ver FROM play.tables ORDER BY id',
    rundor: 'SELECT id, table_id, shoe_id, settled_at FROM play.rounds ORDER BY id',
    kedjan: 'SELECT seq, table_id, type, payload, hash FROM play.table_audit ORDER BY seq',
    platser: 'SELECT table_id, player_id, generation, active FROM play.table_members ORDER BY table_id, player_id',
  };
  const svar: Record<string, unknown[]> = {};
  for (const [namn, sql] of Object.entries(fragor)) svar[namn] = (await admin.query(sql)).rows;
  return svar;
}

const saldot = async ({ admin }: Provbas, spelareId = A1): Promise<unknown> =>
  (await admin.query('SELECT balance_minor AS saldo FROM play.players WHERE id = $1', [spelareId])).rows[0]?.saldo;
const antalet = async ({ admin }: Provbas, sql: string, ...varden: unknown[]): Promise<unknown> =>
  (await admin.query(`SELECT count(*)::int AS antal FROM ${sql}`, varden)).rows[0]?.antal;

/** Väntar tills så många anslutningar står på ett lås. Låsets egen gräns är fem sekunder. */
async function vantarPaLas({ admin }: Provbas, antal: number): Promise<void> {
  const slut = performance.now() + 4_000;
  while (performance.now() < slut) {
    const { rows } = await admin.query<{ antal: number }>(
      "SELECT count(*)::int AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    if (rows[0]!.antal >= antal) return;
    await vanta(10);
  }
  throw new Error(`${antal} anslutningar väntade aldrig på ett lås.`);
}

// Webbens ändringar, med webbens egen kod --------------------------------------------------------------------------------

async function kontoret(bas: Provbas) {
  const webb = bas.som('webb');
  const [{ aktor: chef }, { aktor: scout }] = await Promise.all([provaktor(bas, 'aAdmin'), provaktor(bas, 'scout')]);
  const revisionen = async (tabell: 'publish.games' | 'identity.operators', id: string): Promise<number> =>
    (await bas.admin.query<{ revision: number }>(`SELECT revision FROM ${tabell} WHERE id = $1`, [id])).rows[0]!.revision;
  return {
    async spelet(lage: 'live' | 'paused', spelId = ID.spel.oppet): Promise<void> {
      const expectedRevision = await revisionen('publish.games', spelId);
      await transaktion(webb, (tx) =>
        sattLage(tx, chef, { operatorId: ID.bolag.a, gameId: spelId, lage, expectedRevision, requestId: randomUUID() }));
    },
    async bolaget(lage: 'active' | 'suspended'): Promise<void> {
      const expectedRevision = await revisionen('identity.operators', ID.bolag.a);
      const aktor = scout as Extract<Aktor, { slag: 'scout' }>;
      await transaktion(webb, (tx) => sattBolagslage(tx, aktor, { operatorId: ID.bolag.a, lage, expectedRevision, requestId: randomUUID() }));
    },
  };
}

// Fel efter commit men före svaret -----------------------------------------------------------------------------------------

const KLAR = kommandoId(900);

type Hinder = 'inget' | 'närvaron' | 'läsningen' | 'urvalet';
/** En hand startas. Hindret gäller bara det som händer efter startens COMMIT. */
async function startaHand(t: TestContext, hinder: Hinder) {
  let stort = false;
  const { synligtSvar } = speltyp('blackjack');
  const h = await bordet(t, {
    typ: {
      synligtSvar(ratt, bindning) {
        if (stort && hinder === 'urvalet') throw new Error(`Svaret gick inte att bygga för ${A1}`);
        return synligtSvar(ratt, bindning);
      },
    },
  });
  const windowId = await h.satt('a1', 3);
  await h.skicka('a1', 'bet', { windowId, seat: 3, field: 'main', chip: 10_000 });
  h.notiser.length = 0;

  let efterCommit = false;
  h.krok = async ({ sql, klient }, vidare) => {
    const drabbad = efterCommit
      && ((hinder === 'närvaron' && sql.includes('INTO play.table_presence')) || (hinder === 'läsningen' && sql.includes('FROM play.tables')));
    if (drabbad) {
      efterCommit = false;
      throw avbrott();
    }
    const svar = await vidare();
    if (klient && sql === 'COMMIT') efterCommit = true;
    return svar;
  };
  stort = true;
  const forsta = await h.skicka('a1', 'ready', { windowId }, { commandId: KLAR }).then((svar) => ({ svar }), (fel: unknown) => ({ fel }));
  h.krok = null;
  stort = false;
  const efterForsta = await sparat(h.bas);
  const andra = await h.skicka('a1', 'ready', { windowId }, { commandId: KLAR });
  return { ...h, forsta, efterForsta, andra, efterAndra: await sparat(h.bas) };
}

test('ett fel efter commit men före svaret: allt är sparat som utan felet, och samma commandId ger svaret en gång till', async (t) => {
  const utan = await startaHand(t, 'inget');
  assert.ok('svar' in utan.forsta);
  const { result } = utan.forsta.svar;
  assert.ok(result.op === 'ready' && result.started);
  assert.deepEqual([utan.forsta.svar.replay, utan.andra.replay], [false, true]);
  assert.equal(await saldot(utan.bas), SALDO - 10_000);
  assert.deepEqual(utan.efterAndra, utan.efterForsta, 'ett omförsök sparar inget');

  for (const hinder of ['närvaron', 'läsningen', 'urvalet'] as const) {
    await t.test(hinder, async (t2) => {
      const med = await startaHand(t2, hinder);
      assert.ok('fel' in med.forsta, 'felet nådde aldrig svaret');
      // Ett nej hade sagt till klienten att kommandot inte hände.
      await nekas(Promise.reject(med.forsta.fel), 'bordet_otillgangligt', 503);
      assert.deepEqual(med.efterForsta, utan.efterForsta, 'saldo, bokföring, kedja och kvitto är som utan felet');
      assert.deepEqual([med.andra.replay, med.andra.result], [true, result], 'omförsöket ger det sparade svaret');
      assert.equal(med.andra.snapshot.me.available, SALDO - 10_000);
      assert.deepEqual(med.efterAndra, utan.efterForsta);

      // De andra får veta det som är sparat, en gång, och loggen säger att kommandot gäller.
      assert.deepEqual(med.notiser, utan.notiser);
      const [rad, ...fler] = med.logg.filter(({ slag }) => slag === 'kommando_fel');
      assert.deepEqual([rad?.op, rad?.status, rad?.efterCommit, fler.length], ['ready', 503, true, 0]);
      assert.doesNotMatch(JSON.stringify(med.logg), new RegExp(`${A1}|example\\.test`));
    });
  }
});

// Gammalt, det andra av de tre fallen. Då rullades kommandot tillbaka när svaret inte gick att bygga. Nu står det kvar.
test('genom hela servern: 503 efter commit säger inget om varför, och samma commandId ger 200 med det sparade svaret', async (t) => {
  const bas = await nyBas(t);
  const { huvuden } = await provaktor(bas, 'a1');
  const kaka = { cookie: huvuden.get('cookie')! };
  let falls = false;
  const pool = krokad(bas.som('spelserver'), async ({ sql, klient }, vidare) => {
    if (falls && !klient && sql.includes('INTO play.table_presence')) {
      falls = false;
      throw avbrott();
    }
    return vidare();
  });
  const server = await startaSpelserver(t, bas, { pool });
  const skicka = (nr: number, op: string, falt: Falt = {}) =>
    server.fraga(`/api/shared-room/${BORDET}/command`, { huvuden: kaka, kropp: { op, commandId: kommandoId(nr), ...falt } });

  assert.equal((await skicka(1, 'join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } })).status, 200);
  falls = true;
  const forsta = await skicka(2, 'refill');
  assert.equal(falls, false, 'felet nådde aldrig svaret');
  assert.equal(forsta.status, 503);
  assert.deepEqual(Object.keys(forsta.json() as object).sort(), ['begaran', 'kod']);
  assert.equal((forsta.json() as { kod: string }).kod, 'bordet_otillgangligt');
  assert.equal(await saldot(bas), 2 * SALDO, 'påfyllningen är sparad');

  const andra = await skicka(2, 'refill');
  const svar = andra.json() as Kommandosvar;
  assert.deepEqual([andra.status, svar.replay, svar.result.op, svar.snapshot.me.available], [200, true, 'refill', 2 * SALDO]);
  assert.equal(await saldot(bas), 2 * SALDO, 'en påfyllning, inte två');
});

// En transaktion per kommando ----------------------------------------------------------------------------------------------

/** Allt kommandot läste och skrev under lås gick på en enda anslutning, och sessionen låstes före kvittot. */
function provaTransaktionen(fragor: readonly Fraga[], slut: 'COMMIT' | 'ROLLBACK', laserKvittot: boolean): void {
  // Läget efteråt läses i en egen transaktion. Den är skrivskyddad, så där kan inget sparas.
  const laget = fragor.flatMap(({ klient, sql }) => (sql.startsWith('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY') ? [klient!.nr] : []));
  const rader = fragor.filter(({ klient }) => klient && !laget.includes(klient.nr));
  assert.equal(laget.length, slut === 'COMMIT' ? 1 : 0, 'läget läses en gång, och aldrig efter ett nej');
  const fore = fragor.slice(0, fragor.indexOf(rader.at(-1)!));
  assert.ok(fore.every(({ klient }) => !klient || !laget.includes(klient.nr)), 'läget läses när kommandot är sparat');
  assert.equal(new Set(rader.map(({ klient }) => klient!.nr)).size, 1, 'en anslutning');
  assert.ok(rader[0]!.sql.startsWith('BEGIN'));
  assert.deepEqual(rader.map(({ sql }) => sql).filter((sql) => /^(?:BEGIN|COMMIT|ROLLBACK)/.test(sql)).slice(1), [slut], 'en transaktion');
  assert.equal(rader.at(-1)!.sql, slut);
  const session = rader.findIndex(({ sql }) => sql.includes('identity.sessions') && sql.includes('FOR SHARE'));
  const kvitto = rader.findIndex(({ sql }) => sql.includes('play.table_receipts'));
  assert.ok(session > 0, 'sessionen låses');
  if (laserKvittot) assert.ok(kvitto > session, 'sessionen prövas före kvittot');
  else assert.equal(kvitto, -1, 'ett nej läser aldrig kvittot');
  // Bredvid transaktionen får bara närvaron skrivas.
  const bredvid = fragor.filter(({ klient, sql }) => !klient && /^\s*(?:INSERT|UPDATE|DELETE|WITH)/.test(sql));
  assert.ok(bredvid.every(({ sql }) => sql.includes('INTO play.table_presence')), 'inget annat sparas utanför transaktionen');
}

// Gammalt, det första av de tre fallen.
test('ett kommando är en transaktion, och sessionen prövas före kvittot, också vid ett omförsök', async (t) => {
  const h = await bordet(t);
  await h.satt('a1', 3);
  h.fragor.length = 0;
  const forsta = await h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) });
  provaTransaktionen(h.fragor, 'COMMIT', true);
  assert.deepEqual(forsta.result, { op: 'refill', version: forsta.snapshot.version }, 'bokföringens id följer aldrig med');
  const fore = await sparat(h.bas);
  assert.equal(await saldot(h.bas), 2 * SALDO);

  h.fragor.length = 0;
  const andra = await h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) });
  provaTransaktionen(h.fragor, 'COMMIT', true);
  assert.deepEqual([andra.replay, andra.result], [true, forsta.result]);
  assert.deepEqual(await sparat(h.bas), fore);
});

// Gammalt, det tredje av de tre fallen.
test('en session som tas bort väntar på kommandot, och sedan nekas också ett omförsök före kvittot', async (t) => {
  const h = await bordet(t);
  await h.satt('a1', 3);
  const { session } = await h.spelaren('a1');
  let borttagen: Promise<unknown> | undefined;
  let klar = false;
  h.krok = async ({ sql, klient }, vidare) => {
    if (klient && sql === 'COMMIT' && !borttagen) {
      borttagen = h.bas.admin.query('DELETE FROM identity.sessions WHERE digest = $1', [session]).then(() => {
        klar = true;
      });
      await vantarPaLas(h.bas, 1);
      assert.equal(klar, false, 'kommandot håller sessionen tills det är sparat');
    }
    return vidare();
  };
  const forsta = await h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) });
  assert.equal(forsta.replay, false);
  await borttagen;
  h.krok = null;
  const fore = await sparat(h.bas);

  h.fragor.length = 0;
  await nekas(h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) }), 'ej_inloggad', 401);
  provaTransaktionen(h.fragor, 'ROLLBACK', false);
  assert.deepEqual(await sparat(h.bas), fore);
});

// Samtidigt ------------------------------------------------------------------------------------------------------------------

test('tio samtidiga försök med samma commandId: en ändring och ett kvitto, och alla får samma svar', async (t) => {
  const h = await bordet(t);
  await h.satt('a1', 3);
  h.notiser.length = 0;
  const svar = await Promise.all(Array.from({ length: 10 }, () => h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) })));
  assert.equal(svar.filter(({ replay }) => !replay).length, 1);
  for (const { result } of svar) assert.deepEqual(result, svar[0]!.result);
  assert.equal(await saldot(h.bas), 2 * SALDO);
  assert.equal(await antalet(h.bas, "play.ledger WHERE player_id = $1 AND kind = 'refill'", A1), 1);
  assert.equal(await antalet(h.bas, 'play.table_receipts WHERE command_id = $1', kommandoId(50)), 1);
  assert.deepEqual(h.notiser, [['sparat', BORDET], ['spelare', A1, BORDET]], 'bara det första försöket ändrade något');
});

test('två anslutningar för samma spelare satsar tillsammans mer än saldot: en vinner', async (t) => {
  // Utan det globala låset, som steg 8 tar bort. Annars är det inte spelarens eget lås som provas.
  const h = await bordet(t, { globaltLas: false });
  const webben = await kontoret(h.bas);
  await webben.spelet('live', ID.spel.pausat);
  const fonster = { [BORDET]: await h.satt('a1', 3), [ANDRA_BORDET]: await h.satt('a1', 3, { bordId: ANDRA_BORDET }) };
  // 60 000 vid vart bord ryms var för sig, men inte tillsammans.
  const marker = { [BORDET]: 50_000, [ANDRA_BORDET]: 10_000 };
  await h.skicka('a1', 'bet', { windowId: fonster[BORDET], seat: 3, field: 'main', chip: 10_000 });
  for (let nr = 0; nr < 4; nr++) {
    await h.skicka('a1', 'bet', { windowId: fonster[ANDRA_BORDET], seat: 3, field: 'main', chip: 10_000 }, { bordId: ANDRA_BORDET });
  }
  // Kvar är 50 000. Den som först ska reservera väntar tills den andra står på ett lås, eller har kommit lika långt.
  let framme = 0;
  h.krok = async ({ sql, klient }, vidare) => {
    if (klient && /(?:INTO|UPDATE) play\.wallet_reservations/.test(sql) && ++framme === 1) {
      await Promise.race([vantarPaLas(h.bas, 1), (async () => {
        while (framme < 2) await vanta(5);
      })()]);
    }
    return vidare();
  };
  const satsa = (bordId: string, chip: number) => h.skicka('a1', 'bet', { windowId: fonster[bordId], seat: 3, field: 'main', chip }, { bordId });
  const utfall = await Promise.allSettled([satsa(BORDET, marker[BORDET]!), satsa(ANDRA_BORDET, marker[ANDRA_BORDET]!)]);
  h.krok = null;
  framme = 2;
  const nej = utfall.filter((ett) => ett.status === 'rejected');
  // Den mindre kan vinna, och då ryms inte den större. Vinner den större är inget kvar.
  assert.equal(nej.length, 1, 'exakt en vinner');
  await nekas(Promise.reject(nej[0]!.reason), 'INSUFFICIENT_BALANCE', 409);
  const { rows } = await h.bas.admin.query<{ summa: number }>(
    'SELECT sum(amount_minor)::int AS summa FROM play.wallet_reservations WHERE player_id = $1', [A1],
  );
  assert.equal(rows[0]!.summa, utfall[0]!.status === 'fulfilled' ? SALDO : SALDO - 40_000);
  assert.equal(await saldot(h.bas), SALDO, 'en insats som bara är lagd drar inget');
});

// Förbindelsen bryts under COMMIT -----------------------------------------------------------------------------------------

test('förbindelsen bryts under COMMIT: svaret är 503 och aldrig ett nej, och omförsöket blir rätt vare sig kommandot sparades eller inte', async (t) => {
  for (const hann of [true, false]) {
    await t.test(hann ? 'kommandot sparades' : 'kommandot sparades inte', async (t2) => {
      const h = await bordet(t2);
      await h.satt('a1', 3);
      const fore = await sparat(h.bas);
      let bruten = false;
      h.krok = async ({ sql, klient }, vidare) => {
        if (bruten || !klient || sql !== 'COMMIT') return vidare();
        bruten = true;
        const { rows } = await klient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        if (hann) await vidare();
        await h.bas.admin.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid]);
        if (hann) throw avbrott();
        return vidare();
      };
      await nekas(h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) }), 'bordet_otillgangligt', 503);
      h.krok = null;
      assert.equal(bruten, true);
      assert.equal(await saldot(h.bas), hann ? 2 * SALDO : SALDO);
      if (!hann) assert.deepEqual(await sparat(h.bas), fore);
      assert.doesNotMatch(JSON.stringify(h.logg), /example\.test/);

      const andra = await h.skicka('a1', 'refill', {}, { commandId: kommandoId(50) });
      assert.deepEqual([andra.replay, andra.result.op, andra.snapshot.me.available], [hann, 'refill', 2 * SALDO]);
      assert.equal(await saldot(h.bas), 2 * SALDO, 'en påfyllning, inte två');
      assert.equal(await antalet(h.bas, 'play.table_receipts WHERE command_id = $1', kommandoId(50)), 1);
    });
  }
});

// Bolaget stänger ------------------------------------------------------------------------------------------------------------

test('spelet pausas eller bolaget stängs mellan två kommandon: nästa nekas, och omförsöket av det förra nekas före kvittot', async (t) => {
  const h = await bordet(t);
  const webben = await kontoret(h.bas);
  const windowId = await h.satt('a1', 3);
  const satsa = (nr: number) => h.skicka('a1', 'bet', { windowId, seat: 3, field: 'main', chip: 1_000 }, { commandId: kommandoId(nr) });
  assert.equal((await satsa(100)).replay, false);
  const fore = await sparat(h.bas);

  const byten = {
    spelet: [() => webben.spelet('paused'), () => webben.spelet('live')],
    bolaget: [() => webben.bolaget('suspended'), () => webben.bolaget('active')],
  } as const;
  for (const [vad, [stang, oppna]] of Object.entries(byten)) {
    await stang();
    for (const nr of [100, 101]) await nekas(satsa(nr), 'spelet_stangt', 403);
    await oppna();

    // Stängs efter den första prövningen, men innan kommandot har fått sina lås. Då är det prövningen under lås som nekar.
    for (const nr of [100, 101]) {
      let stangd = false;
      h.krok = async ({ sql, klient }, vidare) => {
        if (klient && sql.startsWith('BEGIN') && !stangd) {
          stangd = true;
          await stang();
        }
        return vidare();
      };
      h.fragor.length = 0;
      await nekas(satsa(nr), 'spelet_stangt', 403);
      h.krok = null;
      assert.ok(stangd, `${vad} stängdes aldrig under kommandot`);
      assert.ok(h.fragor.some(({ sql }) => sql === 'ROLLBACK') && !h.fragor.some(({ sql }) => sql.includes('table_receipts')), 'nej före kvittot');
      await oppna();
    }
    assert.deepEqual(await sparat(h.bas), fore, vad);
  }
  assert.equal((await satsa(100)).replay, true, 'när det är öppet igen finns svaret kvar');
  assert.equal((await satsa(101)).replay, false);
});

// Steg 8 ändrar det här: då ska det påbörjade kommandot nekas eller bolagets stängning vänta.
test('bolaget stängs medan ett kommando pågår: det påbörjade går klart, och nästa nekas', async (t) => {
  const h = await bordet(t);
  const webben = await kontoret(h.bas);
  await Promise.all([h.spelaren('a1'), h.spelaren('a2')]);
  const windowId = await h.satt('a1', 3);
  h.notiser.length = 0;

  let nasta: Promise<unknown> | undefined;
  h.krok = async ({ sql, klient }, vidare) => {
    if (klient && sql === 'COMMIT' && !nasta) {
      // Den andra spelaren är redan släppt förbi den första prövningen och väntar på bordets lås när bolaget stängs.
      nasta = h.skicka('a2', 'join', { memberGen: 0, seats: [4], seatGens: { 4: 0 } }, { commandId: kommandoId(60) });
      nasta.catch(() => {});
      await vantarPaLas(h.bas, 1);
      await webben.bolaget('suspended');
    }
    return vidare();
  };
  const paborjat = await h.skicka('a1', 'bet', { windowId, seat: 3, field: 'main', chip: 1_000 });
  assert.deepEqual([paborjat.replay, paborjat.snapshot.me.available], [false, SALDO - 1_000]);
  assert.ok(nasta);
  await nekas(nasta, 'spelet_stangt', 403);
  h.krok = null;
  await nekas(h.skicka('a1', 'bet', { windowId, seat: 3, field: 'main', chip: 1_000 }), 'spelet_stangt', 403);

  assert.equal(await antalet(h.bas, 'play.table_members WHERE player_id = $1', ID.spelare.a2), 0);
  assert.equal(await antalet(h.bas, 'play.table_receipts WHERE command_id = $1', kommandoId(60)), 0);
  assert.deepEqual(h.notiser, [['sparat', BORDET], ['spelare', A1, BORDET]], 'ett nekat kommando säger inget till någon');
});
