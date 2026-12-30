// Grunden som delarna bygger på: öppna bolaget, läsa och spara spelet, namnet, nyckeln, villkoret spelbart och hjälpen.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Aktor, Ratt } from '@scout/grund-bolag';
import { kravBehorighet, lasBolagEnsam } from '@scout/grund-bolag';
import { SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { PubliceringsFel } from '../fel.ts';
import {
  type Andring, kravNyckel, kravRevision, kravSpel, lasSpel, medLagringsfel, oppnaAlla, oppnaBolag, sparaSpel, stadatNamn, tolkaId,
} from '../lagring/gemensamt.ts';
import { SPELBART } from '../lagring/spelbart.ts';
import {
  avlyssnad, avtryck, type Behorighetsrad, egenScen, journalen, laser, provaJournalfel, provaRader, skriver, utfall, varld,
} from './hjalp.ts';

const { a: A, b: B, avstangt } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const requestId = '00000000-0000-4000-8000-0000000000be';
const RAD = { handling: 'game.renamed', detalj: { prov: true }, requestId } as const;

// Proven som skriver får en egen värld. Den här delas av dem som bara läser eller rullar tillbaka.
const v = await varld({ after } as unknown as TestContext);
const aAdmin = await v.aktor('aAdmin');

/** Öppnar bolag A, läser spelet och sparar ändringen. */
const andra = (tx: Tx, aktor: Aktor, gameId: string, till: Andring) =>
  oppnaBolag(tx, aktor, A, 'spel.adress')
    .then(() => kravSpel(tx, { operatorId: A, gameId }))
    .then((spel) => sparaSpel(tx, aktor, spel, till, RAD));

test('id:n görs om till gemener, och ett id eller en nyckel med fel form når aldrig databasen', async () => {
  assert.equal(tolkaId(A.toUpperCase()), A);
  assert.equal(kravNyckel(requestId.toUpperCase()), requestId);
  for (const varde of ['', 'x', `${A}\n`, `{${A}}`, A.replaceAll('-', ''), null, 7]) {
    assert.equal(tolkaId(varde), null, String(varde));
    assert.throws(() => kravNyckel(varde as string), { name: 'PubliceringsFel', kod: 'ogiltigt', status: 422 }, String(varde));
  }
});

test('spelets namn: trimmat, 1 till 100 tecken, och inget som inte syns', () => {
  assert.equal(stadatNamn('  Kvällsbordet \u00a0'), 'Kvällsbordet');
  // Tecken räknas, inte halva teckenpar.
  assert.equal(stadatNamn('🂡'.repeat(100)), '🂡'.repeat(100));
  const nekade: Readonly<Record<string, unknown>> = {
    'tomt': '', 'bara blanksteg': '   ', 'för långt': 'x'.repeat(101), 'styrtecken': 'Bord\u0007', 'radbrytning': 'Bord\n1',
    'radbrytare': 'Bord\u20281', 'styckebrytare': 'Bord\u20291', 'osynligt tecken': 'Bo\u200brd', 'omvänd skrift': 'Bord\u202e1',
    'halvt teckenpar': 'Bord\ud83c', 'inte text': 7, 'saknas': undefined,
  };
  for (const [vad, varde] of Object.entries(nekade)) {
    assert.throws(() => stadatNamn(varde), { name: 'PubliceringsFel', kod: 'ogiltigt' }, vad);
  }
});

test('ett annat bolags spel, ett okänt och ett trasigt id ger samma svar', async () => {
  const svar = await laser(v, async (tx) => {
    const fel: unknown[] = [];
    for (const gameId of [bOppet, OKANT, 'x']) {
      assert.equal(await lasSpel(tx, { operatorId: A, gameId }), null, gameId);
      await kravSpel(tx, { operatorId: A, gameId }).catch((ett: SakertFel) => fel.push([ett.name, ett.kod, ett.status, ett.message]));
    }
    return fel;
  });
  assert.deepEqual(svar, Array(3).fill(['PubliceringsFel', 'saknas', 404, 'saknas']));
});

test('spelet läses med sin nuvarande adress, och ett borttaget är borttaget bara i sitt eget bolag', async () => {
  await laser(v, async (tx) => {
    assert.deepEqual(await kravSpel(tx, { operatorId: A.toUpperCase(), gameId: oppet.toUpperCase() }), {
      id: oppet, operatorId: A, spel: 'blackjack', namn: 'Spel A1', adress: 'spel-a1', valuta: 'SEK', lage: 'live', pausadAv: null,
      version: 2, revision: 1,
    });
    const borta = await lasSpel(tx, { operatorId: A, gameId: borttaget });
    assert.deepEqual([borta?.lage, borta?.adress], ['removed', '']);
    assert.equal(await utfall(() => kravSpel(tx, { operatorId: A, gameId: borttaget })), 'borttaget');
    assert.equal(await utfall(() => kravSpel(tx, { operatorId: B, gameId: borttaget })), 'saknas');
  });
});

test('bolaget öppnas bara för den som har rätten, och låset tas bara när transaktionen skriver', async () => {
  const oppna = (aktor: Aktor, bolag: string, ratt: Ratt = 'spel.publicera') => async (tx: Tx) => {
    assert.equal(await utfall(() => oppnaBolag(tx, aktor, bolag, ratt)), 'ja');
  };
  const nej = async (aktor: Aktor, bolag: string, ratt: Ratt = 'spel.publicera') =>
    [await utfall(() => skriver(v, oppnaI(aktor, bolag, ratt))), await utfall(() => laser(v, oppnaI(aktor, bolag, ratt)))];
  const oppnaI = (aktor: Aktor, bolag: string, ratt: Ratt) => (tx: Tx) => oppnaBolag(tx, aktor, bolag, ratt);

  await skriver(v, oppna(aAdmin, A));
  await laser(v, oppna(aAdmin, A.toUpperCase()));
  assert.deepEqual(await nej(await v.aktor('aLasare'), A), ['nekad', 'nekad']);
  for (const bolag of [B, avstangt, OKANT, 'x']) assert.deepEqual(await nej(aAdmin, bolag), ['saknas', 'saknas'], bolag);
  // En spelare får nekad också för ett bolag som inte finns.
  for (const bolag of [A, OKANT]) assert.deepEqual(await nej(await v.aktor('a1'), bolag), ['nekad', 'nekad'], bolag);

  const klass1 = (tx: Tx) => tx.query("SELECT classid, mode FROM pg_locks WHERE locktype = 'advisory' AND classid = 1");
  await skriver(v, async (tx) => {
    await oppnaBolag(tx, aAdmin, A, 'spel.publicera');
    assert.deepEqual((await klass1(tx)).rows, [{ classid: 1, mode: 'ExclusiveLock' }]);
  });
  await laser(v, async (tx) => {
    await oppnaBolag(tx, aAdmin, A, 'spel.lasa');
    assert.deepEqual((await klass1(tx)).rows, []);
  });
});

test('sparaSpel höjer revisionen med ett och skriver en rad i journalen', async (t) => {
  const egen = await varld(t);
  const aktor = await egen.aktor('aAdmin');
  const antal = (await journalen(egen)).length;
  const efter = await skriver(egen, (tx) => andra(tx, aktor, pausat, { namn: 'Nytt namn' }));
  assert.deepEqual([efter.namn, efter.lage, efter.pausadAv, efter.revision], ['Nytt namn', 'paused', 'operator', 2]);
  assert.deepEqual(await laser(egen, (tx) => lasSpel(tx, { operatorId: A, gameId: pausat })), efter);
  const nya = (await journalen(egen)).slice(antal);
  assert.equal(nya.length, 1);
  const { id: _id, at: _at, ...rad } = nya[0]!;
  assert.deepEqual(rad, {
    operator_id: A, actor_id: ID.konton.aAdmin, action: 'game.renamed', subject_kind: 'game', subject_id: pausat,
    revision_before: 1, revision_after: 2, detail: { prov: true, av: { slag: 'operator' } }, request_id: requestId,
  });

  // Läget styr pausen och tiden, så att en rad aldrig säger emot sig själv.
  const oppnat = await skriver(egen, (tx) => andra(tx, aktor, pausat, { lage: 'live' }));
  assert.deepEqual([oppnat.lage, oppnat.pausadAv, oppnat.revision], ['live', null, 3]);
  const stangt = await skriver(egen, (tx) => andra(tx, aktor, pausat, { lage: 'paused', pausadAv: 'scout' }));
  assert.deepEqual([stangt.lage, stangt.pausadAv], ['paused', 'scout']);
  const borta = await skriver(egen, (tx) => andra(tx, aktor, pausat, { lage: 'removed' }));
  // Adressen står kvar, så att namnet är upptaget.
  assert.deepEqual([borta.lage, borta.pausadAv, borta.adress, borta.revision], ['removed', null, 'spel-a2', 5]);
  const { rows } = await egen.admin.query('SELECT removed_at IS NOT NULL AS satt FROM publish.games WHERE id = $1', [pausat]);
  assert.deepEqual(rows, [{ satt: true }]);
  assert.equal(await utfall(() => skriver(egen, (tx) => andra(tx, aktor, pausat, { namn: 'Igen' }))), 'borttaget');
});

test('en gammal revision ger inaktuell och skriver inget', async () => {
  const fore = await avtryck(v);
  const spara = (revision: number) => () => skriver(v, async (tx) => {
    await oppnaBolag(tx, aAdmin, A, 'spel.adress');
    const spel = await kravSpel(tx, { operatorId: A, gameId: oppet });
    await sparaSpel(tx, aAdmin, { ...spel, revision }, { namn: 'Gammalt' }, RAD);
  });
  for (const revision of [0, 2]) assert.equal(await utfall(spara(revision)), 'inaktuell', String(revision));
  assert.deepEqual(await avtryck(v), fore);

  const spel = await laser(v, (tx) => kravSpel(tx, { operatorId: A, gameId: oppet }));
  kravRevision(spel, 1);
  for (const fel of [0, 2, '1' as unknown as number, undefined as unknown as number]) {
    assert.throws(() => kravRevision(spel, fel), { kod: 'inaktuell', status: 409 }, String(fel));
  }
});

test('en skrivning utan bolagets lås nekas', async () => {
  const fore = await avtryck(v);
  // Chefen är omläst i varje fall utom det första, så att det inte är journalen som nekar.
  const chef = await v.aktor('scout');
  const fall: Readonly<Record<string, (tx: Tx) => Promise<unknown>>> = {
    'ingenting öppnat': async () => {},
    'bara låset': (tx) => lasBolagEnsam(tx, A),
    'bara behörigheten': (tx) => kravBehorighet(tx, chef, null, 'spel.lasa_alla'),
    'ett annat bolag': (tx) => oppnaBolag(tx, chef, B, 'spel.lage'),
  };
  for (const [vad, oppna] of Object.entries(fall)) {
    await assert.rejects(skriver(v, async (tx) => {
      await oppna(tx);
      await sparaSpel(tx, chef, await kravSpel(tx, { operatorId: A, gameId: oppet }), { namn: 'Utan lås' }, RAD);
    }), { name: 'PubliceringsFel', kod: 'lagring' }, vad);
  }
  assert.deepEqual(await avtryck(v), fore);
});

test('oppnaAlla tar alla bolagslås i id-ordning, sedan kontots, och prövar rätten en gång', async () => {
  const utvecklare = await v.aktor('scout', 'utvecklare');
  const { pool, satser, varden } = avlyssnad(v.webb);
  const osorterade = [avstangt, B.toUpperCase(), A, B, OKANT];
  await transaktion(pool, (tx) => oppnaAlla(tx, utvecklare, osorterade, 'spel.publicera'));
  const platser = (text: string): number[] => satser.flatMap((sql, nr) => (sql.includes(text) ? [nr] : []));
  const lasen = platser('pg_advisory_xact_lock(1, ');
  // Ett lås per bolag, och ett okänt id låses också: det kan bli ett bolag medan någon väntar.
  assert.deepEqual(lasen.map((nr) => varden[nr]![0]), [A, B, avstangt, OKANT].sort());
  const [kontot, ...fler] = platser('FROM identity.accounts');
  assert.ok(kontot !== undefined && kontot > lasen.at(-1)!, 'kontot låses efter alla bolag');
  assert.deepEqual(fler, [], 'rätten prövas en gång');
});

test('efter oppnaAlla går varje bolag i listan att spara i, också ett avstängt, men inget annat', async (t) => {
  const egen = await varld(t);
  const utvecklare = await egen.aktor('scout', 'utvecklare');
  await egen.admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [B]);
  const namnge = (tx: Tx, operatorId: string, gameId: string) =>
    kravSpel(tx, { operatorId, gameId }).then((spel) => sparaSpel(tx, utvecklare, spel, { namn: 'Bytt namn' }, RAD));
  assert.equal(await utfall(() => skriver(egen, (tx) => oppnaBolag(tx, utvecklare, B, 'spel.publicera'))), 'nekad');
  const namnen = await skriver(egen, async (tx) => {
    await oppnaAlla(tx, utvecklare, [B, A], 'spel.publicera');
    return [(await namnge(tx, A, oppet)).namn, (await namnge(tx, B, bOppet)).namn];
  });
  assert.deepEqual(namnen, ['Bytt namn', 'Bytt namn']);

  const fore = await avtryck(egen);
  assert.equal(await utfall(() => skriver(egen, async (tx) => {
    await oppnaAlla(tx, utvecklare, [A], 'spel.publicera');
    await namnge(tx, B, bOppet);
  })), 'lagring', 'ett bolag utanför listan');
  assert.deepEqual(await avtryck(egen), fore);
});

