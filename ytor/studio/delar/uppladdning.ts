// Vad som händer när en fil laddas upp, utan React: avtrycket, tillståndet, sändningen och slutanropet, i den ordningen.
// Servern avgör allt. Här frågas det bara, och bara ett ja från slutanropet är klart.
//
// Ett filnamn kan bära ett personnamn. Det läses för filslutet och lämnar aldrig den här filen: inte i ett anrop, ett fel eller en logg.
import { FILTYPER } from '@scout/grund-filer/format';
import { type Klarfraga, type Klarsvar, TILLATNA, type Tillstandsfraga, type Tillstandssvar, type Uppladdningsslag } from '../filrutter.ts';
import { arObjekt, posta } from './posta.ts';

export type Uppladdningsfel = 'fel_typ' | 'for_stor' | 'tom' | 'nekad' | 'samtycke' | 'utloggad' | 'inaktuell' | 'natet' | 'gick_inte';
/** andel går från 0 till 1 och gäller bara sändningen. */
export type Uppladdningssteg = { steg: 'laser' | 'skickar' | 'sparar'; andel: number };
/** pagar: ett annat tryck håller redan på, och det är det som får svaret. */
export type Utfall = { lage: 'klar'; fil: Klarsvar['fil'] } | { lage: 'fel'; fel: Uppladdningsfel } | { lage: 'avbruten' } | { lage: 'pagar' };

type Sandning = { adress: string; huvuden: Readonly<Record<string, string>>; fil: Blob; signal: AbortSignal; forlopp(andel: number): void };

/** Bara visa krävs. Resten är webbläsarens egna, och byts ut i proven. */
export type Verktyg = {
  visa(steg: Uppladdningssteg): void;
  hamta?: typeof fetch;
  /** Ger svarets status. Kastar när nätet bryts. */
  sand?(sandning: Sandning): Promise<number>;
  /** SHA-256 i hex. */
  avtryck?(fil: Blob): Promise<string>;
  vanta?(ms: number): Promise<void>;
};

const TILLSTANDET_MS = 20_000;
/** Servern läser hela filen innan den svarar på slutanropet. */
const SLUTET_MS = 120_000;
/** Tappas svaret på slutanropet frågas det om efter så här lång tid. Samma tillstånd ger samma fil. */
const OMFRAGOR_MS = [1_000, 4_000];

const FEL_FOR_KOD: Readonly<Record<string, Uppladdningsfel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  samtycke_saknas: 'samtycke',
  person_raderas: 'samtycke',
  raderad: 'samtycke',
  for_stor: 'for_stor',
  fel_typ: 'fel_typ',
};
/** Raderas personen under tiden säger databasen nej redan när filen registreras, och då är koden ogiltig_data. */
const FEL_MED_PERSON: typeof FEL_FOR_KOD = { ...FEL_FOR_KOD, ogiltig_data: 'samtycke' };

/** Bär bara en kod. tappat: inget säkert svar kom fram, så samma fråga får ställas igen. */
class Stopp extends Error {
  readonly fel: Uppladdningsfel;
  readonly tappat: boolean;
  constructor(fel: Uppladdningsfel, tappat = false) {
    super(fel);
    this.fel = fel;
    this.tappat = tappat;
  }
}

/** Webbläsaren säger ofta inget om en 3D-fil. Då avgör filslutet. null: typen går inte att ladda upp till slaget. */
function typFor(fil: Blob, slag: Uppladdningsslag): string | null {
  const { typer } = TILLATNA[slag];
  if (typer.includes(fil.type)) return fil.type;
  const slut = 'name' in fil && typeof fil.name === 'string' ? fil.name.split('.').at(-1)?.toLowerCase() : undefined;
  return typer.find((typ) => FILTYPER[typ] === slut) ?? null;
}

/** Samma prövning när filen väljs och när den laddas upp. null: filen går att skicka. */
export function provaFil(fil: Blob, slag: Uppladdningsslag): Uppladdningsfel | null {
  if (typFor(fil, slag) === null) return 'fel_typ';
  if (fil.size === 0) return 'tom';
  return fil.size > TILLATNA[slag].hogst ? 'for_stor' : null;
}

/** Det som filväljaren får visa för slaget: typerna och deras filslut. */
export const valbara = (slag: Uppladdningsslag): string => TILLATNA[slag].typer.flatMap((typ) => [`.${FILTYPER[typ]}`, typ]).join(',');

/** Det som laddas upp, och för vem. textversion följer bara med ett bevis: versionen av texten som personen sa ja till. */
export type Uppladdningsval = { slag: Uppladdningsslag; person: string | null; textversion?: string | undefined };

/**
 * En uppladdning i taget: ett andra tryck gör ingenting. avbryt() stoppar i varje steg, och efter den görs inget mer anrop och
 * visas inget mer steg.
 */
