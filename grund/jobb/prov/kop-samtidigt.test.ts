// Två köp samtidigt, med två riktiga anslutningar som rollen studio. Det andra väntar alltid på det första, som antingen sparar
// eller ångrar. Väntar det aldrig faller provet: annars hade det varit grönt också utan spärren.
import assert from 'node:assert/strict';
import { after, beforeEach, test, type TestContext } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { JobbFel } from '../fel.ts';
import { godkannKop } from '../kop.ts';
import type { Jobb, Kop } from '../typer.ts';
import { ANNAN_KOPT, ANNAN_LEVERANTOR, klickaKop, kopmal, kopval, laggInTak } from './hjalp-kop.ts';
import { efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medHallen, TALIG, vantarPaRad } from './hjalp.ts';

const { admin, som } = await nyProvdatabas({ after } as unknown as TestContext);
await laggInUnderlag(admin);
await laggInTak(admin);
await laggInTak(admin, { leverantor: ANNAN_LEVERANTOR });
const studio = som('studio');

// Alla köp stängs före varje prov, så att taket är fritt.
beforeEach(() => admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1", [efter(NU, -40 * 86_400)]));

type Svar = { kop: Kop; jobb: Jobb; ny: boolean };
type Klick = (tx: Tx) => Promise<Svar>;
/** Svaret, eller felets kod. Kastar aldrig, så att ett fel inte blir ohanterat medan den första står kvar. */
const gor = (klick: Klick): Promise<Svar | string> =>
  transaktion(studio, klick, { granser: TALIG }).catch((fel: unknown) => (fel instanceof JobbFel ? [fel.kod, fel.falt].filter(Boolean).join(' ') : String(fel)));

/** Det första står kvar före COMMIT tills det andra väntar på det. */
async function iFoljd<T>(forst: (tx: Tx) => Promise<T>, sedan: Klick, hur: 'spara' | 'angra', pool = studio): Promise<[T, Svar | string]> {
  let svar: [T, Svar | string] | undefined;
  await medHallen(pool, forst, async (ett, slut) => {
    const andra = gor(sedan);
    await vantarPaRad(admin);
    await slut(hur);
    svar = [ett, await andra];
  });
  return svar!;
}
const lyckat = (svar: Svar | string): Svar => {
  assert.notEqual(typeof svar, 'string', String(svar));
  return svar as Svar;
};
/** Varje köp av målet, i vilket läge som helst. */
const kopen = async (mal: string): Promise<number> =>
  (await admin.query('SELECT FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id WHERE j.target_key = $1', [mal])).rows.length;

test('samma nyckel: det andra klicket får samma köp, och ångras det första gäller det andra', async () => {
  const sparat = await iFoljd(klickaKop(820, kopmal(1)), klickaKop(820, kopmal(1)), 'spara');
  assert.deepEqual([lyckat(sparat[1]).kop, lyckat(sparat[1]).ny], [sparat[0].kop, false]);
  const angrat = await iFoljd(klickaKop(821, kopmal(2)), klickaKop(821, kopmal(2)), 'angra');
  assert.equal(lyckat(angrat[1]).ny, true);

  // Beställningen är redan sparad, så bara köpets egna lås finns kvar.
  for (const [nr, hur] of [[822, 'spara'], [823, 'angra']] as const) {
    const id = await laggInBestallning(admin, nr);
    const klick: Klick = (tx) => godkannKop(tx, kopval(id, kopmal(nr)));
    const [ett, svar] = await iFoljd(klick, klick, hur);
    assert.deepEqual([lyckat(svar).ny, lyckat(svar).kop.id === ett.kop.id], hur === 'spara' ? [false, true] : [true, false]);
  }
  for (const nr of [1, 2, 822, 823]) assert.equal(await kopen(kopmal(nr)), 1, String(nr));
});

test('samma mål med olika nycklar: ett köp, också med olika jobbtyp och hos olika leverantörer', async () => {
  const fall = [
    [830, {}, 'pagar_redan'],
    [834, { typ: ANNAN_KOPT }, 'oklart_kop'],
    // Var sin rad i taket. Utan låset på båda ser inget av köpen det andra.
    [838, { typ: ANNAN_KOPT, leverantor: ANNAN_LEVERANTOR }, 'oklart_kop'],
  ] as const;
  for (const [nr, andrat, kod] of fall) {
    assert.equal((await iFoljd(klickaKop(nr, kopmal(nr)), klickaKop(nr + 1, kopmal(nr), andrat), 'spara'))[1], kod);
    const [, svar] = await iFoljd(klickaKop(nr + 2, kopmal(nr + 2)), klickaKop(nr + 3, kopmal(nr + 2), andrat), 'angra');
    assert.equal(lyckat(svar).ny, true);
    assert.deepEqual([await kopen(kopmal(nr)), await kopen(kopmal(nr + 2))], [1, 1], kod);
  }
});

test('två köp som ryms var för sig men inte ihop: det andra nekas, men går om det första ångras', async () => {
  await admin.query('UPDATE studio.purchase_limits SET per_day = 59, revision = revision + 1');
  assert.equal((await iFoljd(klickaKop(842, kopmal(42)), klickaKop(843, kopmal(43)), 'spara'))[1], 'over_taket perDygn');
  await admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1", [efter(NU, -40 * 86_400)]);
  assert.equal(lyckat((await iFoljd(klickaKop(844, kopmal(44)), klickaKop(845, kopmal(45)), 'angra'))[1]).ny, true);
  assert.deepEqual([await kopen(kopmal(43)), await kopen(kopmal(44)), await kopen(kopmal(45))], [0, 0, 1]);
  await admin.query('UPDATE studio.purchase_limits SET per_day = 300, revision = revision + 1');
});

test('det gamla köpet ändras medan klicket väntar på dess jobb: klicket ser hur det blev', async () => {
  const fall = [
    // Numret kom sent, och köpet som sades aldrig ha gått fram är skickat.
    [850, 'failed', "state = 'submitted', provider_task_id = 'sent-' || id, credits_charged = NULL, finished_at = NULL", 'oklart_kop', 'ny'],
    // Resultatet sparas.
    [852, 'submitted', "state = 'succeeded', credits_charged = 1, finished_at = now()", 'ny', 'oklart_kop'],
  ] as const;
  for (const [nr, fran, till, sparat, angrat] of fall) {
    for (const [plus, hur, vantat] of [[0, 'spara', sparat], [1, 'angra', angrat]] as const) {
      const mal = kopmal(nr + plus);
      // En annan jobbtyp, så att det är jobbets rad som klicket väntar på.
      const id = await laggInJobb(admin, nr + plus, { target_key: mal });
      await flyttaJobb(admin, id, 'running');
      await flyttaJobb(admin, id, 'failed');
      await laggInKop(admin, nr + plus, id, fran);
      const [, svar] = await iFoljd(async (tx) => {
        await tx.query('SELECT FROM studio.jobs WHERE id = $1 FOR UPDATE', [id]);
        await tx.query(`UPDATE studio.purchases SET ${till} WHERE job_id = $1`, [id]);
      }, klickaKop(860 + nr - 850 + plus, mal), hur, admin);
      assert.equal(typeof svar === 'string' ? svar : 'ny', vantat, `${fran}, ${hur}`);
    }
  }
});
