// Den lokala filklienten genom de riktiga lagren.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { lasFilsokvag } from '../format.ts';
import { skapaPrivatLager } from '../lager.ts';
import { skapaLokalKlient } from '../lokal.ts';
import { skapaPubliktLager } from '../publikt.ts';
import type { Lagerval } from '../typer.ts';
import { begaran, NYCKEL, postFor } from './hjalp-lager.ts';

const bytes = Buffer.from('en fil pa den egna datorn');

async function lokalt(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-lokal-'));
  t.after(() => rm(rot, { recursive: true, force: true }));
  const filer = join(rot, 'filer');
  const klient = skapaLokalKlient(filer);
  const val: Lagerval = { klient: async () => klient, nyckel: () => NYCKEL, cacheMapp: join(rot, 'cache') };
  const anrop = { nyckel: NYCKEL, abortSignal: AbortSignal.timeout(30_000) };
  return { rot, filer, klient, val, anrop, lager: skapaPrivatLager(val) };
}

test('en privat fil sparas, prövas, lämnas ut och tas bort', async (t) => {
  const { filer, klient, val, anrop, lager } = await lokalt(t);
  const post = await lager.spara(postFor(bytes), bytes);
  assert.ok(existsSync(join(filer, 'private', post.path)));
  assert.equal(await lager.provaMetadata(post), 200);
  await lager.provaInnehall(post);
  // En egen cachemapp, så att filen verkligen läses hos klienten.
  const annat = skapaPrivatLager({ ...val, cacheMapp: join(filer, 'ny-cache') });
  assert.deepEqual(Buffer.from(await (await annat.lamnaUt(post, begaran())).arrayBuffer()), bytes);
  await assert.rejects(lager.spara(post, bytes), { kod: 'lagring' });
  assert.equal(await lager.provaMetadata(post), 200, 'den första filen ligger kvar');
  await klient.del(post.path, anrop);
  assert.equal(await lager.provaMetadata(post), 404);
  await assert.rejects(lager.provaInnehall(post), { kod: 'saknas' });
  await klient.del(post.path, anrop);
});

test('en ström sparas, och ett fel avtryck lämnar ingen halv fil', async (t) => {
  const { filer, lager } = await lokalt(t);
  const strom = (innehall: Uint8Array): ReadableStream<Uint8Array> => new Response(Buffer.from(innehall)).body as ReadableStream<Uint8Array>;
  const post = await lager.spara(postFor(bytes, 'model/gltf-binary', 'dockor'), strom(bytes));
  assert.equal(await lager.provaMetadata(post), 200);
  const fel = postFor(bytes);
  await assert.rejects(lager.spara(fel, strom(Buffer.alloc(bytes.length, 1))), { kod: 'inaktuell' });
  assert.equal(existsSync(join(filer, 'private', fel.path)), false);
});

test('en publik fil ligger för sig, och det privata lagret når den inte', async (t) => {
  const { filer, klient, val, anrop, lager } = await lokalt(t);
  const post = postFor(bytes, 'image/webp', 'bakgrunder');
  const id = lasFilsokvag(post.path)?.id ?? '';
  const { url } = await skapaPubliktLager(val).spara({ ...post, store: 'public', id, slag: 'bakgrunder', personId: null }, bytes);
  assert.equal(url, `https://lokal.public.blob.vercel-storage.com/${post.path}`);
  assert.deepEqual(await readdir(filer), ['public']);
  await assert.rejects(lager.provaInnehall(post), { kod: 'saknas' });
  assert.equal(await lager.provaMetadata(post), 503);
  await klient.del(post.path, anrop);
  assert.equal(await klient.head(post.path, anrop), null);
});

test('en sökväg utanför formen nekas i alla fyra anropen', async (t) => {
  const { filer, klient, anrop } = await lokalt(t);
  const { path } = postFor(bytes);
  for (const fel of ['../hemligt.png', `../${path}`, `private/${path}`, path.replace('.mp4', '.svg'), '']) {
    for (const forsok of [
      () => klient.put(fel, bytes, { ...anrop, access: 'private', contentType: 'video/mp4' }),
      () => klient.head(fel, anrop),
      () => klient.get(fel, { ...anrop, access: 'private' }),
      () => klient.del(fel, anrop),
    ]) {
      await assert.rejects(forsok, { kod: 'felformad' }, fel);
    }
  }
  await assert.rejects(klient.put(path, bytes, { ...anrop, access: 'private', contentType: 'image/png' }), { kod: 'fel_typ' });
  assert.equal(existsSync(filer), false);
});

test('en absolut sökväg, en enhetsbokstav, omvända snedstreck och .. mitt i nekas, och filen utanför mappen är orörd', async (t) => {
  const { rot, filer, klient, anrop } = await lokalt(t);
  const { path } = postFor(bytes);
  const [slag = '', id = '', namn = ''] = path.split('/');
  // Dit de olika sökvägarna hade lett, om de hade gått igenom.
  const utanfor = join(rot, namn);
  await writeFile(utanfor, 'orörd');
  for (const fel of [
    utanfor,
    utanfor.replaceAll('\\', '/'),
    `/${path}`,
    `//dator/${path}`,
    `C:${path}`,
    `C:/${path}`,
    `C:\\${path}`,
    path.replaceAll('/', '\\'),
    `${slag}\\..\\..\\..\\${namn}`,
    `${slag}/../../../${namn}`,
    `${slag}/${id}/../../../../${namn}`,
    `${slag}/../${path}`,
    `${slag}/./${id}/${namn}`,
    `${slag}/${id}/..\\${namn}`,
    `${path}/..`,
    `${path}\0`,
    `${path}\n`,
  ]) {
    for (const access of ['private', 'public'] as const) {
      await assert.rejects(async () => klient.put(fel, bytes, { ...anrop, access, contentType: 'video/mp4' }), { kod: 'felformad' }, fel);
      await assert.rejects(async () => klient.get(fel, { ...anrop, access }), { kod: 'felformad' }, fel);
    }
    await assert.rejects(async () => klient.head(fel, anrop), { kod: 'felformad' }, fel);
    await assert.rejects(async () => klient.del(fel, anrop), { kod: 'felformad' }, fel);
  }
  assert.equal(await readFile(utanfor, 'utf8'), 'orörd');
  assert.equal(existsSync(filer), false);
  assert.deepEqual(await readdir(rot), [namn]);
});

test('klienten nekas i production', (t) => {
  const fore = process.env.NODE_ENV;
  t.after(() => {
    if (fore === undefined) delete process.env.NODE_ENV;
    else Object.assign(process.env, { NODE_ENV: fore });
  });
  Object.assign(process.env, { NODE_ENV: 'production' });
  assert.throws(() => skapaLokalKlient(tmpdir()), { kod: 'nekad', status: 403 });
});
