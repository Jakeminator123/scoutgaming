// Lobbyns publika läsningar: bara aktiva bolags spelbara spel, en fråga, och ett fel i stället för en kapad lista.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { UPPTAGNA } from '@scout/grund-bolag/slug';
import type { Las, Rad } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import type { LobbySpel } from '../lobbyform.ts';
import { lasBolagslista, lasBolagslobby } from '../lagring/lobby.ts';
import { avtryck, utfall, varld, type Varld } from './hjalp.ts';

const { a: A, b: B } = ID.bolag;
const { oppet, pausat, bOppet } = ID.spel;
const BOLAG_A = { slug: 'bolag-a', namn: 'Bolag A' };
const BOLAG_B = { slug: 'bolag-b', namn: 'Bolag B' };
const SPEL_A1: LobbySpel = {
  id: oppet, namn: 'Spel A1', spel: 'blackjack', adress: 'spel-a1', sprak: 'sv', valuta: 'SEK', minMinor: 500, maxMinor: 200_000,
  stillbild: 'prov/scen-1.webp',
};
const SAKNAS = { name: 'PubliceringsFel', kod: 'saknas', status: 404, message: 'saknas' };
const LAGRING = { name: 'PubliceringsFel', kod: 'lagring', status: 503, message: 'lagring' };

// Proven som ändrar något får en egen värld. Den här delas av dem som bara läser.
const v = await varld({ after } as unknown as TestContext);

/** Samma databas, med varje fråga räknad. */
function raknad(db: Las): { db: Las; antal(): number } {
  let antal = 0;
  return {
    db: { query: (sql, varden) => { antal += 1; return db.query(sql, varden); } },
    antal: () => antal,
  };
}
/** En databas som svarar med just de här raderna, för det som schemat aldrig hade sparat. */
const svarar = (rows: readonly Rad[]): Las => ({ query: async () => ({ rows, rowCount: rows.length, command: 'SELECT' }) }) as unknown as Las;
const faller = (fel: unknown): Las => ({ query: () => Promise.reject(fel) });

const KOLUMNER = `scene_id, scene_version, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor,
  bet_ms, action_ms, lead_ms, card_ms, published_by`;

/** Spel i bolag A med adress och en version, som det öppna spelets första. */
const laggInSpel = (varlden: Varld, namn: string, antal: number, lage: 'live' | 'draft' = 'live') => varlden.admin.query(
  `WITH nya AS (
     INSERT INTO publish.games (operator_id, kind, name, currency, status, current_version, create_request_id)
     SELECT $1::uuid, 'blackjack', $2::text || '-' || n, 'SEK', $4::text, 1, gen_random_uuid() FROM generate_series(1, $3::int) n
     RETURNING id, name
   ), adresser AS (
     INSERT INTO publish.game_addresses (operator_id, address, game_id, state) SELECT $1::uuid, name, id, 'current' FROM nya
   )
   INSERT INTO publish.game_versions (game_id, version, operator_id, request_id, ${KOLUMNER})
   SELECT nya.id, 1, $1::uuid, gen_random_uuid(), ${KOLUMNER} FROM nya CROSS JOIN publish.game_versions f
   WHERE f.game_id = $5::uuid AND f.version = 1`,
  [A, namn, antal, lage, oppet],
);

/** Aktiva bolag med ett öppet spel var. */
const laggInBolag = (varlden: Varld, namn: string, antal: number) => varlden.admin.query(
  `WITH bolag AS (
     INSERT INTO identity.operators (slug, name, default_currency)
     SELECT $1::text || '-' || n, $1::text || ' ' || n, 'SEK' FROM generate_series(1, $2::int) n RETURNING id
   ), scener AS (
     INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) SELECT id, $3::uuid, $4::uuid FROM bolag
   ), spel AS (
     INSERT INTO publish.games (operator_id, kind, name, currency, status, current_version, create_request_id)
     SELECT id, 'blackjack', 'Bord', 'SEK', 'live', 1, gen_random_uuid() FROM bolag RETURNING id, operator_id
   )
   INSERT INTO publish.game_versions (game_id, version, operator_id, request_id, ${KOLUMNER})
   SELECT spel.id, 1, spel.operator_id, gen_random_uuid(), ${KOLUMNER} FROM spel CROSS JOIN publish.game_versions f
   WHERE f.game_id = $5::uuid AND f.version = 1`,
  [namn, antal, ID.scener.scen1, ID.konton.scout, oppet],
);

