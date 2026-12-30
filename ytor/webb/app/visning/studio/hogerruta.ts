import { studio } from '../../../texter/visning/studio.ts';
import type { Klippkort } from './karta.ts';

// Reglerna för kartans högerruta. Rena funktioner: läget går in och ett nytt läge kommer ut.
export type Klipplage = 'gors' | 'stannade' | 'nytt' | 'godkant' | 'passar-inte' | 'vantar';
export type Val = 'forval' | 'variant' | 'bort';
export type Vag = 'gor-klar' | 'rakna-fram' | 'ladda-upp' | 'filma-dockan';
/**
 * andel är hur långt det har kommit, 0 till 1. spel är namnen på spelen som använder klippet.
 * rad är vad som skiljer en variant. fore är läget före Gör om och Försök igen, som Avbryt ger tillbaka.
 */
export type Klipp = {
  id: string;
  namn: string;
  rad: string | null;
  lage: Klipplage;
  val: Val;
  vag: Vag;
  andel: number;
  sekunder: number;
  spel: readonly string[];
  fore: { lage: Klipplage; andel: number } | null;
};
export type Direktiv = {
  text: string;
  stamning: 'lugn' | 'glad' | 'spand' | null;
  ofta: 'sallan' | 'ibland' | 'ofta';
  lugn: boolean;
  styras: boolean;
  slutord: string;
};
/** vagar är bara de sätt som ger ett klipp, med det bästa först. Med gor-klar finns rörelsen redan. */
export type Kort = Klippkort & { id: string; vagar: readonly Vag[]; klipp: readonly Klipp[]; direktiv: Direktiv };
export type Ruta = 'kortet' | 'direktiv' | 'bestall' | 'variant' | 'flytta';
/**
 * utkast är direktivet medan man skriver, null när inget är ändrat.
 * innan är korten före det senaste som går att ångra, och pa är kortet där Ångra visas. Är den null finns inget att ångra.
 */
export type Kartlage = {
  kort: readonly Kort[];
  valt: string;
  klipp: string | null;
  ruta: Ruta;
  nej: Nej | null;
  utkast: Direktiv | null;
  innan: { kort: readonly Kort[]; pa: string } | null;
};
export type Knapp =
  | 'gor-klar'
  | 'bestall'
  | 'avbryt'
  | 'forsok-igen'
  | 'ta-bort'
  | 'godkann'
  | 'underkann'
  | 'gor-om'
  | 'bestall-variant'
  | 'justera'
  | 'flytta'
  | 'radera'
  | 'dra-tillbaka'
  | 'flytta-over';
export type Nej = 'borjar' | 'slutar' | 'slag';
/** Gör klar är en beställning med vägen gor-klar. Dra tillbaka är radera på ett klipp som används. */
export type Karthandelse =
  | { gor: 'valj-kort'; kort: string }
  | { gor: 'valj-klipp'; klipp: string }
  | { gor: 'oppna'; ruta: Ruta }
  | { gor: 'val'; val: Val }
  | { gor: 'utkast' | 'direktiv'; direktiv: Direktiv }
  | { gor: 'bestall'; vag: Vag; skilja?: string }
  | { gor: 'flytta'; till: string }
  | { gor: 'godkann' | 'underkann' | 'gor-om' | 'avbryt' | 'forsok-igen' | 'ta-bort' | 'flytta-over' | 'radera' | 'angra' | 'tick' };

/** Så stor del av ett förlopp som görs mellan två tick. Med TICK_MS i minne.tsx blir det fyra sekunder. */
const PER_TICK = 0.05;

const spelas = (klipp: Klipp) => klipp.lage === 'godkant' && klipp.val !== 'bort';
const forvalet = (kort: Kort) => kort.klipp.find((ett) => spelas(ett) && ett.val === 'forval');

/** Räknar om kortet ur dess klipp: högst ett förval, och aldrig noll när det finns en godkänd variant. onskat blir förval om det går att spela. */
export function raknaOm(kort: Kort, onskat?: string): Kort {
  const spelade = kort.klipp.filter(spelas);
  const forval = spelade.find(({ id }) => id === onskat) ?? spelade.find(({ val }) => val === 'forval') ?? spelade[0];
  return {
    ...kort,
    klipp: kort.klipp.map((ett) => (spelas(ett) ? { ...ett, val: ett === forval ? 'forval' : 'variant' } : ett)),
    finns: forval !== undefined,
    varianter: Math.max(0, spelade.length - 1),
  };
}

