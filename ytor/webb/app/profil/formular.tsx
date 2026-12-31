'use client';

import type { Profil } from '@scout/grund-konton';
import { Bekrafta, Falt, Knapp, Kort, Segment } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFragaForeUtloggning, useOsparat } from '../../delar/osparat.ts';
import { profil as texter, SPRAKNAMN } from '../../texter/spelare/profil.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { skapaSparning, sparfel, VILAR } from './spara.ts';

const SPRAKEN = (['sv', 'en'] as const).map((varde) => ({ varde, namn: SPRAKNAMN[varde] }));
const INLOGGNINGEN = `/logga-in?${new URLSearchParams({ till: '/profil' })}`;
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/** Två val och Spara. sprak är sidans språk, som byts när servern har ritat om sidan. */
export function Formular({ visningsnamn, sprak }: { visningsnamn: string; sprak: Sprak }) {
  const ord = texter[sprak];
  const router = useRouter();
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [sparat, setSparat] = useState<Profil>({ visningsnamn, sprak });
  const [valt, setValt] = useState(sparat);
  const [lage, setLage] = useState(VILAR);
  const { laddar, brist, fel } = lage;
  const namnet = useRef<HTMLInputElement>(null);
  const inloggningen = useRef<HTMLAnchorElement>(null);
  const [{ spara }] = useState(() => skapaSparning({
    visa: setLage,
    klar(profil) {
      setSparat(profil);
      setValt(profil);
      // Namnet i huvudet och alla ord ritas av servern.
      router.refresh();
    },
  }));

  const utloggad = fel?.kod === 'ej_inloggad';
  const andrat = valt.visningsnamn !== sparat.visningsnamn || valt.sprak !== sparat.sprak;
  // Den som är utloggad kan inte spara. Då är inloggningen enda vägen, och den ska inte kosta en fråga.
  const { fragar, provaLamna, lamna, stanna, aterstall } = useOsparat(andrat && !utloggad);
  useFragaForeUtloggning(provaLamna);

  // Hela läget följs, så att samma fel två gånger flyttar fokus två gånger.
  useEffect(() => {
    if (lage.brist) namnet.current?.focus();
    else if (lage.fel?.kod === 'ej_inloggad') inloggningen.current?.focus();
  }, [lage]);

  function andra(nytt: Partial<Profil>) {
    // Det som står här medan det sparas är det som skickades.
    if (laddar) return;
    setValt({ ...valt, ...nytt });
    setLage(VILAR);
    // Den som svarade Lämna men blev kvar, för att utloggningen misslyckades, får frågan igen.
    aterstall();
  }

  function skicka(handelse: SyntheticEvent) {
    handelse.preventDefault();
    void spara(valt);
  }

  return (
    <Kort className="w-full max-w-2xl p-5 sm:p-8">
      <form noValidate onSubmit={skicka} className="grid gap-6">
        {/* Ingen maxLength: då kapas det man klistrar in utan ett ord. */}
        <Falt
          ref={namnet}
          etikett={ord.namn.etikett}
          hjalp={brist ? undefined : ord.namn.hjalp}
          fel={brist ? ord.namn.brist : undefined}
          value={valt.visningsnamn}
          onChange={({ target }) => andra({ visningsnamn: target.value })}
          readOnly={laddar}
          autoComplete="nickname"
          required
        />
        <Segment etikett={ord.sprak} val={SPRAKEN} valt={valt.sprak} onByt={(nytt) => andra({ sprak: nytt })} />
        {fel ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
            <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <p>{sparfel(fel, sprak)}</p>
              {utloggad ? (
                <a
                  ref={inloggningen}
                  href={INLOGGNINGEN}
                  className="inline-flex min-h-11 items-center font-medium text-skrift underline underline-offset-4 hover:text-accent"
                >
                  {ord.loggaIn}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Knapp type="submit" slag="primar" storlek="stor" disabled={!levande} laddar={laddar} sprak={sprak} className="max-sm:w-full">
            {ord.spara}
          </Knapp>
          {/* Finns alltid, så att skärmläsaren läser upp ordet när det kommer. */}
          <output className="text-md text-godkant">{lage.sparat ? ord.sparat : null}</output>
        </div>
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
        sprak={sprak}
        onJa={lamna}
        onAvbryt={stanna}
      />
    </Kort>
  );
}
