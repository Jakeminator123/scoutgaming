'use client';

import { Knapp, Rullista, Segment, Snurra } from '@scout/visning-utseende';
import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { Klarsvar, Uppladdningsslag } from '../filrutter.ts';
import { uppladdning as ord } from '../texter/uppladdning.ts';
import { provaFil, skapaUppladdning, type Uppladdningsfel, type Uppladdningssteg, valbara } from './uppladdning.ts';

type Lage = { lage: 'valjer' | 'avbruten' | 'klar' } | { lage: 'fel'; fel: Uppladdningsfel } | ({ lage: 'laddar' } & Uppladdningssteg);

/** Vad en egen kontroll säger om filen innan den skickas. En nekad fil går inte att skicka. */
export type Filprov = { nekad: boolean; svar: ReactNode };

/** Allt är frivilligt, och utan det gör rutan som den alltid har gjort. */
type Eget = {
  /** Knappens ord, i stället för Ladda upp. */
  knapp?: string;
  /** Varför det inte går när svaret är Ja och ingen person går att välja. */
  utanPerson?: string;
  /** Personen är redan given. Då ställs ingen fråga och visas ingen lista. */
  person?: string;
  /** Följer med ett bevis: versionen av texten som personen sa ja till. */
  textversion?: string;
  /** Prövar filen så snart den är vald, före frågan. Kastar aldrig. */
  prova?(fil: File): Promise<Filprov>;
  /** Körs vid trycket. Falskt: inget skickas, och den som äger rutan har sagt varför. */
  fore?(): boolean;
  /** Ritas under personen när filen går att skicka. */
  mer?(person: string | null): ReactNode;
};

/**
 * Tar emot en fil: välj eller dra, svara på om en verklig person syns, och ladda upp. personer är de som går att välja, och
 * onKlar får filen och personen när servern har sagt ja. Skärmen frågar bara. Servern avgör, också om svaret här är fel.
 */
