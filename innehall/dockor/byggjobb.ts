// Jobbet som bygger en docka av en färdig yta: uppgiften, målet, svaren, förloppet och var ett försök börjar. Ren kod: rutten köar
// jobbet och läser dess läge, och dealerworkern prövar uppgiften en gång till. Jobbets prövning är den som gäller.
import { arPost } from '@scout/innehall-bord/kontroll';
import { type Byggfil, BYGGSTEG, type Byggsteg } from './byggformat.ts';

export type Byggjobb = {
  /** Byggets id. Dealern står i målet. */
  readonly bygge: string;
  /** Steget som körs först. `kropp` är från början. Var jobbet verkligen börjar avgör `valjByggstart`. */
  readonly steg: Byggsteg;
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Uppgiften ur jobbets payload, eller null. Ett fält för mycket är också fel. */
export function lasByggjobb(payload: unknown): Byggjobb | null {
  if (!arPost(payload)) return null;
  const { bygge, steg, ...resten } = payload;
  if (Object.keys(resten).length > 0 || typeof bygge !== 'string' || !UUID.test(bygge)) return null;
  return (BYGGSTEG as readonly unknown[]).includes(steg) ? { bygge, steg: steg as Byggsteg } : null;
}

/** Jobbets mål i kön. Dealern står först, så att raderingen av en person hittar jobbet, och ett bygge har ett enda jobb åt gången. */
export const byggmal = ({ dealer, bygge }: { readonly dealer: string; readonly bygge: string }): string => `dealer/${dealer}/bygge/${bygge}`;

/**
 * Så slutar ett jobb som blev klart. De fyra första betyder detsamma som i `Docksvar`. Talen: `klar` har dockans `version`, `namnBort`
 * och, när händerna inte kändes igen, `narmast`, platsen i HANDPROFILER. `steget-gick-inte` har `steg`, platsen i BYGGSTEG.
 */
export const BYGGSVAR = [
  'klar', 'olaslig', 'for-tung', 'ror-sig-inte',
  /** Ytan är trasig, för stor, saknar bild eller har redan leder. */
  'ytan-duger-inte',
  /** Steget kördes men godkände inte ytan. */
  'steget-gick-inte',
  /** Munnens förval ligger inte i det privata lagret. */
  'forval-saknas',
  /** Datorn som körde jobbet har inte byggkedjans program. */
  'verktyg-saknas',
] as const;
export type Byggsvar = (typeof BYGGSVAR)[number];

/** Framstegets steg. Under arbetet är talen `klara` och `alla`: ett ord ur BYGGSTEG betyder att just det steget är klart och sparat. */
export type Byggforlopp = 'hamtar' | Byggsteg | Byggsvar;

/**
 * Filen som jobbet fortsätter från, eller null när det börjar med ytan. Filens slag är det sista steget som är klart.
 *
 * Har jobbet redan sparat något själv fortsätter det efter sitt senaste steg. Ett nytt jobb börjar på uppgiftens steg, men bara när det
 * inte går att ta fel på vad steget bygger på: precis en yta i bygget, och precis en fil av varje steg fram till dit. Annars går det
 * tillbaka till det sista steget där det stämmer. Ingen fil säger vilken yta den kom ur, så en ensam mun kan höra till den förra.
 *
 * En rad skrivs före sin fil. Saknas filen i lagret: fråga igen utan raden, som dealerworkern gör.
 */
export function valjByggstart(filer: readonly Byggfil[], { id, steg }: { readonly id: string; readonly steg: Byggsteg }): Byggfil | null {
  const egna = BYGGSTEG.map((ett) => filer.find(({ slag, jobbId }) => slag === ett && jobbId === id));
  const senaste = egna.findLast((fil) => fil !== undefined);
  if (senaste) return senaste;
  const ensam = (slag: Byggfil['slag']): Byggfil | null => {
    const [fil, ...fler] = filer.filter((en) => en.slag === slag);
    return fil && fler.length === 0 ? fil : null;
  };
  let fran: Byggfil | null = null;
  if (!ensam('yta')) return fran;
  for (const fore of BYGGSTEG.slice(0, BYGGSTEG.indexOf(steg))) {
    const fil = ensam(fore);
    if (!fil) break;
    fran = fil;
  }
  return fran;
}
