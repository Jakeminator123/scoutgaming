// Vakten för osparat arbete. Den ritar inget: sidan visar frågan med Bekrafta ur utseendet.
import { useEffect, useState } from 'react';

export type Vakt = {
  /** Sant: gå vidare själv. Falskt: frågan är ställd, och vidare körs om svaret blir lämna. */
  provaLamna(vidare: () => void): boolean;
  lamna(): void;
  stanna(): void;
  /** Före sidans egen växling, till exempel efter att den har sparat. Då kommer ingen fråga. */
  slapp(): void;
  /** Slår på vakten igen när sidan ligger kvar efter lamna eller slapp, till exempel för att utloggningen misslyckades. */
  aterstall(): void;
  foreStangning(handelse: Pick<BeforeUnloadEvent, 'preventDefault' | 'returnValue'>): void;
};

export function skapaVakt({ arAndrat, onFraga }: { arAndrat: () => boolean; onFraga: (fragar: boolean) => void }): Vakt {
  let slappt = false;
  let vantar: (() => void) | null = null;
  const stannar = () => arAndrat() && !slappt;
  const stang = () => {
    vantar = null;
    onFraga(false);
  };
  return {
    provaLamna(vidare) {
      if (!stannar()) return true;
      vantar = vidare;
      onFraga(true);
      return false;
    },
    lamna() {
      const vidare = vantar;
      if (!vidare) return;
      slappt = true;
      stang();
      vidare();
    },
    stanna: stang,
    slapp() {
      slappt = true;
    },
    aterstall() {
      slappt = false;
      stang();
    },
    foreStangning(handelse) {
      if (!stannar()) return;
      handelse.preventDefault();
      handelse.returnValue = '';
    },
  };
}

type Klick = Pick<MouseEvent, 'button' | 'defaultPrevented' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

/** Sant om klicket byter sida i samma flik. En länk till samma adress laddar om sidan och räknas, men inte ett hopp till en plats på sidan. */
export function lamnarSidan(klick: Klick, lank: { href: string; target: string; laddarNer: boolean }, har: string): boolean {
  if (klick.defaultPrevented || klick.button !== 0 || klick.metaKey || klick.ctrlKey || klick.shiftKey || klick.altKey) return false;
  if (lank.laddarNer || (lank.target !== '' && lank.target !== '_self')) return false;
  const till = new URL(lank.href, har);
  const fran = new URL(har);
  const hopp = till.href.includes('#') && till.origin === fran.origin && till.pathname === fran.pathname && till.search === fran.search;
  return till.protocol.startsWith('http') && !hopp;
}

/** En vakt som får veta av sidan när något har ändrats. */
function foljandeVakt(forst: boolean, onFraga: (fragar: boolean) => void) {
  let nu = forst;
  return { vakt: skapaVakt({ arAndrat: () => nu, onFraga }), folj: (andrat: boolean) => void (nu = andrat) };
}

/** Frågar en gång när man lämnar sidan med något osparat: vid en länk, vid provaLamna och när fliken stängs. */
export function useOsparat(andrat: boolean): Pick<Vakt, 'provaLamna' | 'lamna' | 'stanna' | 'slapp' | 'aterstall'> & { fragar: boolean } {
  const [fragar, setFragar] = useState(false);
  const [{ vakt, folj }] = useState(() => foljandeVakt(andrat, setFragar));

  useEffect(() => folj(andrat), [folj, andrat]);

  useEffect(() => {
    // Lyssnar på vägen in, så att frågan kommer före Nexts egen länk. Svaret lämna trycker på samma länk igen.
    const klick = (handelse: MouseEvent) => {
      const lank = handelse.target instanceof Element ? handelse.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!(lank instanceof HTMLAnchorElement)) return;
      const mal = { href: lank.href, target: lank.target, laddarNer: lank.hasAttribute('download') };
      if (!lamnarSidan(handelse, mal, location.href) || vakt.provaLamna(() => lank.click())) return;
      handelse.preventDefault();
      handelse.stopPropagation();
    };
    document.addEventListener('click', klick, true);
    window.addEventListener('beforeunload', vakt.foreStangning);
    // Webbläsarens bakåtknapp kan visa sidan som den var. Då gäller inte det gamla svaret.
    window.addEventListener('pageshow', vakt.aterstall);
    return () => {
      document.removeEventListener('click', klick, true);
      window.removeEventListener('beforeunload', vakt.foreStangning);
      window.removeEventListener('pageshow', vakt.aterstall);
    };
  }, [vakt]);

  const { provaLamna, lamna, stanna, slapp, aterstall } = vakt;
  return { fragar, provaLamna, lamna, stanna, slapp, aterstall };
}

/** Logga ut sitter i sidhuvudet och är ingen länk. Frågan ställs före utloggningen: efteråt går det inte att stanna. */
export function useFragaForeUtloggning(provaLamna: Vakt['provaLamna']): void {
  useEffect(() => {
    const klick = (handelse: MouseEvent) => {
      const knapp = handelse.target instanceof Element ? handelse.target.closest<HTMLButtonElement>('header button') : null;
      if (!knapp || provaLamna(() => knapp.click())) return;
      handelse.preventDefault();
      handelse.stopPropagation();
    };
    document.addEventListener('click', klick, true);
    return () => document.removeEventListener('click', klick, true);
  }, [provaLamna]);
}
