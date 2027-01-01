// Försöket bakom Förval, Variant, Välj bort, Ångra, Godkänn och Underkänn, utan React.
//
// Servern är facit. Här står aldrig vad ett val blev, bara hur det gick med försöket: sidan läser om efter varje svar och visar det
// som är sparat. Därför kan ett val som inte gick att spara aldrig stå kvar som om det gjorde det. Kom inget svar fram går sidan inte
// heller att läsa om, och då säger meningen att raden kan vara gammal.
import type { Andrad, Besked, Klippval, Valrad } from '@scout/innehall-rorelsescheman/format';
import type { Granskningsbegaran, Klipprad, Klippvalsbegaran } from '../klippvalsrutter.ts';
import { arObjekt, posta, type Postsvar } from './posta.ts';

/** `nytt-med` är ett ogranskat klipp som ändå står i dealerns lista. */
export type Klipplage = Klippval | 'nytt' | 'nytt-med' | 'underkant' | 'inte-valt';

/** Det som gäller för klippet nu. En dockas rörelse som är bortvald går att välja igen, men ett underkänt filmklipp måste godkännas först. */
export function klipplaget({ klipp, granskning, val, listans, valt }: Klipprad): Klipplage {
  if (granskning === 'ny') return listans !== null && val !== 'bortvald' ? 'nytt-med' : 'nytt';
  if (granskning === 'underkand' && klipp.slag === 'film') return 'underkant';
  return valt ? val : 'inte-valt';
}

/** Går klippet att välja? Ett nytt och ett underkänt måste godkännas först. */
export const farValjas = (rad: Klipprad): boolean => !['nytt', 'nytt-med', 'underkant'].includes(klipplaget(rad));

/** Ett godkänt filmklipp går att underkänna igen. En dockas rörelse har ingen egen granskning: där räcker Välj bort. */
export const farUnderkannas = ({ klipp, granskning }: Klipprad): boolean => klipp.slag === 'film' && granskning === 'godkand';

/**
 * Dockans egna klipp utan fil, när det är förval eller variant. Lägg ut stannar på det tills det är bortvalt. Ett av listans klipp
 * utan fil här kan vara färdigt ändå.
 */
export const arOfardigt = (rad: Klipprad): boolean =>
  rad.klipp.slag === 'rorelse' && rad.listans === null && rad.fil === null && ['forval', 'variant'].includes(klipplaget(rad));

/** krock: raden, eller kortets förval, har ändrats sedan den visades. oklart: servern svarade inte rätt. utan_svar: inget kom fram. I båda kan valet vara sparat. */
export type Valfel = 'krock' | 'borta' | 'raderas' | 'utloggad' | 'nekad' | 'oklart' | 'utan_svar' | 'gick_inte';
/** Det som hände sist. `halvvags`: Ångra tog tillbaka en del av valet och sedan stannade det. */
export type Valhandelse =
  | { readonly slag: 'angrat' }
  | { readonly slag: 'fel'; readonly fel: Valfel }
  | { readonly slag: 'halvvags'; readonly fel: Valfel }
  | { readonly slag: 'passar_inte'; readonly besked: readonly Besked[] };
/** Klippen är nycklar ur `klippnyckeln`. */
export type Forsokslage = {
  /** Klippet som servern svarar om just nu. */
  readonly pagar: string | null;
  readonly sist: { readonly klipp: string; readonly hande: Valhandelse } | null;
  /** Klippet vars val går att ångra. */
  readonly angras: string | null;
};
export type Klippforsok = ReturnType<typeof skapaKlippforsok>;

export const VILAR: Forsokslage = { pagar: null, sist: null, angras: null };
const TID = 20_000;
const FEL_FOR_KOD: Readonly<Record<string, Valfel>> = {
  inaktuell: 'krock', saknas: 'borta', person_raderas: 'raderas', raderad: 'raderas', ej_inloggad: 'utloggad', nekad: 'nekad',
};

/** Skärmen visar inget förval på kortet. Har det fått ett blir svaret en krock. */
const UTAN_FORVAL = { visatForval: null } as const;
const INAKTUELL = { ok: false, kod: 'inaktuell', tappat: false } as const;

export const klippnyckeln = ({ klipp }: Pick<Klipprad, 'klipp'>): string =>
  (klipp.slag === 'film' ? `film ${klipp.id}` : `rorelse ${klipp.id} ${klipp.version}`);

