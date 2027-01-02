import type { Platspunkt } from '@scout/visning-scen3d';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { Bordsbild, Handbild, Rutbild } from './bordsvy.ts';
import { Delning, Sidorna, UTFALLET, Utfallsord } from './Delning.tsx';
import { Kortrad } from './Kortbild.tsx';
import { FILT, handmatt, handsteg, KANT, type Lage, markfarg, platslage, ringlage, scenplats, scensteg, summalagen, YTA } from './matt.ts';
import { rutinsats, rutnamn, rutnummer, type Skarm, synligtNummer, TOMMA_RUTOR } from './skarm.ts';
import type { Utfall } from './regler.ts';
import type { Bordstexter } from './texter.ts';
import { faltfarg } from './utseendeval.ts';

// Ett enda träd med två ordningar. Klasser utan villkor är telefonens. min-[861px] är datorn, max-[376px] den smalaste telefonen.
// Talen står i matt.ts, och prov/matt.test.ts fäller ett som skiljer sig.
// --steg är en procent av bordets bredd på dator: på det platta bordet en procent av rutan det ligger i, och i scenen det som
// scenen själv säger.
// På dator ligger rutan på filten, och dess kort ett steg in från rutans mitt. Hand 2 ligger till höger om hand 1, och hand 3 och 4 under.
const RUTAN = 'flex min-h-[72px] w-[44px] flex-col items-center gap-1.5 max-[376px]:w-1/4 '
  + 'min-[861px]:absolute min-[861px]:top-(--y) min-[861px]:left-(--x) min-[861px]:block min-[861px]:min-h-0 min-[861px]:w-auto min-[861px]:-translate-1/2';
const HANDERNA = 'flex flex-col gap-1 min-[861px]:absolute min-[861px]:top-[calc(50%+var(--dy))] min-[861px]:left-[calc(50%+var(--dx))] '
  + 'min-[861px]:grid min-[861px]:w-max min-[861px]:-translate-1/2 min-[861px]:grid-cols-[repeat(var(--kolumner),auto)] min-[861px]:gap-x-[calc(var(--kort)*0.25)] min-[861px]:gap-y-[14px]';
function laget(ruta: number): CSSProperties {
  const { x, y } = platslage(ruta), steg = handsteg(ruta);
  return { '--x': `${x}%`, '--y': `${y}%`, '--dx': `${steg.x}cqw`, '--dy': `${steg.y}cqw` } as CSSProperties;
}
/** Scenen bakom rutorna. `bild` är ritytan, också medan den hämtas. `ringar` är var scenen har dem, i pixlar. `filt` är bordets färg i den. */
export type Scenen = Readonly<{ bild: ReactNode; syns: boolean; ringar: readonly Platspunkt[]; filt: string }>;
/** Medan scenen syns: rutan på sin ring. Summorna följer ringen, och räknas därför härifrån. */
function iScenen(ruta: number, ringar: readonly Platspunkt[]): CSSProperties {
  const ring = ringar.find(({ plats }) => plats === scenplats(ruta)), { x, y } = ringlage(ruta);
  return (ring ? { '--x': `${ring.x}px`, '--y': `${ring.y}px` } : { '--x': `${x}%`, '--y': `${y}%` }) as CSSProperties;
}
function summanILaget(ruta: number, summa: Lage): CSSProperties {
  const ring = ringlage(ruta);
  // Höjden är halva bredden, så en procent av den är ett halvt steg.
  return { '--sx': `calc(var(--steg) * ${summa.x - ring.x})`, '--sy': `calc(var(--steg) * ${(summa.y - ring.y) / 2})` } as CSSProperties;
}
/** Korten blir smalare när händerna är många eller långa. hander har hand 1 sist. */
function handernas(hander: Rutbild['hander']): CSSProperties {
  const { kolumner, granser } = handmatt(hander.map(({ kort }) => kort.length).toReversed());
  return { '--kolumner': kolumner, '--kort': `min(${granser.map(({ cqw, px }) => `${cqw}cqw + ${px}px`).join(', ')})` } as CSSProperties;
}

