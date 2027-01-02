// Spelaren ber att bli glömd. Ordningen är hela poängen: raden skrivs i kön, historiken börjar om i minnet, och först sedan byggs
// en ny bild och spelaren får sitt svar. Faller servern efter raden skickas den ändå. Reglerna står i LAS-MIG.md.
import type { SpelarAktor } from '@scout/grund-konton/kanal';
import type { Glomska, Glomskeko } from '@scout/grund-spelbord';
import type { Bordsbilder } from '../bordsbild/bordsbilder.ts';
import { referensen } from '../bordsbild/spelarna.ts';
import type { Klocka, Logga, Spritesval } from '../typer.ts';
import type { Glomskesvar, Glomskeval } from './kommandot.ts';
import { type Sandartider, skapaSandaren } from './sandaren.ts';

/** Så lång tid går mellan två likadana begäranden från samma spelare. */
export const MINST_MELLAN_MS = 10_000;

export type Glomskeportar = Readonly<{
  sprites: Spritesval;
  klocka: Klocka;
  logga: Logga;
  ko: Glomskeko;
  bilderna: Pick<Bordsbilder, 'glom' | 'glomd' | 'synka'>;
  /** Bolaget och dealern vid bordet där spelaren sitter. Kastar när spelaren inte sitter där. null: scenen har ingen dealer. */
  dealern: (aktor: SpelarAktor, bordId: string) => Promise<Glomska['hos']>;
}>;

export function skapaGlomskan({ dealern, ...portar }: Glomskeportar, tider: Partial<Sandartider> = {}) {
  const { sprites, klocka, ko, bilderna } = portar;
  const sandaren = skapaSandaren(portar, tider);
  const pagar = new Map<string, Promise<Glomskesvar>>();
  /** När varje begäran togs. En som inte blev skriven spärrar ingenting. */
  const tagna = new Map<string, number>();

  async function skriv(aktor: SpelarAktor, vad: Glomskeval, bordId: string, nyckel: string): Promise<Glomskesvar> {
    const hos = vad === 'dealern' ? await dealern(aktor, bordId) : null;
    // Utan dealer finns Sprites inte vid bordet, och då har ingen där minnen.
    if (vad === 'dealern' && !hos) return { op: 'glom', utfall: 'avstangd' };
    const skriven = await ko.lagg({ spelare: referensen(sprites.referenshemlighet, aktor.kontoId), hos });
    tagna.set(nyckel, klocka.nu());
    bilderna.glom(skriven);
    sandaren.vack();
    return { op: 'glom', utfall: 'tagen' };
  }

  return Object.freeze({
    /** Spelaren är alltid sessionens. Tryck som kommer samtidigt delar samma rad och samma svar. */
    begar(aktor: SpelarAktor, vad: Glomskeval, bordId: string): Promise<Glomskesvar> {
      const nyckel = vad === 'helt' ? aktor.kontoId : `${aktor.kontoId}:${bordId}`;
      const delad = pagar.get(nyckel);
      if (delad) return delad;
      const nu = klocka.nu();
      for (const [en, vid] of tagna) if (Math.abs(nu - vid) >= MINST_MELLAN_MS) tagna.delete(en);
      const vid = tagna.get(nyckel);
      if (vid !== undefined) return Promise.resolve({ op: 'glom', utfall: 'nyss', igenOmMs: Math.min(MINST_MELLAN_MS, vid + MINST_MELLAN_MS - nu) });
      const svar = skriv(aktor, vad, bordId, nyckel).finally(() => pagar.delete(nyckel));
      pagar.set(nyckel, svar);
      return svar;
    },
    /** Det som väntade i kön när servern startade skickas direkt. */
    starta: (): void => sandaren.vack(),
    stang: (): Promise<void> => sandaren.stang(),
  });
}
