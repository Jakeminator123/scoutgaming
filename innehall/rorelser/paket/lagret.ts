// Paketets filer i det privata lagret: ett klipps spår som JSON, och filmen själv. Läsningen svarar som lasSpar gör ur mappen.
// Bara servern, som rollen studio eller dealerworker.
//
// Filernas id:n räknas ut, så listan i repot räcker för att hitta ett klipps fil och ingen rad pekar på den. Andra kan också
// räkna ut dem, så en rutt som lämnar ut filer efter id ska neka de här. Studions gör det inte än, se LAS-MIG.md.
import { createHash } from 'node:crypto';
import type { Las } from '@scout/grund-databas';
import { type Fil, type Filpost, filsokvag, lasFil, type PrivatLager, provaFilpost } from '@scout/grund-filer';
import type { Kvitto, Lista, Rad } from './format.ts';
import { filmpekare, paketsparUr, type Paketspar } from './kalla.ts';
import { lasKlippfil, type Klippfil, SPARFORMAT } from './klippfil.ts';
import { Paketfel, SPARGRANSER } from './las.ts';

const JSONTYP = 'application/json';

/** Ett uuid av version 8, den som är till för egna sätt att räkna. Samma delar ger alltid samma id. */
function idUr(...delar: readonly unknown[]): string {
  const hash = createHash('sha256').update(JSON.stringify(['scout/rorelsepaket', ...delar])).digest('hex');
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 3) | 8).toString(16);
  return [hash.slice(0, 8), hash.slice(8, 12), `8${hash.slice(13, 16)}`, `${variant}${hash.slice(17, 20)}`, hash.slice(20, 32)].join('-');
}

/** Ett nytt paket, ändrat underlag eller ett nytt format ger ett nytt id. Så blandas aldrig klipp ur två paket. */
function sparId({ paket, underlag }: Kvitto, film: string): string {
  const sorterat = Object.entries(underlag).sort(([a], [b]) => (a < b ? -1 : 1));
  return idUr('spar', SPARFORMAT, paket, sorterat, film);
}

const nyFil = (id: string, sha256: string, bytes: number, contentType: string): Fil =>
  ({ id, slag: 'rorelser', store: 'blob', path: filsokvag('rorelser', id, sha256, contentType), sha256, bytes, contentType, personId: null });

/** Raden för ett klipps spår. `innehall` är det som skrivKlippfil ger. */
export const sparfil = (kvitto: Kvitto, film: string, innehall: Uint8Array): Fil =>
  nyFil(sparId(kvitto, film), createHash('sha256').update(innehall).digest('hex'), innehall.byteLength, JSONTYP);

/** Raden för en film ur paketet. Samma film har samma id i varje paket. */
export const originalfil = (film: string, bytes: number): Fil => nyFil(idUr('original', film), film, bytes, 'video/mp4');

export type Sparlagring = { readonly db: Las; readonly lager: Pick<PrivatLager, 'medProvadFil'> };

/** Prövas innan filen läses, så att en för stor fil aldrig når minnet. */
function kravSparfil(fil: Fil, rad: Rad): Filpost {
  const post = provaFilpost(fil);
  if (post?.store !== 'blob' || fil.slag !== 'rorelser' || fil.personId !== null || post.contentType !== JSONTYP) {
    throw new Paketfel('filen i lagret är inte klippets spår.', filmpekare(rad));
  }
  if (post.bytes > SPARGRANSER.uppackat) throw new Paketfel(`spårfilen är större än ${SPARGRANSER.uppackat} byte.`, filmpekare(rad));
  return post;
}

/** Alla klipp i ett paket har samma höft och samma bild vid skon. */
function kravSammaKalla([forsta, ...andra]: readonly Klippfil[]): void {
  const samma = andra.every(({ hoft, skon }) => skon === forsta!.skon && hoft.every((x, i) => Object.is(x, forsta!.hoft[i])));
  if (!samma) throw new Paketfel('Klippen i lagret hör inte ihop.');
}

/**
 * Svarar som lasSpar, för klippen i `klipp`. Det är filmernas avtryck, och bara de läses. Saknas ett klipps rad eller fil blir
 * det FilFel med koden saknas, och har innehållet fel form ett Paketfel. Felen bär aldrig en sökväg eller ett id.
 */
export async function lasSparUrLagret(
  { db, lager }: Sparlagring,
  lista: Lista,
  kvitto: Kvitto,
  { klipp, avbryt }: { readonly klipp: readonly string[]; readonly avbryt?: AbortSignal },
): Promise<Paketspar> {
  const rader = new Map(lista.rader.map((rad) => [rad.avtryck, rad]));
  const lasta = new Map<string, Klippfil>();
  // En film som är kapad i en skarv står två gånger i kedjan.
  for (const film of new Set(klipp)) {
    const rad = rader.get(film);
    if (!rad) throw new Paketfel('Klippet finns inte i paketet.');
    const post = kravSparfil(await lasFil(db, sparId(kvitto, film)), rad);
    lasta.set(film, await lager.medProvadFil(post, async (fil) => lasKlippfil(await fil.readFile(), rad), avbryt));
  }
  const alla = [...lasta.values()];
  kravSammaKalla(alla);
  return paketsparUr(
    {
      hoft: alla[0]?.hoft ?? [],
      skon: alla[0]?.skon ?? null,
      klipp(film) {
        const fil = lasta.get(film);
        // paketsparUr har redan prövat att filmen finns i listan.
        if (!fil) throw new Paketfel('klippet begärdes inte när spåren lästes.', filmpekare(rader.get(film)!));
        return fil.rutor;
      },
    },
    lista,
  );
}