/**
 * En begäran per ändrad rad, i svarets ordning. Revisionen är den som raden fick, så en rad som någon annan har ändrat sedan dess
 * skrivs inte över. Ett annat klipp som har blivit förval sedan dess syns inte i revisionen. Därför säger raden som blir förval igen
 * att kortet inte har något. `visad` är raden som den var före trycket.
 *
 * Null när klippet inte hade något val förut: servern kan inte göra det nytt igen, bara bortvalt. De tre valen på raden räcker då.
 */
function tillbaka(dealerId: string, andrade: readonly Andrad<Valrad>[], visad: Klipprad): readonly Klippvalsbegaran[] | null {
  if (!visad.valt && andrade.some(({ fore }) => !fore)) return null;
  return andrade.map(({ fore, efter: { klipp, revision } }): Klippvalsbegaran => {
    // Fanns raden inte förut är valet som gällde inte alltid listans: har dealern ett eget förval på kortet är listans variant.
    const val = fore ? fore.val : visad.val;
    const raden = { slag: 'val', dealerId, klipp, revision, val, ...(val === 'forval' && UTAN_FORVAL) } as const;
    if (!fore) return raden;
    const { hurOfta, slutord, styrs, beskrivning, stamning } = fore;
    return { ...raden, hurOfta, slutord, styrs, beskrivning, stamning };
  });
}

/**
 * Försöken för en dealers klipp. `valj`, `granska` och `angra` svarar sant när servern har svarat: då ska sidan läsas om, hur det än
 * gick. Utan svar är nätet borta, och en omläsning hade bytt sidan mot webbläsarens felsida. Ett andra tryck medan svaret väntas,
 * och ett val som redan gäller, skickar inget.
 */