/** Om valet av när klippet spelas visas. Ett ensamt klipp som spelas har inget att välja, men ett bortvalt går alltid att välja tillbaka. */
export const kanValja = (kort: Kort, klipp: Klipp | null): klipp is Klipp =>
  klipp?.lage === 'godkant' && (klipp.val === 'bort' || kort.klipp.some((ett) => ett !== klipp && spelas(ett)));

const lika = (a: Direktiv, b: Direktiv) => (Object.keys(a) as (keyof Direktiv)[]).every((falt) => a[falt] === b[falt]);

/** Om Ångra visas: bara på kortet där ändringen gjordes. */
export const kanAngra = ({ innan, valt: id }: Kartlage): boolean => innan?.pa === id;

/** Klippet som visas när man trycker på ett kort: förvalet, annars det första. */
export const forstaKlipp = (kort: Kort): string | null => (forvalet(kort) ?? kort.klipp[0])?.id ?? null;

/** Kortet och klippet som högerrutan visar. */
export function valt({ kort, valt: id, klipp }: Kartlage): { kort: Kort; klipp: Klipp | null } {
  const det = kort.find((ett) => ett.id === id) ?? kort[0];
  if (!det) throw new Error('kartan har inga kort');
  return { kort: det, klipp: det.klipp.find((ett) => ett.id === klipp) ?? null };
}

/** Vägarna i Beställ och Beställ variant. Gör klar har en egen knapp. */
export const bestallvagar = (kort: Kort): readonly Vag[] => kort.vagar.filter((vag) => vag !== 'gor-klar');

export function knappar(kort: Kort, klipp: Klipp | null): { fylld: Knapp | null; bredvid: Knapp | null; mer: readonly Knapp[] } {
  if (!klipp) return { fylld: kort.vagar.includes('gor-klar') ? 'gor-klar' : kort.vagar.length > 0 ? 'bestall' : null, bredvid: null, mer: [] };
  const bort: Knapp = klipp.spel.length > 0 ? 'dra-tillbaka' : 'radera';
  switch (klipp.lage) {
    case 'gors':
      return { fylld: null, bredvid: 'avbryt', mer: [] };
    case 'stannade':
      return { fylld: 'forsok-igen', bredvid: 'ta-bort', mer: [] };
    case 'nytt':
      return { fylld: 'godkann', bredvid: 'underkann', mer: ['gor-om'] };
    case 'godkant':
      return { fylld: null, bredvid: null, mer: ['bestall-variant', 'justera', 'flytta', bort] };
    case 'passar-inte':
      return { fylld: 'flytta-over', bredvid: null, mer: [bort] };
    case 'vantar':
      return { fylld: null, bredvid: null, mer: [] };
  }
}

/** Det som händer om klippet raderas eller dras tillbaka. nyttForval är namnet på klippet som tar över, blirHal att inget gör det. */
export function foljder(kort: Kort, klipp: Klipp): { spel: readonly string[]; nyttForval: string | null; blirHal: boolean } {
  const varForval = spelas(klipp) && klipp.val === 'forval';
  const efter = raknaOm({ ...kort, klipp: kort.klipp.filter(({ id }) => id !== klipp.id) });
  const nytt = forvalet(efter);
  return { spel: klipp.spel, nyttForval: varForval ? (nytt?.namn ?? null) : null, blirHal: varForval && !nytt };
}

/** Varför ett klipp från det ena kortet inte passar på det andra. Null när det passar. */
export function passar(fran: Kort, till: Kort): Nej | null {
  if (fran.fran !== till.fran) return 'borjar';
  if (fran.till !== till.till) return 'slutar';
  return fran.stadium === till.stadium && fran.plats === till.plats ? null : 'slag';
}

/** Slutordet är små bokstäver a–z, siffror och bindestreck. */
export const rattSlutord = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');

function ledigtNamn(klipp: readonly Klipp[]): string {
  for (let nr = 1; ; nr += 1) {
    const namn = studio.karta.klippnamn(nr);
    if (!klipp.some((ett) => ett.namn === namn)) return namn;
  }
}

function nyttId(kort: readonly Kort[]): string {
  const nummer = kort.flatMap((ett) => ett.klipp).map(({ id }) => Number(/^klipp-(\d+)$/.exec(id)?.[1] ?? 0));
  return `klipp-${Math.max(0, ...nummer) + 1}`;
}

