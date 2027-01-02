import { Bekrafta, Dialog, Knapp, Segment } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type CSSProperties, type ReactElement, type ReactNode, useState } from 'react';
import type { Bordsbild } from './bordsvy.ts';
import { type Dialoglage, type Dialogval, harFler, harMer, knappnyckel } from './fokus.ts';
import { markfarg } from './matt.ts';
import { rutnummer } from './skarm.ts';
import type { Kommandolage } from './spela.ts';
import { type Bordstexter, felord } from './texter.ts';
import type { Markval, Tryck } from './tryck.ts';
import { Utseende, type Utseendet } from './Utseende.tsx';

/** Det varje del av konsolen får. vidTryck gör inget medan ett annat tryck är på väg. utseende är bara bild, och går aldrig den vägen. */
export type Konsoldel = Readonly<{ bild: Bordsbild; kommando: Kommandolage; ansluten: boolean; ord: Bordstexter; vidTryck(t: Tryck): void; utseende?: Utseendet | null }>;
/** Konsolen håller reda på dialogen, för den stänger den, spärrar pektrycken och tar hand om fokus. */
type Dialogdel = Konsoldel & Readonly<{ dialog: Dialoglage | null; vidDialog(val: Dialogval | null): void }>;

/** Ett belopp utan kronor och ören där det är trångt. Skärmläsaren får alltid hela. */
export const kortBelopp = (oren: number, { valuta, sprak }: Pick<Bordsbild, 'valuta' | 'sprak'>): string =>
  (oren % 100 === 0 ? antal(oren / 100, sprak) : belopp(oren, valuta, sprak));

/** En mark uppifrån: sex ljusa fält runt kanten, och mitten i markens färg där talet står. */
function markens(mark: number): CSSProperties {
  const farg = markfarg(mark), ljus = 'var(--color-skrift)';
  return {
    background: `radial-gradient(closest-side, ${farg} 72%, color-mix(in srgb, ${farg} 65%, black) 73% 78%, transparent 79%) border-box, `
      + `repeating-conic-gradient(from -12deg, ${ljus} 0 24deg, ${farg} 24deg 60deg) border-box`,
  };
}

