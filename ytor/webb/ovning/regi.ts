// Regin: spelar upp ett övningsspels händelser i 3D-rummet, en i taget och i ordning. Den kan inga regler. Finns inget rum går
// händelserna i samma takt ändå, och sidan visar korten som text.
import type { Korthandelse } from '@scout/visning-ovningsspel/motor';
import type { Salong } from '@scout/visning-salong';
import { type Handplats, INSATSPLATSER, MIN_HOG, SPELPLATSER } from '@scout/visning-salong/platser';
import type { Kortet, Punkt } from '@scout/visning-salong/typer';

export type Kortspelet = keyof typeof SPELPLATSER;
/** En hög marker på bordet. `plats` är ett av fälten i INSATSPLATSER. */
export type Hog = { readonly plats: string; readonly belopp: number };

export type Regi = {
  /** Kameran är framme. Bordet dukas som det ska se ut just nu. */
  rummet(salong: Salong, visade: readonly Korthandelse[], hogar: readonly Hog[]): void;
  /** Kameran lämnar bordet. Det som pågår visas klart utan rummet. */
  lamna(): void;
  /** Lägger spelarens marker. En hög som saknas i listan tas tillbaka. */
  satsa(hogar: readonly Hog[]): void;
  /** Spelar upp händelserna. `visa` körs när var och en syns på bordet, och `hogar` ger markerna efter en höjning. */
  spela(handelser: readonly Korthandelse[], visa: (handelse: Korthandelse) => void, hogar: () => readonly Hog[]): Promise<void>;
  /** Rundan är slut: dealern betalar eller tar insatsen. */
  gorUpp(insats: number, utbetalt: number): Promise<void>;
  /** Korten och markerna från förra rundan bort. Det som dealern höll på med avbryts, så att en snabb spelare inte får vänta. */
  stada(): Promise<void>;
  /** Dealern visar att det är spelarens tur. */
  bjudIn(): void;
};

/** Takten utan rum, i millisekunder. */
const UTAN_RUM = { kort: 260, vand: 420 } as const;
const vanta = (tid: number): Promise<void> => new Promise((klar) => void setTimeout(klar, tid));
/** Så länge ligger vinsten på bordet innan spelaren tar hem den, i sekunder. */
const VISA_VINSTEN = 1.1;

