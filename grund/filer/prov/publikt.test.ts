// Det publika lagret: aldrig en persons fil, aldrig en överskrivning och aldrig ett svar från fel plats.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { lasFilsokvag, type Slag } from '../format.ts';
import { skapaPubliktLager } from '../publikt.ts';
import type { Fil } from '../typer.ts';
import { postFor, rigg } from './hjalp-lager.ts';

const bytes = Buffer.from('en bakgrund som alla far se');
function filFor(slag: Slag = 'bakgrunder', andrat: Partial<Fil> = {}): Fil {
  const post = postFor(bytes, 'image/png', slag);
  return { ...post, store: 'public', id: lasFilsokvag(post.path)?.id ?? '', slag, personId: null, ...andrat };
}
async function publikt(t: TestContext) {
  const r = await rigg(t);
  return { ...r, publika: skapaPubliktLager(r.lagerval) };
}

test('en persons fil nekas, och leverantören har fått noll anrop', async (t) => {
  const { publika, anrop } = await publikt(t);
  const person = '3f2b8c14-9d5e-4a7b-8c21-0e6f5d4c3b2a';
  for (const [fall, fil] of [
    ['personId på en vanlig bild', filFor('bakgrunder', { personId: person })],
    ['personId som saknas helt', filFor('bakgrunder', { personId: undefined as unknown as null })],
    ['slaget personer', filFor('personer')],
    ['slaget personer med personId', filFor('personer', { personId: person })],
    ['en sökväg under personer med ett annat slag', filFor('personer', { slag: 'bakgrunder' })],
  ] as const) {
    await assert.rejects(publika.spara(fil, bytes), { kod: 'nekad', status: 403 }, fall);
  }
  assert.deepEqual(anrop, []);
});

test('filen och avtrycket prövas före anropet', async (t) => {
  const { publika, anrop } = await publikt(t);
  await assert.rejects(publika.spara(filFor(), Buffer.alloc(bytes.length, 1)), { kod: 'inaktuell' });
  await assert.rejects(publika.spara(filFor(), Buffer.concat([bytes, bytes])), { kod: 'inaktuell' });
  for (const andrat of [{ store: 'blob' }, { store: 'repo' }, { slag: 'bord' }, { id: '3f2b8c14-9d5e-4a7b-8c21-0e6f5d4c3b2a' }] as const) {
    await assert.rejects(publika.spara(filFor('bakgrunder', andrat), bytes), { kod: 'ogiltigt' }, JSON.stringify(andrat));
  }
  await assert.rejects(publika.spara(filFor('bakgrunder', { contentType: 'image/svg+xml' }), bytes), { kod: 'fel_typ' });
  assert.deepEqual(anrop, []);
});

test('filen får sin publika adress och skrivs aldrig över', async (t) => {
  const { publika, objekt, antal } = await publikt(t);
  const fil = filFor();
  assert.deepEqual(await publika.spara(fil, bytes), { url: `https://fixtur.public.blob.vercel-storage.com/${fil.path}` });
  await assert.rejects(publika.spara(fil, bytes), { kod: 'lagring', status: 503 });
  assert.equal(objekt.has(fil.path), true, 'den första filen ligger kvar');
  assert.equal(antal('del'), 0);
});

test('ett svar från fel värd eller sökväg nekas, och det nyskapade objektet tas bort', async (t) => {
  const { publika, klient, objekt, antal } = await publikt(t);
  const { put } = klient;
  for (const [nr, andra] of [
    (url: string) => ({ url: url.replace('.public.', '.private.') }),
    (url: string) => ({ url: url.replace('fixtur.public', 'ond.example') }),
    (url: string) => ({ url: `${url}?x=1` }),
    () => ({ url: 'ingen adress' }),
    () => ({ pathname: 'bakgrunder/annan.png' }),
  ].entries()) {
    klient.put = async (...argument) => {
      const svar = await put(...argument);
      return { ...svar, ...andra(svar.url) };
    };
    await assert.rejects(publika.spara(filFor(), bytes), { kod: 'lagring' });
    assert.equal(objekt.size, 0);
    assert.equal(antal('del'), nr + 1);
  }
});
