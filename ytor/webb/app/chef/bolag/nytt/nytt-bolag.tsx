'use client';

import { Bekrafta, Falt, Knapp, Kort, Lankknapp } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { felmening } from '../../../../delar/felmening.ts';
import { useFragaForeUtloggning, useOsparat } from '../../../../delar/osparat.ts';
import { nyttBolag as ord } from '../../../../texter/chef/nytt-bolag.ts';
import { bolagsfel } from '../../../../texter/fel/bolag.ts';
import { medAdress, medNamn, REDO, skapaBolagsforsok, stadat, TOMT, type Uppgifter } from './nytt-bolag.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};
const felord = felmening({ ...bolagsfel, okant: ord.oklart });

/** Två fält. Adressen följer namnet tills chefen skriver en egen. bas är webbens egen adress, utan snedstreck sist. */
export function NyttBolag({ bas }: { bas: string }) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [uppgifter, setUppgifter] = useState(TOMT);
  const [lage, setLage] = useState(REDO);
  const { laddar, brist, fel } = lage;
  const namn = useRef<HTMLInputElement>(null);
  const adress = useRef<HTMLInputElement>(null);
  const listan = useRef<HTMLAnchorElement>(null);

  const oklart = fel?.kod === 'okant';
  const upptagen = brist === 'upptagen' || fel?.kod === 'adress_upptagen';
  // Efter ett oklart svar kan bolaget redan finnas. Då är det i listan man ska titta, utan en fråga på vägen.
  const { fragar, lamna, stanna, provaLamna, slapp, aterstall } = useOsparat((uppgifter.namn + uppgifter.adress).trim() !== '' && !oklart);
  const [forsok] = useState(() => skapaBolagsforsok({
    visa: setLage,
    ga: (vag) => {
      slapp();
      // Bakåtknappen leder sedan till listan, och inte till ett tomt formulär.
      window.location.replace(vag);
    },
  }));

  // Fokus går till det som ska göras härnäst. Hela läget följs, så att samma fel två gånger flyttar fokus två gånger.
  useEffect(() => {
    if (lage.brist === 'namn') namn.current?.focus();
    else if (lage.brist || lage.fel?.kod === 'adress_upptagen') adress.current?.focus();
    else if (lage.fel?.kod === 'okant') listan.current?.focus();
  }, [lage]);

  useFragaForeUtloggning(provaLamna);

  function andra(nya: Uppgifter) {
    setUppgifter(nya);
    setLage(REDO);
    // Den som svarade Lämna men blev kvar, för att utloggningen misslyckades, får frågan igen.
    aterstall();
  }

  function skicka(handelse: SyntheticEvent) {
    handelse.preventDefault();
    const klara = stadat(uppgifter);
    setUppgifter(klara);
    void forsok.skapa(klara);
  }

  return (
    <Kort className="w-full max-w-2xl p-5 sm:p-8">
      <form noValidate onSubmit={skicka} className="grid gap-6">
        {/* readOnly medan den laddar: då är det som står här fortfarande det som skickades, och fältet behåller fokus. */}
        <Falt
          ref={namn}
          etikett={ord.namn.etikett}
          fel={brist === 'namn' ? ord.namn.brist : undefined}
          value={uppgifter.namn}
          onChange={({ target }) => andra(medNamn(uppgifter, target.value))}
          readOnly={laddar}
          autoComplete="off"
          required
        />
        <Falt
          ref={adress}
          etikett={ord.adress.etikett}
          hjalp={
            <>
              <span className="mb-0.5 block text-base text-skrift wrap-anywhere">{`${bas}/${uppgifter.adress}`}</span>
              {ord.adress.hjalp}
            </>
          }
          fel={upptagen ? ord.adress.upptagen : brist === 'adress' ? ord.adress.brist : undefined}
          value={uppgifter.adress}
          onChange={({ target }) => andra(medAdress(uppgifter, target.value))}
          readOnly={laddar}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        {fel && !upptagen ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
            <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <p>{felord(fel)}</p>
              {oklart ? (
                <Lankknapp ref={listan} href="/chef/bolag" className="mt-3">
                  {ord.tillListan}
                </Lankknapp>
              ) : null}
            </div>
          </div>
        ) : null}
        <Knapp type="submit" slag="primar" storlek="stor" disabled={!levande} laddar={laddar} className="justify-self-start max-sm:w-full">
          {ord.skapa}
        </Knapp>
        <noscript>
          <p className="text-base text-svag">{ord.utanSkript}</p>
        </noscript>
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
    </Kort>
  );
}
