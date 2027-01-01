// Gör om de två lätta filerna för en version, till exempel när en gräns har ändrats. En sparad version ändras aldrig, så svaret är
// en ny version ur samma källa och med samma mått. Blev filerna desamma ges versionen som redan finns.
import { arForTung } from '@scout/innehall-dockor/latt';
import { lasDockkalla } from '@scout/innehall-dockor/lagring';
import { lattaVarianter as gorLatta } from '@scout/innehall-dockor/ta-emot';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { kravDealer, medVersion, sparaDocka } from './dockversion.ts';
import { idUr, lasInnehall, lasPost, medStopp } from './filer.ts';

export const lattaVarianter: Jobbkod = (val) => medStopp(async (): Promise<Resultat> => {
  const { hamtat, db, avbryt, framsteg } = val;
  const dealerId = idUr(hamtat, 'dealer');
  const { version } = hamtat.payload;
  if (typeof version !== 'number') throw new Jobbstopp('okant');
  await kravDealer(val, dealerId);

  const docka = await lasDockkalla(db, { dealerId, version });
  if (docka === null) throw new Jobbstopp('underlag');
  const innehall = await lasInnehall(val, await lasPost(val, docka.kalla, 'dockor'));
  let latta: Awaited<ReturnType<typeof gorLatta>>;
  try {
    latta = await gorLatta(innehall);
  } catch (fel) {
    // Allt räknas i minnet, så ett fel här gäller filen. Svaren är desamma som när dockan togs emot.
    framsteg({ steg: arForTung(fel) ? 'for-tung' : 'olaslig', tal: {} });
    return { lage: 'klart' };
  }
  avbryt.throwIfAborted();
  const dator = await sparaDocka(val, dealerId, latta.dator);
  const telefon = latta.telefon === latta.dator ? dator : await sparaDocka(val, dealerId, latta.telefon);
  return medVersion(val, { dealerId, ...docka, dator, telefon }, {});
});
