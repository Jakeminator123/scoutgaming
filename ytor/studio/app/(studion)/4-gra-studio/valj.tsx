'use client';

import { Knapp, Rullista, Segment } from '@scout/visning-utseende';
import { type ReactNode, useState } from 'react';
import { Bakgrundsbild, Bordsfilt, Miniatyr, Miniatyrer } from '../../../delar/miniatyr.tsx';
import { DEALERSLAG } from '../../../dealerslag.ts';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import { egenFarg, type Scenval } from '../../../valen.ts';
import type { Andra } from './gra-studio.tsx';
import { LaggTill } from './lagg-till.tsx';
import { Vikrad } from './utfallt.tsx';

function Bakgrunderna({ val, bakgrunder, andra }: { val: Scenval; bakgrunder: Utbud['bakgrunder']; andra: Andra }) {
  const [alla, setAlla] = useState(false);
  // Den egna färgen ligger kvar i listan när man provar något annat.
  const [senaste, setSenaste] = useState(val.bakgrund);
  const egen = [val.bakgrund, senaste].find((id) => egenFarg(id) !== null);
  const gar = bakgrunder.flatMap(({ visning, ...rad }) => (visning ? [{ ...rad, visning }] : []));
  const finnsFler = gar.some(({ huvud }) => !huvud);
  const valj = (bakgrund: string) => {
    if (egen) setSenaste(egen);
    andra({ bakgrund });
  };
  return (
    <>
      <Miniatyrer namn={ord.valjBakgrund}>
        {gar.map(({ id, namn, visning, huvud }) =>
          // Det valda syns alltid, också när en länk pekar på ett rum längre ned.
          alla || huvud || id === val.bakgrund ? (
            <Miniatyr key={id} grupp="bakgrund" namn={namn} bild={<Bakgrundsbild visning={visning} />} vald={id === val.bakgrund} onVal={() => valj(id)} />
          ) : null,
        )}
        {egen ? (
          <Miniatyr
            grupp="bakgrund"
            namn={ord.egenFarg}
            bild={<Bakgrundsbild visning={{ slag: 'farg', farg: egenFarg(egen)! }} />}
            vald={egen === val.bakgrund}
            onVal={() => valj(egen)}
          />
        ) : null}
      </Miniatyrer>
      {gar.length < bakgrunder.length ? <p className="text-base text-svag">{ord.rummenSaknas}</p> : null}
      <div className="-mx-3 -my-2 flex flex-wrap items-center">
        {finnsFler ? (
          <Knapp slag="tyst" aria-expanded={alla} onClick={() => setAlla(!alla)}>
            {alla ? ord.visaFarre : ord.visaAlla}
          </Knapp>
        ) : null}
        <LaggTill farg={egen ? egenFarg(egen) : null} andra={andra} />
      </div>
    </>
  );
}

const lista = (rader: readonly { readonly id: string; readonly namn: string }[]) => rader.map(({ id, namn }) => ({ varde: id, namn }));
const namnet = (rader: readonly { readonly id: string; readonly namn: string }[], id: string): string | undefined => rader.find((rad) => rad.id === id)?.namn;

/** Filmdealrarna, och överst valet utan dealer. Listan finns när den första är skapad i steg 1. */
function Filmdealrarna({ val, filmdealrar, andra, om }: { val: Scenval; filmdealrar: Utbud['filmdealrar']; andra: Andra; om: string }) {
  if (filmdealrar.length === 0) return null;
  return (
    <Rullista
      etikett={ord.filmdealer}
      val={[{ varde: 'film', namn: ord.baraEgna }, ...lista(filmdealrar)]}
      valt={val.dealer}
      onByt={(dealer) => andra({ dealer })}
      hjalp={val.dealer === 'film' ? undefined : om}
    />
  );
}

const DEALRAR = DEALERSLAG.map(({ id }) => ({ varde: id, namn: ord.dealrar[id] }));

type Raden = 'dealer' | 'bakgrund' | 'bord' | 'tillbehor';
type Valjs = { val: Scenval; utbud: Utbud; andra: Andra; omDockan: string; omFilmdealern: string; provaDocka: ReactNode; provaBord: ReactNode; provaFilm: ReactNode };

/**
 * Det man väljer, som fyra rader bredvid scenen: dealer, bakgrund, bord, och sko och slask. En är öppen i taget, och det valda står på
 * raden. `omDockan` är meningen under Docka, `omFilmdealern` den under en vald filmdealer, `provaDocka` visas under Docka, `provaBord`
 * under borden och `provaFilm` under Film.
 */
export function Valj({ val, utbud, andra, omDockan, omFilmdealern, provaDocka, provaBord, provaFilm }: Valjs) {
  // En vald filmdealer är också film. Då står dess id i valet.
  const film = val.dealer !== 'docka';
  // En länk med en film, eller med en annan sko eller slask, ska inte gömma det.
  const [oppen, setOppen] = useState<Raden | null>(() => {
    if (film) return 'dealer';
    return val.sko !== utbud.skor[0]?.id || val.slask !== utbud.slaskar[0]?.id ? 'tillbehor' : 'bakgrund';
  });
  const rad = (id: Raden) => ({ rubrik: true, oppen: oppen === id, onByt: () => setOppen(oppen === id ? null : id) });
  return (
    <div className="border-t border-linje">
      <Vikrad {...rad('dealer')} namn={ord.dealer} valt={namnet(utbud.filmdealrar, val.dealer) ?? ord.dealrar[film ? 'film' : 'docka']}>
        <div className="[&_legend]:sr-only">
          <Segment etikett={ord.valjDealer} val={DEALRAR} valt={film ? 'film' : 'docka'} onByt={(dealer) => andra({ dealer })} />
        </div>
        {film ? (
          <>
            <Filmdealrarna val={val} filmdealrar={utbud.filmdealrar} andra={andra} om={omFilmdealern} />
            {provaFilm}
          </>
        ) : (
          <>
            <p className="text-base text-pretty text-svag">{omDockan}</p>
            {provaDocka}
          </>
        )}
      </Vikrad>
      <Vikrad {...rad('bakgrund')} namn={ord.bakgrund} valt={egenFarg(val.bakgrund) ? ord.egenFarg : namnet(utbud.bakgrunder, val.bakgrund)}>
        <Bakgrunderna val={val} bakgrunder={utbud.bakgrunder} andra={andra} />
      </Vikrad>
      <Vikrad {...rad('bord')} namn={ord.bord} valt={namnet(utbud.bord, val.bord)}>
        <Miniatyrer namn={ord.valjBord}>
          {utbud.bord.map((ett) => (
            <Miniatyr key={ett.id} grupp="bord" namn={ett.namn} bild={<Bordsfilt bord={ett} />} vald={ett.id === val.bord} onVal={() => andra({ bord: ett.id })} />
          ))}
        </Miniatyrer>
        {provaBord}
      </Vikrad>
      <Vikrad {...rad('tillbehor')} namn={ord.tillbehor} valt={ord.tillbehoren(namnet(utbud.skor, val.sko), namnet(utbud.slaskar, val.slask))}>
        {([['sko', ord.sko, ord.valjSko, utbud.skor], ['slask', ord.slask, ord.valjSlask, utbud.slaskar]] as const).map(([vad, rubrik, etikett, rader]) => (
          <section key={vad} className="[&_legend]:sr-only">
            <h3 className="mb-3 text-lg">{rubrik}</h3>
            <Segment etikett={etikett} val={lista(rader)} valt={val[vad]} onByt={(id) => andra({ [vad]: id })} />
          </section>
        ))}
      </Vikrad>
    </div>
  );
}
