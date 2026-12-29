// Filserien i schema/: namn, nummer och kontrollsumma. Allt prövas innan något når en databas.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTE_KOD } from './transaktion.ts';
import type { Schemafil } from './typer.ts';

export type Installationskod = 'ogiltig_fil' | 'ogiltigt_val' | 'fel_mal' | 'hinder' | 'upptagen' | 'avbruten';

/** Installationen vägrar eller avbröts. Texten går att visa: den bär aldrig adress, lösenord eller värden. */
export class Installationsfel extends Error {
  readonly kod: Installationskod;
  constructor(kod: Installationskod, text: string) {
    super(text);
    this.name = 'Installationsfel';
    this.kod = kod;
  }
}

const SCHEMAMAPP = fileURLToPath(new URL('./schema/', import.meta.url));
const FILNAMN = /^(?!000)(\d{3})-([a-z0-9]+(?:-[a-z0-9]+)*)\.sql$/;
const STORST = 1024 * 1024;

/** 7 och baslinje blir 007-baslinje. */
export const versionsnamn = (fil: { version: number; namn: string }): string =>
  `${String(fil.version).padStart(3, '0')}-${fil.namn}`;

/** Samma fil ger samma summa på Windows och Linux: radslut blir LF och BOM tas bort. */
export function lasSchemafil(filnamn: string, innehall: Uint8Array): Schemafil {
  const [, nummer, namn] = FILNAMN.exec(filnamn) ?? [];
  if (!nummer || !namn) {
    throw new Installationsfel('ogiltig_fil', `${filnamn} heter fel. En schemafil heter NNN-namn.sql, från 001.`);
  }
  if (innehall.byteLength > STORST) throw new Installationsfel('ogiltig_fil', `${filnamn} är större än 1 MB.`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(innehall);
  } catch {
    throw new Installationsfel('ogiltig_fil', `${filnamn} är inte giltig UTF-8.`);
  }
  const sql = text.replace(/\r\n?/g, '\n');
  if (sql.trim() === '' || sql.includes('\0')) {
    throw new Installationsfel('ogiltig_fil', `${filnamn} är tom eller innehåller ett NUL-tecken.`);
  }
  return Object.freeze({
    version: Number(nummer),
    namn,
    kontrollsumma: createHash('sha256').update(sql).digest('hex'),
    sql,
  });
}

/** Satsernas första ord. */
const forstaOrd = (kod: string): string[] => kod.split(';').map((sats) => /^\s*([A-Za-z]+)/.exec(sats)?.[1]?.toUpperCase() ?? '');

const TRANSAKTIONSORD = new Set(['BEGIN', 'START', 'COMMIT', 'END', 'ROLLBACK', 'ABORT', 'PREPARE', 'SAVEPOINT', 'RELEASE']);

/** Fel i serien som helhet: samma nummer två gånger, eller en fil som styr transaktionen själv. */
export function seriefel(filer: readonly Schemafil[]): string[] {
  const fel: string[] = [];
  const sedda = new Map<number, Schemafil>();
  for (const fil of filer) {
    const forra = sedda.get(fil.version);
    if (forra) fel.push(`${versionsnamn(forra)} och ${versionsnamn(fil)} har samma nummer.`);
    sedda.set(fil.version, fil);
    const kod = fil.sql.replace(INTE_KOD, ' ');
    // Var en kommentar i en kommentar slutar avgörs inte här, så ett styrord efter den hade inte synts.
    if (kod.includes('/*')) fel.push(`${versionsnamn(fil)} har en kommentar i en kommentar. Skriv om den.`);
    const ord = forstaOrd(kod).find((ett) => TRANSAKTIONSORD.has(ett));
    if (ord) fel.push(`${versionsnamn(fil)} innehåller ${ord}. Installationen sköter transaktionen.`);
  }
  return fel;
}

/** Filserien NNN-namn.sql i nummerordning. Luckor i numren är tillåtna, dubbletter är det inte. */
export async function lasSchemafiler(mapp: string = SCHEMAMAPP): Promise<readonly Schemafil[]> {
  const namn = (await readdir(mapp)).filter((ett) => ett.toLowerCase().endsWith('.sql')).sort();
  if (namn.length === 0) throw new Installationsfel('ogiltig_fil', 'Schemamappen har inga filer.');
  const filer = await Promise.all(namn.map(async (ett) => lasSchemafil(ett, await readFile(join(mapp, ett)))));
  const fel = seriefel(filer);
  if (fel.length > 0) throw new Installationsfel('ogiltig_fil', fel.join('\n'));
  return Object.freeze(filer);
}
