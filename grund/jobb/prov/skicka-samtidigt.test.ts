// Skickandet med två anslutningar i en riktig PostgreSQL. Den ena står kvar före COMMIT tills den andra väntar på den, och varje
// par prövas åt båda hållen. Väntar den andra aldrig faller provet: annars hade det varit grönt också utan låset.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { type Databaspool, type Klient, type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { JobbFel } from '../fel.ts';
import { hamta, klart } from '../ko.ts';
import { begarAvbrott } from '../koa.ts';
import { avslutaKop, redUt } from '../red-ut.ts';
import { skickaInom, type Skickat } from '../skicka.ts';
import type { Hamtat, Jobbtyp, Leverantorssvar } from '../typer.ts';
import { flyttaJobb, laggInUnderlag, medHallen, radenFor, SKAPARE, TALIG, vantarPaRad } from './hjalp.ts';
import { ANNAN_KOPT, klickaKop, kopmal, KOPT, kopraden, laggInTak, nyLeverantor } from './hjalp-kop.ts';

// Proven delar databas, och varje fall har egna nycklar och mål.
const { admin, som } = await nyProvdatabas({ after } as unknown as TestContext);
await laggInUnderlag(admin);
await laggInTak(admin, { perDygn: 10_000 });
const [studio, ett, tva] = [som('studio'), som('dealerworker'), som('dealerworker')];

type Hur = 'spara' | 'angra';
const HUR: readonly Hur[] = ['spara', 'angra'];
/** Svaret, eller felets kod. Kastar aldrig, så att ett fel inte blir ohanterat medan den andra står kvar. */
const koden = <T>(arbete: Promise<T>): Promise<T | string> => arbete.catch((fel: unknown) => (fel instanceof JobbFel ? fel.kod : String(fel)));
const iStudion = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T | string> => koden(transaktion(studio, arbete, { granser: TALIG }));

/** Poolen står kvar före COMMIT nummer nar. angra bryter anslutningen där, så att databasen rullar tillbaka. */
function stannar(pool: Databaspool, nar: number): { db: Databaspool; framme: Promise<void>; slapp: (hur: Hur) => void } {
  const framme = Promise.withResolvers<void>();
  const besked = Promise.withResolvers<Hur>();
  let nr = 0;
  const db: Databaspool = {
    query: () => assert.fail('varje fråga går i en transaktion'),
    end: () => pool.end(),
    async connect(): Promise<Klient> {
      const klient = await pool.connect();
      return {
        release: (kasta) => klient.release(kasta),
        async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
          if (sql === 'COMMIT' && ++nr === nar) {
            framme.resolve();
            if ((await besked.promise) === 'angra') throw new Error('anslutningen bröts');
          }
          return klient.query<R>(sql, varden);
        },
      };
    },
  };
  return { db, framme: framme.promise, slapp: besked.resolve };
}

/** skickaKop med lång tid att spara svaret. Kodens egen är 1,1 s, och på en lastad dator hinner den andra inte ställa sig i kö då. */
const skicka = (db: Databaspool, hamtat: Hamtat, leverantor: ReturnType<typeof nyLeverantor>): Promise<Skickat | string> =>
  koden(skickaInom({ granser: TALIG, forsokMs: 60_000 }, db, hamtat, {
    prova: async () => null, skicka: leverantor.skicka, avbryt: new AbortController().signal, nu: () => NU,
  }));
async function ta(typ: Jobbtyp, id: string): Promise<Hamtat> {
  const hamtat = await hamta(ett, { typer: [typ], arbetare: 'arbetare-1', nu: NU });
  assert.equal(hamtat?.id, id);
  return hamtat;
}
/** Ett köp från klicket till att arbetaren har jobbet. */
async function hamtatKop(nyckel: number, mal: string): Promise<{ hamtat: Hamtat; kopId: string }> {
  const { kop, jobb } = await transaktion(studio, klickaKop(nyckel, mal));
  return { hamtat: await ta(KOPT, jobb.id), kopId: kop.id };
}
const laget = async ({ id }: Hamtat): Promise<unknown[]> => {
  const { state, provider_task_id } = (await kopraden(admin, id))!;
  return [state, provider_task_id];
};
const lagetIsvaret = (svar: Skickat | string): string => (typeof svar === 'string' ? svar : svar.lage);

