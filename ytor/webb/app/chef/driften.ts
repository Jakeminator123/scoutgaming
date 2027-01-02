// Driftraden på chefens översikt: svarar spelet, och stämmer bokföringen? Ren kod, utan anrop.
import type { Bokkontroll } from '@scout/grund-planbok/bokkontroll';
import { oversikt } from '../../texter/chef/oversikt.ts';

export type Driftuppgift = { lage: 'bra' | 'oklart' | 'fel'; ord: string; kontrollerat: string | null };

/** bokforingen är null när spelservern inte svarade på den frågan. Svarar inte spelet alls säger raden bara det. */
export function driftraden({ svarar, bokforingen, nu }: { svarar: boolean; bokforingen: Bokkontroll | null; nu: number }): Driftuppgift[] {
  const { driften } = oversikt;
  const spelet: Driftuppgift = { lage: svarar ? 'bra' : 'fel', ord: svarar ? driften.svarar : driften.tyst, kontrollerat: driften.kontrollerat(tiden(nu, nu)) };
  return !svarar && bokforingen === null ? [spelet] : [spelet, bokforingsraden(bokforingen, nu)];
}

/** En avvikelse som är hittad står kvar tills en kontroll säger att den är borta, också när den senaste inte gick att göra. */
function bokforingsraden(svar: Bokkontroll | null, nu: number): Driftuppgift {
  const ord = oversikt.driften.bokforingen;
  const rad = (lage: Driftuppgift['lage'], text: string, vid: number | null): Driftuppgift =>
    ({ lage, ord: text, kontrollerat: vid === null ? null : oversikt.driften.kontrollerat(tiden(vid, nu)) });
  if (svar === null) return rad('oklart', ord.olast, null);
  const { senast, misslyckad } = svar;
  if (senast && senast.avvikelser > 0) return rad('fel', ord.avviker(senast.avvikelser), senast.vid);
  if (misslyckad !== null) return rad('oklart', ord.gick_inte, misslyckad);
  return senast ? rad('bra', ord.stammer, senast.vid) : rad('oklart', ord.inte_an, null);
}

const ZON = { timeZone: 'Europe/Stockholm' } as const;
const KLOCKAN = new Intl.DateTimeFormat('sv-SE', { timeStyle: 'short', ...ZON });
const DAGEN = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', ...ZON });

/** 14.20, eller 1 januari 14.20 när det inte är i dag. Svensk tid, också när servern går i en annan. */
function tiden(vid: number, nu: number): string {
  const klockan = KLOCKAN.format(vid).replace(':', '.');
  return DAGEN.format(vid) === DAGEN.format(nu) ? klockan : `${DAGEN.format(vid)} ${klockan}`;
}
