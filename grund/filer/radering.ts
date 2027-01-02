// Raderingen i registret, i tre steg: begäran sparas, lager.taBort tar filen, och raden markeras. Varje steg går att göra om,
// och inget av dem väntar på leverantören inne i en transaktion.
import type { Las, Tx } from '@scout/grund-databas';
import { FilFel } from './fel.ts';
import type { Slag } from './format.ts';
import { type Filrad, KOLUMNER, kravId, tillFil, UUID } from './register.ts';
import { sistaTillstand } from './tillstand.ts';
import type { Fil } from './typer.ts';

/** vantarTill är när sökvägens tillstånd går ut. Före den tiden kan filen läggas upp igen. */
export type Raderingsrad = Fil & { begard: Date; vantarTill: Date | null };
/** En låst version av en scen. */
type Scenversion = { readonly sceneId: string; readonly sceneVersion: number };
/** En uppladdning som aldrig fick en rad i registret. */
export type Foraldralos = { tillstandId: string; path: string; slag: Slag; personId: string | null; gickUt: Date };

function kravSkriv(tx: Tx): void {
  if (tx.lage !== 'skriv') throw new FilFel('ogiltigt');
}

/** Högsta heltalet i databasens kolumn. Ett större hade fällt hela transaktionen i frågan. */
const STORSTA_VERSION = 2_147_483_647;
function kravVersioner(versioner: readonly Scenversion[]): void {
  const duger = versioner.every(
    ({ sceneId, sceneVersion }) => UUID.test(sceneId) && Number.isInteger(sceneVersion) && sceneVersion >= 1 && sceneVersion <= STORSTA_VERSION,
  );
  if (!duger) throw new FilFel('ogiltigt');
}

/**
 * Går inte att ångra. Prövar bara om filen används, aldrig vems den är: den som anropar prövar kontots rätt till varje fil
 * först. Körs som rollen studio och sist i transaktionen. En okänd fil ger saknas, en fil i repot ogiltigt, och en fil som
 * någon låst scen pekar på ger anvands, också när den är underlag någonstans. Nekas en fil får ingen fil i anropet en tid.
 * En redan begärd fil ändras inte.
 *
 * `friaVersioner` är låsta scenversioner som får mista filen. Här prövas inte att de är fria: den som anropar har i samma
 * transaktion läst med `lasAnvandning` att inget spel och inget bord har dem, och att inget bolag kan välja dem. En enda låst
 * version utanför listan räcker för anvands. Utan listan nekar varje låst version.
 */
export async function begarRadering(
  tx: Tx,
  { ids, friaVersioner = [] }: { ids: readonly string[]; friaVersioner?: readonly Scenversion[] },
): Promise<void> {
  kravSkriv(tx);
  for (const id of ids) kravId(id);
  kravVersioner(friaVersioner);
  if (ids.length === 0) return;
  const unika = [...new Set(ids)];

  // 1. Lås. Den som redan håller en rad för en ny pekare blir klar först, och den som kommer sedan får vänta.
  const { rows } = await tx.query<{ store: Fil['store'] }>(
    'SELECT store FROM studio.assets WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    [unika],
  );
  if (rows.length !== unika.length) throw new FilFel('saknas');
  if (rows.some(({ store }) => store === 'repo')) throw new FilFel('ogiltigt');

  // 2. Sök, i en egen fråga: bara den ser det som sparades medan låset väntade. Aldrig i studio.scene_files: den döljer en
  // fil som är underlag någonstans, även när en låst scen pekar på den.
  const { rows: anvanda } = await tx.query(
    `SELECT 1 FROM studio.locked_scene_assets l
     WHERE l.asset_id = ANY($1::uuid[]) AND NOT EXISTS (
       SELECT FROM unnest($2::uuid[], $3::integer[]) AS fri (scene_id, version)
       WHERE fri.scene_id = l.scene_id AND fri.version = l.scene_version
     ) LIMIT 1`,
    [unika, friaVersioner.map(({ sceneId }) => sceneId), friaVersioner.map(({ sceneVersion }) => sceneVersion)],
  );
  if (anvanda.length > 0) throw new FilFel('anvands');

  // 3. Sätt tiden.
  await tx.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = ANY($1::uuid[]) AND delete_requested_at IS NULL', [
    unika,
  ]);
}

