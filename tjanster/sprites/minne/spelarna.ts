// Spelarens minne hos en dealer i ett bolag, på disken: minne/spelare/<referensen>/<bolag>_<dealer>.json.
// Gränserna är kontraktets, se MINNET. Saldot, insatserna och beloppen är aldrig med.
import { rmdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Disk } from '../disk.ts';
import { MINNET, UTFALL, type AvgjordHand, type GlomHosDealer, type Plats } from '../kontrakt.ts';
import { arAntal, felkod, forsokStada, lasFil, logga, namnen, skrivFil, taBort, TRASIG } from './fil.ts';
import type { Glomd } from './glomskan.ts';

const LIVET_MS = MINNET.hogstDagar * 86_400_000;
/** En spelare som har varit borta så länge gör ett nytt besök när den syns igen. */
export const NYTT_BESOK_EFTER_MS = 3_600_000;
/** Så ofta skrivs det senaste besöket om när inget annat har hänt. Minnet kan försvinna så mycket för tidigt, aldrig för sent. */
const BESOKET_SKRIVS_VAR_MS = 600_000;

const RAKNARE = ['besok', 'hander', 'berom', 'pahopp'] as const;
export type Spelarminne = {
  /** Visningsnamnet ur den senaste bilden. */
  readonly namn: string;
  /** Besök, avgjorda händer, och hur ofta spelaren har berömt och skällt på dealern. */
  readonly raknare: Readonly<Record<(typeof RAKNARE)[number], number>>;
  /** Det spelaren har bett dealern komma ihåg, nyast först. */
  readonly anteckningar: readonly string[];
  /** De senaste avgjorda händerna, nyast först. */
  readonly hander: readonly Pick<AvgjordHand, 'runda' | 'utfall'>[];
  /** Då spelaren senast syntes hos dealern. */
  readonly senast: number;
  /** Då bilden som senast gav en hand skickades, på spelserverns klocka. En äldre bild ger ingen hand. */
  readonly bildtid: number;
};

function provaMinne(varde: unknown): Spelarminne | null {
  const { namn, raknare, anteckningar, hander, senast, bildtid } = varde as Spelarminne;
  const hel = typeof namn === 'string' && arAntal(senast) && arAntal(bildtid) && RAKNARE.every((falt) => arAntal(raknare[falt]))
    && Array.isArray(anteckningar) && anteckningar.length <= MINNET.flestAnteckningar
    && anteckningar.every((text) => typeof text === 'string' && text.length <= MINNET.langstaAnteckning)
    && Array.isArray(hander) && hander.length <= MINNET.flestHander && hander.every(({ runda, utfall }) => typeof runda === 'string' && UTFALL.includes(utfall));
  return hel ? { namn, raknare, anteckningar, hander, senast, bildtid } : null;
}

export type Spelarna = ReturnType<typeof skapaSpelarna>;

