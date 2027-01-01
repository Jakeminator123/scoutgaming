'use client';

import type { Personkort } from '@scout/innehall-personer/format';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import { Dialog, Falt, Ikonknapp, Knapp, Vantar } from '@scout/visning-utseende';
import { Kryss } from '@scout/visning-utseende/ikoner';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Dockbeskedet } from '../../../delar/dockbeskedet.tsx';
import { Felmening } from '../../../delar/felmening.tsx';
import { Filmottagning } from '../../../delar/filmottagning.tsx';
import { skapaUppladdning } from '../../../delar/uppladdning.ts';
import { studioadress } from '../../../steg.ts';
import { taEmotDocka as ord } from '../../../texter/docka.ts';
import { uppladdning as filord } from '../../../texter/uppladdning.ts';
import { dockadress, type Dockfel, provaIFliken, skapaDockforsok } from './dockforsok.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};
const BILDTYPER = ['image/png', 'image/jpeg', 'image/webp'];
const FLEST_BILDER = 3;

/** Dockans fil är uppe. Dess person ändras inte mer. */
type Uppe = { fil: string; person: string | null };

/** Raden Färdig docka: Ta emot en docka, och rutan med namnet, filen och frågan om en verklig person syns. */
export function TaEmot({ personer }: { personer: readonly Personkort[] }) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [oppen, setOppen] = useState(false);
  const [arbetar, setArbetar] = useState(false);
  return (
    <>
      <Knapp disabled={!levande} onClick={() => setOppen(true)}>
        {ord.knapp}
      </Knapp>
      <Dialog oppen={oppen} onStang={() => setOppen(false)} arbetar={arbetar} rubrik={ord.rubrik}>
        <Innehall personer={personer} arbetar={arbetar} onArbetar={setArbetar} />
      </Dialog>
    </>
  );
}

/** Finns bara medan rutan är öppen, så att inget ligger kvar till nästa docka. */
function Innehall({ personer, arbetar, onArbetar }: { personer: readonly Personkort[]; arbetar: boolean; onArbetar(nu: boolean): void }) {
  const [namn, setNamn] = useState('');
  const [fel, setFel] = useState<Dockfel | null>(null);
  const [bildfel, setBildfel] = useState<string | null>(null);
  const [uppe, setUppe] = useState<Uppe | null>(null);
  const [bilder, setBilder] = useState<readonly File[]>([]);
  /** Bilderna som redan är uppe, med sin fils id. Ett försök till skickar bara resten. */
  const [skickade] = useState(() => new Map<File, string>());
  const [forsok] = useState(() => skapaDockforsok());
  const [uppladdning] = useState(() => skapaUppladdning({ visa: () => {} }));
  const falt = useRef<HTMLInputElement>(null);
  useEffect(() => () => uppladdning.avbryt(), [uppladdning]);

  const felINamnet = fel === 'namnet' || fel === 'personens_namn';
  const nekaNamnet = (vilket: Dockfel): void => {
    setFel(vilket);
    falt.current?.focus();
  };

  /** Bilderna en i taget, och sedan frågan. Vid ett ja byts sidan, och rutan är låst till dess. */
  const skicka = async ({ fil, person }: Uppe): Promise<void> => {
    if (renatNamn(namn) === null) return nekaNamnet('namnet');
    setFel(null);
    setBildfel(null);
    onArbetar(true);
    const egna = person === null ? [] : bilder;
    for (const bild of egna) {
      if (skickade.has(bild)) continue;
      const utfall = await uppladdning.starta(bild, { slag: 'personer', person });
      if (utfall.lage === 'klar') skickade.set(bild, utfall.fil.id);
      else {
        onArbetar(false);
        if (utfall.lage === 'fel') setBildfel(filord.fel[utfall.fel]('personer'));
        return;
      }
    }
    const utfall = await forsok({ namn, fil, person, bilder: egna.map((bild) => skickade.get(bild)!) });
    if (utfall.lage === 'pagar') return;
    // En hel sidladdning: steg 2 har en egen säkerhetsregel för 3D.
    if (utfall.lage === 'klar') return location.assign(studioadress(dockadress(utfall.dealer, fil)));
    onArbetar(false);
    if (utfall.fel === 'saknas') setUppe(null);
    if (utfall.fel === 'namnet' || utfall.fel === 'personens_namn') nekaNamnet(utfall.fel);
    else setFel(utfall.fel);
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Fältet har inget name och ligger inte i något formulär: då kan namnet aldrig hamna i sidans adress. */}
      <Falt
        ref={falt}
        etikett={ord.namn}
        hjalp={ord.hjalp}
        fel={felINamnet ? ord.fel[fel] : undefined}
        value={namn}
        onChange={({ target }) => {
          setNamn(target.value);
          setFel(null);
        }}
        // Är det oklart om dockan togs emot ska samma fråga ställas igen, med samma namn.
        readOnly={arbetar || fel === 'oklart'}
        autoComplete="off"
        spellCheck={false}
        required
      />
      {uppe === null ? (
        <Filmottagning
          slag="dockor"
          rubrik={ord.fil}
          personer={personer.flatMap(({ id, namn: personens, lage }) => (lage === 'klar' && personens !== null ? [{ id, namn: personens }] : []))}
          knapp={ord.taEmot}
          utanPerson={ord.utanPerson}
          prova={async (fil) => {
            const { nekad, meningar, valjSen } = await provaIFliken(fil);
            const svar = (
              <div className="flex min-w-0 flex-col gap-2">
                <Dockbeskedet nekad={nekad} meningar={meningar} gron={ord.gron} />
                {valjSen ? <p className="text-base text-svag">{ord.storlekSen}</p> : null}
              </div>
            );
            return { nekad, svar };
          }}
          fore={() => {
            if (renatNamn(namn) !== null) return true;
            nekaNamnet('namnet');
            return false;
          }}
          mer={(person) => (person === null ? null : <Bilder bilder={bilder} onByt={setBilder} />)}
          onKlar={(fil, person) => {
            const nu = { fil: fil.id, person };
            setUppe(nu);
            void skicka(nu);
          }}
        />
      ) : arbetar ? (
        <Vantar namn={ord.startar} />
      ) : (
        <div className="flex min-w-0 flex-col items-start gap-3">
          <p className="text-md">{ord.mottagen}</p>
          {uppe.person === null ? null : <Bilder bilder={bilder} onByt={setBilder} />}
          <Knapp onClick={() => void skicka(uppe)}>{ord.igen}</Knapp>
        </div>
      )}
      {fel === null || felINamnet ? null : <Felmening>{ord.fel[fel]}</Felmening>}
      {bildfel === null ? null : <Felmening>{bildfel}</Felmening>}
    </div>
  );
}