export function skapaUppladdning({ visa, hamta = fetch, sand = sandMedForlopp, avtryck = raknaAvtryck, vanta = vantaMs }: Verktyg): {
  starta(fil: Blob, val: Uppladdningsval): Promise<Utfall>;
  avbryt(): void;
} {
  let pagar: AbortController | null = null;

  async function ladda(fil: Blob, { slag, person, textversion }: Uppladdningsval, avbrott: AbortSignal): Promise<Klarsvar['fil']> {
    const brist = provaFil(fil, slag);
    if (brist) throw new Stopp(brist);

    // Med ett bevis betyder inaktuell att texten har ändrats. Utan ett är det tillståndet som inte stämmer med filen, och då gick det inte.
    const koder = { ...(person === null ? FEL_FOR_KOD : FEL_MED_PERSON), ...(textversion !== undefined && { inaktuell: 'inaktuell' as const }) };
    visa({ steg: 'laser', andel: 0 });
    const sha256 = await avtryck(fil);
    avbrott.throwIfAborted();

    visa({ steg: 'skickar', andel: 0 });
    const fraga: Tillstandsfraga = { slag, person, sha256, bytes: fil.size, typ: typFor(fil, slag)! };
    const tillstand = await fragaServern('/api/filer/tillstand', fraga, lasTillstandssvar, { avbrott, tid: TILLSTANDET_MS, koder, hamta });
    avbrott.throwIfAborted();

    const status = await sand({
      adress: tillstand.adress,
      huvuden: tillstand.huvuden,
      fil,
      signal: avbrott,
      forlopp: (andel) => {
        if (!avbrott.aborted) visa({ steg: 'skickar', andel });
      },
    }).catch(() => {
      throw new Stopp('natet');
    });
    avbrott.throwIfAborted();
    if (status < 200 || status > 299) throw new Stopp(status === 413 ? 'for_stor' : 'gick_inte');

    visa({ steg: 'sparar', andel: 1 });
    const slutet: Klarfraga = textversion === undefined ? {} : { bevis: { textversion } };
    for (let forsok = 0; ; forsok++) {
      try {
        return await fragaServern(`/api/filer/${encodeURIComponent(tillstand.id)}/klar`, slutet, (ra) => lasKlarsvar(ra, sha256), { avbrott, tid: SLUTET_MS, koder, hamta });
      } catch (fel) {
        const paus = OMFRAGOR_MS[forsok];
        if (!(fel instanceof Stopp) || !fel.tappat || paus === undefined) throw fel;
        await vanta(paus);
        avbrott.throwIfAborted();
      }
    }
  }

  return {
    async starta(fil, val) {
      if (pagar) return { lage: 'pagar' };
      const denna = new AbortController();
      pagar = denna;
      // Svaret kommer direkt vid ett avbrott, också medan avtrycket räknas eller en paus pågår.
      const avbrott = new Promise<never>((_klar, nej) => denna.signal.addEventListener('abort', () => nej(new Stopp('gick_inte')), { once: true }));
      try {
        return { lage: 'klar', fil: await Promise.race([ladda(fil, val, denna.signal), avbrott]) };
      } catch (fel) {
        if (denna.signal.aborted) return { lage: 'avbruten' };
        // Ett okänt fel kan bära filens namn eller adress. Bara koden går vidare.
        return { lage: 'fel', fel: fel instanceof Stopp ? fel.fel : 'gick_inte' };
      } finally {
        if (pagar === denna) pagar = null;
      }
    },
    avbryt() {
      pagar?.abort();
      pagar = null;
    },
  };
}

/** Kastar Stopp vid allt utom ett ja som las godtar. */
async function fragaServern<T>(
  vag: `/${string}`,
  kropp: object,
  las: (ra: unknown) => T | null,
  { koder, ...val }: { avbrott: AbortSignal; tid: number; koder: typeof FEL_FOR_KOD; hamta: typeof fetch },
): Promise<T> {
  const svar = await posta(vag, kropp, las, val);
  if (svar.ok) return svar.data;
  throw new Stopp(felFor(svar.kod, koder), svar.tappat);
}

function felFor(kod: string | null, koder: typeof FEL_FOR_KOD): Uppladdningsfel {
  if (kod === null) return 'natet';
  return Object.hasOwn(koder, kod) ? koder[kod]! : 'gick_inte';
}

function lasTillstandssvar(ra: unknown): Pick<Tillstandssvar, 'id' | 'adress' | 'huvuden'> | null {
  if (!arObjekt(ra) || typeof ra.id !== 'string' || typeof ra.adress !== 'string' || !arObjekt(ra.huvuden)) return null;
  return { id: ra.id, adress: ra.adress, huvuden: Object.fromEntries(Object.entries(ra.huvuden).map(([namn, varde]) => [namn, String(varde)])) };
}

/** Ett ja om en annan fil är inget ja. */
function lasKlarsvar(ra: unknown, sha256: string): Klarsvar['fil'] | null {
  const fil = arObjekt(ra) ? ra.fil : null;
  if (!arObjekt(fil) || typeof fil.id !== 'string' || fil.sha256 !== sha256 || typeof fil.bytes !== 'number' || typeof fil.typ !== 'string') return null;
  return { id: fil.id, sha256, bytes: fil.bytes, typ: fil.typ };
}

// Webbläsarens egna verktyg ------------------------------------------------------------------------------------------------

const vantaMs = (ms: number): Promise<void> => new Promise((klar) => void setTimeout(klar, ms));

/** Hela filen läses in i minnet. TILLATNA håller den liten nog. */
async function raknaAvtryck(fil: Blob): Promise<string> {
  const summa = await crypto.subtle.digest('SHA-256', await fil.arrayBuffer());
  return [...new Uint8Array(summa)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** XMLHttpRequest, eftersom fetch inte säger hur mycket som är skickat. */
const sandMedForlopp: NonNullable<Verktyg['sand']> = ({ adress, huvuden, fil, signal, forlopp }) =>
  new Promise((klar, nej) => {
    const anrop = new XMLHttpRequest();
    const bruten = () => nej(new Stopp('natet'));
    anrop.open('PUT', adress);
    for (const [namn, varde] of Object.entries(huvuden)) anrop.setRequestHeader(namn, varde);
    anrop.upload.onprogress = ({ lengthComputable, loaded, total }) => {
      if (lengthComputable && total > 0) forlopp(loaded / total);
    };
    anrop.onload = () => klar(anrop.status);
    anrop.onerror = bruten;
    anrop.onabort = bruten;
    signal.addEventListener('abort', () => anrop.abort(), { once: true });
    anrop.send(fil);
  });
