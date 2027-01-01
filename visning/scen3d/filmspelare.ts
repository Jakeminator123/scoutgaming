// Filmens kö: två huvuden turas om, det ena visar och det andra ställs fram. Varken three eller webbläsare, och tiden skickas in.
import type { Filmhuvud, Filmklipp, Filmled } from './typer.ts';

/** Så långt före skarven ställs nästa film fram, i ms. Tidigare än så stod skarven still i filmprovet. */
const FRAM = 750;
/** Så länge väntar kön på en ny ruta innan klockan tar över, i ms. */
const VAKT = 3000;
/** Längre än så räknas inte mellan två bilder, i ms. Annars löser vakten ut när en dold flik visas igen. */
const LANGSTA_STEG = 250;
/** Så stor del av en rutas tid ska den sista rutan ha synts före bytet. Skärmens bilder kommer inte exakt i takt. */
const SETT = 0.75;
/** Så länge får ledet som går bli klart när nästa leds tid är inne, i ms. Några rutor, så att skarvrutan hinner synas. */
const SLAPAR = 100;

type Nr = 0 | 1;

/** Det kön säger till bilden. */
export type Filmbild = {
  /** Huvudet står på en ny film och syns inte än. Falskt när bilden inte går att använda. */
  framme(huvud: Nr, klipp: Filmklipp): boolean;
  /** Ledet har kommit till rutan. Utan huvud står den förra bilden kvar. */
  visa(huvud: Nr | null, led: number, ruta: number): void;
  klar(): void;
};

export type Filmspelare = {
  /** Ställer fram de två första leden och visar båda, det första sist. Faller det första bort syns inte heller det andra. */
  forbered(): void | Promise<void>;
  /** Från början. Före `forbered` är klar väntar starten på den. Ledens tider räknas från `nu`, och utan den från nästa bild. */
  spela(nu?: number): void;
  /** Körs före varje bild på skärmen, med tiden i ms. */
  tick(nu: number): void;
  gar(): boolean;
  stall(led: number, ruta: number): void | Promise<void>;
  stang(): void;
};

type Framstalld = { readonly led: number; readonly huvud: Nr; lage: 'vantar' | 'framme' | 'bort' };
/** Ledet som går. Utan huvud räknar klockan rutorna, från `fran` vid tiden `klockan`. Led -1 är starten. */
type Gang = { readonly led: number; huvud: Nr | null; ruta: number; sedan: number; fran: number; klockan: number };

/** Kastar om leden inte går att spela. */
export function kravLed(led: readonly Filmled[]): void {
  if (led.length === 0) throw new RangeError('Filmen har inga led.');
  for (const [nr, { klipp, forsta, sista, tidigast = 0 }] of led.entries()) {
    const hela = Number.isInteger(forsta) && Number.isInteger(sista) && forsta >= 0 && forsta <= sista && Number.isFinite(tidigast);
    if (!hela || !(klipp.bilderPerSekund > 0)) throw new RangeError(`Led ${nr} går inte att spela: ruta ${forsta} till ${sista}.`);
  }
}

