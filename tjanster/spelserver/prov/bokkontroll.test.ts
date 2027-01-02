// Driftkontrollen av bokföringen: när den går, vad ett fel blir, och chefens svar. De tre sista proven går mot riktig
// PostgreSQL, som rollen spelserver. Vad som räknas som en avvikelse prövas i grund/planbok. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Tx } from '@scout/grund-databas';
import { type Bokforingsfel, kontrolleraNastaSpelare } from '@scout/grund-planbok/bocker';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { type Bokval, skapaBokforingskontroll } from '../bokkontroll.ts';
import { skapaKanaltjanst } from '../kanal/tjanst.ts';
import { rutter } from '../rutter.ts';
import { speltyp } from '../spellista.ts';
import { kommandoId, latsadTid, PUBLIK, START, tvattade, varv } from './hjalp.ts';
import { gaendeKlocka, nyBas } from './starta.ts';

const MINUT = 60_000;
type Falt = Record<string, unknown>;
const INGEN = { senast: null, misslyckad: null };
const avvikelsen = (spelarId: string = ID.spelare.a1): Bokforingsfel => ({ slag: 'saldo', spelarId, rundaId: null, vantat: 100_000, fanns: 100_001 });

/** Svarar på transaktionens egna satser. Kontrollen byts ut i proven som använder den. */
const tomPool = (): Databaspool => {
  const klient = { query: async (sql: string) => ({ rows: [], rowCount: 0, command: sql }), release: () => {} };
  return { ...klient, connect: async () => klient, end: async () => {} } as unknown as Databaspool;
};
/** kontrollera är den första spelarens kontroll, och fler är de som kommer efter. antal räknar gångerna den första prövas. */
function rigg(t: TestContext, kontrollera: () => Promise<Bokforingsfel[]>, fler: readonly (() => Promise<Bokforingsfel[]>)[] = []) {
  const tid = latsadTid(t);
  const logg: Falt[] = [];
  let antal = 0;
  const kontroll = skapaBokforingskontroll({ pool: tomPool(), klocka: tid, logga: (rad) => void logg.push(rad) }, {
    async provaNasta(_las, efter) {
      const plats = efter === null ? 0 : Number(efter) + 1;
      if (plats === 0) antal += 1;
      const prova = [kontrollera, ...fler][plats];
      return prova ? { spelarId: String(plats), fel: await prova() } : null;
    },
  });
  return {
    kontroll, logg,
    antal: () => antal,
    /** Går fram till strax före, och sedan över gränsen. Svaret är antalet kontroller före och efter. */
    async over(ms: number): Promise<[number, number]> {
      tid.stega(ms - 1);
      await varv();
      const fore = antal;
      tid.stega(1);
      await varv();
      return [fore, antal];
    },
  };
}

// Utan databas -------------------------------------------------------------------------------------------------------

test('den första kontrollen väntar en minut, sedan går den varje timme, och tätare efter en avvikelse eller ett fel', async (t) => {
  let svar: () => Promise<Bokforingsfel[]> = async () => [];
  const h = rigg(t, () => svar());
  h.kontroll.starta();
  assert.deepEqual(h.kontroll.utfall(), INGEN);
  assert.deepEqual(await h.over(MINUT), [0, 1]);
  assert.deepEqual(h.kontroll.utfall(), { senast: { vid: START + MINUT, avvikelser: 0 }, misslyckad: null });

  svar = async () => [avvikelsen(), avvikelsen(ID.spelare.b1)];
  assert.deepEqual(await h.over(60 * MINUT), [1, 2]);
  const hittad = { vid: START + 61 * MINUT, avvikelser: 2 };
  assert.deepEqual(h.kontroll.utfall(), { senast: hittad, misslyckad: null });

  // Ett fel gömmer aldrig en avvikelse som redan är hittad, och det räknas aldrig som att bokföringen stämmer.
  svar = () => Promise.reject(Object.assign(new Error(`saldot för ${ID.spelare.a1}`), { code: '57014' }));
  assert.deepEqual(await h.over(10 * MINUT), [2, 3]);
  assert.deepEqual(h.kontroll.utfall(), { senast: hittad, misslyckad: START + 71 * MINUT });

  svar = async () => [];
  assert.deepEqual(await h.over(10 * MINUT), [3, 4]);
  assert.deepEqual(h.kontroll.utfall(), { senast: { vid: START + 81 * MINUT, avvikelser: 0 }, misslyckad: null });

  assert.deepEqual(h.logg.map(({ tidMs: _tidMs, ...rad }) => rad), [
    { slag: 'bokforing', utfall: 'stammer', avvikelser: 0 }, { slag: 'bokforing', utfall: 'avviker', avvikelser: 2 },
    { slag: 'bokforing', utfall: 'gick_inte', avvikelser: 0, kod: '57014' }, { slag: 'bokforing', utfall: 'stammer', avvikelser: 0 },
  ]);
  assert.ok(!JSON.stringify(h.logg).includes(ID.spelare.a1));

  await h.kontroll.stang();
  assert.deepEqual(await h.over(120 * MINUT), [4, 4], 'ingen kontroll efter stoppet');
});

