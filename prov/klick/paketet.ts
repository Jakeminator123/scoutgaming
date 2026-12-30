// Slår upp en film i ett uppackat rörelsepaket. Paketet ligger utanför repot, och bara filmerna i listan lämnas ut.
//
// Felen skrivs ut i terminalen. De är därför egna meningar utan orsak: aldrig ett filnamn, en sökväg eller ett id, bara
// de tolv första tecknen i filmens avtryck.
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { Kvitto, Lista } from '@scout/innehall-rorelser/paket/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';

/** Hela filmen, eller null när listan inte har någon film med de tolv tecknen. */
export type Filmpaket = (tecken: string) => Promise<Uint8Array | null>;

const avtryck = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export async function oppnaPaket(
  mapp: string,
  { rader }: { rader: readonly Pick<Lista['rader'][number], 'avtryck'>[] } = LISTA,
  { paket }: Pick<Kvitto, 'paket'> = KVITTO,
): Promise<Filmpaket> {
  const rot = await realpath(mapp).catch(() => null);
  const manifest = rot === null ? null : await readFile(join(rot, 'manifest.json')).catch(() => null);
  if (rot === null || manifest === null) throw new Error('Mappen i --paket finns inte, eller så är den inget uppackat paket.');
  if (avtryck(manifest) !== paket) throw new Error('Mappen i --paket har ett annat paket än det som listan är gjord ur.');

  const { filmer } = JSON.parse(manifest.toString('utf8')) as { filmer: readonly { fil: string; sha256: string }[] };
  const filer = new Map(filmer.map(({ fil, sha256 }) => [sha256, fil]));
  const hela = new Map(rader.map((rad) => [rad.avtryck.slice(0, 12), rad.avtryck]));

  return async (tecken) => {
    const helt = hela.get(tecken);
    if (helt === undefined) return null;
    const fil = filer.get(helt);
    const sokvag = fil === undefined ? null : await realpath(join(rot, fil)).catch(() => null);
    // Efter realpath: både ".." och en länk kan annars leda ut ur mappen.
    if (!sokvag?.startsWith(rot.endsWith(sep) ? rot : rot + sep)) throw new Error(`Filmen ${tecken} finns inte i paketets mapp.`);
    const bytes = await readFile(sokvag).catch(() => null);
    if (bytes === null) throw new Error(`Filmen ${tecken} går inte att läsa.`);
    if (avtryck(bytes) !== helt) throw new Error(`Filmen ${tecken} har ändrats sedan listan gjordes.`);
    return bytes;
  };
}
