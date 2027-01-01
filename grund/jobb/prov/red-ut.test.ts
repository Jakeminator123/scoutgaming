// Slutet på ett köp, i PGlite: studion ber om att det reds ut, och dealerworkern skriver hur det gick. Det första provet går hela
// vägen från klicket på köpknappen, mot den påhittade leverantören. De andra lägger in köpen förbi koden.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { JobbFel } from '../fel.ts';
import { hamta, klart } from '../ko.ts';
import { begarAvbrott } from '../koa.ts';
import { kopLage } from '../kop.ts';
import { lasJobb, lasKop, lasLetuppgift } from '../las.ts';
import { avslutaKop, redUt, sparaHittad } from '../red-ut.ts';
import { skickaKop } from '../skicka.ts';
import type { Hamtat, Jobb, Jobbtyp, Kop, Koplage, Koputfall, Leverantorssvar } from '../typer.ts';
import {
  ARBETARE, begarForbi, DEALER, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medKod, nyttId, PERSON, SKAPARE,
} from './hjalp.ts';
import { HOGST, klickaKop, kopmal, KOPT, kopraden, laggInTak, LEVERANTOR, nyLeverantor } from './hjalp-kop.ts';

/** Leverantören säger att köpet misslyckades, men inte vad det kostade. */
const OKANT: Koputfall = { lage: 'misslyckat', krediter: null };

type Varld = { admin: Databaspool; studio: Databaspool; worker: Databaspool };
async function varld(t: TestContext): Promise<Varld> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  await laggInTak(pool);
  return { admin: pool, studio: som('studio'), worker: som('dealerworker') };
}
async function ta(v: Varld, typ: Jobbtyp, id?: string, nu = NU): Promise<Hamtat> {
  const hamtat = await hamta(v.worker, { typer: [typ], arbetare: ARBETARE, nu });
  assert.ok(hamtat && (id === undefined || hamtat.id === id), `fel ${typ} i kön`);
  return hamtat;
}
type Hur = Parameters<typeof redUt>[1]['hur'];
const be = (v: Varld, kopId: string, hur: Hur, kontoId: string = SKAPARE): Promise<{ jobb: Jobb; ny: boolean }> =>
  transaktion(v.studio, (tx) => redUt(tx, { kopId, hur, kontoId, nu: NU }));
const avsluta = (v: Varld, hamtat: Hamtat, kopId: string, utfall: Koputfall, nu = efter(NU, 9)): Promise<void> =>
  transaktion(v.worker, (tx) => avslutaKop(tx, hamtat, { kopId, utfall, nu }));
/** Sökningen hos leverantören gav ett nummer. */
const hitta = (v: Varld, hamtat: Hamtat, kopId: string, uppgift: string): Promise<void> =>
  transaktion(v.worker, (tx) => sparaHittad(tx, hamtat, { kopId, uppgift }));
/** Det som jobbkoden för red-ut-kop gör: köpets slut och jobbets i samma transaktion. */
const redOchKlart = (v: Varld, hamtat: Hamtat, kopId: string, utfall: Koputfall): Promise<unknown> =>
  transaktion(v.worker, async (tx) => {
    await avslutaKop(tx, hamtat, { kopId, utfall, nu: NU });
    await klart(tx, hamtat, { lage: 'klart' }, NU);
  });

/** Alla köp som de står i databasen. Versionen säger om en rad har skrivits om, också med samma värden. */
const kopen = async (v: Varld): Promise<unknown> => (await v.admin.query('SELECT p.xmin::text AS version, p.* FROM studio.purchases p ORDER BY p.id')).rows;

/** Ett köp i det valda läget, vars jobb har tagit slut. Köpets nummer är jobbets plus 100. */
async function slutat(v: Varld, nr: number, lage: Koplage, uppgift: string | null = null): Promise<{ jobbId: string; kopId: string }> {
  const jobbId = await laggInJobb(v.admin, nr, { target_key: kopmal(nr) });
  await flyttaJobb(v.admin, jobbId, 'running');
  await flyttaJobb(v.admin, jobbId, 'failed');
  await laggInKop(v.admin, nr + 100, jobbId, lage, { provider_task_id: uppgift });
  return { jobbId, kopId: nyttId(nr + 100) };
}

