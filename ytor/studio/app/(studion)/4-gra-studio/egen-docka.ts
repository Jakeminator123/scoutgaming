// Prova egen docka, utan React: storleken, provet, scenen, beskedet, avbrott och ett nytt val. Filen lämnar aldrig fliken.
//
// Ett filnamn kan bära ett personnamn. Det står bara i `Egetsvar.filnamn`, aldrig i en adress, i konsolen eller i ett fel. Därför är
// ett nej alltid en av koderna i `skal`.
import type { Egenbesked, Egenbrist, Egenprov, Filmatt, Oppningsskal } from '@scout/innehall-dockor/format';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Docka, Uppspelare } from '@scout/visning-scen3d';
import { VILANS_FIL } from '../3-rorelser/leden.ts';
import { lasRorelse } from './dockan.ts';
import { type Efter, efterKlockan, type Filprov, skapaFilprov } from './filprovet.ts';

/** Större än så läses inte. Prövas innan filen läses. */
export const STORSTA_EGNA = 96 * 1024 * 1024;
/** Så länge får scenen ställa fram dockan, i ms. */
const SCENENS_TID = 15_000;
/** Så länge får vilan hämtas, i ms. */
const VILANS_TID = 4000;
/** Så högt över höften ska huvudet vara när hon står vid bordet, i meter. Annars passar rörelserna henne inte. */
const HUVUDET_OVER = 0.35;

export type Egetsvar = {
  readonly filnamn: string;
  readonly besked: Egenbesked;
  readonly saknas: readonly Egenbrist[];
  readonly matt: Filmatt | null;
  /** Som i filen, i meter. */
  readonly hojd: number | null;
  /** Varför filen inte går att öppna. Null för de andra beskeden. */
  readonly skal: Oppningsskal | 'for-stor' | 'for-lange' | 'ingen-kontroll' | 'gar-inte-att-visa' | null;
  /** Beskedet är `delar`, men dockan står stilla: rörelserna passar henne inte, eller finns inte på datorn. */
  readonly still: 'passar-inte' | 'finns-inte' | null;
};

/** `docka` delar kort. `framme` är sant när en egen docka står vid bordet, också när det senaste svaret är ett nej. */
export type Egenlage = { readonly laser: boolean; readonly svar: Egetsvar | null; readonly framme: boolean; readonly docka: Docka | null };

export type Egendocka = {
  /** Samma objekt så länge inget har ändrats. */
  lage(): Egenlage;
  /** Körs efter varje ändring. Svaret avslutar. */
  vidAndring(cb: () => void): () => void;
  /** Det senaste valet gäller. Den förra dealern står kvar tills den nya är framme. Nekas aldrig: hur det gick står i läget. */
  valj(fil: File): Promise<void>;
  /** Det förra svaret och den förra dealern gäller igen. */
  avbryt(): void;
  /** Tar bort dockan och släpper filen. Det går att välja en ny efteråt. */
  taBort(): void;
  /** Scenen när den är klar, och null när den stängs. En ny scen får samma docka igen. */
  vidScen(uppspelare: Uppspelare | null): void;
};

/** En fil som har klarat provet. Den ligger här tills den tas bort, så att en ny scen kan få den igen. */
type Duglig = {
  readonly filnamn: string;
  readonly innehall: Blob;
  readonly prov: Exclude<Egenprov, { skal: unknown }>;
  readonly hojd: number | null;
  /** Null när hon inte delar, eller när rörelserna inte går att använda. Då säger `still` varför. */
  readonly vila: Bakning | null;
  readonly still: Egetsvar['still'];
};
type Framstalld = { readonly svar: Egetsvar; readonly docka: Docka | null; stang(): void };

/** Ett nej till filen, som en kod. */
class Nekad extends Error {
  readonly skal: NonNullable<Egetsvar['skal']>;
  constructor(skal: NonNullable<Egetsvar['skal']>) {
    super(skal);
    this.skal = skal;
  }
}

/** Passar hon rörelserna? Räknas ur filens leder, innan något ritas. */
async function passar(innehall: ArrayBuffer, vila: Bakning): Promise<boolean> {
  const [{ rorelsernaPassar }, { stallningVid }] = await Promise.all([import('@scout/innehall-dockor/kontroll'), import('@scout/innehall-rigg/bakfil')]);
  return rorelsernaPassar(new Uint8Array(innehall), stallningVid(vila, vila.huvud.tider.at(-1)!));
}

const star = (docka: Docka): boolean => {
  const [huvud, hoft] = [docka.punkt('Head'), docka.punkt('Hips')];
  return huvud !== null && hoft !== null && huvud[1] - hoft[1] >= HUVUDET_OVER;
};

