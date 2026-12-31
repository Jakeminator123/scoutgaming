// Scenen En hand: en av de fasta händerna, spelad med de klipp som finns. Servern avgör allt och lämnar ett steg i taget, så det
// dolda kortet finns inte här före steget där det vänds. En rörelse som saknas, är trasig eller hänger stoppar aldrig handen.
import { type Bakning, lasBakning } from '@scout/innehall-rigg/bakfil';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { type Steg, valjRorelser } from '@scout/spel-blackjack-klient/valj-rorelse';
import type { Bordsbild, Bordskort, Docka, Dockled } from '@scout/visning-scen3d';
import type { Klippfil } from '../dockmappen.ts';
import type { Handsida } from '../kontrakt.ts';
import { startaBordet } from './bordet.ts';
import { ADRESSER, bakadAdress, type Handdata, handAdress } from './mall.ts';
import { fonster, type Reglage } from './webbtyper.ts';

/** Så länge får servern räkna ut och lämna ett steg, i ms. */
const STEGETS_TID = 10_000;
/** Så länge väntar en plan på sina rörelser, i ms. Den som inte är framme då räknas som borta i resten av handen. */
const RORELSENS_TID = 2000;
/** Så långt efter planens och rörelsernas slut frågar vakten om dockan står still, och sedan lika ofta, i ms. */
const MARGINAL = 3000;
/** Så länge ligger korten kvar efter avräkningen, i ms, så att det vända kortet hinner synas innan de samlas in. */
const UTFALLETS_TID = 3000;

type Mal = Steg<Klippfil>['moment'][number]['mal'];
const platsen = ({ plats, hand = 1 }: Mal): string => `plats ${plats}${hand > 1 ? `, hand ${hand}` : ''}`;
const kortet = (mal: Mal): string => (mal.plats === undefined ? `dealerns kort ${mal.kort}` : `kort ${mal.kort} till ${platsen(mal)}`);
const ORDEN: Readonly<Record<Handling, (mal: Mal) => string>> = {
  vila: () => 'Vilar',
  svep: () => 'Sveper handen över bordet',
  'till-skon': () => 'Handen till skon',
  'fran-skon': () => 'Handen från skon',
  'vanta-vid-skon': () => 'Väntar vid skon',
  'dra-kort': () => 'Drar ett kort ur skon',
  'ge-kort': (mal) => `Ger ${kortet(mal)}`,
  titta: () => 'Tittar på det dolda kortet',
  'hand-hem': () => 'Handen hem',
  'ratta-kort': (mal) => `Rättar ${kortet(mal)}`,
  dela: (mal) => `Delar till ${platsen(mal)}`,
  peka: (mal) => `Pekar på ${platsen(mal)}`,
  'vand-kort': () => 'Vänder det dolda kortet',
  'erbjud-forsakring': () => 'Frågar om försäkring',
  forsakring: (mal) => `${mal.riktning === 'ut' ? 'Betalar' : 'Tar in'} försäkringen, ${platsen(mal)}`,
  marker: (mal) => `${mal.riktning === 'ut' ? 'Betalar' : 'Tar in'} marker, ${platsen(mal)}`,
  'samla-in': (mal) => (mal.plats === undefined ? 'Samlar in korten' : `Samlar in korten, ${platsen(mal)}`),
};

type Spelat = Steg<Klippfil> & { readonly bakning: Bakning | null };
/** Ledet med sin rörelse. Kom den inte fram glider kortet till platsen i stället. */
const medRorelse = (steg: Steg<Klippfil>, bakning: Bakning | null): Spelat => ({
  ...steg, bakning, kast: steg.kast || (steg.klipp !== null && !bakning && steg.moment.some(({ handling }) => handling === 'ge-kort')),
});

/** Varje moment i ledet, och hur det löstes. */
function rader({ moment, klipp, satt, kast, bakning }: Spelat): string[] {
  const hur = klipp && !bakning ? `${kast ? 'kast' : 'direkt'}, för rörelsen kom inte fram` : satt;
  return moment.map(({ handling, mal }) => `${ORDEN[handling](mal)}: ${hur}`);
}

