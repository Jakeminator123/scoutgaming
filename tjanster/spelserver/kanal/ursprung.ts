// Kontonas kanal, med den publika adressen som enda ursprung.
import type { Databaspool } from '@scout/grund-databas';
import type { Ingress } from '@scout/grund-ingress';
import type { Kanal } from '@scout/grund-konton/kanal';
import type { Klocka, Logga } from '../typer.ts';

/** Ursprunget kommer alltid ur inställningen, aldrig ur begäran. Kastar när adressen inte är exakt ett ursprung. */
export function skapaKanal({ ingress, pool, klocka, logga }: { ingress: Ingress; pool: Databaspool; klocka: Klocka; logga: Logga }): Kanal {
  const ursprung = ingress.publikAdress;
  const adress = URL.parse(ursprung);
  if (!adress || !['https:', 'http:'].includes(adress.protocol) || adress.origin !== ursprung) {
    throw new Error('Den publika adressen är inte exakt ett ursprung.');
  }
  return Object.freeze({
    pool,
    ursprung,
    klocka: () => new Date(klocka.nu()),
    // Raden är redan tvättad av kontonas egen logg.
    logg: (rad: string) => logga({ slag: 'konto_fel', rad }),
  });
}
