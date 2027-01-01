// De nyaste scenerna på studions första sida: vilka scener som visas, och i vilken ordning. Ren kod.
import type { Scenpost } from '@scout/innehall-scener/format';
import { type Scenkort, scenkort } from './app/(studion)/bibliotek/scener/scenkort.ts';
import type { Utbud } from './utbud.ts';

export const ANTAL_SENASTE = 3;

/** De nyaste scenerna som inte är undanlagda, i dörrens ordning: när scenen skapades. Korten är samma som i Dina scener. */
export const senasteArbetet = (poster: readonly Scenpost[], utbud: Utbud): readonly Scenkort[] =>
  poster.filter(({ undanlagd }) => !undanlagd).slice(0, ANTAL_SENASTE).map((post) => scenkort(post, utbud));
