// Menyn på varje sida: de två avdelningarna och biblioteket, och stegen i avdelningen där man är. Ren kod.
import type { Menyval, Avdelning as Stegavdelning } from '@scout/visning-utseende';
import { avdelningar, studioadress } from '../steg.ts';
import { dealrar } from '../texter/dealrar.ts';
import { scener } from '../texter/scener.ts';
import { studio } from '../texter/studio.ts';

export type Studiomeny = { readonly rader: readonly Menyval[]; readonly steg: Stegavdelning | null };

/** Var man är: stegets nummer, eller Dina scener och Dina dealrar, som inte hör till något steg. */
export type Menylage = number | 'scener' | 'dealrar';

/** Utan läge är det första sidan: ingen rad är aktuell. Steg visas bara för den som står i ett. */
export function menyFor(aktuellt?: Menylage): Studiomeny {
  const har = avdelningar.find(({ steg }) => steg.some(({ nr }) => nr === aktuellt));
  return {
    rader: [
      // En avdelning öppnas på sitt första steg.
      ...avdelningar.map(({ id, steg }) => ({ namn: studio.avdelningar[id].namn, href: studioadress(`/${steg[0]!.id}`), aktuell: id === har?.id })),
      { namn: scener.rubrik, href: studioadress('/bibliotek/scener'), aktuell: aktuellt === 'scener' },
      { namn: dealrar.rubrik, href: studioadress('/bibliotek/dealrar'), aktuell: aktuellt === 'dealrar' },
    ],
    steg: har
      ? {
          namn: studio.avdelningar[har.id].namn,
          steg: har.steg.map(({ id, nr }) => ({ nr, namn: studio.steg[id].namn, href: studioadress(`/${id}`) })),
        }
      : null,
  };
}
