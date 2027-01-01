// Slutet på ett köp med två anslutningar i en riktig PostgreSQL, och med en anslutning som bryts. Det första avslutet står kvar
// före COMMIT tills det andra väntar på det. Väntar det aldrig faller provet: annars hade det varit grönt också utan låset.
import assert from 'node:assert/strict';
import { after, beforeEach, test, type TestContext } from 'node:test';
import { type Databaspool, type Klient, type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { JobbFel } from '../fel.ts';
import { hamta } from '../ko.ts';
import { kopLage } from '../kop.ts';
import { avslutaKop, redUt } from '../red-ut.ts';
import { skickaInom } from '../skicka.ts';
import type { Hamtat, Jobbtyp, Koputfall } from '../typer.ts';
import { ARBETARE, efter, flyttaJobb, laggInUnderlag, medHallen, SKAPARE, TALIG, vantarPaRad } from './hjalp.ts';
import { ANNAN_KOPT, HOGST, klickaKop, kopmal, KOPT, kopraden, laggInTak, LEVERANTOR, nyLeverantor } from './hjalp-kop.ts';

const { admin, som } = await nyProvdatabas({ after } as unknown as TestContext);
await laggInUnderlag(admin);
await laggInTak(admin);
const [studio, ett, tva] = [som('studio'), som('dealerworker'), som('dealerworker')];

const DYGN = 86_400;
// Proven delar databas, och varje fall har egna nycklar och mål. Alla köp stängs före varje prov, så att taket är fritt.
beforeEach(() => admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1", [efter(NU, -40 * DYGN)]));

type Hur = 'spara' | 'angra';
const HUR: readonly Hur[] = ['spara', 'angra'];
type Arbete<T> = (tx: Tx) => Promise<T>;
const OKANT: Koputfall = { lage: 'misslyckat', krediter: null };
const LYCKAT: Koputfall = { lage: 'lyckat', krediter: 20 };

/** Svaret, eller felets kod. Kastar aldrig, så att ett fel inte blir ohanterat medan den första står kvar. */
const gor = <T>(pool: Databaspool, arbete: Arbete<T>): Promise<T | string> =>
  transaktion(pool, arbete, { granser: TALIG }).catch((fel: unknown) => (fel instanceof JobbFel ? fel.kod : String(fel)));
/** Det första står kvar före COMMIT tills det andra väntar på det. Ger det andras svar. */
async function iFoljd<T>(forst: Arbete<unknown>, sedan: Arbete<T>, hur: Hur, pool = tva): Promise<T | string> {
  const svar = Promise.withResolvers<T | string>();
  await medHallen(ett, forst, async (_, slut) => {
    const andra = gor(pool, sedan);
    await vantarPaRad(admin);
    await slut(hur);
    svar.resolve(await andra);
  });
  return svar.promise;
}
/** Anslutningen bryts vid COMMIT: före, så att inget sparas, eller efter, så att bara svaret försvinner. Den svarar aldrig mer. */
const bryter = (pool: Databaspool, nar: 'fore' | 'efter'): Databaspool => ({
  query: () => assert.fail('varje fråga går i en transaktion'),
  end: () => pool.end(),
  async connect(): Promise<Klient> {
    const klient = await pool.connect();
    let bruten = false;
    return {
      release: (kasta) => klient.release(kasta),
      async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
        if (sql === 'COMMIT') {
          if (nar === 'efter') await klient.query(sql);
          bruten = true;
        }
        if (bruten) throw new Error('anslutningen bröts');
        return klient.query<R>(sql, varden);
      },
    };
  },
});

async function ta(typ: Jobbtyp, id: string): Promise<Hamtat> {
  const hamtat = await hamta(ett, { typer: [typ], arbetare: ARBETARE, nu: NU });
  assert.equal(hamtat?.id, id);
  return hamtat;
}
type Skickat = { eget: Hamtat; kopId: string; mal: string; antal: () => number };
/** Ett köp från klicket till att leverantören har tagit emot det och numret är sparat. Köpets eget jobb pågår. */
async function skickat(nr: number): Promise<Skickat> {
  const mal = kopmal(nr);
  const { kop, jobb } = await transaktion(studio, klickaKop(nr, mal));
  const eget = await ta(KOPT, jobb.id);
  const { skicka, antal } = nyLeverantor();
  // Lång tid att spara svaret, så att en lastad dator inte gör köpet oklart.
  const svar = await skickaInom({ granser: TALIG, forsokMs: 60_000 }, ett, eget, {
    prova: async () => null, skicka, avbryt: new AbortController().signal, nu: () => NU,
  });
  assert.equal(svar.lage, 'skickat');
  return { eget, kopId: kop.id, mal, antal };
}
/** Köpets eget jobb är slut, en människa har bett om resultatet och arbetaren har jobbet som hämtar det. */
async function rederUt({ eget, kopId }: Skickat): Promise<Hamtat> {
  await flyttaJobb(admin, eget.id, 'failed');
  const { jobb } = await transaktion(studio, (tx) => redUt(tx, { kopId, hur: 'hamta', kontoId: SKAPARE, nu: NU }));
  return ta('red-ut-kop', jobb.id);
}
const avslut = (hamtat: Hamtat, kopId: string, utfall: Koputfall, sekunder: number): Arbete<void> => (tx) =>
  avslutaKop(tx, hamtat, { kopId, utfall, nu: efter(NU, sekunder) });
/** Ett nytt köp av samma mål. En annan jobbtyp, så att det är köpet som svarar och inte kön. */
const nyttKop = (nr: number, mal: string) => klickaKop(nr, mal, { typ: ANNAN_KOPT });
const slutet = async ({ eget }: Skickat): Promise<unknown[]> => {
  const rad = (await kopraden(admin, eget.id))!;
  return [rad.state, rad.credits_charged, rad.finished_at];
};

test('samma misslyckade avslut samtidigt ger samma svar och en rad, vilket av köpets jobb som än är först', async () => {
  let nr = 820;
  for (const [forst, sedan] of [['eget', 'eget'], ['eget', 'reder'], ['reder', 'eget']] as const) {
    for (const hur of HUR) {
      const kop = await skickat(nr += 1);
      const jobb = { eget: kop.eget, reder: await rederUt(kop) };
      const vad = `${forst}, ${sedan}, ${hur}`;
      const svar: unknown = await iFoljd(avslut(jobb[forst], kop.kopId, OKANT, 10), avslut(jobb[sedan], kop.kopId, OKANT, 20), hur);
      assert.equal(svar, undefined, vad);
      assert.deepEqual(await slutet(kop), ['failed', null, efter(NU, hur === 'spara' ? 10 : 20)], vad);
      assert.equal(kop.antal(), 1);
    }
  }
});

test('misslyckat med okänt belopp mot lyckat: det som sparas först gäller, och det andra får saknas', async () => {
  let nr = 830;
  const rad = (utfall: Koputfall, sekunder: number): unknown[] => [...(utfall === LYCKAT ? ['succeeded', 20] : ['failed', null]), efter(NU, sekunder)];
  for (const [forst, sedan] of [[OKANT, LYCKAT], [LYCKAT, OKANT]] as const) {
    for (const hur of HUR) {
      const kop = await skickat(nr += 1);
      const reder = await rederUt(kop);
      const svar: unknown = await iFoljd(avslut(kop.eget, kop.kopId, forst, 10), avslut(reder, kop.kopId, sedan, 20), hur);
      assert.equal(svar, hur === 'spara' ? 'saknas' : undefined, `${forst.lage} först, ${hur}`);
      assert.deepEqual(await slutet(kop), hur === 'spara' ? rad(forst, 10) : rad(sedan, 20), `${forst.lage} först, ${hur}`);
    }
  }
});

test('ett avbrott mitt i avslutet: inget är ändrat eller allt är sparat, och samma avslut igen ger samma slut', async () => {
  const anvant = async (): Promise<number> => (await kopLage(studio, { leverantor: LEVERANTOR, nu: efter(NU, 2 * DYGN) })).anvant;

  const fore = await skickat(840);
  const orord = await kopraden(admin, fore.eget.id);
  assert.equal(await gor(bryter(ett, 'fore'), avslut(fore.eget, fore.kopId, OKANT, 10)), 'Error: anslutningen bröts');
  assert.deepEqual(await kopraden(admin, fore.eget.id), orord);
  assert.equal(await gor(studio, nyttKop(841, fore.mal)), 'oklart_kop');
  assert.equal(await anvant(), HOGST, 'räknas utan slut tills det är avslutat');
  assert.equal(await gor(tva, avslut(fore.eget, fore.kopId, OKANT, 20)), undefined);
  assert.deepEqual([await slutet(fore), await anvant(), fore.antal()], [['failed', null, efter(NU, 20)], 0, 1]);

  const sedan = await skickat(842);
  assert.equal(await gor(bryter(ett, 'efter'), avslut(sedan.eget, sedan.kopId, OKANT, 10)), 'Error: anslutningen bröts');
  const sparad = await kopraden(admin, sedan.eget.id);
  assert.deepEqual(await slutet(sedan), ['failed', null, efter(NU, 10)]);
  assert.equal(await gor(tva, avslut(sedan.eget, sedan.kopId, OKANT, 20)), undefined);
  assert.deepEqual([await kopraden(admin, sedan.eget.id), sedan.antal()], [sparad, 1]);
});

test('ett klick på samma mål väntar på avslutet, och går först när det är sparat', async () => {
  for (const [plus, hur] of HUR.entries()) {
    const kop = await skickat(850 + plus);
    const svar: string | { ny: boolean } = await iFoljd(avslut(kop.eget, kop.kopId, OKANT, 10), nyttKop(852 + plus, kop.mal), hur, studio);
    assert.equal(typeof svar === 'string' ? svar : svar.ny, hur === 'spara' ? true : 'oklart_kop');
    assert.deepEqual(await slutet(kop), hur === 'spara' ? ['failed', null, efter(NU, 10)] : ['submitted', null, null]);
  }
});