test('ett oklart köp spärrar en ny nyckel tills det är utrett, åt vart håll det än blir, och den gamla nyckeln ger alltid det gamla', async (t) => {
  const v = await varld(t);
  const klick = (nr: number, mal: string): Promise<{ kop: Kop; jobb: Jobb; ny: boolean }> => transaktion(v.studio, klickaKop(nr, mal));
  const inget = async (): Promise<Leverantorssvar> => { throw new Error('svaret försvann'); };
  const mottagen = (uppgift: string) => async (): Promise<Leverantorssvar> => ({ svar: 'mottagen', uppgift });
  const fall = [
    ['aldrig-skickat', inget, null, { lage: 'aldrig_skickat' }, ['failed', 0]],
    ['hamta', mottagen('uppgift-1'), 'uppgift-1', { lage: 'lyckat', krediter: 20 }, ['succeeded', 20]],
    ['hamta', mottagen('uppgift-2'), 'uppgift-2', { lage: 'misslyckat', krediter: 5 }, ['failed', 5]],
    ['hamta', mottagen('uppgift-3'), 'uppgift-3', { lage: 'misslyckat', krediter: null }, ['failed', null]],
    // Leverantören tog emot köpet, men svaret försvann. Numret finns bara där tills sökningen hittar det.
    ['leta', inget, 'uppgift-4', { lage: 'lyckat', krediter: 20 }, ['succeeded', 20]],
  ] as const;
  for (const [nr, [hur, svara, uppgift, utfall, slut]] of fall.entries()) {
    const [gammal, ny] = [820 + nr * 2, 821 + nr * 2];
    const mal = kopmal(nr);
    const { kop, jobb } = await klick(gammal, mal);
    const hamtat = await ta(v, KOPT, jobb.id);
    const leverantor = nyLeverantor(svara);
    await skickaKop(v.worker, hamtat, { prova: async () => null, skicka: leverantor.skicka, avbryt: new AbortController().signal, nu: () => NU });
    await assert.rejects(be(v, kop.id, hur), medKod('pagar_redan'), 'jobbet pågår än');
    // Jobbet tar slut utan att köpet är avslutat, som när processen stängs.
    await transaktion(v.worker, (tx) => klart(tx, hamtat, { lage: 'misslyckat', kod: 'stoppad', omtag: true }, NU));

    await assert.rejects(klick(ny, mal), medKod('oklart_kop'));
    const begart = await be(v, kop.id, hur);
    assert.deepEqual([begart.ny, begart.jobb.typ, begart.jobb.mal], [true, 'red-ut-kop', `dealer/${DEALER.utanPerson}/kop/${kop.id}`]);
    assert.deepEqual(await be(v, kop.id, hur), { jobb: begart.jobb, ny: false }, 'två klick ger ett jobb');
    await assert.rejects(klick(ny, mal), medKod('oklart_kop'), 'det är inte utrett än');

    const reder = await ta(v, 'red-ut-kop', begart.jobb.id);
    if (hur === 'leta') {
      assert.deepEqual(reder.payload, { kop: kop.id, hamta: true, leta: true });
      assert.equal((await lasLetuppgift(v.worker, kop.id))?.referens, kop.id);
      await hitta(v, reder, kop.id, uppgift);
      await assert.rejects(klick(ny, mal), medKod('oklart_kop'), 'hittat är inte avslutat');
      await assert.rejects(be(v, kop.id, hur), medKod('har_nummer'), 'ett sent klick köar ingen ny sökning');
    }
    await redOchKlart(v, reder, kop.id, utfall);
    const rad = (await kopraden(v.admin, jobb.id))!;
    assert.deepEqual([rad.state, rad.credits_charged, rad.finished_at], [...slut, NU]);
    const nytt = await klick(ny, mal);
    assert.deepEqual([nytt.ny, nytt.kop.lage, nytt.jobb.id === jobb.id], [true, 'approved', false]);
    const igen = await klick(gammal, mal);
    assert.deepEqual([igen.ny, igen.kop.id, igen.kop.lage, igen.jobb.id], [false, kop.id, slut[0], jobb.id]);
    assert.equal(leverantor.antal(), 1);
    assert.equal(rad.provider_task_id, uppgift);
    // Nästa fall ska inte få det här jobbet ur kön.
    await begarForbi(v.admin, nytt.jobb.id);
  }
});

