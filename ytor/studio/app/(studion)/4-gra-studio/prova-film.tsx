'use client';

import { iFoljd } from '@scout/innehall-filmklipp/foljd';
import type { Bordskort, Film, Uppspelare } from '@scout/visning-scen3d';
import { Knapp, Listrad, Marke } from '@scout/visning-utseende';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { type Egetklipp, type Klipprad, skapaEgnaKlipp } from '../../../egna-klipp.ts';
import { planera } from '../../../spelplan.ts';
import { film as ord } from '../../../texter/film.ts';

/** De klipp som går att spela efter varandra, i den ordningen, och hur många som går att spela alls. */
function ordna(rader: readonly Klipprad[]): { foljd: readonly Egetklipp[]; klara: number } {
  const klippen = rader.flatMap((rad) => (rad.lage === 'klar' ? [rad.klipp] : []));
  const { foljd } = iFoljd(klippen.flatMap((klipp) => (klipp.mote ? [{ ...klipp.mote, klipp }] : [])));
  return { foljd: foljd.map(({ klipp }) => klipp), klara: klippen.length };
}

const raden = (rad: Klipprad): { rubrik: string; under: string } => {
  if (rad.lage !== 'klar') return { rubrik: rad.filnamn, under: rad.lage === 'fel' ? (rad.mening ?? ord.fel[rad.fel]) : ord.laser };
  const { klipp } = rad;
  const under = [klipp.handling === null && ord.okantRad, klipp.gissadPlats && ord.gissad, klipp.overTaket && ord.overTaket];
  return { rubrik: ord.vad(klipp), under: under.filter(Boolean).join(' ') };
};

/**
 * Rutan för egna filmklipp. Korten är sidans: planen är gjord innan filmen startar, och hur det än går för filmen ligger korten
 * sedan där planen säger. Rutan släpper allt när den stängs.
 */