// Ur test/operators/public-operators.mjs. Metoder, frågor, huvuden och sparade svar är ytans rutter.

test('ett aktivt bolag visas med adress och namn, och alla andra är samma saknas', async (t) => { // rad 11
  const lobby = await lasBolagslobby(v.webb, 'bolag-a');
  assert.deepEqual(lobby, { bolag: BOLAG_A, spel: [SPEL_A1] });
  assert.deepEqual(Object.keys(lobby.bolag).sort(), ['namn', 'slug']);
  // Scouts eget bolag är aktivt men har inget spel.
  assert.deepEqual((await lasBolagslobby(v.webb, 'scout')).spel, []);

  const egen = await varld(t);
  await egen.admin.query("UPDATE identity.operators SET status = 'removed' WHERE id = $1", [B]);
  // Okänt, avstängt och borttaget.
  for (const slug of ['bolag-x', 'bolag-c', 'bolag-b']) await assert.rejects(lasBolagslobby(egen.webb, slug), SAKNAS, slug);
  assert.deepEqual((await lasBolagslobby(egen.webb, 'bolag-a')).spel, [SPEL_A1]);
});

test('listan har bara bolag med ett spel som går att spela nu, och läsningen skriver inget', async (t) => { // rad 83
  const egen = await varld(t);
  const fore = await avtryck(egen);
  for (const roll of ['webb', 'studio'] as const) assert.deepEqual(await lasBolagslista(egen.som(roll)), [BOLAG_A, BOLAG_B], roll);
  assert.deepEqual(await avtryck(egen), fore);

  // Inget sparas mellan läsningarna.
  await egen.admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'scout' WHERE id = $1", [oppet]);
  assert.deepEqual(await lasBolagslista(egen.webb), [BOLAG_B]);
  await egen.admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [B]);
  assert.deepEqual(await lasBolagslista(egen.webb), []);
  await egen.admin.query("UPDATE publish.games SET status = 'live', paused_by = NULL WHERE id = $1", [oppet]);
  assert.deepEqual(await lasBolagslista(egen.webb), [BOLAG_A]);
});

test('ett bolag vars adress en sida har tagit över utelämnas, och de andra står kvar', async (t) => { // rad 83, raden med ogiltig adress
  const egen = await varld(t);
  // Databasens spärr känner bara till formen, inte sidorna. Ett ord med understreck först nekar den själv.
  const mojliga = UPPTAGNA.filter((ord) => !ord.startsWith('_'));
  assert.ok(mojliga.length > 0);
  for (const ord of mojliga) {
    await egen.admin.query('UPDATE identity.operators SET slug = $2 WHERE id = $1', [B, ord]);
    assert.deepEqual(await lasBolagslista(egen.webb), [BOLAG_A], ord);
    // Listan utelämnar bara den vars lobby inte går att öppna.
    await assert.rejects(lasBolagslobby(egen.webb, ord), SAKNAS, ord);
  }
  await egen.admin.query("UPDATE identity.operators SET slug = 'visningen' WHERE id = $1", [B]);
  assert.deepEqual(await lasBolagslista(egen.webb), [BOLAG_A, { ...BOLAG_B, slug: 'visningen' }]);
});

test('listan står i namnordning, oberoende av stora och små bokstäver', async (t) => {
  const egen = await varld(t);
  // Bolag A har lägst id och stor bokstav, så varken id eller en rå jämförelse av namnen ger samma ordning.
  await egen.admin.query("UPDATE identity.operators SET name = CASE id WHEN $1::uuid THEN 'Bolag Y' ELSE 'bolag x' END WHERE id IN ($1, $2)", [A, B]);
  assert.deepEqual(await lasBolagslista(egen.webb), [{ ...BOLAG_B, namn: 'bolag x' }, { ...BOLAG_A, namn: 'Bolag Y' }]);
});