test('två som frågar samtidigt delar kontroll, en långsam får ingen kö, och stoppet väntar in den', async (t) => {
  let svar = Promise.withResolvers<Bokforingsfel[]>();
  const h = rigg(t, () => svar.promise);
  h.kontroll.starta();
  assert.deepEqual(await h.over(MINUT), [0, 1]);
  const [ena, andra] = [h.kontroll.kontrollera(), h.kontroll.kontrollera()];
  assert.equal(ena, andra);
  assert.deepEqual(await h.over(180 * MINUT), [1, 1], 'en kontroll till började medan den första pågick');
  assert.deepEqual(h.kontroll.utfall(), INGEN, 'ett halvt utfall syns aldrig');
  svar.resolve([]);
  await Promise.all([ena, andra]);
  assert.deepEqual([h.antal(), h.logg.length], [1, 1], 'ett utfall, skrivet en gång');
  // Tiden är när läsningen började: det är då bokföringen stämde.
  assert.deepEqual(h.kontroll.utfall(), { senast: { vid: START + MINUT, avvikelser: 0 }, misslyckad: null });

  svar = Promise.withResolvers<Bokforingsfel[]>();
  const sista = h.kontroll.kontrollera();
  let stangd = false;
  const stoppet = h.kontroll.stang().then(() => void (stangd = true));
  await varv();
  assert.equal(stangd, false, 'poolen får inte stängas under kontrollen');
  svar.resolve([]);
  await Promise.all([sista, stoppet]);
  assert.deepEqual(await h.over(120 * MINUT), [2, 2]);
});

test('fel på fel ger allt glesare försök, upp till en timme, och en kontroll som går börjar om', async (t) => {
  // 57014: databasen avbröt kontrollen för att den tog för lång tid. Nästa försök blir inte kortare av att komma tätt.
  const fel = () => Promise.reject(Object.assign(new Error('avbruten'), { code: '57014' }));
  let svar: () => Promise<Bokforingsfel[]> = fel;
  const h = rigg(t, () => svar());
  h.kontroll.starta();
  assert.deepEqual(await h.over(MINUT), [0, 1]);
  for (const [nr, minuter] of [10, 20, 40, 60, 60].entries()) assert.deepEqual(await h.over(minuter * MINUT), [nr + 1, nr + 2], `${minuter} minuter`);

  svar = async () => [avvikelsen()];
  assert.deepEqual(await h.over(60 * MINUT), [6, 7]);
  svar = fel;
  assert.deepEqual(await h.over(10 * MINUT), [7, 8], 'en avvikelse är inget fel i kontrollen');
  assert.deepEqual(await h.over(10 * MINUT), [8, 9], 'räkningen började om');
  assert.deepEqual(await h.over(20 * MINUT), [9, 10]);
  await h.kontroll.stang();
});

test('avvikelserna räknas över alla spelare, och ett fel hos en gömmer aldrig dem som hittades före den', async (t) => {
  const faller = () => Promise.reject(Object.assign(new Error('avbruten'), { code: '57014' }));
  let sist: () => Promise<Bokforingsfel[]> = faller;
  const h = rigg(t, async () => [avvikelsen()], [async () => [], () => sist()]);
  await h.kontroll.kontrollera();
  assert.deepEqual(h.kontroll.utfall(), { senast: { vid: START, avvikelser: 1 }, misslyckad: START });
  sist = async () => [avvikelsen(ID.spelare.b1)];
  await h.kontroll.kontrollera();
  assert.deepEqual(h.kontroll.utfall(), { senast: { vid: START, avvikelser: 2 }, misslyckad: null });
  // Den avbrutna hann bara se en, så den förra säger mer.
  sist = faller;
  await h.kontroll.kontrollera();
  assert.deepEqual(h.kontroll.utfall(), { senast: { vid: START, avvikelser: 2 }, misslyckad: START });
  const avbruten = { slag: 'bokforing', utfall: 'gick_inte', avvikelser: 1, kod: '57014' };
  assert.deepEqual(h.logg.map(({ tidMs: _tidMs, ...rad }) => rad), [avbruten, { slag: 'bokforing', utfall: 'avviker', avvikelser: 2 }, avbruten]);
});

