// Studions fillager: vilka inställningar som duger, den signerade adressen och filklienten mot ett lager i minnet.
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { filsokvag } from '@scout/grund-filer/format';
import { filbegaran } from '../app/api/fil/[id]/filbegaran.ts';
import { lagret } from '../lager.ts';

const FILLAGER = 'http://localhost:4850/lokala-filer/lager';
const FILLAGER_NYCKEL = 'prov_'.repeat(8);
const ID = '00000000-0000-4000-8000-000000000001';
const INNEHALL = Buffer.from('bara ett prov');
const sha256 = createHash('sha256').update(INNEHALL).digest('hex');
const contentType = 'model/gltf-binary';
const post = { store: 'blob', path: filsokvag('dockor', ID, sha256, contentType), sha256, bytes: INNEHALL.length, contentType } as const;

test('bara ett lager på den egna datorn duger, och aldrig utan en lång nyckel', () => {
  assert.ok(lagret({ FILLAGER, FILLAGER_NYCKEL }));
  assert.equal(lagret({}), null);
  assert.equal(lagret({ FILLAGER }), null);
  assert.equal(lagret({ FILLAGER_NYCKEL }), null);
  for (const nyckel of ['', 'kort', `${FILLAGER_NYCKEL}\r\nx: y`, `${FILLAGER_NYCKEL} `]) assert.equal(lagret({ FILLAGER, FILLAGER_NYCKEL: nyckel }), null, nyckel);
  for (const adress of [
    '', '/lokala-filer/lager', 'https://localhost:4850/lokala-filer/lager', 'http://127.0.0.1:4850/lokala-filer/lager', 'http://lagret.example.test/lager',
    'http://localhost.example.test/lager', 'http://localhost:4850@lagret.example.test/lager', 'http://prov@localhost:4850/lager', 'http://localhost:99999/lager',
    `${FILLAGER}/`, `${FILLAGER}?a=1`, `${FILLAGER}#a`, 'http://localhost:4850/../lager', 'http://localhost:4850', 'file:///lager',
  ]) assert.equal(lagret({ FILLAGER: adress, FILLAGER_NYCKEL }), null, adress);
});

test('adressen till webbläsaren är signerad för just filen, typen, storleken och tiden, och bär aldrig nyckeln', async () => {
  const { path, bytes } = post;
  const gallerTill = new Date('2027-01-02T12:15:00Z');
  const svar = await lagret({ FILLAGER, FILLAGER_NYCKEL })!.tillstand({ id: ID, path, sha256, bytes, contentType, gallerTill });
  const { origin, pathname, searchParams } = new URL(svar.adress);
  assert.equal(origin + pathname, `${FILLAGER}/${path}`);
  // Protokollet, räknat för hand: fillagret i prov/klick räknar likadant.
  const signatur = createHmac('sha256', FILLAGER_NYCKEL).update(`${path}\n${contentType}\n${bytes}\n${gallerTill.getTime()}`).digest('hex');
  assert.deepEqual(Object.fromEntries(searchParams), { typ: contentType, bytes: String(bytes), till: String(gallerTill.getTime()), signatur });
  assert.deepEqual({ ...svar, adress: '' }, { id: ID, adress: '', huvuden: { 'content-type': contentType }, gallerTill: gallerTill.toISOString() });
  assert.doesNotMatch(JSON.stringify(svar), new RegExp(FILLAGER_NYCKEL));
});