export function skapaKlippforsok(dealerId: string, { hamta = fetch }: { hamta?: typeof fetch } = {}) {
  let lage = VILAR;
  /** Det som är kvar att ta tillbaka av det senaste valet. `tappat`: den första begäran är skickad en gång, men svaret kom inte. */
  let kvar: { readonly klipp: string; readonly begaran: readonly Klippvalsbegaran[]; readonly tappat?: true } | null = null;
  const lyssnare = new Set<() => void>();
  const byt = (nytt: Partial<Forsokslage>): void => {
    lage = { ...lage, ...nytt, angras: kvar?.klipp ?? null };
    for (const vid of lyssnare) vid();
  };

  let passade: readonly Besked[] = [];
  const spara = (begaran: Klippvalsbegaran): Promise<Postsvar<Valsvaret>> => {
    passade = [];
    return posta('/api/klippval', begaran, lasValsvar, {
      metod: 'PUT', tid: TID, hamta,
      nej: (_status, kropp) => {
        if (arObjekt(kropp) && Array.isArray(kropp.besked)) passade = kropp.besked.filter((ett): ett is Besked => typeof ett === 'string');
      },
    });
  };
  const handelsen = (svar: Extract<Postsvar<unknown>, { ok: false }>): Valhandelse =>
    (svar.kod === 'passar_inte' ? { slag: 'passar_inte', besked: passade } : { slag: 'fel', fel: felet(svar) });

  /** Ett försök i taget. `gor` lämnar det som hände, eller null när raden själv säger allt. */
  const ettForsok = async (klipp: string, gor: () => Promise<Valhandelse | null>): Promise<boolean> => {
    if (lage.pagar !== null) return false;
    byt({ pagar: klipp, sist: null });
    const hande = await gor();
    byt({ pagar: null, sist: hande && { klipp, hande } });
    return !(hande && 'fel' in hande && hande.fel === 'utan_svar');
  };

  const valj = async (rad: Klipprad, val: Klippval, mer: Partial<typeof UTAN_FORVAL> = {}): Promise<boolean> => {
    if (rad.valt && rad.val === val) return false;
    const klipp = klippnyckeln(rad);
    return ettForsok(klipp, async () => {
      const svar = await spara({ slag: 'val', dealerId, klipp: rad.klipp, val, revision: rad.revision, ...mer });
      if (svar.ok) {
        if (svar.data.utfall === 'sparat') {
          const begaran = tillbaka(dealerId, svar.data.andrade, rad);
          kvar = begaran && { klipp, begaran };
        }
        return null;
      }
      // Passar klippet inte är inget ändrat, och det förra valet går fortfarande att ångra.
      if (svar.kod !== 'passar_inte') kvar = null;
      return handelsen(svar);
    });
  };

  return {
    lage: (): Forsokslage => lage,
    lyssna: (vid: () => void): (() => void) => {
      lyssnare.add(vid);
      return () => lyssnare.delete(vid);
    },
    valj: (rad: Klipprad, val: Klippval): Promise<boolean> => valj(rad, val),
    /**
     * Godkänn eller Underkänn. Ett filmklipp granskas för sig och får sitt val efteråt. En dockas rörelse har ingen egen granskning:
     * godkänd blir den förval på ett kort utan förval och annars variant, och underkänd blir den bortvald. `pa` är kortets klipp.
     * Har kortet fått ett förval sedan det visades är det en krock: Godkänn byter aldrig förval.
     */
    granska: async (rad: Klipprad, svar: Granskningsbegaran['svar'], pa: readonly Klipprad[]): Promise<boolean> => {
      const { klipp, granskning: sag } = rad;
      if (klipp.slag === 'rorelse') {
        if (svar === 'underkand') return valj(rad, 'bortvald');
        return pa.some((en) => en.val === 'forval') ? valj(rad, 'variant') : valj(rad, 'forval', UTAN_FORVAL);
      }
      if (sag === svar) return false;
      return ettForsok(klippnyckeln(rad), async () => {
        const fraga: Granskningsbegaran = { dealerId, sag, svar };
        const gick = await posta(
          `/api/klipp/${encodeURIComponent(klipp.id)}/granska`, fraga, (ra) => (arObjekt(ra) && ra.granskning === svar ? true : null), { tid: TID, hamta },
        );
        // Ångra gäller bara det senaste. En granskning ändras med den andra knappen: Underkänn på ett godkänt klipp ligger under Mer.
        kvar = null;
        return gick.ok ? null : handelsen(gick);
      });
    },
    /**
     * Tar tillbaka det senaste valet, en gång. Ett tappat svar får prövas igen: det som redan är tillbaka ändras inte av samma
     * begäran, och då är `oforandrat` ångrat. Annars har någon annan ändrat raden sedan valet, och det är en krock.
     */
    angra: async (): Promise<boolean> => {
      const val = kvar;
      if (!val) return false;
      return ettForsok(val.klipp, async () => {
        for (const [nr, begaran] of val.begaran.entries()) {
          const kom = await spara(begaran);
          const svar = kom.ok && kom.data.utfall === 'oforandrat' && !(nr === 0 && val.tappat) ? INAKTUELL : kom;
          if (svar.ok) continue;
          kvar = svar.tappat ? { ...val, begaran: val.begaran.slice(nr), tappat: true } : null;
          return nr === 0 ? handelsen(svar) : { slag: 'halvvags', fel: felet(svar) };
        }
        kvar = null;
        return { slag: 'angrat' };
      });
    },
  };
}

const iFliken = new Map<string, Klippforsok>();
/**
 * Ett försök per dealer i fliken, så att Ångra och spärren mot ett andra tryck gäller också när en annan ruta öppnas eller steget
 * byts. Servern har ingen flik: där får varje ritning ett eget.
 */
export function klippforsokFor(dealerId: string): Klippforsok {
  if (typeof window === 'undefined') return skapaKlippforsok(dealerId);
  const redan = iFliken.get(dealerId);
  if (redan) return redan;
  const nytt = skapaKlippforsok(dealerId);
  iFliken.set(dealerId, nytt);
  return nytt;
}

function felet({ kod, tappat }: Extract<Postsvar<unknown>, { ok: false }>): Valfel {
  if (kod === null) return 'utan_svar';
  if (tappat) return 'oklart';
  return Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte';
}

type Valsvaret = { readonly utfall: 'sparat' | 'oforandrat'; readonly andrade: readonly Andrad<Valrad>[] };
const arRad = (ra: unknown): boolean => arObjekt(ra) && arObjekt(ra.klipp) && typeof ra.val === 'string' && Number.isSafeInteger(ra.revision);
/** Bara ett svar med raderna är ett ja. Allt annat räknas som tappat. */
function lasValsvar(ra: unknown): Valsvaret | null {
  if (!arObjekt(ra) || (ra.utfall !== 'sparat' && ra.utfall !== 'oforandrat') || !Array.isArray(ra.andrade) || ra.andrade.length === 0) return null;
  return ra.andrade.every((en) => arObjekt(en) && (en.fore === null || arRad(en.fore)) && arRad(en.efter)) ? (ra as Valsvaret) : null;
}
