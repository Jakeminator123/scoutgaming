// Teamet hos chefen och hos bolaget, utan React: raderna, det som får göras och skrivningarna. Rutterna prövar allt igen.
import type { Bolagsroll, Medlem } from '@scout/grund-bolag';
import { normaliseraEpost } from '@scout/grund-konton/regler';
import type { Ton } from '@scout/visning-utseende';
import { bolagsfel } from '../texter/fel/bolag.ts';
import { andra, bjudIn, oklart, team as ord, teamfel } from '../texter/team.ts';
import { skapaAndring } from './andring.ts';
import { felmening } from './felmening.ts';

export type Kan = 'avstang' | 'dra_tillbaka' | 'slapp_in';
/** roll och lage är orden som visas. kan är den enda knappen på raden, och null ger ingen. */
export type Teamrad = { konto: string; revision: number; namn: string; du: boolean; roll: string; lage: string; ton: Ton; kan: Kan | null };

/** Namnet som grund/konton ger ett inbjudet konto. Bredvid läget Aktiv hade det sett ut som ett fel. */
const NAMNLOS = 'Inbjuden';
const TON: Readonly<Record<Medlem['lage'], Ton>> = { active: 'godkant', invited: 'neutral', suspended: 'varning' };

/** jag är kontot som tittar. Namnet står också i frågan före en ändring, så två rader har aldrig samma namn för den som får ändra. */
export function teamrader(team: readonly Medlem[], jag: string): readonly Teamrad[] {
  const lika = Map.groupBy(team, namnet);
  return team.map((en) => ({
    konto: en.kontoId,
    revision: en.revision,
    namn: sarskilt(en, lika.get(namnet(en))!),
    du: en.kontoId === jag,
    roll: ord.roll[en.roll],
    lage: ord.lage[en.lage],
    ton: TON[en.lage],
    kan: knappen(en),
  }));
}

/** Den som saknar ett eget namn visas med sin maskerade adress. */
const namnet = ({ visningsnamn, epost }: Medlem): string => (visningsnamn === NAMNLOS ? (epost ?? ord.utanNamn) : visningsnamn);

const DATUM = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'Europe/Stockholm' });

/** lika är alla med samma namn, också en själv. Den som inte får veta mer om medlemmarna, läsaren, ser bara namnet. */
function sarskilt(en: Medlem, lika: readonly Medlem[]): string {
  const namn = namnet(en);
  if (lika.length === 1 || en.tillagd === null) return namn;
  const slutet = ({ kontoId }: Medlem, langd: number): string => kontoId.replaceAll('-', '').slice(-langd);
  let langd = 4;
  while (langd < 32 && lika.some((annan) => annan !== en && slutet(annan, langd) === slutet(en, langd))) langd += 1;
  return ord.sarskilt(namn, { epost: en.epost === namn ? null : en.epost, tillagd: DATUM.format(en.tillagd), nr: slutet(en, langd) });
}

/** Bara det som servern har lagt i far. Ordet roll där ger ingen knapp: den kommer i en senare leverans. */
function knappen({ lage, far }: Medlem): Kan | null {
  if (far.includes('slapp_in')) return 'slapp_in';
  if (!far.includes('avstang')) return null;
  return lage === 'invited' ? 'dra_tillbaka' : 'avstang';
}

/** Den första blir administratör, annars kan ingen i bolaget bjuda in. Den som är avstängd räknas inte. */
export const forvaldRoll = (team: readonly Medlem[]): Bolagsroll => (team.some(({ lage }) => lage !== 'suspended') ? 'member' : 'admin');

/** Hos bolaget saknas fältet roll helt, för där är det ett nej. */
type Mottagare = { epost: string; roll?: Bolagsroll };
/** Kroppen till rutten. igen är null för en ny inbjudan, och annars sidans sedd, ur inbjudan.ts. */
export type Teaminbjudan = Mottagare & { igen: number | null };

/** null: det är ingen e-postadress. roll är null hos bolaget. */
export function inbjudan(epost: string, roll: Bolagsroll | null): Teaminbjudan | null {
  const hel = normaliseraEpost(epost);
  return hel === null ? null : { epost: hel, igen: null, ...(roll === null ? {} : { roll }) };
}

export type Teamlage = {
  laddar: boolean;
  /** Det är oklart om ändringen sparades. Allt är låst tills sidan är läst igen. */
  last: boolean;
  besked: { ton: 'godkant' | 'varning' | 'fel'; text: string } | null;
  /** Den som knappen Skicka igen gäller. null: ingen knapp. */
  igen: Mottagare | null;
};
export const VILAR: Teamlage = { laddar: false, last: false, besked: null, igen: null };