export function skapaSpelarna(disk: Disk | null, nu: () => number) {
  const rot = disk && join(disk.mapp('minne'), 'spelare');
  const filen = ({ bolag, dealer, spelare }: GlomHosDealer): string | null => rot && join(rot, spelare, `${bolag}_${dealer}.json`);

  /** Spelarens mapp heter som referensen, så den får inte ligga kvar när den är tom. */
  function taBortTom(mapp: string): void {
    try {
      rmdirSync(mapp);
    } catch {
      // Den saknas, eller så har spelaren minnen hos andra.
    }
  }

  /** Kastar när disken säger nej. */
  function taBortMinnet(fil: string): void {
    taBort(fil);
    taBortTom(dirname(fil));
  }

  /** Minnet, eller null när det saknas, är trasigt eller är för gammalt. Det som är för gammalt tas bort här. */
  function las(vem: GlomHosDealer): Spelarminne | null {
    const fil = filen(vem);
    const minne = fil && lasFil(fil, provaMinne);
    if (!fil || !minne) return null;
    // En tid långt fram är också fel: klockan har gått fel, och minnet skulle annars aldrig ta slut.
    if (Math.abs(nu() - minne.senast) <= LIVET_MS) return minne;
    try {
      taBortMinnet(fil);
    } catch (fel) {
      logga({ handelse: 'gammalt_minne_ligger_kvar', kod: felkod(fel) });
    }
    return null;
  }

  /** Sant när minnet skrevs. */
  function skriv(vem: GlomHosDealer, minne: Spelarminne): boolean {
    const fil = filen(vem);
    if (!fil) return false;
    try {
      skrivFil(fil, minne);
      return true;
    } catch (fel) {
      logga({ handelse: 'minnet_sparades_inte', kod: felkod(fel) });
      return false;
    }
  }

  return {
    las,

    /**
     * Spelaren syns i en bild som skickades då: namnet, besöket och de händer som har avgjorts sedan sist. Bara härifrån skapas ett
     * minne. Samma spelare kan sitta vid två bord hos dealern, och bilderna kommer inte alltid i ordning. En bild som är äldre än
     * den som senast gav en hand ändrar därför ingenting, och en hand som har lämnat minnet räknas aldrig en gång till.
     */
    sett(vem: GlomHosDealer, { namn, historik }: Pick<Plats, 'namn' | 'historik'>, skickad: number): void {
      if (!rot) return;
      const forra = las(vem);
      if (forra && skickad < forra.bildtid) return;
      const kanda = new Set(forra?.hander.map(({ runda }) => runda));
      // Historiken är nyast först. Allt från den första kända handen och bakåt är äldre än den, och redan räknat.
      const forstaKanda = historik.senaste.findIndex(({ runda }) => kanda.has(runda));
      const nya = historik.senaste.slice(0, forstaKanda < 0 ? undefined : forstaKanda).map(({ runda, utfall }) => ({ runda, utfall }));
      const borta = forra ? nu() - forra.senast : Infinity;
      if (forra?.namn === namn && nya.length === 0 && borta < BESOKET_SKRIVS_VAR_MS) return;
      const { besok, hander, berom, pahopp } = forra?.raknare ?? { besok: 0, hander: 0, berom: 0, pahopp: 0 };
      skriv(vem, {
        namn,
        raknare: { besok: besok + (borta > NYTT_BESOK_EFTER_MS ? 1 : 0), hander: hander + nya.length, berom, pahopp },
        anteckningar: forra?.anteckningar ?? [],
        hander: [...nya, ...(forra?.hander ?? [])].slice(0, MINNET.flestHander),
        senast: nu(),
        bildtid: nya.length > 0 || !forra ? skickad : forra.bildtid,
      });
    },

    /** Lägger en anteckning först, och släpper den äldsta. Falskt när det inte gick, eller när det inte finns något minne att lägga den i. */
    anteckna(vem: GlomHosDealer, text: string): boolean {
      const minne = las(vem);
      if (!minne || text.length > MINNET.langstaAnteckning) return false;
      return skriv(vem, { ...minne, anteckningar: [text, ...minne.anteckningar.filter((rad) => rad !== text)].slice(0, MINNET.flestAnteckningar) });
    },

    rakna(vem: GlomHosDealer, vad: 'berom' | 'pahopp'): void {
      const minne = las(vem);
      if (minne) skriv(vem, { ...minne, raknare: { ...minne.raknare, [vad]: minne.raknare[vad] + 1 } });
    },

    /** Kastar när disken säger nej: då är det inte glömt. */
    glom(vem: Glomd): void {
      if (!rot) return;
      if ('bolag' in vem) taBortMinnet(filen(vem)!);
      else rmSync(join(rot, vem.spelare), { recursive: true, force: true });
    },

    /** Går igenom alla minnen och tar bort det som är för gammalt, en halv skrivning och en trasig fil som har legat för länge. */
    async stada(): Promise<void> {
      if (!rot) return;
      for await (const spelare of namnen(rot)) {
        for await (const namn of namnen(join(rot, spelare))) {
          const fil = join(rot, spelare, namn);
          const [, bolag, dealer] = /^([^_]+)_([^_]+)\.json$/.exec(namn) ?? [];
          forsokStada(() => {
            if (bolag && dealer) las({ bolag, dealer, spelare });
            // En trasig fil får ligga så länge som ett minne. Allt annat är en halv skrivning.
            else if (!namn.endsWith(TRASIG) || nu() - (statSync(fil, { throwIfNoEntry: false })?.mtimeMs ?? 0) > LIVET_MS) taBort(fil);
          });
        }
        taBortTom(join(rot, spelare));
      }
    },
  };
}
