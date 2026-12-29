// Insatsnivåerna och prövningen av spelets val. Allt annat som visar eller fryser en gräns läser talen härifrån.

export type Gransniva = 'casual' | 'prive' | 'high';
export type Sprak = 'en' | 'sv';
export type Insatsgranser = { min: number; max: number; sideMax: number; chips: readonly number[]; refill: number };

/**
 * Hela marker, inte ören. Kärnan räknar i samma enhet, medan spelversionen och plånboken räknar i ören: en marker är 100.
 * Omräkningen till ören görs där spelversionen skrivs (steg 5), och tillbaka till marker innan gränserna når kärnan (steg 6).
 */
export const ROOM_LIMIT_PRESETS: Readonly<Record<Gransniva, Readonly<Insatsgranser>>> = Object.freeze({
  casual: Object.freeze({ min: 1, max: 500, sideMax: 50, chips: Object.freeze([1, 5, 10, 25, 50, 100]), refill: 500 }),
  prive: Object.freeze({ min: 5, max: 2000, sideMax: 200, chips: Object.freeze([5, 10, 25, 50, 100, 500]), refill: 1000 }),
  high: Object.freeze({
    min: 100, max: 25000, sideMax: 1000, chips: Object.freeze([100, 500, 1000, 5000, 10000, 25000]), refill: 50000,
  }),
});

export type Spelval = { language: Sprak; limitPreset: Gransniva };

const FALT = ['language', 'limitPreset'];
const arSprak = (varde: unknown): varde is Sprak => varde === 'en' || varde === 'sv';
// Bara egna nycklar räknas, så "constructor" och "__proto__" är inga nivåer. Texten prövas först:
// Object.hasOwn gör annars om listan ['prive'] till nyckeln "prive".
const arGransniva = (varde: unknown): varde is Gransniva => typeof varde === 'string' && Object.hasOwn(ROOM_LIMIT_PRESETS, varde);

/**
 * Prövar det bolaget valt för ett spel: exakt språk och nivå, och inget annat fält.
 * Kastar { code: 'studio_invalid_room_game_config', statusCode: 422 }.
 */
export function validateRoomGameConfig(value: unknown): Spelval {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === FALT.length && FALT.every((falt) => Object.hasOwn(value, falt))) {
    const { language, limitPreset } = value as Record<string, unknown>;
    if (arSprak(language) && arGransniva(limitPreset)) return { language, limitPreset };
  }
  const code = 'studio_invalid_room_game_config';
  throw Object.assign(new Error(code), { code, statusCode: 422 });
}