type Steg = { kan: Kan } | { inbjudan: Teaminbjudan };
/** Efter de här nejen är listan på skärmen gammal. */
const GAMMAL: ReadonlySet<string> = new Set(['inaktuell', 'saknas', 'finns', 'inbjuden', 'nekad']);
const mening = felmening({ ...bolagsfel, ...teamfel });

/**
 * Alla skrivningar i teamet delar ett lås: ett klick i taget, och inget mer efter ett oklart svar. lasOm hämtar listan på nytt.
 * mejlPa är falskt tills mejlet är kopplat, och då finns aldrig Skicka igen. Svaret är sant bara efter ett säkert ja. Behåll det
 * mellan ritningarna.
 */
export function skapaTeamandring({ vag, mejlPa, visa, lasOm, hamta }: {
  vag: `/api/${string}/team`;
  mejlPa: boolean;
  visa: (lage: Teamlage) => void;
  lasOm: () => void;
  hamta?: typeof fetch;
}): { andraMedlem(rad: Teamrad): Promise<boolean>; bjudIn(kropp: Teaminbjudan): Promise<boolean> } {
  let lage = VILAR;
  let steg: Steg | null = null;
  let gjort = false;
  const satt = (nytt: Teamlage) => visa((lage = nytt));

  const andring = skapaAndring<boolean>({
    hamta,
    las: (ra) => steg && lasSvar(steg, ra),
    visa({ laddar, last, fel }) {
      satt({ laddar, last, ...(fel && steg ? efterNej(steg, fel, { last, mejlPa }) : { besked: null, igen: null }) });
      if (fel && GAMMAL.has(fel.kod)) lasOm();
    },
    klar(framme) {
      gjort = true;
      if (steg) satt({ ...VILAR, ...efterJa(steg, framme, mejlPa) });
      lasOm();
    },
  });

  async function kor(nasta: Steg, adress: `/api/${string}`, kropp: object): Promise<boolean> {
    // Ett klick till får inte byta steget som svaret på det första hör till.
    if (lage.laddar || lage.last) return false;
    steg = nasta;
    gjort = false;
    await andring.gor(adress, kropp);
    return gjort;
  }

  return {
    async andraMedlem({ konto, revision, kan }) {
      return kan !== null && kor({ kan }, `${vag}/medlem`, { konto, revision, lage: kan === 'slapp_in' ? 'active' : 'suspended' });
    },
    bjudIn: (kropp) => kor({ inbjudan: kropp }, vag, kropp),
  };
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Exakt formen som steget väntar på: { ok: true } för en medlem, { skickat } för en inbjudan. Allt annat är oklart. */
function lasSvar(steg: Steg, ra: unknown): boolean | null {
  if (typeof ra !== 'object' || ra === null || Object.keys(ra).length !== 1) return null;
  if ('kan' in steg) return 'ok' in ra && ra.ok === true ? true : null;
  return 'skickat' in ra && typeof ra.skickat === 'boolean' ? ra.skickat : null;
}

type Efter = Pick<Teamlage, 'besked' | 'igen'>;
const mottagaren = ({ epost, roll }: Teaminbjudan): Mottagare => (roll === undefined ? { epost } : { epost, roll });

function efterJa(steg: Steg, framme: boolean, mejlPa: boolean): Efter {
  if ('kan' in steg) return { besked: { ton: 'godkant', text: andra[steg.kan].klart }, igen: null };
  const { epost } = steg.inbjudan;
  if (framme) return { besked: { ton: 'godkant', text: bjudIn.skickad(epost) }, igen: null };
  return mejlPa
    ? { besked: { ton: 'varning', text: bjudIn.utanMejl(epost) }, igen: mottagaren(steg.inbjudan) }
    : { besked: { ton: 'varning', text: bjudIn.mejletAv(epost) }, igen: null };
}

function efterNej(steg: Steg, fel: { kod: string; vanta?: number }, { last, mejlPa }: { last: boolean; mejlPa: boolean }): Efter {
  if (last) return { besked: { ton: 'fel', text: oklart.besked }, igen: null };
  const nej = (text: string, igen: Mottagare | null = null): Efter => ({ besked: { ton: 'fel', text }, igen });
  if ('kan' in steg) return nej(mening(fel));
  const { epost, igen } = steg.inbjudan;
  // Bara en öppen inbjudan går att skicka igen. En avstängd ska först släppas in, och det säger meningen.
  if (fel.kod === 'inbjuden') return mejlPa ? nej(`${bjudIn.inbjuden(epost)} ${bjudIn.nyLank}`, mottagaren(steg.inbjudan)) : nej(bjudIn.inbjuden(epost));
  if (fel.kod === 'finns') return nej(bjudIn.finns(epost));
  return nej(fel.kod === 'inaktuell' && igen !== null ? bjudIn.hannFore(epost) : mening(fel));
}
