// En egen fil i den grå studion, utan React: storleken, tiden, scenen, avbrott och ett nytt val. Dockan och bordet följer samma regler,
// och säger var för sig hur filen prövas, ställs i scenen och får sitt besked. Filen lämnar aldrig fliken.
//
// Ett filnamn kan bära ett personnamn. Det står bara i svarets `filnamn`, aldrig i en adress, i konsolen eller i ett fel. Därför är ett
// nej alltid en av koderna i `Nej`.
import type { Oppningsskal } from '@scout/innehall-dockor/format';
import type { Uppspelare } from '@scout/visning-scen3d';
import type { Efter } from './filprovet.ts';

/** Större än så läses inte. Prövas innan filen läses. */
export const STORSTA_EGNA = 96 * 1024 * 1024;
/** Så länge får scenen ställa fram det som är i filen, i ms. */
const SCENENS_TID = 15_000;

/** Varför filen inte går att öppna. */
export type Nej = Oppningsskal | 'for-stor' | 'for-lange' | 'ingen-kontroll' | 'gar-inte-att-visa';
type Filens = { readonly filnamn: string; readonly innehall: Blob };
type Svarets = { readonly filnamn: string; readonly besked: string };

/** `framme` är sant när det egna står i scenen, också när det senaste svaret är ett nej. */
export type Fillage<S> = { readonly laser: boolean; readonly svar: S | null; readonly framme: boolean };

export type Egenfil<L> = {
  /** Samma objekt så länge inget har ändrats. */
  lage(): L;
  /** Körs efter varje ändring. Svaret avslutar. */
  vidAndring(cb: () => void): () => void;
  /** Det senaste valet gäller. Det förra står kvar tills det nya är framme. Nekas aldrig: hur det gick står i läget. */
  valj(fil: File): Promise<void>;
  /** Det förra svaret och det som stod där förut gäller igen. */
  avbryt(): void;
  /** Tar bort det egna och släpper filen. Det går att välja en ny efteråt. */
  taBort(): void;
  /** Scenen när den är klar, och null när den stängs. En ny scen får samma fil igen. */
  vidScen(uppspelare: Uppspelare | null): void;
};

/** `mer` är det som läget bär utöver `Fillage`. */
export type Framstalld<S, M> = { readonly svar: S; readonly mer: M; stang(): void };
/** Kör `gor` med en signal som också går när tiden är ute. */
export type Inom = <T>(ms: number, avbrott: AbortSignal, gor: (signal: AbortSignal) => Promise<T>) => Promise<T>;

/** `F` är det som sparas av en fil tills den tas bort, så att en ny scen kan få den igen. */
type Slag<F extends Filens, S extends Svarets, M extends object> = {
  /** Läser och prövar filen utanför sidans egen tråd. Svarar med det som sparas, eller med skälet till ett nej. */
  prova(fil: File, avbrott: AbortSignal, inom: Inom): Promise<F | Nej>;
  /** `fil` är en adress som bara gäller så länge. `vidByte` körs när det som stod där har försvunnit innan det nya är klart. */
  stall(scen: Uppspelare, sparad: F, fil: string, avbrott: AbortSignal, vidByte: () => void): Promise<Framstalld<S, M>>;
  /** Svaret för ett nej. `sparad` är null när filen inte klarade provet. */
  nej(filnamn: string, skal: Nej, sparad: F | null): S;
  /** `mer` när inget eget står framme. */
  readonly utan: M;
  readonly efter: Efter;
};

/** Ett nej till filen, som en kod. */
class Nekad extends Error {
  readonly skal: Nej;
  constructor(skal: Nej) {
    super(skal);
    this.skal = skal;
  }
}

