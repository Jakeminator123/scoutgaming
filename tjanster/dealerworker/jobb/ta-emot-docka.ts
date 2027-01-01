// Tar emot en färdig docka: prövar filen, tar bort personens namn ur den, gör de två lätta filerna, bakar rörelseprovet och sparar
// en version som väntar på granskning. Ett nej om filen är ett svar: jobbet blir klart, och bristen står i dess sista framsteg.
//
// Kontrollen i webbläsaren räknas inte. Allt räknas om här ur filen i lagret.
import type { Databaspool } from '@scout/grund-databas';
import { type Docksvar, type Handprofil, HANDPROFILER } from '@scout/innehall-dockor/format';
import { dockfilForStor } from '@scout/innehall-dockor/kontroll';
import { taEmotDocka as gorFardig } from '@scout/innehall-dockor/ta-emot';
import { lasPersoner } from '@scout/innehall-personer/lagring';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { bakaProvet, kravDealer, medVersion, type OppnaSparkalla, sparaDocka, sparaProvet } from './dockversion.ts';
import { idUr, lasInnehall, lasPost, medStopp } from './filer.ts';
import { urLagret } from './provets-rorelser.ts';

const arProfil = (varde: unknown): varde is Handprofil | null => varde === null || (HANDPROFILER as readonly unknown[]).includes(varde);

/** Namnet att leta efter i filen. Saknas det går jobbet inte vidare: då hade filen sparats otvättad. */
async function lasNamn(db: Databaspool, personId: string | null): Promise<string | null> {
  if (personId === null) return null;
  const namn = (await lasPersoner(db, new Date())).find(({ id }) => id === personId)?.namn;
  if (!namn) throw new Jobbstopp('samtycke');
  return namn;
}

/** Jobbkoden. `oppna` ger rörelsernas spår, och utan argument är det jobbets privata lager. */
export const skapaTaEmotDocka = (oppna: OppnaSparkalla = urLagret): Jobbkod => (val) => medStopp(async (): Promise<Resultat> => {
  const { hamtat, db, avbryt, framsteg } = val;
  const svara = (steg: Docksvar, tal: Record<string, number> = {}): Resultat => {
    framsteg({ steg, tal });
    return { lage: 'klart' };
  };
  const [dealerId, filId] = [idUr(hamtat, 'dealer'), idUr(hamtat, 'fil')];
  const { handprofil = null } = hamtat.payload;
  if (!arProfil(handprofil)) throw new Jobbstopp('okant');
  await kravDealer(val, dealerId);

  const post = await lasPost(val, filId, 'dockor');
  if (dockfilForStor(post.bytes)) return svara('olaslig');
  const svar = await gorFardig({ fil: await lasInnehall(val, post), personensNamn: await lasNamn(db, hamtat.personId), handprofil });
  avbryt.throwIfAborted();
  if (svar.lage === 'nekad') return svara(svar.brist);
  const ogonMun = Number(svar.ogonMun);
  if (svar.lage === 'handstorlek') return svara('handstorlek', { ogonMun, narmast: HANDPROFILER.indexOf(svar.narmast) });

  // Rör sig inte ögonen eller munnen går dockan bara att titta på, och utan prov går den inte att godkänna.
  const bakade = svar.ogonMun ? [] : await bakaProvet(val, svar.bakare, oppna);
  avbryt.throwIfAborted();
  if (bakade === null) return svara('ror-sig-inte');

  const { tvattad, kallhojdMm, rad } = svar;
  const kalla = tvattad === null ? post.id : await sparaDocka(val, dealerId, tvattad);
  const dator = await sparaDocka(val, dealerId, svar.dator);
  const telefon = svar.telefon === svar.dator ? dator : await sparaDocka(val, dealerId, svar.telefon);
  const provet = await sparaProvet(val, dealerId, bakade);
  return medVersion(val, { dealerId, kalla, dator, telefon, kallhojdMm, rad }, provet, { ogonMun, namnBort: Number(svar.namnBort) });
});
