// Nyckeln som webbläsaren laddar upp en enda fil med. Mot en påhittad funktion som räknar anropen, och mot det riktiga
// paketet, som räknar ut nyckeln utan nät. Nycklarna är påhittade.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { type generateClientTokenFromReadWriteToken, put } from '@vercel/blob/client';
import { beskrivUppladdning, skapaUtfardare } from '../blob.ts';
import { FilFel, type FilFelKod } from '../fel.ts';
import { lasFilsokvag, STORSTA_FIL } from '../format.ts';
import { hamtaNyckel } from '../tillstand.ts';
import type { Tillstandsrad, Utfardare } from '../typer.ts';
import { FRAMMANDE_NYCKEL, NYCKEL, pahittadLeverantor, sattMiljo } from './hjalp-blob.ts';
import { postFor } from './hjalp-lager.ts';

type GorNyckel = typeof generateClientTokenFromReadWriteToken;
type Villkor = Parameters<Utfardare>[0];

const klientnyckelFor = (id: string): string => ['vercel', 'blob', 'client', id, Buffer.from('pahittad').toString('base64')].join('_');
const KLIENTNYCKEL = klientnyckelFor('fixtur');

const bytes = Buffer.from('en tagning som webblasaren skickar');
const post = postFor(bytes);
const omEnKvart = (): Date => new Date(Date.now() + 15 * 60_000);
const villkorFor = (andrat: Partial<Villkor> = {}): Villkor => {
  const { path, contentType } = post;
  return { path, contentType, bytes: bytes.byteLength, gallerTill: omEnKvart(), ...andrat };
};

/** En utfärdare vars paket bara antecknar vad det får. */
function raknande(nyckel: string | null = NYCKEL, svar = KLIENTNYCKEL): { utfardare: Utfardare; anrop: unknown[] } {
  const anrop: unknown[] = [];
  const gorNyckel: GorNyckel = async (val) => {
    anrop.push(val);
    return svar;
  };
  return { utfardare: skapaUtfardare(() => nyckel, gorNyckel), anrop };
}

/** Det som nyckeln bär: signaturen, och villkoren som den är gjord över. */
function oppna(nyckel: string): { signatur: string; innehall: string; villkor: unknown } {
  const [signatur = '', innehall = ''] = Buffer.from(nyckel.split('_')[4] ?? '', 'base64').toString().split('.');
  return { signatur, innehall, villkor: JSON.parse(Buffer.from(innehall, 'base64').toString()) };
}

test('paketet får exakt en sökväg, en typ, en storlek och en sluttid, också för en persons fil', async () => {
  for (const { path, contentType } of [post, postFor(bytes, 'application/pdf', 'personer')]) {
    const { utfardare, anrop } = raknande();
    const gallerTill = omEnKvart();
    assert.equal(await utfardare({ path, contentType, bytes: 34, gallerTill }), KLIENTNYCKEL);
    assert.deepEqual(anrop, [
      {
        token: NYCKEL,
        pathname: path,
        allowedContentTypes: [contentType],
        maximumSizeInBytes: 34,
        validUntil: gallerTill.getTime(),
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: 60,
      },
    ]);
  }
});

test('ett villkor som inte stämmer nekas innan paketet anropas', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const fall: readonly (readonly [string, FilFelKod, Partial<Villkor>])[] = [
    ['hel adress', 'felformad', { path: `https://fixtur.private.blob.vercel-storage.com/${post.path}` }],
    ['främmande sökväg', 'felformad', { path: 'filmklipp/annan.mp4' }],
    ['sökväg uppåt', 'felformad', { path: `../${post.path}` }],
    ['alla filmer', 'fel_typ', { contentType: 'video/*' }],
    ['SVG', 'fel_typ', { contentType: 'image/svg+xml' }],
    ['en typ som inte hör till filslutet', 'ogiltigt', { contentType: 'image/png' }],
    ['noll byte', 'ogiltigt', { bytes: 0 }],
    ['en halv byte', 'ogiltigt', { bytes: 1.5 }],
    ['över 1 GiB', 'for_stor', { bytes: STORSTA_FIL + 1 }],
    ['en tid som är just nu', 'inaktuell', { gallerTill: new Date(1_800_000_000_000) }],
    ['en tid som har gått', 'inaktuell', { gallerTill: new Date(Date.now() - 1) }],
    ['en ogiltig tid', 'inaktuell', { gallerTill: new Date(Number.NaN) }],
  ];
  for (const [vad, kod, andrat] of fall) {
    const { utfardare, anrop } = raknande();
    await assert.rejects(utfardare(villkorFor(andrat)), { name: 'FilFel', kod }, vad);
    assert.deepEqual(anrop, [], vad);
  }
  for (const nyckel of [null, '', ' ', KLIENTNYCKEL, 'fel-form', `${NYCKEL} `, NYCKEL.replace('fixtur', 'fixtur.example')]) {
    const { utfardare, anrop } = raknande(nyckel);
    await assert.rejects(utfardare(villkorFor()), { name: 'FilFel', kod: 'lagring' }, String(nyckel));
    assert.deepEqual(anrop, [], String(nyckel));
  }
});

