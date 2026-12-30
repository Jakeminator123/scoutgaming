// Kapplöpningarna när spel skapas och publiceras, mot en riktig PostgreSQL och som rollen webb.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { bytMedlemsroll, lasBolagEnsam, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { publiceraVersion } from '../lagring/publicera.ts';
import { skapaSpel } from '../lagring/skapa.ts';
import type { Spel } from '../typer.ts';
import { avtryck, gor, hall, iFoljd, journalen, scenprov, skriver, utfall, type Varld, varld } from './hjalp.ts';
import { publicering, skapande } from './rader/skapa-och-publicera.ts';

const { a: A, b: B } = ID.bolag;
const { scen1, scen2 } = ID.scener;
const requestId = (nr: number): string => `00000000-0000-4000-8000-0000000001${nr}`;

// Varje prov har egna spel och delar databas.
const v: Varld = await varld({ after } as unknown as TestContext, { riktig: true });
const [aAdmin, bAdmin] = [await v.aktor('aAdmin'), await v.aktor('bAdmin')];

const nyttSpel = async (operatorId = A): Promise<Spel> =>
  (await skriver(v, (tx) => skapaSpel(tx, operatorId === A ? aAdmin : bAdmin, skapande({ operatorId })))).spel;
const publiceraA = (andrat: Parameters<typeof publicering>[0]) => (tx: Tx) => publiceraVersion(tx, aAdmin, publicering(andrat));
const antal = async (sql: string, varde: string): Promise<unknown> =>
  (await v.admin.query<{ antal: number }>(`SELECT count(*)::int AS antal FROM ${sql} = $1`, [varde])).rows[0]!.antal;
const versioner = (gameId: string): Promise<unknown> => antal('publish.game_versions WHERE game_id', gameId);

test('två klick på Skapa samtidigt ger ett spel och samma svar', async () => {
  const klick = (tx: Tx) => skapaSpel(tx, aAdmin, skapande({ namn: 'Två klick', requestId: requestId(10) }));
  const [ett, tva] = await iFoljd(v, klick, klick);
  assert.deepEqual([ett.kod, tva.kod], ['ja', 'ja']);
  assert.deepEqual(tva.svar, { spel: ett.svar!.spel, upprepad: true });
  assert.equal(await antal('publish.games WHERE create_request_id', requestId(10)), 1);
  assert.equal(await antal('identity.journal WHERE request_id', requestId(10)), 1);
});

// room-game-config-sql-checks.mjs:129
test('två klick på Publicera samtidigt ger en version och samma svar', async () => {
  const spel = await nyttSpel();
  const klick = publiceraA({ gameId: spel.id, requestId: requestId(11) });
  const [ett, tva] = await iFoljd(v, klick, klick);
  assert.deepEqual([ett.kod, tva.kod], ['ja', 'ja']);
  assert.deepEqual([ett.svar!.version, tva.svar], [1, { ...ett.svar!, upprepad: true }]);
  assert.equal(await versioner(spel.id), 1);
  assert.equal(await antal('identity.journal WHERE request_id', requestId(11)), 1);
});

test('två klick på Publicera med oppna samtidigt ger en version och ett öppnande', async () => {
  const spel = await nyttSpel();
  const klick = publiceraA({ gameId: spel.id, requestId: requestId(18), oppna: true });
  const [ett, tva] = await iFoljd(v, klick, klick);
  assert.deepEqual([ett.kod, tva.kod], ['ja', 'ja']);
  assert.deepEqual([ett.svar!.spel.lage, tva.svar], ['live', { ...ett.svar!, upprepad: true }]);
  assert.equal(await versioner(spel.id), 1);
  assert.deepEqual((await journalen(v)).filter((rad) => rad.request_id === requestId(18)).map(({ action }) => action), ['game.published', 'game.opened']);
  assert.deepEqual(await laget(spel.id), ['live', 1, 3]);
});

