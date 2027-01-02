'use client';

import { egenDocka as ord } from '../../../texter/gra-studio.ts';
import type { Egenlage, Egetsvar } from './egen-docka.ts';
import { Besked, Brister, type Filval, Filruta } from './filruta.tsx';
import { Utfallt } from './utfallt.tsx';

/** Vad dockan gör vid bordet, eller varför filen inte gick att öppna. */
function forklaring({ besked, skal, still }: Egetsvar): string | null {
  if (besked === 'oppnas-inte') return skal && ord.skal[skal];
  return besked === 'delar' && still ? ord.still[still] : ord.gor[besked];
}

function Svaret({ svar, framme }: { svar: Egetsvar; framme: boolean }) {
  const { filnamn, besked, saknas } = svar;
  const nekad = besked === 'oppnas-inte';
  return (
    <Besked filnamn={filnamn} ton={besked === 'delar' ? 'bra' : nekad ? 'fel' : 'varning'} mening={ord.besked[besked]}>
      <p>{forklaring(svar)}</p>
      <Brister rubrik={ord.saknas} rader={saknas.map((del) => ord.delar[del])} />
      {nekad ? <p>{framme ? ord.kvar : ord.vanligKvar}</p> : null}
    </Besked>
  );
}

function Matten({ svar: { matt, hojd }, bilderPerSekund }: { svar: Egetsvar; bilderPerSekund: number | null }) {
  if (!matt) return null;
  const rader: readonly (readonly [string, string])[] = [
    [ord.matten.storlek, ord.mb(matt.byte)],
    [ord.matten.trianglar, ord.antal(matt.trianglar)],
    ...(hojd === null ? [] : [[ord.matten.hojd, ord.meter(hojd)] as const]),
    [ord.matten.leder, ord.antal(matt.leder)],
    [ord.matten.rorelser, ord.antal(matt.rorelser)],
    [ord.matten.takt, bilderPerSekund === null ? ord.ingenTakt : ord.antal(bilderPerSekund)],
  ];
  return (
    <Utfallt namn={ord.mer}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-base">
        {rader.map(([namn, varde]) => (
          <div key={namn} className="contents">
            <dt className="text-svag">{namn}</dt>
            <dd className="tabular-nums">{varde}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-svag">{ord.tung}</p>
    </Utfallt>
  );
}

/** Rutan för en egen docka. `bilderPerSekund` är null tills något har rört sig. */
export function ProvaDocka({ lage: { laser, svar, framme }, bilderPerSekund, ...val }: Filval & { lage: Egenlage; bilderPerSekund: number | null }) {
  return (
    <Filruta
      {...val}
      ord={ord}
      data={{ 'data-egen': svar?.besked ?? '', 'data-framme': framme ? 'egen' : 'vanlig' }}
      laser={laser}
      framme={framme}
      svar={svar ? <Svaret svar={svar} framme={framme} /> : null}
    >
      {svar ? <Matten svar={svar} bilderPerSekund={bilderPerSekund} /> : null}
    </Filruta>
  );
}
