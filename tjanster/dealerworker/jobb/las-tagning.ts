// Läser en uppladdad film till en tagning: takten, storleken, det gröna, stillbilderna och det första snittet.
//
// Filmen och bilderna kan visa ett ansikte. Därför skrivs bildernas rader i registret före filerna, med dealerns person: dör jobbet
// däremellan hittar raderingen av personen dem ändå. Det är det enda som skrivs utanför spara. Tagningen, pekarna på bilderna och
// snittet är en transaktion. Inget härifrån bär ett namn, ett filnamn eller en sökväg.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { STUDIOGRANSER, transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, lasFil, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import { lasTagningForFilm, sparaSnitt, sparaStillbilder, sparaTagning } from '@scout/innehall-filmklipp/lagring';
import type { Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { lasTagningsjobb } from '@scout/innehall-filmklipp/tagningsjobb';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis, lasFilensPersonlage } from '@scout/innehall-personer/lagring';
import { somUnderlag } from '../felkod.ts';
import { lasTagningsfilm } from '../film/tagningen.ts';
import { personfilerOppna } from '../miljo.ts';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import { idUr } from './startinnehall/id.ts';

type Val = Parameters<Jobbkod>[0];

/** Filmtyperna som studion tar emot till en tagning. */
const FILMTYPER: ReadonlySet<string> = new Set(['video/mp4', 'video/quicktime']);
/** Bordets mått är mätta genom den här kameran, och en tagning är filmad från samma plats. */
const KAMERA = 'kamera-1';
const BILDTYP = 'image/webp';
/** Så många bilder får sina rader i taget. Transaktionen blir kort, och personens ja prövas om inför varje omgång. */
const OMGANG = 25;
/** Så många pekare skrivs per sats. Databasen prövar varje rad, och 500 i en sats kommer för nära gränsen för hur länge den får gå. */
const PEKARE = 100;

/** Filmen ur registret, om jobbet får läsa den. */
export async function kravFilm({ db, hamtat }: Val, id: string): Promise<Fil> {
  const film = await lasFil(db, id).catch((fel: unknown) => {
    throw somUnderlag(fel);
  });
  if (film.slag !== 'filmklipp' || film.store !== 'blob' || !FILMTYPER.has(film.contentType)) throw new Jobbstopp('underlag');
  // Jobbet bär dealerns person från när det köades, och en person byts aldrig.
  if (film.personId !== hamtat.personId) throw new Jobbstopp('samtycke');
  // En fil utan märke kan ändå vara någons, genom underlaget eller en annan dealer.
  const duger = film.personId === null ? (await lasFilensPersonlage(db, id)) === null : personfilerOppna();
  if (!duger) throw new Jobbstopp('samtycke');
  return film;
}

/** Personens ja, om dealern har en person, och att det är hon som filmen hör till. Låsen hålls till transaktionens slut. */
export async function kravDealern(tx: Tx, dealerId: string, film: Fil): Promise<void> {
  const bevis = await dealerbevis(tx, { dealerId, andamal: 'bygga', nu: new Date() }).catch((fel: unknown) => {
    throw fel instanceof PersonFel ? new Jobbstopp('samtycke') : fel;
  });
  // Dealern kan ha fått sin person medan jobbet pågick.
  if ((bevis === null) !== (film.personId === null)) throw new Jobbstopp('samtycke');
}

/** Filmen som en fil i jobbets mapp, som programmen kan läsa. */
export async function hamtaFilmen({ privat, mapp, avbryt }: Val, film: Fil): Promise<string> {
  const plats = await mapp.plats('in/film');
  await privat.medProvadFil(
    { ...film, store: 'blob' },
    (fil) => pipeline(fil.createReadStream({ start: 0, autoClose: false }), createWriteStream(plats), { signal: avbryt }),
    avbryt,
  ).catch((fel: unknown) => {
    throw somUnderlag(fel);
  });
  return plats;
}

type Bildfil = { readonly ruta: number; readonly fil: Fil & { readonly store: 'blob' }; readonly innehall: Uint8Array };

