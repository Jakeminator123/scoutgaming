// Chefens rutt för skons bevis: rätten, frågan och svaret. Läsningen och prövningen av beviset har egna prov i spelbordet och speltypen.
// Siffran före ett fall är raden i det gamla provet, apps/admin/test/rooms/shared-table-proof-readout.test.mjs.
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import test from 'node:test';
import { skyddad } from '@scout/grund-konton/kanal';
import type { Skobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { somBegaran } from '../kanal/http.ts';
import { svaraSkobevis } from '../skobevis.ts';
import type { Huvuden, Kanaltjanst } from '../typer.ts';
import { BORD, latsadKanal, NYCKEL, PUBLIK, sessionspool, SKO, START, tvattade } from './hjalp.ts';

const VAG = `/api/shared-room/${BORD}/skobevis`;
const VALD = `${VAG}?sko=${SKO}`;
const KAKA = `__Host-scout=${NYCKEL}`;
const SVAR: Skobevissvar = {
  skor: [{ skoId: SKO, commitment: 'a'.repeat(64), oppnad: START, stangd: null }],
  vald: { status: 'open', skoId: SKO, commitment: 'a'.repeat(64), oppnad: START, stangd: null, sparning: { status: 'unavailable', reason: 'shoe_open' } },
};

/** Rutten som rutter.ts bygger den, för ett konto med rollen. Begäran går genom somBegaran, som i drift. */
function rutten(skobevis: Kanaltjanst['skobevis'] = async () => SVAR, roll = 'admin') {
  const lasta: [string, string | null][] = [];
  const rader: string[] = [];
  const pool = sessionspool({ slag: 'scout', roll });
  const verk = skyddad(latsadKanal({ pool, logg: (text) => rader.push(text) }), { yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' }, svaraSkobevis({
    async skobevis(bordId, skoId) {
      lasta.push([bordId, skoId]);
      return skobevis(bordId, skoId);
    },
  }));
  const fraga = (url: string = VALD, huvuden: Huvuden = {}, method = 'GET'): Promise<Response> => verk(somBegaran(
    { url, method, iterator: () => [] as unknown } as unknown as IncomingMessage,
    { ursprung: PUBLIK, huvuden: tvattade({ cookie: KAKA, ...huvuden }), avbryt: new AbortController().signal },
  ));
  return { fraga, lasta, rader };
}

async function nekas(svar: Response, status: number, kod: string): Promise<void> {
  const kropp = await svar.json() as Record<string, unknown>;
  assert.deepEqual([svar.status, Object.keys(kropp), kropp['kod']], [status, ['kod', 'begaran'], kod]);
}

test('chefen får listan över skor och redovisningen av den valda', async () => {
  for (const roll of ['admin', 'chief']) {
    const { fraga, lasta } = rutten(undefined, roll);
    const svar = await fraga();
    assert.equal(svar.status, 200);
    assert.deepEqual(await svar.json(), SVAR);
    assert.deepEqual(lasta, [[BORD, SKO]]);
  }
});

// 77. Bolaget läser beviset för sina egna bord genom sin egen yta i etapp 5.
test('fel roll, fel yta och ingen inloggning nekas innan någon sko läses', async () => {
  for (const [roll, status, kod] of [['developer', 403, 'nekad'], ['operator', 401, 'ej_inloggad'], ['player', 401, 'ej_inloggad'], ['okand', 401, 'ej_inloggad']] as const) {
    const { fraga, lasta } = rutten(undefined, roll);
    await nekas(await fraga(), status, kod);
    assert.deepEqual(lasta, [], roll);
  }
  const { fraga, lasta } = rutten();
  for (const cookie of ['', `__Host-spelare=${'c'.repeat(64)}`, `__Host-bolag=${'c'.repeat(64)}`]) await nekas(await fraga(VALD, { cookie }), 401, 'ej_inloggad');
  await nekas(await fraga(VALD, { origin: 'https://annan.example.test' }), 403, 'nekad');
  assert.deepEqual(lasta, []);
});

// 85
test('en dubbel, okänd eller trasig fråga nekas innan någon sko läses', async () => {
  const { fraga, lasta } = rutten();
  for (const sok of [
    '?', '?sko=', `?sko=${SKO}&sko=${SKO}`, `?sko=${SKO}&nyckel=hemlig`, `?nyckel=hemlig&sko=${SKO}`, `?nyckel=${SKO}`, '?sko=../annat',
    `?sko=${SKO.toUpperCase()}`, `?SKO=${SKO}`, `?sko=${SKO}&`, `?sko=%39${SKO.slice(1)}`, `?sko=${SKO}?sko=${SKO}`, `??sko=${SKO}`,
  ]) await nekas(await fraga(VAG + sok), 400, 'felformad');
  await nekas(await fraga(`/api/shared-room/bord/skobevis?sko=${SKO}`), 404, 'saknas');
  for (const metod of ['HEAD', 'POST', 'DELETE']) await nekas(await fraga(VALD, {}, metod), 405, 'fel_metod');
  assert.deepEqual(lasta, []);
});

// 91. Om bordet finns avgör databasen. Rutten gör inte skillnad på ett okänt bord och en sko från ett annat bord.
test('ett okänt bord och en okänd sko ger 404', async () => {
  const { fraga, lasta, rader } = rutten(async () => null);
  await nekas(await fraga(), 404, 'saknas');
  await nekas(await fraga(VAG), 404, 'saknas');
  assert.deepEqual([lasta, rader], [[[BORD, SKO], [BORD, null]], []]);
});

test('frågan kommer bara ur adressen: ett inkommet x-scout-fraga väljer ingen sko', async () => {
  const { fraga, lasta } = rutten();
  const annan = SKO.replace('9a0e7c14', '00000000');
  assert.equal((await fraga(VAG, { 'x-scout-fraga': `?sko=${annan}` })).status, 200);
  assert.equal((await fraga(VALD, { 'x-scout-fraga': `?sko=${annan}` })).status, 200);
  assert.equal((await fraga(VALD, { 'x-scout-fraga': '?trasig' })).status, 200);
  assert.deepEqual(lasta, [[BORD, null], [BORD, SKO], [BORD, SKO]]);
});

test('ett fel i läsningen eller prövningen är 503 med en loggrad, aldrig ett utfall', async () => {
  function trasigKedja(): never {
    throw new TypeError(`Skons rad är trasig: ${SKO}`);
  }
  const { fraga, rader } = rutten(async () => trasigKedja());
  await nekas(await fraga(), 503, 'bordet_otillgangligt');
  assert.equal(rader.length, 1);
  assert.match(rader[0]!, /trasigKedja/);
  assert.equal(rader[0]!.includes(SKO), false);
});
