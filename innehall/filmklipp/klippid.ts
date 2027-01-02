// Klippets id, räknat ur vad klippet är. Jobbet och dörren som sparar räknar det var för sig och får samma, så ett omförsök hittar
// klippet som redan finns. Bara för servern.
import { innehallshash } from '@scout/grund-databas';
import type { Spelarkort } from './framrakning.ts';

/** Ett UUID (version 8) ur SHA-256 av värdet. */
function idUr(varde: unknown): string {
  const hash = innehallshash(varde);
  const variant = (0x8 | (Number.parseInt(hash.charAt(16), 16) & 0x3)).toString(16);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-${variant}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/**
 * Id:t för ett klipp som är kapat ur en tagning. `led` är ledets nummer i snittet, från 1. `generation` står med, så att ett nytt
 * räknesätt ger nya klipp. Tagningens id är samma tagning också med stora bokstäver. Formen prövas av dörren, inte här.
 */
export function klippId({ tagning, version, led, generation }: {
  readonly tagning: string; readonly version: number; readonly led: number; readonly generation: string;
}): string {
  return idUr({ tagning: tagning.toLowerCase(), version, led, generation });
}

/** Id:t för ett klipp som är framräknat ur ett annat: källans id, kortet och generationen. Ett nytt försök får samma. */
export function framraknatId({ klipp, mal: { plats, hand, kort }, generation }: {
  readonly klipp: string; readonly mal: Spelarkort; readonly generation: string;
}): string {
  return idUr({ klipp: klipp.toLowerCase(), plats, hand, kort, generation });
}
