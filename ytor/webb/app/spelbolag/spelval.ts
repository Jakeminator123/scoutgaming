// Valen i Nytt spel och Ändra spel, och händelserna bakom Publicera och Spara, utan React. Formuläret ger samma nej som
// servern, och servern avgör.
import { arSpeladress } from '@scout/grund-publicering/adress';
import type { LobbySpel } from '@scout/grund-publicering/lobbyform';
import { type Gransniva, spelgranser, type Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { roomLimitProfiles } from '@scout/spel-blackjack/kontrakt/gransnivaer';
import { antal } from '@scout/visning-utseende/belopp';
import { felmening } from '../../delar/felmening.ts';
import { ettITaget, skicka, type Utfall } from '../../delar/skicka.ts';
import { publiceringsfel } from '../../texter/fel/publicering.ts';
import { andra } from '../../texter/spelbolag/andra.ts';
import { nytt as ord } from '../../texter/spelbolag/nytt.ts';
import type { Dealerrad, Forval, Kvarval, Valen } from './[bolag]/nytt/nytt.ts';
import { EGET, sparatAdress, utlagtAdress } from './bolagsval.ts';
import type { Forsoksminne } from './forsoksminne.ts';
import type { NyttSpel, Spelandring } from './publicera.ts';

/** scen är dealerns scen, och bakgrund och bord är id:n ur valen, eller EGET. */
export type Spelval = { scen: string; bakgrund: string; bord: string; namn: string; sprak: Sprak; grans: Gransniva };
/**
 * last: ett svar kom inte fram, så spelet kan finnas och ändringen kan vara sparad. Då går inget att ändra förrän det är avgjort.
 * I Ändra spel är det också så när någon annan hann före.
 */
export type Forsokslage = { laddar: boolean; last: boolean; brist: boolean; fel: Extract<Utfall<never>, { ok: false }> | null };
export type Spelforsok = { publicera(p: { bolag: string; val: Spelval; valen: Valen }): Promise<void> };

/** Stegen i formuläret, i ordning. Bakgrunden väljs i samma steg som bordet. */
export const STEGEN = ['dealer', 'bord', 'namn', 'grans'] as const;
export type Steg = (typeof STEGEN)[number];

export const REDO: Forsokslage = { laddar: false, last: false, brist: false, fel: null };

/** Meningarna till ett nej i Nytt spel och i Ändra spel. lagring är också ett oklart svar. */
export const nyttfel = felmening({ ...publiceringsfel, ...ord.fel, okant: ord.oklart, lagring: ord.oklart });
export const andringsfel = felmening({ ...publiceringsfel, ...andra.fel, okant: andra.oklart, lagring: andra.oklart });

/** Steget med det som ska rättas. null: felet hör inte till något av fälten, och då står man kvar. */
export function stegetAttRatta({ brist, fel }: Forsokslage): Steg | null {
  if (brist) return 'namn';
  return fel && OM_DEALERN.has(fel.kod) ? 'dealer' : null;
}

/** Nivåerna med spelets egna namn och tal, i hela kronor. */
export const NIVAER = roomLimitProfiles().map(({ id, label, min, max }) => ({ varde: id, namn: label, rad: ord.grans.franTill(antal(min), antal(max)) }));

export function forvalt(valen: Valen, { scen, sprak, grans }: Forval): Spelval {
  const { bakgrund, bord, spelnamn: namn } = dealern(valen, scen);
  return { scen, bakgrund, bord, namn, sprak, grans };
}

/** Bakgrund, bord och namn följer dealern tills de är ändrade. Ett tomt namn är inget eget namn. I Ändra spel har dealern inget namn att ge. */
export function bytDealer(val: Spelval, till: Dealerrad, valen: Valen): Spelval {
  const fran = dealern(valen, val.scen);
  const folj = (falt: 'bakgrund' | 'bord') => (val[falt] === egetHos(fran, falt, valen) ? egetHos(till, falt, valen) : val[falt]);
  const bord = folj('bord');
  // Ett bord som inte visas för den nya dealern får inte vara valt utan att det syns.
  const doljs = valen.bord.some((ett) => ett.bord.id === bord) && !borden({ ...val, scen: till.scen }, valen).some((ett) => ett.bord.id === bord);
  return {
    ...val,
    scen: till.scen,
    bakgrund: folj('bakgrund'),
    bord: doljs ? egetHos(till, 'bord', valen) : bord,
    namn: ['', fran.spelnamn].includes(val.namn.trim()) ? till.spelnamn : val.namn,
  };
}

/** Borden att välja bland. Är bordet bytt visas bara de som passar spelets dealer, medan den är vald. */
export function borden({ scen }: Spelval, { bord, bytt }: Valen): Valen['bord'] {
  return bytt?.scen === scen ? bord.filter((ett) => ett.bord.form === bytt.form) : bord;
}

/**
 * Om raden om det sparade bordet stämmer: med en annan dealer släpps det när spelet sparas, och en dealer som måste bytas går inte
 * att behålla.
 */
export const egetBordSparat = ({ scen }: Spelval, valen: Valen): boolean =>
  valen.bytt?.scen === scen && dealern(valen, scen).kvar !== 'maste_bytas';

/** Bordet bakom Dealerns egen, när sidan vet vilket det är. Rutan visar det, så att det syns vilket av borden med namn som är samma. */
export const dealernsBord = ({ scen }: Spelval, valen: Valen): Valen['bord'][number] | undefined => {
  const { bord } = dealern(valen, scen);
  return valen.bord.find((ett) => ett.bord.id === bord);
};

/** Om något skulle gå förlorat. */
export const andrat = (val: Spelval, forst: Spelval): boolean =>
  (Object.keys(forst) as (keyof Spelval)[]).some((falt) => val[falt].trim() !== forst[falt].trim());

/**
 * Det som bara spelet har kvar, först i raderna. Dealerns egen är okänd bara för dealern som spelet har, så den står bara vid den,
 * och vid en dealer vars egen är den som spelet har sparat som ett eget val.
 */
export function kvarvalen({ scen }: Spelval, valen: Valen): NonNullable<Valen['kvar']> {
  const rad = dealern(valen, scen);
  const raderna = (falt: 'bakgrund' | 'bord', kvar: readonly Kvarval[] = []): readonly Kvarval[] => [
    ...kvar.filter(({ id }) => id !== EGET || rad[falt] === EGET),
    ...(rad[falt] === valen.sparat?.[falt] ? [{ id: EGET, slag: 'eget' } as const] : []),
  ];
  return { bakgrunder: raderna('bakgrund', valen.kvar?.bakgrunder), bord: raderna('bord', valen.kvar?.bord) };
}

/** Det som skickas. Scenens egen bakgrund och eget bord skickas som null, och då följer spelet scenen. */
export const kropp = (val: Spelval, valen: Valen, nyckel: string): NyttSpel => ({ nyckel, ...innehall(val, valen) });

/** Allt skickas, också det som är orört, och då som det är sparat. revision är den som sidan läste, och servern avgör vad som är nytt. */
export const andringskropp = (val: Spelval, valen: Valen, revision: number): Spelandring => ({ revision, ...innehall(val, valen) });

/** Det som lobbyn säger om ett spelbord. */
export type Lobbyns = Pick<LobbySpel, 'namn' | 'sprak' | 'valuta' | 'minMinor' | 'maxMinor'>;

/** Raden som spelaren får se. */
export function lobbyraden({ namn, sprak, grans }: Spelval, valuta: string): Lobbyns {
  const { minMinor, maxMinor } = spelgranser(grans);
  return { namn: namn.trim() || ord.lobbyn.utanNamn, sprak, valuta, minMinor, maxMinor };
}

/** Bilden på raden, och meningen om den. Lobbyn visar alltid scenens egen bild, också när bolaget har valt annat, och då säger raden det. */
export function kortbild(val: Spelval, valen: Valen): { bild: string | null; rad: string } {
  const dealer = dealern(valen, val.scen);
  const { rad, medBild, egnaVal } = ord.lobbyn;
  if (dealer.bild === null) return { bild: null, rad };
  const egna = (['bakgrund', 'bord'] as const).every((falt) => [EGET, dealer[falt]].includes(val[falt]));
  return { bild: dealer.bild, rad: egna ? medBild : egnaVal };
}

/**
 * Skapas en gång per sida. visa ritar läget, och ga öppnar Era spel med beskedet om spelet. minne har det som skickades tills
 * utfallet är känt, så att samma val efter en omladdning är samma försök.
 */
export function skapaSpelforsok({ visa, ga, minne, hamta }: {
  visa(lage: Forsokslage): void; ga(vag: string): void; minne: Forsoksminne; hamta?: typeof fetch;
}): Spelforsok {
  let inne = false;
  /** Det som skickades när svaret var oklart. Nästa försök skickar exakt det igen, så att det aldrig blir två spel. */
  let oklar: NyttSpel | null = null;

  const publicera = ettITaget(async ({ bolag, val, valen }: { bolag: string; val: Spelval; valen: Valen }) => {
    if (inne) return;
    if (harNamnbrist(val.namn)) return visa({ ...REDO, brist: true });

    const nytt = kropp(val, valen, crypto.randomUUID());
    const forra = oklar ?? minne.hitta(nytt);
    const begaran = forra ?? nytt;
    // Före anropet: sidan kan laddas om innan svaret har kommit.
    minne.minns(begaran);
    visa({ ...REDO, laddar: true, last: forra !== null });
    const utfall = await skicka(`/api/spelbolag/${bolag}/spel`, begaran, lasAdress, { hamta });
    if (utfall.ok) {
      // Knappen fortsätter ladda tills webbläsaren har bytt sida.
      inne = true;
      minne.glom(begaran);
      ga(utlagtAdress(bolag, utfall.data));
      return;
    }
    const { kod } = utfall;
    // lagring är också oklart: anslutningen kan ha brutits efter att spelet sparades.
    const oklart = kod === 'okant' || kod === 'lagring' || (forra !== null && !AVGJORT.has(kod));
    oklar = oklart ? begaran : null;
    if (!oklart) minne.glom(begaran);
    visa({ ...REDO, last: oklar !== null, fel: utfall });
  });
  return { publicera };
}

/** Skapas en gång per sida. Efter ett oklart svar, och när någon annan hann före, skickas inget mer: sidan måste läsas in igen. */
export function skapaAndringsforsok({ spel, revision, visa, ga, hamta }: {
  spel: string; revision: number; visa(lage: Forsokslage): void; ga(vag: string): void; hamta?: typeof fetch;
}): Spelforsok {
  let klar = false;
  const publicera = ettITaget(async ({ bolag, val, valen }: { bolag: string; val: Spelval; valen: Valen }) => {
    if (klar) return;
    if (harNamnbrist(val.namn)) return visa({ ...REDO, brist: true });

    visa({ ...REDO, laddar: true });
    const utfall = await skicka(`/api/spelbolag/${bolag}/spel/${spel}`, andringskropp(val, valen, revision), lasAdress, { hamta });
    klar = utfall.ok || LAS_IN.has(utfall.kod);
    // Efter ett ja fortsätter knappen ladda tills webbläsaren har bytt sida.
    if (utfall.ok) ga(sparatAdress(bolag, utfall.data));
    else visa({ ...REDO, last: klar, fel: utfall });
  });
  return { publicera };
}

// Inre -----------------------------------------------------------------------------------------------------------

/**
 * Svaren som servern ger först när den har letat efter nyckeln, eller för en begäran som aldrig godtas. Då finns inget spel, eller
 * så har det fått ett annat namn sedan dess (nyckel_anvand).
 */
const AVGJORT: ReadonlySet<string> = new Set(['scen_ej_tilldelad', 'scen_ej_godkand', 'ogiltigt', 'borttaget', 'nyckel_anvand']);

/** Svaren som gör att Ändra spel inte längre vet vad spelet har. Ändringen kan vara sparad, eller så är sidans revision gammal. */
const LAS_IN: ReadonlySet<string> = new Set(['okant', 'lagring', 'inaktuell']);

/** Svaren om det som är valt. Bakgrund och bord följer dealern, så valet börjar om där. */
const OM_DEALERN: ReadonlySet<string> = new Set(['scen_ej_tilldelad', 'scen_ej_godkand', 'radering_paus']);

/** Samma tecken och längd som grund/publicering nekar. */
const FORBJUDET = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}]/u;
const LANGSTA_NAMN = 100;