const bytKort = (alla: readonly Kort[], nytt: Kort) => alla.map((ett) => (ett.id === nytt.id ? nytt : ett));

/** Valen, direktiven och platserna som de var innan. Det som har hänt med klippen under tiden står kvar. */
function angra(lage: Kartlage): Kartlage {
  if (!lage.innan || !kanAngra(lage)) return lage;
  const nu = new Map(lage.kort.flatMap((ett) => ett.klipp).map((klipp) => [klipp.id, klipp]));
  const kort = lage.innan.kort.map((ett) =>
    raknaOm({
      ...ett,
      klipp: ett.klipp.flatMap((forr) => {
        const klipp = nu.get(forr.id);
        return klipp ? [{ ...klipp, val: forr.val, namn: forr.namn }] : [];
      }),
    }),
  );
  const hem = kort.find((ett) => ett.klipp.some(({ id }) => id === lage.klipp));
  return { ...lage, kort, valt: hem?.id ?? lage.valt, ruta: 'kortet', nej: null, utkast: null, innan: null };
}

function tick(lage: Kartlage): Kartlage {
  if (!arbetar(lage)) return lage;
  const vidare = (klipp: Klipp): Klipp => {
    if (klipp.lage !== 'gors') return klipp;
    const andel = Math.min(1, Math.round((klipp.andel + PER_TICK) * 100) / 100);
    // Ett färdigt klipp ska alltid granskas. Det blir aldrig godkänt av sig självt.
    return andel === 1 ? { ...klipp, andel, lage: 'nytt', fore: null } : { ...klipp, andel };
  };
  return { ...lage, kort: lage.kort.map((ett) => (ett.klipp.some((klipp) => klipp.lage === 'gors') ? { ...ett, klipp: ett.klipp.map(vidare) } : ett)) };
}

/** Sant medan något klipp görs. Då behövs tick. */
export const arbetar = ({ kort }: Kartlage): boolean => kort.some((ett) => ett.klipp.some(({ lage }) => lage === 'gors'));

