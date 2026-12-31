import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { Bordsbild, Handbild, Rutbild } from './bordsvy.ts';
import { Delning, Sidorna, UTFALLET, Utfallsord } from './Delning.tsx';
import { Kortrad } from './Kortbild.tsx';
import { FILT, handmatt, handsteg, KANT, platslage, YTA } from './matt.ts';
import { rutinsats, rutnamn, rutnummer, type Skarm, synligtNummer, TOMMA_RUTOR } from './skarm.ts';
import type { Utfall } from './regler.ts';
import type { Bordstexter } from './texter.ts';

// Ett enda träd med två ordningar. Klasser utan villkor är telefonens. min-[861px] är datorn, max-[376px] den smalaste telefonen.
// Talen står i matt.ts, och prov/matt.test.ts fäller ett som skiljer sig.
// På dator ligger rutan på filten, och dess kort ett steg in från rutans mitt. Hand 2 ligger till höger om hand 1, och hand 3 och 4 under.
const RUTAN = 'flex min-h-[72px] w-[44px] flex-col items-center gap-1 max-[376px]:w-1/4 '
  + 'min-[861px]:absolute min-[861px]:top-(--y) min-[861px]:left-(--x) min-[861px]:block min-[861px]:min-h-0 min-[861px]:w-auto min-[861px]:-translate-1/2';
const HANDERNA = 'flex flex-col gap-1 min-[861px]:absolute min-[861px]:top-[calc(50%+var(--dy))] min-[861px]:left-[calc(50%+var(--dx))] '
  + 'min-[861px]:grid min-[861px]:w-max min-[861px]:-translate-1/2 min-[861px]:grid-cols-[repeat(var(--kolumner),auto)] min-[861px]:gap-x-[calc(var(--kort)*0.25)] min-[861px]:gap-y-[14px]';
function laget(ruta: number): CSSProperties {
  const { x, y } = platslage(ruta), steg = handsteg(ruta);
  return { '--x': `${x}%`, '--y': `${y}%`, '--dx': `${steg.x}cqw`, '--dy': `${steg.y}cqw` } as CSSProperties;
}
/** Korten blir smalare när händerna är många eller långa. hander har hand 1 sist. */
function handernas(hander: Rutbild['hander']): CSSProperties {
  const { kolumner, granser } = handmatt(hander.map(({ kort }) => kort.length).toReversed());
  return { '--kolumner': kolumner, '--kort': `min(${granser.map(({ cqw, px }) => `${cqw}cqw + ${px}px`).join(', ')})` } as CSSProperties;
}

function Filten(): ReactElement {
  const { rx, ry } = FILT, mitt = YTA.b / 2;
  const bage = (inat: number): string => `M ${mitt + rx - inat} ${KANT} A ${rx - inat} ${ry - inat} 0 0 1 ${mitt - rx + inat} ${KANT}`;
  return (
    <svg aria-hidden viewBox={`0 0 ${YTA.b} ${YTA.h}`} fill="none" className="absolute inset-0 hidden size-full min-[861px]:block">
      <path d={`${bage(0)} Z`} className="fill-bordsgron" />
      <path d={bage(34)} className="stroke-skrift/25" strokeWidth="2" />
      {/* Kanten sist: den täcker linjens ändar. */}
      <path d={`${bage(0)} Z`} className="stroke-upphojd" strokeWidth="44" strokeLinejoin="round" />
    </svg>
  );
}

function Summa({ text, iTur = false }: { text: string; iTur?: boolean }): ReactElement | null {
  if (text === '') return null;
  return (
    <span data-summa aria-current={iTur || undefined} className={klassnamn('min-w-7 rounded-full px-1 text-center font-tal text-sm font-semibold min-[861px]:px-2', iTur ? 'bg-accent text-pa-accent' : 'bg-bakgrund text-skrift')}>
      {text}
    </span>
  );
}

/**
 * Summan med handens utfall. På dator står ordet under summan när handen är ensam på sin ruta. Delade händer ryms bara med
 * tecknet, och det gör också rutorna på telefon: där står ordet vid den stora handen. Skärmläsaren får alltid ordet.
 */
function Utfallsbricka({ summa, utfall, ord, ensam }: { summa: string; utfall: Utfall; ord: Bordstexter; ensam: boolean }): ReactElement {
  return (
    <span
      className={klassnamn(
        'flex items-center rounded-full bg-bakgrund px-[3px] font-tal text-xs leading-4 font-semibold ring-1 ring-current', UTFALLET[utfall].farg,
        ensam && 'min-[861px]:flex-col min-[861px]:rounded-md min-[861px]:px-1',
      )}
    >
      <span data-summa>{summa}</span>
      <Utfallsord utfall={utfall} ord={ord} className={ensam ? 'sr-only min-[861px]:not-sr-only' : 'sr-only'} />
    </span>
  );
}

