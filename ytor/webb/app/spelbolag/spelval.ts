// Valen i Nytt spel och händelsen bakom Publicera, utan React. Formuläret ger samma nej som servern, och servern avgör.
import { arSpeladress } from '@scout/grund-publicering/adress';
import { type Gransniva, spelgranser, type Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { roomLimitProfiles } from '@scout/spel-blackjack/kontrakt/gransnivaer';
import { antal } from '@scout/visning-utseende/belopp';
import { ettITaget, skicka, type Utfall } from '../../delar/skicka.ts';
import type { Kortspel } from '../../delar/spelkort.tsx';
import { nytt as ord } from '../../texter/spelbolag/nytt.ts';
import type { Dealerrad, Forval, Valen } from './[bolag]/nytt/nytt.ts';
import { utlagtAdress } from './bolagsval.ts';
import type { NyttSpel } from './publicera.ts';

/** scen är dealerns scen, och bakgrund och bord är id:n ur valen. */
export type Spelval = { scen: string; bakgrund: string; bord: string; namn: string; sprak: Sprak; grans: Gransniva };
/** last: ett svar kom inte fram, så spelet kan finnas. Då går inget att ändra förrän det är avgjort. */
export type Forsokslage = { laddar: boolean; last: boolean; brist: boolean; fel: Extract<Utfall<never>, { ok: false }> | null };
export type Spelforsok = { publicera(p: { bolag: string; val: Spelval; valen: Valen }): Promise<void> };

export const REDO: Forsokslage = { laddar: false, last: false, brist: false, fel: null };

/** Nivåerna med spelets egna namn och tal, i hela kronor. */
export const NIVAER = roomLimitProfiles().map(({ id, label, min, max }) => ({ varde: id, namn: label, rad: ord.grans.franTill(antal(min), antal(max)) }));

export function forvalt(valen: Valen, { scen, sprak, grans }: Forval): Spelval {
  const { bakgrund, bord, spelnamn: namn } = dealern(valen, scen);
  return { scen, bakgrund, bord, namn, sprak, grans };
}

/** Bakgrund, bord och namn följer dealern tills de är ändrade. Ett tomt namn är inget eget namn. */
export function bytDealer(val: Spelval, till: Dealerrad, valen: Valen): Spelval {
  const fran = dealern(valen, val.scen);
  return {
    ...val,
    scen: till.scen,
    bakgrund: val.bakgrund === fran.bakgrund ? till.bakgrund : val.bakgrund,
    bord: val.bord === fran.bord ? till.bord : val.bord,
    namn: ['', fran.spelnamn].includes(val.namn.trim()) ? till.spelnamn : val.namn,
  };
}

/** Om något skulle gå förlorat. */
export const andrat = (val: Spelval, forst: Spelval): boolean =>
  (Object.keys(forst) as (keyof Spelval)[]).some((falt) => val[falt].trim() !== forst[falt].trim());

/** Det som skickas. Scenens egen bakgrund och eget bord skickas som null, och då följer spelet scenen. */
export function kropp({ namn, sprak, grans, ...val }: Spelval, valen: Valen, nyckel: string): NyttSpel {
  const { scen, version, bakgrund, bord } = dealern(valen, val.scen);
  return {
    nyckel, namn: namn.trim(), sprak, grans, scen, version,
    bakgrund: val.bakgrund === bakgrund ? null : val.bakgrund,
    bord: val.bord === bord ? null : val.bord,
  };
}

/** Kortet som spelaren får se. Bildens ljus räknas ur adressen, som servern bildar av namnet på samma sätt. */
export function lobbykort({ namn, sprak, grans }: Spelval, valuta: string, ljusUr = namn): Kortspel {
  const { minMinor, maxMinor } = spelgranser(grans);
  const adress = ljusUr.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '')
    .slice(0, LANGSTA_ADRESS).replace(/-$/, '');
  return { namn: namn.trim() || ord.lobbyn.utanNamn, adress: arSpeladress(adress) ? adress : 'spel', sprak, valuta, minMinor, maxMinor };
}

/** Skapas en gång per sida. visa ritar läget, och ga öppnar Era spel med beskedet om spelet. */
export function skapaSpelforsok({ visa, ga, hamta }: { visa(lage: Forsokslage): void; ga(vag: string): void; hamta?: typeof fetch }): Spelforsok {
  let inne = false;
  /** Det som skickades när svaret var oklart. Nästa försök skickar exakt det igen, så att det aldrig blir två spel. */
  let oklar: NyttSpel | null = null;

  const publicera = ettITaget(async ({ bolag, val, valen }: { bolag: string; val: Spelval; valen: Valen }) => {
    if (inne) return;
    if (harNamnbrist(val.namn)) return visa({ ...REDO, brist: true });

    const begaran = oklar ?? kropp(val, valen, crypto.randomUUID());
    visa({ ...REDO, laddar: true, last: oklar !== null });
    const utfall = await skicka(`/api/spelbolag/${bolag}/spel`, begaran, lasAdress, { hamta });
    if (utfall.ok) {
      // Knappen fortsätter ladda tills webbläsaren har bytt sida.
      inne = true;
      ga(utlagtAdress(bolag, utfall.data));
      return;
    }
    const { kod } = utfall;
    // lagring är också oklart: anslutningen kan ha brutits efter att spelet sparades.
    if (kod === 'okant' || kod === 'lagring') oklar = begaran;
    else if (AVGJORT.has(kod)) oklar = null;
    visa({ ...REDO, last: oklar !== null, fel: utfall });
  });
  return { publicera };
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Svaren som servern ger först när den har letat efter nyckeln, eller för en begäran som aldrig godtas. Då finns inget spel. */
const AVGJORT: ReadonlySet<string> = new Set(['scen_ej_tilldelad', 'scen_ej_godkand', 'ogiltigt', 'borttaget']);

/** Samma tecken och längd som grund/publicering nekar. */
const FORBJUDET = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}]/u;
const LANGSTA_NAMN = 100;
const LANGSTA_ADRESS = 48;

function harNamnbrist(varde: string): boolean {
  const namn = varde.trim();
  return namn === '' || [...namn].length > LANGSTA_NAMN || FORBJUDET.test(namn);
}

function dealern({ dealers }: Valen, scen: string): Dealerrad {
  const rad = dealers.find((en) => en.scen === scen);
  if (!rad) throw new Error('Dealern finns inte bland valen.');
  return rad;
}

/** Ett ja har spelets adress och inget mer. Allt annat är ett oklart svar. */
const lasAdress = (ra: unknown): string | null =>
  typeof ra === 'object' && ra !== null && 'adress' in ra && typeof ra.adress === 'string' && arSpeladress(ra.adress) && Object.keys(ra).length === 1 ? ra.adress : null;