/** Skickandet står i anropet, och jobbet är redan slut. svara ger leverantörens svar, och då sparas numret. */
async function iAnropet(db: Databaspool, hamtat: Hamtat): Promise<{ svara: (uppgift: string) => void; svar: Promise<Skickat | string>; antal: () => number }> {
  const inne = Promise.withResolvers<void>();
  const grind = Promise.withResolvers<Leverantorssvar>();
  const leverantor = nyLeverantor(() => {
    inne.resolve();
    return grind.promise;
  });
  const svar = skicka(db, hamtat, leverantor);
  await inne.promise;
  await flyttaJobb(admin, hamtat.id, 'failed');
  return { svara: (uppgift) => grind.resolve({ svar: 'mottagen', uppgift }), svar, antal: leverantor.antal };
}

test('sändning mot avbrott: den som sparar först vinner, och ett avbrutet köp skickas aldrig', async () => {
  for (const [nr, hur] of HUR.entries()) {
    const sandningForst = (await hamtatKop(820 + nr, kopmal(nr))).hamtat;
    const leverantor = nyLeverantor();
    const { db, framme, slapp } = stannar(ett, 1);
    const svar = skicka(db, sandningForst, leverantor);
    await framme;
    const begaran = iStudion((tx) => begarAvbrott(tx, { jobbId: sandningForst.id, kontoId: SKAPARE, nu: NU }));
    await vantarPaRad(admin);
    assert.equal(leverantor.antal(), 0, 'inget skickas innan köpet är sparat');
    slapp(hur);
    assert.equal(await begaran, hur === 'spara' ? 'gar_inte' : 'begart');
    assert.equal(lagetIsvaret(await svar), hur === 'spara' ? 'skickat' : 'Error: anslutningen bröts');
    assert.deepEqual([(await laget(sandningForst))[0], leverantor.antal()], hur === 'spara' ? ['submitted', 1] : ['approved', 0]);
    assert.deepEqual((await radenFor(admin, sandningForst.id)).cancel_requested_at, hur === 'spara' ? null : NU);

    const avbrottForst = (await hamtatKop(822 + nr, kopmal(2 + nr))).hamtat;
    await medHallen(studio, (tx) => begarAvbrott(tx, { jobbId: avbrottForst.id, kontoId: SKAPARE, nu: NU }), async (_, slut) => {
      const sent = skicka(tva, avbrottForst, leverantor);
      await vantarPaRad(admin);
      await slut(hur);
      assert.equal(lagetIsvaret(await sent), hur === 'spara' ? 'avbrutet' : 'skickat');
    });
    assert.deepEqual([(await laget(avbrottForst))[0], leverantor.antal()], hur === 'spara' ? ['approved', 1] : ['submitted', 1]);
  }
});

test('två skickaKop för samma jobb ger ett anrop, också när den första aldrig sparades', async () => {
  for (const [nr, hur] of HUR.entries()) {
    const { hamtat } = await hamtatKop(830 + nr, kopmal(10 + nr));
    const leverantor = nyLeverantor();
    const { db, framme, slapp } = stannar(ett, 1);
    const forst = skicka(db, hamtat, leverantor);
    await framme;
    const sedan = skicka(tva, hamtat, leverantor);
    await vantarPaRad(admin);
    slapp(hur);
    const svaren = [lagetIsvaret(await forst), lagetIsvaret(await sedan)];
    assert.deepEqual(svaren, hur === 'spara' ? ['skickat', 'redan_skickat'] : ['Error: anslutningen bröts', 'skickat']);
    assert.deepEqual([(await laget(hamtat))[0], leverantor.antal()], ['submitted', 1]);
  }
});