test('oppnaAlla nekar alla utom den som har rätten för alla bolag, också med tom lista, och öppnar då inget', async () => {
  const alla = (aktor: Aktor, ids: readonly string[]) => utfall(() => skriver(v, (tx) => oppnaAlla(tx, aktor, ids, 'spel.publicera')));
  const [chef, lasare, spelare] = [await v.aktor('scout', 'chef'), await v.aktor('aLasare'), await v.aktor('a1')];
  for (const ids of [[], [A]]) {
    for (const aktor of [aAdmin, lasare, spelare, chef]) assert.equal(await alla(aktor, ids), 'nekad', `${aktor.slag}, ${ids.length}`);
    assert.equal(await alla(await v.aktor('scout', 'utvecklare'), ids), 'ja');
  }
  // Den som fångar nejet kan ändå inte spara.
  await assert.rejects(skriver(v, async (tx) => {
    assert.equal(await utfall(() => oppnaAlla(tx, chef, [A], 'spel.publicera')), 'nekad');
    await sparaSpel(tx, chef, await kravSpel(tx, { operatorId: A, gameId: oppet }), { namn: 'Utan rätt' }, RAD);
  }), { name: 'PubliceringsFel', kod: 'lagring' });
  // En läsande transaktion har inga lås.
  const utvecklare = await v.aktor('scout', 'utvecklare');
  assert.equal(await utfall(() => laser(v, (tx) => oppnaAlla(tx, utvecklare, [A], 'spel.publicera'))), 'lagring');
});

