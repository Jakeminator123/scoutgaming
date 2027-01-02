// Menyn på varje sida: de två avdelningarna och biblioteket, och stegen i avdelningen där man är. Ren kod.
import type { Menyval, Avdelning as Stegavdelning } from '@scout/visning-utseende';
import type { Studiovag } from '../sidor.ts';
import { avdelningar, studioadress } from '../steg.ts';
import { dealrar } from '../texter/dealrar.ts';
import { scener } from '../texter/scener.ts';
import { studio } from '../texter/studio.ts';

/** `vag` är samma sida utan /studio, för studiolank.tsx. */
type Vag = { readonly vag: Studiovag };
export type Studiomeny = {
  readonly rader: readonly (Menyval & Vag)[];
  readonly steg: { readonly namn: string; readonly steg: readonly (Stegavdelning['steg'][number] & Vag)[] } | null;
};

const till = (vag: Studiovag): Vag & { href: string } => ({ vag, href: studioadress(vag) });

/** Var man är: stegets nummer, eller Dina scener och Dina dealrar, som inte hör till något steg. */
export type Menylage = number | 'scener' | 'dealrar';

/** Utan läge är det första sidan: ingen rad är aktuell. Steg visas bara för den som står i ett. */
export function menyFor(aktuellt?: Menylage): Studiomeny {
  const har = avdelningar.find(({ steg }) => steg.some(({ nr }) => nr === aktuellt));
  return {
    rader: [
      // En avdelning öppnas på sitt första steg.
      ...avdelningar.map(({ id, steg }) => ({ namn: studio.avdelningar[id].namn, ...till(`/${steg[0]!.id}`), aktuell: id === har?.id })),
      { namn: scener.rubrik, ...till('/bibliotek/scener'), aktuell: aktuellt === 'scener' },
      { namn: dealrar.rubrik, ...till('/bibliotek/dealrar'), aktuell: aktuellt === 'dealrar' },
    ],
    steg: har
      ? {
          namn: studio.avdelningar[har.id].namn,
          steg: har.steg.map(({ id, nr }) => ({ nr, namn: studio.steg[id].namn, ...till(`/${id}`) })),
        }
      : null,
  };
}
