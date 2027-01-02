// Det som sägs vid ett övningsbord: markerna i siffror, vad en hand är värd, och raden som berättar hur det går. Raden säger allt som
// syns på bordet, för den som inte ser det.
import type { Korthandelse } from '@scout/visning-ovningsspel/motor';
import { ovning } from '../texter/spelare/ovning.ts';
import type { Sprak } from '../texter/sprak.ts';
import type { Bordslage } from './kortbord.ts';
import { handen, siffran, type Synlighand, trekortshand } from './rakna.ts';
import type { Kortspelet } from './regi.ts';
import type { Hjullage } from './roulettebord.ts';

/** Hela marker med mellanrum mellan tusentalen. Inga kronor: det är låtsasmarker. */
export const antal = (marker: number, sprak: Sprak): string => marker.toLocaleString(sprak === 'sv' ? 'sv-SE' : 'en-GB');

/** Vad rundan gav, utöver insatsen. */
export function pengarna(netto: number, sprak: Sprak): string {
  const ord = ovning[sprak];
  if (netto === 0) return ord.jamnt;
  return netto > 0 ? ord.vinst(antal(netto, sprak)) : ord.forlust(antal(-netto, sprak));
}

/** Platserna i varje spel: spelarens först. */
const PLATSER: Readonly<Record<Kortspelet, readonly [string, string]>> = {
  blackjack: ['spelare', 'dealer'],
  baccarat: ['spelare', 'bank'],
  trekort: ['spelare', 'dealer'],
};

/** En hand på bordet, och vad den är värd i ord: en siffra, eller namnet på en trekortshand. */
export type Ordhand = Synlighand & { readonly plats: string; readonly namn: string; readonly varde: string | null };

export function handerna(spel: Kortspelet, visade: readonly Korthandelse[], sprak: Sprak): readonly [Ordhand, Ordhand] {
  const ord = ovning[sprak];
  const namnen = spel === 'baccarat' ? [ord.baccarat.val.spelare, ord.baccarat.val.bank] : [ord.du, ord.dealern];
  const [forst, sedan] = PLATSER[spel].map((plats, nr): Ordhand => {
    const hand = handen(visade, plats);
    const rang = spel === 'trekort' ? trekortshand(hand) : null;
    const hogst = rang && (ord.trekort.kort[rang.ordning[0]!] ?? String(rang.ordning[0]));
    return { ...hand, plats, namn: namnen[nr]!, varde: rang ? ord.trekort.hand[rang.slag](hogst!) : siffran(spel, hand) };
  });
  return [forst!, sedan!];
}

/** Raden vid ett kortbord. Medan man satsar står reglerna där. */
export function kortraden(spel: Kortspelet, lage: Bordslage, [min, annan]: readonly [Ordhand, Ordhand], sprak: Sprak): string {
  const ord = ovning[sprak];
  if (lage.fas === 'satsa') return lage.pafyllt ? ord.nyaMarker : ord[spel].regler;
  if (lage.fas === 'val') return spel === 'trekort' ? ord.trekort.tur(min.varde ?? '') : ord.lage(min.varde ?? '', annan.varde ?? '');
  if (lage.fas === 'delas' || !lage.utfall) return ord.delas;
  const slut = (ord[spel].slut as Readonly<Record<string, string>>)[lage.utfall] ?? '';
  return `${slut} ${pengarna(lage.netto ?? 0, sprak)}.`;
}

/** Raden vid hjulet. */
export function hjulraden(lage: Hjullage, sprak: Sprak): string {
  const ord = ovning[sprak];
  if (lage.fas === 'satsa') return lage.pafyllt ? ord.nyaMarker : ord.roulette.regler;
  if (lage.fas === 'snurrar' || !lage.snurr) return ord.roulette.snurrar;
  const numret = ord.roulette.slut(String(lage.snurr.nummer), ord.roulette.farger[lage.snurr.farg]);
  return lage.netto === null ? numret : `${numret} ${pengarna(lage.netto, sprak)}.`;
}
