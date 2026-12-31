// Två klick samtidigt, med två riktiga anslutningar som rollen studio. Det andra klicket väntar alltid på det första, som
// antingen sparar eller ångrar. Väntar det aldrig faller provet: annars hade det varit grönt också utan spärren.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { bestall } from '../bestall.ts';
import { JobbFel } from '../fel.ts';
import { begarAvbrott, koa } from '../koa.ts';
import type { Bestallning, Jobb } from '../typer.ts';
import {
  bevis, DEALER, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, malet, medHallen, nyttId, PERSON, radenFor, SKAPARE, TALIG,
  vantarPaPerson, vantarPaRad,
} from './hjalp.ts';

// Proven delar databas, och varje fall har egna nycklar och mål.
const { admin, som } = await nyProvdatabas({ after } as unknown as TestContext);
await laggInUnderlag(admin);
const studio = som('studio');

type Svar = { jobb: Jobb; ny: boolean; bestallning?: Bestallning };
const koaMal = (mal: string, bestallning: string | null = null) => (tx: Tx): Promise<Svar> =>
  koa(tx, { typ: 'baka-rorelser', payload: { version: 1 }, bestallning, mal, person: null, efter: null, skapadAv: SKAPARE, nu: NU });
/** Payloaden i koaMal, för ett jobb som läggs in förbi koden. */
const SAMMA = '{"version": 1}';
/** Ett klick på sidan: beställningen och jobbet i samma transaktion. */
const klick = (nr: number, mal: string) => async (tx: Tx): Promise<Svar> => {
  const { bestallning } = await bestall(tx, {
    nyckel: nyttId(nr), dealerId: DEALER.utanPerson, metod: 'gor-klar', recept: { version: 1 }, notering: null, person: null, skapadAv: SKAPARE, nu: NU,
  });
  return { ...(await koaMal(mal, bestallning.id)(tx)), bestallning };
};

/** Svaret, eller felets kod. Kastar aldrig, så att ett fel inte blir ohanterat medan den första står kvar. */
const gor = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T | string> =>
  transaktion(studio, arbete, { granser: TALIG }).catch((fel: unknown) => (fel instanceof JobbFel ? fel.kod : String(fel)));
const jobben = async (mal: string): Promise<Rad[]> => (await admin.query('SELECT id, status, order_id FROM studio.jobs WHERE target_key = $1', [mal])).rows;
const bestallningar = async (nr: number): Promise<number> => (await admin.query('SELECT FROM studio.orders WHERE request_key = $1', [nyttId(nr)])).rows.length;

/** Det första klicket står kvar före COMMIT tills det andra väntar på det. */
async function iFoljd<T, U>(
  forst: (tx: Tx) => Promise<T>, sedan: (tx: Tx) => Promise<U>, hur: 'spara' | 'angra', pool = studio, vantar = vantarPaRad,
): Promise<[T, U | string]> {
  let svar: [T, U | string] | undefined;
  await medHallen(pool, forst, async (ett, slut) => {
    const andra = gor(sedan);
    await vantar(admin);
    await slut(hur);
    svar = [ett, await andra];
  });
  return svar!;
}
const lyckat = <T>(svar: T | string): T => {
  assert.notEqual(typeof svar, 'string', String(svar));
  return svar as T;
};

test('samma nyckel: det andra klicket får samma beställning och samma jobb', async () => {
  const [ett, svar] = await iFoljd(klick(820, malet(701)), klick(820, malet(701)), 'spara');
  const tva = lyckat(svar);
  assert.deepEqual([ett.ny, tva.ny], [true, false]);
  assert.deepEqual([tva.jobb, tva.bestallning], [ett.jobb, ett.bestallning]);
  assert.deepEqual([(await jobben(malet(701))).length, await bestallningar(820)], [1, 1]);
});

test('samma nyckel: ångras det första gäller det andra', async () => {
  const [ett, svar] = await iFoljd(klick(821, malet(702)), klick(821, malet(702)), 'angra');
  const tva = lyckat(svar);
  assert.equal(tva.ny, true);
  assert.notEqual(tva.jobb.id, ett.jobb.id);
  assert.deepEqual([(await jobben(malet(702))).length, await bestallningar(821)], [1, 1]);
});