test('sändning mot ett nytt köp av samma mål: det nya väntar, och nekas när det första är skickat', async () => {
  // En annan jobbtyp, annars hade redan kön nekat två jobb på samma mål.
  const nytt = (nyckel: number, mal: string) => klickaKop(nyckel, mal, { typ: ANNAN_KOPT });
  for (const [nr, hur] of HUR.entries()) {
    const mal = kopmal(20 + nr);
    const { hamtat } = await hamtatKop(840 + nr, mal);
    const leverantor = nyLeverantor();
    const { db, framme, slapp } = stannar(ett, 1);
    const svar = skicka(db, hamtat, leverantor);
    await framme;
    const klick = iStudion(nytt(842 + nr, mal));
    await vantarPaRad(admin);
    slapp(hur);
    assert.equal(await klick, 'oklart_kop', 'också ett godkänt köp vars jobb pågår spärrar');
    await svar;
    assert.equal(leverantor.antal(), hur === 'spara' ? 1 : 0);
  }

  // Köpet är sagt vara aldrig skickat, så målet är ledigt. Då kommer numret.
  const sagtAldrig = (hamtat: Hamtat): Promise<unknown> =>
    admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $2 WHERE job_id = $1", [hamtat.id, NU]);
  for (const [nr, hur] of HUR.entries()) {
    const mal = kopmal(30 + nr);
    const { hamtat } = await hamtatKop(850 + nr, mal);
    const { db, framme, slapp } = stannar(ett, 2);
    const { svara, svar, antal } = await iAnropet(db, hamtat);
    await sagtAldrig(hamtat);
    svara(`uppgift-forst-${nr}`);
    await framme;
    const klick = iStudion(nytt(852 + nr, mal));
    await vantarPaRad(admin);
    slapp(hur);
    const utfall = await klick;
    assert.equal(typeof utfall === 'string' ? utfall : utfall.ny, hur === 'spara' ? 'oklart_kop' : true);
    assert.equal(lagetIsvaret(await svar), 'skickat', 'ett tappat försök görs om');
    assert.deepEqual([await laget(hamtat), antal()], [['submitted', `uppgift-forst-${nr}`], 1]);
  }
  for (const [nr, hur] of HUR.entries()) {
    const mal = kopmal(40 + nr);
    const { hamtat } = await hamtatKop(860 + nr, mal);
    const { svara, svar, antal } = await iAnropet(ett, hamtat);
    await sagtAldrig(hamtat);
    await medHallen(studio, nytt(862 + nr, mal), async (_, slut) => {
      svara(`uppgift-sedan-${nr}`);
      await vantarPaRad(admin);
      await slut(hur);
    });
    assert.equal(lagetIsvaret(await svar), 'skickat');
    assert.deepEqual([await laget(hamtat), antal()], [['submitted', `uppgift-sedan-${nr}`], 1], 'numret går aldrig förlorat');
  }
});

test('ett sent nummer mot beskedet att köpet aldrig skickades: numret vinner, vem som än är först', async () => {
  /** Jobbet är slut, studion har bett om besked och arbetaren har hämtat det. */
  const redUtJobb = async (kopId: string): Promise<Hamtat> => {
    const { jobb } = await transaktion(studio, (tx) => redUt(tx, { kopId, hur: 'aldrig-skickat', kontoId: SKAPARE, nu: NU }));
    return ta('red-ut-kop', jobb.id);
  };
  const aldrig = (reder: Hamtat, kopId: string) => async (tx: Tx): Promise<void> => {
    await avslutaKop(tx, reder, { kopId, utfall: { lage: 'aldrig_skickat' }, nu: NU });
    await klart(tx, reder, { lage: 'klart' }, NU);
  };
  for (const [nr, hur] of HUR.entries()) {
    const nummerForst = await hamtatKop(870 + nr, kopmal(50 + nr));
    const { db, framme, slapp } = stannar(ett, 2);
    const forst = await iAnropet(db, nummerForst.hamtat);
    const reder = await redUtJobb(nummerForst.kopId);
    forst.svara(`uppgift-nummer-${nr}`);
    await framme;
    const besked = koden(transaktion(tva, aldrig(reder, nummerForst.kopId), { granser: TALIG }));
    await vantarPaRad(admin);
    slapp(hur);
    assert.equal(await besked, hur === 'spara' ? 'felformad' : undefined);
    assert.equal(lagetIsvaret(await forst.svar), 'skickat');
    assert.deepEqual(await laget(nummerForst.hamtat), ['submitted', `uppgift-nummer-${nr}`]);

    const beskedForst = await hamtatKop(872 + nr, kopmal(52 + nr));
    const sedan = await iAnropet(ett, beskedForst.hamtat);
    const andra = await redUtJobb(beskedForst.kopId);
    await medHallen(tva, aldrig(andra, beskedForst.kopId), async (_, slut) => {
      sedan.svara(`uppgift-besked-${nr}`);
      await vantarPaRad(admin);
      await slut(hur);
    });
    assert.equal(lagetIsvaret(await sedan.svar), 'skickat');
    assert.deepEqual(await laget(beskedForst.hamtat), ['submitted', `uppgift-besked-${nr}`]);
  }
});
