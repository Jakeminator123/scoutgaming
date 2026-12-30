// Bolagens scener: ett eller flera bolag i samma anrop, återkalla och ge tillbaka, och låsen i id-ordning.
// Behörighetsraderna för tilldelningen körs i lage.test.ts, tillsammans med lägets.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { transaktion } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { SPELBART } from '../lagring/spelbart.ts';
import { aterkallaScen, lasTilldelade, tilldelaScen } from '../lagring/tilldelning.ts';
import { avtryck, egenScen, journalen, laser, skriver, utfall, type Varld, vantarPaLas, varld } from './hjalp.ts';

const { a: A, b: B, avstangt, scout: HUS } = ID.bolag;
const { scen1, scen2 } = ID.scener;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const requestId = '00000000-0000-4000-8000-0000000000be';

// Proven som skriver får en egen värld. Den här delas av dem som bara nekas eller läser.
const v = await varld({ after } as unknown as TestContext);

/** Scout i vyn Utvecklare, som trycker Lägg ut. */
const tilldela = async (varlden: Varld, operatorIds: readonly string[], sceneId: string): Promise<void> => {
  const aktor = await varlden.aktor('scout', 'utvecklare');
  return skriver(varlden, (tx) => tilldelaScen(tx, aktor, { operatorIds, sceneId, requestId }));
};
/** Scout i vyn Chef. */
const aterkalla = async (varlden: Varld, operatorId: string, sceneId: string): Promise<void> => {
  const aktor = await varlden.aktor('scout');
  return skriver(varlden, (tx) => aterkallaScen(tx, aktor, { operatorId, sceneId, requestId }));
};
const rader = async (varlden: Varld, sceneId: string): Promise<readonly Rad[]> => (await varlden.admin.query(
  'SELECT operator_id, granted_by, revoked_at IS NULL AS gallande FROM publish.operator_scenes WHERE scene_id = $1 ORDER BY operator_id', [sceneId],
)).rows;
const iJournalen = async (varlden: Varld): Promise<unknown[]> =>
  (await journalen(varlden)).map((rad) => [rad.action, rad.operator_id, rad.subject_id]);

async function oandrat(kod: string, gor: () => Promise<unknown>, vad: string): Promise<void> {
  const fore = await avtryck(v);
  assert.equal(await utfall(gor), kod, vad);
  assert.deepEqual(await avtryck(v), fore, `${vad}: inget ändrat`);
}

test('tre bolag i ett anrop ger tre rader och tre journalrader, och en upprepning ändrar inget', async (t) => {
  const egen = await varld(t);
  const { sceneId } = await egenScen(egen);
  const fore = (await avtryck(egen)) as { spel: unknown };
  // Versaler och dubbletter är samma bolag, och samma scen.
  await tilldela(egen, [B, A.toUpperCase(), HUS, A, B], sceneId.toUpperCase());
  const granted_by = ID.konton.scout;
  assert.deepEqual(await rader(egen, sceneId), [HUS, A, B].map((operator_id) => ({ operator_id, granted_by, gallande: true })));
  const nya = await journalen(egen);
  assert.deepEqual(nya.map(({ id: _id, at: _at, detail: _detail, ...rad }) => rad), [HUS, A, B].map((operator_id) => ({
    operator_id, actor_id: ID.konton.scout, action: 'scene.assigned', subject_kind: 'scene', subject_id: sceneId,
    revision_before: null, revision_after: null, request_id: requestId,
  })));

  const efter = (await avtryck(egen)) as { spel: unknown };
  assert.deepEqual(efter.spel, fore.spel, 'inget spel ändras');
  await tilldela(egen, [HUS, A, B], sceneId);
  assert.deepEqual(await avtryck(egen), efter);
});

test('bara bolaget som saknar scenen ändras och får en rad i journalen', async (t) => {
  const egen = await varld(t);
  const [fore] = await rader(egen, scen2);
  assert.equal(fore?.operator_id, B);
  await tilldela(egen, [A, B], scen2);
  assert.deepEqual((await rader(egen, scen2)).map((rad) => rad.operator_id), [A, B]);
  assert.deepEqual(await iJournalen(egen), [['scene.assigned', A, scen2]]);
});

test('ett fel för ett enda bolag fäller hela anropet', async () => {
  const { sceneId } = await egenScen(v);
  await oandrat('saknas', () => tilldela(v, [A, B, OKANT], sceneId), 'ett okänt bolag sist');
  await oandrat('saknas', () => tilldela(v, [OKANT, A, B], sceneId), 'ett okänt bolag först');
  await oandrat('saknas', () => tilldela(v, [A, 'x'], sceneId), 'ett id med fel form');
  await oandrat('nekad', () => tilldela(v, [A, B, avstangt], sceneId), 'ett avstängt bolag');
});

