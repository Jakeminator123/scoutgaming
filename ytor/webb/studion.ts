// Ren kod: var studion finns. Studion är ett eget projekt, och proxy.ts skickar /studio dit.
// Den läser aldrig miljo.ts, för då följer databasen med in i proxyn. Webbläsaren får bara ett ja eller nej.
import type { Miljo } from './miljo.ts';
import { ursprung } from './ursprung.ts';

/** null: studion är inte öppen. Webbens egen adress duger inte, för då skickar webben till sig själv. */
export function studionsAdress(miljo: Miljo = process.env): string | null {
  const adress = ursprung(miljo.STUDIO_ADRESS);
  return adress === ursprung(miljo.PUBLIK_ADRESS) ? null : adress;
}