/** Filtens ljus: bordets gröna under lampan, och mörkare mot kanten. Träet runt den. Utseendet har inga sådana färger. */
const SKUGGAN = '#08201a', TRAET = ['#3a2c20', '#14100d'] as const;
/**
 * Det platta bordet. På dator en halv ellips med räls av trä, dealerns ljuslist och trycket på filten. På telefon fyller filten
 * skärmens bredd, och rälsen ligger överst: dealern sitter på andra sidan.
 */
function Filten({ ord }: { ord: Bordstexter }): ReactElement {
  const { rx, ry } = FILT, mitt = YTA.b / 2;
  const bage = (inat: number): string => `M ${mitt + rx - inat} ${KANT} A ${rx - inat} ${ry - inat} 0 0 1 ${mitt - rx + inat} ${KANT}`;
  /** Trycket följer dealerns sida av bordet, mellan hennes kort och spelarnas. */
  const trycket = (bredd: number, hojd: number): string => `M ${mitt - bredd} ${KANT} A ${bredd} ${hojd} 0 0 0 ${mitt + bredd} ${KANT}`;
  return (
    <>
      <svg aria-hidden viewBox={`0 0 ${YTA.b} ${YTA.h}`} fill="none" className="absolute inset-0 hidden size-full overflow-visible min-[861px]:block">
        <defs>
          <radialGradient id="filtens-ljus" gradientUnits="userSpaceOnUse" cx={mitt} cy="300" r="720" gradientTransform="translate(0 90) scale(1 0.7)">
            <stop offset="0.1" className="[stop-color:var(--color-bordsgron)]" />
            <stop offset="1" stopColor={SKUGGAN} />
          </radialGradient>
          <linearGradient id="filtens-tra" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={TRAET[0]} />
            <stop offset="1" stopColor={TRAET[1]} />
          </linearGradient>
          <path id="filtens-rad-1" d={trycket(360, 290)} />
          <path id="filtens-rad-2" d={trycket(400, 328)} />
        </defs>
        <path d={`${bage(0)} Z`} fill="url(#filtens-ljus)" />
        <path d={bage(38)} className="stroke-accent/45" strokeWidth="2.5" />
        <g className="fill-accent font-tryck" textAnchor="middle">
          <text fontSize="46" fontWeight="700" letterSpacing="3.5" fillOpacity="0.85"><textPath href="#filtens-rad-1" startOffset="50%">{ord.filten.betalar.toUpperCase()}</textPath></text>
          <text fontSize="26" fontWeight="600" letterSpacing="2" fillOpacity="0.55"><textPath href="#filtens-rad-2" startOffset="50%">{ord.filten.stannar}</textPath></text>
        </g>
        {/* Rälsen sist: den täcker linjens ändar. Ljuslisten ligger på dealerns kant. */}
        <path d={`${bage(0)} Z`} stroke="url(#filtens-tra)" strokeWidth="46" strokeLinejoin="round" />
        <path d={`${bage(-23)} Z`} className="stroke-skrift/10" strokeWidth="2" strokeLinejoin="round" />
        <path d={`M ${mitt - rx + 26} ${KANT + 25} H ${mitt + rx - 26}`} className="stroke-accent/20" strokeWidth="14" strokeLinecap="round" />
        <path d={`M ${mitt - rx + 26} ${KANT + 25} H ${mitt + rx - 26}`} className="stroke-accent" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
      <div aria-hidden className="absolute inset-x-0 top-0 h-[58px] border-b-2 border-accent bg-bakgrund shadow-[0_0_18px] shadow-accent/35 min-[861px]:hidden">
        <div className="absolute inset-x-0 bottom-0 h-[10px]" style={{ background: `linear-gradient(${TRAET.join(', ')})` }} />
      </div>
    </>
  );
}