export function Filmottagning({ slag, rubrik, personer, onKlar, knapp, utanPerson, person: given, textversion, prova, fore, mer }: {
  slag: Uppladdningsslag;
  rubrik: string;
  personer: readonly { id: string; namn: string }[];
  onKlar(fil: Klarsvar['fil'], person: string | null): void;
} & Eget) {
  const id = useId();
  const ruta = useRef<HTMLElement>(null);
  const valjare = useRef<HTMLInputElement>(null);
  const startknapp = useRef<HTMLButtonElement>(null);
  const besked = useRef<HTMLOutputElement>(null);
  const [fil, setFil] = useState<File | null>(null);
  const [svar, setSvar] = useState<'ja' | 'nej'>('ja');
  const [person, setPerson] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [lage, setLage] = useState<Lage>({ lage: 'valjer' });
  /** Den egna kontrollen av filen. svar är null medan den räknar. */
  const [prov, setProv] = useState<{ fil: File; svar: Filprov | null } | null>(null);
  const [uppladdning] = useState(() => skapaUppladdning({ visa: (steg) => setLage({ lage: 'laddar', ...steg }) }));

  const laddar = lage.lage === 'laddar';
  // Slaget personer är alltid en verklig person, så där ställs ingen fråga.
  const fragas = slag !== 'personer' && given === undefined;
  const medPerson = !fragas || svar === 'ja';
  const redo = !medPerson || given !== undefined || personer.some((en) => en.id === person);
  const vem = medPerson ? (given ?? person) : null;
  const provad = prova === undefined || prov?.svar?.nekad === false;

  // Lämnas sidan avbryts uppladdningen.
  useEffect(() => () => uppladdning.avbryt(), [uppladdning]);

  // Knappen som hade fokus kan vara borta när uppladdningen är slut.
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    if (lage.lage === 'klar') besked.current?.focus();
    if (lage.lage === 'avbruten' || lage.lage === 'fel') startknapp.current?.focus();
  }, [lage.lage]);

  /** Varje ny fil får frågan på nytt, med Ja förvalt. Ett Nej för förra filen gäller aldrig nästa. */
  const ta = (ny: File | undefined) => {
    if (!ny || laddar) return;
    const fel = provaFil(ny, slag);
    // Beskedet töms nu, och en tom rad ska inte ha kvar fokus.
    besked.current?.blur();
    setFil(fel ? null : ny);
    setSvar('ja');
    setPerson(null);
    setLage(fel ? { lage: 'fel', fel } : { lage: 'valjer' });
    setProv(fel || !prova ? null : { fil: ny, svar: null });
    // Ett svar om en fil som är bytt under tiden gäller inte.
    if (!fel) void prova?.(ny).then((svaret) => setProv((nu) => (nu?.fil === ny ? { fil: ny, svar: svaret } : nu)));
  };

  const starta = async () => {
    if (!fil || !redo || !provad || fore?.() === false) return;
    const utfall = await uppladdning.starta(fil, { slag, person: vem, textversion });
    if (utfall.lage === 'pagar') return;
    setLage(utfall);
    if (utfall.lage !== 'klar') return;
    setFil(null);
    setProv(null);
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
    if (har && handelse.type === 'drop') ta(handelse.dataTransfer.files[0]);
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
          ta(ny);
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
          <p className={klassnamn('max-w-full text-md text-pretty wrap-break-word', !fil && 'text-svag')}>{fil ? fil.name : ord.vad(slag)}</p>
          <Knapp onClick={() => valjare.current?.click()}>{fil ? ord.valjAnnan : ord.valj}</Knapp>
        </div>
        {prova === undefined ? null : (
          <div aria-live="polite" className="min-w-0 text-md text-pretty empty:hidden">
            {prov === null ? null : prov.svar === null ? (
              <p className="flex items-center gap-2 text-svag">
                <Snurra namn={ord.steg.sparar} />
                <span aria-hidden>{ord.steg.sparar}</span>
              </p>
            ) : (
              prov.svar.svar
            )}
          </div>
        )}
        {fil && provad && fragas ? (
          <Segment etikett={ord.fragan} val={[{ varde: 'ja', namn: ord.ja }, { varde: 'nej', namn: ord.nej }]} valt={svar} onByt={setSvar} />
        ) : null}
        {fil && provad && medPerson && given === undefined && personer.length > 0 ? (
          <Rullista etikett={ord.vem} tomt={ord.valjPerson} val={personer.map((en) => ({ varde: en.id, namn: en.namn }))} valt={person} onByt={setPerson} />
        ) : null}
        {fil && provad ? mer?.(vem) : null}
      </div>
      {fil && provad ? (
        <div className="flex min-w-0 flex-col gap-3">
          {redo ? null : (
            <p id={`${id}-last`} className="text-base text-pretty text-svag">
              {personer.length > 0 ? ord.valjForst : (utanPerson ?? `${ord.ingaPersoner}${fragas ? ` ${ord.baraNej}` : ''}`)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Knapp ref={startknapp} disabled={!redo} laddar={laddar} aria-describedby={redo ? undefined : `${id}-last`} onClick={() => void starta()}>
              {knapp ?? ord.laddaUpp}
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
        {laddar ? ord.steg[lage.steg] : null}
        {laddar && lage.steg === 'skickar' ? <span aria-hidden className="font-tal text-svag">{Math.floor(lage.andel * 100)} %</span> : null}
        {lage.lage === 'avbruten' ? ord.avbruten : null}
        {lage.lage === 'klar' ? <Klarikon aria-hidden className="size-5 shrink-0 text-godkant" /> : null}
        {lage.lage === 'klar' ? ord.klar : null}
      </output>
      {lage.lage === 'fel' ? (
        <p role="alert" className="flex min-w-0 items-start gap-2 text-md text-pretty text-fel">
          <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span className="min-w-0">{ord.fel[lage.fel](slag)}</span>
        </p>
      ) : null}
    </section>
  );
}
