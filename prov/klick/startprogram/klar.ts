// Väntan på att något ska svara klar: true, och en ledig port att lova bort innan den som ska ha den är startad.
import { setTimeout as vila } from 'node:timers/promises';
import { taPort } from '../provsida.ts';

/** Så länge får webben och spelservern på sig att bli klara. */
export const LANGSTA_VANTAN = 60_000;

/**
 * Frågar hälsan på hela adressen halsa tills den säger klar: true. vem står först i felet, som aldrig säger adressen.
 * arRatt prövar sedan att det är rätt process som svarade, och ett nej räknas som inte klar.
 */
export async function vantaPaKlar(
  halsa: string, avbrott: AbortSignal, vem: string, arRatt: () => Promise<boolean> = async () => true,
): Promise<void> {
  while (!avbrott.aborted) {
    try {
      const svar = await fetch(halsa, { signal: AbortSignal.any([avbrott, AbortSignal.timeout(10_000)]) });
      if (((await svar.json()) as { klar?: unknown }).klar === true && (await arRatt())) return;
    } catch {
      // Den svarar inte än.
    }
    await vila(250);
  }
  throw new Error(`${vem} blev inte klar i tid.`);
}

/** Den första lediga på 127.0.0.1, släppt igen. Kastar när ingen är ledig. */
export async function ledigPort(portar: readonly number[]): Promise<number> {
  const { port, stang } = await taPort((_fraga, svar) => void svar.end(), ['127.0.0.1'], portar);
  await stang();
  return port;
}
