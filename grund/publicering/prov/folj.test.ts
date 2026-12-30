// Spelen följer scenen: vilka som följer, bordet som byts och kommer tillbaka, felen, nyckeln, bolagsgränsen och låsen.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { type Aktor, kravBehorighet, lasBolagDelat, lasBolagEnsam, lasJournal } from '@scout/grund-bolag';
import { type Rad, saktDatabasfel, transaktion, type Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { provaBorttagning, taBortSpel } from '../lagring/borttagning.ts';
import { foljScenen, lasSpelMedScen, spelnyckel } from '../lagring/folj.ts';
import { publiceraVersion } from '../lagring/publicera.ts';
import type { Bordsformer, Scenprov, SpelMedScen } from '../typer.ts';
import {
  avlyssnad, avtryck, egenScen, laser, nyScenversion, provaJournalfel, provaRader, scenprov, skriver, utfall, type Varld, varld,
} from './hjalp.ts';
import { type Foljande, foljande, laggPaScen, nyttSpel, RADER } from './rader/folj.ts';
import { publicering } from './rader/skapa-och-publicera.ts';

const { a: A, b: B, avstangt: C } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const { scen1, scen2 } = ID.scener;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const requestId = '00000000-0000-4000-8000-0000000000f0';

type Svar = Awaited<ReturnType<typeof foljScenen>>;
type Scen = Awaited<ReturnType<typeof egenScen>>;
const folj = (v: Varld, aktor: Aktor, andrat: Partial<Foljande> = {}): Promise<Svar> =>
  skriver(v, (tx) => foljScenen(tx, aktor, foljande(andrat)));
const utvecklaren = (v: Varld): Promise<Aktor> => v.aktor('scout', 'utvecklare');
/** Beviset för en version av scenen. */
const till = ({ sceneId }: { sceneId: string }, sceneVersion: number, andrat: Partial<Scenprov> = {}): Pick<Foljande, 'sceneId' | 'scenprov'> =>
  ({ sceneId, scenprov: scenprov({ sceneId, sceneVersion, ...andrat }) });

// De nekade fallen skriver inget och delar därför värld.
const delad = await varld({ after } as unknown as TestContext);
const scout = await utvecklaren(delad);

async function nekas(v: Varld, aktor: Aktor, kod: string, andrat: Partial<Foljande>, vad = kod): Promise<void> {
  const fore = await avtryck(v);
  assert.equal(await utfall(() => folj(v, aktor, andrat)), kod, vad);
  assert.deepEqual(await avtryck(v), fore, `${vad}: något är skrivet`);
}

/** Spelets rad och dess nuvarande version, med alla kolumner. */
async function nu(v: Varld, gameId: string): Promise<{ spel: Rad; version: Rad }> {
  const { rows: [spel] } = await v.admin.query('SELECT * FROM publish.games WHERE id = $1', [gameId]);
  const { rows: [version] } = await v.admin.query('SELECT * FROM publish.game_versions WHERE game_id = $1 AND version = $2', [gameId, spel!.current_version]);
  return { spel: spel!, version: version! };
}
const borden = async (v: Varld, gameId: string): Promise<unknown[]> => {
  const { version } = await nu(v, gameId);
  return [version.scene_version, version.table_design_id, version.own_table_design_id];
};

/** En egen scen i bolag A, B och det avstängda bolaget, med spel i alla lägen. I ordning som svaret ger dem. */
async function medSpel(t: TestContext): Promise<{ v: Varld; aktor: Aktor; scen: Scen; spelen: string[] }> {
  const v = await varld(t);
  const scen = await egenScen(v, { bolag: [A, B, C] });
  const [utkast, stangt] = [await nyttSpel(v, A, 'Utkast'), await nyttSpel(v, C, 'Spel C1')];
  const { backgroundId, tableDesignId } = await egenScen(v);
  for (const [nr, gameId] of [oppet, pausat, borttaget, utkast, bOppet, stangt].entries()) {
    await laggPaScen(v, gameId, scen.sceneId, nr % 2 === 0 ? { backgroundId } : { tableDesignId });
  }
  await v.admin.query("UPDATE publish.games SET status = 'live' WHERE id = $1", [stangt]);
  await nyScenversion(v, scen.sceneId, 2);
  return { v, aktor: await utvecklaren(v), scen, spelen: [oppet, pausat, utkast, bOppet, stangt] };
}

// Följer ---------------------------------------------------------------------------------------------------------

test('öppna, pausade, utkast och ett avstängt bolags spel får en version, med bara scennumret ändrat', async (t) => {
  const { v, aktor, scen, spelen } = await medSpel(t);
  assert.equal((await v.admin.query('SELECT status FROM identity.operators WHERE id = $1', [C])).rows[0]!.status, 'suspended');
  const fore = await Promise.all(spelen.map((id) => nu(v, id)));
  assert.deepEqual(fore.map(({ spel }) => spel.status), ['live', 'paused', 'draft', 'live', 'live']);
  const allt = await avtryck(v) as Record<string, Rad[]>;

  const svar = await folj(v, aktor, { ...till(scen, 2), requestId: requestId.toUpperCase() });
  assert.equal(svar.upprepad, false);
  assert.deepEqual(svar.foljda.map(({ spel }) => spel.id), spelen);

  const nya: Rad[] = [];
  for (const [nr, gameId] of spelen.entries()) {
    const [forut, efter] = [fore[nr]!, await nu(v, gameId)];
    const version = Number(forut.version.version) + 1;
    // Varje kolumn, också en som läggs till senare.
    assert.deepEqual(efter.version, {
      ...forut.version, version, scene_version: 2, request_id: spelnyckel(requestId, gameId), published_by: ID.konton.scout,
      published_at: efter.version.published_at,
    });
    assert.ok((efter.version.published_at as Date) > (forut.version.published_at as Date), 'versionen har sin egen tid');
    assert.deepEqual(efter.spel, { ...forut.spel, current_version: version, revision: Number(forut.spel.revision) + 1 });
    const { spel, ...foljt } = svar.foljda[nr]!;
    assert.deepEqual(foljt, { version, bordBytt: false });
    assert.deepEqual([spel.lage, spel.pausadAv, spel.version, spel.revision],
      [forut.spel.status, forut.spel.paused_by, version, efter.spel.revision]);
    nya.push(efter.version);
  }

  // Inget annat: det borttagna spelet, de gamla versionerna, adresserna, tilldelningarna och bolagen.
  const sen = await avtryck(v) as Record<string, Rad[]>;
  for (const del of ['tilldelningar', 'adresser', 'bolag']) assert.deepEqual(sen[del], allt[del], del);
  assert.deepEqual(sen.spel!.filter(({ id }) => !spelen.includes(id as string)), allt.spel!.filter(({ id }) => !spelen.includes(id as string)));
  const nyckel = (rad: Rad): string => `${String(rad.game_id)} ${String(rad.version)}`;
  assert.deepEqual(sen.versioner!.filter((rad) => !nya.some((ny) => nyckel(ny) === nyckel(rad))), allt.versioner);

  const rader = sen.journal!.slice(allt.journal!.length);
  assert.deepEqual(rader.map(({ id: _id, at: _at, ...rad }) => rad), spelen.map((gameId, nr) => ({
    operator_id: fore[nr]!.spel.operator_id, actor_id: ID.konton.scout, action: 'game.followed', subject_kind: 'game', subject_id: gameId,
    revision_before: fore[nr]!.spel.revision, revision_after: Number(fore[nr]!.spel.revision) + 1, request_id: requestId,
    detail: {
      sceneId: scen.sceneId, sceneVersion: 2, version: Number(fore[nr]!.version.version) + 1, av: { slag: 'scout', roll: 'admin', vy: 'utvecklare' },
    },
  })));
});

test('listan har spelen vars nuvarande version visar scenen, i alla bolag och lägen, men aldrig borttagna', async (t) => {
  const { v, scen, spelen } = await medSpel(t);
  const chef = await v.aktor('scout');
  const lista = (sceneId: string): Promise<readonly SpelMedScen[]> => laser(v, (tx) => lasSpelMedScen(tx, chef, sceneId));
  const svar = await lista(scen.sceneId.toUpperCase());
  assert.deepEqual(svar.map(({ spel }) => spel.id), spelen);
  const { version: rad } = await nu(v, pausat);
  assert.deepEqual(svar[1], {
    bolag: { id: A, slug: 'bolag-a', namn: 'Bolag A' }, sceneVersion: 1, tableDesignId: rad.table_design_id, ownTableDesignId: null,
    spel: {
      id: pausat, operatorId: A, spel: 'blackjack', namn: 'Spel A2', adress: 'spel-a2', valuta: 'SEK', lage: 'paused', pausadAv: 'operator',
      version: 2, revision: 1,
    },
  });
  assert.notEqual(rad.table_design_id, null);
  assert.deepEqual(svar.map(({ bolag }) => bolag.namn), ['Bolag A', 'Bolag A', 'Bolag A', 'Bolag B', 'Bolag C']);

  // Spelen har haft fixturens första scen, men visar den inte nu.
  assert.deepEqual(await lista(scen1), []);
  await laggPaScen(v, oppet, scen1);
  assert.deepEqual((await lista(scen1)).map(({ spel }) => spel.id), [oppet]);
  assert.deepEqual((await lista(scen.sceneId)).map(({ spel }) => spel.id), spelen.slice(1));
  for (const okand of [OKANT, 'x', '', undefined as unknown as string, scen.tableDesignId]) {
    assert.equal(await utfall(() => lista(okand)), 'saknas', String(okand));
  }
});

test('listan och svaret står i svensk namnordning med tal som tal, bolagen före spelen', async (t) => {
  const v = await varld(t);
  const [aktor, scen] = [await utvecklaren(v), await egenScen(v, { bolag: [A, B, C] })];
  // Inlagda i en annan ordning än den väntade. Sorterad som text står Bord 10 före Bord 2, och Äpple före Åker.
  const namnen = ['Äpple', 'Bord 10', 'Åker', 'Bord 2'];
  for (const operatorId of [A, B, C]) for (const namn of namnen) await laggPaScen(v, await nyttSpel(v, operatorId, namn), scen.sceneId);
  await v.admin.query(
    "UPDATE identity.operators SET name = CASE id WHEN $1::uuid THEN 'Äpplet' WHEN $2::uuid THEN 'Åkern' ELSE 'Bolag 2' END WHERE id IN ($1, $2, $3)", [A, B, C]);
  await nyScenversion(v, scen.sceneId, 2);
  const spelen = ['Bord 2', 'Bord 10', 'Åker', 'Äpple'];
  const vantat = [C, B, A].flatMap((bolag) => spelen.map((namn) => [bolag, namn]));
  const ordning = (rader: readonly { spel: { operatorId: string; namn: string } }[]) => rader.map(({ spel }) => [spel.operatorId, spel.namn]);

  assert.deepEqual(ordning(await laser(v, (tx) => lasSpelMedScen(tx, aktor, scen.sceneId))), vantat);
  const begaran = { ...till(scen, 2), requestId };
  assert.deepEqual(ordning((await folj(v, aktor, begaran)).foljda), vantat);
  assert.deepEqual(ordning((await folj(v, aktor, begaran)).foljda), vantat, 'samma begäran igen');

  // Lika namn står i id:nas ordning.
  await v.admin.query('UPDATE publish.games SET name = $2 WHERE operator_id = $1 AND name = ANY($3)', [A, 'Lika', namnen]);
  const lika = (await laser(v, (tx) => lasSpelMedScen(tx, aktor, scen.sceneId))).slice(8).map(({ spel }) => spel.id);
  assert.deepEqual(lika, [...lika].sort());
});

test('en lista över taket är ett fel, aldrig en kortare lista', async (t) => {
  const v = await varld(t);
  const chef = await v.aktor('scout');
  await v.admin.query(
    `WITH nya AS (
       INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id, current_version)
       SELECT $1::uuid, 'blackjack', 'fyll', 'SEK', gen_random_uuid(), 1 FROM generate_series(1, 3600) RETURNING id
     )
     INSERT INTO publish.game_versions
     SELECT (jsonb_populate_record(n, jsonb_build_object('game_id', nya.id, 'request_id', gen_random_uuid()))).*
     FROM nya, publish.game_versions n WHERE n.game_id = $2 AND n.version = 1`, [A, oppet]);
  const lista = () => laser(v, (tx) => lasSpelMedScen(tx, chef, scen1));
  assert.equal((await lista()).length, 3_602);
  // Samma antal spel, med längre namn.
  await v.admin.query("UPDATE publish.games SET name = repeat('ࠀ', 100) WHERE name = 'fyll'");
  assert.equal(await utfall(lista), 'lagring');
});

test('ett spel följer med också när scenen är återkallad eller avvecklad, men ett nytt val av den nekas', async (t) => {
  const v = await varld(t);
  const [aktor, admin] = [await utvecklaren(v), await v.aktor('aAdmin')];
  const annan = await egenScen(v);
  const lagen: Readonly<Record<string, string>> = {
    återkallad: 'UPDATE publish.operator_scenes SET revoked_at = now() WHERE scene_id = $1',
    avvecklad: "UPDATE studio.scenes SET status = 'retired' WHERE id = $1",
  };
  for (const [vad, sats] of Object.entries(lagen)) {
    const scen = await egenScen(v, { bolag: [A] });
    await laggPaScen(v, oppet, scen.sceneId);
    // Dealern, bakgrunden och bordet är nya. Som bolagets eget val hade det nekats.
    await nyScenversion(v, scen.sceneId, 2, { dealerUr: scen2, backgroundId: annan.backgroundId, tableDesignId: annan.tableDesignId });
    await v.admin.query(sats, [scen.sceneId]);
    const { foljda } = await folj(v, aktor, till(scen, 2));
    assert.deepEqual(foljda.map(({ spel }) => spel.id), [oppet], vad);
    assert.equal((await nu(v, oppet)).version.scene_version, 2, vad);
    assert.equal(await utfall(() => skriver(v, (tx) => publiceraVersion(tx, admin, publicering({ gameId: pausat, scenprov: till(scen, 2).scenprov })))),
      'scen_ej_tilldelad', vad);
  }
});

test('ett spel som redan står på numret hoppas över, och utan spel blir svaret tomt', async (t) => {
  const v = await varld(t);
  const aktor = await utvecklaren(v);
  const fore = await nu(v, oppet);
  const { foljda } = await folj(v, aktor);
  assert.deepEqual(foljda.map(({ spel }) => spel.id), [pausat]);
  assert.deepEqual(await nu(v, oppet), fore);

  const [allt, tom] = [await avtryck(v), await egenScen(v, { bolag: [A] })];
  const inget = { foljda: [], upprepad: false };
  assert.deepEqual(await folj(v, aktor), inget, 'alla står på numret');
  assert.deepEqual(await folj(v, aktor, till(tom, 1)), inget, 'scenen har inga spel');
  assert.deepEqual({ ...await avtryck(v) as object, tilldelningar: null }, { ...allt as object, tilldelningar: null });
});

test('nästa nummer räknas från den högsta versionen, inte från pekaren', async (t) => {
  const v = await varld(t);
  await laggPaScen(v, pausat, scen1);
  await v.admin.query(
    `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(n, jsonb_build_object('version', 7, 'request_id', gen_random_uuid()))).*
     FROM publish.game_versions n WHERE n.game_id = $1 AND n.version = 1`, [pausat]);
  const { foljda: [foljt] } = await folj(v, await utvecklaren(v));
  assert.deepEqual([foljt!.version, foljt!.spel.version], [8, 8]);
  assert.equal((await nu(v, pausat)).version.limit_preset, 'prive', 'innehållet kommer ur den nuvarande');
});

// Bordet byts ----------------------------------------------------------------------------------------------------

/** Ett spel med ett eget bord i form-1, på en scen vars versioner går docka, film i form-2, film i form-3 och docka. */
async function medFilm(t: TestContext, eget = true): Promise<{ v: Varld; aktor: Aktor; scen: Scen; bord: string; former: Bordsformer }> {
  const v = await varld(t);
  const scen = await egenScen(v, { bolag: [A] });
  const { tableDesignId: bord } = await egenScen(v, { bolag: [A], bordsform: 'form-1' });
  await laggPaScen(v, oppet, scen.sceneId, { tableDesignId: eget ? bord : null });
  for (const [nr, bordsform] of ['form-2', 'form-3', 'form-1'].entries()) {
    const film = await egenScen(v, { dealer: 'film', bordsform });
    await nyScenversion(v, scen.sceneId, nr + 2, { dealerUr: film.sceneId, tableDesignId: film.tableDesignId });
  }
  await nyScenversion(v, scen.sceneId, 5);
  return { v, aktor: await utvecklaren(v), scen, bord, former: { [bord]: 'form-1' } };
}
const film = (bordsform: string): Partial<Scenprov> => ({ dealer: 'film', bordsform });

test('bordet byts till scenens när filmen har en annan form, ligger kvar sparat och kommer tillbaka', async (t) => {
  const { v, aktor, scen, bord, former: bordsformer } = await medFilm(t);
  const steg = async (sceneVersion: number, andrat: Partial<Scenprov>, former: Bordsformer = bordsformer) => {
    const { foljda } = await folj(v, aktor, { ...till(scen, sceneVersion, andrat), bordsformer: former });
    return [foljda.map(({ bordBytt }) => bordBytt), await borden(v, oppet)];
  };
  assert.deepEqual(await steg(2, film('form-2')), [[true], [2, null, bord]], 'docka till film');
  assert.deepEqual((await laser(v, (tx) => lasSpelMedScen(tx, aktor, scen.sceneId))).map((ett) => [ett.tableDesignId, ett.ownTableDesignId]), [[null, bord]]);
  assert.deepEqual(await steg(3, film('form-3')), [[true], [3, null, bord]], 'till ännu en film');
  assert.deepEqual(await steg(4, film('form-1')), [[false], [4, bord, null]], 'till en film i bordets form');
});

test('en docka och en stillbild tar tillbaka det sparade bordet, och ingen form behövs', async (t) => {
  const { v, aktor, scen, bord, former: bordsformer } = await medFilm(t);
  await folj(v, aktor, { ...till(scen, 3, film('form-3')), bordsformer });
  await folj(v, aktor, till(scen, 5, { bordsform: 'form-9' }));
  assert.deepEqual(await borden(v, oppet), [5, bord, null], 'docka');

  const bild = await egenScen(v, { dealer: 'stillbild' });
  await nyScenversion(v, scen.sceneId, 6, { dealerUr: bild.sceneId });
  await folj(v, aktor, till(scen, 6, { dealer: 'stillbild', bordsform: 'form-9' }));
  assert.deepEqual(await borden(v, oppet), [6, bord, null], 'stillbild');
});

test('bolagets egen publicering med scenens bord släpper inte det sparade, men scenens bord valt med id gör det', async (t) => {
  const { v, aktor, scen, bord, former: bordsformer } = await medFilm(t);
  const admin = await v.aktor('aAdmin');
  const { rows: [film2] } = await v.admin.query('SELECT table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 AND version = 2', [scen.sceneId]);
  const scenens = film2!.bord as string;
  const publicera = async (tableDesignId: string | null) => {
    const expectedRevision = (await nu(v, oppet)).spel.revision as number;
    await skriver(v, (tx) => publiceraVersion(tx, admin, publicering({
      gameId: oppet, expectedRevision, backgroundId: null, tableDesignId,
      scenprov: scenprov({ sceneId: scen.sceneId, sceneVersion: 2, ...film('form-2'), valtBordsform: tableDesignId && 'form-2' }),
    })));
  };

  await folj(v, aktor, { ...till(scen, 2, film('form-2')), bordsformer });
  await publicera(null);
  assert.deepEqual(await borden(v, oppet), [2, null, bord], 'null är inget nytt val');
  await publicera(scenens);
  assert.deepEqual(await borden(v, oppet), [2, scenens, null], 'scenens bord med id');
  await folj(v, aktor, till(scen, 5));
  assert.deepEqual(await borden(v, oppet), [5, scenens, null], 'det gamla bordet kommer inte tillbaka');
});

test('ett bord i filmens form är orört, och utan eget bord används scenens och inget sparas', async (t) => {
  const { v, aktor, scen, bord, former: bordsformer } = await medFilm(t);
  const { foljda } = await folj(v, aktor, { ...till(scen, 4, film('form-1')), bordsformer });
  assert.deepEqual([foljda[0]!.bordBytt, await borden(v, oppet)], [false, [4, bord, null]]);

  const utan = await medFilm(t, false);
  const svar = await folj(utan.v, utan.aktor, till(utan.scen, 2, film('form-2')));
  assert.deepEqual([svar.foljda[0]!.bordBytt, await borden(utan.v, oppet)], [false, [2, null, null]]);
});

// Felen ----------------------------------------------------------------------------------------------------------

test('okänd scen, fel form och ett bevis som inte stämmer nekas utan att något är skrivet', async () => {
  const nej = (kod: string, andrat: Partial<Foljande>, vad: string) => nekas(delad, scout, kod, andrat, vad);
  await nej('saknas', till({ sceneId: OKANT }, 2), 'en okänd scen');
  for (const sceneId of ['x', '', undefined as unknown as string]) await nej('saknas', { sceneId, scenprov: scenprov() }, `scenen ${sceneId}`);
  for (const nyckel of ['x', '', undefined as unknown as string]) await nej('ogiltigt', { requestId: nyckel }, `nyckeln ${nyckel}`);

  const inte: Readonly<Record<string, Partial<Record<keyof Scenprov, unknown>>>> = {
    'inte godkänd': { godkand: false }, 'nästan godkänd': { godkand: 'true' }, 'spärrad': { rattighet: 'blocked' }, 'ett okänt nummer': { sceneVersion: 9 },
  };
  for (const [vad, andrat] of Object.entries(inte)) await nej('scen_ej_godkand', till({ sceneId: scen1 }, 2, andrat as Partial<Scenprov>), vad);

  const fel: Readonly<Record<string, Partial<Record<keyof Scenprov, unknown>>>> = {
    'en annan scen': { sceneId: scen2 }, 'ett valt bord': { valtBordsform: 'form-1' }, 'fel slag': { dealer: 'film' }, 'stillbild': { dealer: 'stillbild' },
    'inget nummer': { sceneVersion: undefined }, 'numret noll': { sceneVersion: 0 }, 'ingen form': { bordsform: '' }, 'okänd rättighet': { rattighet: 'ok' },
  };
  for (const [vad, andrat] of Object.entries(fel)) await nej('ogiltigt', till({ sceneId: scen1 }, 2, andrat as Partial<Scenprov>), vad);
  for (const inget of [undefined, null, {}, 'scen']) await nej('ogiltigt', { sceneId: scen1, scenprov: inget as unknown as Scenprov }, String(inget));

  const former: readonly unknown[] = [
    undefined, null, 'x', [], ['form-1'], { x: 'form-1' }, { [scen1]: '' }, { [scen1]: 1 }, { [scen1]: null }, { [A.toUpperCase()]: 'form-1' },
  ];
  for (const bordsformer of former) await nej('ogiltigt', { bordsformer: bordsformer as Bordsformer }, `formerna ${JSON.stringify(bordsformer)}`);
});

test('ett spel med ett högre scennummer och ett bord utan form ger inaktuell, och inget av spelen följer', async (t) => {
  const v = await varld(t);
  const aktor = await utvecklaren(v);
  // Det öppna spelet står på den andra versionen, det pausade på den första.
  await nyScenversion(v, scen1, 3);
  await laggPaScen(v, oppet, scen1, { sceneVersion: 3 });
  await nekas(v, aktor, 'inaktuell', {}, 'ett högre nummer');

  const { v: w, aktor: scouten, scen, bord, former } = await medFilm(t);
  await laggPaScen(w, pausat, scen.sceneId);
  const begaran = till(scen, 2, film('form-2'));
  await nekas(w, scouten, 'inaktuell', begaran, 'bordet saknar form');
  await nekas(w, scouten, 'inaktuell', { ...begaran, bordsformer: { [scen.tableDesignId]: 'form-1' } }, 'bara ett annat bord har form');
  // Det sparade bordet räknas som bolagets, också när scenens används.
  await folj(w, scouten, { ...begaran, bordsformer: former });
  assert.deepEqual(await borden(w, oppet), [2, null, bord]);
  await nekas(w, scouten, 'inaktuell', till(scen, 3, film('form-3')), 'det sparade bordet saknar form');
});

test('ett fel i det sista spelet lämnar inget av de andra', async (t) => {
  const { v, aktor, scen, spelen } = await medSpel(t);
  const sista = spelen.at(-1)!;
  const fore = await avtryck(v);
  for (const [tabell, kolumn] of [['publish.game_versions', 'game_id'], ['publish.games', 'id'], ['identity.journal', 'subject_id']] as const) {
    await v.admin.query(`ALTER TABLE ${tabell} ADD CONSTRAINT prov_sparr CHECK (${kolumn}::text <> '${sista}') NOT VALID`);
    try {
      await assert.rejects(folj(v, aktor, till(scen, 2)), (fel) => {
        assert.equal(saktDatabasfel(fel).regel, 'prov_sparr', tabell);
        return true;
      });
    } finally {
      await v.admin.query(`ALTER TABLE ${tabell} DROP CONSTRAINT prov_sparr`);
    }
    assert.deepEqual(await avtryck(v), fore, tabell);
  }

  // Det sista spelets nyckel står redan på en rad i ett spel som aldrig har haft scenen.
  const frammande = await nyttSpel(v, A, 'Utan scenen');
  await v.admin.query(
    `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(n, jsonb_build_object('game_id', $2::uuid, 'request_id', $3::uuid))).*
     FROM publish.game_versions n WHERE n.game_id = $1 AND n.version = 1`, [oppet, frammande, spelnyckel(requestId, sista)]);
  await nekas(v, aktor, 'nyckel_anvand', { ...till(scen, 2), requestId }, 'en krock i det sista spelet');
  assert.equal((await folj(v, aktor, till(scen, 2))).foljda.length, spelen.length);
});

// Samma nyckel ---------------------------------------------------------------------------------------------------

test('samma begäran igen ger samma spel och versioner och skriver inget, också när spelen har gått vidare', async (t) => {
  const { v, aktor, scen, bord, former: bordsformer } = await medFilm(t);
  const [admin, chef] = [await v.aktor('aAdmin'), await v.aktor('scout')];
  await laggPaScen(v, pausat, scen.sceneId);
  const begaran = { ...till(scen, 2, film('form-2')), bordsformer, requestId };
  const forsta = await folj(v, aktor, begaran);
  assert.deepEqual(forsta.foljda.map(({ spel, bordBytt }) => [spel.id, bordBytt]), [[oppet, true], [pausat, false]]);

  const igen = async (vad: string, andrat: Partial<Foljande> = {}): Promise<Svar> => {
    const fore = await avtryck(v);
    const svar = await folj(v, aktor, { ...begaran, ...andrat });
    assert.deepEqual(await avtryck(v), fore, `${vad}: något är skrivet`);
    assert.equal(svar.upprepad, true, vad);
    assert.deepEqual(svar.foljda.map(({ spel, version, bordBytt }) => [spel.id, version, bordBytt]),
      forsta.foljda.map(({ spel, version, bordBytt }) => [spel.id, version, bordBytt]), vad);
    return svar;
  };
  assert.deepEqual(await igen('direkt'), { ...forsta, upprepad: true });
  // Bara scenen och numret räknas: godkännandet och formerna kan ha ändrats.
  await igen('versaler, utan godkännande och former', {
    requestId: requestId.toUpperCase(), scenprov: scenprov({ ...begaran.scenprov, godkand: false }), bordsformer: {},
  });

  const publicera = (andrat: Parameters<typeof publicering>[0]) => skriver(v, (tx) => publiceraVersion(tx, admin, publicering(andrat)));
  const revision = async (gameId: string): Promise<number> => (await nu(v, gameId)).spel.revision as number;
  await publicera({ gameId: oppet, expectedRevision: await revision(oppet), scenprov: begaran.scenprov });
  assert.equal((await igen('bolaget har publicerat')).foljda[0]!.spel.version, forsta.foljda[0]!.version + 1);
  await publicera({ gameId: oppet, expectedRevision: await revision(oppet) });
  await publicera({ gameId: pausat, expectedRevision: await revision(pausat) });
  await igen('inget spel visar scenen längre');
  await skriver(v, async (tx) => {
    const val = { operatorId: A, gameId: pausat };
    await taBortSpel(tx, chef, { ...val, namn: 'Spel A2', kvitto: (await provaBorttagning(tx, chef, val)).kvitto, requestId: OKANT });
  });
  assert.equal((await igen('ett av spelen är borttaget')).foljda[1]!.spel.lage, 'removed');
  assert.deepEqual((await v.admin.query('SELECT own_table_design_id AS bord FROM publish.game_versions WHERE request_id = $1', [spelnyckel(requestId, oppet)])).rows,
    [{ bord }]);

  // Samma nyckel med något annat.
  await nekas(v, aktor, 'nyckel_anvand', { ...begaran, ...till(scen, 3, film('form-3')) }, 'ett annat scennummer');
  await nekas(v, aktor, 'nyckel_anvand', { ...begaran, scenprov: undefined as unknown as Scenprov }, 'inget bevis');
  await nekas(v, aktor, 'nyckel_anvand', { requestId }, 'en annan scen som samma spel visar');
});

test('nycklarna är olika per spel och begäran, och alltid ett uuid', () => {
  const alla = [requestId, OKANT].flatMap((begaran) => [oppet, pausat].map((spel) => spelnyckel(begaran, spel)));
  assert.equal(new Set([...alla, requestId, OKANT]).size, 6);
  for (const nyckel of alla) assert.match(nyckel, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(alla[0], spelnyckel(requestId, oppet));
});

// Bolagsgränsen --------------------------------------------------------------------------------------------------

test('en administratör vars bolag är det enda med scenen nekas ändå, i båda dörrarna, och vyn Chef får bara läsa', async () => {
  const [admin, chef] = [await delad.aktor('aAdmin'), await delad.aktor('scout')];
  assert.deepEqual((await laser(delad, (tx) => lasSpelMedScen(tx, chef, scen1))).map(({ bolag }) => bolag.id), [A, A]);
  await nekas(delad, admin, 'nekad', {});
  assert.equal(await utfall(() => laser(delad, (tx) => lasSpelMedScen(tx, admin, scen1))), 'nekad');
  // Samma svar oavsett om scenen finns, och vad begäran än bär.
  for (const aktor of [admin, chef, await delad.aktor('a1')]) {
    for (const andrat of [{}, till({ sceneId: OKANT }, 2), { sceneId: 'x' }, { scenprov: undefined as unknown as Scenprov }]) {
      await nekas(delad, aktor, 'nekad', andrat, `${aktor.slag} ${JSON.stringify(andrat)}`);
    }
  }
});

test('varje bolag ser bara sin egen rad i journalen, utan de andra bolagens spel', async (t) => {
  const { v, aktor, scen, spelen } = await medSpel(t);
  await folj(v, aktor, till(scen, 2));
  for (const [vem, operatorId, egna] of [['aAdmin', A, spelen.slice(0, 3)], ['bAdmin', B, [bOppet]]] as const) {
    const person = await v.aktor(vem);
    const { rader } = await laser(v, (tx) => lasJournal(tx, person, { operatorId, urval: 'allt' }));
    const foljda = rader.filter(({ handling }) => handling === 'game.followed');
    assert.deepEqual(foljda.map(({ id }) => id).sort(), [...egna].sort(), vem);
    for (const { detalj } of foljda) assert.deepEqual(Object.keys(detalj).sort(), ['av', 'sceneId', 'sceneVersion', 'version']);
  }
  const lasare = await v.aktor('aLasare');
  const { rader } = await laser(v, (tx) => lasJournal(tx, lasare, { operatorId: A, urval: 'publiceringar' }));
  assert.ok(!rader.some(({ handling }) => handling === 'game.followed'), 'läsaren ser bara publiceringarna');
});

test('behörighetsraderna för spelen som följer scenen', () => provaRader(delad, RADER));

test('utan raden i journalen är inget skrivet', async () => provaJournalfel(delad, RADER));

test('rollen studio får läsa listan och låta spelen följa', async (t) => {
  const { v, aktor, scen, spelen } = await medSpel(t);
  const pool = v.som('studio');
  const lista = await transaktion(pool, (tx) => lasSpelMedScen(tx, aktor, scen.sceneId), { lage: 'las' });
  assert.deepEqual(lista.map(({ spel }) => spel.id), spelen);
  const { foljda } = await transaktion(pool, (tx) => foljScenen(tx, aktor, foljande({ ...till(scen, 2), requestId })));
  assert.deepEqual(foljda.map(({ spel }) => spel.id), spelen);
  assert.equal((await transaktion(pool, (tx) => foljScenen(tx, aktor, foljande({ ...till(scen, 2), requestId })))).upprepad, true);
});

// Låsordningen ---------------------------------------------------------------------------------------------------

const arLas = (sql: string): boolean => /pg_advisory|FOR (?:NO KEY )?(?:UPDATE|SHARE)/.test(sql);

test('alla bolagens lås tas i id-ordning, före kontots, och inget lås tas efter det', async (t) => {
  const { v, aktor, scen } = await medSpel(t);
  // Namnordningen är tvärtom mot id-ordningen.
  await v.admin.query("UPDATE identity.operators SET name = CASE id WHEN $1::uuid THEN 'Bolag Y' WHEN $2::uuid THEN 'Bolag X' ELSE name END", [A, B]);
  const { pool, satser, varden } = avlyssnad(v.webb);
  await transaktion(pool, (tx) => foljScenen(tx, aktor, foljande(till(scen, 2))));

  const bolagslas = satser.flatMap((sql, nr) => (sql.includes('pg_advisory_xact_lock(1, ') ? [{ nr, id: varden[nr]?.[0] }] : []));
  assert.deepEqual(bolagslas.map(({ id }) => id), [A, B, C]);
  const kontot = satser.findIndex((sql) => sql.includes('FROM identity.accounts'));
  assert.ok(kontot > bolagslas.at(-1)!.nr, 'kontot läses efter det sista bolagslåset');
  const forstaSkrivning = satser.findIndex((sql) => /^\s*(?:INSERT|UPDATE)/.test(sql));
  const session = satser.findLastIndex((sql) => sql.includes('FROM identity.sessions'));
  assert.ok(session > 0 && session < forstaSkrivning);
  assert.deepEqual(satser.slice(session + 1).filter(arLas), [], 'inget lås efter behörigheten');
  // Formerna kommer som argument, aldrig ur bordens egen tabell.
  assert.deepEqual(satser.filter((sql) => /studio\.(?:table_designs|backgrounds)/.test(sql)), []);
});

test('den som inte är Scout nekas innan något läses eller låses', async () => {
  for (const vem of ['aAdmin', 'aLasare', 'a1'] as const) {
    const { pool, satser } = avlyssnad(delad.webb);
    const aktor = await delad.aktor(vem);
    assert.equal(await utfall(() => transaktion(pool, (tx) => foljScenen(tx, aktor, foljande()))), 'nekad');
    assert.deepEqual(satser.map((sql) => sql.split(/[ ;]/, 1)[0]), ['BEGIN', 'ROLLBACK'], vem);
  }
});

test('anroparen har låst alla bolagen eller inget: annars inaktuell, utan ett lås till och utan att något är skrivet', async (t) => {
  const { v, aktor, scen, spelen } = await medSpel(t);
  const chef = await v.aktor('scout');
  type Fore = (tx: Tx) => Promise<unknown>;
  const lasta = (...bolag: readonly string[]): Fore => async (tx) => {
    for (const id of bolag) await lasBolagEnsam(tx, id);
  };
  const ratten: Fore = (tx) => kravBehorighet(tx, aktor, null, 'spel.publicera');
  const medLas = async (vem: Aktor, ...fore: readonly Fore[]) => {
    const { pool, satser, varden } = avlyssnad(v.webb);
    let innan = 0;
    const kod = await utfall(() => transaktion(pool, async (tx) => {
      for (const en of fore) await en(tx);
      innan = satser.length;
      return foljScenen(tx, vem, foljande({ ...till(scen, 2), requestId }));
    }));
    const nyaLas = satser.flatMap((sql, nr) => (nr >= innan && sql.includes('pg_advisory_xact_lock(1, ') ? [varden[nr]?.[0]] : []));
    return { kod, nyaLas };
  };

  const allt = await avtryck(v);
  const halva: Readonly<Record<string, readonly Fore[]>> = {
    'bara bolag A': [lasta(A)], 'bolag A och kontot': [lasta(A), ratten], 'alla utom det sista': [lasta(A, B), ratten],
    'bara kontot': [ratten], 'ett bolag som inte har scenen': [lasta(OKANT)],
  };
  for (const [vad, fore] of Object.entries(halva)) assert.deepEqual(await medLas(aktor, ...fore), { kod: 'inaktuell', nyaLas: [] }, vad);
  // Rätten går före, så att den som saknar den aldrig får veta att ett bolag har tillkommit.
  assert.deepEqual(await medLas(chef, lasta(A)), { kod: 'nekad', nyaLas: [] });
  assert.deepEqual(await medLas(aktor, (tx) => lasBolagDelat(tx, [A, B, C])), { kod: 'lagring', nyaLas: [] }, 'ett delat lås räcker inte');
  assert.deepEqual(await avtryck(v), allt);

  // Så som Lägg ut gör: alla bolagen, rätten, och sedan spelen.
  assert.deepEqual(await medLas(aktor, lasta(A, B, C), ratten), { kod: 'ja', nyaLas: [] });
  for (const gameId of spelen) assert.equal((await nu(v, gameId)).version.scene_version, 2);
});