test('samma mål utan beställning: ett jobb, oavsett om det första sparas eller ångras', async () => {
  const [ett, sparat] = await iFoljd(koaMal(malet(703)), koaMal(malet(703)), 'spara');
  assert.deepEqual(lyckat(sparat), { jobb: ett.jobb, ny: false });
  assert.equal((await jobben(malet(703))).length, 1);

  const [, angrat] = await iFoljd(koaMal(malet(704)), koaMal(malet(704)), 'angra');
  assert.equal(lyckat(angrat).ny, true);
  assert.equal((await jobben(malet(704))).length, 1);
});

test('ett annat arbete på samma mål nekas när det första sparas, och köas när det ångras', async () => {
  const annat = (mal: string) => (tx: Tx) =>
    koa(tx, { typ: 'baka-rorelser', payload: { version: 2 }, bestallning: null, mal, person: null, efter: null, skapadAv: SKAPARE, nu: NU });
  assert.equal((await iFoljd(koaMal(malet(709)), annat(malet(709)), 'spara'))[1], 'pagar_redan');
  const [, svar] = await iFoljd(koaMal(malet(710)), annat(malet(710)), 'angra');
  assert.equal(lyckat(svar).ny, true);
  assert.deepEqual([(await jobben(malet(709))).length, (await jobben(malet(710))).length], [1, 1]);
});

test('två nycklar för samma mål: den andra nekas och sparas inte, men får målet om den första ångras', async () => {
  const [, nekad] = await iFoljd(klick(822, malet(705)), klick(823, malet(705)), 'spara');
  assert.equal(nekad, 'pagar_redan');
  assert.deepEqual([(await jobben(malet(705))).length, await bestallningar(822), await bestallningar(823)], [1, 1, 0]);

  const [, svar] = await iFoljd(klick(824, malet(706)), klick(825, malet(706)), 'angra');
  assert.equal(lyckat(svar).ny, true);
  assert.deepEqual([(await jobben(malet(706))).length, await bestallningar(824), await bestallningar(825)], [1, 0, 1]);
});

test('jobbet blir klart medan klicket väntar: målet är ledigt, och annars ges jobbet som pågår tillbaka', async () => {
  for (const [nr, hur, ny] of [[830, 'spara', true], [831, 'angra', false]] as const) {
    const mal = malet(nr);
    const id = await laggInJobb(admin, nr, { target_key: mal, payload: SAMMA });
    await flyttaJobb(admin, id, 'running');
    const [, svar] = await iFoljd((tx) => flyttaJobb(tx, id, 'succeeded'), koaMal(mal), hur, admin);
    const { jobb, ny: blevNy } = lyckat(svar);
    assert.deepEqual([blevNy, jobb.id === id], [ny, !ny], hur);
    assert.equal((await jobben(mal)).length, ny ? 2 : 1);
  }
});

test('steg ett tar slut medan klicket väntar: det gamla steg två ges aldrig tillbaka som steget efter det nya', async () => {
  const tvaSteg = (mal: string) => async (tx: Tx): Promise<[Svar, Svar]> => {
    const val = { payload: { version: 1 }, bestallning: null, mal, person: null, skapadAv: SKAPARE, nu: NU };
    const ett = await koa(tx, { ...val, typ: 'ta-emot-docka', efter: null });
    return [ett, await koa(tx, { ...val, typ: 'latta-varianter', efter: ett.jobb.id })];
  };
  for (const [nr, lage, hur] of [[712, 'failed', 'spara'], [713, 'succeeded', 'spara'], [714, 'succeeded', 'angra']] as const) {
    const mal = malet(nr);
    const [ett, tva] = lyckat(await gor(tvaSteg(mal)));
    await flyttaJobb(admin, ett.jobb.id, 'running');
    const [, svar] = await iFoljd((tx) => flyttaJobb(tx, ett.jobb.id, lage), tvaSteg(mal), hur, admin);
    if (hur === 'spara') assert.equal(svar, 'pagar_redan', lage);
    else assert.deepEqual(lyckat(svar).map(({ jobb, ny }) => [jobb.id, ny]), [[ett.jobb.id, false], [tva.jobb.id, false]]);
    // Hela klicket rullas tillbaka, också det nya första steget.
    assert.deepEqual((await jobben(mal)).map(({ id }) => id).sort(), [ett.jobb.id, tva.jobb.id].sort());
  }
});