test('stoppet väntar bara in spelaren som prövas, och en halv kontroll blir inget utfall', async (t) => {
  const svar = Promise.withResolvers<Bokforingsfel[]>();
  let andra = 0;
  const h = rigg(t, () => svar.promise, [async () => {
    andra += 1;
    return [];
  }]);
  const kontrollen = h.kontroll.kontrollera();
  await varv();
  const stoppet = h.kontroll.stang();
  svar.resolve([]);
  await Promise.all([kontrollen, stoppet]);
  assert.equal(andra, 0, 'nästa spelare prövades efter stoppet');
  assert.deepEqual([h.kontroll.utfall(), h.logg], [INGEN, []]);
});

// Mot databasen ------------------------------------------------------------------------------------------------------

/** Den riktiga tjänsten, med en första kontroll direkt och nästa först när provet har läst utfallet. */
async function tjansten(t: TestContext, bokval: Partial<Bokval> = {}) {
  const bas = await nyBas(t);
  const pool = bas.som('spelserver');
  const klocka = gaendeKlocka();
  const logg: Falt[] = [];
  const tjanst = skapaKanaltjanst({
    kanal: { pool, ursprung: PUBLIK, klocka: () => new Date(klocka.nu()), logg: () => {} },
    pool, typ: speltyp('blackjack'), slump: deterministicRandom('matrisen'), klocka, commit: null, karnsumma: null, logga: (rad) => void logg.push(rad),
  }, { bokval: { forstaMs: 1, glestMs: 20, omMs: 20, ...bokval } });
  bas.servrar.add(() => tjanst.stang());
  const { huvuden } = await provaktor(bas, 'scout');
  const cookie = huvuden.get('cookie')!;
  const { verk } = rutter(tjanst).find(({ slag }) => slag === 'bocker')!;
  const fraga = async (): Promise<{ text: string; senast: { vid: number; avvikelser: number } | null; misslyckad: number | null }> => {
    const svar = await verk(new Request(`${PUBLIK}/api/drift/bocker`, { headers: tvattade({ cookie }) }));
    assert.equal(svar.status, 200);
    const text = await svar.text();
    return { ...JSON.parse(text), text };
  };
  /** Chefens svar när en kontroll som började efter anropet är klar. */
  const nasta = async () => {
    const fran = klocka.nu();
    for (;;) {
      const svar = await fraga();
      if ((svar.misslyckad ?? svar.senast?.vid ?? 0) > fran) return svar;
      await new Promise((klar) => setTimeout(klar, 20));
    }
  };
  const { aktor } = await provaktor(bas, 'a1');
  assert.ok(aktor.slag === 'player');
  let nr = 0;
  const kommando = (op: string, falt: Falt = {}) =>
    tjanst.kommando(aktor, ID.bord.oppet, { op, commandId: kommandoId(++nr), ...falt }, new AbortController().signal);
  /** Sätter sig, satsar och startar rundan. */
  const tillRundan = async () => {
    const { snapshot: { windowId } } = await kommando('join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } });
    await kommando('bet', { windowId, seat: 3, field: 'main', chip: 10_000 });
    return (await kommando('ready', { windowId })).snapshot;
  };
  const saldot = async (): Promise<number> =>
    (await bas.admin.query<{ saldo: number }>('SELECT balance_minor AS saldo FROM play.players WHERE id = $1', [ID.spelare.a1])).rows[0]!.saldo;
  return { bas, tjanst, logg, nasta, tillRundan, saldot };
}

test('chefen ser att bokföringen stämmer, och en avvikelse som antal men aldrig vem eller hur mycket', { timeout: 120_000 }, async (t) => {
  const { bas, tjanst, logg, nasta, saldot } = await tjansten(t);
  await tjanst.starta();
  const hel = await nasta();
  assert.deepEqual([hel.senast?.avvikelser, hel.misslyckad], [0, null]);

  const andra = (belopp: number) => bas.admin.query('UPDATE play.players SET balance_minor = balance_minor + $2 WHERE id = $1', [ID.spelare.a1, belopp]);
  const fore = await saldot();
  await andra(777);
  const fel = await nasta();
  assert.deepEqual([fel.senast?.avvikelser, fel.misslyckad], [1, null]);
  assert.deepEqual(Object.keys(JSON.parse(fel.text) as object), ['senast', 'misslyckad']);
  // Tiderna är borta: deras siffror kan av en slump vara beloppets.
  const synligt = JSON.stringify([fel.text.replace(/"vid":\d+/, ''), logg.map(({ tidMs: _tidMs, ...rad }) => rad)]);
  for (const hemligt of [ID.spelare.a1, String(fore), String(fore + 777), 'saldo']) assert.ok(!synligt.includes(hemligt), hemligt);
  // Kontrollen säger till men rättar inget.
  assert.equal(await saldot(), fore + 777);
  await andra(-777);
  assert.equal((await nasta()).senast?.avvikelser, 0);
});

test('en runda som pågår är ingen avvikelse, och rundan väntar aldrig på en kontroll som är långsam', { timeout: 120_000 }, async (t) => {
  const slapp = Promise.withResolvers<void>();
  const last = Promise.withResolvers<number>();
  const hittade: Bokforingsfel[][] = [];
  const { bas, tjanst, nasta, tillRundan } = await tjansten(t, {
    async provaNasta(las, efter) {
      const svar = await kontrolleraNastaSpelare(las, efter);
      // Den som spelar hålls, med allt läst.
      if (svar?.spelarId !== ID.spelare.a1) return svar;
      hittade.push(svar.fel);
      last.resolve((await las.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid);
      await slapp.promise;
      return svar;
    },
  });
  t.after(() => slapp.resolve());
  await tjanst.starta();
  // Kontrollen har läst allt om spelaren och håller sin transaktion öppen. Rundan spelas under tiden.
  const pid = await last.promise;
  const { rows: las } = await bas.admin.query<{ mode: string }>(
    "SELECT DISTINCT mode FROM pg_locks WHERE pid = $1 AND locktype <> 'virtualxid'", [pid],
  );
  assert.deepEqual(las, [{ mode: 'AccessShareLock' }], 'det enda låset är det som varje SELECT tar');
  assert.equal((await tillRundan()).phase, 'round');
  const { rows: [dragna] } = await bas.admin.query(
    `SELECT count(*)::int AS dragna, (SELECT count(*)::int FROM play.settlements) AS avraknade FROM play.ledger WHERE kind = 'stake'`,
  );
  assert.deepEqual(dragna, { dragna: 1, avraknade: 0 });
  slapp.resolve();
  const fore = hittade.length;
  const svar = await nasta();
  assert.ok(hittade.length > fore, 'kontrollen gick om med insatsen dragen');
  assert.deepEqual([svar.senast?.avvikelser, svar.misslyckad], [0, null]);
});

test('ett läsfel är ett utfall: spelet går vidare, och nästa kontroll som lyckas tar bort det', { timeout: 120_000 }, async (t) => {
  const { bas, tjanst, logg, nasta, tillRundan, saldot } = await tjansten(t);
  await bas.admin.query('REVOKE SELECT ON play.settlements FROM spelserver');
  await tjanst.starta();
  const fallen = await nasta();
  assert.deepEqual([fallen.senast, typeof fallen.misslyckad], [null, 'number']);
  assert.deepEqual(logg.filter(({ slag }) => slag === 'bokforing').map(({ utfall, kod }) => [utfall, kod])[0], ['gick_inte', '42501']);
  assert.equal(tjanst.halsa().klar, true);
  assert.equal((await tillRundan()).phase, 'round');
  await bas.admin.query('GRANT SELECT ON play.settlements TO spelserver');
  const hel = await nasta();
  assert.deepEqual([hel.senast?.avvikelser, hel.misslyckad], [0, null]);

  // Databasen nekar själv en skrivning i kontrollen, fast rollen får skriva i tabellen.
  const fore = await saldot();
  const skrivande = skapaBokforingskontroll({ pool: bas.som('spelserver'), klocka: gaendeKlocka(), logga: (rad) => void logg.push(rad) }, {
    async provaNasta(las) {
      await (las as Tx).query('UPDATE play.players SET balance_minor = 0');
      return null;
    },
  });
  await skrivande.kontrollera();
  assert.equal(skrivande.utfall().senast, null);
  assert.ok(logg.some(({ kod }) => kod === '25006'));
  assert.equal(await saldot(), fore);
});