/** En händelse som inte går i läget ger samma läge tillbaka. */
export function stegaKarta(lage: Kartlage, handelse: Karthandelse): Kartlage {
  const { kort, klipp } = valt(lage);
  /** Sparar kortet och går tillbaka till det. Med angras går det att ångra. */
  const spara = (nytt: Kort, visa: string | null, angras = false): Kartlage => ({
    ...lage,
    kort: bytKort(lage.kort, nytt),
    klipp: visa,
    ruta: 'kortet',
    nej: null,
    utkast: null,
    innan: angras ? { kort: lage.kort, pa: kort.id } : null,
  });
  const andra = (andring: Partial<Klipp>, onskat?: string) =>
    spara(raknaOm({ ...kort, klipp: kort.klipp.map((ett) => (ett === klipp ? { ...ett, ...andring } : ett)) }, onskat), klipp?.id ?? null);
  const taBort = () => {
    const kvar = raknaOm({ ...kort, klipp: kort.klipp.filter((ett) => ett !== klipp) });
    return spara(kvar, forstaKlipp(kvar));
  };
  const gorIgen = (ett: Klipp) => andra({ lage: 'gors', andel: 0, fore: { lage: ett.lage, andel: ett.andel } });
  /** Byter kort eller klipp. Ett direktiv som inte är sparat sparas först, så att ett tryck på kartan aldrig tappar det. */
  const ga = (hittat: Kort | undefined, klippet: (nu: Kort) => string | null): Kartlage => {
    if (!hittat) return lage;
    const sparat = lage.utkast ? stegaKarta(lage, { gor: 'direktiv', direktiv: lage.utkast }) : lage;
    return { ...sparat, valt: hittat.id, klipp: klippet(hittat), ruta: 'kortet', nej: null };
  };

  switch (handelse.gor) {
    case 'valj-kort':
      return ga(
        lage.kort.find(({ id }) => id === handelse.kort),
        forstaKlipp,
      );
    case 'valj-klipp':
      return ga(
        lage.kort.find((ett) => ett.klipp.some(({ id }) => id === handelse.klipp)),
        () => handelse.klipp,
      );
    case 'oppna':
      if (handelse.ruta === 'flytta' && klipp?.lage !== 'godkant') return lage;
      return { ...lage, ruta: handelse.ruta, nej: null, utkast: null };
    case 'val': {
      if (klipp?.lage !== 'godkant' || klipp.val === handelse.val) return lage;
      // Förvalet lämnar över till den första andra varianten. Finns ingen står det kvar som förval.
      const andras = kort.klipp.find((ett) => ett !== klipp && spelas(ett));
      const nytt = raknaOm(
        { ...kort, klipp: kort.klipp.map((ett) => (ett === klipp ? { ...ett, val: handelse.val } : ett)) },
        handelse.val === 'forval' ? klipp.id : klipp.val === 'forval' ? andras?.id : undefined,
      );
      if (nytt.klipp.find(({ id }) => id === klipp.id)?.val === klipp.val) return lage;
      return spara(nytt, klipp.id, true);
    }
    case 'utkast':
      return { ...lage, utkast: lika(handelse.direktiv, kort.direktiv) ? null : handelse.direktiv };
    case 'direktiv': {
      const direktiv = { ...handelse.direktiv, text: handelse.direktiv.text.trim(), slutord: rattSlutord(handelse.direktiv.slutord) };
      if (lika(direktiv, kort.direktiv)) return { ...lage, ruta: 'kortet', utkast: null };
      return spara({ ...kort, direktiv }, klipp?.id ?? null, true);
    }
    case 'bestall': {
      if (!kort.vagar.includes(handelse.vag)) return lage;
      const skilja = handelse.skilja?.trim();
      const nytt: Klipp = {
        id: nyttId(lage.kort),
        namn: ledigtNamn(kort.klipp),
        rad: skilja && skilja !== kort.direktiv.text ? skilja : null,
        lage: 'gors',
        val: 'variant',
        vag: handelse.vag,
        andel: 0,
        sekunder: kort.klipp[0]?.sekunder ?? 2,
        spel: [],
        fore: null,
      };
      return spara({ ...kort, klipp: [...kort.klipp, nytt] }, nytt.id);
    }
    case 'flytta': {
      const till = lage.kort.find(({ id }) => id === handelse.till);
      if (!till || till === kort || klipp?.lage !== 'godkant') return lage;
      const nej = passar(kort, till);
      if (nej) return { ...lage, nej };
      const flyttat: Klipp = { ...klipp, val: 'variant', namn: till.klipp.some(({ namn }) => namn === klipp.namn) ? ledigtNamn(till.klipp) : klipp.namn };
      const kvar = raknaOm({ ...kort, klipp: kort.klipp.filter((ett) => ett !== klipp) });
      const framme = raknaOm({ ...till, klipp: [...till.klipp, flyttat] });
      return { kort: bytKort(bytKort(lage.kort, kvar), framme), valt: till.id, klipp: klipp.id, ruta: 'kortet', nej: null, utkast: null, innan: { kort: lage.kort, pa: till.id } };
    }
    case 'godkann':
      // Valet följer med från Flytta över valen: var klippet förval blir det förval igen.
      return klipp?.lage === 'nytt' ? andra({ lage: 'godkant' }, klipp.val === 'forval' ? klipp.id : undefined) : lage;
    case 'underkann':
      return klipp?.lage === 'nytt' ? taBort() : lage;
    case 'gor-om':
      return klipp?.lage === 'nytt' ? gorIgen(klipp) : lage;
    case 'avbryt':
      if (klipp?.lage !== 'gors') return lage;
      // Bara en ny beställning försvinner. Ett klipp som görs om blir som det var.
      return klipp.fore ? andra({ ...klipp.fore, fore: null }) : taBort();
    case 'forsok-igen':
      return klipp?.lage === 'stannade' ? gorIgen(klipp) : lage;
    case 'ta-bort':
      return klipp?.lage === 'stannade' ? taBort() : lage;
    case 'flytta-over':
      // Rörelsen är bytt, så klippet granskas som ett nytt. Bara valet är kvar.
      return klipp?.lage === 'passar-inte' ? andra({ lage: 'nytt' }) : lage;
    case 'radera':
      if (klipp?.lage !== 'godkant' && klipp?.lage !== 'passar-inte') return lage;
      return klipp.spel.length > 0 ? andra({ lage: 'vantar', val: 'bort' }) : taBort();
    case 'angra':
      return angra(lage);
    case 'tick':
      return tick(lage);
  }
}