// room-game-config-sql-checks.mjs:93 och 129
test('två publicerar från samma revision: en vinner, den andra är inaktuell, och det blir en ny version', async () => {
  const spel = await nyttSpel();
  const pid = async (tx: Tx): Promise<unknown> => (await tx.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
  const pider: unknown[] = [];
  const klick = (nr: number) => async (tx: Tx) => {
    pider.push(await pid(tx));
    return publiceraVersion(tx, aAdmin, publicering({ gameId: spel.id, requestId: requestId(nr) }));
  };
  const [ett, tva] = await iFoljd(v, klick(12), klick(13));
  assert.notEqual(pider[0], pider[1], 'två riktiga anslutningar');
  assert.deepEqual([ett.kod, tva.kod], ['ja', 'inaktuell']);
  assert.equal(await versioner(spel.id), 1);

  // En gammal sida, eller en revision som inte finns, ändrar inget efteråt heller.
  const fore = await avtryck(v);
  for (const expectedRevision of [1, 99]) {
    assert.equal(await utfall(() => skriver(v, publiceraA({ gameId: spel.id, expectedRevision }))), 'inaktuell');
  }
  assert.deepEqual(await avtryck(v), fore);
});

/** Pausar med ren SQL, under bolagets lås som sattLage. Ger versionen som pausen såg. */
const pausa = (gameId: string) => async (tx: Tx): Promise<unknown> => {
  await lasBolagEnsam(tx, A);
  const { rows } = await tx.query(
    `UPDATE publish.games SET status = 'paused', paused_by = 'operator', revision = revision + 1 WHERE id = $1 RETURNING current_version AS version`,
    [gameId]);
  return rows[0]!.version;
};
const laget = async (gameId: string): Promise<unknown[]> => (await v.admin.query(
  'SELECT status, current_version, revision FROM publish.games WHERE id = $1', [gameId])).rows.flatMap((rad) => Object.values(rad));

test('publicering och paus i samma bolag går efter varandra', async () => {
  const [forst, sist] = [await nyttSpel(), await nyttSpel()];
  for (const { id } of [forst, sist]) await skriver(v, publiceraA({ gameId: id }));

  const [publicerad, paus] = await iFoljd(v, publiceraA({ gameId: forst.id, expectedRevision: 2 }), pausa(forst.id));
  assert.deepEqual([publicerad.kod, paus], ['ja', { kod: 'ja', svar: 2 }], 'pausen ser den nya versionen');
  assert.deepEqual(await laget(forst.id), ['paused', 2, 4]);

  const [, efter] = await iFoljd(v, pausa(sist.id), publiceraA({ gameId: sist.id, expectedRevision: 2 }));
  assert.equal(efter.kod, 'inaktuell', 'den som såg spelet öppet får läsa om');
  assert.deepEqual(await laget(sist.id), ['paused', 1, 3]);

  // Samma spel hade väntat också på radens lås. Två olika spel väntar bara på bolagets, och utan det faller iFoljd.
  const [, annat] = await iFoljd(v, publiceraA({ gameId: forst.id, expectedRevision: 4 }), pausa(sist.id));
  assert.equal(annat.kod, 'ja');
});

test('två bolag väntar aldrig på varandra', async () => {
  const [a, b] = [await nyttSpel(), await nyttSpel(B)];
  const { slapp, klart } = await hall(v, publiceraA({ gameId: a.id }));
  try {
    // Bolag A har inte sparat än. Hade bolag B väntat på det hade låsets tidsgräns gett upptaget.
    const { kod } = await gor(v, async (tx) => {
      await skapaSpel(tx, bAdmin, skapande({ operatorId: B }));
      return publiceraVersion(tx, bAdmin, publicering({ operatorId: B, gameId: b.id, scenprov: scenprov({ sceneId: scen2 }) }));
    });
    assert.equal(kod, 'ja');
    assert.deepEqual([await versioner(a.id), await versioner(b.id)], [0, 1]);
  } finally {
    slapp();
  }
  assert.equal((await klart).kod, 'ja');
});

test('samma nyckel i två bolag samtidigt: ett får den, och det andra får ett nej utan att något är skrivet', async () => {
  const b = await nyttSpel(B);
  const a = await nyttSpel();
  const journal = (await journalen(v)).length;
  /** Nejet är säkert: transaktionen går att använda efteråt, och den som fångar felet sparar inget halvt. */
  const fangat = (arbete: (tx: Tx) => Promise<unknown>) => async (tx: Tx): Promise<string> => {
    const kod = await utfall(() => arbete(tx));
    await tx.query('SELECT 1');
    return kod;
  };
  const skapandet = await iFoljd(
    v,
    (tx) => skapaSpel(tx, aAdmin, skapande({ requestId: requestId(14) })),
    fangat((tx) => skapaSpel(tx, bAdmin, skapande({ operatorId: B, requestId: requestId(14) }))),
  );
  assert.deepEqual([skapandet[0].kod, skapandet[1]], ['ja', { kod: 'ja', svar: 'nyckel_anvand' }]);
  assert.equal(await antal('publish.games WHERE create_request_id', requestId(14)), 1);

  const publiceringen = await iFoljd(
    v,
    publiceraA({ gameId: a.id, requestId: requestId(15) }),
    fangat((tx) => publiceraVersion(tx, bAdmin, publicering({
      operatorId: B, gameId: b.id, scenprov: scenprov({ sceneId: scen2 }), requestId: requestId(15),
    }))),
  );
  assert.deepEqual([publiceringen[0].kod, publiceringen[1]], ['ja', { kod: 'ja', svar: 'nyckel_anvand' }]);
  assert.deepEqual([await versioner(a.id), await versioner(b.id)], [1, 0]);
  assert.equal((await journalen(v)).length, journal + 2);
});

test('en scen som återkallas medan publiceringen väntar på låset räknas som återkallad', async () => {
  const spel = await nyttSpel();
  const satt = (tid: string) => async (tx: Tx): Promise<void> => {
    await lasBolagEnsam(tx, A);
    await tx.query(`UPDATE publish.operator_scenes SET revoked_at = ${tid} WHERE operator_id = $1 AND scene_id = $2`, [A, scen1]);
  };
  const [, svar] = await iFoljd(v, satt('now()'), publiceraA({ gameId: spel.id }));
  assert.equal(svar.kod, 'scen_ej_tilldelad');
  assert.deepEqual([await versioner(spel.id), await laget(spel.id)], [0, ['draft', null, 1]]);

  const [, igen] = await iFoljd(v, satt('NULL'), publiceraA({ gameId: spel.id }));
  assert.equal(igen.kod, 'ja', 'och en som ges tillbaka räknas som bolagets');
});

// partner-session.test.mjs:696 och partner-admin-workspace.test.mjs:343
test('en rätt som dras in medan kommandot väntar på låset ger nej och ingen skrivning', async () => {
  const chef = await v.aktor('scout') as ScoutAktor;
  const spel = await nyttSpel();
  // Bolaget behöver en administratör till, annars går den sista inte att sänka.
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')",
    [A, ID.konton.bAdmin]);
  const byt = (roll: 'admin' | 'member', expectedRevision: number) => (tx: Tx) =>
    bytMedlemsroll(tx, chef, { operatorId: A, kontoId: ID.konton.aAdmin, roll, expectedRevision, requestId: requestId(16) });
  const fall: readonly ((tx: Tx) => Promise<unknown>)[] = [
    publiceraA({ gameId: spel.id }), (tx) => skapaSpel(tx, aAdmin, skapande({ requestId: requestId(17) })),
  ];
  for (const [nr, arbete] of fall.entries()) {
    const [bytt, svar] = await iFoljd(v, byt('member', 1 + nr * 2), arbete);
    assert.deepEqual([bytt.kod, svar.kod], ['ja', 'nekad']);
    await skriver(v, byt('admin', 2 + nr * 2));
  }
  assert.equal(await versioner(spel.id), 0);
  assert.equal(await antal('publish.games WHERE create_request_id', requestId(17)), 0);
});

test('iFoljd faller när den andra aldrig väntar, så att en saknad låsning syns', async () => {
  await assert.rejects(iFoljd(v, async () => 'ett', async () => 'två'), /0 av 1 anslutningar väntade på ett lås/);
});
