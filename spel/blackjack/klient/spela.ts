// Kopplar trycken till kommandona: ett i taget, det osäkra, nejet och vägen ut.
// Läget kommer bara från anslutningen. Ur ett svar läses versionen, och ur pausens svar dess slut. De säger vilket läge knapparna
// väntar på, och inget annat.
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Avsikt, Kommandoklient, Kommandoresultat, Kommandoutfall } from './kommandon.ts';
import type { Vag } from './texter.ts';
import type { Tryck } from './tryck.ts';

/**
 * ledig: knapparna är öppna. nej är det senaste säkra nejet, med vägen ut när bara en annan sida hjälper.
 * skickar: svaret är på väg, eller så har läget inte hunnit ikapp svaret. osaker finns medan ett osäkert tryck skickas om, tills
 * servern har svarat. Laddas sidan om då är numret borta.
 * osakert: ingen vet om trycket hände. Bara forsokIgen går, med samma nummer och samma byte.
 */
export type Kommandolage = Readonly<
  | { lage: 'ledig'; nej: Readonly<{ kod: string; vag: Vag | null }> | null }
  | { lage: 'skickar'; tryck: Tryck; osaker?: true }
  | { lage: 'osakert'; vag: Vag | null }
>;
export type Spelaren = {
  readonly kommando: Kommandolage;
  /** Skickar trycket om inget annat är på väg eller osäkert. Annars händer inget, och svaret är false. */
  skicka(tryck: Tryck, avsikt: Avsikt): boolean;
  forsokIgen(): void;
  /** Ett tryck som inte är ett kommando tar också bort det förra nejet. */
  glomNejet(): void;
  /** Varje nytt läge från anslutningen. */
  nyttLage(lage: Bordslage): void;
  /** Slutgiltigt. */
  stoppa(): void;
};

const LEDIG: Kommandolage = Object.freeze({ lage: 'ledig', nej: null });
/** En ruta som någon annan hann ta är ett vanligt nej, fast det är ett 403. */
const VANLIGT_NEJ: ReadonlySet<string> = new Set(['NOT_YOUR_BOX']);
function vagenUt(http: number | undefined, kod: string | undefined): Vag | null {
  if (kod !== undefined && VANLIGT_NEJ.has(kod)) return null;
  return http === 401 ? 'loggaIn' : http === 403 || http === 404 ? 'lobby' : null;
}
/** Byts den har bordet gått vidare, och ett vanligt nej gäller inte längre. */
const skedet = ({ windowId, roundId, turnSeq }: Bordslage): string => JSON.stringify([windowId, roundId, turnSeq]);

/** Har läget hunnit ikapp svaret? Pausen har ingen version. Har den redan tagit slut finns inget att vänta på. */
const ikappMed = (svar: Kommandoresultat) => ({ version, serverNow, me }: Bordslage): boolean => (svar.op !== 'pause' ? version >= svar.version
  : (me.pausedUntil ?? 0) >= svar.pausedUntil || serverNow >= svar.pausedUntil);

type Paborjat = Readonly<{ tryck: Tryck; avsikt: Avsikt }>;
/** vidAndring anropas varje gång kommando har bytts, och vidJa innan dess när servern har sagt ja till ett tryck. */
export function skapaSpelaren({ klient, vidAndring, vidJa }: { klient: Kommandoklient; vidAndring(): void; vidJa(avsikt: Avsikt): void }): Spelaren {
  let kommando: Kommandolage = LEDIG;
  let senaste: Bordslage | null = null;
  /** Sant om läget som har hunnit ikapp svaret. Knapparna öppnas först då. */
  let vantarPa: ((lage: Bordslage) => boolean) | null = null;
  let nejetsSkede: string | null = null;
  let osakert: Paborjat | null = null;
  let stoppad = false;

  function byt(nytt: Kommandolage): void {
    kommando = nytt;
    vidAndring();
  }
  function neka(kod: string, vag: Vag | null): void {
    nejetsSkede = senaste && skedet(senaste);
    byt({ lage: 'ledig', nej: { kod, vag } });
  }
  function ikapp(): void {
    if (vantarPa === null || senaste === null || !vantarPa(senaste)) return;
    vantarPa = null;
    byt(LEDIG);
  }
  function klart(paborjat: Paborjat, utfall: Kommandoutfall): void {
    if (stoppad) return;
    switch (utfall.status) {
      case 'ok':
        vantarPa = ikappMed(utfall.resultat);
        vidJa(paborjat.avsikt);
        ikapp();
        // Läget dröjer, men svaret är säkert och numret behövs inte längre.
        if (kommando.lage === 'skickar' && kommando.osaker) byt({ lage: 'skickar', tryck: paborjat.tryck });
        return;
      case 'nekat': return neka(utfall.kod, vagenUt(utfall.http, utfall.kod));
      case 'osakert':
        osakert = paborjat;
        return byt({ lage: 'osakert', vag: vagenUt(utfall.http, utfall.kod) });
      default: return byt(LEDIG); // Inget skickades.
    }
  }
  function folj(paborjat: Paborjat, svar: () => Promise<Kommandoutfall>, omforsok = false): void {
    // Före anropet: ett andra tryck i samma ögonblick ser att det första är på väg.
    byt({ lage: 'skickar', tryck: paborjat.tryck, ...(omforsok && { osaker: true }) });
    // Klienten kastar bara innan något har skickats, för ett fel i koden. Knapparna får inte låsas av det.
    svar().then((utfall) => klart(paborjat, utfall), () => { if (!stoppad) neka('', null); });
  }

  return {
    get kommando() { return kommando; },
    skicka(tryck, avsikt) {
      if (stoppad || kommando.lage !== 'ledig') return false;
      folj({ tryck, avsikt }, () => klient.skicka(avsikt));
      return true;
    },
    forsokIgen() {
      if (stoppad || kommando.lage !== 'osakert' || !osakert) return;
      folj(osakert, () => klient.forsokIgen(), true);
    },
    glomNejet() {
      if (!stoppad && kommando.lage === 'ledig' && kommando.nej) byt(LEDIG);
    },
    nyttLage(lage) {
      if (stoppad) return;
      senaste = lage;
      ikapp();
      // Ett nej med en väg ut ligger kvar till nästa tryck: det slutar inte gälla för att bordet går vidare.
      if (kommando.lage === 'ledig' && kommando.nej?.vag === null && nejetsSkede !== skedet(lage)) byt(LEDIG);
    },
    stoppa() {
      stoppad = true;
      klient.stoppa();
    },
  };
}