export function ProvaFilm({ uppspelare }: { uppspelare: Uppspelare | null }) {
  const [egna] = useState(() => skapaEgnaKlipp());
  const { rader, overtaliga, ensamma } = useSyncExternalStore(egna.vidAndring, egna.lage, egna.lage);
  const valjare = useRef<HTMLInputElement>(null);
  const filmen = useRef<Film | null>(null);
  /** Korten på bordet när det som spelas är klart. */
  const ligger = useRef<readonly Bordskort[]>([]);
  /** Klippen som spelas eller står kvar i bild, scenen de visas i, och det som går just nu. */
  const [visar, setVisar] = useState<{ ids: readonly string[]; scen: Uppspelare; gar: string | undefined } | null>(null);
  const [gickInte, setGickInte] = useState(false);

  /** Räknas upp av varje start och stopp, så att en start som blir klar för sent inte visar något. */
  const varv = useRef(0);
  const stoppa = () => {
    varv.current++;
    filmen.current?.stang();
    filmen.current = null;
  };
  /** Filmen bort, och korten där de ska vara. */
  const avsluta = () => {
    stoppa();
    uppspelare?.lagg({ kort: ligger.current });
  };

  const { foljd, klara } = ordna(rader);
  /** Ett klipp i bild har tagits bort eller bytts ut. Då släpps också det scenen håller av filmen. */
  const utbytt = visar !== null && visar.ids.some((id) => rader.every((rad) => rad.id !== id));
  const nu = visar?.scen === uppspelare && !utbytt ? visar : null;

  const stang = useEffectEvent(stoppa);
  useEffect(() => {
    if (!uppspelare) return;
    uppspelare.lagg({ kort: ligger.current });
    return () => {
      stang();
      // En stängd scen gör ingenting av det här. En som är kvar blir tom.
      uppspelare.lagg({ kort: [] });
    };
  }, [uppspelare]);
  useEffect(() => () => egna.tom(), [egna]);
  const slapp = useEffectEvent(avsluta);
  useEffect(() => {
    if (utbytt) slapp();
  }, [utbytt]);

  const spela = async (klippen: readonly Egetklipp[], fran: readonly Bordskort[]): Promise<void> => {
    if (!uppspelare) return;
    stoppa();
    setGickInte(false);
    const plan = planera(klippen, fran);
    ligger.current = plan.efter;
    const denna = varv.current;
    const bilden = { ids: klippen.map(({ film }) => film.adress), scen: uppspelare };
    let gar = bilden.ids[0];
    setVisar({ ...bilden, gar });
    try {
      const { videohuvud } = await import('@scout/visning-scen3d');
      if (varv.current !== denna) return;
      const film = uppspelare.film({
        led: klippen.map((klipp) => ({ klipp: klipp.film, forsta: 0, sista: klipp.rutor - 1 })),
        huvud: () => videohuvud(egna.hamta),
        kort(led, ruta) {
          if (gar !== bilden.ids[led]) setVisar({ ...bilden, gar: (gar = bilden.ids[led]) });
          return plan.kort(led, ruta);
        },
        klar: () => setVisar({ ...bilden, gar: undefined }),
      });
      filmen.current = film;
      film.spela();
    } catch {
      if (varv.current !== denna) return;
      avsluta();
      setVisar(null);
      setGickInte(true);
    }
  };

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="text-lg">{ord.rubrik}</h3>
        <p className="mt-1 text-base text-svag">{ord.rad}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-sm text-svag">
        <p>{ord.granser}</p>
        <p>{ord.namnet}</p>
        <p>{ord.stannar}</p>
      </div>
      <input
        ref={valjare}
        type="file"
        multiple
        hidden
        accept=".mp4,.json,video/mp4"
        onChange={({ target }) => {
          const filer = [...(target.files ?? [])];
          // Annars går samma fil inte att välja igen.
          target.value = '';
          void egna.lagg(filer);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Knapp onClick={() => valjare.current?.click()}>{ord.valj}</Knapp>
        <Knapp disabled={!uppspelare || foljd.length < 2} onClick={() => void spela(foljd, [])}>
          {ord.spelaAlla}
        </Knapp>
        <Knapp
          disabled={!uppspelare}
          onClick={() => {
            ligger.current = [];
            avsluta();
            setVisar(null);
          }}
        >
          {ord.tomBordet}
        </Knapp>
      </div>
      <output className="flex flex-col gap-1 text-base text-svag empty:hidden">
        {[
          !uppspelare && ord.vantar,
          overtaliga > 0 && ord.overtaliga(overtaliga),
          ensamma > 0 && ord.ensamma(ensamma),
          foljd.length > 1 && klara > foljd.length && ord.utanfor(klara - foljd.length),
          foljd.length < 2 && klara > 1 && ord.ingetIhop,
          gickInte && ord.gickInte,
        ].map((text) => (text ? <span key={text}>{text}</span> : null))}
      </output>
      {rader.length > 0 ? (
        // isolate: på en smal skärm följer scenen med överst, och radernas knappar ska gå under den.
        <ul aria-label={ord.listan} className="isolate flex min-w-0 flex-col gap-2">
          {rader.map((rad) => {
            const { rubrik, under } = raden(rad);
            return (
              <Listrad
                key={rad.id}
                rubrik={
                  <span className="flex flex-wrap items-center gap-2">
                    {rubrik}
                    {nu?.gar === rad.id ? <Marke ton="accent">{ord.spelar}</Marke> : null}
                  </span>
                }
                rad={
                  <>
                    {rad.lage === 'klar' ? <span className="block">{rad.filnamn}</span> : null}
                    <span className={rad.lage === 'fel' ? 'text-fel' : undefined}>{under}</span>
                  </>
                }
                atgarder={
                  <>
                    {rad.lage === 'klar' ? (
                      <Knapp disabled={!uppspelare} aria-label={ord.forRaden(ord.spela, rad.filnamn)} onClick={() => void spela([rad.klipp], ligger.current)}>
                        {ord.spela}
                      </Knapp>
                    ) : null}
                    <Knapp slag="tyst" aria-label={ord.forRaden(ord.taBort, rad.filnamn)} onClick={() => egna.taBort(rad.id)}>
                      {ord.taBort}
                    </Knapp>
                  </>
                }
              />
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
