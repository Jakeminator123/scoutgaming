// Ett öppnat bord med en påhittad anslutning, ett nät, en klocka och en nummerlapp som provet styr.
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { oppnaBordet } from '../uppstart.ts';
import { BORD, JAG } from './lage.ts';

/** Läget som kanalen skickar det. Är en presentation med säger läget dess nummer. */
export const ramtext = (lage: Bordslage, presentation: Presentation | null = null): string =>
  JSON.stringify({ type: 'shared-room-state', roomId: BORD, snapshot: { ...lage, presentationVer: presentation?.ver ?? lage.presentationVer }, presentation });
export const nummer = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
/** Några varv i händelseslingan, så att allt som inte väntar på en timer hinner bli klart. */
export const lugn = async (): Promise<void> => { for (let i = 0; i < 3; i++) await new Promise((klar) => { setImmediate(klar); }); };
export type Anrop = Readonly<{ adress: string; kropp: string; signal: AbortSignal }>;

/** svara får anropets nummer, från 1. */
export function oppnat(svara: (nr: number, anrop: Anrop) => Response | Promise<Response>, nyttId: (nr: number) => string = nummer) {
  const timrar = new Map<number, { gor: () => void; vid: number }>();
  const kontakter: { hand: Map<string, (handelse: unknown) => void>; readyState: number }[] = [];
  const natet = new Map<string, unknown>();
  const anrop: Anrop[] = [];
  let nu = 0, nr = 0, nummerNr = 0;
  class Kontakten {
    readyState = 1;
    hand = new Map<string, (handelse: unknown) => void>();
    constructor() { kontakter.push(this); }
    addEventListener(slag: string, gor: (handelse: unknown) => void) { this.hand.set(slag, gor); }
    removeEventListener(slag: string) { this.hand.delete(slag); }
    close() { this.readyState = 3; }
  }
  /** Samma klocka åt den som ritar en scen. */
  const tid = {
    satt(gor: () => void, ms: number): number { timrar.set(++nr, { gor, vid: nu + ms }); return nr; },
    rensa(id: unknown): void { timrar.delete(id as number); },
  };
  const bord = oppnaBordet({
    ursprung: 'https://spel.invalid', bordId: BORD, spelareId: JAG, WebSocket: Kontakten, lokalt: () => nu, tid,
    vackare: { natet: { addEventListener: (slag, gor) => void natet.set(slag, gor), removeEventListener: (slag) => void natet.delete(slag) } },
    nyttId: () => nyttId(++nummerNr),
    async hamta(adress, { body, signal }) {
      const ett = { adress, kropp: String(body), signal: signal! };
      anrop.push(ett);
      return svara(anrop.length, ett);
    },
  });
  /** Nästa timer i tidsordning fram till tiden, eller false när ingen är kvar. */
  function nasta(till: number): boolean {
    const forst = [...timrar].filter(([, t]) => t.vid <= till).sort((a, b) => a[1].vid - b[1].vid)[0];
    if (!forst) return false;
    timrar.delete(forst[0]); nu = Math.max(nu, forst[1].vid); forst[1].gor();
    return true;
  }
  function ga(ms: number): void {
    const till = nu + ms;
    while (nasta(till));
    nu = till;
  }
  /** Som ga, men låter löftena hinna ikapp mellan timrarna. */
  async function gaLugnt(ms: number): Promise<void> {
    const till = nu + ms;
    do await lugn(); while (nasta(till));
    nu = till;
  }
  const hand = (slag: string, handelse: unknown): void => kontakter.at(-1)!.hand.get(slag)!(handelse);
  return { bord, tid, kontakter, timrar, natet, anrop, ga, gaLugnt, hand, lage: (lage: Bordslage, presentation?: Presentation) => hand('message', { data: ramtext(lage, presentation) }), antalNummer: () => nummerNr };
}
