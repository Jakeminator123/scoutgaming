// Driftkontrollen av bokföringen: när den körs, det senaste utfallet och chefens rutt. Själva kontrollen är plånbokens.
// Den läser bara. Utfallet ligger i minnet, så en omstart börjar utan.
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import type { ScoutAktor } from '@scout/grund-konton/kanal';
import { kontrolleraNastaSpelare } from '@scout/grund-planbok/bocker';
import type { Bokkontroll } from '@scout/grund-planbok/bokkontroll';
import { felkod } from './logg.ts';
import type { Kanaltjanst, Klocka, Logga } from './typer.ts';

/** Bara prov byter ut dem. */
export type Bokval = Readonly<{
  provaNasta: typeof kontrolleraNastaSpelare;
  /** Efter starten. Under tiden hinner klockan avräkna rundorna som stod stilla medan servern var nere. */
  forstaMs: number;
  /** Från att en kontroll stämde till nästa. */
  glestMs: number;
  /** Från en avvikelse till nästa, och från det första felet. Varje fel till i rad dubblar väntan, högst till glestMs. */
  omMs: number;
}>;
const VAL: Bokval = { provaNasta: kontrolleraNastaSpelare, forstaMs: 60_000, glestMs: 3_600_000, omMs: 600_000 };

export type Bokforingskontroll = Readonly<{
  starta(): void;
  /** Ingen ny kontroll börjar, och den som pågår slutar efter spelaren som prövas. Klar då, för poolen stängs efteråt. */
  stang(): Promise<void>;
  /** En åt gången: den som frågar under en kontroll får vänta på samma. Kastar aldrig. */
  kontrollera(): Promise<void>;
  utfall(): Bokkontroll;
}>;

export function skapaBokforingskontroll(
  { pool, klocka, logga }: { pool: Databaspool; klocka: Klocka; logga: Logga },
  val: Partial<Bokval> = {},
): Bokforingskontroll {
  const { provaNasta, forstaMs, glestMs, omMs } = { ...VAL, ...val };
  let utfall: Bokkontroll = Object.freeze({ senast: null, misslyckad: null });
  let pagar: Promise<void> | null = null;
  let timer: NodeJS.Timeout | undefined;
  let stangd = false;
  let felIRad = 0;

  async function korEnGang(): Promise<void> {
    const vid = klocka.nu();
    const borjan = performance.now();
    const rad = (falt: Readonly<Record<string, string | number>>): void =>
      logga({ slag: 'bokforing', ...falt, tidMs: performance.now() - borjan });
    let avvikelser = 0;
    try {
      // En transaktion per spelare. En enda sats över allt växer med bokföringen, och databasen avbryter den efter 15 s.
      // Var och en är en läsande ögonblicksbild: databasen nekar varje skrivning, och ingen runda väntar på kontrollen.
      for (let sista: string | null = null; ;) {
        const svar = await transaktion(pool, (tx) => provaNasta(tx, sista), { lage: 'las' });
        if (svar === null) break;
        avvikelser += svar.fel.length;
        sista = svar.spelarId;
        // Stoppet väntar på den här. En halv kontroll är inget utfall.
        if (stangd) return;
      }
      felIRad = 0;
      utfall = Object.freeze({ senast: Object.freeze({ vid, avvikelser }), misslyckad: null });
      rad({ utfall: avvikelser === 0 ? 'stammer' : 'avviker', avvikelser });
    } catch (fel) {
      felIRad += 1;
      // Det förra utfallet står kvar: en avvikelse försvinner inte för att databasen var borta. Hann den här hitta fler
      // än så visas de, för annars kunde en spelare som aldrig går att läsa gömma alla som hittades före den.
      const fler = avvikelser > (utfall.senast?.avvikelser ?? 0);
      utfall = Object.freeze({ senast: fler ? Object.freeze({ vid, avvikelser }) : utfall.senast, misslyckad: vid });
      rad({ utfall: 'gick_inte', avvikelser, kod: felkod(fel) });
    }
  }
  function kontrollera(): Promise<void> {
    return (pagar ??= korEnGang().finally(() => (pagar = null)));
  }

  function tillNasta(): number {
    if (felIRad > 0) return Math.min(omMs * 2 ** (felIRad - 1), glestMs);
    return utfall.senast?.avvikelser === 0 ? glestMs : omMs;
  }
  /** Nästa väntan börjar när kontrollen är klar, så en långsam kontroll får aldrig en till efter sig i kö. */
  function efter(ms: number): void {
    if (stangd) return;
    timer = setTimeout(() => {
      void kontrollera().then(() => efter(tillNasta()));
    }, ms);
    timer.unref();
  }

  return Object.freeze({
    starta: () => efter(forstaMs),
    async stang() {
      stangd = true;
      clearTimeout(timer);
      await pagar;
    },
    kontrollera,
    utfall: () => utfall,
  });
}

/** Läser bara minnet, så en chef som laddar om sidan startar aldrig en kontroll. Ingressen släpper inte igenom någon fråga. */
export function svaraBokforing(tjanst: Pick<Kanaltjanst, 'bokforing'>): (aktor: ScoutAktor, begaran: Request) => Promise<Response> {
  return async (_aktor, begaran) => {
    if (begaran.method !== 'GET') throw new SakertFel('fel_metod', 405);
    return Response.json(tjanst.bokforing());
  };
}
