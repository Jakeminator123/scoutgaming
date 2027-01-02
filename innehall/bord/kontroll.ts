// Prövar ett bord och ett tillbehör som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
// Hjälparna längst upp används också av innehall/scener. innehall/bakgrunder får inte läsa bordet och har egna.
import type { Bordsmaterial } from './format.ts';

/** Prövar ett värde och svarar med det som är fel, utan fältets namn: "saknas" eller "ska vara ...". `null` är godkänt. */
export type Prov = (v: unknown) => string | null;
export type Falt = Readonly<Record<string, readonly [namn: string, prov: Prov]>>;

export function arPost(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Alla fält i `falt` måste finnas. Alla andra fält nekas, så att inget följer med som ingen har tänkt på. */
export function provaPost(v: unknown, vad: string, falt: Falt): string[] {
  if (!arPost(v)) return [`${vad} saknas eller har fel form.`];
  const brister: string[] = [];
  for (const [nyckel, [namn, prov]] of Object.entries(falt)) {
    const fel = prov(Object.hasOwn(v, nyckel) ? v[nyckel] : undefined);
    if (fel !== null) brister.push(`${vad}: ${namn} ${fel}.`);
  }
  for (const nyckel of Object.keys(v)) {
    if (!Object.hasOwn(falt, nyckel)) brister.push(`${vad}: "${nyckel.slice(0, 40)}" får inte finnas här.`);
  }
  return brister;
}

/** Tecken räknas som i databasen, så att en emoji är ett tecken. */
export function text(hogst: number): Prov {
  return (v) => {
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return 'saknas';
    if (typeof v !== 'string') return 'ska vara text';
    return Array.from(v).length > hogst ? `får ha högst ${hogst} tecken` : null;
  };
}

/** Ett id är små bokstäver, siffror och bindestreck. Databasens id:n har samma form. */
export const id: Prov = (v) =>
  typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v) ? null : 'ska vara 1 till 80 små bokstäver a till z, siffror och bindestreck';

const farg: Prov = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? null : 'ska skrivas som #1a7f4b');

const BORD: Falt = {
  id: ['id', id],
  namn: ['namnet', text(120)],
  form: ['formen', text(40)],
  filt: ['färgen på filten', farg],
  tryck: ['färgen på trycket', farg],
  tra: ['färgen på träet', farg],
};

const SLAG: Readonly<Record<string, string>> = { sko: 'Skon', slask: 'Slasken', stol: 'Stolen' };

const TILLBEHOR: Falt = {
  id: ['id', id],
  namn: ['namnet', text(120)],
  slag: ['slaget', (v) => (typeof v === 'string' && Object.hasOwn(SLAG, v) ? null : 'ska vara sko, slask eller stol')],
  form: ['formen', text(40)],
};

export function provaBord(v: unknown): readonly string[] {
  return provaPost(v, 'Bordet', BORD);
}

export function provaTillbehor(v: unknown): readonly string[] {
  const slag = arPost(v) && typeof v.slag === 'string' && Object.hasOwn(SLAG, v.slag) ? SLAG[v.slag] : undefined;
  return provaPost(v, slag ?? 'Tillbehöret', TILLBEHOR);
}

/** Så stor får bordets 3D-fil vara, i byte. Spelaren hämtar den på en telefon. */
export const HOGSTA_BORDSFIL = 1_500_000;

/** Det som regeln behöver veta om en 3D-fil. Den som läser filen räknar ut det. `material` är namnen på alla material. */
export type Bordsfilsfakta = { readonly material: readonly string[]; readonly filtHarFargbild: boolean; readonly byte: number };

const MATERIAL: Readonly<Record<Bordsmaterial, true>> = { filt: true, lader: true, tra: true, massing: true };

/** Prövar filen mot `Bordsmaterial` i format.ts. Meningarna bär aldrig ett namn ur filen, för där kan vad som helst stå. */
export function provaBordsfilen({ material, filtHarFargbild, byte }: Bordsfilsfakta): readonly string[] {
  const brister: string[] = [];
  if (!material.every((namn) => Object.hasOwn(MATERIAL, namn))) {
    brister.push(`Bordets 3D-fil: bara materialen ${Object.keys(MATERIAL).join(', ')} får finnas.`);
  }
  if (!material.includes('filt')) brister.push('Bordets 3D-fil: filten saknas.');
  if (filtHarFargbild) brister.push('Bordets 3D-fil: filten får inte ha en egen färgbild.');
  // Också NaN nekas.
  if (!(byte <= HOGSTA_BORDSFIL)) brister.push(`Bordets 3D-fil får vara högst ${String(HOGSTA_BORDSFIL / 1e6).replace('.', ',')} MB.`);
  return brister;
}