test('lobbyn och listan står i svensk namnordning, med tal som tal', async (t) => {
  const egen = await varld(t);
  // I teckenkodernas ordning står ä före å och 10 före 2. Namnen läggs in i en annan ordning än den väntade.
  const inlagda = ['Öl', 'Bord 10', 'Äpple', 'Zebra', 'Bord 2', 'Åker'];
  const iOrdning = ['Bord 2', 'Bord 10', 'Zebra', 'Åker', 'Äpple', 'Öl'];
  await laggInSpel(egen, 'ordning', inlagda.length);
  await laggInBolag(egen, 'ordning', inlagda.length);
  for (const [nr, namn] of inlagda.entries()) {
    await egen.admin.query('UPDATE publish.games SET name = $2 WHERE name = $1', [`ordning-${nr + 1}`, namn]);
    await egen.admin.query('UPDATE identity.operators SET name = $2 WHERE slug = $1', [`ordning-${nr + 1}`, namn]);
  }
  const namnen = (rader: readonly { namn: string }[]) => rader.map(({ namn }) => namn);
  const [bord2, bord10, ...resten] = iOrdning;
  assert.deepEqual(namnen((await lasBolagslobby(egen.webb, 'bolag-a')).spel), [bord2, bord10, 'Spel A1', ...resten]);
  assert.deepEqual(namnen(await lasBolagslista(egen.webb)), ['Bolag A', 'Bolag B', ...iOrdning]);
});

test('en adress med fel form når aldrig databasen, och utan databas finns inga påhittade bolag', async () => { // rad 96
  const { db, antal } = raknad(v.webb);
  for (const slug of ['', 'Bolag-A', 'bolag_a', '../bolag-a', 'bolag-a\n', 'chef', 'a'.repeat(64), null, ['bolag-a']]) {
    await assert.rejects(lasBolagslobby(db, slug as string), SAKNAS, String(slug));
  }
  assert.equal(antal(), 0);
  const utan = faller(new Error('ingen databas'));
  await assert.rejects(lasBolagslista(utan), LAGRING);
  await assert.rejects(lasBolagslobby(utan, 'bolag-a'), LAGRING);
});

test('ett trasigt svar eller ett lagringsfel ger aldrig en del av listan', async () => { // rad 110
  const hemligt = Object.assign(new Error('hemlig adress till databasen'), { code: '08006', detail: 'hemlig rad' });
  const listor: Readonly<Record<string, Las>> = {
    'fel ur databasen': faller(hemligt), 'samma bolag två gånger': svarar([BOLAG_A, BOLAG_A]), 'tom rad': svarar([BOLAG_A, {}]),
    'okänt fält': svarar([BOLAG_A, { ...BOLAG_B, hemligt: 'x' }]), 'fel adress': svarar([BOLAG_A, { slug: 'FEL', namn: 'x' }]),
  };
  for (const [vad, db] of Object.entries(listor)) await assert.rejects(lasBolagslista(db), LAGRING, vad);

  const rad = { slug: 'bolag-a', bolagsnamn: 'Bolag A', ...SPEL_A1 };
  assert.deepEqual(await lasBolagslobby(svarar([rad]), 'bolag-a'), { bolag: BOLAG_A, spel: [SPEL_A1] });
  const lobbyer: Readonly<Record<string, Las>> = {
    'fel ur databasen': faller(hemligt), 'samma spel två gånger': svarar([rad, rad]), 'utan adress': svarar([rad, { ...rad, id: bOppet, adress: null }]),
    'okänd speltyp': svarar([{ ...rad, spel: 'poker' }]), 'privat adress till bilden': svarar([{ ...rad, stillbild: 'https://hemligt.example/x.webp' }]),
  };
  for (const [vad, db] of Object.entries(lobbyer)) await assert.rejects(lasBolagslobby(db, 'bolag-a'), LAGRING, vad);

  await assert.rejects(lasBolagslista(faller(hemligt)), (fel: Error) => {
    // Bara databasens kod följer med, för loggen.
    assert.equal(fel.cause, '08006');
    assert.doesNotMatch(`${fel.message} ${JSON.stringify(fel)} ${fel.stack}`, /hemlig/);
    return true;
  });
});

