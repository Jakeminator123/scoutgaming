// Frågar i terminalen, en fråga i taget. Ett dolt svar syns aldrig, inte heller hur långt det är.
import { createInterface, type Interface } from 'node:readline';
import { Writable } from 'node:stream';
import { AVBRUTET, Demostopp, type Fraga } from './utlaggning.ts';

type In = NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?(ra: boolean): unknown };
type Ut = NodeJS.WritableStream & { isTTY?: boolean };
/** Frågans text slutar med kolon. Blanksteget efter läggs till här. */
export type Inskrivning = { fraga: Fraga; stang(): void };

/** Tar emot det som readline annars hade visat: varje tecken, varje backsteg och raden när den ritas om. */
const ingenstans = (): Writable => new Writable({ write: (_bit, _kodning, klar) => klar() });

/**
 * null när ingen kan skriva in något, eller när terminalen inte kan dölja det som skrivs. Medan en fråga är öppen skriver
 * terminalen inget själv. Efter svaret, Ctrl+C och stang() är den som förut, så Ctrl+C mellan frågorna är en vanlig signal.
 */
export function oppnaInskrivning(inn: In, ut: Ut): Inskrivning | null {
  if (!inn.isTTY || !ut.isTTY || typeof inn.setRawMode !== 'function') return null;
  let oppen: Interface | undefined;
  let stangd = false;

  const fraga: Fraga = (text, { dolt = false } = {}) =>
    new Promise((klar, avbruten) => {
      if (stangd) return avbruten(new Demostopp(AVBRUTET));
      if (oppen) return avbruten(new Error('En fråga i taget.'));
      // En ny läsare per fråga: annars hade pil upp visat det förra svaret, som kan vara ett lösenord.
      const lasare = createInterface({ input: inn, output: dolt ? ingenstans() : ut, terminal: true });
      oppen = lasare;
      let besvarad = false;
      lasare.once('line', (svaret) => {
        besvarad = true;
        klar(svaret);
        lasare.close();
      });
      // Kommer efter svaret, efter Ctrl+C, efter stang() och när terminalen försvinner. Har svaret kommit gör nejet inget.
      lasare.once('close', () => {
        oppen = undefined;
        if (dolt || !besvarad) ut.write('\n');
        avbruten(new Demostopp(AVBRUTET));
      });
      const ledtext = `${text} `;
      if (dolt) ut.write(ledtext);
      lasare.setPrompt(ledtext);
      lasare.prompt();
    });

  const stang = (): void => {
    stangd = true;
    inn.off('end', stang);
    oppen?.close();
  };
  // Före läsaren: försvinner terminalen mitt i ett svar är halva svaret inget svar.
  inn.on('end', stang);
  return { fraga, stang };
}