/** Högst fem marker syns. Beloppet står bredvid. */
function Marker({ antal }: { antal: number }): ReactElement {
  return (
    <svg viewBox="0 0 40 40" className="size-[36px]">
      {Array.from({ length: antal }, (_, i) => (
        <ellipse key={i} cx="20" cy={27 - i * 4} rx="16" ry="8" className="fill-accent stroke-bakgrund" />
      ))}
      <ellipse cx="20" cy={31 - antal * 4} rx="10" ry="4.5" strokeWidth="1.5" strokeDasharray="4 2" className="fill-none stroke-pa-accent" />
    </svg>
  );
}

/** onRuta finns bara när rutan går att trycka på. lyser: den som inte har en ruta ska se vilka som går att ta. */
function Ruta({ ruta, ord, lyser, vantar, onRuta }: {
  ruta: Rutbild; ord: Bordstexter; lyser: boolean; vantar: boolean; onRuta: ((ruta: number) => void) | undefined;
}): ReactElement {
  const { agare, ledig, marker, redo, borta, vald } = ruta;
  const klass = klassnamn(
    'grid size-[44px] place-items-center rounded-full border-2 border-svag/75 bg-bakgrund/25 font-tal text-md text-skrift min-[861px]:size-[max(44px,4.5cqw)]',
    agare === 'annan' && !ledig && 'border-skrift/80 bg-bakgrund/50', redo && 'border-godkant', (agare === 'jag' || vald) && 'border-accent', borta && 'opacity-60',
    onRuta && 'cursor-pointer hover:bg-bakgrund/60', onRuta && lyser && 'border-accent/80 bg-accent/10',
  );
  const inne = (
    <>
      <span className="sr-only">{rutnamn(ruta, ord)}</span>
      <span aria-hidden>{marker.length > 0 ? <Marker antal={marker.length} /> : synligtNummer(ruta.ruta)}</span>
    </>
  );
  if (!onRuta) return <div className={klass}>{inne}</div>;
  return (
    <button type="button" aria-pressed={vald} aria-disabled={vantar || undefined} onClick={() => { if (!vantar) onRuta(ruta.ruta); }} className={klass}>{inne}</button>
  );
}

/**
 * På dator korten med summan på nederkanten, så att den aldrig döljer en valör. På telefon bara summan. Den tar plats på bredden
 * men inte på höjden, så två summor aldrig möts. gomd: bara för skärmläsaren på telefon.
 */
function Hand({ hand, ord, ensam, gomd }: { hand: Handbild; ord: Bordstexter; ensam: boolean; gomd: boolean }): ReactElement {
  const { utfall } = hand;
  return (
    <div data-hand={hand.handNr} data-utfall={utfall ?? undefined} style={{ '--nr': hand.handNr } as CSSProperties} className={klassnamn('flex flex-col items-center min-[861px]:order-(--nr)', gomd && 'sr-only min-[861px]:not-sr-only')}>
      {ensam ? null : <span className="sr-only">{ord.delning.hand(hand.handNr)}</span>}
      <Kortrad kort={hand.kort} ord={ord} className="hidden min-[861px]:flex" />
      <div className={klassnamn('flex items-start min-[861px]:z-10 min-[861px]:h-0 min-[861px]:-translate-y-[8px]', utfall && ensam && 'min-[861px]:-translate-y-[10px]')}>
        {utfall ? <Utfallsbricka summa={hand.summa} utfall={utfall} ord={ord} ensam={ensam} /> : <Summa text={hand.summa} iTur={hand.iTur} />}
      </div>
    </div>
  );
}

/**
 * En delad ruta visar en summa i taget på telefon, den aktuella eller hand 1, så att bordet inte växer när handen delas. De
 * andra står i raden vid den stora handen. Utfallen syns alla, utom när den raden redan har dem.
 */
const gomd = ({ hander }: Rutbild, { handNr, aktuell, utfall }: Handbild, iRaden: boolean): boolean =>
  hander.length > 1 && (utfall ? iRaden : !aktuell && (handNr !== 1 || hander.some((hand) => hand.aktuell)));

/**
 * Bordet utan 3D. Bara rutorna i bildens konsol är knappar, och utan onRuta ingen. Medan ett tryck är på väg står de kvar men
 * väntar. konsol ligger längst ner i båda ordningarna.
 */
