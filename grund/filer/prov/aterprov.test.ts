// 304 och cachehuvuden: en privat fil återanvänds bara när avtrycket är prövat, och ett fel aldrig.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aterprova } from '../aterprov.ts';

const AVTRYCK = 'a'.repeat(64);
const ETAG = `"sha256-${AVTRYCK}"`;
const fraga = (headers: Record<string, string> = {}, method = 'GET'): Request => new Request('https://spel.invalid/film', { method, headers });
const svar = (status = 200, etag = ETAG): Response =>
  new Response([304, 416, 503].includes(status) ? null : 'hela filen här', {
    status,
    headers: {
      ETag: etag,
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      ...(status === 206 ? { 'Content-Range': 'bytes 0-13/100', 'Content-Length': '14' } : {}),
    },
  });

test('hela och delar av filen behåller sina byte, sitt intervall och frågas om igen', async () => {
  for (const status of [200, 206]) {
    const ut = aterprova(svar(status), fraga(), AVTRYCK);
    assert.equal(ut.status, status);
    assert.equal(await ut.text(), 'hela filen här');
    assert.equal(ut.headers.get('etag'), ETAG);
    assert.equal(ut.headers.get('cache-control'), 'private, no-cache, must-revalidate');
    if (status === 206) assert.equal(ut.headers.get('content-range'), 'bytes 0-13/100');
  }
});

test('samma avtryck ger 304 utan kropp och längd, och strömmen släpps', async () => {
  for (const method of ['GET', 'HEAD']) {
    for (const villkor of [ETAG, `W/${ETAG}`, `"annan", ${ETAG}`, '*']) {
      let slappt = false;
      const strom = new ReadableStream({
        cancel() {
          slappt = true;
        },
      });
      const in206 = new Response(strom, { status: 206, headers: { ETag: ETAG, 'Content-Length': '14', 'Content-Range': 'bytes 0-13/100' } });
      const ut = aterprova(in206, fraga({ 'if-none-match': villkor }, method), AVTRYCK);
      assert.equal(ut.status, 304);
      assert.equal(await ut.text(), '');
      assert.equal(slappt, true);
      assert.equal(ut.headers.has('content-length'), false);
      assert.equal(ut.headers.has('content-range'), false);
    }
  }
});

test('ett annat avtryck ger filen, och fel eller ett oprövat avtryck går aldrig att återanvända', async () => {
  const andrad = aterprova(svar(), fraga({ 'if-none-match': '"gammalt"' }), AVTRYCK);
  assert.equal(andrad.status, 200);
  assert.equal(await andrad.text(), 'hela filen här');
  for (const [status, sha256, etag] of [
    [404, AVTRYCK, ETAG],
    [416, AVTRYCK, ETAG],
    [503, AVTRYCK, ETAG],
    [200, 'b'.repeat(64), ETAG],
    [200, undefined as unknown as string, ETAG],
    [200, AVTRYCK, '"oprovad"'],
  ] as const) {
    const ut = aterprova(svar(status, etag), fraga({ 'if-none-match': ETAG }), sha256);
    assert.equal(ut.status, status);
    assert.equal(ut.headers.get('cache-control'), 'private, no-store');
    await ut.body?.cancel();
  }
  const osaker = aterprova(svar(304, '"fel"'), fraga({ 'if-none-match': ETAG }), AVTRYCK);
  assert.equal(osaker.status, 503);
  assert.equal(osaker.headers.get('cache-control'), 'private, no-store');
  const provad = aterprova(svar(304), fraga({ 'if-none-match': ETAG }), AVTRYCK);
  assert.equal(provad.status, 304);
  assert.equal(provad.headers.get('cache-control'), 'private, no-cache, must-revalidate');
});

test('ett år i webbläsaren bara för en prövad fil på en adress som aldrig byter innehåll', async () => {
  const ETT_AR = 'private, max-age=31536000, immutable';
  for (const status of [200, 206]) {
    const ut = aterprova(svar(status), fraga(), AVTRYCK, { oforanderlig: true });
    assert.equal(ut.status, status);
    assert.equal(await ut.text(), 'hela filen här');
    assert.equal(ut.headers.get('cache-control'), ETT_AR);
  }
  const villkorad = aterprova(svar(), fraga({ 'if-none-match': ETAG }), AVTRYCK, { oforanderlig: true });
  assert.equal(villkorad.status, 304);
  assert.equal(villkorad.headers.get('cache-control'), ETT_AR);
  for (const [fall, ut] of [
    ['annat avtryck', svar(200, `"sha256-${'b'.repeat(64)}"`)],
    ['serverfel', svar(503)],
  ] as const) {
    assert.equal(aterprova(ut, fraga(), AVTRYCK, { oforanderlig: true }).headers.get('cache-control'), 'private, no-store', fall);
  }
  assert.equal(aterprova(svar(), fraga({}, 'POST'), AVTRYCK, { oforanderlig: true }).headers.get('cache-control'), 'private, no-store');
  for (const varde of [undefined, false, 'true', 1]) {
    const ut = aterprova(svar(), fraga(), AVTRYCK, { oforanderlig: varde as boolean });
    assert.equal(ut.headers.get('cache-control'), 'private, no-cache, must-revalidate', String(varde));
  }
});
