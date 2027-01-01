// Fliken minns ett påbörjat försök i Nytt spel tills utfallet är känt. Annars ger ett tappat svar och en omladdning två spel.
import type { NyttSpel } from './publicera.ts';

/** hitta ger det som skickades förra gången med samma val, om utfallet aldrig blev känt. */
export type Forsoksminne = { hitta(nytt: NyttSpel): NyttSpel | null; minns(begaran: NyttSpel): void; glom(begaran: NyttSpel): void };
type Lagring = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Gäller bara det här kontot hos det här bolaget, och är borta när fliken stängs. Webbläsaren kan neka lagring, och då minns bara
 * sidan själv försöket.
 */
export function skapaForsoksminne({ konto, bolag }: { konto: string; bolag: string }, lagring: () => Lagring = () => window.sessionStorage): Forsoksminne {
  // Scenens version är inget val. Har scenen fått en ny sedan dess är det ändå samma försök, och det gamla skickas igen.
  const plats = (begaran: NyttSpel): string => {
    const { nyckel: _, version: __, ...valen } = begaran;
    return `nytt-spel:${bolag}:${konto}:${JSON.stringify(valen)}`;
  };
  const prova = <T>(gor: (lager: Lagring) => T): T | null => {
    try {
      return gor(lagring());
    } catch {
      return null;
    }
  };
  return {
    hitta: (nytt) => prova((lager) => {
      const text = lager.getItem(plats(nytt));
      return text === null ? null : { ...nytt, ...(JSON.parse(text) as Pick<NyttSpel, 'nyckel' | 'version'>) };
    }),
    minns: (begaran) => {
      const { nyckel, version } = begaran;
      prova((lager) => lager.setItem(plats(begaran), JSON.stringify({ nyckel, version })));
    },
    glom: (begaran) => {
      prova((lager) => lager.removeItem(plats(begaran)));
    },
  };
}
