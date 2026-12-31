'use client';

import { Bekrafta, Bildval, Falt, Knapp, Segment } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { type ReactNode, type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { felmening } from '../../delar/felmening.ts';
import { useFragaForeUtloggning, useOsparat } from '../../delar/osparat.ts';
import { Spelkort } from '../../delar/spelkort.tsx';
import { publiceringsfel } from '../../texter/fel/publicering.ts';
import { lobby } from '../../texter/spelare/lobby.ts';
import { nytt as ord } from '../../texter/spelbolag/nytt.ts';
import type { Forval, Valen } from './[bolag]/nytt/nytt.ts';
import { andrat, bytDealer, forvalt, lobbykort, NIVAER, REDO, skapaSpelforsok, type Spelval } from './spelval.ts';
import { Valbild } from './valbild.tsx';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};
const felord = felmening({ ...publiceringsfel, ...ord.fel, okant: ord.oklart, lagring: ord.oklart });
const { spraknamn } = lobby.sv.kort;
const SPRAK = (['sv', 'en'] as const).map((varde) => ({ varde, namn: spraknamn[varde] }));

/** Tre rader med bilder, tre uppgifter och kortet som spelaren får se. Allt är ifyllt från början. */
export function Spelformular({ bolag, valuta, valen, forval }: { bolag: string; valuta: string; valen: Valen; forval: Forval }) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [forst] = useState(() => forvalt(valen, forval));
  const [val, setVal] = useState(forst);
  // Bilden på kortet får sitt ljus av namnet. Den byts när fältet lämnas, annars blinkar den för varje bokstav.
  const [ljusUr, setLjusUr] = useState(forst.namn);
  const [lage, setLage] = useState(REDO);
  const { laddar, last, brist, fel } = lage;
  const namn = useRef<HTMLInputElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);

  // Efter ett oklart svar kan spelet redan vara ute, och då är frågan om att lämna utan att publicera fel.
  const { fragar, lamna, stanna, provaLamna, slapp, aterstall } = useOsparat(andrat(val, forst) && !last);
  const [forsok] = useState(() => skapaSpelforsok({
    visa: setLage,
    ga: (vag) => {
      slapp();
      // Bakåtknappen leder sedan inte tillbaka till formuläret.
      window.location.replace(vag);
    },
  }));
  useFragaForeUtloggning(provaLamna);

  // Fokus går till det som ska göras härnäst. Hela läget följs, så att samma fel två gånger flyttar fokus två gånger.
  useEffect(() => {
    if (lage.brist) namn.current?.focus();
    else if (lage.fel) knapp.current?.focus();
  }, [lage]);

  function andra(nya: Partial<Spelval>) {
    // Det som står här ska vara det som skickades, tills svaret har kommit.
    if (laddar || last) return;
    setVal({ ...val, ...nya });
    setLage(REDO);
    if (nya.scen !== undefined) setLjusUr(nya.namn ?? val.namn);
    // Den som svarade Lämna men blev kvar, för att utloggningen misslyckades, får frågan igen.
    aterstall();
  }

  function publicera(handelse: SyntheticEvent) {
    handelse.preventDefault();
    void forsok.publicera({ bolag, val, valen });
  }

  const visningen = (id: string) => valen.bakgrunder.find((en) => en.id === id)?.visning;
  const bordet = (id: string) => valen.bord.find((ett) => ett.bord.id === id)?.bord;

  return (
    <>
      <form noValidate onSubmit={publicera} className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
        <fieldset disabled={last} className="grid min-w-0 content-start gap-10 disabled:opacity-60">
          <Valrad rubrik={ord.dealer.rubrik} rad={ord.dealer.rad} under={valen.ejKlara.length > 0 ? ord.ejKlara(valen.ejKlara.join(', ')) : undefined}>
            {valen.dealers.map((en) => (
              <Bildval
                key={en.scen}
                grupp="dealer"
                bild={<Valbild bild={en.bild} visning={visningen(en.bakgrund)} bord={bordet(en.bord)} />}
                rubrik={en.namn}
                rad={en.slag === 'stillbild' ? ord.dealer.utan : undefined}
                vald={en.scen === val.scen}
                onVal={() => andra(bytDealer(val, en, valen))}
              />
            ))}
          </Valrad>
          <Valrad rubrik={ord.bakgrund}>
            {valen.bakgrunder.map(({ id, namn: rubrik, bild, visning }) => (
              <Bildval
                key={id}
                grupp="bakgrund"
                bild={<Valbild bild={bild} visning={visning} />}
                rubrik={rubrik}
                vald={id === val.bakgrund}
                onVal={() => andra({ bakgrund: id })}
              />
            ))}
          </Valrad>
          <Valrad rubrik={ord.bord}>
            {valen.bord.map(({ bild, bord }) => (
              <Bildval
                key={bord.id}
                grupp="bord"
                bild={<Valbild bild={bild} bord={bord} />}
                rubrik={bord.namn}
                vald={bord.id === val.bord}
                onVal={() => andra({ bord: bord.id })}
              />
            ))}
          </Valrad>
          <section className="grid min-w-0 gap-6">
            <h2 className="text-xl">{ord.uppgifter}</h2>
            <Falt
              ref={namn}
              etikett={ord.namn.etikett}
              fel={brist ? ord.namn.brist : undefined}
              value={val.namn}
              onChange={({ target }) => andra({ namn: target.value })}
              onBlur={() => setLjusUr(val.namn)}
              readOnly={laddar}
              autoComplete="off"
              required
            />
            <Segment etikett={ord.sprak} val={SPRAK} valt={val.sprak} onByt={(sprak) => andra({ sprak })} />
            <Segment etikett={ord.grans.etikett(valuta)} val={NIVAER} valt={val.grans} onByt={(grans) => andra({ grans })} />
          </section>
        </fieldset>
        <aside className="grid min-w-0 content-start gap-4 lg:sticky lg:top-6 lg:self-start">
          <div>
            <h2 className="text-xl">{ord.lobbyn.rubrik}</h2>
            <p className="mt-1 text-base text-svag">{ord.lobbyn.rad}</p>
          </div>
          <Spelkort spel={lobbykort(val, valuta, ljusUr)} sprak="sv" />
          {fel ? (
            <div role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
              <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <p className="min-w-0">{felord(fel)}</p>
            </div>
          ) : null}
          <Knapp ref={knapp} type="submit" slag="primar" storlek="stor" disabled={!levande} laddar={laddar} className="w-full">
            {last ? ord.igen : ord.publicera}
          </Knapp>
          <noscript>
            <p className="text-base text-svag">{ord.utanSkript}</p>
          </noscript>
        </aside>
      </form>
      <Bekrafta
        oppen={fragar}
        slag="fara"
        rubrik={ord.lamna.rubrik}
        foljder={[ord.lamna.foljd]}
        knapp={ord.lamna.knapp}
        avbryt={ord.lamna.stanna}
        onJa={lamna}
        onAvbryt={stanna}
      />
    </>
  );
}

/** En rad att välja ur, med rubrik och högst en rad text på varje sida om bilderna. */
function Valrad({ rubrik, rad, under, children }: { rubrik: string; rad?: string; under?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="font-rubrik text-xl font-medium">{rubrik}</legend>
      {rad ? <p className="mt-1 text-base text-svag">{rad}</p> : null}
      <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] sm:gap-4">
        {children}
      </div>
      {under ? <p className="mt-3 text-base text-svag">{under}</p> : null}
    </fieldset>
  );
}
