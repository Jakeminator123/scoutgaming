// Versionen: commiten och kärnans summa är frysta vid start, och inget i en fråga ändrar dem. Siffran är raden i det gamla
// provet, ops/cloud/test/version.test.mjs.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { secureRandom } from '@scout/grund-slump/kalla';
import { skapaSpelserver } from '@scout/tjanster-spelserver';
import { stangServern } from '../avstangning.ts';
import { KARNMAPPAR, karnfiler, raknaKarnsumma } from '../karnsumma.ts';
import { skapaLogg } from '../logg.ts';
import { INGRESS, MOTOR, PUBLIK, sparradPool, START } from './hjalp.ts';

const COMMIT = 'ABCDEF0123456789ABCDEF0123456789ABCDEF01';
const KARNA = 'c'.repeat(64);
const VARD = new URL(MOTOR).host;
type Svar = { status: number; huvuden: http.IncomingHttpHeaders; text: string };

async function uppstallning(t: TestContext, val: { commit: unknown; karnsumma?: unknown }) {
  const pool = sparradPool();
  const beroenden = {
    ingress: INGRESS, pool, slump: secureRandom(), klocka: { nu: () => START }, commit: val.commit as string, karnsumma: (val.karnsumma ?? null) as string,
  };
  const { server, halsa } = skapaSpelserver(beroenden);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => stangServern(server, 0));
  const hamta = async (vag = '/version', metod = 'GET', huvuden: Record<string, string> = {}): Promise<Svar> => {
    const begaran = http.request({
      host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: vag, method: metod, agent: false, headers: { host: VARD, ...huvuden },
    });
    begaran.end();
    const [svar] = (await once(begaran, 'response')) as [http.IncomingMessage];
    return { status: svar.statusCode!, huvuden: svar.headers, text: Buffer.concat(await svar.toArray()).toString() };
  };
  return { beroenden, pool, halsa, hamta };
}

