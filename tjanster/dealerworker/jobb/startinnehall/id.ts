// Fasta id:n för startinnehållet. Samma slag och namn ger alltid samma id, så en körning till hittar det som redan finns.
import { createHash } from 'node:crypto';

export type Startslag = 'bord' | 'tillbehor' | 'bakgrund' | 'bild' | 'telefonbild' | 'rigg' | 'riggfil' | 'dealer' | 'scen' | 'schema'
  | 'rorelse' | 'rorelselista' | 'docka' | 'bakning' | 'film' | 'kortspar' | 'klipp';

/** Ett uuid av version 8, den som är till för egna sätt att räkna. Samma text ger alltid samma id. */
export function idUr(text: string): string {
  const hash = createHash('sha256').update(text).digest('hex');
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 3) | 8).toString(16);
  return [hash.slice(0, 8), hash.slice(8, 12), `8${hash.slice(13, 16)}`, `${variant}${hash.slice(17, 20)}`, hash.slice(20, 32)].join('-');
}

/** Byts texten får allt nya id:n och läggs in en gång till. */
export const fastId = (slag: Startslag, namn: string): string => idUr(`scout/startinnehall/${slag}/${namn}`);
