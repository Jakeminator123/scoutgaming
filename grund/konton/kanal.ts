// Dörren @scout/grund-konton/kanal: sessionen och skyddet för spelservern. Läser aldrig app.ts, forsok.ts eller lank.ts.
import { randomUUID } from 'node:crypto';
import type { Las, Tx } from '@scout/grund-databas';
import { lasOmAktor } from './aktor.ts';
import { provaBegaran } from './begaran.ts';
import { KontoFel } from './fel.ts';
import { loggrad } from './fellogg.ts';
import { scoutHarRatt, type Vy, type Yta } from './roller.ts';
import { lasAktor } from './session.ts';
import { felsvar } from './svar.ts';
import type { Aktor, AktorFor, Kanal, Kanalkrav, Verk } from './typer.ts';

export type { Ratt, Vy } from './roller.ts';
export type { Aktor, AktorFor, BolagsAktor, Kanal, Kanalkrav, ScoutAktor, SpelarAktor, Verk } from './typer.ts';

/** Gör om ej_inloggad till det som anroparen vill ha. Allt annat kastas vidare: ett databasfel är aldrig utloggad. */
function utloggad<T>(varde: T): (fel: unknown) => T {
  return (fel) => {
    if (fel instanceof KontoFel && fel.kod === 'ej_inloggad') return varde;
    throw fel;
  };
}

/** null: ingen giltig session. Vyn krävs för Scout, eftersom aktören bär den. En vy som rollen saknar kastar nekad. */
export function lasSession<Y extends Yta>(
  db: Las,
  huvuden: Headers,
  val: { nu: Date } & (Y extends 'scout' ? { yta: Y; vy: Vy } : { yta: Y }),
): Promise<AktorFor<Y> | null> {
  return lasAktor<Y>(db, huvuden, val).catch(utloggad(null));
}

/** Efter bordets och spelarnas lås. Konto delat, sedan session. false: återkallad. Databasfel kastas. */
export async function provaUnderLas(tx: Tx, aktor: Aktor, val?: { avbryt?: AbortSignal }): Promise<boolean> {
  // I en läsande transaktion och på en pool tas inga lås, och då vore ett ja inte värt något för ett kommando.
  if (tx.lage !== 'skriv') throw new KontoFel('lagring');
  return lasOmAktor(tx, aktor, val).then(() => true, utloggad(false));
}

/** Samma prövning utan lås, för en kanal som står öppen. */
export async function gallerAnnu(db: Las, aktor: Aktor): Promise<boolean> {
  // Bara frågan skickas vidare, inte transaktionen. Då tas inget lås, och inget märks som omläst.
  const utanLas: Las = { query: (sql, varden) => db.query(sql, varden) };
  return lasOmAktor(utanLas, aktor).then(() => true, utloggad(false));
}

const tillKonsolen = (rad: string): void => console.error(rad);

/** Ger alltid ett svar. Bara det som är vårt eget fel loggas. */
async function svaraSakert(begaran: Request, nr: string, logg: (rad: string) => void, arbete: () => Promise<Response>): Promise<Response> {
  try {
    return await arbete();
  } catch (fel) {
    const svar = felsvar(fel, nr);
    if (svar.status >= 500) logg(loggrad(fel, { metod: begaran.method, vag: new URL(begaran.url).pathname, begaran: nr }));
    return svar;
  }
}

/**
 * Öppnar ingen transaktion, till skillnad från den i huvuddörren. För ytan player krävs eget origin också för en GET.
 * För ytan operator prövas bara sessionen: rutten måste själv pröva att aktören är medlem i bordets bolag.
 */
export function skyddad<K extends Kanalkrav>(
  kanal: Kanal,
  krav: K,
  gor: (aktor: AktorFor<K['yta']>, begaran: Request) => Promise<Response>,
): Verk {
  const nu = kanal.klocka ?? (() => new Date());
  return (begaran) => {
    const nr = randomUUID();
    return svaraSakert(begaran, nr, kanal.logg ?? tillKonsolen, async () => {
      provaBegaran(begaran, {
        ursprung: kanal.ursprung,
        slag: begaran.method === 'GET' || begaran.method === 'HEAD' ? 'las' : 'skriv',
        // En uppgradering till WebSocket är en GET, och webbläsaren skickar alltid origin med den.
        egetUrsprung: krav.yta === 'player',
      });
      const aktor = krav.yta === 'scout'
        ? await lasAktor<'scout'>(kanal.pool, begaran.headers, { yta: krav.yta, vy: krav.vy, nu: nu(), begaran: nr })
        : await lasAktor<'player' | 'operator'>(kanal.pool, begaran.headers, { yta: krav.yta, nu: nu(), begaran: nr });
      if (krav.yta === 'scout' && !(aktor.slag === 'scout' && scoutHarRatt(aktor.roll, aktor.vy, krav.ratt))) {
        throw new KontoFel('nekad');
      }
      return gor(aktor as AktorFor<K['yta']>, begaran);
    });
  };
}

/** Säger att kommandot är öppet med flit. Prövar ingenting, men ett fel blir ändå ett säkert svar. */
export function oppen(gor: Verk): Verk {
  return (begaran) => svaraSakert(begaran, randomUUID(), tillKonsolen, () => gor(begaran));
}
