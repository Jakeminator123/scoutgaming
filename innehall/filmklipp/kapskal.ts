// Varför en tagning eller ett led inte blir klipp, och hur jobbet säger det i sitt framsteg, som bara får bära tal. Ren kod: jobbet,
// rutten och sidan läser samma lista, och skärmen gör meningarna.
import { arPost } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import type { Tagningsuppgift } from './tagning.ts';

/** Gäller hela tagningen: då görs inga klipp alls. */
export type Kaphinder = 'inte-gron' | 'inget-snitt' | 'kort-syns' | 'fel-form';

/** Så mycket får bildens form skilja sig från kamerans, i andel. Räcker till mått som är avrundade till hela punkter. */
const FORMEN = 0.005;

/** Det första hindret, eller null. Det som en ny film måste lösa går före det som går att göra på sidan. */
export function kaphinder({ gront, kort, bild }: Pick<Tagningsuppgift, 'gront' | 'kort' | 'bild'>, harSnitt: boolean): Kaphinder | null {
  if (gront === null) return 'inte-gron';
  // Klippet ligger över kamerans hela bild. I en annan form hade handen hamnat bredvid kortet.
  const form = (bild.bredd / bild.hojd) * (MATT.kamera.bild.hojd / MATT.kamera.bild.bredd);
  if (Math.abs(form - 1) > FORMEN) return 'fel-form';
  if (kort === 'syns') return 'kort-syns';
  return harSnitt ? null : 'inget-snitt';
}

/**
 * Gäller ett led: de andra leden blir klipp ändå. Talen står i sparade jobb, så ett tal byter aldrig betydelse. `annan-fil` är när någon
 * annan hann före och klippet ligger där, och `saknar-fil` när klippet har en rad men en av dess filer saknas och inte blev likadan igen.
 */
export const KAPSKAL = { 'utan-handling': 1, 'utan-spar': 2, hal: 3, nekat: 4, 'annan-fil': 5, 'saknar-fil': 6 } as const;
export type Kapskal = keyof typeof KAPSKAL;

/** `satt` är `KAPSATT` hos den som räknade: skälen ur ett annat räknesätt säger inget om det som går att göra nu. `skal` har ledets nummer i snittet, från 1. */
export type Kaplage = { readonly satt: number; readonly klara: number; readonly alla: number; readonly skal: Readonly<Record<number, Kapskal>> };

/** Framstegets `tal`, till exempel { satt: 1, klara: 2, alla: 4, led3: 2 }. */
export const tillTal = ({ satt, klara, alla, skal }: Kaplage): Record<string, number> => ({
  satt, klara, alla, ...Object.fromEntries(Object.entries(skal).map(([led, ett]) => [`led${led}`, KAPSKAL[ett]])),
});

const SKALEN = new Map<unknown, Kapskal>(Object.entries(KAPSKAL).map(([skal, tal]) => [tal, skal as Kapskal]));
const arAntal = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/** Tillbaka ur framsteget. Null när talen inte är ett sådant läge, som innan jobbet har räknat leden. */
export function lasTal(tal: unknown): Kaplage | null {
  if (!arPost(tal)) return null;
  const { satt, klara, alla, ...resten } = tal;
  if (!arAntal(satt) || !arAntal(klara) || !arAntal(alla) || klara > alla) return null;
  const skal: Record<number, Kapskal> = {};
  for (const [nyckel, varde] of Object.entries(resten)) {
    const led = Number(/^led([1-9]\d{0,3})$/.exec(nyckel)?.[1]);
    const ett = SKALEN.get(varde);
    if (!(led <= alla) || ett === undefined) return null;
    skal[led] = ett;
  }
  return { satt, klara, alla, skal };
}