/** `led` är prövade med kravLed. */
export function skapaFilmspelare(led: readonly Filmled[], huvuden: readonly [Filmhuvud, Filmhuvud], bilden: Filmbild): Filmspelare {
  let synlig: Nr = 0;
  let gang: Gang | null = null;
  let nasta: Framstalld | null = null;
  /** Det senaste varje huvud fick göra. En film som blir klar för sent hör inte dit längre. */
  const senaste: [Framstalld | null, Framstalld | null] = [null, null];
  /** Räknas upp av varje start och stopp, så att ett gammalt löfte inte ritar. */
  let varv = 0;
  let beredd = false;
  let startaSen = false;
  let slut = false;
  let tid = 0;
  let forra: number | null = null;
  /** Skärmens klocka vid `spela`, och hur långt den har gått sedan dess. Köns egen `tid` stannar med en dold flik, och det gör inte den här. */
  let start: number | null = null;
  let gatt = 0;
  /** Köns tid så länge nästa led väntar med flit. Vakten räknar därifrån. */
  let vantade = 0;

  const andra = (): Nr => (synlig === 0 ? 1 : 0);
  /** Skarvrutan är både det förra ledets sista och det här ledets första, och visas en gång. */
  const borjan = (nr: number): number => {
    const { forsta, sista } = led[nr]!;
    return nr === 0 ? forsta : Math.min(forsta + 1, sista);
  };

  /** Så länge sedan, i ms, det var dags för bilden som ledet börjar med. Skarvrutan visas på ledets tid, och bilden efter den en ruta senare. */
  const sedanTiden = (nr: number): number | null => {
    const { klipp, forsta, tidigast } = led[nr]!;
    return tidigast === undefined ? null : gatt - tidigast - ((borjan(nr) - forsta) * SETT * 1000) / klipp.bilderPerSekund;
  };
  /** Ledet är helt förbi när det skulle ha varit klart, eller när tiden för nästa är inne. */
  const forbi = (nr: number): boolean => {
    if (nr + 1 < led.length && (sedanTiden(nr + 1) ?? -1) >= 0) return true;
    const { klipp, forsta, sista, tidigast } = led[nr]!;
    return tidigast !== undefined && gatt > tidigast + ((sista - forsta) * 1000) / klipp.bilderPerSekund + 2 * SLAPAR;
  };

  /** Med ett huvud som laddar genast är `vantar` null, och läget redan bestämt. */
  const stallFram = (nr: number, ruta: number, huvud: Nr): { fram: Framstalld; vantar: Promise<void> | null } => {
    const fram: Framstalld = { led: nr, huvud, lage: 'vantar' };
    senaste[huvud] = fram;
    const { klipp } = led[nr]!;
    const framme = (): void => {
      if (!slut && senaste[huvud] === fram) fram.lage = bilden.framme(huvud, klipp) ? 'framme' : 'bort';
    };
    const bort = (): void => {
      fram.lage = 'bort';
    };
    try {
      const laddas = huvuden[huvud].ladda(klipp, ruta);
      if (laddas) return { fram, vantar: laddas.then(framme).catch(bort) };
      framme();
    } catch {
      bort();
    }
    return { fram, vantar: null };
  };

  const stanna = (): void => {
    varv++;
    startaSen = false;
    gang = nasta = null;
    for (const huvud of huvuden) huvud.stanna();
  };

  const borja = (): void => {
    stanna();
    forra = null;
    gang = { led: -1, huvud: null, ruta: 0, sedan: tid, fran: 0, klockan: tid };
    nasta = stallFram(0, borjan(0), andra()).fram;
  };

  const byt = ({ led: nr, huvud, lage }: Framstalld): void => {
    const fran = borjan(nr);
    const med = lage === 'framme' ? huvud : null;
    if (med === null) senaste[huvud] = null;
    else synlig = med;
    nasta = null;
    gang = { led: nr, huvud: med, ruta: fran, sedan: tid, fran, klockan: tid };
    if (med !== null && fran < led[nr]!.sista) huvuden[med].spela();
    // Två led i förväg, eftersom nästa led kan vara kortare än hämtningen.
    for (const [i, ett] of led.slice(nr + 1, nr + 3).entries()) huvuden[i === 0 ? andra() : synlig].hamta?.(ett.klipp);
    bilden.visa(med, nr, fran);
  };

  const framat = (nu: Gang): void => {
    const { klipp, sista } = led[nu.led]!;
    if (nu.ruta === sista) return;
    const ruta =
      nu.huvud === null
        ? nu.fran + Math.floor(((tid - nu.klockan) * klipp.bilderPerSekund) / 1000 + 0.01)
        : (huvuden[nu.huvud].ruta() ?? nu.ruta);
    if (ruta <= nu.ruta) {
      if (nu.huvud === null || tid - nu.sedan < VAKT) return;
      huvuden[nu.huvud].stanna();
      nu.huvud = null;
      nu.fran = nu.ruta;
      nu.klockan = tid;
      return;
    }
    nu.ruta = Math.min(ruta, sista);
    nu.sedan = tid;
    if (nu.huvud !== null && nu.ruta === sista) huvuden[nu.huvud].stanna();
    // Har filmen hunnit förbi ledets slut är bilden inte ledets, och den förra står kvar.
    bilden.visa(ruta > sista ? null : nu.huvud, nu.led, nu.ruta);
  };

  return {
    forbered() {
      const mitt = varv;
      const sist = Math.min(1, led.length - 1);
      const ena = stallFram(0, borjan(0), 0);
      const tva = stallFram(sist, borjan(sist), 1);
      const visaBada = (): void => {
        if (slut) return;
        beredd = true;
        if (varv === mitt) {
          const forsta = ena.fram.lage === 'framme';
          // Utan det första skulle det andra stå kvar som bild till korten i det första. Ett enda led är samma film på båda.
          if (tva.fram.lage === 'framme' && (forsta || sist === 0)) bilden.visa(1, sist, borjan(sist));
          bilden.visa(forsta ? 0 : null, 0, borjan(0));
        }
        if (startaSen) borja();
      };
      return ena.vantar || tva.vantar ? Promise.all([ena.vantar, tva.vantar]).then(visaBada) : visaBada();
    },
    spela(nu) {
      if (slut) return;
      start = nu ?? null;
      if (beredd) borja();
      else startaSen = true;
    },
    tick(nu) {
      if (!gang && !startaSen) return;
      start ??= nu;
      if (!gang) return;
      tid += Math.min(LANGSTA_STEG, Math.max(0, nu - (forra ?? nu)));
      forra = nu;
      gatt = nu - start;
      const denna = gang;
      let [snart, klart] = [true, true];
      if (denna.led >= 0) {
        framat(denna);
        // Den som får veta rutan kan ha stannat filmen.
        if (gang !== denna) return;
        const { klipp, sista } = led[denna.led]!;
        const rutan = 1000 / klipp.bilderPerSekund;
        // Vid låg takt är den sista rutan ensam längre än FRAM. Nästa film ställs då fram i den, annars kommer den aldrig.
        snart = denna.ruta === sista || (sista - denna.ruta + 1) * rutan <= FRAM;
        klart = denna.ruta === sista && tid - denna.sedan >= SETT * rutan;
      }
      let kommande = denna.led + 1;
      while (kommande < led.length && forbi(kommande)) kommande++;
      if (nasta && nasta.led !== kommande) nasta = null;
      if (kommande === led.length) {
        if (!klart) return;
        gang = null;
        bilden.klar();
        return;
      }
      const sedan = sedanTiden(kommande);
      if (!nasta && (sedan === null ? snart : sedan >= -FRAM)) nasta = stallFram(kommande, borjan(kommande), andra()).fram;
      if (sedan !== null && sedan < 0) vantade = tid;
      if ((sedan ?? 0) < 0 || (!klart && (sedan ?? 0) < SLAPAR)) return;
      if (nasta && (nasta.lage !== 'vantar' || tid - Math.max(denna.sedan, vantade) >= VAKT)) byt(nasta);
    },
    gar: () => gang !== null || startaSen,
    stall(nr, ruta) {
      const ett = led[nr];
      if (!ett || !Number.isInteger(ruta) || ruta < ett.forsta || ruta > ett.sista) {
        throw new RangeError(`Ruta ${ruta} i led ${nr} finns inte.`);
      }
      if (slut) return;
      stanna();
      const mitt = varv;
      const { fram, vantar } = stallFram(nr, ruta, andra());
      const visa = (): void => {
        if (varv !== mitt) return;
        const framme = fram.lage === 'framme';
        if (framme) synlig = fram.huvud;
        bilden.visa(framme ? fram.huvud : null, nr, ruta);
      };
      return vantar ? vantar.then(visa) : visa();
    },
    stang() {
      if (slut) return;
      stanna();
      slut = true;
      for (const huvud of huvuden) huvud.slapp();
    },
  };
}
