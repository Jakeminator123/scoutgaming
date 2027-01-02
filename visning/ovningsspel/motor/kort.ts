// De 52 korten, skon de delas ut ur och det som alla kortspel behöver göra med dem.
import { heltal } from './slump.ts';
import type { Hojning, Kort, Kortet, Slump, Slutet, Vandning } from './typer.ts';

const VALORERNA: readonly Kort['r'][] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FARGERNA: readonly Kort['s'][] = ['♠', '♥', '♦', '♣'];

/** Alla 52 korten i en lek. */
export const KORTLEKEN: readonly Kort[] = FARGERNA.flatMap((s) => VALORERNA.map((r) => ({ r, s })));

/**
 * En sko med så många lekar, blandad från grunden. Det första kortet delas ut först. Varje ordning är lika trolig: platserna
 * fylls bakifrån, var och en med ett av korten som inte har fått någon plats än (Fisher och Yates).
 */
export function blandad(lekar: number, slump: Slump): readonly Kort[] {
  const sko = Array.from({ length: lekar }, () => KORTLEKEN).flat();
  for (let plats = sko.length - 1; plats > 0; plats--) {
    const fran = heltal(slump, plats + 1);
    const valt = sko[fran]!;
    sko[fran] = sko[plats]!;
    sko[plats] = valt;
  }
  return sko;
}

/** Nästa kort, och skon utan det. Skon som skickas in ändras inte. */
export function nastaKort(sko: readonly Kort[]): { readonly kort: Kort; readonly resten: readonly Kort[] } {
  const [kort] = sko;
  if (!kort) throw new Error('Skon är slut.');
  return { kort, resten: sko.slice(1) };
}

/** Händelserna i ett kortspel. Den som ritar kan ta emot den här typen och spela upp alla kortspelen. */
export type Korthandelse<Plats extends string = string, Utfall extends string = string> =
  | Kortet<Plats>
  | Vandning<Plats>
  | Hojning
  | Slutet<Utfall>;

/**
 * Korten som ligger med framsidan upp på en plats när de här händelserna har spelats upp. Skicka in dem som har hunnit visas,
 * så följer summan bredvid korten med medan de landar. NoInfer gör att tsc stoppar en plats som inte finns i händelserna.
 */
export function oppnaKort<Plats extends string>(handelser: readonly Korthandelse<Plats>[], plats: NoInfer<Plats>): readonly Kort[] {
  const pa: (Kort | null)[] = [];
  for (const handelse of handelser) {
    const arKort = handelse.slag === 'kort' || handelse.slag === 'vand';
    if (arKort && handelse.till === plats) pa[handelse.nr] = handelse.kort;
  }
  return pa.filter((kort) => kort !== null);
}
