// Ett anrop till Sprites, för bordsbilden och för glömskan: nyckeln i huvudet, en egen tidsgräns, ingen omdirigering och ett svar
// som prövas mot kontraktet. Det kastar aldrig, och utfallet bär aldrig adressen eller kroppen.
import { lasJson, provaAvslag, provaKlart, STORSTA_KROPP, type Avslagsorsak } from '@scout/tjanster-sprites/kontrakt';
import { felkod } from '../logg.ts';
import type { Spritesval } from '../typer.ts';

export type Anropsutfall =
  | { orsak: 'klart' }
  | { orsak: Avslagsorsak | 'tidsgrans' | 'nas_inte' | 'status' | 'trasigt_svar'; kod?: string; status?: number };
type Anropsval = Readonly<{
  sprites: Spritesval;
  /** Bryter det som är på väg. */
  livet: AbortSignal;
  anropMs: number;
  hamta?: typeof fetch;
}>;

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

export const skapaAnrop = ({ sprites, livet, anropMs, hamta = fetch }: Anropsval) => async (vag: string, kropp: string): Promise<Anropsutfall> => {
  const avbrott = new AbortController();
  const klockan = setTimeout(() => avbrott.abort(), anropMs);
  try {
    const svar = await hamta(`${sprites.adress}${vag}`, {
      method: 'POST', body: kropp, redirect: 'manual', signal: AbortSignal.any([avbrott.signal, livet]),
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
};
