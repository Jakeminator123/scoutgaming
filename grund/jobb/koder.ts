// Prövningen av payload, recept, mål, framsteg och felkod: bara id:n, avtryck, tal och koder, aldrig ett namn eller fri text.
import { klonaJson, SakertFel } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { FELKODER, type Felkod, type Framsteg, type Koder } from './typer.ts';

/**
 * Fälten där en kod som ge-kort eller A3P1C1 får stå. Ett förnamn går inte att skilja från en kod, så listan är kort.
 * Lägg aldrig till ett fält som en människa fyller i.
 */
export const KODFALT: ReadonlySet<string> = new Set(['steg', 'handling', 'riktning', 'ankare', 'ankarversion', 'kamera', 'handprofil']);

/** Orden som får stå i ett mål. Ett nytt ord läggs till här, aldrig ett som en människa har skrivit. */
export const MALORD: ReadonlySet<string> = new Set(['person', 'dealer', 'version', 'fil', 'rorelse', 'kop', 'tagning', 'klipp', 'bygge']);

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const AVTRYCK = /^[0-9a-f]{64}$/;
const KOD = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
/** Högst nio siffror, så att ett personnummer aldrig går in, och ingen inledande nolla: 3 och 03 hade varit två mål. */
const MALTAL = /^(?:0|[1-9]\d{0,8})$/;
/** Samma tal som spärren på jobs.target_key. */
const LANGSTA_MAL = 200;
const FALTNAMN = /^[a-z][A-Za-z0-9]{0,39}$/;
/** Databasens gräns för payload, recipe och progress, räknad på dess egen text. */
const STORST = 16_384;

export const arUuid = (varde: unknown): varde is string => typeof varde === 'string' && UUID.test(varde);

const fel = (falt: string): JobbFel => new JobbFel('felformad', { falt });

function provaDel(varde: unknown, falt: string, namn: string): void {
  if (varde === null || typeof varde === 'boolean' || typeof varde === 'number') return;
  if (typeof varde === 'string') {
    if (UUID.test(varde) || AVTRYCK.test(varde) || (KODFALT.has(namn) && KOD.test(varde))) return;
    throw fel(falt);
  }
  if (Array.isArray(varde)) {
    varde.forEach((del: unknown, nr) => {
      // En lista i en lista, null och ja eller nej i en lista finns inte i typen Koder.
      if (del === null || typeof del === 'boolean' || Array.isArray(del)) throw fel(`${falt}[${nr}]`);
      provaDel(del, `${falt}[${nr}]`, namn);
    });
    return;
  }
  for (const [nyckel, del] of Object.entries(varde as object)) {
    // Ett fältnamn med fel form kan självt vara ett namn, så felet pekar på objektet runt det.
    if (!FALTNAMN.test(nyckel)) throw fel(falt);
    provaDel(del, `${falt}.${nyckel}`, nyckel);
  }
}

/** En kopia av värdet med sorterade nycklar, eller felformad. falt är ordet som felet börjar med: payload eller recept. */
export function provaKoder(varde: unknown, falt = 'payload'): Koder {
  let kopia: unknown;
  try {
    // Nekar cykler, funktioner, undefined, NaN och egna klasser, så att det prövade är det som sparas.
    kopia = klonaJson(varde);
  } catch (orsak) {
    if (orsak instanceof SakertFel) throw new JobbFel('felformad', { falt, orsak });
    throw orsak;
  }
  if (typeof kopia !== 'object' || kopia === null || Array.isArray(kopia)) throw fel(falt);
  provaDel(kopia, falt, '');
  const text = JSON.stringify(kopia);
  // Databasen skriver ett blanksteg efter varje komma och kolon. Inget godkänt värde bär något av tecknen.
  if (text.length + (text.match(/[,:]/g)?.length ?? 0) > STORST) throw fel(falt);
  return kopia as Koder;
}

/**
 * Målet är delar med / eller : emellan, aldrig båda, till exempel dealer/<id>/3. Varje del är ett id, ett avtryck, ett tal eller
 * ett ord ur MALORD. Ingen roll får ändra ett mål, så ett namn här hade stått kvar efter raderingen av personen.
 */
export function provaMal(varde: unknown): string {
  const duger = (del: string): boolean => UUID.test(del) || AVTRYCK.test(del) || MALTAL.test(del) || MALORD.has(del);
  if (typeof varde !== 'string' || varde.length > LANGSTA_MAL || !varde.split(varde.includes('/') ? '/' : ':').every(duger)) throw fel('mal');
  return varde;
}

/** Framsteget har ett steg och tal, och inget mer. */
export function provaFramsteg(varde: unknown): Framsteg {
  const { steg, tal, ...ovrigt } = provaKoder(varde, 'framsteg');
  if (typeof steg !== 'string') throw fel('framsteg.steg');
  if (typeof tal !== 'object' || tal === null || Array.isArray(tal) || Object.values(tal).some((ett) => typeof ett !== 'number')) throw fel('framsteg.tal');
  if (Object.keys(ovrigt).length > 0) throw fel('framsteg');
  return { steg, tal: tal as Framsteg['tal'] };
}

/** last_error är alltid ett ord ur listan. */
export function provaFelkod(varde: unknown): Felkod {
  if ((FELKODER as readonly unknown[]).includes(varde)) return varde as Felkod;
  throw fel('kod');
}
