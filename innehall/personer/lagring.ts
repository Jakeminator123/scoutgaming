// Personen i databasen: låsen, listan, samtycket, beviset, raderingen och knytningen. Bara för servern.
//
// Rollen studio kör allt utom korRadering och sparaUnderlag, som är dealerworkerns. kravPerson, dealerbevis och arSamtyckesbevis
// kör båda. Ingen funktion prövar kontot: det gör rutten, och den skriver också journalen. Varje fråga går genom fraga, så att
// ett fel aldrig bär ett namn.
//
// Det är samma lås som spärrarna i grund/databas/schema/062-person.sql tar, så kod och spärrar väntar på varandra. Den som
// sparar något om personen eller dealern tar låset delat. Den som ändrar det som de andra räknar med tar det ensamt.
// Ordningen är bolag, person, dealer, fil och sist raderna. Den håller anroparen själv, annars kan två vänta på varandra.
import { innehallshash, Lagringsfel, type Las, type Rad, SakertFel, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { begarPersonensRadering, markeraDealerfiler } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { begarAvbrott, type Jobb, koa, lasJobb, raknaKvarHosLeverantor } from '@scout/grund-jobb';
import { type Personbevis, utfardaPersonbevis } from '@scout/grund-jobb/utfarda';
import { PersonFel } from './fel.ts';
import type { Kortlage, Leverantorslage, Personkort, Personlage, Raderingsfoljd, Raderingslage, Raderingsspel, Samtycke } from './format.ts';
import { arSamtycke, arSatt, arTextversion, RADERAD_DEALER, renatNamn } from './kontroll.ts';
import { UTKAST } from './samtyckestext.ts';

export type { Raderingsfoljd, Raderingslage, Raderingsspel } from './format.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Klass 9 är en fil, klass 10 en person och klass 11 en dealer. */
async function taLas(tx: Tx, klass: 9 | 10 | 11, id: string, lage: 'ensamt' | 'delat'): Promise<void> {
  // En läsande transaktion är en ögonblicksbild. Efter väntan hade den ändå visat det som gällde före.
  if (tx.lage !== 'skriv') throw new Lagringsfel('ogiltig_transaktion');
  if (!UUID.test(id)) throw new SakertFel('ogiltigt', 422);
  // Hashen räknas på texten, och databasen skriver ett uuid i gemener. Versaler hade gett ett annat lås.
  await tx.query(`SELECT pg_advisory_xact_lock${lage === 'delat' ? '_shared' : ''}(${klass}, hashtext($1))`, [id.toLowerCase()]);
}

/**
 * Personens lås, till transaktionens slut. Tas efter bolagets och före dealerns. Läs personen i en egen fråga efteråt.
 * En läsande transaktion ger felet ogiltig_transaktion, och ett id som inte är ett uuid ger ogiltigt.
 */
export async function taPersonlas(tx: Tx, personId: string, lage: 'ensamt' | 'delat'): Promise<void> {
  await taLas(tx, 10, personId, lage);
}

/** Dealerns lås. Som `taPersonlas`, men efter bolagets och personens. */
export async function taDealerlas(tx: Tx, dealerId: string, lage: 'ensamt' | 'delat'): Promise<void> {
  await taLas(tx, 11, dealerId, lage);
}

/**
 * Filens lås, för den som först läser vem filen hör till och sedan lämnar in den till en dealer. Alltid ensamt, som i spärrarna.
 *
 * Tas efter personens och dealerns, och före filens rad (`lasFilerForPekare`). Knytningen tar det i samma ordning: spärren på
 * dealern tar låset, och sedan låser `markeraDealerfiler` raden ensamt. Med raden först hade de två väntat på varandra. De som
 * sparar en version eller ett underlag håller raden delat när spärren tar låset. Det går ihop med att läsa raden delat här.
 * Ta bara en fil per transaktion: spärrarna tar flera i nummerordning, och den håller inte den här.
 */
export async function taFillas(tx: Tx, filId: string): Promise<void> {
  await taLas(tx, 9, filId, 'ensamt');
}

// Det som alla funktioner delar -----------------------------------------------------------------------------------------

/** Drivrutinens eget fel bär hela raden, också namnet. Det byts mot ett utan värden. */
async function utanVarden<T>(arbete: Promise<T>): Promise<T> {
  try {
    return await arbete;
  } catch (fel) {
    throw fel instanceof SakertFel ? fel : saktDatabasfel(fel);
  }
}
const fraga = async <R extends Rad>(db: Las, sql: string, varden: readonly unknown[]): Promise<R[]> =>
  (await utanVarden(db.query<R>(sql, varden))).rows;

/** Id:t i gemener, eftersom kön och filerna inte godtar något annat. Prövas före frågan. */
function kravId(id: unknown, falt: string): string {
  if (typeof id !== 'string' || !UUID.test(id)) throw new PersonFel('felformad', { falt });
  return id.toLowerCase();
}
/** Sorterade och utan dubbletter: låsen tas i id-ordning. */
const kravIdn = (idn: readonly string[], falt: string): string[] => [...new Set(idn.map((id) => kravId(id, falt)))].sort();

async function lasPerson(db: Las, personId: string): Promise<{ label: string; status: Personlage }> {
  const [person] = await fraga<{ label: string; status: Personlage }>(db, 'SELECT label, status FROM studio.persons WHERE id = $1', [personId]);
  if (!person) throw new PersonFel('saknas');
  return person;
}
/** Kräver personens lås. Annars kan raderingen börja efter svaret. */
async function kravAktiv(tx: Tx, personId: string): Promise<{ label: string }> {
  const person = await lasPerson(tx, personId);
  if (person.status !== 'active') throw new PersonFel(person.status === 'erasing' ? 'person_raderas' : 'raderad');
  return person;
}

/**
 * Varje ja som är lämnat före $1 och inte är återkallat. Det räknas bara när galler är sant: då är det inte till ett utkast av
 * texten ($2), och bevisfilen finns och är inte på väg bort. Både kravPerson och listan läser härifrån, så att de aldrig säger olika.
 */
const LAMNADE = `SELECT c.person_id, c.scope, starts_with(c.text_version, $2) AS utkast,
    a.id IS NOT NULL AND NOT starts_with(c.text_version, $2) AS galler
  FROM studio.person_consents c LEFT JOIN studio.assets a ON a.id = c.document_asset_id AND a.delete_requested_at IS NULL
  WHERE c.withdrawn_at IS NULL AND c.given_at <= $1`;

async function kravSamtycke(tx: Tx, personId: string, kravs: readonly Samtycke[], nu: Date): Promise<void> {
  const galler = await fraga<{ scope: string }>(
    tx,
    `SELECT ja.scope FROM (${LAMNADE}) ja WHERE ja.person_id = $3 AND ja.galler`,
    [nu, UTKAST, personId],
  );
  if (!kravs.every((samtycke) => galler.some(({ scope }) => scope === samtycke))) throw new PersonFel('samtycke_saknas');
}

// Läsningen -------------------------------------------------------------------------------------------------------------

/** bevis är null när inget ja till att bygga och visa är lämnat. */
function kortlage(status: Personlage, bevis: boolean | null): Kortlage {
  if (status !== 'active') return status === 'erasing' ? 'raderas' : 'raderad';
  if (bevis === null) return 'samtycke-saknas';
  return bevis ? 'klar' : 'bevis-saknas';
}
/** leverantor är null när inget ja till leverantören är lämnat. Ensamt räcker det aldrig: kravPerson kräver båda. */
function leverantorslage(lage: Kortlage, leverantor: boolean | null): Leverantorslage {
  if (lage === 'raderas' || lage === 'raderad' || leverantor === null) return 'inte-lamnat';
  return lage === 'klar' && leverantor ? 'galler' : 'raknas-inte';
}

/** Alla personer, den nyaste först, också de raderade. Namnen är bara för Scouts egen sida: skriv dem aldrig i en logg. */
export async function lasPersoner(db: Las, nu: Date): Promise<Personkort[]> {
  const rader = await fraga<{ id: string; label: string; status: Personlage; bevis: boolean | null; leverantor: boolean | null }>(
    db,
    `SELECT p.id, p.label, p.status,
       (SELECT bool_or(ja.galler) FROM (${LAMNADE}) ja WHERE ja.person_id = p.id AND ja.scope = 'bygga-och-visa' AND NOT ja.utkast) AS bevis,
       (SELECT bool_or(ja.galler) FROM (${LAMNADE}) ja WHERE ja.person_id = p.id AND ja.scope = 'leverantor') AS leverantor
     FROM studio.persons p ORDER BY p.created_at DESC, p.id`,
    [nu, UTKAST],
  );
  return rader.map(({ id, label, status, bevis, leverantor }) => {
    const lage = kortlage(status, bevis);
    return { id, namn: status === 'erased' ? null : label, lage, leverantor: leverantorslage(lage, leverantor) };
  });
}

/**
 * Läget för den person som filen hör till, genom märket, underlaget, beviset eller dealern. null när filen inte hör till någon,
 * och också när den inte finns: pröva filen för sig. En fil hör till högst en person (file_has_one_person).
 */
export async function lasFilensPersonlage(db: Las, filId: string): Promise<Personlage | null> {
  const id = kravId(filId, 'filId');
  const [rad] = await fraga<{ lage: Personlage }>(db, 'SELECT person_status AS lage FROM studio.person_files WHERE asset_id = $1', [id]);
  return rad?.lage ?? null;
}

/**
 * Sant när filen är beviset för någons ja, vems det än är: också ett ja som är återkallat eller gäller ett utkast, och en fil som
 * är begärd bort men inte borta. Falskt för allt annat, också en raderad fil och en som inte finns. Kastar när det inte går att
 * svara, så att den som frågar nekar. Falskt betyder aldrig att filen får skickas. Håll personens lås först.
 */
export async function arSamtyckesbevis(tx: Tx, filId: string): Promise<boolean> {
  const id = kravId(filId, 'filId');
  // En ögonblicksbild kan missa ett ja som just sparades, och då hade svaret blivit falskt.
  if (tx.lage !== 'skriv') throw new Lagringsfel('ogiltig_transaktion');
  const [rad] = await fraga<{ bevis: boolean }>(
    tx,
    `SELECT EXISTS (
       SELECT FROM studio.person_consents c JOIN studio.assets a ON a.id = c.document_asset_id
       WHERE c.document_asset_id = $1 AND a.deleted_at IS NULL
     ) AS bevis`,
    [id],
  );
  if (!rad) throw new Lagringsfel('otillganglig');
  return rad.bevis;
}

// Personen och samtycket ------------------------------------------------------------------------------------------------

/**
 * Samma id och namn en gång till ger samma person. Är id:t taget av någon med ett annat namn blir det annan_person. Slug görs
 * av id:t, aldrig av namnet: den står kvar efter raderingen.
 */
export async function skapaPerson(
  tx: Tx,
  val: { id: string; namn: string; kontoId: string; nu: Date },
): Promise<{ id: string; ny: boolean }> {
  const id = kravId(val.id, 'id');
  const kontoId = kravId(val.kontoId, 'kontoId');
  const namn = renatNamn(val.namn);
  if (namn === null) throw new PersonFel('felformad', { falt: 'namn' });
  await taPersonlas(tx, id, 'delat');
  // Skriver någon annan samma person just nu väntar satsen tills den raden är sparad eller borta. Ingen kolumn pekas ut: slug
  // görs av id:t och är också unik, och med bara (id) kan det andra trycket krocka på den i stället och bli ett fel.
  const nya = await fraga(
    tx,
    `INSERT INTO studio.persons (id, slug, label, created_by, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING RETURNING id`,
    [id, `person-${id}`, namn, kontoId, val.nu],
  );
  if (nya.length > 0) return { id, ny: true };
  if ((await kravAktiv(tx, id)).label !== namn) throw new PersonFel('annan_person');
  return { id, ny: false };
}

/**
 * Sparar ett ja. Utan bevisfil sparas det, men det gäller inte förrän ett nytt ja lämnas med filen. Ett ja till ett utkast av
 * texten sparas också, men gäller aldrig. leverantor kräver att bygga-och-visa redan gäller. Bevisfilen är av slaget personer
 * och bär personens märke, och är därför privat (assets_person_private). Samma ja en gång till ger samma rad, och då är ny
 * falskt: bara ett nytt ja får en rad i journalen.
 */
export async function lamnaSamtycke(
  tx: Tx,
  val: { personId: string; samtycke: Samtycke; textversion: string; satt: string; bevisFilId: string | null; kontoId: string; nu: Date },
): Promise<{ samtyckeId: string; ny: boolean }> {
  const { samtycke, textversion, satt, nu } = val;
  const personId = kravId(val.personId, 'personId');
  const kontoId = kravId(val.kontoId, 'kontoId');
  const bevisFilId = val.bevisFilId === null ? null : kravId(val.bevisFilId, 'bevisFilId');
  if (!arSamtycke(samtycke)) throw new PersonFel('felformad', { falt: 'samtycke' });
  if (!arTextversion(textversion)) throw new PersonFel('felformad', { falt: 'textversion' });
  if (!arSatt(satt)) throw new PersonFel('felformad', { falt: 'satt' });

  // Ensamt, så att det andra av två tryck ser det förstas rad.
  await taPersonlas(tx, personId, 'ensamt');
  await kravAktiv(tx, personId);
  if (samtycke === 'leverantor') await kravSamtycke(tx, personId, ['bygga-och-visa'], nu);
  if (bevisFilId !== null) {
    const [fil] = await lasFilerForPekare(tx, [{ id: bevisFilId, slag: 'personer' }]);
    if (fil?.personId !== personId) throw new PersonFel('annan_person', { falt: 'bevisFilId' });
  }
  const varden = [personId, samtycke, textversion, satt, bevisFilId];
  const [finns] = await fraga<{ id: string }>(
    tx,
    `SELECT id FROM studio.person_consents WHERE person_id = $1 AND scope = $2 AND text_version = $3 AND how = $4
       AND document_asset_id IS NOT DISTINCT FROM $5::uuid AND withdrawn_at IS NULL`,
    varden,
  );
  if (finns) return { samtyckeId: finns.id, ny: false };
  const [nytt] = await fraga<{ id: string }>(
    tx,
    `INSERT INTO studio.person_consents (person_id, scope, text_version, how, document_asset_id, given_at, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [...varden, nu, kontoId],
  );
  return { samtyckeId: nytt!.id, ny: true };
}

/**
 * Bara leverantor går att dra tillbaka för sig. Att ta tillbaka det första är en radering. Svaret är id:t på det ja som drogs
 * tillbaka, och null när det inte fanns något: bara ett id får en rad i journalen. Är flera lämnade, till exempel ett utan bevis
 * och sedan ett med, dras alla tillbaka och svaret är det senaste.
 */
export async function draTillbaka(tx: Tx, val: { personId: string; nu: Date }): Promise<string | null> {
  const personId = kravId(val.personId, 'personId');
  await taPersonlas(tx, personId, 'ensamt');
  await kravAktiv(tx, personId);
  const [senast] = await fraga<{ id: string }>(
    tx,
    `WITH dragna AS (
       UPDATE studio.person_consents SET withdrawn_at = $2 WHERE person_id = $1 AND scope = 'leverantor' AND withdrawn_at IS NULL
       RETURNING id, given_at
     ) SELECT id FROM dragna ORDER BY given_at DESC, id DESC LIMIT 1`,
    [personId, val.nu],
  );
  return senast?.id ?? null;
}

const KRAVS: Readonly<Record<'bygga' | 'leverantor', readonly Samtycke[]>> = {
  bygga: ['bygga-och-visa'],
  leverantor: ['bygga-och-visa', 'leverantor'],
};

/**
 * Prövar personens ja och ger beviset som kön kräver. Låset hålls till transaktionens slut, så varken raderingen eller ett
 * återkallat ja hinner emellan. Beviset gäller bara i den här transaktionen. Beviset för att radera ges bara av borjaRadera.
 */
export async function kravPerson(tx: Tx, val: { personId: string; andamal: 'bygga' | 'leverantor'; nu: Date }): Promise<Personbevis> {
  const personId = kravId(val.personId, 'personId');
  // Typen nekar radera, men värdet kan komma ur en begäran.
  if (!Object.hasOwn(KRAVS, val.andamal)) throw new PersonFel('felformad', { falt: 'andamal' });
  await taPersonlas(tx, personId, 'delat');
  await kravAktiv(tx, personId);
  await kravSamtycke(tx, personId, KRAVS[val.andamal], val.nu);
  return utfardaPersonbevis(tx, { personId, andamal: val.andamal });
}

const lasDealerraden = async (tx: Tx, dealerId: string): Promise<{ person: string | null; raderad: boolean }> => {
  const [dealer] = await fraga<{ person: string | null; raderad: boolean }>(
    tx,
    "SELECT person_id AS person, status = 'retired' AND label = $2 AS raderad FROM studio.dealers WHERE id = $1",
    [dealerId, RADERAD_DEALER],
  );
  if (!dealer) throw new PersonFel('saknas', { falt: 'dealerId' });
  return dealer;
};

/**
 * Som `kravPerson`, för dealerns person. null när dealern saknar person: då behövs inget ja. Personens lås tas före dealerns,
 * och båda hålls delat till transaktionens slut, så dealern kan inte få en person innan det som svaret gäller är sparat.
 * Fick den sin person medan låset väntade blir det annan_person, och ett nytt försök prövar den personens ja. En raderad dealer
 * utan person ger saknas, också när den raderades under väntan. En som bara är tagen ur listan svarar som förut.
 */
export async function dealerbevis(tx: Tx, val: { dealerId: string; andamal: 'bygga' | 'leverantor'; nu: Date }): Promise<Personbevis | null> {
  const dealerId = kravId(val.dealerId, 'dealerId');
  if (tx.lage !== 'skriv') throw new Lagringsfel('ogiltig_transaktion');
  const { person: personId } = await lasDealerraden(tx, dealerId);
  const bevis = personId === null ? null : await kravPerson(tx, { personId, andamal: val.andamal, nu: val.nu });
  await taDealerlas(tx, dealerId, 'delat');
  if (personId === null) {
    const dealer = await lasDealerraden(tx, dealerId);
    // En person byts aldrig, men ett tomt värde går att fylla. Personens lås får inte tas efter dealerns, så då är det nej.
    if (dealer.person !== null) throw new PersonFel('annan_person', { falt: 'dealerId' });
    if (dealer.raderad) throw new PersonFel('saknas', { falt: 'dealerId' });
  }
  return bevis;
}

// Underlaget ------------------------------------------------------------------------------------------------------------

/** Filens slag i registret, per slag av underlag. */
const UNDERLAG = { image: 'personer', scan: 'dockor', film: 'filmklipp' } as const;

/**
 * Lägger en fil i personens underlag, så att raderingen når den. Raden får filens id, så samma fil en gång till ger ingen ny rad.
 * Personens ja har anroparen prövat med `kravPerson` i samma transaktion.
 *
 * `image` är en tvättad bild, som rollen dealerworker, och den ska bära personens märke. `scan` är en docka och `film` en film som
 * lämnades in men inte är en del av någon dealer, som rollen studio. De får sakna märke: en registrerad fil märks bara genom sin
 * dealer. Fel slag i registret ger saknas, och en annan persons fil annan_person.
 */
export async function sparaUnderlag(tx: Tx, val: { personId: string; filId: string; slag: keyof typeof UNDERLAG }): Promise<void> {
  const personId = kravId(val.personId, 'personId');
  const filId = kravId(val.filId, 'filId');
  if (!Object.hasOwn(UNDERLAG, val.slag)) throw new PersonFel('felformad', { falt: 'slag' });
  await taPersonlas(tx, personId, 'delat');
  await kravAktiv(tx, personId);
  const [fil] = await lasFilerForPekare(tx, [{ id: filId, slag: UNDERLAG[val.slag] }]);
  if (fil?.personId !== personId && !(val.slag !== 'image' && fil?.personId === null)) throw new PersonFel('annan_person', { falt: 'filId' });
  await fraga(
    tx,
    'INSERT INTO studio.person_inputs (id, person_id, kind, asset_id) VALUES ($1, $2, $3, $1) ON CONFLICT (id) DO NOTHING',
    [filId, personId, val.slag],
  );
}

// Raderingen ------------------------------------------------------------------------------------------------------------

const lasDealrar = async (db: Las, personId: string): Promise<string[]> =>
  (await fraga<{ id: string }>(db, 'SELECT id FROM studio.dealers WHERE person_id = $1 ORDER BY id', [personId])).map(({ id }) => id);

/**
 * Hur många av personens köp som leverantören kan ha kvar något ur, också de som står på en av personens dealrar utan hennes id.
 * Samma räkning som kop i korRadering. Bara ett antal: inget om köpen, och inget lås.
 */
export async function lasKvarHosLeverantor(db: Las, personId: string): Promise<number> {
  const id = kravId(personId, 'personId');
  await lasPerson(db, id);
  return utanVarden(raknaKvarHosLeverantor(db, { personId: id, dealerIds: await lasDealrar(db, id) }));
}

/** Det som försvinner eller avbryts om personen raderas nu. */
async function lasFoljd(db: Las, personId: string, dealrar: readonly string[]): Promise<Omit<Raderingsfoljd, 'lage'>> {
  const filer = await fraga<{ id: string }>(
    db,
    `SELECT f.asset_id AS id FROM studio.person_files f JOIN studio.assets a ON a.id = f.asset_id
     WHERE f.person_id = $1 AND a.deleted_at IS NULL ORDER BY 1`,
    [personId],
  );
  const jobb = (await lasJobb(db, { personId, dealerIds: dealrar })).filter(({ typ }) => typ !== 'radera-person');
  const kvitto = innehallshash({ personId, filer: filer.map(({ id }) => id), dealrar, jobb: jobb.map(({ id }) => id).sort() });
  return { filer: filer.length, dealrar: dealrar.length, jobb: jobb.length, kvitto };
}

/** Läser bara. Kvittot skickas sedan till borjaRadera, som nekar om något har ändrats. */
export async function raderingsfoljd(db: Las, personId: string): Promise<Raderingsfoljd> {
  const id = kravId(personId, 'personId');
  const { status } = await lasPerson(db, id);
  return { lage: status, ...(await lasFoljd(db, id, await lasDealrar(db, id))) };
}

const NAMNORDNING = new Intl.Collator('sv');

/**
 * Spelen som byter namn och adress om personen raderas nu, hos alla bolag. Raderingen hittar dem genom samma vy, så rutan
 * nämner aldrig andra spel än de som byts. Bara för Scouts utvecklare med rätten person.radera, och den prövar rutten.
 * Namnen skrivs aldrig i en logg, ett kvitto eller ett svar till ett bolag.
 */
export async function lasRaderingsspel(db: Las, personId: string): Promise<Raderingsspel> {
  const id = kravId(personId, 'personId');
  await lasPerson(db, id);
  const rader = await fraga<{ bolagId: string; bolag: string; eget: boolean; id: string; namn: string; visas: boolean }>(
    db,
    `SELECT operator_id AS "bolagId", operator_name AS bolag, is_house AS eget, game_id AS id, name AS namn, shown_now AS visas
     FROM studio.person_games WHERE person_id = $1 ORDER BY operator_id, game_id`,
    [id],
  );
  const bolag = [...Map.groupBy(rader, ({ bolagId }) => bolagId)].map(([bolagId, spelen]) => ({
    id: bolagId,
    namn: spelen[0]!.bolag,
    eget: spelen[0]!.eget,
    spel: spelen.map(({ id: spelId, namn, visas }) => ({ id: spelId, namn, visas })).sort((a, b) => NAMNORDNING.compare(a.namn, b.namn)),
  }));
  bolag.sort((a, b) => Number(b.eget) - Number(a.eget) || NAMNORDNING.compare(a.namn, b.namn));
  return { pausas: rader.filter(({ visas }) => visas).length, bolag };
}

/** Personens alla jobb radera-person, det äldsta först. Målets form står bara här. */
const raderingsmal = (personId: string): string => `person/${personId}`;
const lasRaderingar = (db: Las, personId: string): Promise<Jobb[]> =>
  utanVarden(lasJobb(db, { typ: 'radera-person', mal: raderingsmal(personId) }));

/** Det senaste jobbet radera-person, med läge, framsteg och felkod. null när ingen har tryckt på Radera, och för en okänd person. */
export async function lasRaderingsjobb(db: Las, personId: string): Promise<Jobb | null> {
  return (await lasRaderingar(db, kravId(personId, 'personId'))).at(-1) ?? null;
}

/**
 * Går inte att ångra. Namnet och kvittot prövas under låsen, och ett nej ändrar inget. Sedan får personen inget nytt, alla ja
 * är återkallade, jobben ombeds sluta och raderingen är köad. Alla spel på personens scener byter namn och adress, hos alla
 * bolag. Det avgör databasen när jobbet körs, så jobbet bär inga spel, och ett som läggs ut efter trycket byts också.
 *
 * Raderas personen redan prövas bara namnet. Ett öppet jobb ges tillbaka, och är det förra slut köas ett nytt. Varje tryck ber
 * personens andra jobb att sluta. Databasen nekar nya jobb om personen (068), så ett till finns bara om det köades före spärren.
 */
export async function borjaRadera(
  tx: Tx,
  val: { personId: string; namn: string; kvitto: string; kontoId: string; nu: Date },
): Promise<{ jobbId: string; ny: boolean }> {
  const { nu } = val;
  const personId = kravId(val.personId, 'personId');
  const kontoId = kravId(val.kontoId, 'kontoId');

  await taPersonlas(tx, personId, 'ensamt');
  // Listan är hel: den som ger en dealer personen tar personens lås först.
  const dealrar = await lasDealrar(tx, personId);
  for (const dealerId of dealrar) await taDealerlas(tx, dealerId, 'ensamt');

  const { label, status } = await lasPerson(tx, personId);
  if (status === 'erased') throw new PersonFel('raderad');
  const namn = renatNamn(val.namn);
  if (namn === null || namn !== renatNamn(label)) throw new PersonFel('fel_namn');

  if (status === 'active') {
    if ((await lasFoljd(tx, personId, dealrar)).kvitto !== val.kvitto) throw new PersonFel('andrad_plan');
    await fraga(tx, "UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [personId]);
    await fraga(tx, 'UPDATE studio.person_consents SET withdrawn_at = $2 WHERE person_id = $1 AND withdrawn_at IS NULL', [personId, nu]);
  }
  // Ett köpt jobb går inte att avbryta. Raderingen väntar då tills det är klart. Kön ber aldrig raderingen själv att sluta.
  for (const { id: jobbId } of await lasJobb(tx, { personId, dealerIds: dealrar })) await begarAvbrott(tx, { jobbId, kontoId, nu });
  const oppet = (await lasRaderingar(tx, personId)).find(({ lage }) => lage === 'queued' || lage === 'running');
  if (oppet) return { jobbId: oppet.id, ny: false };
  const person = utfardaPersonbevis(tx, { personId, andamal: 'radera' });
  const { jobb, ny } = await koa(tx, {
    typ: 'radera-person', payload: {}, bestallning: null, mal: raderingsmal(personId), person, efter: null, skapadAv: kontoId, nu,
  });
  return { jobbId: jobb.id, ny };
}

/**
 * Ett varv av raderingen, i jobbet radera-person som jobbId säger. Pausar spelen som visar personen. Är något kvar begärs
 * personens filer bort, och svaret säger antalen. Är inget kvar töms namnen, och den som anropar kör klart sist i samma
 * transaktion. Efter klar går samma anrop att göra om.
 *
 * Tar inga lås själv: erase_person tar bolagens före personens. Ett fel med orsaken 40001 eller 40P01 betyder att hela
 * transaktionen ska köras om.
 */
export async function korRadering(tx: Tx, val: { personId: string; jobbId: string }): Promise<Raderingslage> {
  const personId = kravId(val.personId, 'personId');
  const jobbId = kravId(val.jobbId, 'jobbId');
  if (tx.lage !== 'skriv') throw new Lagringsfel('ogiltig_transaktion');
  const [lage] = await fraga<Raderingslage>(
    tx,
    `SELECT done AS klar, files_left AS filer, permits_left AS tillstand, purchases_left AS kop, jobs_left AS jobb, workdirs_left AS mappar
     FROM studio.erase_person($1, $2)`,
    [personId, jobbId],
  );
  if (!lage!.klar) await begarPersonensRadering(tx, { personId });
  return lage!;
}

// Knytningen ------------------------------------------------------------------------------------------------------------

/** Skriver dealerns person. innehall/dockor äger tabellen, så den som anropar skickar med skrivningen. */
export type SkrivDealerperson = (tx: Tx, val: { dealerId: string; personId: string }) => Promise<void>;

/**
 * Rättar en dealer som fick svaret att ingen person syns: dealern och dess privata filer får personen i samma transaktion.
 * Kräver personens ja. Dealrar som delar en fil eller en rörelse knyts i samma anrop. Glöms en av dem kommer nejet först vid
 * commit (file_person_follows_dealer eller motion_copy_follows_dealer), och då är inget sparat. Står en av dealerns filer
 * också i paketets rörelser nekas det direkt (file_has_one_person): den filen är allas, så raderingen hade lämnat den.
 */
export async function knytPerson(
  tx: Tx,
  val: { dealerIds: readonly string[]; personId: string; nu: Date },
  skrivDealer: SkrivDealerperson,
): Promise<void> {
  const personId = kravId(val.personId, 'personId');
  const dealerIds = kravIdn(val.dealerIds, 'dealerIds');
  if (dealerIds.length === 0) throw new PersonFel('felformad', { falt: 'dealerIds' });
  await kravPerson(tx, { personId, andamal: 'bygga', nu: val.nu });
  for (const dealerId of dealerIds) await taDealerlas(tx, dealerId, 'ensamt');

  const personerna = (): Promise<{ person_id: string | null }[]> =>
    fraga(tx, 'SELECT person_id FROM studio.dealers WHERE id = ANY ($1::uuid[])', [dealerIds]);
  const fore = await personerna();
  if (fore.length < dealerIds.length) throw new PersonFel('saknas', { falt: 'dealerIds' });
  if (fore.some(({ person_id }) => person_id !== null && person_id !== personId)) throw new PersonFel('annan_person', { falt: 'dealerIds' });
  for (const dealerId of dealerIds) await utanVarden(skrivDealer(tx, { dealerId, personId }));
  // Utan personen på dealern hade filerna fått ett märke som raderingen av dealern aldrig ser.
  if ((await personerna()).some(({ person_id }) => person_id !== personId)) throw new PersonFel('annan_person', { falt: 'dealerIds' });
  await markeraDealerfiler(tx, { dealerIds, personId });
}
