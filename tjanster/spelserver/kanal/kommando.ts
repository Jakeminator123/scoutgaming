// Läser kommandots kropp, anropar tjänsten och översätter fel till koder.
import type { Databaspool, Rad, SakertFel, Svar } from '@scout/grund-databas';
import type { Kanal, SpelarAktor } from '@scout/grund-konton/kanal';
import type { Felkod, Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import { arGlomska } from '../glomska/kommandot.ts';
import type { Kanaltjanst, Speltyp } from '../typer.ts';
import { bordUrBegaran, medKod, sokUrBegaran } from './http.ts';

const STORST = 16_384;
const JSONTYP = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i;
/** Spelaren är den som kakan säger. Ett anrop som bär en annan inloggning nekas, i stället för att den ignoreras. */
const ANNAN_INLOGGNING = ['authorization', 'upgrade', 'sec-websocket-protocol', 'x-worker-id'];
/** Skälet och kontraktets kod som heter något annat över HTTP. */
const HETER: ReadonlyMap<unknown, Felkod> = new Map([['utloggad', 'ej_inloggad'], ['kommando_ogiltigt', 'felformad']]);

/** Kanalens eget nej. Statusen står bara i speltypens tabell. */
class Nej extends Error {
  readonly kod: Felkod;

  constructor(kod: Felkod) {
    super(kod);
    this.kod = kod;
  }
}

/**
 * Kanalen som kommandots rutt läser sessionen genom. Kontonas dörr gör annars om ett databasfel där till lagringens egna
 * koder, som 423 upptaget för en låst rad och 409 konflikt för en krock. De står inte i kontraktet, och ett 4xx hade sagt
 * att kommandot är nekat. Här blir varje fel i frågan bordet_otillgangligt, 503, och loggas med databasens kod som orsak.
 * Ett nej som utloggad kommer inte ur frågan och går igenom som det är.
 */
export function kommandokanal(kanal: Kanal): Kanal {
  const { pool } = kanal;
  const fragande: Databaspool = {
    async query<R extends Rad = Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>> {
      try {
        return await pool.query<R>(sql, varden);
      } catch (fel) {
        throw medKod(fel, 'bordet_otillgangligt', 503);
      }
    },
    connect: () => pool.connect(),
    end: () => pool.end(),
  };
  return { ...kanal, pool: fragande };
}

/** Över HTTP blir skälet utloggad koden ej_inloggad, 401. */
export function svaraKommando(
  tjanst: Pick<Kanaltjanst, 'kommando' | 'glom'>,
  felkoder: Speltyp['felkoder'],
): (aktor: SpelarAktor, begaran: Request) => Promise<Response> {
  return async (aktor, begaran) => {
    const { headers: huvuden, method: metod, signal: avbryt } = begaran;
    try {
      if (metod !== 'POST') throw new Nej('fel_metod');
      const bordId = bordUrBegaran(begaran);
      if (sokUrBegaran(begaran) !== '') throw new Nej('felformad');
      if (ANNAN_INLOGGNING.some((namn) => huvuden.has(namn))) throw new Nej('nekad');
      const kropp = await lasKropp(begaran);
      // Glömskan är inget kommando till bordet: den har ingen plats i speltypens kontrakt och ändrar ingen runda.
      if (arGlomska(kropp)) return Response.json(await tillsAvbrott(avbryt, () => tjanst.glom(aktor, bordId, kropp)));
      const svar = await tillsAvbrott(avbryt, () => tjanst.kommando(aktor, bordId, kropp, avbryt));
      return Response.json(tillhor(svar, bordId, kropp));
    } catch (fel) {
      // Klienten har gått och får inget svar. Det är inte vårt fel, så det kastas inte: då hade det blivit en loggrad.
      if (avbryt.aborted) return Response.json({ kod: 'avbruten', begaran: aktor.begaran }, { status: felkoder.avbruten });
      throw oversatt(fel, felkoder);
    }
  };
}

/** Högst STORST byte, så många som uppgivits, strikt UTF-8 och ett JSON-objekt. Fälten prövar speltypen. */
async function lasKropp({ headers: huvuden, body: strom, signal: avbryt }: Request): Promise<Record<string, unknown>> {
  if (!JSONTYP.test(huvuden.get('content-type') ?? '') || (huvuden.get('content-encoding') ?? 'identity') !== 'identity') {
    throw new Nej('fel_typ');
  }
  const uppgivet = huvuden.get('content-length');
  if (uppgivet !== null && !/^\d{1,15}$/.test(uppgivet)) throw new Nej('felformad');
  if (Number(uppgivet) > STORST) throw new Nej('for_stor');
  if (!strom) throw new Nej('felformad');

  const lasare = strom.getReader();
  // Väntas aldrig in: svaret ska inte vänta på den som skickar. En väntande läsning blir klar direkt.
  const sluta = (): void => void lasare.cancel().catch(() => {});
  avbryt.addEventListener('abort', sluta, { once: true });
  const delar: Uint8Array[] = [];
  let antal = 0;
  try {
    avbryt.throwIfAborted();
    for (;;) {
      const { value, done } = await lasare.read();
      if (done) break;
      antal += value.byteLength;
      if (antal > STORST) throw new Nej('for_stor');
      delar.push(value);
    }
    if (uppgivet !== null && Number(uppgivet) !== antal) throw new Nej('felformad');
    const kropp: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(delar)));
    if (typeof kropp !== 'object' || kropp === null || Array.isArray(kropp)) throw new Nej('felformad');
    return kropp as Record<string, unknown>;
  } catch (fel) {
    sluta();
    // Resten är en bruten överföring, fel tecken eller fel JSON. Inget av det är serverns fel.
    throw fel instanceof Nej ? fel : new Nej('felformad');
  } finally {
    avbryt.removeEventListener('abort', sluta);
  }
}

/** Börjar aldrig när klienten redan har gått, och väntar inte längre än den. Ett påbörjat arbete går klart: kommandot kan vara sparat. */
async function tillsAvbrott<T>(avbryt: AbortSignal, arbete: () => Promise<T>): Promise<T> {
  avbryt.throwIfAborted();
  const { promise: avbrutet, reject: fall } = Promise.withResolvers<never>();
  const slut = (): void => fall(avbryt.reason);
  avbryt.addEventListener('abort', slut, { once: true });
  try {
    return await Promise.race([arbete(), avbrutet]);
  } finally {
    avbryt.removeEventListener('abort', slut);
  }
}

/** Svaret är redan speltypens urval. Här prövas bara att det hör till kommandot, så att ett förväxlat svar aldrig går ut. */
function tillhor({ result, replay, snapshot }: Kommandosvar, bordId: string, kropp: Record<string, unknown>): Kommandosvar {
  if (typeof replay !== 'boolean' || result.op !== kropp['op'] || snapshot.roomId !== bordId) throw new Error('Svaret hör inte till kommandot.');
  return { result, replay, snapshot };
}

/**
 * Bordets, kärnans och plånbokens fel har code, våra egna har kod. Allt som saknas i tabellen är serverns fel, också en krock
 * i databasen: ett 409 hade sagt till klienten att kommandot inte hände.
 */
function oversatt(fel: unknown, felkoder: Speltyp['felkoder']): SakertFel {
  const { kod, code } = Object(fel) as { kod?: unknown; code?: unknown };
  const given = HETER.get(kod) ?? kod ?? code;
  const synlig = typeof given === 'string' && Object.hasOwn(felkoder, given) ? (given as Felkod) : 'bordet_otillgangligt';
  return medKod(fel, synlig, felkoder[synlig]);
}
