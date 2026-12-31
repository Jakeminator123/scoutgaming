// Vilka som lyssnar på ett bord, omläsningen, versionsparen, närvaron och stängningskoderna.
//
// En notis säger bara att läget kan vara ändrat. Varje anslutning läser då om sitt eget läge, med tillträdet prövat före
// och efter, så att en notis aldrig bär något till fel spelare. Läget och presentationen läses var för sig. Passar de inte
// ihop skickas inget: nästa observation kommer efter varvets leverans, och då läses de om.
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { WebSocket } from 'ws';
import type { Bindning, Klocka, Logga } from '../typer.ts';
import { avbrott, nej, serverns, type Stangning, stangMed } from './anslutning.ts';
import { TilltradeFel } from './tilltrade.ts';

/** Förvalen står efter varje fält. Bara prov anger egna. */
export type Kanaltider = Readonly<{
  /** 4 000 för en läsning, ett nytt försök efter omforsokMs, 250, och sedan 1011. */
  lasningMs: number;
  omforsokMs: number;
  /** 1 000. En läsning som tar så lång tid loggas. */
  langsamMs: number;
  /** 10 000 på att läge och presentation får samma version. Sedan 1011. */
  versionsparMs: number;
  /** 10 000 mellan två närvaron. */
  narvaroMs: number;
  /** 262 144 byte som väntar ut. Sedan 1013. */
  vantandeByte: number;
}>;
const TIDER: Kanaltider = {
  lasningMs: 4_000, omforsokMs: 250, langsamMs: 1_000, versionsparMs: 10_000, narvaroMs: 10_000, vantandeByte: 262_144,
};
/** En observation som inte har ändrats ger högst en läsning på så här lång tid, medan paret väntar. */
const SAMMA_OBSERVATION_MS = 1_000;
/** Det mesta som Nodes timer klarar, knappt 25 dygn. En längre väntan slår annars till direkt. */
const LANGSTA_TIMER_MS = 2_147_483_647;
const TIDEN_UTE = new Error('Läsningen tog för lång tid.');
const OLIKA_FONSTER = new Error('Läget och presentationen har samma version men inte samma fönster.');

export type Bordskanal = {
  anslut(ws: WebSocket, bindning: Bindning, anslutningId: string): void;
  /** Bordet är sparat. En presentation som ingen har fått än väntar på observationen, för den levereras i samma varv. */
  sparat(bordId: string, val?: { presentationVer?: number }): void;
  /** utom är ett bord som redan har fått veta det. */
  spelareAndrad(spelare: readonly string[], val?: { utom?: string }): void;
  observerat(handelse: { bordId: string; version: number; presentationVer: number }): void;
  harLyssnare(bordId: string): boolean;
  readonly antal: number;
  /** 1012 till alla. */
  stang(): void;
};

type Par = { lage: Bordslage; presentation: Presentation | null };
type Portar = {
  klocka: Klocka;
  logga: Logga;
  galler: (bindning: Bindning, avbryt: AbortSignal) => Promise<void>;
  las: (bindning: Bindning, avbryt: AbortSignal) => Promise<Par>;
  narvarande: (bindning: Bindning) => Promise<void>;
};
/** Ett nytt fönster ger alltid en ny version av presentationen. Samma version och olika fönster är därför ett fel. */
const olikaFonster = ({ lage, presentation }: Par): boolean =>
  presentation?.ver === lage.presentationVer && (presentation.windowId !== lage.windowId || presentation.configVersion !== lage.configVersion);

/** vantar är pausen före det andra försöket. */
type Pagaende = { steg: 'prova' | 'las' | 'prova_igen' | 'vantar'; readonly sedan: number };
/** lageMs är hela läsningen av paret. */
type Lasning = { par: Par | null; fel: unknown; tid: { totalMs: number; provaMs?: number; lageMs?: number } };
type Lyssnare = {
  readonly bordId: string;
  readonly spelareId: string;
  lasOm(): void;
  sparat(presentationVer: number | undefined): void;
  observerat(version: number, presentationVer: number): void;
  stang(stangning: Stangning): void;
};