test('SPELBART: aktivt bolag, öppet spel, en version och en känd speltyp', async (t) => {
  const { admin } = await varld(t);
  const spelbara = async (): Promise<unknown[]> => (await admin.query<{ id: string }>(
    `SELECT g.id FROM publish.games g JOIN identity.operators o ON o.id = g.operator_id WHERE ${SPELBART} ORDER BY g.id`)).rows.map(({ id }) => id);
  assert.deepEqual(await spelbara(), [oppet, bOppet]);
  // En återkallad scen ändrar inget.
  await admin.query('UPDATE publish.operator_scenes SET revoked_at = now()');
  assert.deepEqual(await spelbara(), [oppet, bOppet]);
  await admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [B]);
  assert.deepEqual(await spelbara(), [oppet]);
  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'scout' WHERE id = $1", [oppet]);
  assert.deepEqual(await spelbara(), []);
  // Databasen tillåter en speltyp till, men den går inte att spela än.
  await admin.query("UPDATE publish.games SET status = 'live', paused_by = NULL WHERE id = $1", [pausat]);
  assert.deepEqual(await spelbara(), [pausat]);
  await admin.query("ALTER TABLE publish.games DISABLE TRIGGER USER; UPDATE publish.games SET kind = 'roulette'");
  assert.deepEqual(await spelbara(), []);
});