/** Korten när alla led är klara. Ett led tar sina kort innan det lägger sitt. */
function efter(bord: Bordsbild, led: readonly Dockled[]): readonly Bordskort[] {
  const kort = new Map(bord.kort.map((ett) => [ett.id, ett]));
  for (const { tar = [], lagger } of led) {
    for (const id of tar) kort.delete(id);
    if (lagger) kort.set(lagger.id, lagger);
  }
  return [...kort.values()];
}

const langden = ({ huvud: { tider, bilderPerSekund } }: Bakning): number => ((tider.at(-1)! - tider[0]!) * 1000) / bilderPerSekund;
const text = (fel: unknown): string => (fel instanceof Error ? fel.message : String(fel));
/** Det av webbläsarens listor som webbtyper.ts saknar. */
type Lista = { scrollTop: number; readonly scrollHeight: number; append(...delar: unknown[]): void; replaceChildren(): void };

export async function startaHanden(yta: unknown, val: Readonly<Record<string, string>>): Promise<Handsida> {
  const { document } = fonster;
  const { klipp, vilor, hander } = JSON.parse(document.body.dataset.hand ?? '') as Handdata;
  const reglage = (id: string) => document.getElementById(id) as unknown as Reglage | null;
  const visa = (id: 'steget' | 'besked', rad: string): void => {
    const del = document.getElementById(id);
    if (del) del.textContent = rad;
  };
  const listan = document.getElementById('momenten') as unknown as Lista | null;
  const skriv = (nya: readonly string[]): void => {
    if (!listan) return;
    const skapa = document as unknown as { createElement(namn: 'li'): { textContent: string } };
    listan.append(...nya.map((rad) => Object.assign(skapa.createElement('li'), { textContent: rad })));
    listan.scrollTop = listan.scrollHeight;
  };

  const bordet = await startaBordet(yta, { ...val, bakgrund: 'studio' });
  /** Null är en rörelse som inte kom fram. Den frågas efter igen när nästa hand börjar. */
  const lasta = new Map<number, Promise<Bakning | null>>();
  const hamta = (nr: number): Promise<Bakning | null> => {
    const redan = lasta.get(nr);
    if (redan) return redan;
    const ny = (async () => {
      try {
        const svar = await fetch(bakadAdress(nr), { signal: AbortSignal.timeout(RORELSENS_TID) });
        return svar.ok ? await lasBakning(new Uint8Array(await svar.arrayBuffer())) : null;
      } catch {
        return null;
      }
    })();
    lasta.set(nr, ny);
    return ny;
  };
  const glomDeSomSaknas = async (): Promise<void> => {
    for (const [nr, lofte] of lasta) if ((await lofte) === null) lasta.delete(nr);
  };
  const hamtaSteget = async (id: string, steg: number): Promise<{ lage: Bordslage; presentation: Presentation }> => {
    const svar = await fetch(handAdress(id, steg), { signal: AbortSignal.timeout(STEGETS_TID) });
    if (!svar.ok) throw new Error(`Servern svarade ${svar.status}.`);
    return svar.json() as Promise<{ lage: Bordslage; presentation: Presentation }>;
  };

  let docka: Docka | null = null;
  let stangd = false;
  let ligger: readonly Bordskort[] = [];
  /** Räknas upp för varje tryck: den senaste handen tar över. */
  let senaste = 0;
  /** Släpper planen som spelas, så att en hand som någon har lämnat inte ligger kvar och väntar. */
  let slapp = (): void => {};

  /**
   * Klar när dockan är klar. En långsam dator visar rörelsen långsammare, och då väntar handen så länge dockan rör sig. Står
   * hon still ställs hon i slutet, så att korten på bordet är de som handen räknar med. Insamlingen har ingen egen tid i planen.
   */
  const spelaPlanen = (led: readonly Dockled[], bord: Bordsbild, langd: number): Promise<void> =>
    new Promise((klar) => {
      const kort = efter(bord, led);
      const rorelserna = led.reduce((summa, { bakning }) => summa + (bakning ? langden(bakning) : 0), 0);
      const slut = (): void => {
        // En plan som redan är släppt säger inget om nästa.
        if (slapp !== slut) return;
        clearTimeout(vakt);
        slapp = () => {};
        ligger = kort;
        klar();
      };
      let sedd = 0;
      const vakta = (): void => {
        if (docka && docka.ruta() !== sedd) {
          sedd = docka.ruta();
          vakt = setTimeout(vakta, MARGINAL);
          return;
        }
        docka?.stall(docka.rutor() - 1);
        slut();
      };
      let vakt = setTimeout(vakta, Math.max(langd, rorelserna) + MARGINAL);
      slapp = slut;
      if (!docka) {
        bordet.lagg({ kort });
        return slut();
      }
      try {
        docka.spela(led, { bord, klar: slut });
      } catch (fel) {
        // Två rörelser som inte möts, eller en för en annan docka. Korten kommer ändå.
        visa('besked', text(fel));
        docka.spela(led.map((ett) => ({ ...ett, bakning: null })), { bord, klar: slut });
      }
    });

  /** Väntar, men aldrig efter att någon har tryckt igen eller lämnat sidan. */
  const vanta = (ms: number): Promise<void> =>
    new Promise((klar) => {
      const slut = (): void => {
        clearTimeout(vakt);
        if (slapp === slut) slapp = () => {};
        klar();
      };
      const vakt = setTimeout(slut, ms);
      slapp = slut;
    });

  const spela = async (id: string, { utanKlipp = false }: { readonly utanKlipp?: boolean } = {}): Promise<void> => {
    const hand = hander.find((en) => en.id === id);
    if (!hand) throw new RangeError('Handen finns inte i listan.');
    const min = ++senaste;
    slapp();
    ligger = [];
    listan?.replaceChildren();
    visa('besked', '');
    await glomDeSomSaknas();
    const bytt = (): boolean => stangd || min !== senaste;
    try {
      for (let nr = 1; nr <= hand.antalSteg && !bytt(); nr++) {
        visa('steget', `Steg ${nr} av ${hand.antalSteg}`);
        const { lage, presentation } = await hamtaSteget(id, nr);
        const { bord, steg } = valjRorelser({ lage, presentation, rader: utanKlipp ? [] : klipp, ligger });
        const led = await Promise.all(steg.map(async (ett) => medRorelse(ett, ett.klipp && (await hamta(ett.klipp.nr)))));
        if (bytt()) return;
        skriv(led.flatMap(rader));
        await spelaPlanen(led, bord, presentation.endAt - presentation.startAt);
        if (lage.phase === 'settled' && !bytt()) await vanta(UTFALLETS_TID);
      }
      if (!bytt()) visa('steget', 'Handen är klar');
    } catch (fel) {
      if (!bytt()) visa('besked', `${text(fel)} Handen stannade.`);
    }
  };

  try {
    // Alla vilor slutar i samma ställning, så den första som går att läsa räcker.
    let vila: Bakning | null = null;
    for (const nr of vilor) if ((vila ??= await hamta(nr))) break;
    docka = await bordet.docka({ fil: ADRESSER.dealer, vila });
  } catch (fel) {
    visa('besked', `${text(fel)} Korten visas ändå.`);
  }
  const vald = (): string => reglage('hand')?.value ?? '';
  const KNAPPAR: Readonly<Record<string, () => void>> = {
    spela: () => void spela(vald()),
    'utan-klipp': () => void spela(vald(), { utanKlipp: true }),
  };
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
    ligger: () => ligger,
    stall: (ruta) => (docka ? docka.stall(ruta) : bordet.stall(ruta)),
    punkt(led) {
      const punkt = docka?.punkt(led);
      if (!punkt) throw new Error(`Dealern har ingen led som heter ${led}.`);
      return punkt;
    },
    stang() {
      stangd = true;
      slapp();
      for (const id of Object.keys(KNAPPAR)) {
        const knapp = reglage(id);
        if (knapp) knapp.onclick = null;
      }
      docka?.stang();
      bordet.stang();
    },
  };
}