/** Ställer filen i scenen. Adressen gäller bara så länge. `vidByte` körs när den förra dealern har försvunnit innan det är klart. */
async function laggIScenen(
  scen: Uppspelare, { filnamn, innehall, prov, hojd, vila, still }: Duglig, avbrott: AbortSignal, vidByte: () => void,
): Promise<Framstalld> {
  const svar: Egetsvar = { filnamn, ...prov, hojd, skal: null, still };
  const fil = URL.createObjectURL(innehall);
  // Den vanliga dockan kan ha ställts fram under tiden, och då nekas den här. Därför två försök.
  const envist = async <T>(gor: () => Promise<T>): Promise<T> => {
    try {
      return await gor();
    } catch {
      avbrott.throwIfAborted();
      return gor();
    }
  };
  try {
    if (vila) {
      const docka = await envist(() => scen.docka({ fil, vila, avbryt: avbrott })).catch(() => null);
      if (docka && star(docka)) return { svar, docka, stang: () => docka.stang() };
      if (docka) vidByte();
      if (avbrott.aborted) docka?.stang();
      avbrott.throwIfAborted();
    }
    // De andra beskeden säger att dockan står stilla, också när filen har egna rörelser.
    const spela = prov.besked === 'ror-sig';
    const modell = await envist(() => scen.modell({ fil, spela, avbryt: avbrott }));
    return { svar: { ...svar, hojd: modell.hojd, still: vila ? 'passar-inte' : still }, docka: null, stang: () => modell.stang() };
  } finally {
    URL.revokeObjectURL(fil);
  }
}

