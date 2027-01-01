// Scenens byte när bolaget har lagt ut en ny version av spelet: det nya hämtas medan det gamla syns, och visas när insatserna är
// öppna. Den som öppnar sidan mitt i rundan får rundans egen scen. Ren kod. Inget härifrån når bordet: ett svar som saknas, dröjer eller är fel gör bara att den förra scenen är kvar.
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { medTidsgrans, type Tidtagare } from './avbryt.ts';
import type { Scenpaket } from './scenpaket.ts';

/** Så länge får den nya scenen hämtas, i ms. Sedan frågar nästa fönster igen. */
const HAMTAS_MS = 10_000;

type Laget = Pick<Bordslage, 'phase' | 'windowId' | 'configVersion'>;
export type Scenbytesval = {
  /** Det som visas nu. */
  paket: Scenpaket;
  hamta(configVersion: number, avbryt: AbortSignal): Promise<Scenpaket | null>;
  tid: Tidtagare;
  /** Ja: ingen dealer får synas, för rundans egen scen hämtas. Nej: det som gäller får visas. */
  hall(ja: boolean): void;
  /** Det som ska visas från och med nu. `omstart`: scenen eller klippen är andra, så bilden måste börja om. Aldrig mitt i en runda, utom medan `hall` är ja. */
  visa(paket: Scenpaket, omstart: boolean): void;
};

/** Det som är lika behåller sitt gamla objekt, så att bilden inte börjar om för att bara versionen är ny. */
const behall = <T>(gammalt: T, nytt: T): T => (JSON.stringify(gammalt) === JSON.stringify(nytt) ? gammalt : nytt);

/**
 * Kör `lage` för varje läge från servern. Högst en fråga åt gången, och en per fönster och version.
 *
 * Öppnas sidan mitt i en runda kan paketet vara nyare än rundan. Då är bordet platt medan rundans egen version hämtas, och den visas
 * genast. Går den inte att få visas paketet. Den nyare hämtas igen i nästa fönster.
 */
export function skapaScenbyte({ paket, hamta, tid, hall, visa }: Scenbytesval): { lage(lage: Laget): void; stang(): void } {
  const stangning = new AbortController();
  let visas = paket, hamtat: Scenpaket | null = null, nu: Laget | null = null, fragat = '', vantar = false;
  /** Inget läge har kommit än, och `hall` är ja. */
  let forst = true, haller = false;

  function prova(): void {
    if (!nu || stangning.signal.aborted) return;
    const { phase, windowId, configVersion } = nu, aldre = configVersion < visas.version;
    // Servern går aldrig tillbaka. Äldre är rundan bara när sidan öppnades med en nyare version, och det säger det första läget.
    if (aldre && forst) hall((haller = true));
    forst = false;
    if (!aldre) slappFram();
    if (configVersion === visas.version || (aldre && !haller)) return;
    if (hamtat?.version === configVersion) {
      // Mitt i en runda står dealern kvar. Nästa fönster är ett nytt läge.
      if (phase !== 'bets' && !haller) return;
      const fore = visas;
      visas = { version: hamtat.version, scen: behall(fore.scen, hamtat.scen), klipp: behall(fore.klipp, hamtat.klipp), utseende: behall(fore.utseende, hamtat.utseende) };
      hamtat = null;
      visa(visas, visas.scen !== fore.scen || visas.klipp !== fore.klipp);
      return slappFram();
    }
    const fragan = `${windowId} ${configVersion}`;
    if (vantar) return;
    // Frågan är redan ställd, och svaret gick inte att använda.
    if (fragan === fragat) return slappFram();
    fragat = fragan;
    void fraga(configVersion);
  }
  function slappFram(): void {
    if (haller) hall((haller = false));
  }
  async function fraga(version: number): Promise<void> {
    vantar = true;
    const { signal, slapp } = medTidsgrans([stangning.signal], HAMTAS_MS, tid);
    try {
      // Den som hämtar kan strunta i signalen. Då är det ändå slut här.
      const avbruten = new Promise<never>((_, nej) => { signal.addEventListener('abort', () => nej(signal.reason), { once: true }); });
      const svar = await Promise.race([hamta(version, signal), avbruten]);
      if (svar?.version === version) hamtat = svar;
    } catch {
      // Den förra scenen är kvar.
    }
    slapp();
    vantar = false;
    // Läget kan ha gått vidare medan svaret var på väg.
    prova();
  }
  return {
    lage(lage) {
      nu = lage;
      prova();
    },
    stang: () => stangning.abort(),
  };
}
