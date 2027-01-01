// Modelltjänstens klient: vyerna och ytan till ett dockbygge. Det den delar med filmtjänstens står i klient.ts.
// Den når tjänsten bara genom ledningen som skickas in, och bara proven har en. Köpen är avstängda.
import type { Koder } from '@scout/grund-jobb';
import { Jobbstopp } from '../typer.ts';
import { arUuid, type Fraga, fraga, inget, type Klienttider, lasUppgift, skapaKlient, stopp, svararSenare, type Tjanst } from './klient.ts';
import type { Leverantor, Underlagsfil } from './typer.ts';

/** Leverantörens namn på köpet. */
export const MODELLTJANSTEN = 'modelltjansten';

export type Modellsteg = 'front' | 'vyer' | 'yta';
/** kopa-vyer har front eller vyer, kopa-yta har yta. detalj finns bara på ytan. */
export type Modellpayload = { readonly bygge: string; readonly steg: Modellsteg; readonly detalj?: boolean; readonly filer: readonly string[] };
/** nr räknas från 0. storst är taket i byte: en ledning får sluta läsa när den har fått fler, och svara med det den har. */
export type Modellfraga = Fraga | { readonly vad: 'fil'; readonly uppgift: string; readonly nr: number; readonly storst: number };
/** Svaret som det kom. Kastar när inget kom. Kroppen på en fil är dess byte. Bara proven har en. */
export type Modelledning = (fraga: Modellfraga, signal: AbortSignal) => Promise<{ readonly status: number; readonly kropp: unknown }>;
export type Modelltjanst = Leverantor & {
  /**
   * Filerna i en klar beställning, i tjänstens ordning. null när antalet eller storleken är fel. Kastar med omtag när inget svar
   * kom eller tjänsten är upptagen, och utan när svaret inte går att läsa. Köper inget och får göras om.
   */
  hamtaFiler(uppgift: string, val: { readonly antal: number; readonly storst: number }, signal: AbortSignal): Promise<readonly Uint8Array[] | null>;
};

/** Så många bilder skickas i varje steg. */
const ANTAL: Readonly<Record<Modellsteg, number>> = { front: 5, vyer: 3, yta: 3 };

// Texterna går till tjänsten ordagrant. Inget ur underlaget får in här.
const FRONT = [
  'Create a single photorealistic full length studio portrait of the same adult as in the reference photographs.',
  'Preserve facial proportions, complexion, age, eye shape, hairline and facial hair.',
  'Neutral expression, closed lips, face and body straight toward the camera. Infer natural proportions for unseen body parts.',
  'White long sleeve crew neck shirt, straight dark trousers and dark shoes.',
  'Standing symmetrical A pose, arms 40 degrees away from torso, straight elbows, palms facing forward,',
  'five clearly separated fingers including the thumb on each hand.',
  'End each sleeve in a clean fitted cuff above the wrist, leaving the wrist and hand fully visible.',
  'Keep both shoulders relaxed, with a clear gap between the arms and the torso.',
  'Preserve natural ear placement, brow and nose contours with soft natural shading inside the nostrils.',
  'Avoid painted dots or bright highlights. Feet slightly apart. Include hair and shoes with a small margin.',
  'Even soft light, plain pale grey background. No text or props.',
].join(' ');
const VYER = [
  'Use the first image as the approved full body master.',
  'Orbit the camera for orthographic front, side profile and back views of exactly the same adult,',
  'maintaining identical A pose, silhouette, hair, proportions, clothing, shoes and scale.',
  'The other photos guide only the face, ears and hairline. Do not rotate just the head.',
  'Keep cuffs above the wrists in all views, with the same skin boundary.',
  'All fingers separated. Keep the entire figure in frame. No props.',
].join(' ');
/** Fälten är våra egna. Ledningen översätter dem till tjänstens, och väljer tjänstens modell efter steget. */
const YTA = {
  steg: 'yta', format: 'glb', trianglar: 300_000, polygoner: 'triangle', forenkla: true, textur: true, pbr: true, bildforbattring: false,
} as const;
const RECEPT: Readonly<Record<Modellsteg, (detalj: boolean) => Koder>> = {
  front: () => ({ steg: 'front', text: FRONT, format: '3:4', bakgrund: 'opaque' }),
  vyer: () => ({ steg: 'vyer', text: VYER, flervy: true, bakgrund: 'transparent' }),
  yta: (detalj) => ({ ...YTA, ...(detalj ? { geometri: '4k', texturstorlek: '8k' } : { geometri: 'standard', texturstorlek: '4k' }) }),
};

/** null när formen är fel: ett okänt fält eller steg, fel antal filer eller samma fil två gånger. */
export function lasModellpayload({ bygge, steg, detalj, filer, ...ovrigt }: Koder): Modellpayload | null {
  if (!arUuid(bygge) || Object.keys(ovrigt).length > 0) return null;
  if (steg !== 'front' && steg !== 'vyer' && steg !== 'yta') return null;
  if (detalj !== undefined && (steg !== 'yta' || typeof detalj !== 'boolean')) return null;
  if (!Array.isArray(filer) || filer.length !== ANTAL[steg] || new Set(filer).size !== filer.length || !filer.every(arUuid)) return null;
  return { bygge, steg, ...(detalj !== undefined && { detalj }), filer };
}

const MODELLEN: Tjanst = {
  las(payload) {
    const last = lasModellpayload(payload);
    if (!last) throw new Jobbstopp('underlag');
    return { recept: RECEPT[last.steg](last.detalj === true), filer: last.filer };
  },
  pagar: ['PENDING', 'IN_PROGRESS'],
  misslyckat: ['FAILED', 'CANCELED'],
  krediter: (svar) => svar.consumed_credits,
};

export function skapaModelltjanst({ ledning, underlag, tider }: {
  ledning: Modelledning; underlag: ReadonlyMap<string, Underlagsfil>; tider?: Klienttider;
}): Modelltjanst {
  // Bara bilder går till den här tjänsten. En film räknas som en fil som saknas.
  const bilder = new Map([...underlag].filter(([, { typ }]) => typ.startsWith('image/')));
  return {
    ...skapaKlient(MODELLEN, { ledning, underlag: bilder, ...(tider && { tider }) }),

    async hamtaFiler(uppgift, { antal, storst }, signal) {
      const { status, filer: finns } = await lasUppgift(ledning, uppgift, signal);
      if (status !== 'SUCCEEDED' || !Number.isInteger(finns)) throw stopp();
      if (finns !== antal) return null;
      const filer: Uint8Array[] = [];
      for (let nr = 0; nr < antal; nr += 1) {
        const svar = await fraga<Modellfraga>(ledning, { vad: 'fil', uppgift, nr, storst }, signal);
        if (!svar || svararSenare(svar.status)) throw inget();
        if (svar.status !== 200 || !(svar.kropp instanceof Uint8Array)) throw stopp();
        if (svar.kropp.byteLength === 0 || svar.kropp.byteLength > storst) return null;
        filer.push(svar.kropp);
      }
      return filer;
    },
  };
}
