// Scenen Dealern: den neutrala dealern vid bordet. En rad i listan är en eller flera bakade rörelser i följd, och sidans
// knappar spelar, pausar och stegar. En fil som saknas eller är trasig stoppar aldrig bordet: sidan säger det, och kortet läggs ändå.
import type { KortId } from '@scout/innehall-bord/format';
import { type Bakning, lasBakning } from '@scout/innehall-rigg/bakfil';
import type { Bordskort, Docka, Dockled, Kortmotiv } from '@scout/visning-scen3d';
import type { Dockmapp, Dockrad } from '../dockmappen.ts';
import type { Dealersida } from '../kontrakt.ts';
import { startaBordet } from './bordet.ts';
import { ADRESSER, bakadAdress } from './mall.ts';
import { fonster, type Reglage } from './webbtyper.ts';

const VALORER: readonly Kortmotiv['r'][] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const FARGER: readonly Kortmotiv['s'][] = ['♠', '♥', '♦', '♣'];
/** Dealerns andra kort ligger med baksidan upp, och ingen vänder det här. */
const DOLT: KortId = 'DC2';

/** Samma kort varje gång. */
function kortet(id: KortId): Bordskort {
  const tal = Number(id.replace(/\D/g, '')) * 5;
  return { id, motiv: id === DOLT ? null : { r: VALORER[tal % VALORER.length]!, s: FARGER[tal % FARGER.length]! } };
}

/** Handen och kortets nummer i den: `P2H1C3` är `P2H1C` och 3. */
const delar = (id: KortId): readonly [hand: string, nr: number] => {
  const efter = id.lastIndexOf('C') + 1;
  return [id.slice(0, efter), Number(id.slice(efter))];
};

/** Korten som ska ligga när `nya` ges: handens tidigare kort finns, och de som ges en gång till är borta. */
function bordetFore(lagda: readonly KortId[], nya: readonly KortId[]): readonly KortId[] {
  const [forsta] = nya;
  if (!forsta) return lagda;
  const [hand, nr] = delar(forsta);
  const andra = lagda.filter((id) => delar(id)[0] !== hand);
  return [...andra, ...Array.from({ length: nr - 1 }, (_, i) => `${hand}${i + 1}` as KortId)];
}

/**
 * Så länge får en bakad fil hämtas, svaret och innehållet tillsammans, i ms. Servern är den egna datorn eller en i samma nät, så
 * en fil som inte är framme då hänger, och räknas som trasig. Lika länge väntar scenen på en film.
 */
const LANGSTA_HAMTNING = 15_000;

const UTAN_VILA = 'Dealerns vila gick inte att läsa. Dealern syns när du spelar en rörelse, och stannar sedan där rörelsen började.';

const text = (fel: unknown): string => (fel instanceof Error ? fel.message : String(fel));

/** Tiden för ett arbete, som mätningen i mat-dealern.ts läser. */
async function matt<T>(namn: string, arbete: () => T | Promise<T>): Promise<T> {
  const start = performance.now();
  const svar = await arbete();
  performance.measure(namn, { start });
  return svar;
}

/** Klar när nästa bild har visats. En räkning som får sidan att stå still börjar efter den, så att det nyss skrivna syns. */
const nastaBild = (): Promise<void> => new Promise((klar) => fonster.requestAnimationFrame(() => setTimeout(klar)));