test('listan har ett tak i antal och i byte, och kapas aldrig', async (t) => { // rad 127
  const egen = await varld(t);
  await laggInBolag(egen, 'extra', 998);
  const { db, antal } = raknad(egen.webb);
  assert.equal((await lasBolagslista(db)).length, 1_000);
  assert.equal(antal(), 1);

  // Lika många tecken, men tre byte var: 1000 bolag ryms inte längre.
  const namnge = (tecken: string) =>
    egen.admin.query("UPDATE identity.operators SET name = repeat($1::text, 100) WHERE slug LIKE 'extra-%'", [tecken]);
  await namnge('x');
  assert.equal((await lasBolagslista(egen.webb)).length, 1_000);
  await namnge('ࠀ');
  await assert.rejects(lasBolagslista(egen.webb), LAGRING);

  await namnge('x');
  await laggInBolag(egen, 'till', 1);
  await assert.rejects(lasBolagslista(egen.webb), LAGRING);
  // Ett bolag som utelämnas räknas inte, och döljer inte heller att de andra är för många.
  await egen.admin.query("UPDATE identity.operators SET slug = 'visning' WHERE id = $1", [B]);
  assert.equal((await lasBolagslista(egen.webb)).length, 1_000);
  await laggInBolag(egen, 'sist', 1);
  await assert.rejects(lasBolagslista(egen.webb), LAGRING);
});

test('ett spel eller bolag som inte går att spela döljer inte de andra', async (t) => { // rad 137
  const egen = await varld(t);
  // Databasen tillåter en speltyp till, men den går inte att spela än.
  await egen.admin.query("ALTER TABLE publish.games DISABLE TRIGGER USER; UPDATE publish.games SET kind = 'roulette' WHERE name = 'Spel B1'");
  await laggInSpel(egen, 'annat', 1, 'draft');
  assert.deepEqual(await lasBolagslista(egen.webb), [BOLAG_A]);
  assert.deepEqual((await lasBolagslobby(egen.webb, 'bolag-a')).spel, [SPEL_A1]);
  // Bolaget finns kvar, men inget av dess spel startar.
  assert.deepEqual(await lasBolagslobby(egen.webb, 'bolag-b'), { bolag: BOLAG_B, spel: [] });
});

// Nya prov.

test('utkast, pausat, borttaget, avstängt och borttaget bolag syns varken i lobbyn eller i listan', async (t) => {
  const egen = await varld(t);
  const { admin, webb } = egen;
  const synligt = async (slug: string) => ({
    ilistan: (await lasBolagslista(webb)).some((bolag) => bolag.slug === slug),
    spel: await lasBolagslobby(webb, slug).then(({ spel }) => spel.map(({ id }) => id), (fel: { kod: string }) => fel.kod),
  });
  await laggInSpel(egen, 'utkast', 1, 'draft');
  await admin.query("INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Tomt', 'SEK', gen_random_uuid())", [A]);
  // Fixturen har redan ett pausat och ett borttaget spel i bolag A.
  const { rows } = await admin.query<{ status: string }>('SELECT status FROM publish.games WHERE operator_id = $1 ORDER BY status', [A]);
  assert.deepEqual(rows.map(({ status }) => status), ['draft', 'draft', 'live', 'paused', 'removed']);
  assert.deepEqual(await synligt('bolag-a'), { ilistan: true, spel: [oppet] });

  // Ett fall var för spelets lägen, med det enda öppna spelet.
  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'operator' WHERE id = $1", [oppet]);
  assert.deepEqual(await synligt('bolag-a'), { ilistan: false, spel: [] });
  await admin.query("UPDATE publish.games SET status = 'live', paused_by = NULL WHERE id = $1", [pausat]);
  assert.deepEqual(await synligt('bolag-a'), { ilistan: true, spel: [pausat] });
  await admin.query("UPDATE publish.games SET status = 'removed', removed_at = now() WHERE id = $1", [pausat]);
  assert.deepEqual(await synligt('bolag-a'), { ilistan: false, spel: [] });

  // Bolagets läge, medan spelet står kvar som öppet.
  assert.deepEqual(await synligt('bolag-b'), { ilistan: true, spel: [bOppet] });
  for (const lage of ['suspended', 'removed']) {
    await admin.query('UPDATE identity.operators SET status = $2 WHERE id = $1', [B, lage]);
    assert.deepEqual(await synligt('bolag-b'), { ilistan: false, spel: 'saknas' }, lage);
  }
  const { rows: kvar } = await admin.query('SELECT status FROM publish.games WHERE id = $1', [bOppet]);
  assert.deepEqual(kvar, [{ status: 'live' }]);
  assert.equal(await utfall(() => lasBolagslobby(webb, 'bolag-c')), 'saknas');
});