/** Samma tryck på telefon, mellan dealerns kort och rutorna. Det krymper bort på en låg skärm. */
function Telefontrycket({ ord }: { ord: Bordstexter }): ReactElement {
  return (
    <svg aria-hidden viewBox="0 0 340 74" className="max-h-[74px] min-h-0 w-[340px] max-w-full flex-1 fill-accent font-tryck min-[861px]:hidden">
      <path id="filtens-rad-3" d="M14 8 Q170 66 326 8" fill="none" />
      <path id="filtens-rad-4" d="M14 27 Q170 85 326 27" fill="none" />
      <g textAnchor="middle">
        <text fontSize="21" fontWeight="700" letterSpacing="1.6" fillOpacity="0.8"><textPath href="#filtens-rad-3" startOffset="50%">{ord.filten.betalar.toUpperCase()}</textPath></text>
        <text fontSize="13" fontWeight="600" letterSpacing="0.8" fillOpacity="0.55"><textPath href="#filtens-rad-4" startOffset="50%">{ord.filten.stannar}</textPath></text>
      </g>
    </svg>
  );
}

function Summa({ text, iTur = false, className }: { text: string; iTur?: boolean; className?: string }): ReactElement | null {
  if (text === '') return null;
  return (
    <span
      data-summa aria-current={iTur || undefined}
      className={klassnamn('min-w-7 rounded-full px-1 text-center font-rubrik text-sm font-semibold whitespace-nowrap tabular-nums ring-1 ring-linje min-[861px]:px-2', iTur ? 'bg-accent text-pa-accent' : 'bg-bakgrund text-skrift', className)}
    >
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
        'flex items-center rounded-full bg-bakgrund px-[3px] font-rubrik text-xs leading-4 font-semibold tabular-nums ring-1 ring-current', UTFALLET[utfall].farg,
        ensam && 'min-[861px]:flex-col min-[861px]:rounded-md min-[861px]:px-1',
      )}
    >
      <span data-summa>{summa}</span>
      <Utfallsord utfall={utfall} ord={ord} className={ensam ? 'sr-only min-[861px]:not-sr-only' : 'sr-only'} />
    </span>
  );
}

/** Insatsen som en stapel i markernas egna färger. Högst fem syns, den minsta överst. Beloppet står bredvid. */
function Marker({ marker, className }: { marker: readonly number[]; className?: string }): ReactElement {
  return (
    <svg viewBox="0 0 40 40" className={className}>
      {marker.map((mark, i) => {
        const y = 24 + marker.length * 1.6 - i * 4.4;
        return (
          // Samma marker kan ligga flera gånger, och stapeln ändras bara överst.
          <g key={i} strokeWidth="0.75" className="stroke-bakgrund/70">
            <path d={`M4 ${y}v4a16 8 0 0 0 32 0v-4`} fill={`color-mix(in srgb, ${markfarg(mark)} 62%, black)`} />
            <ellipse cx="20" cy={y} rx="16" ry="8" fill={markfarg(mark)} />
            <ellipse cx="20" cy={y} rx="13" ry="6.2" fill="none" strokeWidth="2.6" strokeDasharray="5.4 4.9" className="stroke-skrift" />
          </g>
        );
      })}
    </svg>
  );
}

