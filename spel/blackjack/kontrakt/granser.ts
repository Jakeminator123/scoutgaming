// Insatsnivåerna och prövningen av spelets val. Allt annat som visar eller fryser en gräns läser talen härifrån.

export type Gransniva = 'casual' | 'prive' | 'high';
export type Sprak = 'en' | 'sv';
export type Insatsgranser = { min: number; max: number; sideMax: number; chips: readonly number[]; refill: number };

/** Hela marker, inte ören. Bara för den som visar nivåerna. Allt som sparas eller spelas tar talen ur spelgranser(). */
export const ROOM_LIMIT_PRESETS: Readonly<Record<Gransniva, Readonly<Insatsgranser>>> = Object.freeze({
  casual: Object.freeze({ min: 1, max: 500, sideMax: 50, chips: Object.freeze([1, 5, 10, 25, 50, 100]), refill: 500 }),
  prive: Object.freeze({ min: 5, max: 2000, sideMax: 200, chips: Object.freeze([5, 10, 25, 50, 100, 500]), refill: 1000 }),
  high: Object.freeze({
    min: 100, max: 25000, sideMax: 1000, chips: Object.freeze([100, 500, 1000, 5000, 10000, 25000]), refill: 50000,
  }),
});

/** En nivås gränser i hela ören, med spelversionens namn. forval är nivåns nyckel. */
export type Spelgranser = {
  forval: Gransniva; minMinor: number; maxMinor: number; sidoMaxMinor: number; pafyllningMinor: number; markerMinor: readonly number[];
};
export type Spelval = { language: Sprak; limitPreset: Gransniva };

const FALT = ['language', 'limitPreset'];
const arSprak = (varde: unknown): varde is Sprak => varde === 'en' || varde === 'sv';
// Bara egna nycklar räknas, så "constructor" och "__proto__" är inga nivåer. Texten prövas först:
// Object.hasOwn gör annars om listan ['prive'] till nyckeln "prive".
const arGransniva = (varde: unknown): varde is Gransniva => typeof varde === 'string' && Object.hasOwn(ROOM_LIMIT_PRESETS, varde);

function ogiltigt(): never {
  const code = 'studio_invalid_room_game_config';
  throw Object.assign(new Error(code), { code, statusCode: 422 });
}

/**
 * Den enda omräkningen mellan marker och ören: en marker är 100 ören. Spelversionen, bordet, kärnan och plånboken får
 * talen härifrån och räknar aldrig om dem. En okänd nivå kastar samma fel som validateRoomGameConfig.
 */
export function spelgranser(niva: Gransniva): Spelgranser {
  if (!arGransniva(niva)) ogiltigt();
  const { min, max, sideMax, chips, refill } = ROOM_LIMIT_PRESETS[niva];
  const oren = (marker: number): number => marker * 100;
  return {
    forval: niva, minMinor: oren(min), maxMinor: oren(max), sidoMaxMinor: oren(sideMax), pafyllningMinor: oren(refill), markerMinor: chips.map(oren),
  };
}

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
  return ogiltigt();
}
