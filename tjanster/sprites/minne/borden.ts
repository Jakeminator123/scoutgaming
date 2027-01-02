// Borden: den senaste bilden av varje bord, versionen som måste öka, och vilken runda varje version hörde till.
// Bilden har namn och saldon och ligger bara i arbetsminnet. På disken ligger versionen och rundorna, aldrig något om en spelare.
import { join } from 'node:path';
import type { Disk } from '../disk.ts';
import { klockanSkiljer, LANGSTA_RESA_MS, LANGSTA_TALFONSTER_MS, type Avslagsorsak, type Bordet, type Bordsbild } from '../kontrakt.ts';
import { arAntal, felkod, lasFil, forsokStada, logga, namnen, skrivFil, taBort } from './fil.ts';
import { traffar, utanHistorik, type Glomd } from './glomskan.ts';

/** Så länge ligger en bild kvar när ingen nyare kommer. Sedan är bordet okänt tills nästa bild. */
export const BILDEN_LIGGER_KVAR_MS = 3_600_000;
/** Så länge minns tjänsten versionen för ett bord som ingen skickar bilder av. */
export const BORDET_LIGGER_KVAR_MS = 30 * 86_400_000;
/** Så länge efter att en runda har bytts kan en fråga om den komma: hela talfönstret och resan. */
const RUNDAN_LIGGER_KVAR_MS = LANGSTA_TALFONSTER_MS + LANGSTA_RESA_MS;

/** Versionerna från och med `fran` till och med `till` hörde till rundan. `bytt` är då nästa runda kom, null för den nuvarande. */
type Rundrad = { readonly fran: number; readonly till: number; readonly runda: string | null; readonly bytt: number | null };
type Sparat = { readonly version: number; readonly kom: number; readonly rundor: readonly Rundrad[] };
export type Bordslage = Sparat & { readonly bild: Bordsbild | null };

function provaSparat(varde: unknown): Sparat | null {
  const { version, kom, rundor } = varde as Sparat;
  const hel = arAntal(version) && arAntal(kom) && Array.isArray(rundor) && rundor.every((rad: Rundrad) =>
    arAntal(rad.fran) && arAntal(rad.till) && (rad.runda === null || typeof rad.runda === 'string') && (rad.bytt === null || arAntal(rad.bytt)));
  return hel ? { version, kom, rundor } : null;
}

export type Borden = ReturnType<typeof skapaBorden>;

export function skapaBorden(disk: Disk | null, nu: () => number) {
  const mapp = disk && join(disk.mapp('minne'), 'bord');
  const borden = new Map<string, Bordslage>();
  const nyckel = ({ bolag, bord }: Pick<Bordet, 'bolag' | 'bord'>): string => `${bolag}_${bord}`;
  const filen = (bordet: string): string | null => mapp && join(mapp, `${bordet}.json`);

  function bordet(vilket: Bordet): Bordslage | null {
    const fil = filen(nyckel(vilket));
    const sparat = borden.get(nyckel(vilket)) ?? (fil ? lasFil(fil, provaSparat) : null);
    return sparat && { bild: null, ...sparat };
  }

  return {
    /** Tar emot en bild, eller säger varför inte. Platserna är redan rensade från det som har glömts. */
    taEmot(bild: Bordsbild): Avslagsorsak | null {
      if (klockanSkiljer(bild.skickad, nu())) return 'klockan_skiljer';
      const forra = bordet(bild);
      if (forra && bild.version <= forra.version) return 'gammal_version';
      const [nuvarande, ...aldre] = forra?.rundor ?? [];
      // Utan runda går det inte att veta om en hel runda har passerat i en lucka, så då måste versionerna följa på varandra.
      const samma = nuvarande?.runda === bild.runda && (bild.runda !== null || bild.version === nuvarande.till + 1);
      const rundor: Rundrad[] = nuvarande && samma
        ? [{ ...nuvarande, till: bild.version }, ...aldre]
        : [{ fran: bild.version, till: bild.version, runda: bild.runda, bytt: null }, ...(nuvarande ? [{ ...nuvarande, bytt: nu() }] : []), ...aldre];
      const sparat = { version: bild.version, kom: nu(), rundor: rundor.filter(({ bytt }) => bytt === null || nu() - bytt <= RUNDAN_LIGGER_KVAR_MS) };
      borden.set(nyckel(bild), { ...sparat, bild });
      const fil = filen(nyckel(bild));
      try {
        if (fil) skrivFil(fil, sparat);
      } catch (fel) {
        logga({ handelse: 'versionen_sparades_inte', kod: felkod(fel) });
      }
      return null;
    },

    /** Bordet med sin bild, eller null när tjänsten inte har någon bild av det hos det bolaget och med den dealern. */
    hamta(vilket: Bordet): (Bordslage & { readonly bild: Bordsbild }) | null {
      const lage = borden.get(nyckel(vilket));
      return lage?.bild?.dealer === vilket.dealer ? { ...lage, bild: lage.bild } : null;
    },

    /** Glömskan når också bilden: historiken töms hos dealern, och en borttagen spelare tas ur den. */
    glom(vem: Glomd): void {
      for (const [namn, lage] of borden) {
        if (!lage.bild) continue;
        const { bolag, dealer } = lage.bild;
        const platser = lage.bild.platser.flatMap((plats) => {
          if (!traffar(vem, { bolag, dealer, spelare: plats.spelare })) return [plats];
          return 'bolag' in vem ? [utanHistorik(plats)] : [];
        });
        borden.set(namn, { ...lage, bild: { ...lage.bild, platser } });
      }
    },

    async stada(): Promise<void> {
      for (const [namn, lage] of borden) {
        const alder = Math.abs(nu() - lage.kom);
        if (alder > BORDET_LIGGER_KVAR_MS) borden.delete(namn);
        else if (alder > BILDEN_LIGGER_KVAR_MS) borden.set(namn, { ...lage, bild: null });
      }
      if (!mapp) return;
      for await (const namn of namnen(mapp)) {
        const fil = join(mapp, namn);
        // En trasig fil och en halv skrivning säger ingen version, så de är bara skräp.
        const sparat = namn.endsWith('.json') ? lasFil(fil, provaSparat) : { kom: -Infinity };
        if (sparat && Math.abs(nu() - sparat.kom) > BORDET_LIGGER_KVAR_MS) forsokStada(() => taBort(fil));
      }
    },
  };
}

/** Rundan som bordet var i när versionen visades, eller undefined när tjänsten inte vet: bilden är nyare än den senaste, eller har aldrig kommit. */
export const rundanVid = (lage: Bordslage, version: number): string | null | undefined => lage.rundor.find(({ fran, till }) => version >= fran && version <= till)?.runda;
