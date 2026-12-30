// Hämtar en fil med en tidsgräns, och läser en 3D-fil, bordets eller dockans. Varje fel är en mening som går att visa.
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import type { Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Så länge får en fil hämtas, svaret och innehållet tillsammans, i ms. Den största 3D-filen är dockans, högst 3 MB, och den hinner
 * fram också med 1 Mbit/s. Utan en gräns väntar sidan för alltid på en hämtning som hänger, och visar varken dealern eller korten.
 */
export const LANGSTA_HAMTNING = 30_000;

/**
 * Hämtar en fil och tar innehållet med `las`. `filen` börjar meningen, till exempel ”Bordets 3D-fil”. Avbryts `avbryt` nekas
 * löftet genast, med dess skäl.
 */
export async function hamtaFil<T>(filen: string, adress: string, las: (svar: Response) => Promise<T>, avbryt?: AbortSignal): Promise<T> {
  const stopp = new AbortController();
  const avbruten = (): void => stopp.abort(avbryt?.reason);
  if (avbryt?.aborted) avbruten();
  avbryt?.addEventListener('abort', avbruten);
  const forLange = new Error(`${filen} tog för lång tid att hämta. Kontrollera nätet och försök igen.`);
  const klocka = setTimeout(() => stopp.abort(forLange), LANGSTA_HAMTNING);
  let svar: Response;
  let fil: { readonly innehall: T } | null;
  try {
    svar = await fetch(adress, { signal: stopp.signal });
    fil = svar.ok ? { innehall: await las(svar) } : null;
  } catch (fel) {
    if (stopp.signal.aborted) throw stopp.signal.reason;
    throw new Error(`${filen} gick inte att hämta. Kontrollera nätet och försök igen.`, { cause: fel });
  } finally {
    clearTimeout(klocka);
    avbryt?.removeEventListener('abort', avbruten);
  }
  if (!fil) throw new Error(`${filen} gick inte att hämta. Servern svarade ${svar.status}.`);
  return fil.innehall;
}

export async function lasModell(filen: string, adress: string, avbryt?: AbortSignal): Promise<Group> {
  const fil = await hamtaFil(filen, adress, (svar) => svar.arrayBuffer(), avbryt);
  try {
    return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(fil, '')).scene;
  } catch (fel) {
    throw new Error(`${filen} är trasig.`, { cause: fel });
  }
}