/** onRuta finns bara när rutan går att trycka på. lyser: den som inte har en ruta ska se vilka som går att ta. */
function Ruta({ ruta, ord, lyser, vantar, iScen, onRuta }: {
  ruta: Rutbild; ord: Bordstexter; lyser: boolean; vantar: boolean; iScen: boolean; onRuta: ((ruta: number) => void) | undefined;
}): ReactElement {
  const { agare, ledig, marker, redo, borta, vald } = ruta;
  const klass = klassnamn(
    'grid size-[44px] place-items-center rounded-full border-2 border-svag/75 bg-bakgrund/25 font-tryck text-xl font-bold text-skrift transition-[background-color,border-color,box-shadow] duration-200 min-[861px]:size-[max(44px,calc(var(--steg)*4.5))]',
    iScen && 'min-[861px]:bg-bakgrund/50', agare === 'annan' && !ledig && 'border-skrift/80 bg-bakgrund/50', redo && 'border-godkant',
    (agare === 'jag' || vald) && 'border-accent shadow-[0_0_0_4px,0_0_22px] shadow-accent/25', borta && 'opacity-60',
    onRuta && 'cursor-pointer hover:bg-bakgrund/60', onRuta && lyser && 'border-accent/80 bg-accent/10 hover:bg-accent/25',
  );
  const inne = (
    <>
      <span className="sr-only">{rutnamn(ruta, ord)}</span>
      <span aria-hidden className="grid size-full place-items-center">{marker.length > 0 ? <Marker marker={marker} className="size-[84%]" /> : synligtNummer(ruta.ruta)}</span>
    </>
  );
  if (!onRuta) return <div className={klass}>{inne}</div>;
  return (
    <button type="button" aria-pressed={vald} aria-disabled={vantar || undefined} onClick={() => { if (!vantar) onRuta(ruta.ruta); }} className={klass}>{inne}</button>
  );
}

const SUMMAN = 'flex min-[861px]:pointer-events-none min-[861px]:absolute min-[861px]:top-[calc(50%+var(--sy))] min-[861px]:left-[calc(50%+var(--sx))] min-[861px]:z-10 '
  + 'min-[861px]:-translate-x-1/2 min-[861px]:-translate-y-[80%]';
/** Handen medan scenen syns. `summan` är var summan ligger vid korten i scenen. `stor`: korten och summorna står i den stora handen. */
type Scenhand = Readonly<{ summan: CSSProperties; stor: boolean }>;
/**
 * På dator korten med summan på nederkanten, så att den aldrig döljer en valör. På telefon bara summan. Den tar plats på bredden
 * men inte på höjden, så två summor aldrig möts. gomd: bara för skärmläsaren på telefon, och på dator när den stora handen visar
 * den. Med en scen ligger korten där, och skärmläsaren har dem kvar här eller i den stora handen.
 */
function Hand({ hand, ord, ensam, gomd, iScen }: { hand: Handbild; ord: Bordstexter; ensam: boolean; gomd: boolean; iScen: Scenhand | null }): ReactElement {
  const { utfall } = hand, alltidGomd = gomd && iScen?.stor === true;
  return (
    <div data-hand={hand.handNr} data-utfall={utfall ?? undefined} style={{ '--nr': hand.handNr } as CSSProperties} className={klassnamn('flex flex-col items-center min-[861px]:order-(--nr)', gomd && 'sr-only', gomd && !alltidGomd && 'min-[861px]:not-sr-only', iScen && !alltidGomd && 'min-[861px]:contents')}>
      {ensam ? null : <span className="sr-only">{ord.delning.hand(hand.handNr)}</span>}
      <Kortrad kort={hand.kort} ord={ord} className={klassnamn('hidden', !iScen?.stor && 'min-[861px]:flex', iScen && !iScen.stor && 'min-[861px]:sr-only')} />
      <div
        style={iScen?.summan}
        className={iScen ? SUMMAN : klassnamn('flex items-start min-[861px]:z-10 min-[861px]:h-0 min-[861px]:-translate-y-[8px]', utfall && ensam && 'min-[861px]:-translate-y-[10px]')}
      >
        {utfall ? <Utfallsbricka summa={hand.summa} utfall={utfall} ord={ord} ensam={ensam} /> : <Summa text={hand.summa} iTur={hand.iTur} />}
      </div>
    </div>
  );
}