/**
 * Begär bort allt som hör till en person: underlaget, samtyckets dokument och dealrarnas filer, också de publika och de som en
 * låst scen pekar på. Går inte att ångra. Körs som rollen dealerworker, efter personens och dealrarnas lås. Personen ska vara
 * erasing, annars ogiltigt: då kommer ingen ny fil till, så listan är hel. Svaret är antalet filer som inte var begärda förut.
 * En person utan filer ger 0 vilket läge den än har, eftersom vyn då saknar rad.
 */
export async function begarPersonensRadering(tx: Tx, { personId }: { personId: string }): Promise<number> {
  kravSkriv(tx);
  kravId(personId);
  const { rows: filer } = await tx.query<{ id: string; lage: string }>(
    'SELECT asset_id AS id, person_status AS lage FROM studio.person_files WHERE person_id = $1',
    [personId],
  );
  if (filer.some(({ lage }) => lage !== 'erasing')) throw new FilFel('ogiltigt');
  const ids = filer.map(({ id }) => id);
  await tx.query('SELECT 1 FROM studio.assets WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
  const { rows: nya } = await tx.query(
    'UPDATE studio.assets SET delete_requested_at = now() WHERE id = ANY($1::uuid[]) AND delete_requested_at IS NULL RETURNING id',
    [ids],
  );
  return nya.length;
}

/**
 * Märker dealrarnas privata filer med personen, i samma transaktion som dealrarna får den och efter dem. Körs som rollen
 * studio. En fil med ett märke ändras inte, en publik fil kan inte bära något, och en fil som för de här dealrarna bara är en
 * scens stillbild lämnas omärkt. Hör en fil också till en annan persons dealer kommer nejet ur databasen, ibland först vid
 * commit (file_person_follows_dealer). Prövar inte att dealrarna har personen: det gör samma regel. Svaret är antalet märkta.
 */
export async function markeraDealerfiler(
  tx: Tx,
  { dealerIds, personId }: { dealerIds: readonly string[]; personId: string },
): Promise<number> {
  kravSkriv(tx);
  for (const id of [...dealerIds, personId]) kravId(id);
  const { rows: filer } = await tx.query<{ id: string }>(
    `SELECT id FROM studio.assets
     WHERE store = 'blob' AND person_id IS NULL
       AND id IN (SELECT asset_id FROM studio.dealer_files WHERE dealer_id = ANY($1::uuid[]) AND part <> 'still')
     ORDER BY id FOR UPDATE`,
    [dealerIds],
  );
  const { rows: nya } = await tx.query(
    'UPDATE studio.assets SET person_id = $2 WHERE id = ANY($1::uuid[]) AND person_id IS NULL RETURNING id',
    [filer.map(({ id }) => id), personId],
  );
  return nya.length;
}

/**
 * Begärda men inte borta, äldst först. personId begränsar till allt som hör till personen, också dealerns publika filer. En tom
 * lista säger att inget begärt är kvar, inte att allt är begärt: det gör begarPersonensRadering först.
 */
export async function kvarAttRadera(db: Las, { personId }: { personId?: string } = {}): Promise<readonly Raderingsrad[]> {
  if (personId !== undefined) kravId(personId);
  const { rows } = await db.query<Filrad & { begard: Date; vantar_till: Date | null }>(
    `SELECT ${KOLUMNER}, delete_requested_at AS begard,
       (SELECT max(p.expires_at) FROM studio.upload_permits p WHERE p.path = a.path) AS vantar_till
     FROM studio.assets a
     WHERE delete_requested_at IS NOT NULL AND deleted_at IS NULL
       AND ($1::uuid IS NULL OR id IN (SELECT asset_id FROM studio.person_files WHERE person_id = $1))
     ORDER BY delete_requested_at, id`,
    [personId ?? null],
  );
  return rows.map(({ begard, vantar_till, ...rad }) => ({ ...tillFil(rad), begard, vantarTill: vantar_till }));
}

/**
 * Efter lager.taBort. false: raden var redan markerad. En fil som ingen har begärt bort ger ogiltigt. Gäller tillståndet än
 * ger det anvands, eftersom filen då kan läggas upp igen. Den som anropar tar då om båda stegen senare.
 */
export async function markeraRaderad(tx: Tx, id: string, nu: Date): Promise<boolean> {
  kravSkriv(tx);
  kravId(id);
  const { rows } = await tx.query<{ path: string; begard: boolean; borta: boolean }>(
    'SELECT path, delete_requested_at IS NOT NULL AS begard, deleted_at IS NOT NULL AS borta FROM studio.assets WHERE id = $1 FOR UPDATE',
    [id],
  );
  const [rad] = rows;
  if (!rad) throw new FilFel('saknas');
  if (rad.borta) return false;
  if (!rad.begard) throw new FilFel('ogiltigt');
  const sista = await sistaTillstand(tx, rad.path);
  if (sista && sista.getTime() > nu.getTime()) throw new FilFel('anvands');
  await tx.query('UPDATE studio.assets SET deleted_at = $2 WHERE id = $1', [id, nu]);
  return true;
}

/** När personens sista tillstånd går ut, använda och utgångna medräknade. Först därefter kan ingen ny fil komma upp. */
export async function sistaTillstandForPerson(db: Las, personId: string): Promise<Date | null> {
  kravId(personId);
  const { rows } = await db.query<{ sista: Date | null }>(
    'SELECT max(expires_at) AS sista FROM studio.upload_permits WHERE person_id = $1',
    [personId],
  );
  return rows[0]?.sista ?? null;
}

/** Tillstånd som gick ut före `fore` och saknar rad i registret, äldst först. En fil med rad räknas aldrig hit. */
export async function foraldralosa(db: Las, { fore }: { fore: Date }): Promise<readonly Foraldralos[]> {
  const { rows } = await db.query<{ id: string; path: string; kind: Slag; person_id: string | null; expires_at: Date }>(
    `SELECT id, path, kind, person_id, expires_at FROM studio.upload_permits p
     WHERE expires_at < $1 AND NOT EXISTS (SELECT FROM studio.assets a WHERE a.id = p.id)
     ORDER BY expires_at, id`,
    [fore],
  );
  return rows.map(({ id, path, kind, person_id, expires_at }) => ({
    tillstandId: id,
    path,
    slag: kind,
    personId: person_id,
    gickUt: expires_at,
  }));
}

/**
 * Ger en föräldralös fil en rad som är begärd bort från början. Sedan går den samma väg som andra, och ett sent slutanrop får
 * saknas. false: filen har redan en rad, och den ändras inte. Ett okänt tillstånd ger saknas, och ett som gäller ger anvands.
 */
export async function skrivGravsten(tx: Tx, { tillstandId, nu }: { tillstandId: string; nu: Date }): Promise<boolean> {
  kravSkriv(tx);
  kravId(tillstandId);
  const { rows } = await tx.query<{ expires_at: Date }>('SELECT expires_at FROM studio.upload_permits WHERE id = $1', [tillstandId]);
  if (!rows[0]) throw new FilFel('saknas');
  if (rows[0].expires_at.getTime() > nu.getTime()) throw new FilFel('anvands');
  // Registrerar ett slutanrop samma fil just nu väntar satsen tills den raden är sparad eller borta.
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.assets (${KOLUMNER}, delete_requested_at)
     SELECT id, kind, 'blob', path, sha256, bytes, content_type, person_id, $2 FROM studio.upload_permits WHERE id = $1
     ON CONFLICT DO NOTHING RETURNING id`,
    [tillstandId, nu],
  );
  return nya.length > 0;
}