export function skapaRegi(spel: Kortspelet, takt: { readonly kort: number; readonly vand: number } = UTAN_RUM): Regi {
  const platser: Readonly<Record<string, Handplats>> = SPELPLATSER[spel];
  const falten: Readonly<Record<string, Punkt>> = INSATSPLATSER[spel];
  const forstaFaltet = Object.values(falten)[0]!;
  let rum: Salong | null = null;
  /** Räknas upp när rummet kommer eller går och när bordet städas. Det som dealern höll på med då gäller inte längre. */
  let omgang = 0;
  /** Varje runda har egna namn på sina staplar, så att den förra kan glida bort medan den nya läggs. */
  let runda = 0;
  const korten = new Map<string, Kortet>();
  const lagda = new Map<string, number>();
  /** Staplarna från rundan som just tog slut. */
  const gamla = new Set<string>();

  const namn = (plats: string): string => `${spel}-${runda}-${plats}`;
  const ligger = (till: string, nr: number) => platser[till]!.kort(nr);
  const tillbaka = (stapel: string): void => void rum?.marker.flytta(stapel, MIN_HOG, { sekunder: 0.5, bort: true });

  /** Kortet ligger på sin plats genast, utan att någon delar ut det. */
  function laggDirekt(handelse: Korthandelse): void {
    if (!rum || (handelse.slag !== 'kort' && handelse.slag !== 'vand')) return;
    const { till, nr, kort } = handelse;
    const plats = `${till}${nr}`;
    korten.get(plats)?.bort();
    const nytt = rum.kort.nytt(kort);
    nytt.objekt.visible = true;
    void nytt.till(ligger(till, nr), { sekunder: 0, upp: kort ? 'fram' : 'bak' });
    korten.set(plats, nytt);
  }

  /** Gör något i rummet. Falskt om det inte finns eller försvann på vägen: då går rundan vidare utan det. */
  async function iRummet(gor: (salong: Salong) => Promise<unknown>, annars: number): Promise<boolean> {
    const min = omgang;
    if (!rum) {
      await vanta(annars);
      return false;
    }
    try {
      await gor(rum);
      return true;
    } catch (fel) {
      if (omgang === min) throw fel;
      return false;
    }
  }

  async function dela(handelse: Extract<Korthandelse, { slag: 'kort' }>, visa: (handelse: Korthandelse) => void): Promise<void> {
    const delat = await iRummet(async ({ giv }) => {
      korten.set(`${handelse.till}${handelse.nr}`, await giv.dela(ligger(handelse.till, handelse.nr), handelse.kort));
    }, takt.kort);
    if (!delat) laggDirekt(handelse);
    visa(handelse);
  }

  function satsa(hogar: readonly Hog[]): void {
    for (const plats of lagda.keys()) {
      if (hogar.some((hog) => hog.plats === plats)) continue;
      lagda.delete(plats);
      tillbaka(namn(plats));
    }
    for (const { plats, belopp } of hogar) {
      if (lagda.get(plats) === belopp) continue;
      lagda.set(plats, belopp);
      void rum?.marker.lagg(namn(plats), belopp, falten[plats]!, { fran: MIN_HOG, sekunder: 0.45 });
    }
  }

  return {
    satsa,
    rummet(salong, visade, hogar) {
      omgang++;
      rum = salong;
      korten.clear();
      gamla.clear();
      lagda.clear();
      for (const handelse of visade) laggDirekt(handelse);
      for (const { plats, belopp } of hogar) {
        lagda.set(plats, belopp);
        void salong.marker.lagg(namn(plats), belopp, falten[plats]!);
      }
    },
    lamna() {
      omgang++;
      const salong = rum;
      rum = null;
      korten.clear();
      salong?.giv.avbryt(true);
    },
    async spela(handelser, visa, hogar) {
      // Korten går i ett svep: handen hämtar nästa medan det förra glider fram. Allt annat väntar in dem.
      let pagar: Promise<void>[] = [];
      const klara = async (): Promise<void> => {
        await Promise.all(pagar);
        pagar = [];
      };
      for (const handelse of handelser) {
        if (handelse.slag === 'kort') {
          // I rummet har dealern en egen kö. Utan rum väntar varje kort på det förra.
          pagar.push(rum ? dela(handelse, visa) : (pagar.at(-1) ?? Promise.resolve()).then(() => dela(handelse, visa)));
          continue;
        }
        await klara();
        if (handelse.slag === 'vand') {
          const kortet = korten.get(`${handelse.till}${handelse.nr}`);
          const vant = await iRummet(({ giv }) => giv.vand(kortet!, handelse.kort), takt.vand);
          if (!vant) laggDirekt(handelse);
        }
        visa(handelse);
        if (handelse.slag === 'hojning') satsa(hogar());
      }
      await klara();
    },
    async gorUpp(insats, utbetalt) {
      const insatserna = [...lagda.keys()].map(namn);
      const vinststapel = namn('vinsten');
      lagda.clear();
      runda++;
      for (const stapel of insatserna) gamla.add(stapel);
      await iRummet(async ({ giv }) => {
        const forlorat = utbetalt < insats;
        if (forlorat) {
          for (const stapel of insatserna) gamla.delete(stapel);
          await giv.hamta(insatserna, 'dealern');
        }
        const vinst = forlorat ? utbetalt : utbetalt - insats;
        if (vinst > 0) {
          gamla.add(vinststapel);
          await giv.betala(vinststapel, vinst, [forstaFaltet[0] + 0.052, 0, forstaFaltet[2] + 0.004]);
        }
        await giv.vila();
        if (!utbetalt) return;
        await giv.vanta(VISA_VINSTEN);
        for (const stapel of gamla) tillbaka(stapel);
        gamla.clear();
      }, 0);
    },
    async stada() {
      omgang++;
      if (rum?.giv.upptagen) rum.giv.avbryt();
      for (const stapel of gamla) tillbaka(stapel);
      gamla.clear();
      const fanns = korten.size > 0;
      korten.clear();
      if (fanns) await iRummet(({ giv }) => giv.samla(), 0);
    },
    bjudIn() {
      void iRummet(({ giv }) => giv.bjudIn(forstaFaltet), 0);
    },
  };
}
