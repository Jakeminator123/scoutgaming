// Bordets mått. Klasserna i PlattBord.tsx måste skriva talen själva, för Tailwind läser dem ur texten. prov/matt.test.ts jämför dem.
import type { HandNr, KortId, Plats, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';

/** Minsta tryckyta, och avståndet mellan rutornas mitt när sju ligger på rad. Pixlar. */
export const MINSTA_RUTA = 44, RUTMITT = 50;
/** Till och med den här bredden gäller telefonens ordning. */
export const TELEFON = 860;
/** Under den här bredden ryms inte sju på rad med 16 px luft på var sida. Då blir det fyra och tre. */
export const TVA_RADER_UNDER = 376;

/** Konsolens marker och luften mellan dem, på den smalaste telefonen och på alla andra skärmar. Sex ryms på en rad. Pixlar. */
export const MARK = { smal: MINSTA_RUTA, smalLuft: 4, vanlig: 48, luft: 8 } as const;
/**
 * Markernas och knapparnas fasta kolumner i konsolen på dator. Sex marker ryms i sin. Resten av raden är Fler val och Mers.
 * knapp och val är de två höjderna, och hojd är konsolens lägsta på telefon: två rader knappar och raden med Fler val och Mer.
 */
export const KONSOL = { marker: 6 * MARK.vanlig + 5 * MARK.luft, knappar: 328, luft: 12, knapp: 52, val: MINSTA_RUTA, hojd: 172 } as const;
/**
 * Knapparnas platser, i radens sex kolumner. Rad 1 har samma plats i alla lägen. Rad 2 ligger under den på telefon, och i
 * markernas kolumn på dator. Det som kan synas samtidigt delar aldrig plats.
 */
export const PLATSER = {
  hit: { rad: 1, fran: 1, antal: 3 }, stand: { rad: 1, fran: 4, antal: 3 }, double: { rad: 2, fran: 1, antal: 3 }, split: { rad: 2, fran: 4, antal: 3 },
  ja: { rad: 1, fran: 1, antal: 3 }, nej: { rad: 1, fran: 4, antal: 3 }, nasta: { rad: 1, fran: 1, antal: 6 },
  angra: { rad: 1, fran: 1, antal: 2 }, upprepa: { rad: 1, fran: 3, antal: 2 }, redo: { rad: 1, fran: 5, antal: 2 },
} as const;

export type Lage = Readonly<{ x: number; y: number }>;
/** Bordets yta på dator, som filten ritas i. y = KANT är dealerns kant, och filten är en halv ellips under den. */
export const YTA = { b: 1600, h: 800 } as const, KANT = 70, FILT = { rx: 740, ry: 690 } as const;

/** Ruta 6 ligger längst till höger i bilden, närmast skon, och ruta 0 till vänster: spelet delar ut och spelar från höger. */
function pabagen(ruta: number, rx: number, ry: number): Lage {
  const vinkel = ((22 + (6 - ruta) * (136 / 6)) * Math.PI) / 180;
  const andel = (tal: number, hela: number): number => Math.round((tal / hela) * 10_000) / 100;
  return { x: andel(YTA.b / 2 + rx * Math.cos(vinkel), YTA.b), y: andel(KANT + ry * Math.sin(vinkel), YTA.h) };
}
/** Rutans mitt i procent av bordets yta på dator. */
export const platslage = (ruta: number): Lage => pabagen(ruta, 640, 570);
/** Från rutans mitt in till mitten av dess kort. Båda talen är procent av bordets bredd, alltså cqw i klasserna. */
export function handsteg(ruta: number): Lage {
  const plats = platslage(ruta), hand = pabagen(ruta, 490, 410);
  return { x: hand.x - plats.x, y: ((hand.y - plats.y) * YTA.h) / YTA.b };
}

// Scenen i 3D. Ytan är två gånger så bred som hög, och då syns kamerans bild i hela sin höjd med lite rum på sidorna.
/** Rutans plats i scenen. Ruta 6 är plats 1, närmast skon. */
export const scenplats = (ruta: number): Plats => (7 - ruta) as Plats;
/** Var en punkt på bordet syns, i procent av bordets yta på dator. */
function scenlage(punkt: Punkt): Lage {
  const { kamera } = MATT, bild = tillBild(punkt, kamera)!, skala = YTA.h / kamera.bild.hojd;
  return { x: 50 + ((bild.x - kamera.mitt.x) * skala * 100) / YTA.b, y: 50 + ((bild.y - kamera.mitt.y) * skala * 100) / YTA.h };
}
export const ringlage = (ruta: number): Lage => scenlage(MATT.ringar.mitt[scenplats(ruta) - 1]!);
/**
 * Hur många pixlar en procent av bordets bredd är i scenen, ur var den säger att de två yttersta ringarna syns. Ytan på skärmen kan
 * ha vilken form som helst, så lägena i procent räknas om med det här talet. null innan scenen har sagt något.
 */
export function scensteg(ringar: readonly Readonly<{ plats: Plats; x: number }>[]): number | null {
  const [hoger, vanster] = [6, 0].map((ruta) => ringar.find(({ plats }) => plats === scenplats(ruta))?.x);
  return hoger === undefined || vanster === undefined ? null : (hoger - vanster) / (ringlage(6).x - ringlage(0).x);
}
/** Handens korts bortre kant, på dealerns sida. Där är det fritt från ringen och grannens kort. */
function bortreKanten(ruta: number, handNr: HandNr, antal: number): Lage {
  const horn = Array.from({ length: Math.max(1, antal) }, (_, i) => kortHorn(kortplats(`P${scenplats(ruta)}H${handNr}C${i + 1}` as KortId))).flat().map(scenlage);
  const x = horn.map((en) => en.x);
  return { x: (Math.min(...x) + Math.max(...x)) / 2, y: Math.min(...horn.map((en) => en.y)) };
}
/** Den största summan, som 10/20, och dess höjd med lite luft, på den smalaste datorn. Procent av bordets bredd och höjd. */
const BRICKAN = { b: 6.7, h: 5.3 } as const;
/**
 * Var handens summa ligger i scenen: på kortens bortre kant. Delade händer ligger tätt, så en summa som hade mött en annan i
 * samma ruta flyttas bortåt, mot dealern. Den som är närmast spelaren ligger kvar.
 */
export function summalagen(ruta: number, hander: readonly Readonly<{ handNr: HandNr; antal: number }>[]): ReadonlyMap<HandNr, Lage> {
  const lagen = new Map<HandNr, Lage>();
  const narmastForst = hander.map(({ handNr, antal }) => ({ handNr, ...bortreKanten(ruta, handNr, antal) })).sort((a, b) => b.y - a.y);
  for (const { handNr, x, y } of narmastForst) {
    let fri = y;
    // De tidigare står nedifrån och upp, så ett varv räcker.
    for (const annan of [...lagen.values()].sort((a, b) => b.y - a.y)) {
      if (Math.abs(annan.x - x) < BRICKAN.b && Math.abs(annan.y - fri) < BRICKAN.h) fri = annan.y - BRICKAN.h;
    }
    lagen.set(handNr, { x, y: fri });
  }
  return lagen;
}
/**
 * Bordets yta. På dator är den skärmens höjd utom `skivan`, raden med läget och knapparna, och aldrig lägre än `minst`. Det platta
 * bordet ligger under raden med saldot, som är `huvud` hög. På telefon är dealerns del lika hög med scen som utan: skärmens höjd
 * utom `resten`, mellan `lagst` och `hogst`. Inget av det beror på vad som visas, så knapparna ligger still när scenen kommer eller
 * faller. skivan och resten är rem, så att de växer med läsarens text. De andra är pixlar. `under` är luften mellan ytan och skivan på
 * dator: dit når insatserna under den mittersta ringen.
 */
export const YTAN = { minst: 479, huvud: 64, skivan: 12.25, under: 32, resten: 35, lagst: 164, hogst: 320 } as const;

/** Kortets höjd, det nästa kort skjuts åt sidan och luften mellan två händer, i kortbredder. */
export const KORTHOJD = 1.41, KORTSTEG = 0.46, HANDLUFT = 0.25;
/** Luften mellan två rader av händer, och hur mycket av summan som ligger på kortens nederkant och nedanför dem. Pixlar. */
export const RADLUFT = 14, SUMMA_PA = 8, SUMMA_UNDER = 12;
/** Brickan med summa och utfall under en ensam hand på dator: två rader, och mer uppe på korten än en summa. Pixlar. */
export const UTFALL = { b: 66, h: 32, pa: 10 } as const;
/** Insatserna under rutan på dator, med båda sidoinsatserna och försäkringen: fyra rader. Pixlar. */
export const INSATSER = { b: 96, h: 67 } as const;
/** Så stor yta har rutans händer innan de når grannens. Procent av bordets bredd. */
const HANDYTA = { b: 10.4, h: 7.6 } as const;

/** En längd på dator: cqw är procent av bordets bredd. */
export type Langd = Readonly<{ cqw: number; px: number }>;
/**
 * Rutans händer på dator, med antalet kort i hand 1 först. Två händer ligger bredvid varandra, fler i två rader. Kortets
 * bredd är den minsta av gränserna, så att korten blir smalare i stället för att täcka grannens.
 */
export function handmatt(antal: readonly number[]): { kolumner: number; granser: readonly Langd[] } {
  const kolumner = Math.min(2, Math.max(1, antal.length)), rader = Math.ceil(antal.length / kolumner);
  const bredast = Array.from({ length: kolumner }, (_, kolumn) => Math.max(1, ...antal.filter((_antal, i) => i % kolumner === kolumn)));
  const kortbredder = bredast.reduce((summa, kort) => summa + 1 + KORTSTEG * (kort - 1), HANDLUFT * (kolumner - 1));
  const avrundat = (tal: number): number => Math.floor(tal * 1000) / 1000;
  const granser = [{ cqw: 4, px: 0 }, { cqw: avrundat(HANDYTA.b / kortbredder), px: 0 }];
  if (rader > 1) granser.push({ cqw: avrundat(HANDYTA.h / (rader * KORTHOJD)), px: -avrundat((RADLUFT + SUMMA_UNDER) / (rader * KORTHOJD)) });
  return { kolumner, granser };
}

/** Markernas färger efter värdet i hela kronor, som i dealerns ställ. Den vita texten på dem når 4,5:1. */
const MARKFARGER: readonly (readonly [fran: number, farg: string])[] = [
  [1000, '#8a6412'], [500, '#6a4aa8'], [100, '#17191c'], [50, '#a04f17'], [25, '#2a7355'], [10, '#2a5caa'], [5, '#b3202c'], [0, '#5a6165'],
];
/** Färgen på en mark i hela ören. Ett värde mellan två får den lägres. */
export const markfarg = (oren: number): string => MARKFARGER.find(([fran]) => oren >= fran * 100)![1];
