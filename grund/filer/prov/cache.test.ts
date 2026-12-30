// Prövningen av metadata laddar aldrig ned filen, och nedladdningscachen håller sitt tak i byte.
import assert from 'node:assert/strict';
import { mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Filpost } from '../format.ts';
import { FORVALD_CACHE } from '../cache.ts';
import type { PrivatLager } from '../typer.ts';
import { avtryck, begaran, cachenamn, postFor, rigg } from './hjalp-lager.ts';

type Fil = { bytes: Buffer; post: Filpost };
function fil(namn: string, utfyllnad = 0): Fil {
  const bytes = Buffer.concat([Buffer.from(`glTF-fixtur-for-cachen:${namn}`), Buffer.alloc(utfyllnad, 7)]);
  return { bytes, post: postFor(bytes, 'model/gltf-binary', 'dockor') };
}
const storlek = fil('x').bytes.length;
const huvud = async (lager: PrivatLager, { post }: Fil): Promise<void> => {
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 200);
};

test('metadata jämförs med posten, och ingenting laddas ned', async (t) => {
  const r = await rigg(t);
  const { bytes, post } = fil('metadata');
  const prova = (): Promise<number> => r.lager.provaMetadata(post);
  assert.equal(await prova(), 404, 'filen saknas');
  r.lagg(post, bytes);
  assert.equal(await prova(), 200);
  r.lagg(post, Buffer.concat([bytes, Buffer.from('x')]));
  assert.equal(await prova(), 409, 'annan storlek');
  r.lagg(post, bytes, { contentType: 'video/webm' });
  assert.equal(await prova(), 409, 'annan typ');
  r.lagg(post, bytes, { pathname: 'dockor/annan.glb' });
  assert.equal(await prova(), 503, 'ett annat objekt');
  r.lagg(post, bytes, { url: `https://fixtur.public.blob.vercel-storage.com/${post.path}` });
  assert.equal(await prova(), 503, 'inte det privata lagret');
  r.lagg(post, bytes);
  const { head } = r.klient;
  r.klient.head = async () => {
    throw Object.assign(new Error('leverantören är nere'), { statusCode: 500 });
  };
  assert.equal(await prova(), 503, 'fel hos leverantören');
  r.klient.head = head;
  assert.equal(await r.annatLager({ nyckel: () => null }).provaMetadata(post), 503, 'nyckeln saknas');
  await assert.rejects(r.lager.provaMetadata({ ...post, sha256: '0'.repeat(64) }), { kod: 'ogiltigt', status: 422 });
  assert.equal(r.antal('get'), 0);
  assert.deepEqual(await r.cachade(), [], 'inget läggs i cachen');
});

test('cachen håller sitt tak: äldst använd går först, räknat från det som redan ligger på disk', async (t) => {
  const tak = storlek * 2 + 4;
  const r = await rigg(t, { cacheByte: tak });
  // Kvar sedan en tidigare process. En gammal fil räknas och går först. En .part-fil är en pågående nedladdning.
  await writeFile(join(r.mapp, 'tidigare.glb'), Buffer.alloc(storlek));
  const gammal = new Date(Date.now() - 3_600_000);
  await utimes(join(r.mapp, 'tidigare.glb'), gammal, gammal);
  await writeFile(join(r.mapp, 'pagar.glb.part'), Buffer.alloc(tak * 4));
  const [a, b, c] = [fil('a'), fil('b'), fil('c')];
  for (const { post, bytes } of [a, b, c]) r.lagg(post, bytes);
  await huvud(r.lager, a);
  assert.deepEqual(await r.cachade(), [cachenamn(a.post), 'tidigare.glb', 'pagar.glb.part'].sort());
  await huvud(r.lager, b);
  assert.deepEqual(await r.cachade(), [cachenamn(a.post), cachenamn(b.post), 'pagar.glb.part'].sort());
  await huvud(r.lager, a); // a är nu senast använd
  await huvud(r.lager, c);
  assert.deepEqual(await r.cachade(), [cachenamn(a.post), cachenamn(c.post), 'pagar.glb.part'].sort());
  // En bortrensad fil laddas ned och prövas igen när den behövs.
  const fore = r.antal('get');
  const svar = await r.lager.lamnaUt(b.post, begaran());
  assert.equal(svar.status, 200);
  assert.deepEqual(Buffer.from(await svar.arrayBuffer()), b.bytes);
  assert.equal(r.antal('get'), fore + 1);
});

test('en fil som lämnas ut rensas aldrig', async (t) => {
  // a är så stor att svaret fortfarande läser filen när de andra kommer.
  const [a, b, c, d] = [fil('a', 4 * 1024 * 1024), fil('b'), fil('c'), fil('d')];
  const r = await rigg(t, { cacheByte: a.bytes.length + storlek + 4 });
  for (const { post, bytes } of [a, b, c, d]) r.lagg(post, bytes);
  const pagaende = await r.lager.lamnaUt(a.post, begaran());
  assert.equal(pagaende.status, 200);
  await huvud(r.lager, b);
  await huvud(r.lager, c);
  assert.deepEqual(await r.cachade(), [cachenamn(a.post), cachenamn(c.post)].sort(), 'b gick i stället för a, som lämnas ut');
  assert.equal(avtryck(Buffer.from(await pagaende.arrayBuffer())), a.post.sha256, 'svaret är helt');
  // När a är släppt är den äldst, och nästa nedladdning tar bort den.
  await huvud(r.lager, d);
  assert.deepEqual(await r.cachade(), [cachenamn(c.post), cachenamn(d.post)].sort());
});

test('en rensning som misslyckas fäller aldrig en utlämning', async (t) => {
  const r = await rigg(t, { cacheByte: storlek * 2 + 4 });
  const [a, b, c, d] = [fil('a'), fil('b'), fil('c'), fil('d')];
  for (const { post, bytes } of [a, b, c, d]) r.lagg(post, bytes);
  await huvud(r.lager, a);
  await huvud(r.lager, b);
  // a går inte att ta bort: en mapp har tagit namnet.
  await rm(join(r.mapp, cachenamn(a.post)));
  await mkdir(join(r.mapp, cachenamn(a.post)));
  await huvud(r.lager, c);
  assert.deepEqual(await r.cachade(), [a, b, c].map(({ post }) => cachenamn(post)).sort());
  // Den räknas igen, och nästa rensning håller taket för resten.
  await huvud(r.lager, d);
  assert.deepEqual(await r.cachade(), [cachenamn(a.post), cachenamn(d.post)].sort());
});

test('taket är 400 MB när inget annat går att läsa', async (t) => {
  assert.equal(FORVALD_CACHE, 400 * 1024 * 1024);
  for (const cacheByte of [Number.NaN, 0, -5, 1.5]) {
    const r = await rigg(t, { cacheByte });
    for (const en of [fil('a'), fil('b'), fil('c')]) {
      r.lagg(en.post, en.bytes);
      await huvud(r.lager, en);
    }
    assert.equal((await r.cachade()).length, 3);
  }
});
