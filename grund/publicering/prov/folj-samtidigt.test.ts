// Kapplöpningarna när spelen följer scenen, mot en riktig PostgreSQL och som rollen webb.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { lasBolagEnsam } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { foljScenen } from '../lagring/folj.ts';
import { publiceraVersion } from '../lagring/publicera.ts';
import {
  avtryck, egenScen, gor, hall, iFoljd, nyScenversion, regelprov, scenprov, skriver, vantarPaLas, type Varld, varld,
} from './hjalp.ts';
import { type Foljande, foljande, laggPaScen, nyttSpel } from './rader/folj.ts';
import { publicering } from './rader/skapa-och-publicera.ts';

const { a: A, b: B } = ID.bolag;

// Varje prov har egna scener och spel och delar databas.
const v: Varld = await varld({ after } as unknown as TestContext, { riktig: true });
const [scout, aAdmin] = [await v.aktor('scout', 'utvecklare'), await v.aktor('aAdmin')];

/** En scen med två versioner, och ett spel på den första i vart och ett av bolagen. */
async function medSpel(bolag: readonly string[], tilldelade = bolag): Promise<{ sceneId: string; spelen: string[] }> {
  const { sceneId } = await egenScen(v, { bolag: tilldelade });
  const spelen: string[] = [];
  for (const operatorId of bolag) {
    const gameId = await nyttSpel(v, operatorId, 'Spel på scenen');
    await laggPaScen(v, gameId, sceneId);
    spelen.push(gameId);
  }
  await nyScenversion(v, sceneId, 2);
  return { sceneId, spelen };
}
const folj = (sceneId: string, andrat: Partial<Foljande> = {}) => (tx: Tx) =>
  foljScenen(tx, scout, foljande({ sceneId, scenprov: scenprov({ sceneId, sceneVersion: 2 }), ...andrat }));
/** Bolag A:s egen publicering, med svenska och en ny gräns. */
const publicera = (gameId: string, sceneId: string, sceneVersion = 1, expectedRevision = 1) => (tx: Tx) =>
  publiceraVersion(tx, aAdmin, publicering({
    gameId, expectedRevision, regelprov: regelprov({ granser: { maxMinor: 7_700 } }), scenprov: scenprov({ sceneId, sceneVersion }),
  }));
const laget = async (gameId: string): Promise<unknown[]> => Object.values((await v.admin.query(
  `SELECT g.current_version, g.revision, n.scene_id, n.scene_version, n.max_minor, n.language
   FROM publish.games g JOIN publish.game_versions n ON n.game_id = g.id AND n.version = g.current_version WHERE g.id = $1`, [gameId])).rows[0]!);
const antal = async (gameId: string): Promise<unknown> =>
  (await v.admin.query('SELECT count(*)::int AS antal FROM publish.game_versions WHERE game_id = $1', [gameId])).rows[0]!.antal;

test('bolaget publicerar först: spelet följer med bolagets nya val', async () => {
  const { sceneId, spelen: [spel] } = await medSpel([A]);
  const [publicerad, foljd] = await iFoljd(v, publicera(spel!, sceneId), folj(sceneId));
  assert.deepEqual([publicerad.kod, foljd.kod], ['ja', 'ja']);
  assert.deepEqual(foljd.svar!.foljda.map(({ version }) => version), [3]);
  assert.deepEqual(await laget(spel!), [3, 3, sceneId, 2, 7_700, 'sv']);
});

test('spelet följer först: bolagets publicering är inaktuell, och går efter en omläsning', async () => {
  const { sceneId, spelen: [spel] } = await medSpel([A]);
  const [foljd, publicerad] = await iFoljd(v, folj(sceneId), publicera(spel!, sceneId));
  assert.deepEqual([foljd.kod, publicerad.kod], ['ja', 'inaktuell']);
  assert.deepEqual(await laget(spel!), [2, 2, sceneId, 2, 200_000, 'en']);
  assert.equal(await antal(spel!), 2);
  assert.equal((await gor(v, publicera(spel!, sceneId, 2, 2))).kod, 'ja');
  assert.deepEqual(await laget(spel!), [3, 3, sceneId, 2, 7_700, 'sv']);
});

