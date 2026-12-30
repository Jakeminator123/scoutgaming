// skyddad(), oppen() och provaSida(): den enda vägen in till en rutt eller en sida.
//
// En läsande rutt läser sessionen och datan i samma ögonblicksbild. En skrivande rutt går i den här ordningen:
//   1. Begäran prövas, utan databas.            5. Transaktionen öppnas och gor körs.
//   2. Aktören läses och rätten prövas.         6. Aktören ska vara omläst i transaktionen, annars rullas allt tillbaka.
//   3. Kroppen läses med tak och prövas.        7. Efter commit körs det som gor lämnade efter sig, till exempel mejl.
//   4. Försöket räknas.                         8. Blev inget sparat lämnas försöket tillbaka.
import { randomUUID } from 'node:crypto';
import { Lagringsfel, transaktion, type Las, type Tx } from '@scout/grund-databas';
import { kravOmlast } from './aktor.ts';
import { inre } from './app.ts';
import { provaBegaran, provaSidbegaran } from './begaran.ts';
import { KontoFel } from './fel.ts';
import { loggrad } from './fellogg.ts';
import { lamnaTillbaka, raknaForsok } from './forsok.ts';
import { kravTomKropp, lasKropp } from './kropp.ts';
import { scoutHarRatt, type Yta } from './roller.ts';
import { lasAktor } from './session.ts';
import { felsvar, sakert, somResponse } from './svar.ts';
import type {
  Aktor, AktorFor, Anrop, App, Appinre, Krav, Oppenval, Oppetanrop, Oppetkrav, Rutt, Sidkrav, Sidutfall, Svar,
} from './typer.ts';

const STORSTA_KROPP = 64 * 1024;

type Efter = () => Promise<Svar>;
/** Det som är lika för varje rutt när begäran är prövad. */
type Provad = { begaran: Request; id: string; nu: Date; sok: URLSearchParams; delar: Readonly<Record<string, string>> };

/** Bär ett färdigt nej ut ur transaktionen, så att den rullas tillbaka. */
class Nekat extends Error {
  readonly svar: Response;
  constructor(svar: Response) {
    super('nekat');
    this.svar = svar;
  }
}

/** Prövar begäran före allt annat och ger ett säkert svar vad som än händer. Bara våra egna fel loggas. */
function rutt(
  app: Appinre,
  krav: Pick<Oppetkrav<unknown>, 'slag' | 'sok'> & Oppenval,
  arbete: (p: Provad) => Promise<Response>,
): Rutt {
  return async (begaran, sammanhang) => {
    const id = randomUUID();
    const logga = (fel: unknown): void =>
      app.logg(loggrad(fel, { metod: begaran.method, vag: new URL(begaran.url).pathname, begaran: id }));
    try {
      const { sok } = provaBegaran(begaran, { ursprung: app.ursprung, slag: krav.slag, sok: krav.sok, varjeVard: krav.varjeVard });
      const delar = Object.freeze({ ...(await sammanhang.params) });
      const klart = await arbete({ begaran, id, nu: app.nu(), sok, delar });
      if (klart.status >= 500) logga(undefined);
      return klart;
    } catch (fel) {
      const nej = felsvar(fel, id);
      if (nej.status >= 500) logga(fel);
      return nej;
    }
  };
}

/** Läser aktören ur ytans egen kaka. För Scout prövas rätten i vyn som rutten eller sidan har valt. */
async function slappIn<Y extends Yta>(db: Las, huvuden: Headers, krav: Sidkrav<Y>, nu: Date, begaran: string): Promise<AktorFor<Y>> {
  // Kravets typ är redan prövad där rutten skrevs. TypeScript kan bara inte följa villkoret genom Y.
  const val = { ...krav, nu, begaran } as unknown as Parameters<typeof lasAktor<Y>>[2];
  const last = await lasAktor<Y>(db, huvuden, val);
  const aktor: Aktor = last;
  // Saknas rätten i kravet blir svaret nej.
  if (aktor.slag === 'scout' && !scoutHarRatt(aktor.roll, aktor.vy, 'ratt' in krav ? krav.ratt : undefined)) {
    throw new KontoFel('nekad');
  }
  return last;
}

async function lasIndata<I>(begaran: Request, krav: Oppetkrav<I>): Promise<I> {
  if (krav.slag === 'las' || !krav.indata) {
    if (krav.slag === 'skriv') await kravTomKropp(begaran);
    return undefined as I;
  }
  const indata = krav.indata(await lasKropp(begaran, krav.storst ?? STORSTA_KROPP));
  if (indata === null || indata === undefined) throw new KontoFel('ogiltigt');
  return indata;
}

/** Svaret byggs före commit. Ett svar som svar() inte har gjort, eller inget svar alls, rullar då tillbaka. */
const fardigt = (utfall: Svar | Efter): Response | Efter => (typeof utfall === 'function' ? utfall : somResponse(utfall));

