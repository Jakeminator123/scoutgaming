// Prövar ett bord och ett tillbehör som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
// Hjälparna längst upp används också av innehall/scener. innehall/bakgrunder får inte läsa bordet och har egna.
import type { Bordsmaterial, Punkt } from './format.ts';
import { slaskmitt } from './geometri.ts';
import { MATT } from './matt.ts';
import { DEALERN, HANDER } from './platser.ts';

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

// Ett eget bord i studions steg 4 ------------------------------------------------------------------------------------------

/** Här mäts bordets yta: det första kortet i varje hand, dealerns kort 1 till 7, ringarna, skon och slasken. */
export const BORDSPUNKTER: readonly Punkt[] = [
  ...Object.values(HANDER).map(({ mitt }) => mitt[0]!), ...DEALERN.mitt.slice(0, 7), ...MATT.ringar.mitt.map(([x, , z]) => [x, z] as const),
  [(MATT.sko.fot.motDealern[0] + MATT.sko.fot.bak[0]) / 2, (MATT.sko.fot.motDealern[2] + MATT.sko.fot.bak[2]) / 2] as const,
  [slaskmitt(MATT).mitt[0], slaskmitt(MATT).mitt[2]] as const,
].map(([x, z]): Punkt => [x, 0, z]);

/** Så brett är bordet med sargen, i meter. */
export const BORDSBREDD = 2 * (MATT.filt.radie + MATT.sarg.bredd);
/** Utanför de här gränserna är filen nog i en annan enhet än meter. */
const BREDD = { minst: 1, mest: 3 };
/** Korten ligger på höjden 0. En yta strax över täcker dem, och en strax under märks knappt. I meter. */
const YTAN = { over: 0.0002, under: 0.003 };

/** Ytans höjd i varje punkt i `BORDSPUNKTER`, i meter. `null` där bordet inte finns. */
export type Ythojder = readonly (number | null)[];
/** `bredd` och `iFilen` är som filen är gjord. `flyttat` är höjderna när bordet har ställts där korten är, och null när det inte behövdes. */
export type Bordsmatning = { readonly bredd: number; readonly iFilen: Ythojder; readonly flyttat: Ythojder | null };
/** Varför korten hamnar fel, i den ordning det står på skärmen. */
export type Bordsbrist = 'storlek' | 'plats' | 'hojd' | 'for-litet' | 'ojamnt';
/** Inga brister är ett bord som passar. `hojd` är hur högt ytan ligger, och null när bordet inte finns under ett enda kort. */
export type Bordsprov = { readonly brister: readonly Bordsbrist[]; readonly bredd: number; readonly hojd: number | null };

export const punkterUtan = (hojder: Ythojder): number => hojder.filter((hojd) => hojd === null).length;

/** Hamnar korten rätt på ett eget bord? */
export function provaBordsmatt({ bredd, iFilen, flyttat }: Bordsmatning): Bordsprov {
  const hojder = flyttat ?? iFilen;
  const finns = hojder.filter((hojd) => hojd !== null).toSorted((a, b) => a - b);
  const hojd = finns[Math.floor(finns.length / 2)] ?? null;
  const jamnt = (fran: number, till: number): boolean => till - fran <= YTAN.over && fran - till <= YTAN.under;
  // I fel enhet säger de andra måtten ingenting.
  if (!(bredd >= BREDD.minst && bredd <= BREDD.mest)) return { brister: ['storlek'], bredd, hojd };
  const brister: Bordsbrist[] = [];
  if (punkterUtan(hojder) < punkterUtan(iFilen)) brister.push('plats');
  if (hojd !== null && !jamnt(0, hojd)) brister.push('hojd');
  if (finns.length < hojder.length) brister.push('for-litet');
  if (hojd !== null && !finns.every((en) => jamnt(hojd, en))) brister.push('ojamnt');
  return { brister, bredd, hojd };
}
