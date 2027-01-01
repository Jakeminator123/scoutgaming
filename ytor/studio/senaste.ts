// Senaste arbetet på studions första sida: vilka scener som visas, och i vilken ordning. Ren kod.
import type { Scenpost } from '@scout/innehall-scener/format';
import { type Scenkort, scenkort } from './app/(studion)/bibliotek/scener/scenkort.ts';
import type { Utbud } from './utbud.ts';

export const ANTAL_SENASTE = 3;

/** Samma kort som i Dina scener, och när scenen sparades. */
export type Senastkort = Scenkort & Pick<Scenpost, 'sparad'>;

/** De senast sparade scenerna som inte är undanlagda. Dörren ordnar dem, så här sorteras inget. `lagret` är som i `scenkort`. */
export const senasteArbetet = (poster: readonly Scenpost[], utbud: Utbud, lagret: string | null): readonly Senastkort[] =>
  poster.filter(({ undanlagd }) => !undanlagd).slice(0, ANTAL_SENASTE).map((post) => ({ ...scenkort(post, utbud, lagret), sparad: post.sparad }));
