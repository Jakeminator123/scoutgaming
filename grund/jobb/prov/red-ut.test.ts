// Slutet på ett köp, i PGlite: studion ber om att det reds ut, och dealerworkern skriver hur det gick. Det första provet går hela
// vägen från klicket på köpknappen, mot den påhittade leverantören. De andra lägger in köpen förbi koden.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { JobbFel } from '../fel.ts';
import { hamta, klart } from '../ko.ts';
import { begarAvbrott } from '../koa.ts';
import { lasJobb } from '../las.ts';
import { avslutaKop, redUt } from '../red-ut.ts';
import { skickaKop } from '../skicka.ts';
import type { Hamtat, Jobb, Jobbtyp, Kop, Koplage, Koputfall, Leverantorssvar } from '../typer.ts';
import {
  ARBETARE, begarForbi, DEALER, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medKod, nyttId, PERSON, SKAPARE,
} from './hjalp.ts';
import { klickaKop, kopmal, KOPT, kopraden, laggInTak, nyLeverantor } from './hjalp-kop.ts';

type Varld = { admin: Databaspool; studio: Databaspool; worker: Databaspool };
async function varld(t: TestContext): Promise<Varld> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  await laggInTak(pool);
  return { admin: pool, studio: som('studio'), worker: som('dealerworker') };
}
async function ta(v: Varld, typ: Jobbtyp, id?: string): Promise<Hamtat> {
  const hamtat = await hamta(v.worker, { typer: [typ], arbetare: ARBETARE, nu: NU });
  assert.ok(hamtat && (id === undefined || hamtat.id === id), `fel ${typ} i kön`);
  return hamtat;
}
type Hur = Parameters<typeof redUt>[1]['hur'];
const be = (v: Varld, kopId: string, hur: Hur, kontoId: string = SKAPARE): Promise<{ jobb: Jobb; ny: boolean }> =>
  transaktion(v.studio, (tx) => redUt(tx, { kopId, hur, kontoId, nu: NU }));
const avsluta = (v: Varld, hamtat: Hamtat, kopId: string, utfall: Koputfall): Promise<void> =>
  transaktion(v.worker, (tx) => avslutaKop(tx, hamtat, { kopId, utfall, nu: efter(NU, 9) }));
/** Det som jobbkoden för red-ut-kop gör: köpets slut och jobbets i samma transaktion. */
const redOchKlart = (v: Varld, hamtat: Hamtat, kopId: string, utfall: Koputfall): Promise<unknown> =>
  transaktion(v.worker, async (tx) => {
    await avslutaKop(tx, hamtat, { kopId, utfall, nu: NU });
    await klart(tx, hamtat, { lage: 'klart' }, NU);
  });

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
    ['aldrig-skickat', inget, 'unknown', { lage: 'aldrig_skickat' }, ['failed', 0]],
    ['hamta', mottagen('uppgift-1'), 'submitted', { lage: 'lyckat', krediter: 20 }, ['succeeded', 20]],
    ['hamta', mottagen('uppgift-2'), 'submitted', { lage: 'misslyckat', krediter: 5 }, ['failed', 5]],
  ] as const;
  for (const [nr, [hur, svara, oppet, utfall, slut]] of fall.entries()) {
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

    await redOchKlart(v, await ta(v, 'red-ut-kop', begart.jobb.id), kop.id, utfall);
    const rad = (await kopraden(v.admin, jobb.id))!;
    assert.deepEqual([rad.state, rad.credits_charged, rad.finished_at], [...slut, NU]);
    const nytt = await klick(ny, mal);
    assert.deepEqual([nytt.ny, nytt.kop.lage, nytt.jobb.id === jobb.id], [true, 'approved', false]);
    const igen = await klick(gammal, mal);
    assert.deepEqual([igen.ny, igen.kop.id, igen.kop.lage, igen.jobb.id], [false, kop.id, slut[0], jobb.id]);
    assert.equal(leverantor.antal(), 1);
    assert.equal(oppet === 'submitted', rad.provider_task_id !== null);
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

  await nekas(nyttId(999), 'hamta', 'saknas');
  for (const { kopId } of [oklart, medNummer]) {
    for (const hur of ['hamta', 'aldrig-skickat'] as const) await nekas(kopId, hur, 'saknas', undefined, ID.konton.aAdmin);
  }
  for (const [nr, lage] of [[303, 'approved'], [304, 'succeeded'], [305, 'failed']] as const) await nekas((await slutat(v, nr, lage)).kopId, 'aldrig-skickat', 'saknas');
  const annan = await slutat(v, 306, 'unknown');
  await v.admin.query("UPDATE studio.purchases SET provider = 'leverantor-3' WHERE id = $1", [annan.kopId]);
  await nekas(annan.kopId, 'aldrig-skickat', 'saknas');

  const pagar = await laggInJobb(v.admin, 307);
  await laggInKop(v.admin, 407, pagar, 'unknown');
  for (const lage of ['queued', 'running'] as const) {
    await flyttaJobb(v.admin, pagar, lage);
    await nekas(nyttId(407), 'aldrig-skickat', 'pagar_redan');
  }

  await nekas(oklart.kopId, 'hamta', 'felformad', 'hur');
  await nekas(medNummer.kopId, 'aldrig-skickat', 'felformad', 'hur');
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
  const kopen = async (): Promise<unknown> => (await v.admin.query('SELECT * FROM studio.purchases ORDER BY id')).rows;
  const nekas = async (hamtat: Hamtat, kopId: string, utfall: Koputfall, kod: Parameters<typeof medKod>[0], falt?: string): Promise<void> => {
    const fore = await kopen();
    await assert.rejects(avsluta(v, hamtat, kopId, utfall), (fel) => medKod(kod)(fel) && (fel as JobbFel).falt === falt, `${kod} ${falt}`);
    assert.deepEqual(await kopen(), fore);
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
  await nekas(hamtar, medNummer.kopId, ALDRIG, 'felformad', 'utfall');
  const aldrig = await ta(v, 'red-ut-kop', (await be(v, utan.kopId, 'aldrig-skickat')).jobb.id);
  for (const lage of ['lyckat', 'misslyckat'] as const) await nekas(aldrig, utan.kopId, { lage, krediter: 0 }, 'felformad', 'uppgift');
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
  }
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
