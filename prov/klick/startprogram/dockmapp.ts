// Provdockan som en dockmapp: samma form som mappen efter --docka, men gjord i kod när den behövs och aldrig sparad i Git.
//
// Handen går i samma väg i varje rad, och bara kortet når radens egen plats. Vändningen och insamlingen står hon still i.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { KortId } from '@scout/innehall-bord/format';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Dockmapp, MAPPFIL } from '@scout/innehall-dockor/mapp';
import { type Bakhuvud, type Bakning, bakningUr, packaBakning, type Stallning, stallningVid } from '@scout/innehall-rigg/bakfil';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { provdocka, PROVSPAR } from '../provdocka/index.ts';

const KOD = 'provdocka-1';
const UPPGIFTER: Dockmapp = {
  form: 1, basdocka: KVITTO.basdocka, kallhojdMm: 1750,
  rad: { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: KOD },
};

/** Rutorna i provspåret Ge kort: handen är hemma, vid skon, har kortet i handen, och kortet ligger på filten. */
const [HEMMA, VID_SKON, I_HANDEN, LAGT] = [0, 12, 20, 30];
/** Så stor del av en giv är vägen från skon till platsen. Resten går handen tillbaka. */
const UTVAGEN = 0.55;

const huvudet = { plats: null, hand: null, kort: null, riktning: null, landning: null, handbyte: null, docka: KVITTO.basdocka, lage: 'docka', kodversion: KOD } as const;

/** Hela provspåret som en bakning, så att en rad kan ta vilken tid som helst ur det. */
function heltSpar(namn: 'vila' | 'ge-kort'): Bakning {
  const { rutor, bilderPerSekund } = PROVSPAR[namn];
  const stilla = { namn: 'A1', version: 'provspar' };
  return bakningUr(
    { ...huvudet, nyckel: namn, handling: namn, fran: stilla, till: stilla, bilderPerSekund, tider: rutor.map((_, i) => i) },
    rutor.map(({ vridningar, kort }): Stallning => ({
      leder: Object.fromEntries(Object.entries(vridningar).map(([led, vridning]) => [led, { vridning: [...vridning] }])),
      kort: kort && { c: [...kort.mitt], l: [...kort.langs], n: [...kort.normal] },
      former: {},
    })),
  );
}
const VILAN = heltSpar('vila');
const GIVEN = heltSpar('ge-kort');
/** Kortet där provdockan släpper det. */
const SLAPPT = stallningVid(GIVEN, LAGT).kort!;

/**
 * Provdockan släpper kortet där handen råkar vara. Här glider det på vägen till sin egen plats, så att det ligger rätt när
 * bordet tar över. Långsidan går åt det håll som är närmast.
 */
function tillPlatsen(kort: Stallning['kort'], tid: number, id: KortId): Stallning['kort'] {
  if (!kort) return null;
  const { mitt, vridning } = kortplats(id);
  const vinkel = (vridning * Math.PI) / 180;
  const at = Math.sin(vinkel) * SLAPPT.l[0]! + Math.cos(vinkel) * SLAPPT.l[2]! < 0 ? -1 : 1;
  const jamnt = Math.min(1, Math.max(0, (tid - I_HANDEN) / (LAGT - I_HANDEN)));
  const andel = jamnt * jamnt * (3 - 2 * jamnt);
  const flyttad = (nu: readonly number[], slutet: readonly number[], malet: readonly number[]): number[] =>
    nu.map((x, i) => x + (malet[i]! - slutet[i]!) * andel);
  return { c: flyttad(kort.c, SLAPPT.c, mitt), l: flyttad(kort.l, SLAPPT.l, [at * Math.sin(vinkel), 0, at * Math.cos(vinkel)]), n: kort.n };
}

type Vag = { readonly landning: number | null; readonly vid: (ruta: number) => Stallning };

/** Radens väg genom provspåret, med lika många rutor som raden har. */
function vagen({ handling, mal, rutor }: Schemarad): Vag {
  const slut = rutor - 1;
  const mellan = (fran: number, till: number, langd = slut) => (nu: number): number => fran + ((till - fran) * nu) / langd;
  const utanKort = (tid: (nu: number) => number) => (nu: number): Stallning => ({ ...stallningVid(GIVEN, tid(nu)), kort: null });
  switch (handling) {
    case 'vila': {
      const tid = mellan(0, PROVSPAR.vila.rutor.length - 1);
      return { landning: null, vid: (nu) => stallningVid(VILAN, tid(nu)) };
    }
    case 'till-skon':
      return { landning: null, vid: utanKort(mellan(HEMMA, VID_SKON)) };
    case 'fran-skon':
      return { landning: null, vid: utanKort(mellan(VID_SKON, HEMMA)) };
    case 'dra-kort': {
      const tid = mellan(VID_SKON, I_HANDEN);
      return { landning: null, vid: (nu) => stallningVid(GIVEN, tid(nu)) };
    }
    case 'ge-kort': {
      const { plats, hand, kort } = mal;
      const id = (plats ? `P${plats}H${hand}C${kort}` : `DC${kort}`) as KortId;
      const landning = Math.round(slut * UTVAGEN);
      const [ut, hem] = [mellan(VID_SKON, LAGT, landning), mellan(LAGT, VID_SKON, slut - landning)];
      return {
        landning,
        vid(nu) {
          if (nu > landning) return utanKort(hem)(nu - landning);
          const stallning = stallningVid(GIVEN, ut(nu));
          return { ...stallning, kort: tillPlatsen(stallning.kort, ut(nu), id) };
        },
      };
    }
    default:
      return { landning: null, vid: utanKort(() => HEMMA) };
  }
}

/** Den bakade filen till raden. Handbytet är ungefär där kortet är draget ur skon. */
function baka(rad: Schemarad, nr: number): Promise<Uint8Array> {
  const { handling, mal, fran, till, rutor } = rad;
  const { landning, vid } = vagen(rad);
  const tider = Array.from({ length: rutor }, (_, i) => i);
  // Schemat har platsen och handen som vanliga tal.
  const malet = mal as Partial<Pick<Bakhuvud, 'plats' | 'hand' | 'kort' | 'riktning'>>;
  const huvud: Omit<Bakhuvud, 'form' | 'kanaler' | 'stilla' | 'former'> = {
    ...huvudet, ...malet, nyckel: `prov-${nr}`, handling, fran, till, bilderPerSekund: LISTA.bilderPerSekund, tider, landning,
    handbyte: landning === null ? null : Math.round(landning / 2),
  };
  return packaBakning(bakningUr(huvud, tider.map(vid)));
}

/** Skriver dockan, uppgifterna och en bakad fil per rad i dockans första rader. Mappen finns och är tom. */
export async function skrivDockmapp(mapp: string): Promise<void> {
  const bakade = await Promise.all(FORSTA_RADERNA.map(baka));
  await writeFile(join(mapp, 'provdockan.glb'), provdocka());
  await writeFile(join(mapp, MAPPFIL), JSON.stringify(UPPGIFTER));
  await Promise.all(bakade.map((fil, nr) => writeFile(join(mapp, `prov-${nr}.bakad`), fil)));
}