/** Samma film, ruta och innehåll ger samma id, så ett försök till använder raderna och filerna som redan finns. */
function tillBildfil(film: Fil, ruta: number, innehall: Uint8Array): Bildfil {
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const id = idUr(`scout/tagning/${film.id}/${ruta}/${sha256}`);
  const path = filsokvag('filmklipp', id, sha256, BILDTYP);
  return {
    ruta, innehall,
    fil: { id, slag: 'filmklipp', store: 'blob', path, sha256, bytes: innehall.byteLength, contentType: BILDTYP, personId: film.personId },
  };
}

/** Raderna först, sedan filerna. En fil som redan är uppe läses om i stället, för lagret skriver aldrig över. */
async function laggUpp({ db, privat, avbryt, framsteg }: Val, dealerId: string, film: Fil, bilder: readonly Bildfil[]): Promise<void> {
  for (let fran = 0; fran < bilder.length; fran += OMGANG) {
    framsteg({ steg: 'sparar', tal: { klara: fran, alla: bilder.length } });
    avbryt.throwIfAborted();
    const omgang = bilder.slice(fran, fran + OMGANG);
    await transaktion(db, async (tx) => {
      await kravDealern(tx, dealerId, film);
      for (const { fil } of omgang) await registreraFil(tx, fil);
    }, { granser: STUDIOGRANSER });
    for (const { fil, innehall } of omgang) {
      const lage = await privat.provaMetadata(fil, avbryt);
      if (lage === 404) await privat.spara(fil, innehall, avbryt);
      else if (lage === 200) await privat.provaInnehall(fil, avbryt);
      else throw new FilFel('lagring');
    }
  }
}

/** Hur filmen är gjord. En person är alltid filmad. */
const metoden = (film: Fil, genererad: boolean): Pick<Tagningsuppgift, 'metod' | 'kvalitet'> => {
  if (film.personId !== null) return { metod: 'filmad-person', kvalitet: null };
  return genererad ? { metod: 'genererad-ankarbild', kvalitet: 'slutlig' } : { metod: 'docka-filmad', kvalitet: null };
};

/** Jobbkoden. Filmläsningen kommer som argument, så att proven av databasen klarar sig utan FFmpeg. */
export const skapaLasTagning = (lasFilmen: typeof lasTagningsfilm = lasTagningsfilm): Jobbkod => async (val) => {
  const { hamtat, db, avbryt, framsteg } = val;
  const jobb = lasTagningsjobb(hamtat.payload);
  if (!jobb) throw new Jobbstopp('underlag');
  const { dealer: dealerId, foljd } = jobb;

  const finns = await lasTagningForFilm(db, jobb.fil);
  // En film är en tagning, hos en dealer. Bilderna och snittet sparades med den.
  if (finns && finns.dealerId !== dealerId) throw new Jobbstopp('underlag');
  if (finns) return { lage: 'klart' };

  const film = await kravFilm(val, jobb.fil);
  framsteg({ steg: 'hamtar', tal: {} });
  const plats = await hamtaFilmen(val, film);
  framsteg({ steg: 'laser', tal: {} });
  const { fakta, snitt, bilder } = await lasFilmen(plats, { foljd }, { mapp: dirname(plats), tid: hamtat.tidsgransS * 1000, avbryt });
  const filer = bilder.map(({ ruta, webp }) => tillBildfil(film, ruta, webp));
  await laggUpp(val, dealerId, film, filer);

  const uppgift: Tagningsuppgift = {
    ...fakta, ...metoden(film, jobb.genererad), kamera: KAMERA, bordsform: MATT.form, kort: jobb.kort ? 'syns' : 'syns-inte',
  };
  const av = hamtat.skapadAv;
  return {
    lage: 'klart',
    las: (tx) => kravDealern(tx, dealerId, film),
    async spara(tx) {
      const { id: tagningId, utfall } = await sparaTagning(tx, { dealerId, bestallningId: null, original: film.id, bearbetad: null, uppgift, av });
      // Någon hann före med samma film, och då är bilderna och snittet redan sparade.
      if (utfall === 'fanns') return;
      const pekare = filer.map(({ ruta, fil }) => ({ ruta, filId: fil.id }));
      for (let fran = 0; fran < pekare.length; fran += PEKARE) {
        await sparaStillbilder(tx, { tagningId, bilder: pekare.slice(fran, fran + PEKARE) });
      }
      if (snitt) await sparaSnitt(tx, { tagningId, version: 1, snitt, av });
    },
  };
};
