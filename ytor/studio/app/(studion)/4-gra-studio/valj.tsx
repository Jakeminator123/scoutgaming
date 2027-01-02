'use client';

import { Bildval, Knapp, Rullista, Segment, Sektion } from '@scout/visning-utseende';
import Image from 'next/image';
import { type ReactNode, useState } from 'react';
import { DEALERSLAG } from '../../../dealerslag.ts';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import { egenFarg, type Scenval } from '../../../valen.ts';
import type { Andra } from './gra-studio.tsx';
import { LaggTill } from './lagg-till.tsx';
import { Utfallt } from './utfallt.tsx';

const Rutor = ({ namn, children }: { namn: string; children: ReactNode }) => (
  <fieldset className="min-w-0">
    <legend className="sr-only">{namn}</legend>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,7.5rem),1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">{children}</div>
  </fieldset>
);

const Farg = ({ farg }: { farg: string }) => <div style={{ backgroundColor: farg }} />;

function Bakgrundsbild({ visning }: { visning: NonNullable<Utbud['bakgrunder'][number]['visning']> }) {
  if (visning.slag === 'farg') return <Farg farg={visning.farg} />;
  // Den grå studion är byggd i kod och har ingen bild.
  if (visning.slag === 'studio') return <div className="bg-upphojd" />;
  // unoptimized: Next hade annars hämtat bilden från studions egen adress, där den inte finns.
  return <Image src={visning.bild} alt="" width={240} height={135} unoptimized />;
}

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
    <Sektion
      rubrik={ord.bakgrund}
      rad={gar.length < bakgrunder.length ? ord.rummenSaknas : undefined}
      atgarder={
        finnsFler ? (
          <Knapp aria-expanded={alla} onClick={() => setAlla(!alla)}>
            {alla ? ord.visaFarre : ord.visaAlla}
          </Knapp>
        ) : null
      }
    >
      <Rutor namn={ord.valjBakgrund}>
        {gar.map(({ id, namn, visning, huvud }) =>
          // Det valda syns alltid, också när en länk pekar på ett rum längre ned.
          alla || huvud || id === val.bakgrund ? (
            <Bildval key={id} grupp="bakgrund" rubrik={namn} bild={<Bakgrundsbild visning={visning} />} vald={id === val.bakgrund} onVal={() => valj(id)} />
          ) : null,
        )}
        {egen ? (
          <Bildval grupp="bakgrund" rubrik={ord.egenFarg} bild={<Farg farg={egenFarg(egen)!} />} vald={egen === val.bakgrund} onVal={() => valj(egen)} />
        ) : null}
      </Rutor>
      <div className="mt-5">
        <LaggTill farg={egen ? egenFarg(egen) : null} andra={andra} />
      </div>
    </Sektion>
  );
}

const lista = (rader: readonly { readonly id: string; readonly namn: string }[]) => rader.map(({ id, namn }) => ({ varde: id, namn }));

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

type Valjs = { val: Scenval; utbud: Utbud; andra: Andra; omDockan: string; omFilmdealern: string; provaDocka: ReactNode; provaBord: ReactNode; provaFilm: ReactNode };

/** Det man väljer: dealer, bakgrund och bord, och under Fler val sko och slask. `omDockan` är raden under Docka, `omFilmdealern` den under en vald filmdealer, `provaDocka` visas under Docka, `provaBord` under borden och `provaFilm` under Film. */
export function Valj({ val, utbud, andra, omDockan, omFilmdealern, provaDocka, provaBord, provaFilm }: Valjs) {
  // En vald filmdealer är också film. Då står dess id i valet.
  const film = val.dealer !== 'docka';
  // En länk med en annan sko eller slask ska inte gömma det.
  const andrat = val.sko !== utbud.skor[0]?.id || val.slask !== utbud.slaskar[0]?.id;
  return (
    <>
      <Sektion rubrik={ord.dealer} rad={film ? undefined : omDockan}>
        <Segment etikett={ord.valjDealer} val={DEALRAR} valt={film ? 'film' : 'docka'} onByt={(dealer) => andra({ dealer })} />
        {film ? (
          <div className="mt-6 flex min-w-0 flex-col gap-6">
            <Filmdealrarna val={val} filmdealrar={utbud.filmdealrar} andra={andra} om={omFilmdealern} />
            {provaFilm}
          </div>
        ) : (
          <div className="mt-6">{provaDocka}</div>
        )}
      </Sektion>
      <Bakgrunderna val={val} bakgrunder={utbud.bakgrunder} andra={andra} />
      <Sektion rubrik={ord.bord}>
        <Rutor namn={ord.valjBord}>
          {utbud.bord.map(({ id, namn, filt }) => (
            <Bildval key={id} grupp="bord" rubrik={namn} bild={<Farg farg={filt} />} vald={id === val.bord} onVal={() => andra({ bord: id })} />
          ))}
        </Rutor>
        <div className="mt-6">{provaBord}</div>
      </Sektion>
      <Utfallt namn={ord.flerVal} oppen={andrat}>
        <Sektion rubrik={ord.sko} className="[&>header]:mb-3">
          <Segment etikett={ord.valjSko} val={lista(utbud.skor)} valt={val.sko} onByt={(sko) => andra({ sko })} />
        </Sektion>
        <Sektion rubrik={ord.slask} className="[&>header]:mb-3">
          <Segment etikett={ord.valjSlask} val={lista(utbud.slaskar)} valt={val.slask} onByt={(slask) => andra({ slask })} />
        </Sektion>
      </Utfallt>
    </>
  );
}
