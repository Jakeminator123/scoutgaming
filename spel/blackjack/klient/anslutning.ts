// Bordets anslutning i webbläsaren. Den läser bara: inget skickas, och inget här kan ändra ett utfall eller ett saldo.
// Det finns ingen kö. Ett godkänt läge lämnas vidare direkt, så en långsam bild håller aldrig kvar ett nyare läge.
import { reconnectPresentation } from '@scout/spel-blackjack/kontrakt/ateranslutning';
import { type Presentation, synligPresentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import { type Bordslage, synligtLage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Tidtagare } from './avbryt.ts';

/** Koderna med en egen text. Varje annan stängning utom 1008 räknas som 1006. */
export const AVBROTTSKODER = [1001, 1006, 1009, 1011, 1012, 1013] as const;
export type Avbrottskod = (typeof AVBROTTSKODER)[number];
export type Anslutningsstatus =
  | { lage: 'ansluter' }
  /** Först när ett läge är godkänt. */
  | { lage: 'ansluten' }
  /** bruten: försöken är slut, visa Återanslut. */
  | { lage: 'ansluter_igen' | 'bruten'; kod: Avbrottskod }
  /** Inget mer försök. */
  | { lage: 'slut'; skal: Stangningsskal };
/** ny: första gången presentationen syns. forsta: första läget på den här anslutningen. mottaget: lokal tid. */
export type Lagesram = Readonly<{ lage: Bordslage; presentation: Presentation | null; ny: boolean; forsta: boolean; mottaget: number }>;

/** Det av webbläsarens WebSocket som används. Ingen typ ur lib.dom, för rotens typprövning läser filen genom ett prov. */
export type Kontakt = {
  readonly readyState: number;
  close(kod?: number, skal?: string): void;
  addEventListener(slag: string, gor: (handelse: any) => void): void;
  removeEventListener(slag: string, gor: (handelse: any) => void): void;
};
type Lyssnad = Pick<Kontakt, 'addEventListener' | 'removeEventListener'>;
/** natet är window och sidan är document. De får anslutningen att försöka utan att vänta. */
export type Vackare = { natet?: Lyssnad; sidan?: Lyssnad & { readonly visibilityState: string } };
export type Anslutningsval = {
  /** Sidans eget ursprung, som location.origin ger det. */
  ursprung: string;
  bordId: string;
  spelareId: string;
  WebSocket: new (adress: string) => Kontakt;
  tid: Tidtagare;
  /** Samma klocka som bordsläget får. Den får inte gå bakåt. */
  lokalt: () => number;
  vackare?: Vackare;
};
export type Anslutning = {
  starta(): void;
  /** Börjar om med en ny budget när anslutningen är bruten. Annars händer inget, och svaret är false. */
  ateranslut(): boolean;
  stoppa(): void;
};

/** Serverns stängning ger ett av fyra skäl. Typen fäller ett nytt som saknas här. */
const SKAL: Readonly<Record<Stangningsskal, true>> = { utloggad: true, spelet_stangt: true, spelaren_stangd: true, nekad: true };
/** Allt annat, som kanalens eget Transport closed, är ett nej utan förklaring. */
const tillSkal = (skal: unknown): Stangningsskal => (typeof skal === 'string' && Object.hasOwn(SKAL, skal) ? (skal as Stangningsskal) : 'nekad');
const tillKod = (kod: unknown): Avbrottskod => AVBROTTSKODER.find((en) => en === kod) ?? 1006;

const LANGSTA_BYTE = 256 * 1024;
const FORSTA_VANTAN_MS = 250;
const LANGSTA_VANTAN_MS = 5_000;
/** Ett avbrott får så många försök, och så lång tid, från att kontakten bröts. */
const FLEST_FORSOK = 20;
const LANGSTA_AVBROTT_MS = 60_000;
const HANDSLAG_MS = 10_000;
const OPPEN = 1;

/** null är ett okänt slag, som en nyare server kan skicka. Allt som inte går att lita på kastar. */
function lasRam(data: unknown, bordId: string, spelareId: string): Pick<Lagesram, 'lage' | 'presentation'> | null {
  if (typeof data !== 'string' || data.length > LANGSTA_BYTE || new TextEncoder().encode(data).byteLength > LANGSTA_BYTE) throw new TypeError('Ramen går inte att läsa.');
  const ram: unknown = JSON.parse(data);
  if (typeof ram !== 'object' || ram === null || !('type' in ram) || typeof ram.type !== 'string') throw new TypeError('Ramen har inget slag.');
  if (ram.type !== 'shared-room-state') return null;
  const { roomId, snapshot, presentation: ratt } = ram as Record<string, unknown>;
  const lage = synligtLage(snapshot, { bordId, spelareId });
  const presentation = synligPresentation(ratt, bordId);
  const passar = (presentation?.ver ?? 0) === lage.presentationVer
    && (presentation === null || (presentation.windowId === lage.windowId && presentation.configVersion === lage.configVersion));
  if (roomId !== bordId || !passar) throw new TypeError('Läget och presentationen hör inte ihop.');
  return { lage, presentation };
}

/** Kastar TypeError för en adress eller ett bord som inte går att ansluta till. Inget händer före starta(). */
export function skapaAnslutning(p: Anslutningsval & { vidRam(ram: Lagesram): void; vidStatus(status: Anslutningsstatus): void }): Anslutning {
  const { bordId, spelareId, tid, lokalt, vackare: { natet, sidan } = {} } = p;
  const { origin, protocol, host } = new URL(p.ursprung);
  if (origin !== p.ursprung || !['http:', 'https:'].includes(protocol)) throw new TypeError('Ursprunget är ogiltigt.');
  if (!/^[a-z0-9_-]{1,128}$/i.test(bordId)) throw new TypeError('Bordets id är ogiltigt.');
  const adress = `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}/shared-room/${bordId}`;

  type Forsok = { kontakt: Kontakt; harLage: boolean; slapp(): void };
  let fas: 'ny' | 'igang' | 'bruten' | 'slut' = 'ny';
  let nuvarande: Forsok | null = null;
  let vantan: { timer: unknown } | null = null;
  let status: Anslutningsstatus | null = null;
  let antal = 0;
  let brotsVid: number | null = null;
  let senasteKod: Avbrottskod = 1006;
  /** Skälet i ett 1008 som prövas en gång till, med en ny anslutning. Sessionen kan ha förnyats under tiden. */
  let nekat: Stangningsskal | null = null;
  /** Det senaste som har lämnats vidare. Gäller också efter en ny anslutning, så bordet går aldrig bakåt. */
  let golv = { version: -1, presentationVer: 0 };

  /** Den som tar emot får aldrig stoppa anslutningen. */
  function lamna<T>(mottagare: (varde: T) => void, varde: T): void {
    try { mottagare(varde); } catch { /* Bilden är mottagarens sak. Nästa läge kommer ändå. */ }
  }
  function saga(ny: Anslutningsstatus): void {
    if (status?.lage === ny.lage && 'kod' in status && 'kod' in ny && status.kod === ny.kod) return;
    status = ny;
    lamna(p.vidStatus, ny);
  }
  function nyBudget(): void {
    antal = 0;
    brotsVid = null;
  }
  function sluta(): void {
    fas = 'slut';
    if (vantan) tid.rensa(vantan.timer);
    vantan = null;
    natet?.removeEventListener('online', vakna);
    sidan?.removeEventListener('visibilitychange', visad);
    nuvarande?.slapp();
  }

  function anslut(): void {
    let kontakt: Kontakt;
    try {
      kontakt = new p.WebSocket(adress);
    } catch {
      forsokIgen(1006);
      return;
    }
    const oppnad = (): void => tid.rensa(handslag);
    const meddelande = ({ data }: { data: unknown }): void => taEmot(forsok, data);
    const stangd = ({ code, reason }: { code: unknown; reason: unknown }): void => forlorad(forsok, code, reason);
    // Händelsen error lyssnar ingen på: webbläsaren ger alltid close efter den, och bara close bär koden.
    const lyssnare = [['open', oppnad], ['message', meddelande], ['close', stangd]] as const;
    const forsok: Forsok = {
      kontakt, harLage: false,
      slapp() {
        nuvarande = null;
        tid.rensa(handslag);
        for (const [slag, gor] of lyssnare) kontakt.removeEventListener(slag, gor);
        try { kontakt.close(1000); } catch { /* Den är redan borta. */ }
      },
    };
    const handslag = tid.satt(() => { if (kontakt.readyState !== OPPEN) forlorad(forsok, 1006, ''); }, HANDSLAG_MS);
    nuvarande = forsok;
    for (const [slag, gor] of lyssnare) kontakt.addEventListener(slag, gor);
  }

  function forsokIgen(kod: Avbrottskod): void {
    senasteKod = kod;
    brotsVid ??= lokalt();
    // Servern är full. Annars turas flera flikar om att stänga varandra.
    const ms = kod === 1013 ? LANGSTA_VANTAN_MS : Math.min(LANGSTA_VANTAN_MS, FORSTA_VANTAN_MS * 2 ** antal);
    if (antal >= FLEST_FORSOK || lokalt() - brotsVid + ms > LANGSTA_AVBROTT_MS) {
      fas = 'bruten';
      saga({ lage: 'bruten', kod });
      return;
    }
    antal += 1;
    vantan = { timer: tid.satt(() => { vantan = null; anslut(); }, ms) };
    saga({ lage: 'ansluter_igen', kod });
  }

  function forlorad(forsok: Forsok, kod: unknown, skal: unknown): void {
    if (nuvarande !== forsok) return;
    forsok.slapp();
    const slutskal = nekat;
    if (kod === 1008) nekat = tillSkal(skal);
    if (slutskal === null) return forsokIgen(tillKod(kod));
    sluta();
    saga({ lage: 'slut', skal: slutskal });
  }

  function taEmot(forsok: Forsok, data: unknown): void {
    if (nuvarande !== forsok) return;
    const mottaget = lokalt();
    let ram: ReturnType<typeof lasRam>;
    try {
      ram = lasRam(data, bordId, spelareId);
    } catch {
      // Ett läge som inte går att lita på visas aldrig. En ny anslutning får hela läget på nytt.
      forsok.slapp();
      forsokIgen(1006);
      return;
    }
    if (ram === null) return;
    // Servern släppte in oss, så ett senare 1008 får ett eget nytt försök.
    nekat = null;
    const { lage, presentation } = ram;
    if (lage.version < golv.version || lage.presentationVer < golv.presentationVer) return;
    const ny = reconnectPresentation(lage, presentation, { appliedVer: golv.presentationVer }).apply;
    golv = { version: lage.version, presentationVer: lage.presentationVer };
    const forsta = !forsok.harLage;
    forsok.harLage = true;
    nyBudget();
    lamna(p.vidRam, { lage, presentation, ny, forsta, mottaget });
    // Mottagaren kan ha stängt bordet.
    if (forsta && nuvarande === forsok) saga({ lage: 'ansluten' });
  }

  function ateranslut(): boolean {
    if (fas !== 'bruten') return false;
    fas = 'igang';
    nyBudget();
    saga({ lage: 'ansluter_igen', kod: senasteKod });
    if (fas === 'igang') anslut();
    return true;
  }
  /** Nätet eller sidan är tillbaka: ingen mer väntan. En anslutning som finns behålls. */
  function vakna(): void {
    if (ateranslut() || !vantan) return;
    tid.rensa(vantan.timer);
    vantan = null;
    anslut();
  }
  function visad(): void {
    if (sidan?.visibilityState === 'visible') vakna();
  }

  return {
    starta() {
      if (fas === 'slut') throw new Error('Anslutningen är stoppad.');
      if (fas !== 'ny') return;
      fas = 'igang';
      natet?.addEventListener('online', vakna);
      sidan?.addEventListener('visibilitychange', visad);
      saga({ lage: 'ansluter' });
      if (fas === 'igang') anslut();
    },
    ateranslut,
    stoppa: sluta,
  };
}
