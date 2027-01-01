'use client';

import { Knapp, Lankknapp, Reglage } from '@scout/visning-utseende';
import { justera as ord } from '../../../texter/justera.ts';
import type { Justerlage, Justerscen } from './justerscen.ts';

/** Ungefär så långt är ett steg på tidslinjen, i sekunder. */
const STEG = 0.05;

/**
 * Tidslinjen och knapparna under bilden. Under 768 punkter finns bara Spela och Jämför med förut. Ångra är aria-disabled och inte
 * disabled när inget finns att ångra: annars tappar knappen fokus efter det sista trycket.
 */
export function Justerlinje({ lage: { tid, langd, forut, steg }, scen }: { lage: Extract<Justerlage, { slag: 'klar' }>; scen: Justerscen }) {
  // Hela steg, så att den sista rutan går att nå.
  const delar = Math.max(1, Math.round(langd / STEG));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Reglage
        etikett={ord.tiden}
        text={ord.tidenAv(tid, langd)}
        varde={tid}
        min={0}
        max={langd}
        steg={langd / delar}
        onByt={(ny) => scen.tid(ny)}
        className="max-md:hidden"
      />
      <div className="flex flex-wrap gap-2">
        <Knapp slag="primar" onClick={() => void scen.spela()}>
          {ord.spela}
        </Knapp>
        <Knapp aria-pressed={forut} onClick={() => scen.forut(!forut)}>
          {ord.jamfor}
        </Knapp>
        <Knapp
          aria-disabled={steg === 0 || undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60 max-md:hidden"
          onClick={() => steg > 0 && scen.angra()}
        >
          {ord.angra}
        </Knapp>
        <Lankknapp kommer className="max-md:hidden">
          {ord.spara}
        </Lankknapp>
      </div>
    </div>
  );
}
