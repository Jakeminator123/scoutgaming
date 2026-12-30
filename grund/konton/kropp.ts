// Läser kroppen: tak i byte, strikt UTF-8 och ett JSON-objekt.
import { KontoFel } from './fel.ts';

const JSONTYP = /^application\/json(?:\s*;\s*charset="?utf-8"?)?$/i;
/** Aktören kommer ur sessionen. En kropp som påstår något annat avvisas i stället för att ignoreras. */
const FORBJUDNA = ['aktor', 'session', '__proto__'];

/** Högst så många byte, annars for_stor. En avbruten överföring är användarens fel, inte serverns. */
async function lasByte(begaran: Request, storst: number): Promise<Uint8Array> {
  const langd = begaran.headers.get('content-length');
  if (langd !== null && !/^\d+$/.test(langd)) throw new KontoFel('felformad');
  if (Number(langd) > storst) throw new KontoFel('for_stor');
  if (!begaran.body) return new Uint8Array();
  const lasare = begaran.body.getReader();
  const delar: Uint8Array[] = [];
  let antal = 0;
  for (;;) {
    const { value, done } = await lasare.read().catch(() => {
      throw new KontoFel('felformad');
    });
    if (done) return Buffer.concat(delar);
    antal += value.byteLength;
    if (antal > storst) {
      // Startas utan att väntas in: svaret ska inte vänta på den som skickar för mycket.
      void lasare.cancel().catch(() => {});
      throw new KontoFel('for_stor');
    }
    delar.push(value);
  }
}

export async function lasKropp(begaran: Request, storst: number): Promise<Record<string, unknown>> {
  if (!JSONTYP.test(begaran.headers.get('content-type') ?? '')) throw new KontoFel('fel_typ');
  const byte = await lasByte(begaran, storst);
  let kropp: unknown;
  try {
    kropp = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(byte));
  } catch {
    throw new KontoFel('felformad');
  }
  if (typeof kropp !== 'object' || kropp === null || Array.isArray(kropp)) throw new KontoFel('felformad');
  if (FORBJUDNA.some((falt) => Object.hasOwn(kropp, falt))) throw new KontoFel('felformad');
  return kropp as Record<string, unknown>;
}

/** För en rutt utan indata. Servern ger varje POST en ström, så bara innehållet visar om det finns en kropp. */
export async function kravTomKropp(begaran: Request): Promise<void> {
  await lasByte(begaran, 0).catch((fel: unknown) => {
    throw fel instanceof KontoFel && fel.kod === 'for_stor' ? new KontoFel('felformad') : fel;
  });
}