test('medLagringsfel släpper igenom publiceringens fel och gör allt annat till lagring', async () => {
  assert.equal(await medLagringsfel(async () => 7), 7);
  const eget = new PubliceringsFel('saknas');
  await assert.rejects(medLagringsfel(async () => { throw eget; }), (fel) => fel === eget);
  await assert.rejects(medLagringsfel(() => v.webb.query('SELECT hemligt FROM publish.games')), (fel: PubliceringsFel) => {
    assert.deepEqual([fel.name, fel.kod, fel.status, fel.message, fel.cause], ['PubliceringsFel', 'lagring', 503, 'lagring', '42703']);
    return true;
  });
});

test('egenScen ger en egen bakgrund och ett eget bord, bara till bolagen som anges', async (t) => {
  const egen = await varld(t);
  const scen = await egenScen(egen, { bolag: [A], bordsform: 'form-2' });
  const { rows } = await egen.admin.query(
    `SELECT s.background_id, s.table_design_id, d.table_shape,
       (SELECT count(*)::int FROM studio.scene_versions x WHERE x.background_id = s.background_id OR x.table_design_id = s.table_design_id) AS antal,
       ARRAY(SELECT operator_id::text FROM publish.operator_scenes o WHERE o.scene_id = s.scene_id) AS bolag
     FROM studio.scene_versions s JOIN studio.table_designs d ON d.id = s.table_design_id WHERE s.scene_id = $1 AND s.version = $2`,
    [scen.sceneId, scen.sceneVersion]);
  assert.deepEqual(rows, [
    { background_id: scen.backgroundId, table_design_id: scen.tableDesignId, table_shape: 'form-2', antal: 1, bolag: [A] },
  ]);
});

