// Gör om de två lätta filerna för en version, till exempel när en gräns har ändrats. En sparad version ändras aldrig, så svaret är
// en ny version ur samma källa och med samma mått. Blev filerna desamma ges versionen som redan finns. Rörelseprovet bakas som när
// dockan togs emot: en ny version behöver ett eget för att gå att godkänna.
import type { Docksvar } from '@scout/innehall-dockor/format';
import { provaDockfil } from '@scout/innehall-dockor/kontroll';
import { arForTung } from '@scout/innehall-dockor/latt';
import { lasDockkalla } from '@scout/innehall-dockor/lagring';
import { lattaVarianter as gorLatta, skapaDockbakare } from '@scout/innehall-dockor/ta-emot';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { bakaProvet, kravDealer, medVersion, type OppnaSparkalla, sparaDocka, sparaProvet } from './dockversion.ts';
import { idUr, lasInnehall, lasPost, medStopp } from './filer.ts';
import { oppnaSparkalla } from './sparkalla.ts';

/** Jobbkoden. `oppna` ger rörelsernas spår, som i baka-rorelser. */
export const skapaLattaVarianter = (oppna: OppnaSparkalla = oppnaSparkalla): Jobbkod => (val) => medStopp(async (): Promise<Resultat> => {
  const { hamtat, db, avbryt, framsteg } = val;
  // Ett nej om filen är ett svar, och svaren är desamma som när dockan togs emot.
  const nej = (steg: Docksvar): Resultat => {
    framsteg({ steg, tal: {} });
    return { lage: 'klart' };
  };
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
    // Allt räknas i minnet, så ett fel här gäller filen.
    return nej(arForTung(fel) ? 'for-tung' : 'olaslig');
  }
  avbryt.throwIfAborted();
  const prov = provaDockfil(innehall);
  const rorSig = prov.lage === 'mottagen' && !prov.brister.includes('ogon-mun');
  const { hand_profile: namn, hand_profile_version: profilens } = docka.rad;
  const bakare = rorSig ? await skapaDockbakare(innehall, { namn, version: profilens }).catch(() => null) : null;
  const bakade = !rorSig ? [] : bakare && (await bakaProvet(val, bakare, oppna));
  avbryt.throwIfAborted();
  if (bakade === null) return nej('ror-sig-inte');

  const dator = await sparaDocka(val, dealerId, latta.dator);
  const telefon = latta.telefon === latta.dator ? dator : await sparaDocka(val, dealerId, latta.telefon);
  const provet = await sparaProvet(val, dealerId, bakade);
  return medVersion(val, { dealerId, ...docka, dator, telefon }, provet, {});
});