/** Högst tre bilder av personen. De ligger kvar i fliken tills dockans fil är uppe. */
function Bilder({ bilder, onByt }: { bilder: readonly File[]; onByt(nya: readonly File[]): void }) {
  const valjare = useRef<HTMLInputElement>(null);
  const [fel, setFel] = useState<string | null>(null);
  const ta = (nya: readonly File[]) => {
    const alla = [...bilder, ...nya.filter(({ type }) => BILDTYPER.includes(type))];
    setFel(nya.some(({ type }) => !BILDTYPER.includes(type)) ? ord.bilder.felTyp : alla.length > FLEST_BILDER ? ord.bilder.forManga : null);
    onByt(alla.slice(0, FLEST_BILDER));
  };
  return (
    <section aria-label={ord.bilder.rubrik} className="flex min-w-0 flex-col items-start gap-3">
      <div>
        <p className="text-base font-medium">{ord.bilder.rubrik}</p>
        <p className="text-sm text-svag">{ord.bilder.rad}</p>
      </div>
      {bilder.length === 0 ? null : (
        <ul className="w-full divide-y divide-linje">
          {bilder.map((bild, plats) => (
            <li key={`${plats} ${bild.name} ${bild.lastModified}`} className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-base wrap-anywhere">{bild.name}</span>
              <Ikonknapp namn={ord.bilder.taBort(plats + 1)} ikon={<Kryss aria-hidden />} onClick={() => onByt(bilder.filter((en) => en !== bild))} />
            </li>
          ))}
        </ul>
      )}
      <input
        ref={valjare}
        type="file"
        hidden
        multiple
        accept={BILDTYPER.join(',')}
        onChange={({ target }) => {
          const nya = [...(target.files ?? [])];
          target.value = '';
          ta(nya);
        }}
      />
      {bilder.length < FLEST_BILDER ? <Knapp onClick={() => valjare.current?.click()}>{ord.bilder.valj}</Knapp> : null}
      {fel === null ? null : <Felmening>{fel}</Felmening>}
    </section>
  );
}
