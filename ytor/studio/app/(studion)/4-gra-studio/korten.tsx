'use client';

import { Segment } from '@scout/visning-utseende';
import { useState } from 'react';
import { graStudio as ord, rorelseSaknas, spelasInte } from '../../../texter/gra-studio.ts';
import { kartan } from '../../../texter/kartan.ts';
import type { Spellage } from '../3-rorelser/dockscen.ts';
import type { Vald } from '../3-rorelser/grannar.ts';
import { type Ruta, rutnatet, rutorna } from '../3-rorelser/karta.ts';
import { Forklaring } from '../3-rorelser/ruta.tsx';
import { Rutnat } from '../3-rorelser/rutnat.tsx';
import { Rutrad } from '../3-rorelser/rutrad.tsx';
import type { Dockhallare } from './dockhallaren.ts';
import { HANDERNA, ovrigaRutor, type Tryck, trycket, URVALET } from './kortval.ts';
import { spelarListans } from './ledklipp.ts';
import { Vagval } from './vagval.tsx';

const VAL = HANDERNA.map((nr) => ({ varde: String(nr), namn: ord.hand(nr) }));

/** Hur det gick med det senaste trycket, i hela meningar. Ett tryck är en enda rörelse, så saknas något är det `vald`. */
function gick(lage: Spellage, vald: Vald): readonly string[] {
  if (lage.slag === 'spelar' || lage.slag === 'klar') {
    const { slag, namn, saknas, utanDocka } = lage;
    return [
      ...(namn.length > 0 ? [slag === 'spelar' ? kartan.spelar(namn) : kartan.spelat(namn)] : []),
      ...(utanDocka ? [kartan.utanDocka] : []),
      ...(saknas.length > 0 ? [rorelseSaknas(vald)] : []),
    ];
  }
  if (lage.slag === 'fel') return [lage.mening];
  return lage.slag === 'hamtar' ? [kartan.hamtar] : [];
}

type Val = {
  rutor: readonly Ruta[];
  dockan: Dockhallare;
  dockaVald: boolean;
  harDockfiler: boolean;
  /** Meningen om varför dockan som står framme inte kan dela, annars null. */
  hinder: string | null;
};

/** Tryck på en ruta, och dockan delar just det kortet på bordet som redan visas. Bara läsning. */
export function Korten({ rutor, dockan: { lage, varv, spela }, dockaVald, harDockfiler, hinder }: Val) {
  const [hand, setHand] = useState('1');
  /** Rutan man tryckte på senast. Utan väg spelades inget, och skälet säger varför. */
  const [tryckt, setTryckt] = useState<({ readonly ruta: Ruta } & Tryck) | null>(null);

  const { nat } = rutnatet(rutor, 'giv', Number(hand));
  const ovriga = ovrigaRutor(rutor, Number(hand));
  const iNatet = rutorna(nat).some(({ id }) => id === tryckt?.ruta.id);
  // Raden och vägarna hör till en ruta som syns. Det som spelas går klart ändå.
  const vald = iNatet || ovriga.some(({ id }) => id === tryckt?.ruta.id) ? tryckt : null;

  const spelaVagen = (den: Vald): void => {
    setTryckt({ ruta: den.ruta, vag: den.vag, skal: null });
    spela?.([den]);
  };
  const valj = (id: string): void => {
    const ruta = rutor.find((en) => en.id === id);
    if (!ruta) return;
    const gav = trycket(ruta);
    if (gav.vag) spelaVagen({ ruta, vag: gav.vag });
    else setTryckt({ ruta, ...gav });
  };

  const gar = dockaVald && hinder === null;
  const detSomHande = (): readonly string[] => {
    if (!gar || !vald) return [];
    if (!vald.vag) return [spelasInte(vald.ruta, vald.skal)];
    if (!harDockfiler) return [ord.dockanInteHar];
    if (!spela) return [ord.bordetInteFramme];
    const listans = spelarListans(vald.vag.klipp.flatMap(({ rad }) => rad ?? []));
    return [...gick(lage, { ruta: vald.ruta, vag: vald.vag }), ...(listans ? [ord.spelarListans] : [])];
  };
  const raderna = detSomHande();
  const vagval = vald?.vag ? <Vagval vald={{ ruta: vald.ruta, vag: vald.vag }} onSpela={spela && spelaVagen} /> : null;
  return (
    // isolate: på en smal skärm följer scenen med överst, och tabellens rubriker ska gå under den.
    <section
      data-spelning={lage.slag}
      data-spelade={'spelade' in lage ? lage.spelade.join(' ') : ''}
      data-varv={varv}
      className="isolate flex min-w-0 flex-col gap-4 **:scroll-mb-24"
    >
      <div>
        <h2 className="text-lg">{ord.korten.rubrik}</h2>
        <p className="mt-1 text-base text-svag">{dockaVald ? (hinder ?? ord.korten.rad) : ord.valjDocka}</p>
        {dockaVald && !harDockfiler ? <p className="mt-1 text-base text-varning">{ord.dockanInteHar}</p> : null}
      </div>
      {gar ? (
        <>
          {/* Fyra i rad, eller två och två när raden är för smal. Annars hade den fjärde handen stått ensam på en egen rad. */}
          <div className="@container">
            <div className="[&_fieldset>div]:grid-cols-2 @xs:[&_fieldset>div]:grid-cols-4">
              <Segment etikett={ord.valjHand} val={VAL} valt={hand} onByt={setHand} />
            </div>
          </div>
          <Forklaring />
          {nat ? (
            // Rutnätet går 4 punkter utanför sin plats, och hade annars synts bredvid scenen på en smal skärm.
            <div className="min-w-0 px-1">
              <Rutnat namn={kartan.rutnat(kartan.stadier.giv)} nat={nat} kolumn={kartan.kort} urval={URVALET} vald={vald?.ruta.id ?? null} onVal={valj} />
            </div>
          ) : null}
          {iNatet ? vagval : null}
          <div>
            <h3 className="mb-3 text-base font-medium">{kartan.ovrigt}</h3>
            <Rutrad namn={kartan.ovrigt} rutor={ovriga} urval={URVALET} vald={vald?.ruta.id ?? null} onVal={valj} />
          </div>
          {iNatet ? null : vagval}
        </>
      ) : null}
      {/* Följer med längst ned, så att svaret syns vilken ruta man än trycker på. */}
      <output className={`sticky bottom-0 z-20 flex flex-col gap-1 bg-bakgrund text-base text-pretty ${raderna.length > 0 ? 'border-t border-linje py-3' : ''}`}>
        {raderna.map((rad) => (
          <span key={rad}>{rad}</span>
        ))}
      </output>
    </section>
  );
}