test('redUt nekar ett pågående jobb och fel val, och ger samma saknas för allt annat', async (t) => {
  const v = await varld(t);
  const oklart = await slutat(v, 301, 'unknown');
  const medNummer = await slutat(v, 302, 'submitted', 'uppgift-302');
  const nekas = async (kopId: string, hur: Hur, kod: string, falt?: string, kontoId?: string): Promise<void> => {
    await assert.rejects(be(v, kopId, hur, kontoId), (fel) => {
      assert.ok(fel instanceof JobbFel);
      assert.deepEqual([fel.kod, fel.falt, fel.message], [kod, falt, falt ? `${kod}: ${falt}` : kod]);
      return true;
    });
  };

  for (const hur of ['hamta', 'leta'] as const) await nekas(nyttId(999), hur, 'saknas');
  for (const { kopId } of [oklart, medNummer]) {
    for (const hur of ['hamta', 'aldrig-skickat', 'leta'] as const) await nekas(kopId, hur, 'saknas', undefined, ID.konton.aAdmin);
  }
  for (const [nr, lage] of [[303, 'approved'], [304, 'succeeded'], [305, 'failed']] as const) {
    const { kopId } = await slutat(v, nr, lage);
    for (const hur of ['aldrig-skickat', 'leta'] as const) await nekas(kopId, hur, 'saknas');
  }
  const annan = await slutat(v, 306, 'unknown');
  await v.admin.query("UPDATE studio.purchases SET provider = 'leverantor-3' WHERE id = $1", [annan.kopId]);
  await nekas(annan.kopId, 'aldrig-skickat', 'saknas');

  const pagar = await laggInJobb(v.admin, 307);
  await laggInKop(v.admin, 407, pagar, 'unknown');
  for (const lage of ['queued', 'running'] as const) {
    await flyttaJobb(v.admin, pagar, lage);
    for (const hur of ['aldrig-skickat', 'leta'] as const) await nekas(nyttId(407), hur, 'pagar_redan');
  }

  await nekas(oklart.kopId, 'hamta', 'felformad', 'hur');
  await nekas(medNummer.kopId, 'aldrig-skickat', 'felformad', 'hur');
  // Numret finns, så resultatet går att hämta. En sökning hade bara kunnat ge samma sak eller ett annat köp.
  await nekas(medNummer.kopId, 'leta', 'har_nummer');
  await nekas(oklart.kopId, 'annat' as Hur, 'felformad', 'hur');
  await nekas('inget id', 'hamta', 'felformad', 'kopId');
  assert.deepEqual((await v.admin.query("SELECT FROM studio.jobs WHERE kind = 'red-ut-kop'")).rows, []);
});

test('ett köp går att reda ut medan personen raderas, och jobbet går inte att avbryta', async (t) => {
  const v = await varld(t);
  const bestallning = await laggInBestallning(v.admin, 390, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const jobbId = await laggInJobb(v.admin, 301, { order_id: bestallning, person_id: PERSON.a });
  await flyttaJobb(v.admin, jobbId, 'running');
  await flyttaJobb(v.admin, jobbId, 'failed');
  await laggInKop(v.admin, 401, jobbId, 'unknown');
  await v.admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON.a]);

  const { jobb } = await be(v, nyttId(401), 'aldrig-skickat');
  assert.equal(await transaktion(v.studio, (tx) => begarAvbrott(tx, { jobbId: jobb.id, kontoId: SKAPARE, nu: NU })), 'gar_inte');
  const hittade = await lasJobb(v.studio, { personId: PERSON.a, dealerIds: [DEALER.medPersonA] });
  assert.deepEqual(hittade.map(({ id }) => id), [jobb.id], 'raderingen hittar jobbet och väntar in det');
  await redOchKlart(v, await ta(v, 'red-ut-kop', jobb.id), nyttId(401), { lage: 'aldrig_skickat' });
  assert.equal((await kopraden(v.admin, jobbId))!.state, 'failed');
});