test('en tom lista och fler än tusen bolag är ogiltiga, och en trasig nyckel också', async () => {
  await oandrat('ogiltigt', () => tilldela(v, [], scen1), 'tom lista');
  await oandrat('ogiltigt', () => tilldela(v, Array<string>(1_001).fill(A), scen1), '1001 bolag');
  // Tusen går, och bolaget har redan scenen.
  await oandrat('ja', () => tilldela(v, Array<string>(1_000).fill(A), scen1), '1000 bolag');
  const scout = await v.aktor('scout');
  const nyckel = { requestId: 'x' };
  await oandrat('ogiltigt', () => skriver(v, (tx) => tilldelaScen(tx, scout, { operatorIds: [A], sceneId: scen2, ...nyckel })), 'nyckeln, tilldela');
  await oandrat('ogiltigt', () => skriver(v, (tx) => aterkallaScen(tx, scout, { operatorId: A, sceneId: scen1, ...nyckel })), 'nyckeln, återkalla');
});

test('en okänd och en avvecklad scen går inte att tilldela, men en avvecklad går att återkalla', async (t) => {
  await oandrat('saknas', () => tilldela(v, [A], OKANT), 'en okänd scen');
  await oandrat('saknas', () => tilldela(v, [A], 'x'), 'en scen med fel form på id:t');

  const egen = await varld(t);
  await egen.admin.query("UPDATE studio.scenes SET status = 'retired'");
  const fore = await avtryck(egen);
  assert.equal(await utfall(() => tilldela(egen, [A], scen2)), 'saknas');
  // Inte heller när bolaget redan har den.
  assert.equal(await utfall(() => tilldela(egen, [A], scen1)), 'saknas');
  assert.deepEqual(await avtryck(egen), fore);
  await aterkalla(egen, A, scen1);
  assert.deepEqual(await iJournalen(egen), [['scene.revoked', A, scen1]]);
});

test('återkalla och ge tillbaka: en rad i journalen var, en ny tid, och bara det bolaget', async (t) => {
  const egen = await varld(t);
  const admin = await egen.aktor('aAdmin');
  const listan = () => laser(egen, (tx) => lasTilldelade(tx, admin, A));
  // Den första tilldelningen gjordes av någon annan. Fixturens tider ligger i framtiden, så den får en gammal tid.
  await egen.admin.query("UPDATE publish.operator_scenes SET granted_by = $2, granted_at = '2020-01-02' WHERE operator_id = $1", [A, ID.konton.aAdmin]);
  const [forst] = await listan();
  assert.equal(forst?.aterkallad, null);

  await aterkalla(egen, A.toUpperCase(), scen1.toUpperCase());
  const [borta] = await listan();
  assert.deepEqual({ ...borta, aterkallad: null }, forst);
  assert.ok(borta!.aterkallad! > forst!.tilldelad);
  const efter = await avtryck(egen);
  await aterkalla(egen, A, scen1);
  assert.deepEqual(await avtryck(egen), efter, 'redan återkallad ändrar inget');

  await tilldela(egen, [A], scen1);
  const [igen] = await listan();
  assert.equal(igen?.aterkallad, null);
  assert.ok(igen!.tilldelad >= borta!.aterkallad!, 'tiden är den nya');
  const [annat] = (await rader(egen, scen1)).filter((rad) => rad.operator_id === A);
  assert.equal(annat?.granted_by, ID.konton.scout);
  assert.deepEqual((await rader(egen, scen1)).map((rad) => rad.gallande), [true, true]);
  assert.deepEqual(await iJournalen(egen), [['scene.revoked', A, scen1], ['scene.assigned', A, scen1]]);
});

test('en scen som bolaget aldrig har fått går inte att återkalla', async () => {
  // Bolag B har den andra scenen. Svaret är detsamma som för en scen som inte finns.
  for (const sceneId of [scen2, OKANT, 'x']) await oandrat('saknas', () => aterkalla(v, A, sceneId), sceneId);
  await oandrat('saknas', () => aterkalla(v, OKANT, scen1), 'ett okänt bolag');
});

test('ett öppet spel står kvar öppet när scenen återkallas', async (t) => {
  const egen = await varld(t);
  const spelbara = async () => (await egen.admin.query(
    `SELECT g.id, g.revision FROM publish.games g JOIN identity.operators o ON o.id = g.operator_id WHERE ${SPELBART} ORDER BY g.id`)).rows;
  const fore = (await avtryck(egen)) as { spel: unknown };
  assert.deepEqual(await spelbara(), [{ id: ID.spel.oppet, revision: 1 }, { id: ID.spel.bOppet, revision: 1 }]);
  await aterkalla(egen, A, scen1);
  assert.deepEqual(((await avtryck(egen)) as { spel: unknown }).spel, fore.spel);
  assert.deepEqual(await spelbara(), [{ id: ID.spel.oppet, revision: 1 }, { id: ID.spel.bOppet, revision: 1 }]);
});

