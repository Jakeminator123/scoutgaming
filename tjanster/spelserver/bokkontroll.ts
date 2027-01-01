// Driftkontrollen av bokföringen: när den körs, det senaste utfallet och chefens rutt. Själva kontrollen är plånbokens.
// Den läser bara. Utfallet ligger i minnet, så en omstart börjar utan.
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import type { ScoutAktor } from '@scout/grund-konton/kanal';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import type { Bokkontroll } from '@scout/grund-planbok/bokkontroll';
import { felkod } from './logg.ts';
import type { Kanaltjanst, Klocka, Logga } from './typer.ts';

/** Bara prov byter ut dem. */
export type Bokval = Readonly<{
  kontrollera: typeof kontrolleraBocker;
  /** Efter starten. Under tiden hinner klockan avräkna rundorna som stod stilla medan servern var nere. */
  forstaMs: number;
  /** Från att en kontroll stämde till nästa. */
  glestMs: number;
  /** Från en avvikelse, eller en kontroll som inte gick att göra, till nästa. */
  omMs: number;
}>;
const VAL: Bokval = { kontrollera: kontrolleraBocker, forstaMs: 60_000, glestMs: 3_600_000, omMs: 600_000 };

export type Bokforingskontroll = Readonly<{
  starta(): void;
  /** Ingen ny kontroll börjar. Klar när den som pågår är det, för poolen stängs efteråt. */
  stang(): Promise<void>;
  /** En åt gången: den som frågar under en kontroll får vänta på samma. Kastar aldrig. */
  kontrollera(): Promise<void>;
  utfall(): Bokkontroll;
}>;

export function skapaBokforingskontroll(
  { pool, klocka, logga }: { pool: Databaspool; klocka: Klocka; logga: Logga },
  val: Partial<Bokval> = {},
): Bokforingskontroll {
  const { kontrollera: las, forstaMs, glestMs, omMs } = { ...VAL, ...val };
  let utfall: Bokkontroll = Object.freeze({ senast: null, misslyckad: null });
  let pagar: Promise<void> | null = null;
  let timer: NodeJS.Timeout | undefined;
  let stangd = false;

  async function korEnGang(): Promise<void> {
    const vid = klocka.nu();
    const borjan = performance.now();
    const rad = (falt: Readonly<Record<string, string | number>>): void =>
      logga({ slag: 'bokforing', ...falt, tidMs: performance.now() - borjan });
    try {
      // En läsande ögonblicksbild: databasen nekar varje skrivning, och kontrollen väntar aldrig på en runda eller tvärtom.
      const { length: avvikelser } = await transaktion(pool, (tx) => las(tx), { lage: 'las' });
      utfall = Object.freeze({ senast: Object.freeze({ vid, avvikelser }), misslyckad: null });
      rad({ utfall: avvikelser === 0 ? 'stammer' : 'avviker', avvikelser });
    } catch (fel) {
      // Det förra utfallet står kvar: en avvikelse försvinner inte för att databasen var borta.
      utfall = Object.freeze({ ...utfall, misslyckad: vid });
      rad({ utfall: 'gick_inte', kod: felkod(fel) });
    }
  }
  function kontrollera(): Promise<void> {
    return (pagar ??= korEnGang().finally(() => (pagar = null)));
  }

  /** Nästa väntan börjar när kontrollen är klar, så en långsam kontroll får aldrig en till efter sig i kö. */
  function efter(ms: number): void {
    if (stangd) return;
    timer = setTimeout(() => {
      void kontrollera().then(() => efter(utfall.misslyckad === null && utfall.senast?.avvikelser === 0 ? glestMs : omMs));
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