// version 36
test('versionen är fryst vid start, och inget huvud, ingen metod och ingen annan väg ändrar den', async (t) => {
  const { beroenden, pool, hamta } = await uppstallning(t, { commit: COMMIT, karnsumma: KARNA });
  beroenden.commit = '0'.repeat(40);
  beroenden.karnsumma = 'd'.repeat(64);
  const svar = await hamta('/version', 'GET', {
    'x-render-git-commit': '1'.repeat(40), 'x-commit-sha': '2'.repeat(40), 'x-core-sha': 'e'.repeat(64), cookie: 'prov=1', authorization: 'Bearer prov',
  });
  assert.equal(svar.status, 200);
  assert.deepEqual(JSON.parse(svar.text), { schemaVersion: 1, commitSha: COMMIT.toLowerCase(), coreSha: KARNA });
  assert.match(svar.huvuden['cache-control'] ?? '', /no-store/);
  assert.equal(svar.huvuden['x-content-type-options'], 'nosniff');
  assert.match(svar.huvuden['content-type'] ?? '', /^application\/json/);

  const huvudet = await hamta('/version', 'HEAD');
  assert.deepEqual([huvudet.status, huvudet.text], [200, '']);
  assert.match(huvudet.huvuden['cache-control'] ?? '', /no-store/);
  for (const vag of [`/version?commitSha=${COMMIT}`, '/version/', '/%76ersion', '/version/mer', '/__cloud/version', '/api/table']) {
    assert.equal((await hamta(vag)).status, 421, vag);
  }
  for (const metod of ['POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await hamta('/version', metod)).status, 405, metod);
  for (const host of ['ond.test', new URL(PUBLIK).host]) assert.equal((await hamta('/version', 'GET', { host })).status, 421, host);
  assert.equal((await hamta('/version', 'GET', { connection: 'Upgrade', upgrade: 'websocket' })).status, 421);
  assert.equal((await hamta('/halsa')).status, 200);
  assert.deepEqual(pool.fragor, []);
});

// version 59
for (const commit of [undefined, null, '', 'a'.repeat(39), 'a'.repeat(41), 'g'.repeat(40), `${COMMIT}\n`, 123]) {
  test(`versionen är 503 när commiten är ${JSON.stringify(commit)}`, async (t) => {
    const { hamta } = await uppstallning(t, { commit, karnsumma: KARNA });
    const svar = await hamta('/version', 'GET', { 'x-render-git-commit': COMMIT });
    assert.equal(svar.status, 503);
    assert.deepEqual(JSON.parse(svar.text), { schemaVersion: 1, commitSha: null, coreSha: KARNA });
    assert.match(svar.huvuden['cache-control'] ?? '', /no-store/);
    assert.equal((await hamta('/version', 'HEAD')).status, 503);
    assert.equal((await hamta('/halsa')).status, 200, 'servern är frisk ändå');
  });
}

// version 68
test('coreSha är summan från start, eller null när den inte är en summa', async (t) => {
  for (const karnsumma of [undefined, null, 'c'.repeat(63), 'g'.repeat(64), 123]) {
    const { hamta } = await uppstallning(t, { commit: COMMIT, karnsumma });
    assert.equal(JSON.parse((await hamta()).text).coreSha, null, String(karnsumma));
  }
  const { summa: raknad, rader } = rakna();
  assert.deepEqual(rader, []);
  assert.match(raknad ?? '', /^[0-9a-f]{64}$/);
  const { hamta, halsa } = await uppstallning(t, { commit: COMMIT, karnsumma: raknad });
  assert.equal(JSON.parse((await hamta()).text).coreSha, raknad);
  assert.equal(halsa().coreSha, raknad);
});

// Summan -------------------------------------------------------------------------------------------------------------

const ROT = join(import.meta.dirname, '..', '..', '..');

/** Summan, och raderna som den riktiga loggen skrev under tiden. */
function rakna(rot?: string): { summa: string | null; rader: unknown[] } {
  const rader: unknown[] = [];
  return { summa: raknaKarnsumma(skapaLogg({ skriv: (rad) => void rader.push(JSON.parse(rad)), nu: () => START }), rot), rader };
}

test('summan ändras av varje fil i kärnan, men inte av radslut eller prov', (t) => {
  const kopia = mkdtempSync(join(tmpdir(), 'scout-karnsumma-'));
  t.after(() => rmSync(kopia, { recursive: true, force: true }));
  const filer = karnfiler(ROT);
  for (const mapp of KARNMAPPAR) cpSync(join(ROT, mapp), join(kopia, mapp), { recursive: true });
  const summan = (): string => {
    const { summa, rader } = rakna(kopia);
    assert.deepEqual(rader, []);
    return summa!;
  };
  const fore = summan();
  assert.equal(fore, rakna(ROT).summa);

  // Skrivet för hand, så att en mapp som försvinner ur listan syns här.
  const MAPPAR = [
    'grund/databas', 'grund/planbok', 'grund/publicering', 'grund/slump', 'grund/spelbord', 'spel/blackjack/karna', 'spel/blackjack/kontrakt',
    'spel/blackjack/spelbord',
  ];
  assert.deepEqual([...KARNMAPPAR].sort(), MAPPAR);
  const forsta = MAPPAR.map((mapp) => filer.find((fil) => fil.startsWith(`${mapp}/`))!);
  assert.equal(new Set(forsta).size, 8, 'en mapp har ingen fil i summan');
  // Filen som öppnar, sparar och rullar tillbaka spelets transaktioner, och den som läser spelversionen med gränser och tider.
  for (const fil of [...forsta, 'grund/databas/transaktion.ts', 'grund/publicering/lagring/uppslag.ts']) {
    const text = readFileSync(join(kopia, fil), 'utf8');
    writeFileSync(join(kopia, fil), `${text}// ändrad\n`);
    assert.notEqual(summan(), fore, `${fil} räknas inte`);
    writeFileSync(join(kopia, fil), text.replace(/\r?\n/g, '\r\n'));
    assert.equal(summan(), fore, `${fil}: radslutet räknas`);
    renameSync(join(kopia, fil), join(kopia, `${fil}.borta.ts`));
    assert.notEqual(summan(), fore, `${fil}: namnet räknas inte`);
    renameSync(join(kopia, `${fil}.borta.ts`), join(kopia, fil));
    writeFileSync(join(kopia, fil), text);
  }

  writeFileSync(join(kopia, 'grund/planbok/prov/nytt.ts'), 'prov');
  writeFileSync(join(kopia, 'grund/slump/nytt.test.ts'), 'prov');
  writeFileSync(join(kopia, 'grund/slump/LAS-MIG.md'), 'text');
  assert.equal(summan(), fore, 'prov och text räknas');
  rmSync(join(kopia, 'grund/slump'), { recursive: true });
  // En summa som inte går att räkna stoppar inte starten, men raden säger varför den är null. Den har aldrig sökvägen.
  assert.deepEqual(rakna(kopia), { summa: null, rader: [{ slag: 'karnsumma_saknas', kod: 'ENOENT' }] }, 'en mapp som saknas');
  mkdirSync(join(kopia, 'grund/slump'));
  assert.deepEqual(rakna(kopia), { summa: null, rader: [{ slag: 'karnsumma_saknas', kod: 'tom_mapp' }] }, 'en tom mapp');
});

test('varje paket som kärnan importerar räknas i summan', () => {
  const importerade = new Set(karnfiler(ROT).flatMap((fil) =>
    [...readFileSync(join(ROT, fil), 'utf8').matchAll(/(?:\bfrom|\bimport\s*\(?)\s*['"]@scout\/([a-z]+)-([a-z\d-]+)/g)].map(([, lager, mapp]) => `${lager}/${mapp}`)));
  assert.ok(importerade.has('grund/databas') && importerade.has('grund/publicering'), 'importerna hittades inte');
  // Bolagen avgör vem som får publicera ett spel och spela det, inte hur en runda går. Skälet står i LAS-MIG.md.
  assert.deepEqual([...importerade].filter((paket) => !KARNMAPPAR.some((mapp) => `${mapp}/`.startsWith(`${paket}/`))), ['grund/bolag']);
});