test('avslutaKop nekar fel jobb, fel köp och ett utfall som inte går ihop med köpet, och ändrar då inget', async (t) => {
  const v = await varld(t);
  const LYCKAT: Koputfall = { lage: 'lyckat', krediter: 20 };
  const ALDRIG: Koputfall = { lage: 'aldrig_skickat' };
  const nekas = async (hamtat: Hamtat, kopId: string, utfall: Koputfall, kod: Parameters<typeof medKod>[0], falt?: string): Promise<void> => {
    const fore = await kopen(v);
    await assert.rejects(avsluta(v, hamtat, kopId, utfall), (fel) => medKod(kod)(fel) && (fel as JobbFel).falt === falt, `${kod} ${falt}`);
    assert.deepEqual(await kopen(v), fore);
  };
  const medNummer = await slutat(v, 301, 'submitted', 'uppgift-301');
  const annat = await slutat(v, 302, 'unknown', 'uppgift-302');
  const utan = await slutat(v, 303, 'unknown');

  // Ett red-ut-kop gäller bara köpet i sin payload, och bara medan det pågår och är arbetarens.
  const hamtar = await ta(v, 'red-ut-kop', (await be(v, medNummer.kopId, 'hamta')).jobb.id);
  await nekas(hamtar, annat.kopId, LYCKAT, 'saknas');
  await nekas(hamtar, nyttId(999), LYCKAT, 'saknas');
  await nekas({ ...hamtar, payload: { kop: annat.kopId, hamta: true } }, annat.kopId, LYCKAT, 'saknas');
  for (const fel of [{ arbetare: 'arbetare-2' }, { forsok: 2 }, { startad: efter(NU, 1) }]) await nekas({ ...hamtar, ...fel }, medNummer.kopId, LYCKAT, 'forlorat');
  // Ett annat slags jobb gäller inget köp alls, vad payloaden än säger.
  const bakar = await laggInJobb(v.admin, 311, { payload: JSON.stringify({ kop: medNummer.kopId, hamta: false }) });
  await nekas(await ta(v, 'baka-rorelser', bakar), medNummer.kopId, LYCKAT, 'saknas');

  for (const krediter of [-1, 1.5, Number.NaN, 2 ** 31]) await nekas(hamtar, medNummer.kopId, { lage: 'misslyckat', krediter }, 'felformad', 'krediter');
  // Bara ett misslyckat köp får ha ett okänt belopp, och då är det null. Ett som saknas är ett fel i jobbets kod.
  for (const utfall of [{ lage: 'lyckat', krediter: null }, { lage: 'lyckat' }, { lage: 'misslyckat' }]) {
    await nekas(hamtar, medNummer.kopId, utfall as Koputfall, 'felformad', 'krediter');
  }
  await nekas(hamtar, medNummer.kopId, ALDRIG, 'felformad', 'utfall');
  const aldrig = await ta(v, 'red-ut-kop', (await be(v, utan.kopId, 'aldrig-skickat')).jobb.id);
  for (const utfall of [{ lage: 'lyckat', krediter: 0 }, { lage: 'misslyckat', krediter: 0 }, OKANT] as const) {
    await nekas(aldrig, utan.kopId, utfall, 'felformad', 'uppgift');
  }
  // Numret kom efter att människan sa att köpet aldrig skickades.
  await v.admin.query("UPDATE studio.purchases SET provider_task_id = 'uppgift-303' WHERE id = $1", [utan.kopId]);
  await nekas(aldrig, utan.kopId, ALDRIG, 'felformad', 'utfall');
  // Människan bad om att hämta. Då får jobbet inte säga att köpet aldrig skickades, också när numret saknas.
  await v.admin.query('UPDATE studio.purchases SET provider_task_id = NULL WHERE id = $1', [medNummer.kopId]);
  await nekas(hamtar, medNummer.kopId, ALDRIG, 'felformad', 'utfall');
  await v.admin.query("UPDATE studio.purchases SET provider_task_id = 'uppgift-301' WHERE id = $1", [medNummer.kopId]);

  await flyttaJobb(v.admin, aldrig.id, 'failed');
  await nekas(aldrig, utan.kopId, LYCKAT, 'forlorat');
  await redOchKlart(v, hamtar, medNummer.kopId, LYCKAT);
  await nekas(hamtar, medNummer.kopId, LYCKAT, 'forlorat');

  // Köpets eget jobb får inte säga att köpet aldrig skickades, och inte avsluta ett köp som inte är skickat eller redan är slut.
  const eget = await ta(v, 'baka-rorelser', await laggInJobb(v.admin, 321));
  await laggInKop(v.admin, 421, eget.id, 'unknown');
  await nekas(eget, nyttId(421), ALDRIG, 'felformad', 'utfall');
  for (const [lage, slut] of [['approved', null], ['succeeded', NU], ['failed', NU]] as const) {
    await v.admin.query("UPDATE studio.purchases SET state = $2, finished_at = $3, credits_charged = 1, provider_task_id = 'uppgift-421' WHERE id = $1", [nyttId(421), lage, slut]);
    await nekas(eget, nyttId(421), LYCKAT, 'saknas');
    // Också samma lyckade avslut en gång till: filernas rader sparas ihop med det.
    await nekas(eget, nyttId(421), { lage: 'lyckat', krediter: 1 }, 'saknas');
  }
});

