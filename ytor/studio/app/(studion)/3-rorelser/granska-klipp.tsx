import { Knapp } from '@scout/visning-utseende';
import { klipplaget, klippnyckeln } from '../../../delar/klippforsok.ts';
import { useKlippforsok } from '../../../delar/klippval.tsx';
import type { Klipprad } from '../../../klippvalsrutter.ts';
import { klippval as ord } from '../../../texter/klippval.ts';

/**
 * Godkänn och Underkänn på ett nytt klipp. `fylld` är sant på det första nya på kortet, enligt regeln i hogerruta.ts. Ett underkänt
 * filmklipp har bara Godkänn. `pa` är kortets klipp: en dockas rörelse blir förval eller variant efter vad de andra är.
 */
export function GranskaKlipp({ rad, pa, fylld }: { rad: Klipprad; pa: readonly Klipprad[]; fylld: boolean }) {
  const { upptagen, granska } = useKlippforsok();
  const arbetar = upptagen || undefined;
  return (
    <fieldset aria-label={ord.granska(rad.namn)} className="flex min-w-0 flex-wrap gap-2">
      <Knapp slag={fylld ? 'primar' : 'sekundar'} aria-busy={arbetar} onClick={() => granska(rad, 'godkand', pa)}>
        {ord.godkann}
      </Knapp>
      {klipplaget(rad) === 'underkant' ? null : (
        <Knapp aria-busy={arbetar} onClick={() => granska(rad, 'underkand', pa)}>
          {ord.underkann}
        </Knapp>
      )}
    </fieldset>
  );
}

/** Under Mer: de godkända filmklippen, om ett godkändes av misstag. Klippets val finns kvar och gäller igen om det godkänns på nytt. */
export function UnderkannIgen({ rader, pa }: { rader: readonly Klipprad[]; pa: readonly Klipprad[] }) {
  const { upptagen, granska } = useKlippforsok();
  return (
    <section className="min-w-0">
      <div className="flex min-w-0 flex-wrap gap-2">
        {rader.map((rad) => (
          <Knapp key={klippnyckeln(rad)} aria-busy={upptagen || undefined} onClick={() => granska(rad, 'underkand', pa)}>
            {ord.underkannIgen(rad.namn)}
          </Knapp>
        ))}
      </div>
      <p className="mt-2 text-base text-pretty text-svag">{ord.underkannRad}</p>
    </section>
  );
}
