// Breven ur webben: avsändaren ur inställningarna, den lokala brevlådan, och brevet som går först efter svaret.
// Länkens kod finns bara i brevet. Den når aldrig en logg, ett fel eller ett svar.
import { type Brev, type Mejl, skapaMejl } from '@scout/grund-konton';
import { after } from 'next/server.js';
import type { Miljo } from './miljo.ts';
import { team } from './texter/team.ts';

/** Meddelandet till startprogrammet på den egna datorn. Startprogrammet har samma typ, för webben är inget paket. */
export type LokaltBrev = { typ: 'lokalt-brev'; till: string; adress: string };
type Dit = { ursprung: string; lankvag: string };

const EGEN_DATOR = /^http:\/\/localhost(?::\d+)?$/;

/**
 * null när nyckeln eller avsändaren saknas eller är trasig. Kastar aldrig: app() byggs vid import, och ett fel här stoppar bygget.
 * MEJL_NYCKEL går alltid före nyckelns gamla namn. Avsändaren har bara ett namn: utan den skickas inget, var nyckeln än står.
 */
export function lasMejl({ MEJL_NYCKEL, RESEND_API_KEY, MEJL_AVSANDARE }: Miljo, val: Dit & { hamta?: typeof fetch }): Mejl | null {
  // RESEND_API_KEY är nyckelns gamla namn: i produktionen står den kvar där, för värdet går varken att läsa ut eller döpa om.
  const nyckel = MEJL_NYCKEL || RESEND_API_KEY;
  if (!nyckel || !MEJL_AVSANDARE) return null;
  try {
    const mejl = skapaMejl({ nyckel, avsandare: MEJL_AVSANDARE, ...val });
    return Object.freeze({ skicka: (brev: Brev) => mejl.skicka(medRollord(brev)) });
  } catch {
    return null;
  }
}

const ROLLORD: Readonly<Record<string, string>> = team.roll;
/** grund/bolag skriver rollen som kodens ord. Den som läser brevet får samma ord som i listan över teamet. */
const medRollord = (brev: Brev): Brev => (brev.roll === undefined ? brev : { ...brev, roll: ROLLORD[brev.roll] ?? brev.roll });

/** Bara på den egna datorn, och bara när startprogrammet har startat webben. Länken går till dess process, aldrig till en logg. */
export function lokalBrevlada(
  miljo: Miljo,
  { ursprung, lankvag, sand = tillForaldern() }: Dit & { sand?: ((brev: LokaltBrev) => void | Promise<void>) | undefined },
): Mejl | null {
  if (miljo.INGRESS_LAGE !== 'lokalt' || miljo.VERCEL || !EGEN_DATOR.test(ursprung) || !sand) return null;
  return Object.freeze({
    async skicka({ till, lank }: Brev): Promise<{ skickat: boolean }> {
      await sand({ typ: 'lokalt-brev', till, adress: `${ursprung}${lankvag}?t=${lank}` });
      return { skickat: true };
    },
  });
}

/** undefined: ingen process har startat den här. Med ett eget svar kastar Node aldrig utanför anropet när föräldern är borta. */
function tillForaldern(): ((brev: LokaltBrev) => Promise<void>) | undefined {
  if (!process.send) return undefined;
  return (brev) => new Promise((klar, avbruten) => void process.send!(brev, undefined, undefined, (fel) => (fel ? avbruten(fel) : klar())));
}

/**
 * Säger alltid skickat: true, och skickar först efter svaret. Annars syns det på tiden eller på svaret vem som har ett konto.
 * Utfallet blir bara en rad i loggen. hamtaMejl körs när brevet ska gå.
 */
export function efterSvaret(
  hamtaMejl: () => Mejl | null,
  { senare = after, logg = (rad) => console.error(rad) }: {
    senare?: (gor: () => Promise<void>) => void; logg?: (rad: string) => void;
  } = {},
): Mejl {
  return Object.freeze({
    async skicka(brev: Brev): Promise<{ skickat: boolean }> {
      senare(async () => {
        const skal = await forsok(hamtaMejl, brev);
        if (skal !== null) logg(JSON.stringify({ handelse: 'mejl_ej_skickat', slag: brev.slag, skal }));
      });
      return { skickat: true };
    },
  });
}

/** Skälet när inget gick, annars null. Felet självt kan bära adressen eller koden, så det läses aldrig. */
async function forsok(hamtaMejl: () => Mejl | null, brev: Brev): Promise<'inte_kopplat' | 'gick_inte' | null> {
  try {
    const mejl = hamtaMejl();
    if (!mejl) return 'inte_kopplat';
    return (await mejl.skicka(brev)).skickat ? null : 'gick_inte';
  } catch {
    return 'gick_inte';
  }
}
