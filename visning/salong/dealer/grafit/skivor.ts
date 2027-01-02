// Tungt arbete i små skivor. Den som arbetar skriver `yield` där det går att pausa, och sidan får andas mellan skivorna.
import { sidbytetSlut } from '../../rum/andrum.ts';

/** Så länge får en skiva hålla sidan, i millisekunder. */
const SKIVA = 8;

/** Svarar när sidan har fått göra sitt. setTimeout väntar minst fyra millisekunder efter några varv, och det gör inte en kanal. */
function nastaVarv(): Promise<void> {
  return new Promise((klar) => {
    const kanal = new MessageChannel();
    kanal.port1.onmessage = () => {
      kanal.port1.close();
      klar();
    };
    kanal.port2.postMessage(null);
  });
}

/** Kör arbetet till slut. Kastar signalens skäl om någon avbryter, och kör då inget mer. */
export async function iSkivor<T>(arbete: Generator<void, T>, signal?: AbortSignal): Promise<T> {
  for (;;) {
    signal?.throwIfAborted();
    const start = performance.now();
    do {
      const steg = arbete.next();
      if (steg.done) return steg.value;
    } while (performance.now() - start < SKIVA);
    await nastaVarv();
    await sidbytetSlut();
  }
}
