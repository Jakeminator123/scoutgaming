// Scenernas bilder på den egna datorn, över riktig HTTP men utan webben. Bilderna är påhittade byte: studion har redan prövat dem.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { filsokvag, type Slag } from '@scout/grund-filer/format';
import { medBilderna } from './bilderna.ts';
import { type LokalaFiler, medFiler, PUBLIKT } from './filerna.ts';

const NYCKEL = 'n'.repeat(43);
const JPEG = 'image/jpeg';
const BILDEN = Buffer.from('en påhittad bild');
const nySokvag = (slag: Slag = 'scener', typ = JPEG): string => filsokvag(slag, randomUUID(), createHash('sha256').update(BILDEN).digest('hex'), typ);

async function oppna(t: TestContext) {
  const filer: Pick<LokalaFiler, 'svar' | 'rorelser'> = { svar: new Map(), rorelser: new Map() };
  const server = createServer(medBilderna(medFiler((_fraga, ut) => void ut.writeHead(299).end(), filer), filer, NYCKEL)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const rot = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const studion = (method: string, sokvag: string, kropp?: Buffer, huvuden: Record<string, string> = {}): Promise<Response> => fetch(`${rot}${PUBLIKT}/${sokvag}`, {
    method, headers: { authorization: `Bearer ${NYCKEL}`, ...(kropp && { 'content-type': JPEG }), ...huvuden }, ...(kropp && { body: new Uint8Array(kropp) }),
  });
  return { rot, filer, studion };
}

test('studion lägger upp en bild med nyckeln, den lämnas ut utan, och den skrivs aldrig över', async (t) => {
  const { rot, studion } = await oppna(t);
  const sokvag = nySokvag();
  assert.equal((await studion('HEAD', sokvag)).status, 404);
  assert.equal((await studion('PUT', sokvag, BILDEN)).status, 201);
  assert.equal((await studion('PUT', sokvag, Buffer.from('en annan'))).status, 409);
  const bilden = await fetch(`${rot}${PUBLIKT}/${sokvag}`);
  assert.deepEqual([bilden.status, bilden.headers.get('content-type'), Buffer.from(await bilden.arrayBuffer())], [200, JPEG, BILDEN]);
  const huvudet = await studion('HEAD', sokvag);
  assert.deepEqual([huvudet.status, huvudet.headers.get('content-length')], [200, String(BILDEN.length)]);
  for (const _ of [1, 2]) assert.equal((await studion('DELETE', sokvag)).status, 204);
  assert.equal((await fetch(`${rot}${PUBLIKT}/${sokvag}`)).status, 404);
});

test('utan nyckeln, för ett annat slag eller med fel typ eller storlek läggs inget upp och inget tas bort', async (t) => {
  const { rot, filer, studion } = await oppna(t);
  const sokvag = nySokvag();
  await studion('PUT', sokvag, BILDEN);
  for (const method of ['PUT', 'HEAD', 'DELETE', 'POST']) {
    for (const authorization of ['', 'Bearer ', `Bearer ${NYCKEL}x`, NYCKEL]) {
      for (const ett of [sokvag, nySokvag()]) assert.equal((await studion(method, ett, method === 'PUT' ? BILDEN : undefined, { authorization })).status, 403, `${method} ${authorization}`);
    }
  }
  // Dockan, rummen och bordet lämnas ut härifrån också, och hör till startprogrammet.
  const dockan = nySokvag('dockor', 'model/gltf-binary');
  filer.svar.set(`${PUBLIKT}/${dockan}`, { typ: 'model/gltf-binary', innehall: BILDEN });
  for (const ett of [dockan, nySokvag('scener', 'image/png'), 'x', `${nySokvag()}?a=1`]) {
    for (const method of ['PUT', 'DELETE']) assert.equal((await studion(method, ett, method === 'PUT' ? BILDEN : undefined)).status, 404, ett);
  }
  assert.equal((await studion('PUT', nySokvag(), BILDEN, { 'content-type': 'image/png' })).status, 415);
  assert.equal((await studion('PUT', nySokvag(), Buffer.alloc(1_000_001, 1))).status, 413);
  assert.equal((await studion('PUT', nySokvag(), Buffer.alloc(1_000_000, 1))).status, 201);
  assert.equal((await studion('POST', sokvag)).status, 405);
  assert.equal(filer.svar.size, 3);
  // Andra vägar går vidare.
  assert.equal((await fetch(`${rot}/lobby`, { method: 'POST' })).status, 299);
});