test('bolaget byter bort scenen först: spelet följer inte', async () => {
  const { sceneId, spelen: [spel] } = await medSpel([A]);
  const annan = await egenScen(v, { bolag: [A] });
  const [bytt, foljd] = await iFoljd(v, publicera(spel!, annan.sceneId), folj(sceneId));
  assert.deepEqual([bytt.kod, foljd], ['ja', { kod: 'ja', svar: { foljda: [], upprepad: false } }]);
  assert.deepEqual(await laget(spel!), [2, 2, annan.sceneId, 1, 7_700, 'sv']);
});

test('två scener med samma två bolag går efter varandra och låser sig aldrig', async () => {
  // Namnordningen är tvärtom mot id-ordningen, så att låsen inte kan ta ordningen ur svaret.
  const namnge = (a: string, b: string) => v.admin.query(
    'UPDATE identity.operators SET name = CASE id WHEN $1::uuid THEN $3::text ELSE $4::text END WHERE id IN ($1, $2)', [A, B, a, b]);
  const [ett, tva] = [await medSpel([A, B]), await medSpel([A, B])];
  await namnge('Bolag Y', 'Bolag X');
  try {
    // Den första står kvar med båda låsen. Den andra väntar på det första och har inget eget.
    const [forst, sedan] = await iFoljd(v, folj(ett.sceneId), folj(tva.sceneId));
    assert.deepEqual([forst.kod, sedan.kod], ['ja', 'ja']);

    // Bolag A:s lås är upptaget. Den som väntar på det får inte redan hålla bolag B:s.
    const tre = await medSpel([A, B]);
    const { slapp, klart } = await hall(v, (tx) => lasBolagEnsam(tx, A));
    const foljd = gor(v, folj(tre.sceneId));
    try {
      await vantarPaLas(v, 1);
      assert.equal((await gor(v, (tx) => lasBolagEnsam(tx, B))).kod, 'ja', 'bolag B är ledigt');
    } finally {
      slapp();
      await Promise.all([klart, foljd]);
    }
    assert.equal((await foljd).kod, 'ja');
    for (const gameId of [...ett.spelen, ...tva.spelen, ...tre.spelen]) assert.equal(await antal(gameId), 2);
  } finally {
    await namnge('Bolag A', 'Bolag B');
  }
});

test('samma begäran två gånger samtidigt ger samma svar och en version per spel', async () => {
  const { sceneId, spelen } = await medSpel([A, B]);
  const klick = folj(sceneId, { requestId: '00000000-0000-4000-8000-0000000000e1' });
  const [ett, tva] = await iFoljd(v, klick, klick);
  assert.deepEqual([ett.kod, tva.kod], ['ja', 'ja']);
  assert.deepEqual(ett.svar!.foljda.map(({ spel }) => spel.id), spelen);
  assert.deepEqual(tva.svar, { ...ett.svar!, upprepad: true });
  for (const gameId of spelen) assert.equal(await antal(gameId), 2);
});

test('ett bolag som väljer scenen medan låsen tas ger inaktuell, och inget är skrivet', async () => {
  const { sceneId, spelen: [spelA] } = await medSpel([A], [A, B]);
  const spelB = await nyttSpel(v, B, 'Spel i det nya bolaget');
  // Följden har läst bolagen och väntar på bolag A. Under tiden väljer bolag B scenen.
  const { slapp, klart } = await hall(v, (tx) => lasBolagEnsam(tx, A));
  const foljd = gor(v, folj(sceneId));
  let fore: unknown;
  try {
    await vantarPaLas(v, 1);
    await skriver(v, (tx) => lasBolagEnsam(tx, B));
    await laggPaScen(v, spelB, sceneId);
    fore = await avtryck(v);
  } finally {
    slapp();
    await Promise.all([klart, foljd]);
  }
  assert.equal((await foljd).kod, 'inaktuell');
  assert.deepEqual(await avtryck(v), fore);

  // Ett nytt försök tar båda.
  const igen = await gor(v, folj(sceneId));
  assert.deepEqual(igen.svar!.foljda.map(({ spel }) => spel.id), [spelA, spelB]);
});
