import { belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ReactElement } from 'react';
import type { Bordsbild, Rutbild } from './bordsvy.ts';
import { kortBelopp } from './Mer.tsx';
import type { Utfall } from './regler.ts';
import { rutnummer, valorerna } from './skarm.ts';
import type { Bordstexter } from './texter.ts';

export const UTFALLET: Readonly<Record<Utfall, { tecken: string; farg: string }>> = {
  vinst: { tecken: '✓', farg: 'text-godkant' }, lika: { tecken: '=', farg: 'text-skrift' }, forlust: { tecken: '✕', farg: 'text-fel' },
};
export function Utfallsord({ utfall, ord, className }: { utfall: Utfall; ord: Bordstexter; className?: string }): ReactElement {
  return <span className="font-text whitespace-nowrap"><span aria-hidden>{UTFALLET[utfall].tecken}</span> <span className={className}>{ord.utfall[utfall]}</span></span>;
}

/**
 * Den delade rutans händer på telefon, ovanför den stora handen: numret, valörerna, summan och utfallet i ord. Ordningen är
 * numrets, som på dator. Den i tur är märkt: servern spelar det högsta numret först. Utfallets rad finns hela tiden, så att inget flyttar sig när det kommer.
 * Den stora handen byts i samma stund som en hands sista kort syns, och här går kortet att läsa också efter bytet.
 */
export function Delning({ ruta, ord }: { ruta: Rutbild; ord: Bordstexter }): ReactElement | null {
  if (ruta.hander.length < 2) return null;
  return (
    <ol data-delning aria-label={ruta.agare === 'jag' ? ord.delning.mina : rutnummer(ruta.ruta, ord)} className="flex flex-wrap justify-center gap-1 min-[861px]:justify-start">
      {ruta.hander.toReversed().map(({ handNr, kort, summa, iTur, utfall }) => (
        <li
          key={handNr} data-hand={handNr} aria-current={iTur || undefined}
          className={klassnamn('grid min-w-[58px] justify-items-center rounded-md border border-svag/75 bg-bakgrund px-1.5 py-0.5 text-2xs text-skrift', iTur && 'border-accent text-accent')}
        >
          <span>{ord.delning.hand(handNr)}</span>
          <span aria-hidden className="min-h-[1lh] font-rubrik tracking-tight">{valorerna({ kort })}</span>
          <span className="sr-only">{kort.map(({ kort: k }) => (k ? ord.kort.namn(k) : ord.kort.vant)).join(', ')}</span>
          <span data-summa className="min-h-[1lh] font-rubrik tabular-nums text-sm leading-tight font-semibold">{summa}</span>
          <span className={klassnamn('min-h-[1lh]', utfall && UTFALLET[utfall].farg)}>{utfall ? <Utfallsord utfall={utfall} ord={ord} /> : null}</span>
        </li>
      ))}
    </ol>
  );
}

/** Sidoinsatserna och försäkringen vid rutan, med utfallet när servern har sagt det. Beloppet är kort där det är trångt. */
export function Sidorna({ ruta: { ruta, insats, hander }, bild, ord, className }: { ruta: Rutbild; bild: Bordsbild; ord: Bordstexter; className?: string }): ReactElement | null {
  const forsakrat = hander.reduce((summa, { forsakring }) => summa + forsakring, 0);
  const rader = [
    ...(['pp', 'tp'] as const).map((falt) => ({
      namn: ord.fler[falt], oren: insats[falt], utfall: bild.avgjord?.sido.find((en) => en.box === ruta && en.falt === falt)?.utfall,
    })),
    { namn: ord.forsakring.namn, oren: forsakrat, utfall: undefined },
  ].filter(({ oren }) => oren > 0);
  if (rader.length === 0) return null;
  return (
    <ul className={className}>
      {rader.map(({ namn, oren, utfall }) => (
        <li key={namn} className="whitespace-nowrap">
          {namn} <span aria-hidden className="font-rubrik tabular-nums">{kortBelopp(oren, bild)}</span><span className="sr-only">{belopp(oren, bild.valuta, bild.sprak)}</span>
          {utfall ? <> <span className={UTFALLET[utfall].farg}><Utfallsord utfall={utfall} ord={ord} className="sr-only" /></span></> : null}
        </li>
      ))}
    </ul>
  );
}
