// Kropparna till rutterna som ändrar ett bolag, en spelare eller personalen. Exakt de fält som rutten läser, annars null, och då svarar rutten ogiltigt.
import type { Spelarstatus } from '@scout/grund-planbok/konto';
import { type Gransniva, ROOM_LIMIT_PRESETS, type Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { arNyAdress } from '../chef/bolag/nytt/adress.ts';
import { lasOrsak } from '../chef/konton/atgarder.ts';
import type { NyttSpel, Spelandring } from '../spelbolag/publicera.ts';

type Roll = 'admin' | 'member';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const arText = (varde: unknown): varde is string => typeof varde === 'string';
const arId = (varde: unknown): varde is string => arText(varde) && UUID.test(varde);
const arJaNej = (varde: unknown): varde is boolean => typeof varde === 'boolean';
/** null, eller numret som sidan fick när den lästes. */
const arSedd = (varde: unknown): varde is number | null => varde === null || (Number.isSafeInteger(varde) && Number(varde) >= 0);
const arRoll = (varde: unknown): varde is Roll => varde === 'admin' || varde === 'member';
const arRevision = (varde: unknown): varde is number => Number.isSafeInteger(varde) && Number(varde) > 0;
/** null är scenens egen. */
const arVal = (varde: unknown): varde is string | null => varde === null || arId(varde);
const arSprak = (varde: unknown): varde is Sprak => varde === 'sv' || varde === 'en';
// Bara egna nycklar räknas, så constructor är ingen nivå.
const arNiva = (varde: unknown): varde is Gransniva => arText(varde) && Object.hasOwn(ROOM_LIMIT_PRESETS, varde);
const arLage = (varde: unknown): varde is 'active' | 'suspended' => varde === 'active' || varde === 'suspended';
const arSpellage = (varde: unknown): varde is 'live' | 'paused' => varde === 'live' || varde === 'paused';
const arSpelarstatus = (varde: unknown): varde is Spelarstatus => varde === 'active' || varde === 'blocked' || varde === 'closed';
/** Redan städad av sidan. Den sparas som den står. */
const arOrsak = (varde: unknown): varde is string => arText(varde) && lasOrsak(varde) === varde;

/** Ett prov per fält. Ett fält för mycket är ett nej: annars hade en roll från bolaget försvunnit utan att det syntes. */
function kropp<T extends object>(falt: { [F in keyof T]-?: (varde: unknown) => varde is T[F] }): (ra: unknown) => T | null {
  const namnen = Object.keys(falt) as (keyof T & string)[];
  return (ra) => {
    if (typeof ra !== 'object' || ra === null || Array.isArray(ra) || Object.keys(ra).length !== namnen.length) return null;
    return namnen.every((namn) => Object.hasOwn(ra, namn) && falt[namn]((ra as T)[namn])) ? (ra as T) : null;
  };
}

/** Namnet prövas av grund/bolag. */
export const lasNyttBolag = kropp<{ namn: string; adress: string }>({ namn: arText, adress: arNyAdress });

/** far är läget efteråt: true lägger till scenen och false tar bort den. */
export const lasScenandring = kropp<{ scen: string; far: boolean }>({ scen: arId, far: arJaNej });

/** Bolagets inbjudan har ingen roll. igen är null för en ny inbjudan, och annars det sidan såg när den inbjudna ska få en ny länk. */
export const lasInbjudan = kropp<{ epost: string; igen: number | null }>({ epost: arText, igen: arSedd });
export const lasChefsinbjudan = kropp<{ epost: string; roll: Roll; igen: number | null }>({ epost: arText, roll: arRoll, igen: arSedd });

/** revision är medlemmens, så som sidan visade den. */
export const lasMedlemsandring = kropp<{ konto: string; revision: number; lage: 'active' | 'suspended' }>({
  konto: arId, revision: arRevision, lage: arLage,
});

/** Namnet prövas av grund/publicering. grans är nivåns nyckel: ett belopp eller en valuta har inget fält här. */
export const lasNyttSpel = kropp<NyttSpel>({
  nyckel: arId, namn: arText, sprak: arSprak, grans: arNiva, scen: arId, version: arRevision, bakgrund: arVal, bord: arVal,
});

/** Hela formuläret, också det som är oförändrat. Spelet står i adressen, och läget har en egen rutt. */
export const lasSpelandring = kropp<Spelandring>({
  revision: arRevision, namn: arText, sprak: arSprak, grans: arNiva, scen: arId, version: arRevision, bakgrund: arVal, bord: arVal,
});

/** Bara öppet eller pausat. Vem som har pausat avgörs av kontot. */
export const lasSpellage = kropp<{ revision: number; lage: 'live' | 'paused' }>({ revision: arRevision, lage: arSpellage });

/** lage är läget efteråt. skal är orsaken, 1 till 500 tecken. Vem som ändrar står aldrig i kroppen. */
export const lasSpelarlage = kropp<{ spelare: string; lage: Spelarstatus; skal: string }>({ spelare: arId, lage: arSpelarstatus, skal: arOrsak });

/** Rollen går inte att skicka med. */
export const lasPersoninbjudan = kropp<{ epost: string }>({ epost: arText });

export const lasPersonborttag = kropp<{ konto: string }>({ konto: arId });

// Chefens kontroll. Namnet är det som chefen skrev för att bekräfta, och kvittot kommer ur prova. grund/publicering jämför dem.

/** revision är spelets, så som sidan visade den. */
export const lasChefsspellage = kropp<{ spel: string; revision: number; lage: 'live' | 'paused' }>({ spel: arId, revision: arRevision, lage: arSpellage });

export const lasSpelprov = kropp<{ spel: string }>({ spel: arId });
export const lasSpelborttag = kropp<{ spel: string; namn: string; kvitto: string }>({ spel: arId, namn: arText, kvitto: arText });

/** revision är bolagets. Bolaget själv står i adressen. */
export const lasBolagslage = kropp<{ revision: number; lage: 'active' | 'suspended' }>({ revision: arRevision, lage: arLage });
/** Kontrollen före borttagningen tar en tom kropp: bolaget står i adressen. */
export const lasBolagsprov = kropp<object>({});
/** Namnet prövas av grund/bolag, som för ett nytt bolag. */
export const lasBolagsnamn = kropp<{ namn: string; revision: number }>({ namn: arText, revision: arRevision });
export const lasBolagsborttag = kropp<{ namn: string; kvitto: string }>({ namn: arText, kvitto: arText });