/**
 * En delad ruta visar en summa i taget på telefon, den aktuella eller hand 1, så att bordet inte växer när handen delas. De
 * andra står i raden vid den stora handen. Utfallen syns alla, utom när den raden redan har dem. I scenen på dator gäller det
 * rutan som den stora handen visar.
 */
const gomd = ({ hander }: Rutbild, { handNr, aktuell, utfall }: Handbild, iRaden: boolean): boolean =>
  hander.length > 1 && (utfall ? iRaden : !aktuell && (handNr !== 1 || hander.some((hand) => hand.aktuell)));

/** Dealerns del av ytan på telefon, lika hög med scen som utan. På dator ligger dealerns kort direkt på bordet. */
const DELEN = 'h-[clamp(164px,calc(100svh-35rem),320px)]';
const DEALERN = 'flex flex-col items-center gap-1 pt-[58px] [--kort:52px] min-[861px]:absolute min-[861px]:inset-x-0 min-[861px]:top-[14%] min-[861px]:pt-0 min-[861px]:[--kort:5cqw]';
/** En skiva på bilden med dealerns kort eller den stora handen. På dator ligger de i var sitt övre hörn, under raden med saldot. */
const SKIVAN = 'min-[861px]:absolute min-[861px]:top-[72px] min-[861px]:w-max min-[861px]:max-w-[min(34%,26rem)] min-[861px]:glas min-[861px]:p-3.5';
/** Medan scenen syns: summan och korten i dess ena hörn. I bilden är korten små, och hennes händer kan täcka dem. */
const DEALERN_I_SCENEN = 'absolute top-[58px] left-3 flex max-w-[38%] flex-col items-start gap-1.5 [--kort:36px] min-[861px]:left-(--spacing-kant) min-[861px]:items-stretch min-[861px]:gap-2.5 min-[861px]:[--kort:clamp(52px,4.6cqw,66px)]';
/** Den stora handen på dator: i scenens andra hörn medan den syns, för där ligger ett kort över det förra. Annars har rutan dem. */
const STOR_I_SCENEN = 'min-[861px]:right-(--spacing-kant) min-[861px]:mx-0 min-[861px]:min-h-0 min-[861px]:gap-2.5 min-[861px]:[--kort:clamp(54px,6.4cqw,92px)]';

/**
 * Bordet med rutorna, summorna och insatserna i HTML. Utan scen ritas filten och korten också här. Med en scen ligger den
 * bakom, och bara medan den syns är rutornas kort gömda för ögat. Dealerns kort och den stora handen går alltid att läsa.
 * Skärmläsaren har alla kort. Bara rutorna i bildens konsol är knappar, och utan onRuta ingen. Medan ett tryck är på väg står de
 * kvar men väntar. Ytan fyller skärmens bredd. Raden med saldot ligger ovanpå den, och skivan med knapparna under.
 */