/** Ett lager i minnet i stället för nätet. Kopian på disken hamnar i en egen mapp. */
function iMinnet(t: TestContext): { filer: Map<string, { typ: string; byte: Buffer }>; svara: { status: number | null } } {
  const mapp = mkdtempSync(join(tmpdir(), 'scout-studiolager-'));
  const fore = Object.fromEntries(['TMPDIR', 'TEMP', 'TMP'].map((namn) => [namn, process.env[namn]]));
  for (const namn of Object.keys(fore)) process.env[namn] = mapp;
  t.after(() => {
    for (const [namn, varde] of Object.entries(fore)) {
      if (varde === undefined) delete process.env[namn];
      else process.env[namn] = varde;
    }
    rmSync(mapp, { recursive: true, force: true, maxRetries: 5 });
  });
  const filer = new Map<string, { typ: string; byte: Buffer }>();
  const svara: { status: number | null } = { status: null };
  t.mock.method(globalThis, 'fetch', async (adress: string, val: RequestInit) => {
    const fraga = new Request(adress, val);
    assert.equal(fraga.headers.get('authorization'), `Bearer ${FILLAGER_NYCKEL}`);
    if (svara.status !== null) return new Response(null, { status: svara.status });
    const sokvag = adress.slice(FILLAGER.length + 1);
    const fil = filer.get(sokvag);
    if (fraga.method === 'PUT') {
      if (fil) return new Response(null, { status: 409 });
      filer.set(sokvag, { typ: fraga.headers.get('content-type')!, byte: Buffer.from(await fraga.arrayBuffer()) });
      return new Response(null, { status: 201 });
    }
    if (fraga.method === 'DELETE') return new Response(null, { status: filer.delete(sokvag) ? 204 : 404 });
    if (!fil) return new Response(null, { status: 404 });
    const huvuden = { 'content-type': fil.typ, 'content-length': String(fil.byte.length) };
    return new Response(fraga.method === 'HEAD' ? null : new Uint8Array(fil.byte), { headers: huvuden });
  });
  return { filer, svara };
}

test('en fil går att spara, pröva, lämna ut i delar och ta bort', async (t) => {
  const { filer } = iMinnet(t);
  const { privat } = lagret({ FILLAGER, FILLAGER_NYCKEL })!;
  assert.equal(await privat.provaMetadata(post), 404);
  await assert.rejects(privat.provaInnehall(post), { kod: 'saknas' });
  await privat.spara(post, new Blob([INNEHALL]).stream());
  assert.deepEqual([...filer.keys()], [post.path]);
  assert.equal(await privat.provaMetadata(post), 200);
  await privat.provaInnehall(post);
  await assert.rejects(privat.spara(post, INNEHALL), { kod: 'lagring' });

  // Utanför Next finns inga huvuden, och då kommer hela filen.
  const hel = await privat.lamnaUt(post, await filbegaran('GET'));
  assert.deepEqual([hel.status, await hel.text()], [200, INNEHALL.toString()]);
  const inkomna = new Headers({ range: 'bytes=0-3', origin: 'https://ond.exempel.invalid', 'sec-fetch-site': 'cross-site', cookie: 'a=b' });
  const begaran = await filbegaran('GET', async () => inkomna);
  assert.deepEqual([...begaran.headers.keys()], ['range']);
  const del = await privat.lamnaUt(post, begaran);
  assert.deepEqual([del.status, del.headers.get('content-range'), await del.text()], [206, `bytes 0-3/${post.bytes}`, 'bara']);
  const huvud = await privat.lamnaUt(post, await filbegaran('HEAD'));
  assert.deepEqual([huvud.status, huvud.body], [200, null]);

  await privat.taBort(post);
  assert.equal(filer.size, 0);
});

test('en fil med fel innehåll går aldrig igenom, och ett fel säger varken adress eller nyckel', async (t) => {
  const { filer, svara } = iMinnet(t);
  const { privat } = lagret({ FILLAGER, FILLAGER_NYCKEL })!;
  for (const byte of [INNEHALL.subarray(1), Buffer.from('BARA ETT PROV'), Buffer.alloc(0)]) {
    filer.set(post.path, { typ: contentType, byte });
    await assert.rejects(privat.provaInnehall(post), { kod: 'inaktuell' });
  }
  svara.status = 500;
  await assert.rejects(privat.provaInnehall(post), (fel: Error & { kod: string }) => {
    assert.equal(fel.kod, 'lagring');
    assert.doesNotMatch(`${fel.stack}`, /localhost|prov_prov|\/dockor\//);
    return true;
  });
});