test('det riktiga paketet: nyckeln bär exakt villkoren, signerade med lagrets nyckel, och aldrig en nyckel i klartext', async (t) => {
  sattMiljo(t, { BLOB_READ_WRITE_TOKEN: FRAMMANDE_NYCKEL });
  const { anrop } = pahittadLeverantor(t);
  const villkor = villkorFor();
  const nyckel = await skapaUtfardare(() => NYCKEL)(villkor);
  const { signatur, innehall, villkor: burna } = oppna(nyckel);
  assert.deepEqual(burna, {
    pathname: villkor.path,
    allowedContentTypes: [villkor.contentType],
    maximumSizeInBytes: villkor.bytes,
    validUntil: villkor.gallerTill.getTime(),
    addRandomSuffix: false,
    allowOverwrite: false,
    cacheControlMaxAge: 60,
  });
  assert.equal(signatur, createHmac('sha256', NYCKEL).update(innehall).digest('hex'));
  assert.ok(nyckel.startsWith(['vercel', 'blob', 'client', 'fixtur', ''].join('_')));
  for (const hemlig of [NYCKEL, FRAMMANDE_NYCKEL]) assert.ok(!`${nyckel} ${signatur} ${JSON.stringify(burna)}`.includes(hemlig));
  await assert.rejects(skapaUtfardare(() => null)(villkorFor()), { kod: 'lagring' });
  assert.deepEqual(anrop, [], 'nyckeln räknas ut utan nät');
});

test('svarar paketet med något annat än en nyckel för samma lager lämnas det aldrig ut', async () => {
  for (const svar of [NYCKEL, klientnyckelFor('framling'), '', ' ', ['vercel', 'blob', 'client', 'fixtur', ''].join('_')]) {
    const { utfardare, anrop } = raknande(NYCKEL, svar);
    await assert.rejects(utfardare(villkorFor()), { name: 'FilFel', kod: 'lagring' }, svar);
    assert.equal(anrop.length, 1);
  }
});

test('webbläsaren skickar filen till samma adress, med samma metod och huvuden, som paketets egen put', async (t) => {
  const { anrop, byt } = pahittadLeverantor(t);
  const { path, contentType } = post;
  const nyckel = await skapaUtfardare(() => NYCKEL)(villkorFor());
  // Utan typ på kroppen lägger fetch aldrig till något eget huvud.
  const kropp = new Blob([bytes]);

  byt(() => Response.json({}));
  await put(path, kropp, { access: 'private', token: nyckel, contentType });
  byt(() => Response.json({}));
  const { adress, metod, huvuden } = beskrivUppladdning({ path, contentType, nyckel });
  await fetch(adress, { method: metod, headers: huvuden, body: kropp });

  const [paketets, vart] = anrop.map((ett) => {
    const { 'x-api-blob-request-id': id = '', ...resten } = Object.fromEntries(ett.huvuden);
    assert.match(id, /^fixtur:\d{13}:[0-9a-f]+$/);
    return { metod: ett.metod, adress: ett.adress.href, huvuden: resten, kropp: ett.kropp };
  });
  assert.equal(anrop.length, 2);
  assert.equal(paketets?.huvuden.authorization, `Bearer ${nyckel}`);
  assert.equal(paketets?.huvuden['x-vercel-blob-access'], 'private');
  assert.deepEqual(vart, paketets);
});

test('lagrets egen nyckel, en främmande sökväg och fel typ ger aldrig ett huvud, och miljön flyttar aldrig adressen', (t) => {
  sattMiljo(t, { VERCEL_BLOB_API_URL: 'https://annan-vard.invalid', NEXT_PUBLIC_VERCEL_BLOB_API_URL: 'https://annan-vard.invalid' });
  const fil = { path: post.path, contentType: post.contentType, nyckel: KLIENTNYCKEL };
  assert.equal(beskrivUppladdning(fil).adress, `https://vercel.com/api/blob/?${new URLSearchParams({ pathname: post.path })}`);
  const fall: readonly (readonly [FilFelKod, Partial<typeof fil>])[] = [
    ['lagring', { nyckel: NYCKEL }],
    ['lagring', { nyckel: '' }],
    ['lagring', { nyckel: `${KLIENTNYCKEL}\r\nx-annat: 1` }],
    ['felformad', { path: `https://annan-vard.invalid/${post.path}` }],
    ['felformad', { path: `${post.path}&pathname=annan` }],
    ['fel_typ', { contentType: 'image/png' }],
    ['fel_typ', { contentType: 'video/*' }],
  ];
  for (const [kod, andrat] of fall) assert.throws(() => beskrivUppladdning({ ...fil, ...andrat }), { name: 'FilFel', kod }, JSON.stringify(andrat));
});

test('genom hamtaNyckel: tillståndet bär nyckeln, och ett fel bär varken nyckel, sökväg eller paketets text', async () => {
  const { path, sha256, contentType } = post;
  const rad: Tillstandsrad = { id: lasFilsokvag(path)?.id ?? '', path, sha256, bytes: bytes.byteLength, contentType, gallerTill: omEnKvart() };
  const { token, ...resten } = await hamtaNyckel(skapaUtfardare(() => NYCKEL), rad);
  assert.deepEqual(resten, { id: rad.id, path, gallerTill: rad.gallerTill });
  assert.partialDeepStrictEqual(oppna(token).villkor, { pathname: path });

  const faller: GorNyckel = async () => {
    throw new Error(`paketets text om ${path} och ${NYCKEL}`);
  };
  for (const utfardare of [skapaUtfardare(() => NYCKEL, faller), skapaUtfardare(() => NYCKEL, async () => NYCKEL), skapaUtfardare(() => 'fel-form')]) {
    await assert.rejects(hamtaNyckel(utfardare, rad), (fel) => {
      assert.ok(fel instanceof FilFel && fel.kod === 'lagring');
      const allt = inspect(fel, { depth: null, showHidden: true });
      for (const hemligt of [NYCKEL, 'fel-form', path, 'paketets text']) assert.ok(!allt.includes(hemligt), 'felet bär något hemligt');
      return true;
    });
  }
});
