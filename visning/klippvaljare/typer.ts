// Korten på bordet, så som den som väljer klipp och den som ritar dem säger det till varandra. Bara typer.
import type { Fyrhorning, KortId } from '@scout/innehall-bord/format';

/** Samma r och s som speltypens Kort, som visningen inte får läsa. */
export type Kortmotiv = {
  readonly r: 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
  readonly s: '♠' | '♥' | '♦' | '♣';
};

/** Ett kort på sin plats. Med motiv ligger det med framsidan upp, utan med baksidan upp. */
export type Bordskort = { readonly id: KortId; readonly motiv: Kortmotiv | null };

/**
 * Ett kort i rörelse, i meter i bordets koordinater. Hörnen står i kortHorn:s ordning, sett på framsidan. Utan motiv har det
 * baksida på båda sidor.
 */
export type Lostkort = { readonly horn: Fyrhorning; readonly motiv: Kortmotiv | null };

export type Bordsbild = { readonly kort: readonly Bordskort[]; readonly losa?: readonly Lostkort[] };
