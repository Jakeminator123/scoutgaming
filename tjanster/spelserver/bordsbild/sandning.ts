// Vägen till Sprites: ett anrop åt gången per bord, och högst en bild som väntar. En nyare bild ersätter den som väntar.
// Ingen väntar på svaret, och ett svar som uteblir ändrar ingenting vid bordet. Inga andra omförsök görs.
import {
  lasJson, provaAvslag, provaBordsbild, provaKlart, STORSTA_KROPP, type Avslagsorsak, type Bordet,
} from '@scout/tjanster-sprites/kontrakt';
import { felkod } from '../logg.ts';
import type { Klocka, Spritesval } from '../typer.ts';
import type { Innehall } from './bilden.ts';

/** Så länge får ett anrop ta. Under tiden byts den väntande bilden ut, så att nästa alltid är den senaste. */
export const LANGSTA_ANROP_MS = 3_000;
/** Steget när Sprites har en högre version än den här servern, efter en klocka som har ställts tillbaka. Det dubblas för varje nej i rad. */
const HOPP_MS = 60_000;
const FLEST_DUBBLINGAR = 14;

/** Varför bilden inte togs emot. falt är den del av formen som nekades, aldrig dess värde. */
export type Utfall =
  | { orsak: 'klart' }
  | { orsak: Avslagsorsak | 'bilden_nekad' | 'tidsgrans' | 'nas_inte' | 'status' | 'trasigt_svar'; kod?: string; falt?: string; status?: number };
export type Sandval = Readonly<{
  sprites: Spritesval;
  klocka: Klocka;
  /** Efter varje anrop, och när en bild stannade i prövningen. Kastar aldrig. */
  vidUtfall: (bordet: Bordet, utfall: Utfall, tidMs: number) => void;
  hamta?: typeof fetch;
  anropMs?: number;
}>;

type Lage = {
  version: number;
  /** Antal gammal_version i rad. */
  hopp: number;
  vantar: { bordet: Bordet; innehall: Innehall } | null;
  /** Det Sprites senast tog emot, utan versionen och tiderna. null: nästa bild skickas vad den än visar. */
  mottaget: string | null;
  skickar: boolean;
};

/** Prövarens mening börjar med fältet: platser[0].namn blir platser_0_namn. Resten av meningen loggas inte. */
const faltet = (fel: string): string => fel.split(' ')[0]!.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 63);

/** Kroppen, eller null när den är större än ett svar får vara. Resten läses då aldrig. */
async function litenKropp(svar: Response): Promise<string | null> {
  const delar: Uint8Array[] = [];
  let byte = 0;
  for await (const del of svar.body ?? []) {
    byte += del.length;
    if (byte > STORSTA_KROPP) return null;
    delar.push(del);
  }
  return Buffer.concat(delar).toString();
}

export type Sandning = ReturnType<typeof skapaSandning>;

export function skapaSandning({ sprites, klocka, vidUtfall, hamta = fetch, anropMs = LANGSTA_ANROP_MS }: Sandval) {
  const borden = new Map<string, Lage>();
  const pagar = new Set<Promise<void>>();
  const livet = new AbortController();

  async function anropa(kropp: string): Promise<Utfall> {
    const avbrott = new AbortController();
    const klockan = setTimeout(() => avbrott.abort(), anropMs);
    try {
      const svar = await hamta(`${sprites.adress}/bordsbild`, {
        method: 'POST', body: kropp, redirect: 'manual', signal: AbortSignal.any([avbrott.signal, livet.signal]),
        headers: { authorization: `Bearer ${sprites.nyckel}`, 'content-type': 'application/json' },
      });
      const { status } = svar;
      if (status !== 200 && status !== 409) {
        await svar.body?.cancel();
        return { orsak: 'status', status };
      }
      const text = await litenKropp(svar);
      if (text === null) return { orsak: 'trasigt_svar', status };
      if (status === 200) return lasJson(text, STORSTA_KROPP, provaKlart).ok ? { orsak: 'klart' } : { orsak: 'trasigt_svar', status };
      const avslag = lasJson(text, STORSTA_KROPP, provaAvslag);
      return avslag.ok ? { orsak: avslag.varde.orsak } : { orsak: 'trasigt_svar', status };
    } catch (fel) {
      if (avbrott.signal.aborted) return { orsak: 'tidsgrans' };
      // Nodes egen text bär adressen. Koden räcker.
      return { orsak: 'nas_inte', kod: felkod((fel as { cause?: unknown }).cause ?? fel) };
    } finally {
      clearTimeout(klockan);
    }
  }

  /** Skickar det som väntar tills inget gör det. Versionen och tiden sätts först här. */
  async function tom(lage: Lage): Promise<void> {
    lage.skickar = true;
    try {
      while (lage.vantar && !livet.signal.aborted) await skickaEn(lage, lage.vantar);
    } finally {
      // I samma steg som den sista kontrollen: annars blir en bild som kommer däremellan liggande.
      lage.skickar = false;
    }
  }
  async function skickaEn(lage: Lage, { bordet, innehall }: NonNullable<Lage['vantar']>): Promise<void> {
    lage.vantar = null;
    const { synligFran: _tid, ...visat } = innehall;
    const avtryck = JSON.stringify([bordet, visat]);
    if (avtryck === lage.mottaget) return;
    const skickad = klocka.nu();
    // Klockan gör att räknaren aldrig börjar om, heller inte efter en omstart. Den ökar med minst ett om klockan står still.
    lage.version = Math.max(lage.version + 1, skickad);
    const bilden = provaBordsbild({ ...bordet, version: lage.version, skickad, ...innehall });
    if (!bilden.ok) {
      vidUtfall(bordet, { orsak: 'bilden_nekad', falt: faltet(bilden.fel) }, 0);
      return;
    }
    const borjan = performance.now();
    const utfall = await anropa(JSON.stringify(bilden.varde));
    if (livet.signal.aborted) return;
    lage.mottaget = utfall.orsak === 'klart' ? avtryck : null;
    if (utfall.orsak === 'gammal_version') lage.version += HOPP_MS * 2 ** Math.min(lage.hopp++, FLEST_DUBBLINGAR);
    else lage.hopp = 0;
    vidUtfall(bordet, utfall, performance.now() - borjan);
  }

  return {
    /** Svarar direkt. Visar bilden samma sak som Sprites redan har skickas den inte. */
    skicka(bordet: Bordet, innehall: Innehall): void {
      if (livet.signal.aborted) return;
      const nyckel = `${bordet.bolag}:${bordet.bord}`;
      const lage: Lage = borden.get(nyckel) ?? { version: 0, hopp: 0, vantar: null, mottaget: null, skickar: false };
      borden.set(nyckel, lage);
      lage.vantar = { bordet, innehall };
      if (lage.skickar) return;
      const arbete: Promise<void> = tom(lage).finally(() => pagar.delete(arbete));
      pagar.add(arbete);
    },

    /** Bryter det som är på väg. Det som väntar skickas aldrig. */
    async stang(): Promise<void> {
      livet.abort();
      await Promise.allSettled(pagar);
    },
  };
}
