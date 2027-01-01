import { Knapp } from '@scout/visning-utseende';
import { graStudio as ord, vagtext } from '../../../texter/gra-studio.ts';
import type { Vald } from '../3-rorelser/grannar.ts';
import { vagnamn } from './kortval.ts';

/** Den valda rutans vägar, när den har flera. Varje knapp spelar sin väg. Utan `onSpela` går de att läsa men inte att trycka på. */
export function Vagval({ vald: { ruta, vag }, onSpela }: { vald: Vald; onSpela: ((vald: Vald) => void) | null }) {
  if (ruta.vagar.length < 2) return null;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-base font-medium">{ord.valjVag}</legend>
      <div className="flex flex-wrap gap-2">
        {ruta.vagar.map((en) => (
          <Knapp key={en.id} disabled={!onSpela} aria-pressed={en.id === vag.id} onClick={() => onSpela?.({ ruta, vag: en })}>
            {vagtext(vagnamn(ruta, en))}
          </Knapp>
        ))}
      </div>
    </fieldset>
  );
}