test('en tom sökning lämnar köpet oklart: målet är spärrat, högsta priset räknas och bara en människa säger att det aldrig skickades', async (t) => {
  const v = await varld(t);
  // Jobbet tog slut innan någon hann skriva att köpet är oklart. Städningen gör det när sökningens jobb hämtas.
  const { kopId, jobbId } = await slutat(v, 301, 'submitted');
  const kvar = async (): Promise<void> => {
    const rad = (await kopraden(v.admin, jobbId))!;
    assert.deepEqual([rad.state, rad.provider_task_id, rad.credits_charged, rad.finished_at], ['unknown', null, null, null]);
    await assert.rejects(transaktion(v.studio, klickaKop(820, kopmal(301))), medKod('oklart_kop'));
    assert.equal((await kopLage(v.studio, { leverantor: LEVERANTOR, nu: efter(NU, 40 * 86_400) })).anvant, HOGST);
  };

  const sokta: string[] = [];
  for (const varv of ['den första', 'en till']) {
    const { jobb, ny } = await be(v, kopId, 'leta');
    assert.equal(ny, true, varv);
    sokta.push(jobb.id);
    const letar = await ta(v, 'red-ut-kop', jobb.id);
    const fore = await kopen(v);
    // Jobbet vet bara att det inte hittade köpet. Det är inte samma sak som att det aldrig skickades.
    await assert.rejects(avsluta(v, letar, kopId, { lage: 'aldrig_skickat' }), (fel) => medKod('felformad')(fel) && (fel as JobbFel).falt === 'utfall');
    for (const utfall of [{ lage: 'lyckat', krediter: 0 }, { lage: 'misslyckat', krediter: 0 }, OKANT] as const) {
      await assert.rejects(avsluta(v, letar, kopId, utfall), (fel) => medKod('felformad')(fel) && (fel as JobbFel).falt === 'uppgift');
    }
    await transaktion(v.worker, (tx) => klart(tx, letar, { lage: 'klart' }, NU));
    assert.deepEqual(await kopen(v), fore);
    await kvar();
  }
  assert.equal(new Set(sokta).size, 2);

  const { jobb, ny } = await be(v, kopId, 'aldrig-skickat');
  assert.equal(ny, true);
  await redOchKlart(v, await ta(v, 'red-ut-kop', jobb.id), kopId, { lage: 'aldrig_skickat' });
  const rad = (await kopraden(v.admin, jobbId))!;
  assert.deepEqual([rad.state, rad.provider_task_id, rad.credits_charged], ['failed', null, 0]);
  assert.equal((await transaktion(v.studio, klickaKop(820, kopmal(301)))).ny, true);
});

