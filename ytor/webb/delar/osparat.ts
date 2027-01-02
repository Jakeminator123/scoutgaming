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

/** Var fönstret nyss stod, och hur många steg i historiken som det sedan gick. null: webbläsaren säger inte hur långt, eller åt vilket håll. */
export type Hopp = { fran: string; steg: number | null };

/**
 * Webbläsarens bakåt och framåt. Ett mjukt sidbyte laddar ingen ny sida, så webbläsaren frågar inte själv. När händelsen kommer har
 * adressen redan bytts: vakten går tillbaka dit den var, och frågar sedan. Svaret lämna går samma väg en gång till.
 *
 * Vet ingen hur långt det gick läggs sidans adress överst i historiken i stället. Målet ligger då alltid ett steg bakåt, vart man än gick.
 */
export function skapaHistorikvakt(
  provaLamna: Vakt['provaLamna'],
  fonstret: { har: () => string; hopp: () => Hopp; ga: (steg: number) => void; laggOverst: () => void },
): (handelse: Pick<Event, 'stopImmediatePropagation'>) => void {
  let gorTillbaka = false;
  return (handelse) => {
    if (gorTillbaka) {
      gorTillbaka = false;
      handelse.stopImmediatePropagation();
      return;
    }
    const { fran, steg } = fonstret.hopp();
    const [nu, nyss] = [new URL(fonstret.har()), new URL(fran)];
    // Ett hopp till en plats på samma sida rör inte det som är skrivet.
    if (nu.pathname === nyss.pathname && nu.search === nyss.search) return;
    if (provaLamna(() => fonstret.ga(steg ?? -1))) return;
    handelse.stopImmediatePropagation();
    // Det ger ingen ny händelse, så det finns inget att vänta på.
    if (steg === null) return fonstret.laggOverst();
    gorTillbaka = true;
    fonstret.ga(-steg);
  };
}

/** Följer var fönstret stod före varje byte. En webbläsare utan navigation säger inte hur långt det gick. */
function foljHoppen(): { hopp: () => Hopp; laggOverst: () => void; sluta: () => void } {
  // Nexts uppgifter om sidan ligger i historiken. De följer med adressen, annars visar Next fel sida nästa gång man kommer hit.
  const sidan = { adress: location.href, uppgifter: history.state as unknown };
  let hopp: Hopp = { fran: sidan.adress, steg: null };
  const navigation = 'navigation' in window ? window.navigation : null;
  const bytt = ({ from }: NavigationCurrentEntryChangeEvent) => {
    const nu = navigation?.currentEntry;
    if (from.url && nu) hopp = { fran: from.url, steg: nu.index - from.index || -1 };
  };
  navigation?.addEventListener('currententrychange', bytt);
  return {
    hopp: () => hopp,
    laggOverst: () => history.pushState(sidan.uppgifter, '', sidan.adress),
    sluta: () => navigation?.removeEventListener('currententrychange', bytt),
  };
}

/** En vakt som får veta av sidan när något har ändrats. */
function foljandeVakt(forst: boolean, onFraga: (fragar: boolean) => void) {
  let nu = forst;
  return { vakt: skapaVakt({ arAndrat: () => nu, onFraga }), folj: (andrat: boolean) => void (nu = andrat) };
}

/** Frågar en gång när man lämnar sidan med något osparat: vid en länk, vid bakåt, vid provaLamna och när fliken stängs. */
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
    const { hopp, laggOverst, sluta } = foljHoppen();
    const historik = skapaHistorikvakt(vakt.provaLamna, { har: () => location.href, hopp, ga: (steg) => history.go(steg), laggOverst });
    document.addEventListener('click', klick, true);
    // På vägen in, så att vakten hinner före Nexts egen lyssnare.
    window.addEventListener('popstate', historik, true);
    window.addEventListener('beforeunload', vakt.foreStangning);
    // Webbläsarens bakåtknapp kan visa sidan som den var. Då gäller inte det gamla svaret.
    window.addEventListener('pageshow', vakt.aterstall);
    return () => {
      sluta();
      document.removeEventListener('click', klick, true);
      window.removeEventListener('popstate', historik, true);
      window.removeEventListener('beforeunload', vakt.foreStangning);
      window.removeEventListener('pageshow', vakt.aterstall);
    };
  }, [vakt]);

  const { provaLamna, lamna, stanna, slapp, aterstall } = vakt;
  return { fragar, provaLamna, lamna, stanna, slapp, aterstall };
}

/** Logga ut sitter i sidhuvudet och är ingen länk. Frågan ställs före utloggningen: efteråt går det inte att stanna. Huvudets andra knappar, som menyn på en telefon, lämnar inte sidan. */
export function useFragaForeUtloggning(provaLamna: Vakt['provaLamna']): void {
  useEffect(() => {
    const klick = (handelse: MouseEvent) => {
      const knapp = handelse.target instanceof Element ? handelse.target.closest<HTMLButtonElement>('header [data-loggar-ut] button') : null;
      if (!knapp || provaLamna(() => knapp.click())) return;
      handelse.preventDefault();
      handelse.stopPropagation();
    };
    document.addEventListener('click', klick, true);
    return () => document.removeEventListener('click', klick, true);
  }, [provaLamna]);
}
