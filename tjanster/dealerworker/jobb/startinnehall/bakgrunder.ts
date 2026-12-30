// De fasta bakgrunderna och rummen. Rummens bilder läses ur en mapp på datorn, aldrig ur repot. Ett rum som inte går att
// lägga in får en rad med skälet, och resten läggs in ändå.
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { type BlobKlient, type Fil, FilFel, filsokvag, registreraFil, skapaPubliktLager } from '@scout/grund-filer';
import { lasBildform } from '@scout/grund-filer/bildform';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { lasBakgrundsfiler, sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { type Rum, UTAN_BILD } from '@scout/innehall-bakgrunder/rummen';
import sharp from 'sharp';
import { fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

/** Telefonens bild. Ett rum som inte är bredare än så får ingen. */
const TELEFON = { bredd: 2048, hojd: 1024 } as const;
/** Den lokala klienten har ingen nyckel, men gränssnittet frågar efter en. */
const NYCKEL = 'lokal';
const TID = 60_000;

export async function laggInFasta(tx: Tx): Promise<string[]> {
  const rader: string[] = [];
  for (const bakgrund of FASTA) {
    const ny = { ...bakgrund, id: fastId('bakgrund', bakgrund.id), filer: null };
    rader.push(await sparaMedRad(`Bakgrunden ${bakgrund.namn}`, () => sparaBakgrund(tx, ny)));
  }
  return rader;
}

type Bildfil = { readonly fil: Fil; readonly innehall: Uint8Array };
type Val = { readonly pool: Databaspool; readonly klient: BlobKlient; readonly bilder: string | null; readonly rum: readonly Rum[] };

/** Skälet till att ett rum inte går att lägga in. Blir en rad, aldrig ett stopp. */
class Saknas extends Error {}

export async function laggInRummen(val: Val): Promise<string[]> {
  const rader: string[] = [];
  const utanMapp = await provaMapp(val.bilder);
  for (const rum of val.rum) {
    try {
      rader.push(await laggInRum(val, rum, utanMapp));
    } catch (fel) {
      const skal = fel instanceof Saknas ? fel.message : fel instanceof FilFel && fel.kod === 'saknas' ? 'bilden är borttagen' : null;
      if (skal === null) throw fel;
      rader.push(`${rum.namn}: saknas, ${skal}`);
    }
  }
  return [...rader, ...UTAN_BILD.map(({ namn, skal }) => `${namn}: saknas, ${skal}`)];
}

async function provaMapp(bilder: string | null): Promise<string | null> {
  if (bilder === null) return 'ingen mapp med bilder är vald';
  const mapp = await stat(bilder).catch(() => null);
  return mapp?.isDirectory() ? null : 'mappen med bilder finns inte';
}

async function laggInRum({ pool, klient, bilder }: Val, rum: Rum, utanMapp: string | null): Promise<string> {
  const id = fastId('bakgrund', rum.id);
  const spara = (tx: Tx, filer: { bild: string; telefonbild: string | null }) =>
    sparaBakgrund(tx, { id, namn: rum.namn, ursprung: rum.ursprung, visning: rum.visning, filer });
  const lasBilder = () => {
    if (bilder === null || utanMapp !== null) throw new Saknas(utanMapp ?? '');
    return gorBilder(bilder, rum);
  };

  const finns = await lasBakgrundsfiler(pool, id);
  if (!finns) {
    const { bild, telefonbild } = await lasBilder();
    const filer = telefonbild ? [bild, telefonbild] : [bild];
    // Filerna först. Avbryts kommandot innan raden är sparad används de nästa gång.
    for (const en of filer) await skrivFil(klient, en);
    return sparaMedRad(rum.namn, () => transaktion(pool, async (tx) => {
      for (const { fil } of filer) await registreraFil(tx, fil);
      return spara(tx, { bild: bild.fil.id, telefonbild: telefonbild?.fil.id ?? null });
    }));
  }

  const { bild, telefonbild } = finns;
  if (bild === null || bild === 'borttagen') throw new Saknas('bilden är borttagen');
  if (telefonbild === 'borttagen') throw new Saknas('telefonens bild är borttagen');
  // Prövar att raden är som listan säger, innan filerna rörs.
  const rad = await sparaMedRad(rum.namn, async () => {
    // Filens id är detsamma vilken bild rummet än har, så databasen ser inte att listan har fått en annan.
    if (bild.sha256 !== rum.sha256) throw new SakertFel('inaktuell', 409);
    return transaktion(pool, (tx) => spara(tx, { bild: bild.id, telefonbild: telefonbild?.id ?? null }));
  });
  const borta: Fil[] = [];
  for (const fil of telefonbild ? [bild, telefonbild] : [bild]) if (!(await finnsHel(klient, fil))) borta.push(fil);
  if (borta.length === 0) return rad;
  const nya = Object.values(await lasBilder());
  for (const { path } of borta) {
    const ny = nya.find((en) => en?.fil.path === path);
    // Telefonens bild blir inte alltid likadan med en annan version av bildverktyget, och då stämmer den inte med raden.
    if (!ny) throw new Saknas('bilden är borta och går inte att göra om likadan');
    await skrivFil(klient, ny);
  }
  return `${rad}, bilden skrevs på nytt`;
}

/** Originalet ur mappen, prövat mot listan, och telefonens bild när originalet är större än den. */
async function gorBilder(mapp: string, rum: Rum): Promise<{ bild: Bildfil; telefonbild: Bildfil | null }> {
  const innehall = await readFile(join(mapp, rum.fil)).catch((fel: NodeJS.ErrnoException) => {
    throw new Saknas(fel.code === 'ENOENT' ? 'bilden finns inte i mappen' : 'bilden går inte att läsa');
  });
  // En annan bild med samma namn har inte den källa och licens som står i listan.
  if (avtryck(innehall) !== rum.sha256) throw new Saknas('bilden i mappen är en annan än den i listan');
  const form = lasBildform(innehall);
  if (!form) throw new Saknas('bilden har fel form');
  const bild = tillFil('bild', rum.id, innehall, form.contentType);
  if (form.bredd <= TELEFON.bredd) return { bild, telefonbild: null };
  const liten = await sharp(innehall).resize(TELEFON.bredd, TELEFON.hojd).webp({ quality: 80, effort: 5 }).toBuffer();
  return { bild, telefonbild: tillFil('telefonbild', rum.id, liten, 'image/webp') };
}

const avtryck = (innehall: Uint8Array): string => createHash('sha256').update(innehall).digest('hex');

function tillFil(slag: 'bild' | 'telefonbild', rum: string, innehall: Uint8Array, contentType: string): Bildfil {
  const [id, sha256] = [fastId(slag, rum), avtryck(innehall)];
  const path = filsokvag('bakgrunder', id, sha256, contentType);
  // Det publika lagret, annars når bilden aldrig spelaren.
  return { fil: { id, slag: 'bakgrunder', store: 'public', path, sha256, bytes: innehall.byteLength, contentType, personId: null }, innehall };
}

async function finnsHel(klient: BlobKlient, fil: Fil): Promise<boolean> {
  const svar = await klient.get(fil.path, { access: 'public', nyckel: NYCKEL, abortSignal: AbortSignal.timeout(TID) });
  return svar !== null && avtryck(await new Response(svar.stream).bytes()) === fil.sha256;
}

/** En hel fil får ligga kvar. En trasig tas bort först, eftersom lagret aldrig skriver över. */
async function skrivFil(klient: BlobKlient, { fil, innehall }: Bildfil): Promise<void> {
  if (await finnsHel(klient, fil)) return;
  await klient.del(fil.path, { nyckel: NYCKEL, abortSignal: AbortSignal.timeout(TID) });
  await skapaPubliktLager({ klient: async () => klient, nyckel: () => NYCKEL }).spara(fil, innehall);
}
