// Delar upp bygget i korta pass, så att sidan hinner rita och svara mellan dem.
import { sidbytetSlut } from '../../rum/andrum.ts';

/** Så länge räknar ett pass innan sidan får ta vid, i millisekunder. */
const LANGD = 7;

export type Pass = {
  /** Sant när passet har varat tillräckligt länge. Billigt nog att fråga i varje rad. */
  slut(): boolean;
  /** Släpper fram sidan och börjar ett nytt pass. Kastar om någon har avbrutit bygget. */
  vila(): Promise<void>;
};

/** En ny uppgift i webbläsarens kö. Till skillnad från setTimeout väntar den aldrig längre än den måste. */
const nasta = (): Promise<void> =>
  new Promise((klar) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      klar();
    };
    port2.postMessage(null);
  });

export function skapaPass(signal?: AbortSignal): Pass {
  let start = performance.now();
  return {
    slut: () => performance.now() - start > LANGD,
    async vila() {
      signal?.throwIfAborted();
      await nasta();
      await sidbytetSlut();
      signal?.throwIfAborted();
      start = performance.now();
    },
  };
}