export function skapaEgenFil<F extends Filens, S extends Svarets, M extends object>(
  { prova, stall, nej, utan, efter }: Slag<F, S, M>,
): Egenfil<Fillage<S> & M> {
  const lyssnare = new Set<() => void>();
  let nu: Fillage<S> & M = { laser: false, svar: null, framme: false, ...utan };
  const satt = (nytt: Partial<Fillage<S>>, mer?: M): void => {
    const nasta = { ...nu, ...nytt, ...mer };
    if ((Object.keys(nasta) as (keyof typeof nasta)[]).every((falt) => nasta[falt] === nu[falt])) return;
    nu = nasta;
    for (const cb of lyssnare) cb();
  };

  let scen: Uppspelare | null = null;
  /** De som väntar på en scen. */
  const vantar = new Set<() => void>();
  /** Filen som står i scenen, eller ska tillbaka dit i nästa scen. */
  let egen: F | null = null;
  /** Det som står där nu. Scenen tar själv bort det när något nytt kommer. */
  let framme: Framstalld<S, M> | null = null;
  /** Valet som pågår. */
  let valet: AbortController | null = null;
  /** Den förra filen på väg in i en ny scen. */
  let igen: AbortController | null = null;

  const inom: Inom = async (ms, avbrott, gor) => {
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

  /** Svarar genast när tiden är ute eller någon avbryter. Scenen behåller då det som står där. */
  const iScenen = (denna: Uppspelare, sparad: F, avbrott: AbortSignal): Promise<Framstalld<S, M>> =>
    inom(SCENENS_TID, avbrott, (signal) =>
      new Promise((klar, nej) => {
        signal.addEventListener('abort', () => nej(signal.reason));
        const vidByte = (): void => {
          if (denna !== scen) return;
          framme = null;
          satt({ framme: false }, utan);
        };
        const fil = URL.createObjectURL(sparad.innehall);
        stall(denna, sparad, fil, signal, vidByte).finally(() => URL.revokeObjectURL(fil)).then((ny) => {
          if (signal.aborted) ny.stang();
          else klar(ny);
        }, nej);
      }));

  /** Väntar på en scen, och börjar om när den byts under tiden. */
  const stallFram = async (fil: F, avbrott: AbortSignal): Promise<Framstalld<S, M>> => {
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
      satt({ laser: valet !== null, framme: true, ...(nu.svar?.besked === 'oppnas-inte' ? {} : { svar: ny.svar }) }, ny.mer);
    } catch {
      if (igen !== min) return;
      [igen, egen] = [null, null];
      satt({ laser: valet !== null, svar: nej(fil.filnamn, 'gar-inte-att-visa', fil) });
    }
  };
  const stoppaIgen = (): void => {
    const den = igen;
    igen = null;
    den?.abort();
  };

  /** Läser och prövar filen. Kastar `Nekad`. */
  const lasFilen = async (fil: File, avbrott: AbortSignal): Promise<F> => {
    if (fil.size > STORSTA_EGNA) throw new Nekad('for-stor');
    const svar = await prova(fil, avbrott, inom);
    avbrott.throwIfAborted();
    if (typeof svar === 'string') throw new Nekad(svar);
    return svar;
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
      let ny: F | null = null;
      try {
        ny = await lasFilen(fil, min.signal);
        // Två filer på väg in i scenen skulle slå ut varandra.
        stoppaIgen();
        const stalld = await stallFram(ny, min.signal);
        [valet, egen, framme] = [null, ny, stalld];
        satt({ laser: false, svar: stalld.svar, framme: true }, stalld.mer);
      } catch (fel) {
        // Den som avbröt har redan skrivit läget.
        if (valet !== min) return;
        valet = null;
        satt({ svar: nej(fil.name, fel instanceof Nekad ? fel.skal : 'gar-inte-att-visa', ny) });
        await stallIgen();
      }
    },
    avbryt() {
      const den = valet;
      valet = null;
      den?.abort();
      // Utan ett val är det den förra filen som läses in igen, och då släpps den.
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
      satt({ laser: false, svar: null, framme: false }, utan);
    },
    vidScen(ny) {
      if (ny === scen) return;
      scen = ny;
      // Det egna försvann med sin scen.
      framme = null;
      if (nu.framme) satt({ framme: false }, utan);
      for (const kom of vantar) kom();
      if (!valet) void stallIgen();
    },
  };
}