/** `dockfiler` är början på adressen till rörelserna, och null när de inte finns på datorn. Resten är till för provet. */
export function skapaEgenDocka(
  { dockfiler, prova = skapaFilprov(), hamta = fetch, efter = efterKlockan }: { dockfiler: string | null; prova?: Filprov; hamta?: typeof fetch; efter?: Efter },
): Egendocka {
  const lyssnare = new Set<() => void>();
  let nu: Egenlage = { laser: false, svar: null, framme: false, docka: null };
  const satt = (nytt: Partial<Egenlage>): void => {
    const nasta = { ...nu, ...nytt };
    if ((Object.keys(nasta) as (keyof Egenlage)[]).every((falt) => nasta[falt] === nu[falt])) return;
    nu = nasta;
    for (const cb of lyssnare) cb();
  };

  let scen: Uppspelare | null = null;
  /** De som väntar på en scen. */
  const vantar = new Set<() => void>();
  /** Filen vars docka står vid bordet, eller ska tillbaka dit i nästa scen. */
  let egen: Duglig | null = null;
  /** Dockan som står där nu. Scenen tar själv bort den när en ny kommer. */
  let framme: Framstalld | null = null;
  /** Valet som pågår. */
  let valet: AbortController | null = null;
  /** Den förra filen på väg in i en ny scen. */
  let igen: AbortController | null = null;

  /** Kör `gor` med en signal som också går när tiden är ute. */
  const inom = async <T>(ms: number, avbrott: AbortSignal, gor: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const styr = new AbortController();
    const avbruten = (): void => styr.abort(avbrott.reason);
    if (avbrott.aborted) avbruten();
    avbrott.addEventListener('abort', avbruten);
    const av = efter(ms, () => styr.abort(new Error('Tiden är ute.')));
    try {
      return await gor(styr.signal);
    } finally {
      av();
      avbrott.removeEventListener('abort', avbruten);
    }
  };

  const nastaScen = (avbrott: AbortSignal): Promise<void> =>
    new Promise((klar, nej) => {
      const slut = (gor: () => void) => (): void => {
        vantar.delete(kom);
        avbrott.removeEventListener('abort', avbruten);
        gor();
      };
      const kom = slut(klar);
      const avbruten = slut(() => nej(avbrott.reason));
      vantar.add(kom);
      avbrott.addEventListener('abort', avbruten);
    });

  /** Svarar genast när tiden är ute eller någon avbryter. Scenen behåller då dealern som står där. */
  const iScenen = (denna: Uppspelare, fil: Duglig, avbrott: AbortSignal): Promise<Framstalld> =>
    inom(SCENENS_TID, avbrott, (signal) =>
      new Promise((klar, nej) => {
        signal.addEventListener('abort', () => nej(signal.reason));
        const vidByte = (): void => {
          if (denna !== scen) return;
          framme = null;
          satt({ framme: false, docka: null });
        };
        laggIScenen(denna, fil, signal, vidByte).then((ny) => {
          if (signal.aborted) ny.stang();
          else klar(ny);
        }, nej);
      }));

  /** Väntar på en scen, och börjar om när den byts under tiden. */
  const stallFram = async (fil: Duglig, avbrott: AbortSignal): Promise<Framstalld> => {
    for (;;) {
      avbrott.throwIfAborted();
      const denna = scen;
      if (!denna) {
        await nastaScen(avbrott);
        continue;
      }
      try {
        const ny = await iScenen(denna, fil, avbrott);
        if (denna === scen && !avbrott.aborted) return ny;
        ny.stang();
      } catch {
        avbrott.throwIfAborted();
        if (denna === scen) throw new Nekad('gar-inte-att-visa');
      }
    }
  };

  const nej = (filnamn: string, skal: NonNullable<Egetsvar['skal']>, matt: Filmatt | null): Egetsvar => ({
    filnamn, besked: 'oppnas-inte', saknas: [], matt, hojd: null, skal, still: null,
  });

  /** Den förra filen in i den nya scenen. Ett val som pågår går före. */
  const stallIgen = async (): Promise<void> => {
    const fil = egen;
    if (!fil || framme || igen || !scen) return satt({ laser: valet !== null || igen !== null });
    const min = (igen = new AbortController());
    satt({ laser: true });
    try {
      const ny = await stallFram(fil, min.signal);
      if (igen !== min) return ny.stang();
      [igen, framme] = [null, ny];
      // Ett nej till en senare fil står kvar.
      satt({ laser: valet !== null, framme: true, docka: ny.docka, ...(nu.svar?.besked === 'oppnas-inte' ? {} : { svar: ny.svar }) });
    } catch {
      if (igen !== min) return;
      [igen, egen] = [null, null];
      satt({ laser: valet !== null, svar: nej(fil.filnamn, 'gar-inte-att-visa', fil.prov.matt) });
    }
  };
  const stoppaIgen = (): void => {
    const den = igen;
    igen = null;
    den?.abort();
  };

  /** Läser och prövar filen. Kastar `Nekad`. */
  const lasFilen = async (fil: File, avbrott: AbortSignal): Promise<Duglig> => {
    if (fil.size > STORSTA_EGNA) throw new Nekad('for-stor');
    const svar = await prova(fil, avbrott);
    avbrott.throwIfAborted();
    if ('skal' in svar) throw new Nekad(svar.skal);
    const { prov, innehall, hojd } = svar;
    if (prov.besked === 'oppnas-inte') throw new Nekad(prov.skal);
    if (!innehall) throw new Nekad('ingen-kontroll');
    const vila =
      prov.besked === 'delar' && dockfiler !== null ? await inom(VILANS_TID, avbrott, (signal) => lasRorelse(dockfiler + VILANS_FIL, signal, hamta)) : null;
    const gar = vila !== null && (await passar(innehall, vila));
    avbrott.throwIfAborted();
    return {
      filnamn: fil.name, innehall: new Blob([innehall]), prov, hojd, vila: gar ? vila : null,
      still: prov.besked !== 'delar' || gar ? null : vila ? 'passar-inte' : 'finns-inte',
    };
  };

  return {
    lage: () => nu,
    vidAndring(cb) {
      lyssnare.add(cb);
      return () => lyssnare.delete(cb);
    },
    async valj(fil) {
      valet?.abort();
      const min = (valet = new AbortController());
      satt({ laser: true });
      let matt: Filmatt | null = null;
      try {
        const ny = await lasFilen(fil, min.signal);
        matt = ny.prov.matt;
        // Två filer på väg in i scenen skulle slå ut varandra.
        stoppaIgen();
        const stalld = await stallFram(ny, min.signal);
        [valet, egen, framme] = [null, ny, stalld];
        satt({ laser: false, svar: stalld.svar, framme: true, docka: stalld.docka });
      } catch (fel) {
        // Den som avbröt har redan skrivit läget.
        if (valet !== min) return;
        valet = null;
        satt({ svar: nej(fil.name, fel instanceof Nekad ? fel.skal : 'gar-inte-att-visa', matt) });
        await stallIgen();
      }
    },
    avbryt() {
      const den = valet;
      valet = null;
      den?.abort();
      // Utan ett val är det den förra dockan som läses in igen, och då släpps den.
      if (!den && igen) return this.taBort();
      void stallIgen();
    },
    taBort() {
      const den = valet;
      valet = null;
      den?.abort();
      stoppaIgen();
      framme?.stang();
      [egen, framme] = [null, null];
      satt({ laser: false, svar: null, framme: false, docka: null });
    },
    vidScen(ny) {
      if (ny === scen) return;
      scen = ny;
      // Dockan försvann med sin scen.
      framme = null;
      if (nu.framme) satt({ framme: false, docka: null });
      for (const kom of vantar) kom();
      if (!valet) void stallIgen();
    },
  };
}
