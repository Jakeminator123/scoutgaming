// Filerna i frågan om en docka. Varje nej är samma saknas, så svaret säger aldrig om en fil finns eller vems den är.
import type { Tx } from '@scout/grund-databas';
import { type Fil, FilFel } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { lasJobb } from '@scout/grund-jobb';
import { lasDockor, lasFilensDealrar } from '@scout/innehall-dockor/lagring';
import { lasFilensPersonlage, taFillas } from '@scout/innehall-personer/lagring';

/** Det som jobbet tvatta-bild läser. En film eller ett dokument av personen är ingen bild. */
const BILDTYPER: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];

/** Jobbets mål. Det säger vilken dealer filen är inlämnad till, också innan dockan har en version. */
export const dockmal = (dealerId: string, filId: string): string => `dealer/${dealerId}/fil/${filId}`;

/**
 * Låser dockan och bilderna till transaktionens slut och ger dockans fil. Var och en ska ha sitt slag, ligga i det privata lagret,
 * inte vara begärd bort och bära precis den person som frågan säger. Dockan får varken höra till eller vara inlämnad till en annan
 * dealer än dealerId. Den som anropar har redan personens och dealerns lås, och tar kontots efteråt.
 */
export async function kravDockfiler(
  tx: Tx, val: { dealerId: string; filId: string; personId: string | null; bilder: readonly string[] },
): Promise<Fil> {
  const { dealerId: egenDealer, filId, personId, bilder } = val;
  // Två frågor om samma fil men var sin dealer har olika dealerlås, och filens rad låses bara delat. Filens lås ställer dem i kö,
  // och allt nedanför läses efter väntan: då syns den andras dealer och jobb. Taget före raden, av skälen vid taFillas.
  await taFillas(tx, filId);
  const [docka, ...bilderna] = await lasFilerForPekare(tx, [
    { id: filId, slag: 'dockor' }, ...bilder.map((id) => ({ id, slag: 'personer' as const })),
  ]);
  const egen = (fil: Fil): boolean => fil.store === 'blob' && fil.personId === personId;
  if (!docka || ![docka, ...bilderna].every(egen) || !bilderna.every(({ contentType }) => BILDTYPER.includes(contentType))) {
    throw new FilFel('saknas');
  }
  // En fil kan vara någons också utan märke, genom underlaget eller dealern.
  if (personId === null && (await lasFilensPersonlage(tx, filId)) !== null) throw new FilFel('saknas');
  if ((await lasFilensDealrar(tx, filId)).some((id) => id !== egenDealer)) throw new FilFel('saknas');
  // En docka som inte har någon version syns bara på jobbet.
  for (const { id: dealerId } of await lasDockor(tx)) {
    if (dealerId !== egenDealer && (await lasJobb(tx, { typ: 'ta-emot-docka', mal: dockmal(dealerId, filId) })).length > 0) throw new FilFel('saknas');
  }
  return docka;
}