/** Marker på rad. En som inte går att välja syns men gör inget. tryck säger vad en mark blir. */
export function Markrad({ marker, namn, tryck, bild, kommando, ord, vidTryck, className }: Pick<Konsoldel, 'bild' | 'kommando' | 'ord' | 'vidTryck'> & {
  marker: readonly Markval[]; namn: string; tryck(mark: number): Tryck; className?: string;
}): ReactElement {
  const vantar = kommando.lage !== 'ledig', iVag = kommando.lage === 'skickar' ? knappnyckel(kommando.tryck) : null;
  return (
    <fieldset aria-label={namn} className={klassnamn('flex min-w-0 flex-wrap justify-center gap-[8px] max-[376px]:gap-[4px]', className)}>
      {marker.map(({ mark, valbar }) => {
        const nyckel = knappnyckel(tryck(mark)), text = kortBelopp(mark, bild);
        return (
          <button
            key={nyckel} type="button" data-knapp={nyckel} data-mark={mark} aria-label={`${ord.konsol.lagg} ${belopp(mark, bild.valuta, bild.sprak)}`}
            aria-disabled={vantar || !valbar || undefined} aria-busy={iVag === nyckel || undefined} onClick={() => { if (valbar) vidTryck(tryck(mark)); }}
            className={klassnamn(
              // Minsta måttet i rem: med dubbel textstorlek växer marken, så att talet ryms.
              // Ramen är osynlig, men i tvingade färger är den det enda som visar marken.
              'group/mark grid size-[48px] min-h-9 min-w-9 rounded-full border border-transparent font-rubrik text-sm font-bold text-skrift tabular-nums max-[376px]:size-[44px]',
              text.length > 4 && 'text-2xs tracking-tighter', valbar ? 'cursor-pointer' : 'cursor-not-allowed opacity-35 saturate-50',
              (iVag === nyckel || kommando.lage === 'osakert') && 'opacity-60',
            )}
          >
            {/* Bara bilden lyfts under pekaren. Själva knappen ligger still. */}
            <span
              style={markens(mark)}
              className="grid size-full place-items-center rounded-full shadow-[0_3px_8px_#0009] transition-[translate] duration-200 ease-mjuk group-not-aria-disabled/mark:group-hover/mark:-translate-y-[3px] group-not-aria-disabled/mark:group-active/mark:translate-y-0"
            >
              {text}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

/** Raden får fokus när dialogen öppnas. Då träffar ett andra Enter aldrig ett val i den. */
const borjaHar = (rad: HTMLElement | null): void => rad?.focus({ preventScroll: true });
/** Saldot, rutan som insatsen gäller och tiden som är kvar. Bordets egen rad ligger bakom dialogen. */
function Lagesrad({ bild: { saldo, valuta, sprak, sekunder }, ord, ruta = null }: Pick<Konsoldel, 'bild' | 'ord'> & { ruta?: number | null }): ReactElement {
  return (
    <span ref={borjaHar} tabIndex={-1} className="flex flex-wrap gap-x-4 rounded-sm">
      <span>{ord.saldo} <span className="font-tal text-skrift">{belopp(saldo, valuta, sprak)}</span></span>
      {ruta === null ? null : <span>{rutnummer(ruta, ord)}</span>}
      {sekunder === null ? null : <span role="timer" className="font-tal text-skrift">{sekunder} s</span>}
    </span>
  );
}

const nejet = ({ kommando, dialog, ord }: Dialogdel): string | undefined =>
  (dialog?.svar === 'nej' && kommando.lage === 'ledig' && kommando.nej ? felord(ord, kommando.nej.kod) : undefined);
/** Ovanför valen: en dialog på telefon växer uppåt, och då flyttar sig inget av dem. */
function Nej({ text }: { text: string | undefined }): ReactElement | null {
  return text === undefined ? null : <p role="alert" className="text-base text-fel">{text}</p>;
}

/** Knappen som öppnar en dialog. Den väntar som alla andra medan ett tryck är på väg. */
function Oppnar({ val, text, del: { bild, kommando, vidDialog }, className }: { val: 'fler' | 'mer'; text: string; del: Dialogdel; className?: string }): ReactElement {
  const vantar = kommando.lage !== 'ledig';
  return (
    <Knapp
      slag="tyst" sprak={bild.sprak} data-knapp={val} aria-haspopup="dialog" aria-disabled={vantar || undefined} onClick={() => { if (!vantar) vidDialog(val); }}
      className={klassnamn('min-[861px]:px-2', kommando.lage === 'osakert' && 'opacity-60', className)}
    >
      {text}
    </Knapp>
  );
}

/** Ett val i en dialog. */
function Dialogknapp({ tryck, children, del: { bild, kommando, vidTryck }, onClick }: { tryck: Tryck; children: ReactNode; del: Dialogdel; onClick?: () => void }): ReactElement {
  const nyckel = knappnyckel(tryck);
  return (
    <Knapp
      sprak={bild.sprak} data-knapp={nyckel} laddar={kommando.lage === 'skickar' && knappnyckel(kommando.tryck) === nyckel}
      aria-disabled={kommando.lage !== 'ledig' || undefined} onClick={onClick ?? (() => vidTryck(tryck))}
    >
      {children}
    </Knapp>
  );
}

/** Påfyllningen, pausen med sin fråga, Lämna bordet, och sist bakgrunden och bordet. */
export function Mer(del: Dialogdel): ReactElement | null {
  const { bild, kommando, ansluten, ord, vidTryck, dialog, vidDialog } = del, { konsol, valuta, sprak } = bild;
  if (!ansluten || !harMer(konsol)) return null;
  const stang = (): void => vidDialog(null), nej = nejet(del);
  return (
    <>
      <Oppnar val="mer" text={ord.mer.knapp} del={del} className="ml-auto min-[861px]:ml-0" />
      <Dialog oppen={dialog?.val === 'mer'} onStang={stang} rubrik={ord.mer.knapp} sprak={sprak} rad={<Lagesrad bild={bild} ord={ord} />}>
        <Nej text={nej} />
        <div className="grid gap-2">
          {konsol.pafyllning === null ? null : <Dialogknapp tryck={{ slag: 'pafyllning' }} del={del}>{ord.mer.fyllPa(belopp(konsol.pafyllning, valuta, sprak))}</Dialogknapp>}
          {konsol.paus ? <Dialogknapp tryck={{ slag: 'paus' }} del={del} onClick={() => { if (kommando.lage === 'ledig') vidDialog('paus'); }}>{ord.mer.paus}</Dialogknapp> : null}
          {konsol.lamna ? <Dialogknapp tryck={{ slag: 'lamna' }} del={del}>{ord.konsol.lamna}</Dialogknapp> : null}
        </div>
        {del.utseende ? <Utseende {...del.utseende} ord={ord.utseende} vidValt={stang} /> : null}
      </Dialog>
      <Bekrafta
        oppen={dialog?.val === 'paus'} rubrik={ord.paus.fraga} foljder={ord.paus.text} knapp={ord.paus.ja} avbryt={ord.paus.avbryt} slag="fara" sprak={sprak}
        arbetar={kommando.lage === 'skickar'} fel={nej} onJa={() => vidTryck({ slag: 'paus' })} onAvbryt={stang}
      />
    </>
  );
}

const FALTEN = ['pp', 'tp', 'alla'] as const;
/**
 * Sidoinsatserna och Alla mina rutor med en rad marker, och Rensa och Dubbla insatsen. De två sista rullar med innehållet och är
 * inte dialogens fasta knappar: på den smalaste telefonen med dubbel textstorlek hade de täckt markerna och den som har fokus.
 */
export function Flerval(del: Dialogdel): ReactElement | null {
  const [val, setVal] = useState<(typeof FALTEN)[number]>('pp');
  const { bild, ansluten, ord, dialog, vidDialog } = del, { konsol, rutor, valuta, sprak } = bild;
  if (!ansluten || !harFler(konsol)) return null;
  const markerna = { ...konsol.sido, alla: konsol.alla }, finns = FALTEN.filter((falt) => markerna[falt].length > 0);
  const valt = finns.includes(val) ? val : finns[0], ruta = valt === 'alla' ? null : konsol.insatsruta;
  const lagt = konsol.insatsruta === null ? undefined : rutor[konsol.insatsruta]?.insats;
  /** Det som redan ligger på rutan står under namnet. */
  const segmenten = finns.map((falt) => ({ varde: falt, namn: ord.fler[falt], ...(falt !== 'alla' && lagt && lagt[falt] > 0 ? { rad: belopp(lagt[falt], valuta, sprak) } : {}) }));
  return (
    <>
      <Oppnar val="fler" text={ord.fler.knapp} del={del} />
      <Dialog
        oppen={dialog?.val === 'fler'} onStang={() => vidDialog(null)} rubrik={ord.fler.knapp} sprak={sprak} rad={<Lagesrad bild={bild} ord={ord} ruta={ruta} />}
      >
        <Nej text={nejet(del)} />
        {valt === undefined ? null : (
          <>
            {finns.length > 1 ? <Segment etikett={ord.konsol.marker} val={segmenten} valt={valt} onByt={setVal} /> : <p className="text-md font-medium">{ord.fler[valt]}</p>}
            <Markrad {...del} marker={markerna[valt]} namn={ord.fler[valt]} tryck={(mark) => (valt === 'alla' ? { slag: 'alla', mark } : { slag: 'sido', falt: valt, mark })} />
          </>
        )}
        <div className="flex flex-wrap gap-2 *:grow *:basis-32 empty:hidden">
          {konsol.rensa ? <Dialogknapp tryck={{ slag: 'rensa' }} del={del}>{ord.fler.rensa}</Dialogknapp> : null}
          {konsol.dubblaInsatsen ? <Dialogknapp tryck={{ slag: 'dubblaInsatsen' }} del={del}>{ord.fler.dubbla}</Dialogknapp> : null}
        </div>
      </Dialog>
    </>
  );
}