export function PlattBord({ bild, skarm: { stor }, ord, vantar = false, onRuta, scen = null }: {
  bild: Bordsbild | null; skarm: Skarm; ord: Bordstexter; vantar?: boolean; onRuta?: ((ruta: number) => void) | undefined; scen?: Scenen | null;
}): ReactElement {
  const rutor = bild?.rutor ?? TOMMA_RUTOR;
  const pengar = (oren: number): string => belopp(oren, bild?.valuta, bild?.sprak);
  const storRuta = stor && rutor[stor.ruta], delad = storRuta ? storRuta.hander.length > 1 : false;
  const sitter = rutor.some(({ agare }) => agare === 'jag');
  const syns = scen?.syns ?? false, steg = syns && scen ? scensteg(scen.ringar) : null;
  /** Före korten står insatsen där handen kommer att ligga. */
  const satsad = stor ? undefined : rutor.find((ruta) => ruta.agare === 'jag' && ruta.vald && rutinsats(ruta) > 0);
  return (
    <div
      // På telefon fortsätter scenens bord i fältet under den. Det platta bordet är alltid grönt.
      data-falt style={scen && syns ? { '--falt': faltfarg(scen.filt) } as CSSProperties : undefined}
      className={klassnamn(
        'relative flex flex-col bg-linear-to-b from-transparent from-50% to-bakgrund/55 pb-7 min-[861px]:block min-[861px]:h-[max(479px,calc(100svh-12.25rem))] min-[861px]:bg-transparent min-[861px]:bg-none min-[861px]:pb-0',
        syns ? 'bg-(--falt)' : 'bg-bordsgron',
      )}
    >
      {/* På dator fortsätter bordet som ett sken bakom skivan med knapparna. */}
      {syns ? <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-[150px] hidden h-[280px] bg-[radial-gradient(52%_60%_at_50%_45%,color-mix(in_srgb,var(--falt)_85%,var(--color-skrift)_12%),transparent)] opacity-70 min-[861px]:block" /> : null}
      {scen ? <div className={`absolute inset-x-0 top-0 ${DELEN} min-[861px]:h-full`}>{scen.bild}</div> : null}
      {/* Det platta bordet är två gånger så brett som högt, och ligger under raden med saldot. Scenen har hela ytan. */}
      <div
        style={{ '--steg': steg === null ? '1cqw' : `${steg}px` } as CSSProperties}
        className={klassnamn(
          '@container relative flex flex-col gap-3 min-[861px]:absolute min-[861px]:block',
          syns ? 'min-[861px]:inset-0' : 'min-[861px]:inset-x-4 min-[861px]:top-[64px] min-[861px]:mx-auto min-[861px]:aspect-2/1 min-[861px]:max-w-[max(829px,calc((100svh-12.25rem-64px)*2))]',
        )}
      >
        {syns ? null : <Filten ord={ord} />}
        <div className={`flex ${DELEN} flex-col items-center justify-center gap-2 min-[861px]:contents`}>
          <div data-dealer className={syns ? klassnamn(SKIVAN, DEALERN_I_SCENEN, !bild?.dealer.kort.length && 'hidden') : DEALERN}>
            <div className={klassnamn('flex min-h-6 items-center gap-2 text-sm text-skrift', syns && 'w-max rounded-full bg-bakgrund/80 pl-2.5 min-[861px]:w-auto min-[861px]:justify-between min-[861px]:gap-6 min-[861px]:bg-transparent min-[861px]:pl-0 min-[861px]:text-base')}>
              {ord.dealern} <Summa text={bild?.dealer.summa ?? ''} className={syns ? 'min-[861px]:px-2.5 min-[861px]:text-md' : undefined} />
            </div>
            <Kortrad kort={bild?.dealer.kort ?? []} ord={ord} isar={syns} />
          </div>
          {syns ? null : <Telefontrycket ord={ord} />}
        </div>
        <ol className="mx-auto flex w-full max-w-[344px] justify-between max-[376px]:flex-wrap max-[376px]:justify-center min-[861px]:absolute min-[861px]:inset-0 min-[861px]:block min-[861px]:max-w-none">
          {rutor.map((ruta) => {
            const insats = rutinsats(ruta), iRaden = stor?.ruta === ruta.ruta;
            const summorna = syns ? summalagen(ruta.ruta, ruta.hander.map(({ handNr, kort }) => ({ handNr, antal: kort.length }))) : null;
            return (
              <li key={ruta.ruta} data-ruta={ruta.ruta} style={scen && syns ? iScenen(ruta.ruta, scen.ringar) : laget(ruta.ruta)} className={RUTAN}>
                <Ruta ruta={ruta} ord={ord} lyser={!sitter} vantar={vantar} iScen={syns} onRuta={bild?.konsol.rutor.includes(ruta.ruta) ? onRuta : undefined} />
                <div className={klassnamn('absolute top-full left-1/2 mt-0.5 hidden -translate-x-1/2 text-center text-xs text-skrift min-[861px]:block', syns && 'pointer-events-none rounded-md bg-bakgrund/75 px-1.5')}>
                  {insats > 0 ? <span className="font-rubrik font-medium whitespace-nowrap tabular-nums">{pengar(insats)}</span> : null}
                  {bild ? <Sidorna ruta={ruta} bild={bild} ord={ord} className="text-2xs" /> : null}
                </div>
                <div style={syns ? undefined : handernas(ruta.hander)} className={syns ? 'flex flex-col gap-1 min-[861px]:contents' : HANDERNA}>
                  {ruta.hander.map((hand) => (
                    <Hand
                      key={hand.handNr} hand={hand} ord={ord} ensam={ruta.hander.length === 1} gomd={gomd(ruta, hand, iRaden)}
                      iScen={summorna && { summan: summanILaget(ruta.ruta, summorna.get(hand.handNr)!), stor: iRaden }}
                    />
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
        {/* På telefon korten till vänster och orden till höger om dem. På dator orden över och under korten. */}
        <div
          data-stor
          className={klassnamn(
            'mx-auto flex min-h-[162px] w-full flex-col items-center justify-center gap-1.5 px-4 [--kort:74px]', delad && '[--kort:54px]', syns ? klassnamn(SKIVAN, STOR_I_SCENEN) : 'min-[861px]:hidden',
            !stor && !satsad && 'min-[861px]:hidden',
          )}
        >
          {bild && stor && storRuta ? (
            <>
              {delad ? <Delning ruta={storRuta} ord={ord} /> : null}
              <div className="grid max-w-full grid-cols-[minmax(0,auto)_auto] items-center gap-x-4 gap-y-0.5 text-sm text-skrift min-[861px]:w-full min-[861px]:grid-cols-[1fr_auto] min-[861px]:gap-y-2.5">
                <span className="col-start-2 min-[861px]:col-start-1 min-[861px]:text-base">
                  {delad ? ord.delning.hand(stor.hand.handNr) : storRuta.agare === 'jag' ? ord.rutor.min : rutnummer(stor.ruta, ord)}
                </span>
                {delad ? null : (
                  <span className="col-start-2 flex items-center gap-2 min-[861px]:row-start-1">
                    <Summa text={stor.hand.summa} iTur={stor.hand.iTur} className="px-3 text-lg min-[861px]:order-last min-[861px]:px-2.5 min-[861px]:text-md" />
                    {stor.hand.utfall ? <span className={klassnamn('font-semibold', UTFALLET[stor.hand.utfall].farg)}><Utfallsord utfall={stor.hand.utfall} ord={ord} /></span> : null}
                  </span>
                )}
                <div className="col-start-2 min-[861px]:col-span-2 min-[861px]:col-start-1 min-[861px]:row-start-3 min-[861px]:flex min-[861px]:items-baseline min-[861px]:justify-between">
                  <span className="text-svag">{ord.insats}</span> <span className="font-rubrik font-medium whitespace-nowrap tabular-nums min-[861px]:text-md">{pengar(stor.hand.insats)}</span>
                  {/* På dator står de vid rutan. */}
                  <Sidorna ruta={storRuta} bild={bild} ord={ord} className="text-xs leading-tight min-[861px]:hidden" />
                </div>
                <Kortrad kort={stor.hand.kort} ord={ord} isar className="col-start-1 row-span-3 row-start-1 min-[861px]:col-span-2 min-[861px]:row-span-1 min-[861px]:row-start-2" />
              </div>
            </>
          ) : bild && satsad ? (
            <div className="flex items-center gap-3 text-sm text-skrift">
              <span aria-hidden><Marker marker={satsad.marker} className="size-[64px]" /></span>
              <div>
                <span className="text-svag">{ord.insats}</span> <span className="block font-rubrik text-xl font-medium whitespace-nowrap tabular-nums">{pengar(rutinsats(satsad))}</span>
                <Sidorna ruta={satsad} bild={bild} ord={ord} className="text-xs leading-tight" />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
