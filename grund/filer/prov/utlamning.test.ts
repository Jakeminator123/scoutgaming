// Svaret när en privat fil lämnas ut: aldrig en sida, aldrig SVG och aldrig mer än en kod när något är fel.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { FILTYPER, type Filpost } from '../format.ts';
import { begaran, cachenamn, NYCKEL, postFor, rigg } from './hjalp-lager.ts';

const bytes = Buffer.from('<script>alert(1)</script> och lite till');

async function medFil(t: TestContext, contentType = 'image/png') {
  const r = await rigg(t);
  const post = postFor(bytes, contentType, 'scener');
  r.lagg(post, bytes);
  return { ...r, post };
}

test('varje svar kan aldrig köras som en sida: CSP med sandbox och nosniff', async (t) => {
  const { lager, annatLager, post } = await medFil(t);
  const etag = `"sha256-${post.sha256}"`;
  for (const [status, svar] of [
    [200, await lager.lamnaUt(post, begaran())],
    [200, await lager.lamnaUt(post, begaran({}, 'HEAD'))],
    [206, await lager.lamnaUt(post, begaran({ range: 'bytes=0-3' }))],
    [304, await lager.lamnaUt(post, begaran({ 'if-none-match': etag }))],
    [403, await lager.lamnaUt(post, begaran({ origin: 'https://annan.example' }))],
    [404, await lager.lamnaUt(postFor(bytes), begaran())],
    [405, await lager.lamnaUt(post, begaran({}, 'DELETE'))],
    [416, await lager.lamnaUt(post, begaran({ range: 'bytes=999-' }))],
    [422, await lager.lamnaUt({ ...post, sha256: '0'.repeat(64) }, begaran())],
    [503, await annatLager({ nyckel: () => null }).lamnaUt(post, begaran())],
  ] as const) {
    assert.equal(svar.status, status);
    const csp = svar.headers.get('content-security-policy')?.split(';').map((del) => del.trim());
    assert.deepEqual(csp, ["default-src 'none'", 'sandbox'], String(status));
    assert.equal(svar.headers.get('x-content-type-options'), 'nosniff', String(status));
    assert.equal(svar.headers.get('cross-origin-resource-policy'), 'same-origin', String(status));
    assert.equal(svar.headers.get('cache-control'), 'private, no-store', String(status));
    await svar.body?.cancel();
  }
});

test('bara bild, film och GLB visas på plats, allt annat laddas ned som bilaga', async (t) => {
  const paPlats = ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime', 'model/gltf-binary'];
  for (const contentType of Object.keys(FILTYPER)) {
    const { lager, post } = await medFil(t, contentType);
    for (const method of ['GET', 'HEAD']) {
      const svar = await lager.lamnaUt(post, begaran({}, method));
      assert.equal(svar.status, 200);
      assert.equal(svar.headers.get('content-type'), contentType);
      assert.equal(svar.headers.get('content-disposition'), paPlats.includes(contentType) ? null : 'attachment', contentType);
      await svar.body?.cancel();
    }
  }
});

test('SVG och filer ur ett annat lager lämnas aldrig ut, och leverantören tillfrågas inte', async (t) => {
  const { lager, anrop, post } = await medFil(t);
  const svg = { ...post, path: post.path.replace('.png', '.svg'), contentType: 'image/svg+xml' };
  for (const [status, kod, fel] of [
    [415, 'fel_typ', svg],
    [422, 'ogiltigt', { ...svg, contentType: 'image/png' }],
    [422, 'ogiltigt', { ...post, store: 'public' }],
    [422, 'ogiltigt', { ...post, store: 'repo' }],
    [413, 'for_stor', { ...post, bytes: 2 ** 30 + 1 }],
    [422, 'ogiltigt', null],
  ] as const) {
    const svar = await lager.lamnaUt(fel as Filpost, begaran());
    assert.equal(svar.status, status);
    assert.deepEqual(await svar.json(), { kod });
  }
  assert.deepEqual(anrop, []);
});

test('ett fel bär bara sin kod: ingen sökväg, ingen nyckel och inget ur leverantörens text', async (t) => {
  const { lager, klient, post, mapp } = await medFil(t);
  klient.get = async () => {
    throw new Error(`leverantörens text med ${NYCKEL} och ${post.path}`);
  };
  for (const [kod, svar] of [
    ['lagring', await lager.lamnaUt(post, begaran())],
    ['fel_metod', await lager.lamnaUt(post, begaran({}, 'POST'))],
    ['fel_intervall', await lager.lamnaUt(post, begaran({ range: 'bytes=9-1' }))],
    ['nekad', await lager.lamnaUt(post, begaran({ 'sec-fetch-site': 'cross-site' }))],
  ] as const) {
    assert.equal(await svar.text(), JSON.stringify({ kod }));
    const huvuden = JSON.stringify([...svar.headers]);
    for (const hemligt of [NYCKEL, post.path, post.sha256, mapp, 'leverant']) assert.ok(!huvuden.includes(hemligt), hemligt);
  }
  const huvud = await lager.lamnaUt(post, begaran({}, 'HEAD'));
  assert.equal(huvud.status, 503);
  assert.equal(huvud.body, null);
});

test('ett svar som avbryts direkt släpper filen, så att cachen kan ta bort den', async (t) => {
  const { lager, annatLager, lagg, post, cachade } = await medFil(t);
  await (await lager.lamnaUt(post, begaran())).body?.cancel();
  // Ett lager med ett tak på en byte rensar allt som ingen håller i. Filen stängs strax efter avbrottet.
  const litet = annatLager({ cacheByte: 1 });
  const nasta = Buffer.from('en annan fil');
  const kvar = async (): Promise<boolean> => (await cachade()).includes(cachenamn(post));
  assert.ok(await kvar());
  for (let forsok = 0; forsok < 100 && (await kvar()); forsok++) {
    const annan = postFor(nasta);
    lagg(annan, nasta);
    assert.equal((await litet.lamnaUt(annan, begaran({}, 'HEAD'))).status, 200);
  }
  assert.equal(await kvar(), false);
});