// Hjälpen: raderna i de andra provfilerna går bara att lita på om en felaktig rad fäller dem.
const NAMNBYTE: Behorighetsrad = {
  namn: 'namnbyte', handling: 'game.renamed', medSpel: true,
  svar: { aAdmin: 'ja', aLasare: 'nekad', bAdmin: 'saknas', chef: 'nekad', utvecklare: 'ja', spelare: 'nekad' },
  gor: (tx, aktor, { gameId }) => andra(tx, aktor, gameId, { namn: 'Bytt namn' }),
};

test('provaRader går igenom för rätt svar och faller för en rad med fel svar', async () => {
  const fore = await avtryck(v);
  await provaRader(v, [NAMNBYTE]);
  assert.deepEqual(await avtryck(v), fore, 'raderna rullas tillbaka');
  await assert.rejects(provaRader(v, []), assert.AssertionError);
  await assert.rejects(provaRader(v, [{ ...NAMNBYTE, medSpel: false, svar: { ...NAMNBYTE.svar, aLasare: 'ja' } }]), assert.AssertionError);
  await assert.rejects(provaRader(v, [{ ...NAMNBYTE, medSpel: false, svar: { ...NAMNBYTE.svar, chef: 'saknas' } }]), assert.AssertionError);
  // En funktion som säger att ett annat bolags spel finns, och en som läser spelet utan bolaget.
  const skvallrar: Behorighetsrad['gor'] = async (tx, aktor, val) => {
    await oppnaBolag(tx, aktor, val.operatorId, 'spel.adress');
    if (val.gameId === bOppet) throw new PubliceringsFel('nekad');
    return kravSpel(tx, val);
  };
  await assert.rejects(provaRader(v, [{ ...NAMNBYTE, gor: skvallrar }]), /syns i svaret/);
  const utanSpel: Behorighetsrad['gor'] = (tx, aktor, val) => oppnaBolag(tx, aktor, val.operatorId, 'spel.adress');
  await assert.rejects(provaRader(v, [{ ...NAMNBYTE, gor: utanSpel }]), /ett annat bolags spel/);
  // Ett fel som inte är säkert är aldrig ett svar.
  await assert.rejects(provaRader(v, [{ ...NAMNBYTE, gor: async () => { throw new TypeError('trasig'); } }]), TypeError);
});

test('provaJournalfel går igenom för rätt rad och faller utan rad, med fel rad och med en rad för mycket', async () => {
  const fore = await avtryck(v);
  await provaJournalfel(v, [NAMNBYTE, { ...NAMNBYTE, handling: ['game.renamed'] }]);
  const utanRad: Behorighetsrad['gor'] = (tx, aktor, val) => oppnaBolag(tx, aktor, val.operatorId, 'spel.adress');
  await assert.rejects(provaJournalfel(v, [{ ...NAMNBYTE, gor: utanRad }]), assert.AssertionError);
  await assert.rejects(provaJournalfel(v, [{ ...NAMNBYTE, handling: 'game.address' }]), /raderna i journalen/);
  const tvaRader: Behorighetsrad['gor'] = async (tx, aktor, val) => {
    await andra(tx, aktor, val.gameId, { namn: 'Ett' });
    await andra(tx, aktor, val.gameId, { namn: 'Två' });
  };
  await assert.rejects(provaJournalfel(v, [{ ...NAMNBYTE, gor: tvaRader }]), /raderna i journalen/);
  await provaJournalfel(v, [{ ...NAMNBYTE, gor: tvaRader, handling: ['game.renamed', 'game.renamed'] }]);
  await assert.rejects(provaJournalfel(v, [{ ...NAMNBYTE, handling: null }]), assert.AssertionError);
  assert.deepEqual(await avtryck(v), fore, 'inget är kvar, och spärren är borta');
});
