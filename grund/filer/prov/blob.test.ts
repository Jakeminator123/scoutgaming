// Översättningen till leverantörens paket, mot påhittade funktioner som räknar anropen. Inget går ut på nätet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BlobAccessError, BlobNotFoundError, BlobStoreNotFoundError } from '@vercel/blob';
import { type Blobpaket, skapaPrivatKlient, skapaPublikKlient } from '../blob.ts';
import type { BlobKlient } from '../typer.ts';
import { postFor } from './hjalp-lager.ts';

const NYCKEL = ['vercel', 'blob', 'rw', 'Fixtur1', 'bara_for-prov'].join('_');
const LAGREN = ['private', 'public'] as const;
type Lagret = (typeof LAGREN)[number];

const bytes = Buffer.from('en fil hos leverantoren');
const typ = 'video/mp4';
const { path } = postFor(bytes, typ);
const abortSignal = new AbortController().signal;
const val = { nyckel: NYCKEL, abortSignal };

const adress = (lagret: Lagret): string => `https://fixtur1.${lagret}.blob.vercel-storage.com/${path}`;
/** Det paketet svarar, med fälten som aldrig ska följa med. */
const objekt = (lagret: Lagret) => ({
  url: adress(lagret),
  downloadUrl: `${adress(lagret)}?download=1`,
  pathname: path,
  contentType: typ,
  contentDisposition: 'inline',
  cacheControl: 'max-age=60',
  uploadedAt: new Date(0),
  etag: 'e',
  size: bytes.byteLength,
});
const strom = (): ReadableStream<Uint8Array> => new Response(bytes).body as ReadableStream<Uint8Array>;

type Anrop = { metod: keyof Blobpaket; path: unknown; val: Record<string, unknown> };

function pahittat(lagret: Lagret, andrat: Partial<Blobpaket> = {}): { klient: BlobKlient; anrop: Anrop[]; kroppar: unknown[] } {
  const anrop: Anrop[] = [];
  const kroppar: unknown[] = [];
  const svar: Blobpaket = {
    put: async () => objekt(lagret),
    head: async () => objekt(lagret),
    get: async () => ({ statusCode: 200, stream: strom(), headers: new Headers({ 'x-prov': 'ja' }), blob: objekt(lagret) }),
    del: async () => {},
    ...andrat,
  };
  const skapa = lagret === 'private' ? skapaPrivatKlient : skapaPublikKlient;
  const klient = skapa({
    put: (sokvag, kropp, ra) => {
      anrop.push({ metod: 'put', path: sokvag, val: { ...ra } });
      kroppar.push(kropp);
      return svar.put(sokvag, kropp, ra);
    },
    head: (sokvag, ra) => {
      anrop.push({ metod: 'head', path: sokvag, val: { ...ra } });
      return svar.head(sokvag, ra);
    },
    get: (sokvag, ra) => {
      anrop.push({ metod: 'get', path: sokvag, val: { ...ra } });
      return svar.get(sokvag, ra);
    },
    del: (sokvag, ra) => {
      anrop.push({ metod: 'del', path: sokvag, val: { ...ra } });
      return svar.del(sokvag, ra);
    },
  });
  return { klient, anrop, kroppar };
}

/** Alla fyra anropen ska neka med koden, utan att paketet anropas. */
async function nekas(lagret: Lagret, kod: string, { sokvag = path, nyckel = NYCKEL } = {}): Promise<void> {
  const { klient, anrop } = pahittat(lagret);
  const sitt = { nyckel, abortSignal };
  const forsok = {
    put: () => klient.put(sokvag, bytes, { ...sitt, access: lagret, contentType: typ }),
    head: () => klient.head(sokvag, sitt),
    get: () => klient.get(sokvag, { ...sitt, access: lagret }),
    del: () => klient.del(sokvag, sitt),
  };
  for (const [metod, gor] of Object.entries(forsok)) await assert.rejects(gor, { name: 'FilFel', kod }, `${lagret} ${metod} ${sokvag}`);
  assert.deepEqual(anrop, []);
}

test('varje anrop bär lagrets egen åtkomst, nyckeln, de fasta inställningarna och samma avbrott', async () => {
  for (const lagret of LAGREN) {
    const { klient, anrop, kroppar } = pahittat(lagret);
    const kalla = strom();
    await klient.put(path, bytes, { ...val, access: lagret, contentType: typ });
    await klient.put(path, kalla, { ...val, access: lagret, contentType: typ, livslangdSek: 3600 });
    await klient.head(path, val);
    await klient.get(path, { ...val, access: lagret });
    await klient.del(path, val);

    const lika = { token: NYCKEL, abortSignal };
    const sparas = { ...lika, access: lagret, contentType: typ, addRandomSuffix: false, allowOverwrite: false };
    // Det privata lagret har alltid 60 sekunder. I det publika gäller leverantörens förval när ingen livslängd är sagd.
    const [utan, med] = lagret === 'private' ? [{ cacheControlMaxAge: 60 }, { cacheControlMaxAge: 60 }] : [{}, { cacheControlMaxAge: 3600 }];
    assert.deepEqual(anrop, [
      { metod: 'put', path, val: { ...sparas, ...utan } },
      { metod: 'put', path, val: { ...sparas, ...med } },
      { metod: 'head', path, val: lika },
      { metod: 'get', path, val: { ...lika, access: lagret, useCache: false } },
      { metod: 'del', path, val: lika },
    ]);
    for (const { metod, val: fick } of anrop) assert.equal(fick.abortSignal, abortSignal, metod);
    assert.equal(kroppar[1], kalla, 'en ström skickas som den är');
  }
});