test('sparaHittad skriver bara numret som saknas på just det köp som jobbet letar efter, och ändrar annars inget', async (t) => {
  const v = await varld(t);
  const nekas = async (hamtat: Hamtat, kopId: string, uppgift: unknown, kod: Parameters<typeof medKod>[0], falt?: string): Promise<void> => {
    const fore = await kopen(v);
    await assert.rejects(hitta(v, hamtat, kopId, uppgift as string), (fel) => {
      assert.ok(medKod(kod)(fel) && (fel as JobbFel).falt === falt, `${kod} ${falt}: ${String(fel)}`);
      // Felet kan hamna i en logg, och numret är leverantörens.
      if (typeof uppgift === 'string' && uppgift !== '') assert.ok(!inspect(fel, { depth: null, showHidden: true }).includes(uppgift), 'felet bär numret');
      return true;
    });
    assert.deepEqual(await kopen(v), fore);
  };
  const [sokt, annat, medNummer, sagtAldrig] = [
    await slutat(v, 301, 'unknown'), await slutat(v, 302, 'unknown'), await slutat(v, 303, 'submitted', 'uppgift-303'), await slutat(v, 304, 'unknown'),
  ];
  const letar = await ta(v, 'red-ut-kop', (await be(v, sokt.kopId, 'leta')).jobb.id);

  // Bara köpet i jobbets rad, vad den som anropar än säger.
  for (const kopId of [annat.kopId, nyttId(999)]) await nekas(letar, kopId, 'uppgift-1', 'saknas');
  await nekas({ ...letar, payload: { kop: annat.kopId, hamta: true, leta: true } }, annat.kopId, 'uppgift-1', 'saknas');
  await nekas(letar, 'inget id', 'uppgift-1', 'felformad', 'kopId');
  for (const fel of [{ arbetare: 'arbetare-2' }, { forsok: 2 }, { startad: efter(NU, 1) }]) await nekas({ ...letar, ...fel }, sokt.kopId, 'uppgift-1', 'forlorat');

  // Bara ett jobb som ska leta: inte ett annat slag med samma uppgift, inte köpets eget och inte de två andra valen.
  const lika = JSON.stringify({ kop: sokt.kopId, hamta: true, leta: true });
  await nekas(await ta(v, 'baka-rorelser', await laggInJobb(v.admin, 311, { payload: lika })), sokt.kopId, 'uppgift-1', 'saknas');
  const eget = await ta(v, 'baka-rorelser', await laggInJobb(v.admin, 312));
  await laggInKop(v.admin, 412, eget.id, 'submitted');
  await nekas(eget, nyttId(412), 'uppgift-1', 'saknas');
  const hamtar = await ta(v, 'red-ut-kop', (await be(v, medNummer.kopId, 'hamta')).jobb.id);
  await v.admin.query('UPDATE studio.purchases SET provider_task_id = NULL WHERE id = $1', [medNummer.kopId]);
  await nekas(hamtar, medNummer.kopId, 'uppgift-1', 'saknas');
  await v.admin.query("UPDATE studio.purchases SET provider_task_id = 'uppgift-303' WHERE id = $1", [medNummer.kopId]);
  const aldrig = await ta(v, 'red-ut-kop', (await be(v, sagtAldrig.kopId, 'aldrig-skickat')).jobb.id);
  await nekas(aldrig, sagtAldrig.kopId, 'uppgift-1', 'saknas');

  for (const uppgift of ['', 'uppgift 1', 'uppgift-1\n', 'uppgift-å', 'https://tjanst.example/1', 'u'.repeat(201), undefined, null, 1]) {
    await nekas(letar, sokt.kopId, uppgift, 'felformad', 'uppgift');
  }
  await nekas(letar, sokt.kopId, 'uppgift-303', 'felformad', 'uppgift');
  await assert.rejects(
    transaktion(v.studio, (tx) => sparaHittad(tx, letar, { kopId: sokt.kopId, uppgift: 'uppgift-1' })),
    (fel) => (fel as { code?: unknown }).code === '42501',
  );

  // Ett köp som redan är slut öppnas aldrig av en sökning, vem som än stängde det.
  const fore = (await kopraden(v.admin, sokt.jobbId))!;
  for (const [lage, krediter, uppgift] of [['failed', 0, null], ['failed', null, 'uppgift-1'], ['succeeded', 20, 'uppgift-1']] as const) {
    await v.admin.query('UPDATE studio.purchases SET state = $2, credits_charged = $3, provider_task_id = $4, finished_at = $5 WHERE id = $1', [sokt.kopId, lage, krediter, uppgift, NU]);
    await nekas(letar, sokt.kopId, 'uppgift-1', 'saknas');
  }
  await v.admin.query("UPDATE studio.purchases SET state = 'unknown', credits_charged = NULL, provider_task_id = NULL, finished_at = NULL WHERE id = $1", [sokt.kopId]);

  await hitta(v, letar, sokt.kopId, 'uppgift-1');
  assert.deepEqual(await kopraden(v.admin, sokt.jobbId), { ...fore, state: 'submitted', provider_task_id: 'uppgift-1' });
  const hittat = await kopen(v);
  await hitta(v, letar, sokt.kopId, 'uppgift-1');
  assert.deepEqual(await kopen(v), hittat, 'samma nummer igen skriver inget');
  await nekas(letar, sokt.kopId, 'uppgift-2', 'har_nummer');
  await redOchKlart(v, letar, sokt.kopId, { lage: 'lyckat', krediter: 20 });
  await nekas(letar, sokt.kopId, 'uppgift-1', 'forlorat');

  // Jobbet tog slut eller togs om innan sökningen svarade.
  const slut = await ta(v, 'red-ut-kop', (await be(v, annat.kopId, 'leta')).jobb.id);
  await transaktion(v.worker, (tx) => klart(tx, slut, { lage: 'misslyckat', kod: 'stoppad', omtag: true }, NU));
  await nekas(slut, annat.kopId, 'uppgift-2', 'forlorat');
  const omtaget = await ta(v, 'red-ut-kop', slut.id, efter(NU, 30));
  await nekas(slut, annat.kopId, 'uppgift-2', 'forlorat');
  await flyttaJobb(v.admin, omtaget.id, 'failed', { nu: efter(NU, 30) });
  await nekas(omtaget, annat.kopId, 'uppgift-2', 'forlorat');
});