test('beställningens jobb både köas och blir klart medan klicket väntar: det körs inte om', async () => {
  const bestallning = await laggInBestallning(admin, 832);
  // Klicket såg inget jobb när det började, och när det slutar vänta står inget köat i vägen.
  const medan = (nr: number, mal: string, payload: string) => iFoljd(async (tx) => {
    const eget = await laggInJobb(tx, nr, { target_key: mal, order_id: bestallning, payload });
    await flyttaJobb(tx, eget, 'running');
    await flyttaJobb(tx, eget, 'succeeded');
    return eget;
  }, koaMal(mal, bestallning), 'spara', admin);
  const [id, svar] = await medan(833, malet(707), SAMMA);
  const { jobb, ny } = lyckat(svar);
  assert.deepEqual([jobb.id, jobb.lage, ny], [id, 'succeeded', false]);
  assert.equal((await medan(835, malet(711), '{"version": 2}'))[1], 'annan_bestallning', 'det klara jobbet gjorde något annat');
  assert.deepEqual([(await jobben(malet(707))).length, (await jobben(malet(711))).length], [1, 1]);
});

test('jobbet i vägen tar slut mellan krocken och läsningen: ett nytt köas', async () => {
  const mal = malet(708);
  const id = await laggInJobb(admin, 834, { target_key: mal, payload: SAMMA });
  await flyttaJobb(admin, id, 'running');
  let krockar = 0;
  const svar = await gor((tx) => koaMal(mal)({
    lage: tx.lage,
    async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
      const ut = await tx.query<R>(sql, varden);
      if (sql.startsWith('INSERT') && ut.rows.length === 0 && ++krockar === 1) await flyttaJobb(admin, id, 'succeeded');
      return ut;
    },
  }));
  assert.deepEqual([krockar, lyckat(svar).ny], [1, true]);
  assert.equal((await jobben(mal)).length, 2);
});

test('köpet skickas medan avbrottet väntar på jobbets rad: det går inte att avbryta, och annars begärs det', async () => {
  for (const [nr, hur, vantat] of [[840, 'spara', 'gar_inte'], [841, 'angra', 'begart']] as const) {
    const id = await laggInJobb(admin, nr);
    await flyttaJobb(admin, id, 'running');
    await laggInKop(admin, nr + 40, id, 'approved');
    // Som köpspärren gör det: jobbets rad först, sedan köpets.
    const [, svar] = await iFoljd(async (tx) => {
      await tx.query('SELECT FROM studio.jobs WHERE id = $1 FOR UPDATE', [id]);
      await tx.query("UPDATE studio.purchases SET state = 'submitted' WHERE job_id = $1", [id]);
    }, (tx) => begarAvbrott(tx, { jobbId: id, kontoId: SKAPARE, nu: NU }), hur, admin);
    assert.equal(svar, vantat);
    assert.deepEqual((await radenFor(admin, id)).cancel_requested_at, hur === 'spara' ? null : NU);
  }
});

test('två avbryter samma jobb samtidigt: båda får begart, och den första begäran gäller', async () => {
  const id = await laggInJobb(admin, 842);
  const avbryt = (nu: Date) => (tx: Tx) => begarAvbrott(tx, { jobbId: id, kontoId: SKAPARE, nu });
  assert.deepEqual(await iFoljd(avbryt(NU), avbryt(efter(NU, 60)), 'spara'), ['begart', 'begart']);
  assert.deepEqual((await radenFor(admin, id)).cancel_requested_at, NU);
});

test('en beställning samtidigt med att personen börjar raderas: person_raderas och inget sparat, men den går in om raderingen ångras', async () => {
  const bestallA = (nr: number) => (tx: Tx) => bestall(tx, {
    nyckel: nyttId(nr), dealerId: DEALER.medPersonA, metod: 'gor-klar', recept: { version: 1 }, notering: null, person: bevis(tx), skapadAv: SKAPARE, nu: NU,
  });
  const borjaRadera = (tx: Tx) => tx.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON.a]);
  const [, svar] = await iFoljd(borjaRadera, bestallA(826), 'angra', admin, vantarPaPerson);
  assert.equal(lyckat(svar).ny, true);
  assert.equal((await iFoljd(borjaRadera, bestallA(827), 'spara', admin, vantarPaPerson))[1], 'person_raderas');
  assert.deepEqual([await bestallningar(826), await bestallningar(827)], [1, 0]);
});
