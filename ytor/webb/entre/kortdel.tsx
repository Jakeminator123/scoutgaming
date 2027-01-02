'use client';

// Ett övningsbord med kort på startsidan: blackjack, baccarat eller trekortspoker. Samma ruta för alla tre, och bara orden och
// valen skiljer dem åt.
import { type Handplats, SPELPLATSER, UTFALLET } from '@scout/visning-salong/platser';
import { vyFor, type Vynamn } from '@scout/visning-salong/vyer';
import { Uppslag, varden, Vidpunkt } from '@scout/visning-uppslag';
import { Knapp } from '@scout/visning-utseende';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { Dragrad, Markerna, Minihand, Spelruta, Utfallet } from '../ovning/delar.tsx';
import { handerna, kortraden, pengarna } from '../ovning/orden.ts';
import { narNagonSatterSig } from '../ovning/platsen.ts';
import type { Kortspelet } from '../ovning/regi.ts';
import { nyttKortbord } from '../ovning/spelen.ts';
import { entre } from '../texter/spelare/entre.ts';
import { ovning } from '../texter/spelare/ovning.ts';
import type { Sprak } from '../texter/sprak.ts';

/** Filten och vem som delar ut. */
const DUKAT: Readonly<Record<Kortspelet, { bord: string; dealer: string }>> = {
  blackjack: { bord: 'grafit', dealer: 'elfenben' },
  baccarat: { bord: 'vinrod', dealer: 'grafit' },
  trekort: { bord: 'nattbla', dealer: 'grafit' },
};
/** Var kameran står. Vid blackjackbordet lutar den sig fram när korten kommer. */
const vyn = (spel: Kortspelet, spelas: boolean): Vynamn => (spel !== 'blackjack' ? spel : spelas ? 'hand' : 'plats');
const BACCARATVAL = ['spelare', 'lika', 'bank'] as const;

export function Kortdel({ spel, sprak }: { spel: Kortspelet; sprak: Sprak }) {
  const ord = ovning[sprak];
  const spelord = ord[spel];
  const platser: Readonly<Record<string, Handplats>> = SPELPLATSER[spel];
  const [bord] = useState(() => nyttKortbord(spel));
  const lage = useSyncExternalStore(bord.prenumerera, bord.las, bord.las);
  const [framme, setFramme] = useState(false);
  const given = useRef(false);

  // Bara blackjack har en plats att sätta sig på. Korten väntar på kameran, om det finns en.
  const sattSig = useEffectEvent(() => {
    if (varden.salong() && !framme) given.current = true;
    else if (lage.fas === 'satsa') void bord.dela();
  });
  useEffect(() => (spel === 'blackjack' ? narNagonSatterSig(() => sattSig()) : undefined), [spel]);

  const hander = handerna(spel, lage.visade, sprak);
  const netto = lage.fas === 'slut' || lage.utfall ? lage.netto : null;
  const las = lage.fas === 'delas';
  const dragord = 'drag' in spelord ? (spelord.drag as Readonly<Record<string, string>>) : {};
  const [forst, ...andra] = lage.fas === 'val' ? lage.drag : [];
  const vinnare = spel === 'baccarat' ? lage.utfall : (netto ?? 0) > 0 ? hander[0].plats : null;

  return (
    <Uppslag
      spelas
      niva={2}
      id={spel}
      kort
      rubrik={entre[sprak][spel].rubrik}
      ingress={entre[sprak][spel].ingress}
      tryck={spel}
      {...DUKAT[spel]}
      vy={() => vyFor(vyn(spel, lage.fas !== 'satsa'), innerWidth < innerHeight)}
      framme={(salong) => {
        setFramme(true);
        const lamna = bord.framme(salong);
        if (given.current && bord.las().fas === 'satsa') void bord.dela();
        given.current = false;
        return () => {
          setFramme(false);
          lamna();
        };
      }}
      iRummet={
        <>
          {hander.map(({ plats, varde }) => (
            <Vidpunkt key={plats} punkt={framme && varde ? platser[plats]!.summa : null}>
              <p data-vinner={vinnare === plats || undefined} className="summan korthandens-summa">{varde}</p>
            </Vidpunkt>
          ))}
          {netto === null ? null : (
            <Vidpunkt punkt={framme ? UTFALLET : null}>
              <Utfallet vinst={netto > 0}>{pengarna(netto, sprak)}</Utfallet>
            </Vidpunkt>
          )}
        </>
      }
    >
      <Spelruta sprak={sprak} marker={lage.pase.marker} insats={lage.pase.insats} rad={kortraden(spel, lage, hander, sprak)} angra={lage.fas === 'satsa' && lage.pase.insats ? bord.angra : undefined}>
        {lage.visade.length ? (
          <div className="korten-pa-sidan grid grid-cols-2 gap-4">
            {hander.map((hand) => <Minihand key={hand.plats} sprak={sprak} hand={hand} />)}
          </div>
        ) : null}
        {spel === 'baccarat' ? (
          <fieldset aria-label={ord.baccarat.falt} className="grid min-w-0 grid-cols-3 gap-2">
            {BACCARATVAL.map((val) => (
              <button key={val} type="button" disabled={las} aria-pressed={lage.val === val} onClick={() => bord.byt(val)} className="valfalt">
                {ord.baccarat.val[val]}
                <small>{ord.baccarat.ger[val]}</small>
              </button>
            ))}
          </fieldset>
        ) : null}
        <Dragrad
          las={las || (lage.fas === 'satsa' && !lage.pase.insats)}
          primar={forst ? dragord[forst]! : lage.fas === 'slut' ? spelord.igen : spelord.dela}
          onPrimar={() => void (forst ? bord.dra(forst) : bord.dela())}
        >
          {andra.length ? (
            andra.map((drag) => (
              <Knapp key={drag} storlek="stor" onClick={() => void bord.dra(drag)} className="animate-tona-in staende:px-4">
                {dragord[drag]}
              </Knapp>
            ))
          ) : (
            <Markerna sprak={sprak} kvar={bord.kvar()} las={las || lage.fas === 'val'} onTryck={bord.lagg} />
          )}
        </Dragrad>
      </Spelruta>
    </Uppslag>
  );
}
