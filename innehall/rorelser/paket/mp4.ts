// Läser en MP4-films lådhuvuden och tabeller. Bilderna i mdat hoppas över och läses aldrig.
//
// Felen är meningar utan sökväg, så att de går att visa som de är.
import { open, type FileHandle } from 'node:fs/promises';

/** Filmen går inte att läsa, eller saknar något som en film ska ha. */
export class Filmfel extends Error {}

export type Filmhuvud = {
  /** Hur många spår filen har, av alla slag. Resten av fälten gäller det enda bildspåret. */
  spar: number;
  bredd: number;
  hojd: number;
  /** Lådorna `avcC` och `colr` som hex, för att jämföra film mot film. */
  avcC: string;
  colr: string;
  profil: number;
  niva: number;
  farg: { primarer: number; overforing: number; matris: number; fulltOmfang: boolean };
  /** Enheter per sekund, och raderna `[antal bilder, enheter per bild]`. */
  tidsskala: number;
  stts: [antal: number, steg: number][];
  /** Antal bilder i `stsz`. */
  bilder: number;
  stss: boolean;
  ctts: boolean;
  /** Var i filmen varje rad i redigeringslistan börjar. −1 är en tom rad. Tom lista när filmen inte har någon. */
  redigering: number[];
};

/** En låda med tabeller får inte vara större än så här, i byte. Den läses hel in i minnet. */
const STORSTA_MOOV = 64 * 1024 * 1024;

type Huvud = { typ: string; huvud: number; slut: number };

/** Ett lådhuvud. `slut` räknas från lådans början. Storleken 0 betyder att lådan går till slutet. */
function huvudUr(b: Buffer, fran: number, kvar: number): Huvud {
  if (kvar < 8 || b.length - fran < 8) throw new Filmfel('en låda i filmen är avhuggen');
  const typ = b.toString('latin1', fran + 4, fran + 8);
  let slut = b.readUInt32BE(fran);
  let huvud = 8;
  if (slut === 1) {
    if (kvar < 16 || b.length - fran < 16) throw new Filmfel('en låda i filmen är avhuggen');
    slut = Number(b.readBigUInt64BE(fran + 8));
    huvud = 16;
  } else if (slut === 0) {
    slut = kvar;
  }
  if (slut < huvud || slut > kvar) throw new Filmfel('en låda i filmen har fel storlek');
  return { typ, huvud, slut };
}

/** Lådorna i en del av en film som redan är läst. */
function* lador(b: Buffer): Generator<{ typ: string; inne: Buffer }> {
  for (let fran = 0; fran < b.length; ) {
    const { typ, huvud, slut } = huvudUr(b, fran, b.length - fran);
    yield { typ, inne: b.subarray(fran + huvud, fran + slut) };
    fran += slut;
  }
}
const alla = (b: Buffer, typ: string): Buffer[] => [...lador(b)].filter((l) => l.typ === typ).map((l) => l.inne);

function en(b: Buffer, ...vag: string[]): Buffer {
  let inne = b;
  for (const typ of vag) {
    const [forsta, ...fler] = alla(inne, typ);
    if (!forsta || fler.length) throw new Filmfel(`filmen ska ha en låda ${typ}`);
    inne = forsta;
  }
  return inne;
}

/** Raderna i en tabell: antalet står på plats 4, och varje rad är lika lång. */
function rader(b: Buffer, langd: number): Buffer[] {
  const antal = b.readUInt32BE(4);
  if (b.length < 8 + antal * langd) throw new Filmfel('en tabell i filmen är avhuggen');
  return Array.from({ length: antal }, (_, i) => b.subarray(8 + i * langd, 8 + (i + 1) * langd));
}

async function lasDel(fil: FileHandle, fran: number, langd: number): Promise<Buffer> {
  const b = Buffer.alloc(langd);
  let last = 0;
  while (last < langd) {
    const { bytesRead } = await fil.read(b, last, langd - last, fran + last);
    if (!bytesRead) break;
    last += bytesRead;
  }
  return b.subarray(0, last);
}

/** Lådan moov, var i filen den än ligger. */
async function lasMoov(fil: FileHandle): Promise<Buffer> {
  const { size } = await fil.stat();
  let moov: Buffer | undefined;
  for (let fran = 0; fran < size; ) {
    const { typ, huvud, slut } = huvudUr(await lasDel(fil, fran, 16), 0, size - fran);
    if (typ === 'moov') {
      if (moov) throw new Filmfel('filmen har två lådor moov');
      if (slut > STORSTA_MOOV) throw new Filmfel('filmens tabeller är för stora');
      moov = await lasDel(fil, fran + huvud, slut - huvud);
    }
    fran += slut;
  }
  if (!moov) throw new Filmfel('filmen saknar lådan moov');
  return moov;
}

function huvudUrMoov(moov: Buffer): Filmhuvud {
  const spar = alla(moov, 'trak');
  const bildspar = spar.filter((s) => en(s, 'mdia', 'hdlr').toString('latin1', 8, 12) === 'vide');
  const trak = bildspar[0];
  if (!trak || bildspar.length > 1) throw new Filmfel('filmen ska ha ett bildspår');

  const mdhd = en(trak, 'mdia', 'mdhd');
  const stbl = en(trak, 'mdia', 'minf', 'stbl');
  const bild = en(en(stbl, 'stsd').subarray(8), 'avc1');
  // De första 78 byten i avc1 är fasta fält. Sedan kommer lådorna.
  const egenskaper = bild.subarray(78);
  const avcC = en(egenskaper, 'avcC');
  const colr = en(egenskaper, 'colr');
  if (colr.toString('latin1', 0, 4) !== 'nclx') throw new Filmfel('filmens färgmärkning är av ett okänt slag');

  const edts = alla(trak, 'edts')[0];
  const elst = edts && alla(edts, 'elst')[0];
  const lang = elst?.readUInt8(0) === 1;
  return {
    spar: spar.length,
    bredd: bild.readUInt16BE(24),
    hojd: bild.readUInt16BE(26),
    avcC: avcC.toString('hex'),
    colr: colr.toString('hex'),
    profil: avcC.readUInt8(1),
    niva: avcC.readUInt8(3),
    farg: {
      primarer: colr.readUInt16BE(4),
      overforing: colr.readUInt16BE(6),
      matris: colr.readUInt16BE(8),
      fulltOmfang: colr.readUInt8(10) >= 128,
    },
    tidsskala: mdhd.readUInt32BE(mdhd.readUInt8(0) === 1 ? 20 : 12),
    stts: rader(en(stbl, 'stts'), 8).map((r) => [r.readUInt32BE(0), r.readUInt32BE(4)]),
    bilder: en(stbl, 'stsz').readUInt32BE(8),
    stss: alla(stbl, 'stss').length > 0,
    ctts: alla(stbl, 'ctts').length > 0,
    redigering: elst ? rader(elst, lang ? 20 : 12).map((r) => (lang ? Number(r.readBigInt64BE(8)) : r.readInt32BE(4))) : [],
  };
}

export async function lasFilmhuvud(sokvag: string): Promise<Filmhuvud> {
  const fil = await open(sokvag, 'r');
  try {
    return huvudUrMoov(await lasMoov(fil));
  } catch (fel) {
    // En läsning utanför en låda betyder att lådan är för kort.
    throw fel instanceof RangeError ? new Filmfel('en låda i filmen är avhuggen') : fel;
  } finally {
    await fil.close();
  }
}
