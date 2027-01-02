// Skickar glömskorna i kön till Sprites, en i taget, tills svaret är Klart. Rundan, bordsbilden och stängningen väntar aldrig på
// ett svar: varvet går i bakgrunden, och ett avbrott mitt i lämnar raden i kön.
import type { Glomskeko, Glomskerad, TagenGlomska } from '@scout/grund-spelbord';
import { skapaAnrop } from '../bordsbild/anrop.ts';
import type { Bordsbilder } from '../bordsbild/bordsbilder.ts';
import { felkod, skapaGlesLogg } from '../logg.ts';
import type { Klocka, Logga, Spritesval } from '../typer.ts';

/** Förvalen står efter varje fält. Bara prov anger egna. */
export type Sandartider = Readonly<{
  /** 5 000 mellan två varv. En ny begäran ger ett varv direkt. */
  varvMs: number;
  /** 5 000. Kortare än köns första väntan, så att ingen annan server tar raden under anropet. */
  anropMs: number;
  /** 1 800 000 till nästa försök när Sprites säger att formen är fel. Det går inte över förrän koden är rättad. */
  felbyggdMs: number;
  /** 60 000 mellan två rader i loggen med samma orsak. */
  sallanMs: number;
  hamta?: typeof fetch;
}>;
export const SANDARTIDER: Sandartider = { varvMs: 5_000, anropMs: 5_000, felbyggdMs: 1_800_000, sallanMs: 60_000 };

type Sandarval = Readonly<{
  sprites: Spritesval;
  klocka: Klocka;
  logga: Logga;
  ko: Glomskeko;
  bilderna: Pick<Bordsbilder, 'glomd' | 'synka'>;
}>;

/** Koden är fel, eller nyckeln. Båda syns i loggen med ett eget namn. */
const ORSAK: Readonly<Record<number, string>> = { 400: 'felbyggd', 413: 'felbyggd', 415: 'felbyggd', 401: 'nyckeln_nekas', 403: 'nyckeln_nekas' };

/** En gjord glömska. En ny begäran från samma spelare har en annan tid. */
const nyckeln = ({ spelare, hos, skriven }: Glomskerad): string => JSON.stringify([spelare, hos, skriven]);

export function skapaSandaren({ sprites, klocka, logga, ko, bilderna }: Sandarval, tider: Partial<Sandartider> = {}) {
  const { varvMs, anropMs, felbyggdMs, sallanMs, hamta } = { ...SANDARTIDER, ...tider };
  const livet = new AbortController();
  const anropa = skapaAnrop({ sprites, livet: livet.signal, anropMs, ...(hamta ? { hamta } : {}) });
  const skriv = skapaGlesLogg('glomska_fel', { logga, klocka, sallanMs });
  /** De gjorda vars nya bild är beställd här. */
  let bestallda = new Set<string>();
  let varvet: Promise<void> | null = null;
  let igen = false;
  let timer: NodeJS.Timeout | undefined;

  /** Falskt: Sprites tar inte emot just nu, så resten av kön får vänta till nästa varv. */
  async function skickaEn(tagen: TagenGlomska): Promise<boolean> {
    const { spelare, hos, forsok } = tagen;
    const borjan = performance.now();
    const utfall = await (hos ? anropa('/glom/hos-dealer', JSON.stringify({ ...hos, spelare })) : anropa('/glom/spelaren', JSON.stringify({ spelare })));
    const rad = { form: hos ? 'hos_dealern' : 'helt', ...(hos ? { bolagId: hos.bolag, dealerId: hos.dealer } : {}), forsok, tidMs: performance.now() - borjan };
    if (utfall.orsak === 'klart') {
      await ko.klar(tagen);
      bilderna.glomd(tagen);
      bestallda.add(nyckeln(tagen));
      logga({ slag: 'glomska', ...rad });
      return true;
    }
    if (livet.signal.aborted) return false;
    const { orsak, ...falt } = utfall;
    const skal = (orsak === 'status' && ORSAK[falt.status ?? 0]) || orsak;
    skriv(skal, { ...rad, ...falt });
    // Väntan till nästa försök är redan skriven. Bara den som aldrig går fram som den är skjuts upp längre.
    if (skal !== 'felbyggd') return false;
    await ko.vanta(tagen, felbyggdMs);
    return true;
  }

  /** Den nya bilden ligger bara i minnet hos servern som skickade glömskan, och den kan ha stannat. Varje server beställer därför sin. */
  async function bestallBilderna(): Promise<void> {
    const gjorda = await ko.gjorda();
    for (const en of gjorda) if (!bestallda.has(nyckeln(en))) bilderna.glomd(en);
    bestallda = new Set(gjorda.map(nyckeln));
  }

  async function gor(): Promise<void> {
    await bilderna.synka();
    await bestallBilderna();
    await ko.stada();
    while (!livet.signal.aborted) {
      const tagen = await ko.ta();
      if (!tagen || !(await skickaEn(tagen))) return;
    }
  }

  /** Ett varv nu. Pågår ett redan går ett till direkt efter. */
  function vack(): void {
    clearTimeout(timer);
    if (livet.signal.aborted) return;
    igen = varvet !== null;
    varvet ??= gor().catch((fel: unknown) => {
      if (!livet.signal.aborted) skriv('kon', { kod: felkod(fel) });
    }).finally(() => {
      varvet = null;
      if (livet.signal.aborted) return;
      if (igen) return vack();
      timer = setTimeout(vack, varvMs);
      timer.unref();
    });
  }

  return Object.freeze({
    vack,
    /** Bryter anropet och väntar in varvet. Det som inte hann bli klart ligger kvar i kön, för nästa server. */
    async stang(): Promise<void> {
      livet.abort();
      clearTimeout(timer);
      await varvet;
    },
  });
}
