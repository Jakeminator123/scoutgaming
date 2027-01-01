'use client';

import { bordsbristen, egetBord as ord } from '../../../texter/gra-studio.ts';
import type { Bordslage, Bordssvar } from './eget-bord.ts';
import { Besked, Brister, type Filval, Filruta } from './filruta.tsx';

function Svaret({ svar: { filnamn, besked, prov, flyttat, fargas, skal }, framme }: { svar: Bordssvar; framme: boolean }) {
  if (!prov) {
    return (
      <Besked filnamn={filnamn} ton="fel" mening={ord.besked[besked]}>
        {skal ? <p>{ord.skal[skal]}</p> : null}
        <p>{framme ? ord.kvar : ord.vanligKvar}</p>
      </Besked>
    );
  }
  return (
    <Besked filnamn={filnamn} ton={besked === 'passar' ? 'bra' : 'varning'} mening={ord.besked[besked]}>
      <Brister rubrik={ord.darfor} rader={prov.brister.map((brist) => bordsbristen(brist, prov))} />
      {flyttat ? <p>{ord.flyttat}</p> : null}
      <p>{fargas ? ord.fargas : ord.egnaFarger}</p>
    </Besked>
  );
}

/** Rutan för ett eget bord, under valet av bord. */
export function ProvaBord({ lage: { laser, svar, framme }, ...val }: Filval & { lage: Bordslage }) {
  return (
    <Filruta
      {...val}
      ord={ord}
      data={{ 'data-eget-bord': svar?.besked ?? '', 'data-bordet': framme ? 'eget' : 'vanligt' }}
      laser={laser}
      framme={framme}
      svar={svar ? <Svaret svar={svar} framme={framme} /> : null}
    />
  );
}
