import { Knapp } from '@scout/visning-utseende';
import { graStudio as ord, vagtext } from '../../../texter/gra-studio.ts';
import { kartan } from '../../../texter/kartan.ts';
import type { Vald } from '../3-rorelser/grannar.ts';
import { type Vagknapp, vagknappar, vagnamn } from './kortval.ts';

/**
 * Den valda rutans vägar, när den har flera. Dealerns egna står först, och listans andra under en egen rubrik, som på kartan i steg 3.
 * Varje knapp spelar sin väg. En väg utan något att spela, till exempel en där allt är bortvalt, syns men går inte att trycka på:
 * regeln står i `vagknappar`. Utan `onSpela` går alla att läsa men ingen att trycka på.
 */
export function Vagval({ vald: { ruta, vag }, onSpela }: { vald: Vald; onSpela: ((vald: Vald) => void) | null }) {
  if (ruta.vagar.length < 2) return null;
  const alla = vagknappar(ruta);
  const knapparna = (grupp: Vagknapp['grupp']) => (
    <div className="flex flex-wrap gap-2">
      {alla.filter((en) => en.grupp === grupp).map(({ vag: en, lage }) => (
        <Knapp key={en.id} data-vag={lage} disabled={!onSpela || lage !== 'spelas'} aria-pressed={en.id === vag.id} onClick={() => onSpela?.({ ruta, vag: en })}>
          {lage === 'spelas' ? vagtext(vagnamn(ruta, en)) : `${vagtext(vagnamn(ruta, en))}, ${ord.vagenSpelasInte[lage]}`}
        </Knapp>
      ))}
    </div>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <fieldset className="min-w-0">
        <legend className="mb-2 text-base font-medium">{ord.valjVag}</legend>
        {knapparna('hennes')}
      </fieldset>
      {alla.some(({ grupp }) => grupp === 'listans') ? (
        <fieldset data-listans-vagar className="min-w-0">
          <legend className="text-base font-medium">{kartan.andraVagar}</legend>
          <p className="mt-1 mb-2 text-base text-pretty text-svag">{ord.listansVagar}</p>
          {knapparna('listans')}
        </fieldset>
      ) : null}
    </div>
  );
}