test('ett avbrott mellan sparaHittad och avslutaKop: nästa försök läser numret på köpet och avslutar, utan att leta eller köpa igen', async (t) => {
  const v = await varld(t);
  const mal = kopmal(1);
  const { kop, jobb } = await transaktion(v.studio, klickaKop(820, mal));
  // Köpets jobb startar senare än det köades, så att tiden i letuppgiften bara kan vara startens.
  const eget = await ta(v, KOPT, jobb.id, efter(NU, 7));
  assert.equal(await lasLetuppgift(v.worker, kop.id), null, 'köpet är inte skickat');
  const leverantor = nyLeverantor(async () => { throw new Error('svaret försvann'); });
  await skickaKop(v.worker, eget, { prova: async () => null, skicka: leverantor.skicka, avbryt: new AbortController().signal, nu: () => NU });
  await transaktion(v.worker, (tx) => klart(tx, eget, { lage: 'misslyckat', kod: 'stoppad', omtag: true }, efter(NU, 8)));
  await be(v, kop.id, 'leta');

  let sokningar = 0;
  /** Det som jobbkoden ska göra: leta bara när numret saknas, spara det för sig, och avsluta sedan med numret på köpet. */
  const reder = async (hamtat: Hamtat, avbrott: boolean): Promise<void> => {
    const letas = await lasLetuppgift(v.worker, kop.id);
    if (letas) {
      sokningar += 1;
      assert.deepEqual(letas, { referens: kop.id, leverantor: LEVERANTOR, typ: KOPT, skickatEfter: eget.startad });
      await hitta(v, hamtat, kop.id, 'uppgift-1');
    }
    if (avbrott) return;
    assert.equal((await lasKop(v.worker, { id: kop.id }))[0]?.uppgift, 'uppgift-1');
    await redOchKlart(v, hamtat, kop.id, { lage: 'lyckat', krediter: 20 });
  };

  const forst = await ta(v, 'red-ut-kop');
  await reder(forst, true);
  await assert.rejects(transaktion(v.studio, klickaKop(821, mal)), medKod('oklart_kop'));
  assert.equal((await kopLage(v.studio, { leverantor: LEVERANTOR, nu: efter(NU, 40 * 86_400) })).anvant, HOGST);
  // Arbetaren hördes aldrig av igen. Städningen köar om sökningen, och den hämtas när väntan är över.
  const borta = efter(NU, 3_600);
  assert.equal(await hamta(v.worker, { typer: ['red-ut-kop'], arbetare: ARBETARE, nu: borta }), null);
  const sedan = await ta(v, 'red-ut-kop', forst.id, efter(borta, 30));
  await assert.rejects(hitta(v, forst, kop.id, 'uppgift-1'), medKod('forlorat'));
  await reder(sedan, false);

  const slutet = await kopraden(v.admin, jobb.id);
  assert.deepEqual([slutet?.state, slutet?.provider_task_id, slutet?.credits_charged], ['succeeded', 'uppgift-1', 20]);
  await assert.rejects(avsluta(v, sedan, kop.id, { lage: 'lyckat', krediter: 20 }), medKod('forlorat'));
  assert.equal(await lasLetuppgift(v.worker, kop.id), null);
  assert.equal(await lasLetuppgift(v.worker, nyttId(999)), null);
  assert.deepEqual(await kopraden(v.admin, jobb.id), slutet);
  assert.deepEqual([sokningar, leverantor.antal()], [1, 1]);
});

test('köpets eget jobb avslutar det före eller efter klart, och bara tillsammans med resten av transaktionen', async (t) => {
  const v = await varld(t);
  const nytt = async (nr: number): Promise<Hamtat> => {
    const hamtat = await ta(v, 'baka-rorelser', await laggInJobb(v.admin, nr));
    await laggInKop(v.admin, nr + 100, hamtat.id, 'submitted', { provider_task_id: `uppgift-${nr}` });
    return hamtat;
  };
  const laget = async ({ id }: Hamtat): Promise<unknown[]> => {
    const rad = (await kopraden(v.admin, id))!;
    return [rad.state, rad.credits_charged, rad.finished_at];
  };

  const fore = await nytt(301);
  await avsluta(v, fore, nyttId(401), { lage: 'misslyckat', krediter: 0 });
  assert.deepEqual(await laget(fore), ['failed', 0, efter(NU, 9)]);
  // Samma avslut igen skriver inget. Gratis och ett okänt belopp är två olika utfall.
  await avsluta(v, fore, nyttId(401), { lage: 'misslyckat', krediter: 0 }, efter(NU, 99));
  await assert.rejects(avsluta(v, fore, nyttId(401), OKANT, efter(NU, 99)), medKod('saknas'));
  assert.deepEqual(await laget(fore), ['failed', 0, efter(NU, 9)]);

  const sedan = await nytt(302);
  const medKlart = (fel?: Error): Promise<void> => transaktion(v.worker, async (tx) => {
    await klart(tx, sedan, { lage: 'klart' }, NU);
    await avslutaKop(tx, sedan, { kopId: nyttId(402), utfall: { lage: 'lyckat', krediter: 31 }, nu: NU });
    if (fel) throw fel;
  });
  await assert.rejects(medKlart(new Error('resultatet gick inte att spara')), /resultatet/);
  assert.deepEqual(await laget(sedan), ['submitted', null, null]);
  await medKlart();
  assert.deepEqual(await laget(sedan), ['succeeded', 31, NU], 'det verkliga beloppet, också över det högsta');

  const studions = await nytt(303);
  await assert.rejects(
    transaktion(v.studio, (tx) => avslutaKop(tx, studions, { kopId: nyttId(403), utfall: { lage: 'lyckat', krediter: 1 }, nu: NU })),
    (fel) => (fel as { code?: unknown }).code === '42501',
  );
});

