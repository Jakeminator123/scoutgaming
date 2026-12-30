// Dörren @scout/grund-publicering/lobbyform. Ren kod: lobbyns form och prövningen av ett svar.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { arSpeladress, SPELTYPER, type Speltyp } from './adress.ts';
import { MAX_BOLAG, MAX_SPEL } from './tak.ts';

/** adress är spelbordets del av adressen. stillbild är sökvägen i det publika lagret. */
export type LobbySpel = {
  id: string;
  namn: string;
  spel: Speltyp;
  adress: string;
  sprak: 'en' | 'sv';
  valuta: string;
  minMinor: number;
  maxMinor: number;
  stillbild: string | null;
};
export type Bolagslobby = { bolag: { slug: string; namn: string }; spel: readonly LobbySpel[] };

type Prov = (varde: unknown) => boolean;

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const VALUTA = /^[A-Z]{3}$/;
/** Led av ord med enstaka punkter emellan. Då ryms varken .., en värd, ett protokoll eller en kodad sökväg. */
const RELATIV_SOKVAG = /^[\w-]+(?:\.[\w-]+)*(?:\/[\w-]+(?:\.[\w-]+)*)*$/;

/** Säger aldrig vad som var fel, så att inget ur svaret följer med felet. */
function krav(stammer: boolean): asserts stammer {
  if (!stammer) throw new Error('Lobbyn har fel form');
}

/** Tecken räknas som i databasen, inte halva teckenpar. */
const arNamn = (langst: number): Prov => (varde) =>
  typeof varde === 'string' && varde.trim() !== '' && [...varde].length <= langst && !/\p{Cc}/u.test(varde);
const arBelopp: Prov = (varde) => Number.isSafeInteger(varde) && (varde as number) > 0;
const nagotAv = (ord: readonly unknown[]): Prov => (varde) => ord.includes(varde);
const matchar = (form: RegExp): Prov => (varde) => typeof varde === 'string' && form.test(varde);

const BOLAG: Readonly<Record<keyof Bolagslobby['bolag'], Prov>> = { slug: arBolagsslug, namn: arNamn(120) };
const SPEL: Readonly<Record<keyof LobbySpel, Prov>> = {
  id: matchar(UUID),
  namn: arNamn(100),
  spel: nagotAv(SPELTYPER),
  adress: arSpeladress,
  sprak: nagotAv(['en', 'sv']),
  valuta: matchar(VALUTA),
  minMinor: arBelopp,
  maxMinor: arBelopp,
  stillbild: (varde) => varde === null || matchar(RELATIV_SOKVAG)(varde),
};

/** Fälten i formen, prövade ett och ett. Bara de följer med ut. Med exakt får det inte finnas några andra. */
function provaFalt<T>(varde: unknown, form: Readonly<Record<keyof T & string, Prov>>, exakt: boolean): T {
  krav(typeof varde === 'object' && varde !== null && !Array.isArray(varde));
  // En kopia, så att värdet som prövas är det som lämnas ut.
  const kopia: Record<string, unknown> = { ...varde };
  const prov = Object.entries<Prov>(form);
  krav(!exakt || Reflect.ownKeys(kopia).length === prov.length);
  return Object.fromEntries(prov.map(([namn, stammer]) => {
    krav(Object.hasOwn(kopia, namn) && stammer(kopia[namn]));
    return [namn, kopia[namn]];
  })) as T;
}

/** En lista med högst så många rader, och ingen nyckel två gånger. */
function provaRader<T>(varde: unknown, hogst: number, prova: (rad: unknown) => T, nyckel: (rad: T) => string): readonly T[] {
  krav(Array.isArray(varde) && varde.length <= hogst);
  const rader = Array.from(varde, prova);
  krav(new Set(rader.map(nyckel)).size === rader.length);
  return rader;
}

const provaBolag = (varde: unknown): Bolagslobby['bolag'] => provaFalt<Bolagslobby['bolag']>(varde, BOLAG, true);

/** Ett okänt fält på ett spel släpps, så att en äldre sida klarar ett nyare svar. Det följer aldrig med ut. */
function provaSpel(varde: unknown): LobbySpel {
  const spel = provaFalt<LobbySpel>(varde, SPEL, false);
  krav(spel.minMinor <= spel.maxMinor);
  return spel;
}

/** Kastar vid fel form. */
export function provaBolagslobby(varde: unknown): Bolagslobby {
  const { bolag, spel } = provaFalt<{ bolag: unknown; spel: unknown }>(varde, { bolag: () => true, spel: () => true }, true);
  return { bolag: provaBolag(bolag), spel: provaRader(spel, MAX_SPEL, provaSpel, ({ id }) => id) };
}

/** Kastar vid fel form. */
export function provaBolagslista(varde: unknown): readonly { slug: string; namn: string }[] {
  return provaRader(varde, MAX_BOLAG, provaBolag, ({ slug }) => slug);
}