test('en del av ett större minne skickas som just den delen, utan kopia', async () => {
  const { klient, kroppar } = pahittat('private');
  const stort = new Uint8Array([9, 9, 1, 2, 3, 9]);
  await klient.put(path, stort.subarray(2, 5), { ...val, access: 'private', contentType: typ });
  const [kropp] = kroppar;
  assert.ok(Buffer.isBuffer(kropp));
  assert.deepEqual([...kropp], [1, 2, 3]);
  assert.equal(kropp.buffer, stort.buffer);
});

test('det ena lagrets klient ber aldrig om det andra lagrets åtkomst', async () => {
  for (const [lagret, fel] of [['private', 'public'], ['public', 'private']] as const) {
    const { klient, anrop } = pahittat(lagret);
    await assert.rejects(klient.put(path, bytes, { ...val, access: fel, contentType: typ }), { kod: 'nekad' });
    await assert.rejects(klient.get(path, { ...val, access: fel }), { kod: 'nekad' });
    assert.deepEqual(anrop, []);
  }
});

test('en persons fil når aldrig det publika lagret, i något av anropen', async () => {
  const sokvag = postFor(bytes, typ, 'personer').path;
  await nekas('public', 'nekad', { sokvag });
  const { klient, anrop } = pahittat('private');
  await klient.head(sokvag, val);
  assert.equal(anrop.length, 1, 'det privata lagret tar emot den');
});

test('en hel adress, en främmande sökväg och fel filtyp når aldrig paketet', async () => {
  for (const lagret of LAGREN) {
    for (const sokvag of [adress(lagret), `https://frammande.example/${path}`, `/${path}`, `../${path}`, `${path}?a=1`, path.replace('.mp4', '.svg'), '']) {
      await nekas(lagret, 'felformad', { sokvag });
    }
    const { klient, anrop } = pahittat(lagret);
    for (const contentType of ['image/png', 'image/svg+xml', '']) {
      await assert.rejects(klient.put(path, bytes, { ...val, access: lagret, contentType }), { kod: 'fel_typ' });
    }
    assert.deepEqual(anrop, []);
  }
});

test('utan en hel nyckel når inget paketet, som annars letar efter en annan i miljön', async () => {
  const delar = ['vercel', 'blob', 'rw'];
  const felaktiga = [
    '',
    '   ',
    'lokal',
    delar.join('_'),
    [...delar, 'Fixtur1'].join('_'),
    [...delar, 'Fixtur1', ''].join('_'),
    [...delar, '', 'rest'].join('_'),
    ['vercel', 'blob', 'client', 'Fixtur1', 'rest'].join('_'),
    // Lagrets id blir en del av värden som nyckeln skickas till.
    [...delar, 'frammande.example/', 'rest'].join('_'),
  ];
  for (const lagret of LAGREN) for (const nyckel of felaktiga) await nekas(lagret, 'lagring', { nyckel });
});

test('null betyder bara att filen saknas', async () => {
  const kastar = (fel: Error) => async (): Promise<never> => {
    throw fel;
  };
  const saknas = pahittat('private', { head: kastar(new BlobNotFoundError()), get: async () => null, del: kastar(new BlobNotFoundError()) }).klient;
  assert.equal(await saknas.head(path, val), null);
  assert.equal(await saknas.get(path, { ...val, access: 'private' }), null);
  await saknas.del(path, val);

  for (const [fel, namn] of [
    [new BlobStoreNotFoundError(), 'BlobStoreNotFoundError'],
    [new BlobAccessError(), 'BlobAccessError'],
    [new TypeError('fetch failed'), 'TypeError'],
  ] as const) {
    const kasta = kastar(fel);
    const { klient } = pahittat('private', { put: kasta, head: kasta, get: kasta, del: kasta });
    for (const gor of [
      () => klient.put(path, bytes, { ...val, access: 'private', contentType: typ }),
      () => klient.head(path, val),
      () => klient.get(path, { ...val, access: 'private' }),
      () => klient.del(path, val),
    ]) {
      // Samma fel, med klassens namn till diagnosen.
      await assert.rejects(gor, (fick: unknown) => fick === fel && fel.name === namn);
    }
  }

  const oforandrad = pahittat('private', {
    get: async () => ({ statusCode: 304, stream: null, headers: new Headers(), blob: { ...objekt('private'), contentType: null, size: null } }),
  }).klient;
  await assert.rejects(oforandrad.get(path, { ...val, access: 'private' }), { kod: 'lagring' });
});

test('svaret bär bara våra egna fält, aldrig adressen för nedladdning', async () => {
  for (const lagret of LAGREN) {
    const { klient } = pahittat(lagret);
    const sparad = { url: adress(lagret), pathname: path, contentType: typ };
    const hel = { ...sparad, size: bytes.byteLength };
    assert.deepEqual(await klient.put(path, bytes, { ...val, access: lagret, contentType: typ }), sparad);
    assert.deepEqual(await klient.head(path, val), hel);
    const svar = await klient.get(path, { ...val, access: lagret });
    assert.ok(svar);
    assert.deepEqual(Object.keys(svar).sort(), ['blob', 'headers', 'stream']);
    assert.deepEqual(svar.blob, hel);
    assert.equal(svar.headers.get('x-prov'), 'ja');
    assert.deepEqual(Buffer.from(await new Response(svar.stream).arrayBuffer()), bytes);
    assert.equal(await klient.del(path, val), undefined);
  }
});