test('ett misslyckat köp med okänt belopp räknas med högsta priset i 24 timmar från slutet och sedan inte alls', async (t) => {
  const v = await varld(t);
  const DYGN = 86_400;
  const anvant = async (nu: Date): Promise<number> => (await kopLage(v.studio, { leverantor: LEVERANTOR, nu })).anvant;
  const hamtat = await ta(v, 'baka-rorelser', await laggInJobb(v.admin, 301));
  const kopId = nyttId(401);
  await laggInKop(v.admin, 401, hamtat.id, 'submitted', { provider_task_id: 'uppgift-401' });
  const slut = efter(NU, 40 * DYGN);
  for (const nu of [NU, slut]) assert.equal(await anvant(nu), HOGST, 'ett öppet köp räknas hur gammalt det än är');

  await avsluta(v, hamtat, kopId, OKANT, slut);
  const rad = await kopraden(v.admin, hamtat.id);
  // Det här ser ägaren: misslyckat hos leverantören, och beloppet är okänt.
  const [kop] = await lasKop(v.studio, { id: kopId });
  assert.deepEqual([kop?.lage, kop?.uppgift, kop?.debiterat, kop?.slut], ['failed', 'uppgift-401', null, slut]);

  // Svaret på avslutet försvann, och jobbet tog slut. Samma avslut igen skriver inget, så dygnet börjar inte om.
  await flyttaJobb(v.admin, hamtat.id, 'failed');
  await avsluta(v, hamtat, kopId, OKANT, efter(slut, 3_600));
  const andra: Koputfall[] = [{ lage: 'misslyckat', krediter: 0 }, { lage: 'misslyckat', krediter: HOGST }, { lage: 'lyckat', krediter: HOGST }, { lage: 'aldrig_skickat' }];
  for (const utfall of andra) await assert.rejects(avsluta(v, hamtat, kopId, utfall), medKod('saknas'), JSON.stringify(utfall));
  assert.deepEqual(await kopraden(v.admin, hamtat.id), rad);

  for (const [sekunder, vantat] of [[0, HOGST], [DYGN - 1, HOGST], [DYGN, 0]] as const) assert.equal(await anvant(efter(slut, sekunder)), vantat, `${sekunder} s efter slutet`);
  const klick = (): Promise<{ ny: boolean }> => transaktion(v.studio, klickaKop(830, kopmal(1), { nu: efter(slut, DYGN - 1) }));
  const sattTak = (perDygn: number): Promise<unknown> => v.admin.query('UPDATE studio.purchase_limits SET per_day = $1, revision = revision + 1', [perDygn]);
  await sattTak(2 * HOGST - 1);
  await assert.rejects(klick(), (fel) => medKod('over_taket')(fel) && (fel as JobbFel).falt === 'perDygn');
  await sattTak(2 * HOGST);
  assert.equal((await klick()).ny, true);
});

test('raderingen av personen väntar på leverantörens bevis också för ett köp som misslyckades med okänt belopp', async (t) => {
  const v = await varld(t);
  const bestallning = await laggInBestallning(v.admin, 390, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const jobbId = await laggInJobb(v.admin, 301, { order_id: bestallning, person_id: PERSON.a });
  await flyttaJobb(v.admin, jobbId, 'running');
  await flyttaJobb(v.admin, jobbId, 'failed');
  await laggInKop(v.admin, 401, jobbId, 'submitted', { provider_task_id: 'uppgift-401' });
  await v.admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON.a]);
  const raderar = await laggInJobb(v.admin, 302, { kind: 'radera-person', person_id: PERSON.a });
  await flyttaJobb(v.admin, raderar, 'running');
  const kvar = async (): Promise<unknown> =>
    (await v.worker.query('SELECT done, purchases_left FROM studio.erase_person($1, $2)', [PERSON.a, raderar])).rows;
  const sparaBeviset = (): Promise<unknown> =>
    v.worker.query(`UPDATE studio.purchases SET provider_erased_at = $2, provider_erasure = '{"svar": 204}' WHERE id = $1`, [nyttId(401), efter(NU, 60)]);

  assert.deepEqual(await kvar(), [{ done: false, purchases_left: 1 }]);
  await assert.rejects(sparaBeviset(), { code: '23514', constraint: 'purchases_erasure_after_finish' }, 'köpet är öppet');
  await redOchKlart(v, await ta(v, 'red-ut-kop', (await be(v, nyttId(401), 'hamta')).jobb.id), nyttId(401), OKANT);
  assert.deepEqual(await kvar(), [{ done: false, purchases_left: 1 }], 'leverantören kan ha kvar det som skickades');
  await sparaBeviset();
  assert.deepEqual(await kvar(), [{ done: true, purchases_left: 0 }]);
});
