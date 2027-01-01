'use client';

import { Knapp, Rullista, Segment } from '@scout/visning-utseende';
import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { Klarsvar, Uppladdningsslag } from '../filrutter.ts';
import { uppladdning as ord } from '../texter/uppladdning.ts';
import { provaFil, skapaUppladdning, type Uppladdningsfel, type Uppladdningssteg, valbara } from './uppladdning.ts';

type Lage =
  | { lage: 'valjer' | 'provar' | 'avbruten' | 'klar' } | { lage: 'duger-inte'; mening: string }
  | { lage: 'fel'; fel: Uppladdningsfel } | ({ lage: 'laddar' } & Uppladdningssteg);

/**
 * Tar emot en fil: välj eller dra, svara på om en verklig person syns, och ladda upp. personer är de som går att välja, och
 * onKlar får filen och personen när servern har sagt ja. Skärmen frågar bara. Servern avgör, också om svaret här är fel.
 */
export function Filmottagning({ slag, rubrik, personer, person: fastPerson, sort, prova, onKlar }: {
  slag: Uppladdningsslag;
  rubrik: string;
  personer: readonly { id: string; namn: string }[];
  /** Id:t på den verkliga person som alltid hör till filen här. Då ställs ingen fråga, och personer läses inte. */
  person?: string;
  /** Vad filen är, när sidan tar emot färre sorter än slaget: «en film i MP4 eller MOV». Det är prova som stoppar resten. */
  sort?: string;
  /** Läser filen innan den går att ladda upp, och ger en mening när den inte duger. Utan den prövas bara filens sort och storlek. */
  prova?: (fil: File) => Promise<string | null>;
  onKlar(fil: Klarsvar['fil'], person: string | null): void;
}) {
  const id = useId();
  const ruta = useRef<HTMLElement>(null);
  const valjare = useRef<HTMLInputElement>(null);
  const startknapp = useRef<HTMLButtonElement>(null);
  const besked = useRef<HTMLOutputElement>(null);
  /** Filen som valdes sist. */
  const senast = useRef<File>(undefined);
  const [fil, setFil] = useState<File | null>(null);
  const [svar, setSvar] = useState<'ja' | 'nej'>('ja');
  const [valdPerson, setValdPerson] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [lage, setLage] = useState<Lage>({ lage: 'valjer' });
  const [uppladdning] = useState(() => skapaUppladdning({ visa: (steg) => setLage({ lage: 'laddar', ...steg }) }));

  const laddar = lage.lage === 'laddar';
  // Slaget personer är alltid en verklig person, så där ställs ingen fråga. Det gör det inte heller när sidan vet vem det är.
  const fragas = slag !== 'personer' && fastPerson === undefined;
  const medPerson = !fragas || svar === 'ja';
  const person = fastPerson ?? valdPerson;
  const redo = !medPerson || fastPerson !== undefined || personer.some((en) => en.id === person);

  // Lämnas sidan avbryts uppladdningen.
  useEffect(() => () => uppladdning.avbryt(), [uppladdning]);

  // Knappen som hade fokus kan vara borta när uppladdningen är slut.
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    if (lage.lage === 'klar') besked.current?.focus();
    if (lage.lage === 'avbruten' || lage.lage === 'fel') startknapp.current?.focus();
  }, [lage.lage]);

  /** Varje ny fil får frågan på nytt, med Ja förvalt. Ett Nej för förra filen gäller aldrig nästa. */
  const ta = async (ny: File | undefined) => {
    if (!ny || laddar) return;
    const fel = provaFil(ny, slag);
    // Beskedet töms nu, och en tom rad ska inte ha kvar fokus.
    besked.current?.blur();
    senast.current = ny;
    setFil(fel || prova ? null : ny);
    setSvar('ja');
    setValdPerson(null);
    setLage(fel ? { lage: 'fel', fel } : { lage: prova ? 'provar' : 'valjer' });
    if (fel || !prova) return;
    const mening = await prova(ny);
    // En annan fil valdes medan den här lästes.
    if (senast.current !== ny) return;
    setFil(mening === null ? ny : null);
    setLage(mening === null ? { lage: 'valjer' } : { lage: 'duger-inte', mening });
  };

  const starta = async () => {
    if (!fil || !redo) return;
    const vem = medPerson ? person : null;
    const utfall = await uppladdning.starta(fil, { slag, person: vem });
    if (utfall.lage === 'pagar') return;
    setLage(utfall);
    if (utfall.lage !== 'klar') return;
    setFil(null);
    onKlar(utfall.fil, vem);
  };

  /** En fil som släpps bredvid rutan stoppas. Annars öppnar webbläsaren den i fliken, och sidan försvinner. */
  const dra = useEffectEvent((handelse: DragEvent) => {
    if (!handelse.dataTransfer?.types.includes('Files')) return;
    const har = !laddar && ruta.current !== null && ruta.current.contains(handelse.target as Node | null);
    // En annan ruta på sidan kan redan ha tagit den.
    if (har || !handelse.defaultPrevented) handelse.dataTransfer.dropEffect = har ? 'copy' : 'none';
    handelse.preventDefault();
    setOver(har && handelse.type === 'dragover');
    if (har && handelse.type === 'drop') void ta(handelse.dataTransfer.files[0]);
  });
  useEffect(() => {
    const flytta = (handelse: DragEvent) => dra(handelse);
    const lamna = ({ relatedTarget }: DragEvent) => {
      if (relatedTarget === null) setOver(false);
    };
    window.addEventListener('dragover', flytta);
    window.addEventListener('drop', flytta);
    window.addEventListener('dragleave', lamna);
    return () => {
      window.removeEventListener('dragover', flytta);
      window.removeEventListener('drop', flytta);
      window.removeEventListener('dragleave', lamna);
    };
  }, []);

  return (
    <section ref={ruta} aria-labelledby={`${id}-rubrik`} className="flex min-w-0 flex-col gap-5">
      <h2 id={`${id}-rubrik`} className="text-xl">
        {rubrik}
      </h2>
      <input
        ref={valjare}
        type="file"
        hidden
        accept={valbara(slag)}
        onChange={({ target }) => {
          const ny = target.files?.[0];
          // Annars går samma fil inte att välja igen.
          target.value = '';
          void ta(ny);
        }}
      />
      {/* inert medan filen skickas: då kan varken filen eller svaret bytas. */}
      <div inert={laddar} className={klassnamn('flex min-w-0 flex-col gap-5', laddar && 'opacity-60')}>
        <div
          className={klassnamn(
            'flex min-w-0 flex-col items-start gap-3 rounded-lg border border-dashed border-faltkant bg-dampad p-4 sm:p-5',
            over && 'border-accent bg-accent/10',
          )}
        >
          <p className={klassnamn('max-w-full text-md text-pretty wrap-break-word', !fil && 'text-svag')}>{fil ? fil.name : ord.vad(slag, sort)}</p>
          <Knapp onClick={() => valjare.current?.click()}>{fil ? ord.valjAnnan : ord.valj}</Knapp>
        </div>
        {fil && fragas ? (
          <Segment etikett={ord.fragan} val={[{ varde: 'ja', namn: ord.ja }, { varde: 'nej', namn: ord.nej }]} valt={svar} onByt={setSvar} />
        ) : null}
        {fil && medPerson && fastPerson === undefined && personer.length > 0 ? (
          <Rullista etikett={ord.vem} tomt={ord.valjPerson} val={personer.map((en) => ({ varde: en.id, namn: en.namn }))} valt={valdPerson} onByt={setValdPerson} />
        ) : null}
      </div>
      {fil ? (
        <div className="flex min-w-0 flex-col gap-3">
          {redo ? null : (
            <p id={`${id}-last`} className="text-base text-pretty text-svag">
              {personer.length > 0 ? ord.valjForst : `${ord.ingaPersoner}${fragas ? ` ${ord.baraNej}` : ''}`}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Knapp ref={startknapp} disabled={!redo} laddar={laddar} aria-describedby={redo ? undefined : `${id}-last`} onClick={() => void starta()}>
              {ord.laddaUpp}
            </Knapp>
            {laddar ? (
              <Knapp slag="tyst" onClick={() => uppladdning.avbryt()}>
                {ord.avbryt}
              </Knapp>
            ) : null}
          </div>
        </div>
      ) : null}
      {laddar ? (
        <progress
          aria-label={ord.forlopp}
          value={lage.andel}
          className={
            'block h-2 w-full appearance-none overflow-hidden rounded-full border-0 bg-upphojd [&::-moz-progress-bar]:bg-accent ' +
            '[&::-webkit-progress-bar]:bg-upphojd [&::-webkit-progress-value]:bg-accent'
          }
        />
      ) : null}
      {/* Finns från början, så att skärmläsaren läser det som kommer. Tom tar den ingen plats. Procenten läses ur förloppet, annars avbryter varje steg. */}
      <output ref={besked} tabIndex={-1} className="flex min-w-0 items-center gap-2 text-md text-pretty empty:absolute">
        {lage.lage === 'provar' ? ord.steg.laser : null}
        {laddar ? ord.steg[lage.steg] : null}
        {laddar && lage.steg === 'skickar' ? <span aria-hidden className="font-tal text-svag">{Math.floor(lage.andel * 100)} %</span> : null}
        {lage.lage === 'avbruten' ? ord.avbruten : null}
        {lage.lage === 'klar' ? <Klarikon aria-hidden className="size-5 shrink-0 text-godkant" /> : null}
        {lage.lage === 'klar' ? ord.klar : null}
      </output>
      {lage.lage === 'fel' || lage.lage === 'duger-inte' ? (
        <p role="alert" className="flex min-w-0 items-start gap-2 text-md text-pretty text-fel">
          <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span className="min-w-0">{lage.lage === 'fel' ? ord.fel[lage.fel](slag, sort) : lage.mening}</span>
        </p>
      ) : null}
    </section>
  );
}
