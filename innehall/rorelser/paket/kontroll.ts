// Prövar att filmerna, spåret och ställningarna i ett inläst paket hör ihop. Första felet stoppar, med ett Paketfel.
//
// Varje uppgift för sig, som tecknen i ett namn och var en del är kapad, har redan prövats i las.ts. Filerna öppnas en i
// taget, och bilderna i dem läses bara för avtryckets skull. Felen säger aldrig ett id, ett filnamn eller ett namn på en
// ställning.
import { delningsbrister, kallhand } from './delning.ts';
import type { Kvitto } from './format.ts';
import { filavtryck, Paketfel, type Paket, type Paketfilm } from './las.ts';
import { Filmfel, lasFilmhuvud, type Filmhuvud } from './mp4.ts';
import { tolkaFilm } from './tolka.ts';

/** Paketets egna antal. Ett antal som ingen lista i manifestet heter som stoppar inte. */
function provaAntalen({ antal, langder, poster }: Paket): void {
  for (const [nyckel, uppgivet] of Object.entries(antal)) {
    const langd = Object.hasOwn(langder, nyckel) ? langder[nyckel] : uppgivet;
    if (langd !== uppgivet) throw new Paketfel(`Manifestet säger att en lista har ${uppgivet} poster, men den har ${langd}.`);
  }
  if (poster.raknat !== poster.uppgivet) throw new Paketfel(`Spåret ska ha ${poster.uppgivet} poster men har ${poster.raknat}.`);
}

/** Filmens bilder enligt underlaget. */
function provaBilderna(film: Paketfilm, { spar, poser }: Paket): void {
  if (!film.bilder.every((bild) => spar.has(bild))) throw new Paketfel('en bild saknas i spåret.', film);
  const forsta = poser.get(film.fran)?.bild;
  const sista = poser.get(film.till)?.bild;
  if (film.bilder[0] !== forsta || film.franId !== forsta) throw new Paketfel('den börjar inte i sin ställning.', film);
  if (film.bilder.at(-1) !== sista || film.tillId !== sista) throw new Paketfel('den slutar inte i sin ställning.', film);
}

/**
 * Manifestets egna uppgifter om en film mot det som tolka.ts härleder. Varje uppgift som finns ska vara densamma. En film som
 * vi inte tolkar har inget att jämföra med, och räknas som otolkad. Varianten prövas på alla filmer, för listan har inget fält
 * för den: annars hade en variant tyst kunnat ta originalets plats.
 */
function provaUppgifterna({ filmer, poser }: Paket): void {
  for (const film of filmer) {
    const { variant = 'original', ...sagt } = film.uppgifter;
    if (variant !== 'original') throw new Paketfel('den är en variant, och listan tar inte emot varianter ännu.', film);
    const tolkad = tolkaFilm(film, poser);
    if (!tolkad) continue;
    const harlett: Readonly<Record<string, unknown>> = { ...tolkad.mal, handling: tolkad.handling };
    for (const [falt, varde] of Object.entries(sagt)) {
      if (varde !== harlett[falt]) throw new Paketfel(`fältet ${falt} i manifestet säger inte samma sak som filmens id och ställningar.`, film);
    }
  }
}

/** Handen som varje delning tar kortet från: manifestets uppgift mot id:t, när den finns, och sedan regeln i delning.ts. */
function provaDelningarna({ filmer, poser }: Paket): void {
  const tolkade = filmer.map((film) => ({ film, ...tolkaFilm(film, poser) }));
  for (const { film, ...vad } of tolkade) {
    const ur = kallhand(vad);
    if (film.franHand === undefined || film.franHand === ur) continue;
    throw new Paketfel(ur === undefined ? 'manifestet säger en hand att ta kortet från, men filmen är ingen delning.' : 'manifestet och filmens id säger inte samma hand att ta kortet från.', film);
  }
  const [forst] = delningsbrister(tolkade);
  if (forst) throw new Paketfel(forst.brist, forst.film.film);
}

/** Vad som är fel med filmens lådor mot manifestet. */
function lasBrist(huvud: Filmhuvud, { rutor }: Paketfilm, { bild, bilderPerSekund }: Paket): string | null {
  if (huvud.spar !== 1) return `den ska bara ha ett bildspår men har ${huvud.spar} spår.`;
  if (huvud.bredd !== bild.bredd || huvud.hojd !== bild.hojd) return `den är ${huvud.bredd} × ${huvud.hojd}, men manifestet säger ${bild.bredd} × ${bild.hojd}.`;
  if (huvud.stss) return 'varje ruta ska vara en nyckelruta, men filen räknar upp vilka som är det.';
  if (huvud.ctts) return 'rutorna visas i en annan ordning än de ligger.';
  if (huvud.redigering.length > 1 || huvud.redigering.some((start) => start !== 0)) return 'den spelas inte från sin första ruta.';
  const tider = huvud.stts.reduce((summa, [antal]) => summa + antal, 0);
  if (huvud.bilder !== rutor || tider !== rutor) return `den har ${huvud.bilder} bilder och ${tider} tider, men manifestet säger ${rutor} rutor.`;
  if (huvud.stts.some(([, steg]) => steg * bilderPerSekund !== huvud.tidsskala)) return `den har inte ${bilderPerSekund} bilder per sekund.`;
  return null;
}

/** Filmens fil mot manifestet. Ger huvudet, så att filmerna går att jämföra med varandra. */
async function provaFilen(film: Paketfilm, paket: Paket): Promise<Filmhuvud> {
  try {
    if ((await filavtryck(film.sokvag)) !== film.sha256) throw new Paketfel('filen har ett annat avtryck än manifestet säger.', film);
    const huvud = await lasFilmhuvud(film.sokvag);
    const brist = lasBrist(huvud, film, paket);
    if (brist) throw new Paketfel(brist, film);
    return huvud;
  } catch (fel) {
    if (fel instanceof Filmfel) throw new Paketfel(`${fel.message}.`, film);
    // Filsystemets fel bär sökvägen, och ett fel från filavtryck säger inte vilken film det gäller.
    if ((fel instanceof Paketfel && !fel.film) || (fel instanceof Error && 'code' in fel)) throw new Paketfel('filen går inte att läsa.', film);
    throw fel;
  }
}

/** Prövar hela paketet, en film i taget. Ger kodningen och färgmärkningen, som är lika i alla filmer. */
export async function provaPaket(paket: Paket): Promise<Pick<Kvitto, 'kodning' | 'farg'>> {
  provaAntalen(paket);
  for (const film of paket.filmer) provaBilderna(film, paket);
  provaUppgifterna(paket);
  provaDelningarna(paket);
  let forst: Filmhuvud | undefined;
  for (const film of paket.filmer) {
    const huvud = await provaFilen(film, paket);
    forst ??= huvud;
    if (huvud.colr !== forst.colr) throw new Paketfel('den har en annan färgmärkning än paketets första film.', film);
    if (huvud.avcC !== forst.avcC) throw new Paketfel('den är kodad på ett annat sätt än paketets första film.', film);
  }
  if (!forst) throw new Paketfel('Paketet har inga filmer.');
  return { kodning: { profil: forst.profil, niva: forst.niva }, farg: forst.farg };
}
