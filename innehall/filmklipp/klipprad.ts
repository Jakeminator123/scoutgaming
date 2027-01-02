// Så ser filmklippen en rad i rörelselistan. Ett klipp, ett led och ett val säger bara plats och hand, aldrig vilken hand en delning
// tar kortet från. En delning från en annan hand än den närmast före hade alltså blivit den vanliga, och spelats när kortet tas från
// fel hand. Tills klippet kan bära den handen är det en film som ingen vet vad den visar.
import { arAlternativ } from '@scout/innehall-rorelser/paket/delning';
import type { Rad } from '@scout/innehall-rorelser/paket/format';

/** Läs alltid handling och mål i listan genom den här. Varje annan rad är oförändrad. */
export function klipprad(rad: Rad): Rad {
  if (!arAlternativ(rad)) return rad;
  const { handling: _handling, mal: _mal, ...film } = rad;
  return film;
}