test('bolagets lista har också återkallade och avvecklade scener, i tilldelningens ordning', async (t) => {
  const egen = await varld(t);
  const { sceneId } = await egenScen(egen, { bolag: [A, B] });
  const { sceneId: aldst } = await egenScen(egen, { bolag: [A] });
  // Fixturens tider ligger i framtiden, så varje rad får sin egen.
  const tid = (id: string, tilldelad: string, aterkallad: string | null) => egen.admin.query(
    'UPDATE publish.operator_scenes SET granted_at = $2, revoked_at = $3 WHERE scene_id = $1', [id, tilldelad, aterkallad]);
  await tid(sceneId, '2020-01-04', null);
  await tid(scen1, '2020-01-03', null);
  await tid(aldst, '2020-01-02', '2020-01-05');
  await egen.admin.query("UPDATE studio.scenes SET label = 'Den äldsta', status = 'retired' WHERE id = $1", [aldst]);
  const lasare = await egen.aktor('aLasare');
  const lista = await laser(egen, (tx) => lasTilldelade(tx, lasare, A.toUpperCase()));
  assert.deepEqual(lista.map((rad) => [rad.sceneId, rad.namn, rad.aterkallad !== null]), [
    [aldst, 'Den äldsta', true], [scen1, 'scen-1', false], [sceneId, 'Egen scen', false],
  ]);
  assert.deepEqual(Object.keys(lista[0]!).sort(), ['aterkallad', 'namn', 'sceneId', 'tilldelad']);
  assert.deepEqual([lista[0]!.tilldelad, lista[0]!.aterkallad].map((en) => en instanceof Date), [true, true]);
});

// Låsen ----------------------------------------------------------------------------------------------------------

const BOLAGSLAS = 'pg_advisory_xact_lock(1,';
const KONTOLAS = /pg_advisory_xact_lock(?:_shared)?\(8,/;

/** Som rollen webb, men fore får vänta innan en sats når databasen. Räknaren gäller en anslutning. */
function mellan(varlden: Varld, fore: (sql: string, minne: { las: number }) => Promise<void> | void): Databaspool {
  return {
    query: (sql, varden) => varlden.webb.query(sql, varden),
    end: async () => {},
    async connect() {
      const klient = await varlden.webb.connect();
      const minne = { las: 0 };
      return {
        async query(sql, varden) {
          await fore(sql, minne);
          return klient.query(sql, varden);
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  };
}

test('alla bolagslås tas innan den första rätten prövas', async () => {
  const scout = await v.aktor('scout');
  const satser: string[] = [];
  const pool = mellan(v, (sql) => {
    if (sql.includes(BOLAGSLAS)) satser.push('bolag');
    if (KONTOLAS.test(sql)) satser.push('konto');
  });
  // Den sista är okänd, så inget sparas.
  assert.equal(await utfall(() => transaktion(pool, (tx) =>
    tilldelaScen(tx, scout, { operatorIds: [OKANT, B, A], sceneId: scen2, requestId }))), 'saknas');
  assert.deepEqual(satser, ['bolag', 'bolag', 'bolag', 'konto', 'konto', 'konto']);
});

test('två anrop med samma bolag i omvänd ordning låser inte fast varandra', async (t) => {
  const egen = await varld(t, { riktig: true });
  const scout = await egen.aktor('scout');
  const { sceneId } = await egenScen(egen);
  // Den som har ett lås och ska ta sitt andra väntar tills den andra också har ett, eller står på ett lås. Tas låsen i
  // anropets ordning har de då var sitt, och PostgreSQL avbryter den ena.
  const bada = Promise.withResolvers<void>();
  let framme = 0;
  const pool = mellan(egen, async (sql, minne) => {
    if (!sql.includes(BOLAGSLAS)) return;
    minne.las += 1;
    if (minne.las !== 2) return;
    framme += 1;
    if (framme > 1) return bada.resolve();
    await Promise.race([bada.promise, vantarPaLas(egen, 1)]);
  });
  const gor = (operatorIds: readonly string[]) =>
    utfall(() => transaktion(pool, (tx) => tilldelaScen(tx, scout, { operatorIds, sceneId, requestId })));
  assert.deepEqual(await Promise.all([gor([A, B]), gor([B, A])]), ['ja', 'ja']);
  assert.equal(framme, 2);
  // Den andra såg den förstas rader och ändrade inget.
  assert.deepEqual(await iJournalen(egen), [['scene.assigned', A, sceneId], ['scene.assigned', B, sceneId]]);
});