export async function startaDealern(yta: unknown, val: Readonly<Record<string, string>>): Promise<Dealersida> {
  const { rader, vilor } = JSON.parse(fonster.document.body.dataset.dealer ?? '') as Pick<Dockmapp, 'rader' | 'vilor'>;
  const reglage = (id: string) => fonster.document.getElementById(id) as unknown as Reglage | null;
  const visa = (id: 'rutan' | 'besked', rad: string): void => {
    const del = fonster.document.getElementById(id);
    if (del) del.textContent = rad;
  };

  const bordet = await startaBordet(yta, { ...val, bakgrund: 'studio' });
  const lasta = new Map<number, Bakning>();
  /** Null när filen saknas, är trasig eller hänger. Den hämtas då igen nästa gång. */
  const hamta = async (nr: number): Promise<Bakning | null> => {
    try {
      const bakning = lasta.get(nr) ?? (await matt('rörelsen', async () => {
        const svar = await fetch(bakadAdress(nr), { signal: AbortSignal.timeout(LANGSTA_HAMTNING) });
        if (!svar.ok) throw new Error(`Servern svarade ${svar.status}.`);
        return lasBakning(new Uint8Array(await svar.arrayBuffer()));
      }));
      lasta.set(nr, bakning);
      return bakning;
    } catch {
      return null;
    }
  };

  const hamtaLeden = ({ led }: Dockrad): Promise<Dockled[]> =>
    Promise.all(led.map(async ({ nr, lagger }) => ({ bakning: await hamta(nr), lagger: lagger && kortet(lagger) })));

  let docka: Docka | null = null;
  let vilan: Bakning | null = null;
  let stangd = false;
  /** Det valda som spelas eller står stilla, och om det går att fortsätta från rutan. */
  let spelad: number | null = null;
  let pausad = false;
  let lagda: readonly KortId[] = [];
  /** Räknas upp för varje tryck, så att en långsam hämtning inte går före ett senare tryck. */
  let senaste = 0;

  const visaRutan = (): void => {
    const spelar = docka && spelad !== null && !pausad && docka.ruta() < docka.rutor() - 1;
    visa('rutan', spelar ? 'Spelar' : docka ? `Ruta ${Math.floor(docka.ruta()) + 1} av ${docka.rutor()}` : '');
  };

  const spela = async (nr: number): Promise<void> => {
    const rad: Dockrad | undefined = rader[nr];
    if (!rad) throw new RangeError(`Rörelse ${nr} finns inte i listan.`);
    const mitt = ++senaste;
    if (docka) visa('rutan', 'Gör sig redo');
    const [led] = await Promise.all([hamtaLeden(rad), nastaBild()]);
    if (stangd || mitt !== senaste) return;
    const nya = led.flatMap(({ lagger }) => lagger?.id ?? []);
    const fore = bordetFore(lagda, nya);
    try {
      const bord = { kort: fore.map(kortet) };
      if (docka) {
        const dealern = docka;
        await matt('starten', () => dealern.spela(led, { bord, klar: visaRutan }));
      } else bordet.lagg({ kort: [...bord.kort, ...nya.map(kortet)] });
    } catch (fel) {
      // En rörelse som inte möter nästa ska bakas om. Den nya filen hämtas då nästa gång, utan att sidan laddas om.
      for (const ett of rad.led) lasta.delete(ett.nr);
      visa('besked', text(fel));
      visaRutan();
      return;
    }
    lagda = [...fore, ...nya];
    [spelad, pausad] = [nr, false];
    const saknas = led.filter(({ bakning }) => !bakning).length;
    if (docka) visa('besked', saknas ? 'En del av rörelsen gick inte att läsa. Kortet läggs ändå.' : vilan ? '' : UTAN_VILA);
    visaRutan();
  };

  const stall = (ruta: number): void => {
    senaste++;
    if (!docka) return bordet.stall(ruta);
    docka.stall(ruta);
    pausad = true;
    visaRutan();
  };
  const vald = (): number => Number(reglage('rorelse')?.value ?? 0);
  /** En ruta fram eller bak. Är en annan rad vald börjar den på sin första ruta. */
  const stega = async (steg: 1 | -1): Promise<void> => {
    const nr = vald();
    const ny = nr !== spelad;
    if (ny) {
      const mitt = senaste + 1;
      await spela(nr);
      if (mitt !== senaste) return;
    }
    if (!docka || stangd || spelad !== nr) return;
    const nu = steg > 0 ? Math.floor(docka.ruta()) : Math.ceil(docka.ruta());
    stall(ny ? 0 : Math.min(docka.rutor() - 1, Math.max(0, nu + steg)));
  };
  const KNAPPAR: Readonly<Record<string, () => void>> = {
    spela() {
      const nr = vald();
      if (!docka || !pausad || nr !== spelad || docka.ruta() >= docka.rutor() - 1) return void spela(nr);
      senaste++;
      docka.fortsatt();
      pausad = false;
      visaRutan();
    },
    pausa() {
      senaste++;
      if (!docka) return;
      docka.pausa();
      pausad = true;
      visaRutan();
    },
    bak: () => void stega(-1),
    fram: () => void stega(1),
  };

  try {
    const [forsta, ...andra] = vilor;
    if (forsta !== undefined) vilan = await hamta(forsta);
    // Alla på en gång, så att flera filer som hänger inte tar mer tid än en.
    vilan ??= (await Promise.all(andra.map(hamta))).find((en) => en !== null) ?? null;
    docka = await matt('dockan', () => bordet.docka({ fil: ADRESSER.dealer, vila: vilan }));
    visa('besked', vilan ? '' : UTAN_VILA);
    visaRutan();
  } catch (fel) {
    visa('besked', `${text(fel)} Bordet och korten visas ändå.`);
  }
  if (docka && vilan && rader[0]) {
    const [dealern, led] = [docka, await hamtaLeden(rader[0])];
    try {
      // Nästan alla rader går från vilan till skon och tillbaka, så den räkningen görs medan sidan ändå laddar.
      await matt('förberedelsen', () => dealern.forbered(led));
    } catch {
      // Leden möts inte. Det säger sidan när raden spelas.
    }
  }
  for (const [id, svara] of Object.entries(KNAPPAR)) {
    const knapp = reglage(id);
    if (knapp) knapp.onclick = svara;
  }

  return {
    ...bordet,
    get rutor() {
      return docka?.rutor() ?? 1;
    },
    spela,
    stall,
    ruta: () => docka?.ruta() ?? 0,
    handhojd() {
      if (!docka) throw new Error('Dealern visas inte, så handen går inte att mäta.');
      return docka.handhojd();
    },
    punkt(led) {
      const punkt = docka?.punkt(led);
      if (!punkt) throw new Error(`Dealern har ingen led som heter ${led}.`);
      return punkt;
    },
    stang() {
      stangd = true;
      for (const id of Object.keys(KNAPPAR)) {
        const knapp = reglage(id);
        if (knapp) knapp.onclick = null;
      }
      docka?.stang();
      bordet.stang();
    },
  };
}
