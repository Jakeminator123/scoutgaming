// Den som inte får plats vid ett fullt bord väntar på en. Bordet räknar en väntan i 30 sekunder, så den förnyas var tionde
// så länge bordet är fullt. Väntan har en egen kommandoklient, så ett svar som försvinner aldrig låser spelarens knappar.
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Tidtagare } from './avbryt.ts';
import type { Kommandoklient } from './kommandon.ts';

export const FORNYA_MS = 10_000;

/**
 * Samma regel som bordet: fullt är när varje plats har en ägare och, medan insatserna läggs, också en insats.
 * nu är serverns tid just nu, aldrig lägets serverNow: läget kan ligga kvar långt efter att pausen är slut.
 */
export function vantarPaPlats(lage: Bordslage | null, nu: number): boolean {
  if (!lage || lage.owners.length === 0 || lage.me.seats.length > 0) return false;
  if (lage.me.pausedUntil !== null && lage.me.pausedUntil > nu) return false;
  return lage.owners.every((agare, i) => {
    const insats = lage.bets[i];
    return agare !== null && (lage.phase !== 'bets' || (insats !== undefined && insats.main + insats.pp + insats.tp > 0));
  });
}

/**
 * uppdatera anropas för varje nytt läge, när anslutningen kommer tillbaka och när spelarens paus är slut. stoppa är
 * slutgiltigt. nu ger serverns tid, klockans nu(): pausen prövas mot den, också med ett läge som har legat kvar.
 */
export function skapaVantan(p: {
  nyKlient: () => Kommandoklient; bord: () => { lage: Bordslage | null; ansluten: boolean }; nu: () => number; tid: Tidtagare;
}): { uppdatera(): void; stoppa(): void } {
  const { nyKlient, bord, nu, tid } = p;
  let klient: Kommandoklient | null = null;
  let timer: { id: unknown } | null = null;
  let skickar = false, stoppad = false, skickadVid = -Infinity;

  function vantar() {
    if (stoppad) return false;
    const { lage, ansluten } = bord();
    return ansluten && vantarPaPlats(lage, nu());
  }
  function rensa() {
    if (timer) tid.rensa(timer.id);
    timer = null;
  }
  function uppdatera() {
    if (!vantar()) return rensa();
    if (timer || skickar) return;
    const kvar = skickadVid + FORNYA_MS - nu();
    timer = { id: tid.satt(() => void fornya(), Math.min(FORNYA_MS, Math.max(0, kvar))) };
  }
  async function fornya() {
    timer = null;
    if (skickar || !vantar()) return;
    skickar = true;
    skickadVid = nu();
    try {
      // En klient som är osäker håller kvar sitt nummer. Nästa väntan är ett nytt kommando, så klienten byts ut.
      if (klient?.lage !== 'ledig') {
        klient?.stoppa();
        klient = nyKlient();
      }
      const svar = await klient.skicka({ op: 'wait' });
      // Utan inloggning eller rätt till bordet är väntan slut. Anslutningen säger det till spelaren.
      if ('http' in svar && (svar.http === 401 || svar.http === 403)) stoppa();
    } catch {
      // Nästa förnyelse skickar ett nytt kommando.
    } finally {
      skickar = false;
      uppdatera();
    }
  }
  function stoppa() {
    stoppad = true;
    rensa();
    klient?.stoppa();
    klient = null;
  }
  return { uppdatera, stoppa };
}
