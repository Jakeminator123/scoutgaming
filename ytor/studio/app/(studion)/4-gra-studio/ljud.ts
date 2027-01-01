// Ljudet av ett kort, räknat fram i webbläsaren med brus och en ton. Inga ljudfiler. Går det inte är det tyst: här kastas aldrig
// ett fel, och ingen väntar på ett ljud.
import { VILAN } from '@scout/innehall-rorelser/paket/graf';
import { KAST_MS } from '@scout/visning-klippvaljare';
import type { Dockled } from '@scout/visning-scen3d';

export type Ljud = { /** Ett kort landar. */ kort(): void; /** Ett kort vänds. */ vand(): void; stang(): void };

/** Brusets längd i sekunder. Varje ljud tar en bit av det. */
const BRUSET = 0.25;

/** Skapas när ljudet slås på, medan trycket pågår: annars låter webbläsaren det inte höras. `skapa` är till för provet. */
export function skapaLjud(skapa: () => AudioContext = () => new AudioContext()): Ljud {
  let ljudet: AudioContext | null = null;
  let brus: AudioBuffer | null = null;
  const tyst = (gor: () => void): void => {
    try {
      gor();
    } catch {
      // Ett ljud som inte går att spela hörs inte. Inget annat händer.
    }
  };
  tyst(() => {
    const nytt = skapa();
    ljudet = nytt;
    nytt.resume().catch(() => {});
    brus = nytt.createBuffer(1, Math.ceil(nytt.sampleRate * BRUSET), nytt.sampleRate);
    const tal = brus.getChannelData(0);
    for (let i = 0; i < tal.length; i++) tal[i] = Math.random() * 2 - 1;
  });

  /** Från `styrka` till nästan inget på `langd` sekunder. */
  const tona = (kalla: AudioNode, till: AudioContext, { vid, langd, styrka }: { vid: number; langd: number; styrka: number }): void => {
    const volym = till.createGain();
    volym.gain.setValueAtTime(styrka, vid);
    volym.gain.exponentialRampToValueAtTime(0.0001, vid + langd);
    kalla.connect(volym).connect(till.destination);
  };
  /** Papper mot filt: en kort bit brus runt en tonhöjd. */
  const fras = (i: AudioContext, vid: number, langd: number, hojd: number, styrka: number): void => {
    const kalla = i.createBufferSource();
    kalla.buffer = brus;
    const filter = i.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hojd;
    tona(kalla.connect(filter), i, { vid, langd, styrka });
    kalla.start(vid, 0, langd);
  };
  /** Bordet under kortet: en låg, kort ton. */
  const duns = (i: AudioContext, vid: number): void => {
    const ton = i.createOscillator();
    ton.frequency.value = 130;
    tona(ton, i, { vid, langd: 0.06, styrka: 0.15 });
    ton.start(vid);
    ton.stop(vid + 0.06);
  };
  /** Ett ljud som väntar på att få höras hade kommit för sent, och alla på en gång. Därför bara när ljudet är igång. */
  const spela = (ljuda: (i: AudioContext, vid: number) => void): void =>
    tyst(() => {
      if (ljudet?.state === 'running' && brus) ljuda(ljudet, ljudet.currentTime);
    });

  return {
    kort: () =>
      spela((i, vid) => {
        fras(i, vid, 0.07, 1800, 0.5);
        duns(i, vid);
      }),
    vand: () =>
      spela((i, vid) => {
        fras(i, vid, 0.04, 3400, 0.4);
        fras(i, vid + 0.09, 0.07, 2200, 0.5);
        duns(i, vid + 0.09);
      }),
    stang: () =>
      tyst(() => {
        ljudet?.close().catch(() => {});
        ljudet = null;
      }),
  };
}

/** Dockspelarens tal i visning/scen3d: rutor per sekund, och en övergång mellan två ställningar. */
const PER_SEKUND = 30;
const OVERGANG = 18;

export type Landning = { readonly ruta: number; readonly ljud: 'kort' | 'vand' };

/** Ljudet när ledets kort landar. Ett kort som läggs tillbaka med baksidan upp, när dealern tittar på det, är tyst. */
export function ljudetAv({ lagger, tar = [] }: Pick<Dockled, 'lagger' | 'tar'>): Landning['ljud'] | null {
  if (!lagger || !tar.includes(lagger.id)) return lagger && 'kort';
  return lagger.motiv ? 'vand' : null;
}

/**
 * Rutan i förloppet där varje kort landar, när dockan börjar i vilan. Räknad som i dockspelaren, men bara för ljudet: en ruta fel
 * hörs, och ändrar inget annat.
 */
export function landningarna(led: readonly Dockled[]): readonly Landning[] {
  const ut: Landning[] = [];
  let langd = 0;
  let star = VILAN;
  for (const { bakning, lagger, tar = [], kast = false, tidigast = 0, fart = 1 } of led) {
    if (bakning && bakning.huvud.fran.namn !== star) langd += OVERGANG;
    langd = Math.max(langd, (tidigast * PER_SEKUND) / 1000);
    let ruta = langd;
    if (bakning) {
      const { tider, landning, bilderPerSekund, till } = bakning.huvud;
      const [forsta, sista] = [tider[0]!, tider.at(-1)!];
      const takt = PER_SEKUND / bilderPerSekund / fart;
      ruta = langd + ((landning ?? sista) - forsta) * takt;
      langd += (sista - forsta) * takt;
      star = till.namn;
    } else if (lagger && kast) ruta = langd += (KAST_MS * PER_SEKUND) / 1000 / fart;
    const ljud = ljudetAv({ lagger, tar });
    if (ljud) ut.push({ ruta, ljud });
  }
  return ut;
}
