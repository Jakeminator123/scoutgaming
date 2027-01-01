// Slutet på ett köp med två anslutningar i en riktig PostgreSQL, och med en anslutning som bryts. Den första står kvar före COMMIT
// tills den andra väntar på den. Väntar den aldrig faller provet: annars hade det varit grönt också utan låset.
import assert from 'node:assert/strict';
import { after, beforeEach, test, type TestContext } from 'node:test';
import { type Databaspool, type Klient, type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { JobbFel } from '../fel.ts';
import { hamta } from '../ko.ts';
import { kopLage } from '../kop.ts';
import { avslutaKop, redUt, sparaHittad } from '../red-ut.ts';
import { skickaInom, type Skickat as Skicksvar } from '../skicka.ts';
import type { Hamtat, Jobb, Jobbtyp, Koputfall, Leverantorssvar } from '../typer.ts';
import { ARBETARE, efter, flyttaJobb, laggInJobb, laggInUnderlag, medHallen, SKAPARE, TALIG, vantarPaRad } from './hjalp.ts';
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
async function iFoljd<T>(forst: Arbete<unknown>, sedan: Arbete<T>, hur: Hur, pool = tva, forstaPool = ett): Promise<T | string> {
  const svar = Promise.withResolvers<T | string>();
  await medHallen(forstaPool, forst, async (_, slut) => {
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
type Svara = Parameters<typeof nyLeverantor>[0];
/** Ett köp från klicket till anropet hos leverantören. Köpets eget jobb pågår, och svar är det som skickandet ger. */
async function skickar(nr: number, svara?: Svara): Promise<Skickat & { svar: Promise<Skicksvar> }> {
  const mal = kopmal(nr);
  const { kop, jobb } = await transaktion(studio, klickaKop(nr, mal));
  const eget = await ta(KOPT, jobb.id);
  const { skicka, antal } = nyLeverantor(svara);
  // Lång tid att spara svaret, så att en lastad dator inte gör köpet oklart.
  const svar = skickaInom({ granser: TALIG, forsokMs: 60_000 }, ett, eget, {
    prova: async () => null, skicka, avbryt: new AbortController().signal, nu: () => NU,
  });
  return { eget, kopId: kop.id, mal, antal, svar };
}
/** Leverantören har tagit emot köpet och numret är sparat. */
async function skickat(nr: number): Promise<Skickat> {
  const { svar, ...kop } = await skickar(nr);
  assert.equal((await svar).lage, 'skickat');
  return kop;
}
/** Leverantören har kanske tagit emot köpet, men svaret försvann. Köpet är oklart och saknar nummer. */
async function tappat(nr: number): Promise<Skickat> {
  const { svar, ...kop } = await skickar(nr, async () => { throw new Error('svaret försvann'); });
  assert.equal((await svar).lage, 'oklart');
  return kop;
}
type Val = Parameters<typeof redUt>[1]['hur'];
const ber = (kopId: string, hur: Val): Arbete<{ jobb: Jobb; ny: boolean }> => (tx) => redUt(tx, { kopId, hur, kontoId: SKAPARE, nu: NU });
/** Köpets eget jobb är slut, en människa har valt hur köpet ska redas ut och arbetaren har jobbet som gör det. */
async function rederUt({ eget, kopId }: Skickat, hur: Val = 'hamta'): Promise<Hamtat> {
  await flyttaJobb(admin, eget.id, 'failed');
  const { jobb } = await transaktion(studio, ber(kopId, hur));
  return ta('red-ut-kop', jobb.id);
}
/** Sökningen hos leverantören gav ett nummer. */
const hittar = (hamtat: Hamtat, kopId: string, uppgift: string): Arbete<void> => (tx) => sparaHittad(tx, hamtat, { kopId, uppgift });
/** Jobben som reder ut köpet, också de som är slut. */
const utredningar = async (kopId: string): Promise<string[]> =>
  (await admin.query<{ id: string }>("SELECT id FROM studio.jobs WHERE kind = 'red-ut-kop' AND payload->>'kop' = $1 ORDER BY id", [kopId])).rows.map(({ id }) => id);
/** Köpets rad och dess version, som byts också när en sats skriver samma värden. */
const radversion = async ({ kopId }: Skickat): Promise<Rad> =>
  (await admin.query('SELECT p.xmin::text AS version, p.* FROM studio.purchases p WHERE p.id = $1', [kopId])).rows[0]!;
const numret = async (kop: Skickat): Promise<unknown[]> => {
  const { state, provider_task_id } = await radversion(kop);
  return [state, provider_task_id];
};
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

test('två leta samtidigt ger ett jobb', async () => {
  for (const [plus, hur] of HUR.entries()) {
    const kop = await tappat(854 + plus);
    await flyttaJobb(admin, kop.eget.id, 'failed');
    const svar = await iFoljd(ber(kop.kopId, 'leta'), ber(kop.kopId, 'leta'), hur, studio, studio);
    assert.ok(typeof svar !== 'string', String(svar));
    assert.equal(svar.ny, hur === 'angra');
    assert.deepEqual(await utredningar(kop.kopId), [svar.jobb.id]);
    await ta('red-ut-kop', svar.jobb.id);
  }
});

test('leta mot aldrig-skickat: det som sparas först gäller, det andra nekas, och köpet får ett enda utfall', async () => {
  let nr = 855;
  for (const [forst, sedan] of [['leta', 'aldrig-skickat'], ['aldrig-skickat', 'leta']] as const) {
    for (const hur of HUR) {
      const vad = `${forst} först, ${hur}`;
      const kop = await tappat(nr += 1);
      await flyttaJobb(admin, kop.eget.id, 'failed');
      const svar = await iFoljd(ber(kop.kopId, forst), ber(kop.kopId, sedan), hur, studio, studio);
      assert.equal(typeof svar === 'string' ? svar : svar.ny, hur === 'spara' ? 'pagar_redan' : true, vad);

      const [jobbId, ...fler] = await utredningar(kop.kopId);
      assert.deepEqual(fler, [], vad);
      const reder = await ta('red-ut-kop', jobbId!);
      const uppgift = `uppgift-${nr}`;
      if ((hur === 'spara' ? forst : sedan) === 'leta') {
        assert.equal(await gor(ett, avslut(reder, kop.kopId, { lage: 'aldrig_skickat' }, 10)), 'felformad', vad);
        assert.equal(await gor(ett, hittar(reder, kop.kopId, uppgift)), undefined, vad);
        assert.equal(await gor(ett, avslut(reder, kop.kopId, LYCKAT, 20)), undefined, vad);
        assert.deepEqual(await slutet(kop), ['succeeded', 20, efter(NU, 20)], vad);
      } else {
        assert.equal(await gor(ett, hittar(reder, kop.kopId, uppgift)), 'saknas', vad);
        assert.equal(await gor(ett, avslut(reder, kop.kopId, LYCKAT, 10)), 'felformad', vad);
        assert.equal(await gor(ett, avslut(reder, kop.kopId, { lage: 'aldrig_skickat' }, 20)), undefined, vad);
        assert.deepEqual(await slutet(kop), ['failed', 0, efter(NU, 20)], vad);
      }
      assert.equal(kop.antal(), 1);
    }
  }
});

test('ett klick medan numret sparas väntar på det: inget nytt jobb, och svaret säger vad som gäller sedan', async () => {
  let nr = 859;
  for (const [val, sparat] of [['hamta', 'pagar_redan'], ['leta', 'har_nummer']] as const) {
    for (const hur of HUR) {
      const vad = `${val}, ${hur}`;
      const kop = await tappat(nr += 1);
      const letar = await rederUt(kop, 'leta');
      const svar = await iFoljd(hittar(letar, kop.kopId, `uppgift-${nr}`), ber(kop.kopId, val), hur, studio);
      if (hur === 'angra' && val === 'leta') assert.deepEqual(typeof svar === 'string' ? svar : [svar.jobb.id, svar.ny], [letar.id, false], vad);
      else assert.equal(svar, hur === 'spara' ? sparat : 'felformad', vad);
      assert.deepEqual(await utredningar(kop.kopId), [letar.id], vad);
      assert.deepEqual(await numret(kop), hur === 'spara' ? ['submitted', `uppgift-${nr}`] : ['unknown', null], vad);
    }
  }
});

test('sparaHittad två gånger samtidigt: samma nummer går och skriver inget, ett annat nekas, och det första står kvar', async () => {
  let nr = 863;
  for (const fran of ['samma jobb', 'ett annat jobb']) {
    for (const samma of [true, false]) {
      for (const hur of HUR) {
        const vad = `${fran}, ${samma ? 'samma' : 'ett annat'} nummer, ${hur}`;
        const kop = await tappat(nr += 1);
        const letar = await rederUt(kop, 'leta');
        // Kön släpper aldrig in två jobb för samma köp. Här läggs det andra in förbi den, så att bara låset på köpet skyddar numret.
        const andra = fran === 'samma jobb' ? letar : await ta('red-ut-kop', await laggInJobb(admin, nr, {
          kind: 'red-ut-kop', target_key: kop.mal, payload: JSON.stringify(letar.payload),
        }));
        const [forsta, nasta] = [`uppgift-${nr}`, samma ? `uppgift-${nr}` : `uppgift-${nr}-b`];
        const svar: unknown = await iFoljd(hittar(letar, kop.kopId, forsta), hittar(andra, kop.kopId, nasta), hur);
        assert.equal(svar, hur === 'spara' && !samma ? 'har_nummer' : undefined, vad);
        assert.deepEqual(await numret(kop), ['submitted', hur === 'spara' ? forsta : nasta], vad);
      }
    }
  }
});

test('det första svaret kommer sent, medan det hittade numret sparas: samma nummer ändrar inget, och ett annat skriver aldrig över det', async () => {
  let nr = 871;
  for (const samma of [true, false]) {
    for (const hur of HUR) {
      const vad = `${samma ? 'samma' : 'ett annat'} nummer, ${hur}`;
      const inne = Promise.withResolvers<void>();
      const sent = Promise.withResolvers<Leverantorssvar>();
      const { svar, ...kop } = await skickar(nr += 1, () => {
        inne.resolve();
        return sent.promise;
      });
      await inne.promise;
      const letar = await rederUt(kop, 'leta');
      const [hittat, svarat] = [`uppgift-${nr}`, samma ? `uppgift-${nr}` : `uppgift-${nr}-b`];
      await medHallen(tva, hittar(letar, kop.kopId, hittat), async (_, slut) => {
        sent.resolve({ svar: 'mottagen', uppgift: svarat });
        await vantarPaRad(admin);
        await slut(hur);
      });
      const fore = hur === 'spara' ? await radversion(kop) : null;
      assert.equal((await svar).lage, hur === 'spara' && !samma ? 'oklart' : 'skickat', vad);
      if (fore) assert.deepEqual([fore.provider_task_id, await radversion(kop)], [hittat, fore], vad);
      assert.deepEqual(await numret(kop), ['submitted', hur === 'spara' ? hittat : svarat], vad);
      assert.equal(kop.antal(), 1);
    }
  }
});

test('ett avbrott mitt i sparaHittad: köpet är orört eller numret är sparat, och samma anrop igen ger samma köp och ett avslut', async () => {
  for (const [plus, nar] of (['fore', 'efter'] as const).entries()) {
    const kop = await tappat(876 + plus);
    const letar = await rederUt(kop, 'leta');
    const uppgift = `uppgift-${876 + plus}`;
    const orord = await radversion(kop);
    assert.equal(await gor(bryter(ett, nar), hittar(letar, kop.kopId, uppgift)), 'Error: anslutningen bröts');
    const sparad = await radversion(kop);
    if (nar === 'fore') assert.deepEqual(sparad, orord);
    else assert.deepEqual([sparad.state, sparad.provider_task_id], ['submitted', uppgift]);

    assert.equal(await gor(tva, hittar(letar, kop.kopId, uppgift)), undefined);
    if (nar === 'efter') assert.deepEqual(await radversion(kop), sparad, 'samma anrop igen skriver inget');
    assert.deepEqual(await numret(kop), ['submitted', uppgift]);
    assert.equal(await gor(tva, avslut(letar, kop.kopId, LYCKAT, 10)), undefined);
    assert.equal(await gor(ett, avslut(letar, kop.kopId, LYCKAT, 20)), 'saknas', 'ett lyckat köp avslutas en gång');
    assert.deepEqual([await slutet(kop), kop.antal()], [['succeeded', 20, efter(NU, 10)], 1]);
  }
});