export function PlattBord({ bild, skarm: { stor }, ord, vantar = false, onRuta, konsol }: {
  bild: Bordsbild | null; skarm: Skarm; ord: Bordstexter; vantar?: boolean; onRuta?: ((ruta: number) => void) | undefined; konsol?: ReactNode;
}): ReactElement {
  const rutor = bild?.rutor ?? TOMMA_RUTOR;
  const pengar = (oren: number): string => belopp(oren, bild?.valuta, bild?.sprak);
  const storRuta = stor && rutor[stor.ruta], delad = storRuta ? storRuta.hander.length > 1 : false;
  const sitter = rutor.some(({ agare }) => agare === 'jag');
  /** Telefonen har inget belopp vid rutan. Före korten står det där handen kommer att ligga. */
  const satsad = stor ? undefined : rutor.find(({ agare, vald }) => agare === 'jag' && vald);
  return (
    <>
      {/* På dator högst så brett att konsolen också ryms på höjden, men aldrig smalare än den minsta datorns bord. */}
      <div className="@container mx-auto w-full min-[861px]:max-w-[max(829px,calc((100svh-17rem)*2))]">
        <div className="relative flex flex-col gap-4 rounded-xl bg-bordsgron py-4 min-[861px]:block min-[861px]:aspect-2/1 min-[861px]:bg-transparent min-[861px]:py-0">
          <Filten />
          <div data-dealer className="relative flex flex-col items-center gap-1 [--kort:56px] min-[861px]:absolute min-[861px]:inset-x-0 min-[861px]:top-[13%] min-[861px]:[--kort:5cqw]">
            <div className="flex min-h-6 items-center gap-2 text-sm text-skrift">{ord.dealern} <Summa text={bild?.dealer.summa ?? ''} /></div>
            <Kortrad kort={bild?.dealer.kort ?? []} ord={ord} />
          </div>
          <ol className="mx-auto flex w-full max-w-[344px] justify-between max-[376px]:flex-wrap max-[376px]:justify-center min-[861px]:absolute min-[861px]:inset-0 min-[861px]:block min-[861px]:max-w-none">
            {rutor.map((ruta) => {
              const insats = rutinsats(ruta);
              return (
                <li key={ruta.ruta} data-ruta={ruta.ruta} style={laget(ruta.ruta)} className={RUTAN}>
                  <Ruta ruta={ruta} ord={ord} lyser={!sitter} vantar={vantar} onRuta={bild?.konsol.rutor.includes(ruta.ruta) ? onRuta : undefined} />
                  <div className="absolute top-full left-1/2 hidden -translate-x-1/2 text-center text-xs text-skrift min-[861px]:block">
                    {insats > 0 ? <span className="font-tal whitespace-nowrap">{pengar(insats)}</span> : null}
                    {bild ? <Sidorna ruta={ruta} bild={bild} ord={ord} className="text-2xs" /> : null}
                  </div>
                  <div style={handernas(ruta.hander)} className={HANDERNA}>
                    {ruta.hander.map((hand) => <Hand key={hand.handNr} hand={hand} ord={ord} ensam={ruta.hander.length === 1} gomd={gomd(ruta, hand, stor?.ruta === ruta.ruta)} />)}
                  </div>
                </li>
              );
            })}
          </ol>
          {/* Med delade händer säger deras rad summan och utfallet, och korten är mindre: då ryms också två rader insatser i samma höjd. */}
          <div className={klassnamn('flex min-h-[192px] flex-col items-center gap-1.5 px-4 [--kort:80px] min-[861px]:hidden', delad && '[--kort:54px]')}>
            {bild && stor && storRuta ? (
              <>
                {delad ? <Delning ruta={storRuta} ord={ord} /> : null}
                <div className="flex flex-wrap items-center justify-center gap-x-3 text-sm text-skrift">
                  <span>{delad ? ord.delning.hand(stor.hand.handNr) : storRuta.agare === 'jag' ? ord.rutor.min : rutnummer(stor.ruta, ord)}</span>
                  {delad ? null : <Summa text={stor.hand.summa} iTur={stor.hand.iTur} />}
                  {stor.hand.utfall && !delad ? (
                    <span className={klassnamn('font-semibold', UTFALLET[stor.hand.utfall].farg)}><Utfallsord utfall={stor.hand.utfall} ord={ord} /></span>
                  ) : null}
                  <span>{ord.insats} <span className="font-tal">{pengar(stor.hand.insats)}</span></span>
                  <Sidorna ruta={storRuta} bild={bild} ord={ord} className="contents" />
                </div>
                <Kortrad kort={stor.hand.kort} ord={ord} />
              </>
            ) : bild && satsad && rutinsats(satsad) > 0 ? (
              <div className="flex flex-wrap justify-center gap-x-3 text-sm text-skrift">
                <span>{ord.insats} <span className="font-tal">{pengar(rutinsats(satsad))}</span></span>
                <Sidorna ruta={satsad} bild={bild} ord={ord} className="contents" />
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {konsol}
    </>
  );
}