/** Formuläret frågar före nästa steg, och försöket frågar innan något skickas. */
export function harNamnbrist(varde: string): boolean {
  const namn = varde.trim();
  return namn === '' || [...namn].length > LANGSTA_NAMN || FORBJUDET.test(namn);
}

function dealern({ dealers }: Valen, scen: string): Dealerrad {
  const rad = dealers.find((en) => en.scen === scen);
  if (!rad) throw new Error('Dealern finns inte bland valen.');
  return rad;
}

function innehall({ namn, sprak, grans, ...val }: Spelval, valen: Valen): Omit<NyttSpel, 'nyckel'> {
  const rad = dealern(valen, val.scen);
  const valt = (falt: 'bakgrund' | 'bord') => ([EGET, egetHos(rad, falt, valen)].includes(val[falt]) ? null : val[falt]);
  return { namn: namn.trim(), sprak, grans, scen: rad.scen, version: rad.version, bakgrund: valt('bakgrund'), bord: valt('bord') };
}

/**
 * Det som betyder dealerns egen i valet. Har spelet sparat samma id som ett eget val betyder id:t det valet, och bara EGET är
 * dealerns egen. Annars hade ett nytt namn släppt valet, och spelet hade bytt när scenen gör det.
 */
const egetHos = (rad: Dealerrad, falt: 'bakgrund' | 'bord', { sparat }: Valen): string => (rad[falt] === sparat?.[falt] ? EGET : rad[falt]);

/** Ett ja har spelets adress och inget mer. Allt annat är ett oklart svar. */
const lasAdress = (ra: unknown): string | null =>
  typeof ra === 'object' && ra !== null && 'adress' in ra && typeof ra.adress === 'string' && arSpeladress(ra.adress) && Object.keys(ra).length === 1 ? ra.adress : null;