/** Lägger anslutningen i oppna och tar bort den när någon av sidorna stänger. */
function lyssna(
  oppna: Set<Lyssnare>, ws: WebSocket, bindning: Bindning, anslutning: string, { klocka, logga, galler, las, narvarande }: Portar,
  tider: Kanaltider,
): void {
  const { bordId, aktor } = bindning;
  const oppnad = klocka.nu();
  /** Det som ska avbrytas när anslutningen stängs. */
  const avbrytbara = new Set<AbortController>();
  let borta = false;
  /** Läget kan vara ändrat sedan den senaste läsningen började. */
  let smutsig = false;
  let laser = false;
  let pagaende: Pagaende | null = null;
  let senasteLasningMs: number | undefined;
  let ramar = 0;
  let skickad = { version: -1, presentationVer: -1 };
  /** Den presentation som sparat() har lovat. */
  let lovad = 0;
  let foljd = { version: -1, presentationVer: -1, vid: -Infinity };
  /** En observation som kom under en läsning. */
  let missad: { version: number; presentationVer: number } | undefined;
  let sessionstimer: NodeJS.Timeout | undefined;
  let narvarotimer: NodeJS.Timeout | undefined;
  /** Går medan paret väntar på samma version. */
  let partimer: NodeJS.Timeout | undefined;

  // Stängningen ------------------------------------------------------------------------------------------------------

  function slapp(): void {
    borta = true;
    ws.off('close', vidStangning);
    for (const timer of [sessionstimer, narvarotimer, partimer]) clearTimeout(timer);
    for (const styr of avbrytbara) styr.abort();
    oppna.delete(denna);
  }
  /** Skrivs innan den avbrutna läsningen har hunnit märka det, så att steget den var i syns. */
  function skrivStangd(rad: Readonly<Record<string, string | number>>): void {
    const nu = klocka.nu();
    logga({
      slag: 'bord_stangd', anslutning, ...rad, alderMs: nu - oppnad, ramar,
      ...(senasteLasningMs === undefined ? {} : { senasteLasningMs }),
      ...(pagaende ? { lasningMs: nu - pagaende.sedan, lassteg: pagaende.steg } : {}),
    });
  }
  function stang(stangning: Stangning): void {
    if (borta) return;
    slapp();
    skrivStangd({ av: 'server', ...stangMed(ws, stangning) });
  }
  /** Motpartens skäl skrivs aldrig: webbläsaren väljer det själv. */
  function vidStangning(kod: number): void {
    slapp();
    skrivStangd(serverns(ws) ? { av: 'server', ...serverns(ws) } : { av: 'motpart', kod });
  }
  const sessionenKvar = (): number => aktor.gallerTill.getTime() - klocka.nu();
  const sessionenUte = (): void => stang(nej('utloggad', 'sessionen_gick_ut'));
  /** false: sessionen har redan gått ut, och anslutningen är stängd. */
  function vaktaSessionen(): boolean {
    const kvar = sessionenKvar();
    if (kvar > 0) sessionstimer = setTimeout(vaktaSessionen, Math.min(kvar, LANGSTA_TIMER_MS)).unref();
    else sessionenUte();
    return kvar > 0;
  }

  // Läsningen --------------------------------------------------------------------------------------------------------

  /** Ger upp när tiden är ute eller anslutningen stängs, också när porten aldrig svarar. */
  async function begransat<T>(arbete: (avbryt: AbortSignal) => Promise<T>): Promise<T> {
    const styr = new AbortController();
    const timer = setTimeout(() => styr.abort(TIDEN_UTE), tider.lasningMs);
    avbrytbara.add(styr);
    try {
      return await new Promise<T>((klar, fall) => {
        styr.signal.addEventListener('abort', () => fall(styr.signal.reason), { once: true });
        arbete(styr.signal).then(klar, fall);
      });
    } finally {
      clearTimeout(timer);
      avbrytbara.delete(styr);
    }
  }

  /** Kastar aldrig. par är null när läsningen föll. */
  async function lasEnGang(): Promise<Lasning> {
    const sedan = klocka.nu();
    const nu: Pagaende = { steg: 'prova', sedan };
    const lasning: Lasning = { par: null, fel: undefined, tid: { totalMs: 0 } };
    const { tid } = lasning;
    pagaende = nu;
    try {
      lasning.par = await begransat(async (avbryt) => {
        await galler(bindning, avbryt);
        avbryt.throwIfAborted();
        const provad = klocka.nu();
        tid.provaMs = provad - sedan;
        nu.steg = 'las';
        const par = await las(bindning, avbryt);
        avbryt.throwIfAborted();
        const last = klocka.nu();
        tid.lageMs = last - provad;
        if (olikaFonster(par)) throw OLIKA_FONSTER;
        nu.steg = 'prova_igen';
        await galler(bindning, avbryt);
        tid.provaMs += klocka.nu() - last;
        return par;
      });
    } catch (fel) {
      lasning.fel = fel;
    }
    pagaende = null;
    tid.totalMs = klocka.nu() - sedan;
    senasteLasningMs = tid.totalMs;
    return lasning;
  }

  /** Aldrig äldre än det som redan är skickat, och aldrig ett läge med en presentation av en annan version. */
  const garAttSkicka = ({ lage, presentation }: Par): boolean =>
    lage.version >= skickad.version && lage.presentationVer >= skickad.presentationVer
    && (presentation?.ver ?? 0) === lage.presentationVer;

  function vantaPaPar(): void {
    partimer ??= setTimeout(() => stang(avbrott(1011, 'olika_versioner')), tider.versionsparMs).unref();
  }

  function skicka({ lage, presentation }: Par): void {
    if (sessionenKvar() <= 0) {
      sessionenUte();
      return;
    }
    // Den stängs redan, och händelsen close städar.
    if (ws.readyState !== WebSocket.OPEN) return;
    const data = Buffer.from(JSON.stringify({ type: 'shared-room-state', roomId: bordId, snapshot: lage, presentation }));
    if (ws.bufferedAmount + data.length > tider.vantandeByte) {
      stang(avbrott(1013, 'for_mycket_vantar'));
      return;
    }
    ws.send(data, { binary: false }, (fel) => {
      if (fel) stang(avbrott(1011, 'skickfel'));
    });
    ramar += 1;
    skickad = { version: lage.version, presentationVer: lage.presentationVer };
    if (skickad.presentationVer < lovad) return;
    clearTimeout(partimer);
    partimer = undefined;
  }

  /** En läsning i taget. Ett fel ger ett nytt försök, och nästa fel stänger. */
  async function lasTillsKlart(): Promise<void> {
    /** 0 eller 1. */
    let omforsok = 0;
    while (smutsig && !borta) {
      smutsig = false;
      const { par, fel, tid } = await lasEnGang();
      // Den som stängde har redan skrivit hur långt läsningen kom.
      if (borta) return;
      const skriv = (utfall: string, orsak?: string): void => {
        if (par && tid.totalMs < tider.langsamMs) return;
        logga({ slag: 'bord_lasning', anslutning, utfall, ...(orsak === undefined ? {} : { orsak }), omforsok, ...tid });
      };
      if (!par) {
        const nekad = fel instanceof TilltradeFel;
        const orsak = nekad ? 'nekad' : fel === TIDEN_UTE ? 'tiden_ute' : fel === OLIKA_FONSTER ? 'olika_fonster' : 'lasfel';
        if (nekad || omforsok > 0) {
          skriv('stangd', orsak);
          stang(nekad ? nej(fel.skal, orsak) : avbrott(1011, orsak));
          return;
        }
        skriv('omforsok', orsak);
        omforsok = 1;
        smutsig = true;
        pagaende = { steg: 'vantar', sedan: klocka.nu() };
        await new Promise((klar) => setTimeout(klar, tider.omforsokMs));
        pagaende = null;
      } else if (smutsig) {
        skriv('omlast');
      } else if (garAttSkicka(par)) {
        skriv('skickad');
        skicka(par);
      } else {
        skriv('vantar');
        vantaPaPar();
      }
    }
  }

  function lasOm(): void {
    if (borta) return;
    smutsig = true;
    if (laser) return;
    laser = true;
    // Notiser i samma varv blir en enda läsning.
    queueMicrotask(async () => {
      try {
        await lasTillsKlart();
      } catch {
        stang(avbrott(1011, 'internt'));
      }
      laser = false;
      if (smutsig) lasOm();
      else if (missad) observerat(missad.version, missad.presentationVer);
    });
  }

  function observerat(version: number, presentationVer: number): void {
    if (borta) return;
    if (laser) {
      missad = { version, presentationVer };
      return;
    }
    missad = undefined;
    // Medan paret väntar duger varje observation: den kommer efter varvets leverans, men bär versionerna från dess början.
    if (version <= skickad.version && presentationVer <= skickad.presentationVer && !partimer) return;
    const vid = klocka.nu();
    if (foljd.version === version && foljd.presentationVer === presentationVer && vid - foljd.vid < SAMMA_OBSERVATION_MS) return;
    foljd = { version, presentationVer, vid };
    lasOm();
  }

  // Närvaron ---------------------------------------------------------------------------------------------------------

  /** Nästa läggs först när den förra är klar. Ett missat märke gör bara närvaron äldre, men ett nej stänger. */
  async function markeraNarvaro(): Promise<void> {
    try {
      await begransat(async (avbryt) => {
        await galler(bindning, avbryt);
        avbryt.throwIfAborted();
        await narvarande(bindning);
      });
    } catch (fel) {
      if (fel instanceof TilltradeFel) stang(nej(fel.skal, 'nekad'));
    }
    if (!borta) narvarotimer = setTimeout(markeraNarvaro, tider.narvaroMs).unref();
  }

  const denna: Lyssnare = {
    bordId,
    spelareId: aktor.kontoId,
    lasOm,
    sparat(presentationVer) {
      if (borta) return;
      if (presentationVer === undefined || presentationVer <= skickad.presentationVer) {
        lasOm();
        return;
      }
      lovad = Math.max(lovad, presentationVer);
      vantaPaPar();
    },
    observerat,
    stang,
  };
  oppna.add(denna);
  ws.on('close', vidStangning);
  if (!vaktaSessionen()) return;
  lasOm();
  void markeraNarvaro();
}