test('en återkallad scen ändrar inte lobbyn', async (t) => {
  const egen = await varld(t);
  await egen.admin.query('UPDATE publish.operator_scenes SET revoked_at = now()');
  assert.deepEqual((await lasBolagslobby(egen.webb, 'bolag-a')).spel, [SPEL_A1]);
});

test('lobbyn har ett tak på 128 spel och på 256 KB, i en enda fråga', async (t) => {
  const egen = await varld(t);
  await laggInSpel(egen, 'extra', 127);
  // Ett utkast räknas inte.
  await laggInSpel(egen, 'utkast', 1, 'draft');
  const { db, antal } = raknad(egen.webb);
  const { spel } = await lasBolagslobby(db, 'bolag-a');
  assert.equal(spel.length, 128);
  assert.equal(antal(), 1);
  assert.deepEqual(spel.map(({ namn }) => namn), [...Array.from({ length: 127 }, (_, nr) => `extra-${nr + 1}`), 'Spel A1'], 'i namnordning');
  await laggInSpel(egen, 'till', 1);
  await assert.rejects(lasBolagslobby(egen.webb, 'bolag-a'), LAGRING);

  // Så långa sökvägar går inte att spara, så raderna är påhittade.
  const rader = (langd: number) => svarar(Array.from({ length: 128 }, (_, nr) => ({
    slug: 'bolag-a', bolagsnamn: 'Bolag A', ...SPEL_A1, id: `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`, stillbild: 'x'.repeat(langd),
  })));
  assert.equal((await lasBolagslobby(rader(1_024), 'bolag-a')).spel.length, 128);
  await assert.rejects(lasBolagslobby(rader(2_048), 'bolag-a'), LAGRING);
});

test('ett svar på precis 256 KB går igenom, och en byte till är ett fel', async () => {
  const byte = (svar: unknown) => Buffer.byteLength(JSON.stringify(svar), 'utf8');
  // Så lång sökväg går inte att spara, så raden är påhittad. Bara stillbildens längd skiljer svaren åt.
  const rad = (langd: number) => svarar([{ slug: 'bolag-a', bolagsnamn: 'Bolag A', ...SPEL_A1, stillbild: 'x'.repeat(langd) }]);
  const fyller = 262_144 - byte({ bolag: BOLAG_A, spel: [{ ...SPEL_A1, stillbild: '' }] });
  assert.equal(byte(await lasBolagslobby(rad(fyller), 'bolag-a')), 262_144);
  await assert.rejects(lasBolagslobby(rad(fyller + 1), 'bolag-a'), LAGRING);
});

test('stillbilden är scenens, och bara ur det publika lagret', async (t) => {
  const egen = await varld(t);
  assert.deepEqual((await lasBolagslobby(egen.webb, 'bolag-b')).spel.map(({ stillbild }) => stillbild), ['prov/scen-2.webp']);
  await egen.admin.query("ALTER TABLE studio.assets DISABLE TRIGGER USER; UPDATE studio.assets SET store = 'blob' WHERE path = 'prov/scen-2.webp'");
  assert.deepEqual((await lasBolagslobby(egen.webb, 'bolag-b')).spel.map(({ stillbild }) => stillbild), [null]);
});