const slutfor = async (utfall: Response | Efter): Promise<Response> =>
  typeof utfall === 'function' ? somResponse(await utfall()) : utfall;

/** Rutten får en egen kopia, så att kravet inte kan ändras efter starten. */
function fastKrav<K extends Oppetkrav<unknown> & { tak?: string }>(krav: K): K {
  if (krav.slag === 'las' && (krav.indata || krav.tak)) throw new Error('En läsande rutt har varken kropp eller tak.');
  // Valet står inte i K: då hade ett krav utan det inte gått att ge hit.
  const { varjeVard } = krav as Oppenval;
  if (varjeVard !== undefined && (varjeVard !== true || krav.slag !== 'las' || 'yta' in krav)) {
    throw new Error('Bara en öppen läsande rutt får svara på varje värd.');
  }
  return Object.freeze({ ...krav, sok: Object.freeze([...(krav.sok ?? [])]) });
}

/** Returnerar gor en funktion körs den efter commit och ger svaret. Så går mejl. */
export function skyddad<Y extends Yta, I = undefined>(
  app: App,
  onskat: Krav<Y, I>,
  gor: (a: Anrop<AktorFor<Y>, I>) => Promise<Svar | Efter>,
): Rutt {
  const appen = inre(app);
  const krav = fastKrav(onskat);
  return rutt(appen, krav, async ({ begaran, id, nu, sok, delar }) => {
    const pool = await appen.pool();
    const kor = async (tx: Tx, aktor: AktorFor<Y>, indata: I): Promise<Response | Efter> =>
      fardigt(await gor({ aktor, indata, sok, delar, tx, nu, begaran: id }));

    if (krav.slag === 'las') {
      return slutfor(await transaktion(
        pool,
        async (tx) => kor(tx, await slappIn<Y>(tx, begaran.headers, krav, nu, id), undefined as I),
        { lage: 'las' },
      ));
    }

    const aktor = await slappIn<Y>(pool, begaran.headers, krav, nu, id);
    const indata = await lasIndata(begaran, krav);
    // Räknas på poolen. Inne i transaktionen hade räkningen rullats tillbaka med den.
    const raknat = krav.tak ? await raknaForsok(pool, { tak: 'inbjudan.person', nyckel: aktor.kontoId, nu }) : null;
    let utfall: Response | Efter;
    try {
      utfall = await transaktion(pool, async (tx) => {
        const resultat = await kor(tx, aktor, indata);
        if (typeof resultat !== 'function' && resultat.status >= 400) throw new Nekat(resultat);
        kravOmlast(tx, aktor);
        return resultat;
      });
    } catch (fel) {
      // Går det inte att lämna tillbaka är det det första felet som ska synas.
      if (raknat) await lamnaTillbaka(pool, raknat).catch(() => {});
      if (fel instanceof Nekat) return fel.svar;
      throw fel;
    }
    return slutfor(utfall);
  });
}

/** Öppnar ingen transaktion. Med varjeVard svarar en läsande rutt på varje värd, se Oppenval. */
export function oppen<I = undefined>(
  app: App,
  onskat: Oppetkrav<I> & Oppenval,
  gor: (a: Oppetanrop<I>) => Promise<Svar>,
): Rutt {
  const appen = inre(app);
  const krav = fastKrav(onskat);
  return rutt(appen, krav, async ({ begaran, nu, sok, delar }) =>
    somResponse(await gor({ indata: await lasIndata(begaran, krav), sok, delar, begaran, nu })));
}

/** Med las hämtas sidans data i samma ögonblicksbild som prövningen. tx är den läsande transaktionen. */
export async function provaSida<Y extends Yta, T = undefined>(
  app: App,
  krav: Sidkrav<Y>,
  sida: { huvuden: Headers; vag: string },
  las?: (tx: Tx, aktor: AktorFor<Y>) => Promise<T>,
): Promise<Sidutfall<Y, T>> {
  const appen = inre(app);
  const id = randomUUID();
  try {
    provaSidbegaran(sida.huvuden, sida.vag, appen);
    return await transaktion(
      await appen.pool(),
      async (tx) => {
        const aktor = await slappIn<Y>(tx, sida.huvuden, krav, appen.nu(), id);
        return { aktor, data: (await las?.(tx, aktor)) as T };
      },
      { lage: 'las' },
    );
  } catch (fel) {
    const nej = sakert(fel);
    if (nej.status >= 500 || nej instanceof Lagringsfel) {
      appen.logg(loggrad(fel, { metod: 'GET', vag: sida.vag, begaran: id }));
      return { nej: 'fel' };
    }
    return { nej: nej.kod === 'ej_inloggad' ? 'logga_in' : 'nekad' };
  }
}