/** las ger urvalen, aldrig det råa. galler kastar TilltradeFel och körs före och efter varje läsning. */
export function skapaBordskanal(portar: Portar, tider: Partial<Kanaltider> = {}): Bordskanal {
  const allaTider = { ...TIDER, ...tider };
  const oppna = new Set<Lyssnare>();
  let stangd = false;
  return {
    anslut(ws, bindning, anslutningId) {
      if (stangd) stangMed(ws, avbrott(1012, 'omstart'));
      else lyssna(oppna, ws, bindning, anslutningId, portar, allaTider);
    },
    sparat(bordId, { presentationVer } = {}) {
      for (const en of oppna) if (en.bordId === bordId) en.sparat(presentationVer);
    },
    spelareAndrad(spelare, { utom } = {}) {
      for (const en of oppna) if (en.bordId !== utom && spelare.includes(en.spelareId)) en.lasOm();
    },
    observerat({ bordId, version, presentationVer }) {
      for (const en of oppna) if (en.bordId === bordId) en.observerat(version, presentationVer);
    },
    harLyssnare: (bordId) => [...oppna].some((en) => en.bordId === bordId),
    get antal() {
      return oppna.size;
    },
    stang() {
      stangd = true;
      for (const en of oppna) en.stang(avbrott(1012, 'omstart'));
    },
  };
}
