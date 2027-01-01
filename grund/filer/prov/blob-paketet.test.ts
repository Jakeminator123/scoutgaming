// Det riktiga paketet hela vägen från lagret till nätets fetch, som är utbytt. Inget når nätet.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { inspect } from 'node:util';
import { skapaPrivatKlient, skapaPublikKlient } from '../blob.ts';
import { FilFel } from '../fel.ts';
import { lasFilsokvag, publikAdress } from '../format.ts';
import { skapaPrivatLager } from '../lager.ts';
import { skapaPubliktLager } from '../publikt.ts';
import type { Fil, Lagerval, Leverantorsfel, PrivatLager } from '../typer.ts';
import {
  type Anrop,
  type Bytt,
  felsvar,
  FRAMMANDE_NYCKEL,
  hanger,
  type Leverantor,
  NYCKEL,
  pahittadLeverantor,
  PRIVAT_VARD,
  PUBLIK_VARD,
  sattMiljo,
} from './hjalp-blob.ts';
import { postFor } from './hjalp-lager.ts';

const bytes = Buffer.from('0000ftypisom00000en pahittad film, byte for byte');

async function privat(t: TestContext): Promise<Leverantor & { lager: PrivatLager; diagnoser: Leverantorsfel[]; cachade(): Promise<string[]> }> {
  const cacheMapp = await mkdtemp(join(tmpdir(), 'scout-filer-'));
  t.after(() => rm(cacheMapp, { recursive: true, force: true }));
  const diagnoser: Leverantorsfel[] = [];
  const val: Lagerval = { klient: async () => skapaPrivatKlient(), nyckel: () => NYCKEL, cacheMapp, vidFel: (fel) => void diagnoser.push(fel) };
  return { ...pahittadLeverantor(t), lager: skapaPrivatLager(val), diagnoser, cachade: () => readdir(cacheMapp) };
}

/** Det som avgör vem som får läsa filen och hur den sparas. */
const installningar = ({ metod, adress, huvuden }: Anrop) => ({
  metod,
  adress: adress.href,
  nyckel: huvuden.get('authorization'),
  access: huvuden.get('x-vercel-blob-access'),
  skrivOver: huvuden.get('x-allow-overwrite'),
  slumpatNamn: huvuden.get('x-add-random-suffix'),
  livslangd: huvuden.get('x-cache-control-max-age'),
  typ: huvuden.get('x-content-type'),
});
const putFor = (path: string, access: string, livslangd: string, typ: string) => ({
  metod: 'PUT',
  adress: `https://vercel.com/api/blob/?${new URLSearchParams({ pathname: path })}`,
  nyckel: `Bearer ${NYCKEL}`,
  access,
  skrivOver: '0',
  slumpatNamn: '0',
  livslangd,
  typ,
});

test('svarar leverantören 500 skickar paketet om hela filen med samma inställningar', async (t) => {
  const { lager, anrop, filer, byt } = await privat(t);
  const post = postFor(bytes);
  byt(() => felsvar(500, 'internal_server_error'));
  assert.deepEqual(await lager.spara(post, bytes), post);
  const forsok = anrop.filter(({ metod }) => metod === 'PUT');
  assert.equal(forsok.length, 2);
  for (const ett of forsok) {
    assert.deepEqual(ett.kropp, bytes);
    assert.deepEqual(installningar(ett), putFor(post.path, 'private', '60', 'video/mp4'));
  }
  assert.deepEqual(filer.get(post.path)?.bytes, bytes);

  // En läsning går förbi paketets omförsök.
  const fore = anrop.length;
  byt(() => felsvar(500, 'internal_server_error'));
  await assert.rejects(lager.provaInnehall(post), { kod: 'lagring' });
  assert.equal(anrop.length, fore + 1);
});

test('ett fel ur spara säger inte om filen sparades: den ligger kvar, skrivs aldrig över och går att ta bort', async (t) => {
  const { lager, anrop, filer, byt } = await privat(t);
  const post = postFor(bytes, 'application/pdf', 'personer');
  const metoder = (): string[] => anrop.splice(0).map(({ metod }) => metod);

  // Leverantören sparar filen, men svaret tappas. Omförsöket nekas, eftersom filen redan finns.
  byt((riktigt) => {
    riktigt();
    return felsvar(500, 'internal_server_error');
  });
  await assert.rejects(lager.spara(post, bytes), { kod: 'lagring' });
  assert.deepEqual(metoder(), ['PUT', 'PUT']);
  assert.deepEqual([...filer.keys()], [post.path]);
  await assert.rejects(lager.spara(post, bytes), { kod: 'lagring' });
  assert.deepEqual(metoder(), ['PUT']);
  // Den som har sparat sökvägen kan ta bort filen.
  await lager.taBort(post);
  assert.equal(filer.size, 0);
  metoder();

  const fragare = new AbortController();
  byt((riktigt, signal) => {
    riktigt();
    fragare.abort();
    return hanger(signal);
  });
  await assert.rejects(lager.spara(post, bytes, fragare.signal), { kod: 'avbruten' });
  assert.deepEqual(metoder(), ['PUT']);
  assert.deepEqual([...filer.keys()], [post.path]);
});

test('en ström skickas aldrig om: ett försök, lagring och ingen halv fil', async (t) => {
  const { lager, anrop, filer, byt, cachade } = await privat(t);
  byt(() => felsvar(500, 'internal_server_error'));
  await assert.rejects(lager.spara(postFor(bytes), new Blob([bytes]).stream()), { kod: 'lagring' });
  assert.equal(anrop.length, 1);
  assert.deepEqual(anrop[0]?.kropp, bytes, 'försöket bar hela filen');
  assert.equal(filer.size, 0);
  assert.deepEqual(await cachade(), []);
});

test('det privata lagret hela vägen: rätt nyckel i varje anrop, bara privat, och aldrig en nyckel ur miljön', async (t) => {
  sattMiljo(t, { BLOB_READ_WRITE_TOKEN: FRAMMANDE_NYCKEL });
  const { lager, anrop, filer } = await privat(t);
  const post = postFor(bytes, 'application/pdf', 'personer');
  assert.equal(await lager.provaMetadata(post), 404);
  await lager.spara(post, bytes);
  assert.equal(filer.get(post.path)?.access, 'private');
  assert.equal(await lager.provaMetadata(post), 200);
  assert.deepEqual(await lager.medProvadFil(post, (fil) => fil.readFile()), bytes);
  await lager.taBort(post);
  assert.equal(filer.size, 0);
  assert.equal(await lager.provaMetadata(post), 404);

  for (const { metod, adress, huvuden } of anrop) assert.equal(huvuden.get('authorization'), `Bearer ${NYCKEL}`, `${metod} ${adress.host}`);
  assert.deepEqual([...new Set(anrop.map(({ adress }) => adress.host))].sort(), [PRIVAT_VARD, 'vercel.com']);
  assert.deepEqual(anrop.filter(({ metod }) => metod === 'PUT').map(installningar), [putFor(post.path, 'private', '60', 'application/pdf')]);
  const lasta = anrop.filter(({ adress }) => adress.host === PRIVAT_VARD).map(({ adress }) => adress.href);
  assert.deepEqual(lasta, [`https://${PRIVAT_VARD}/${post.path}?cache=0`]);

  const fore = anrop.length;
  const utan = { nyckel: '', abortSignal: AbortSignal.timeout(5_000) };
  await assert.rejects(skapaPrivatKlient().head(post.path, utan), { kod: 'lagring' });
  await assert.rejects(skapaPrivatKlient().get(post.path, { ...utan, access: 'private' }), { kod: 'lagring' });
  assert.equal(anrop.length, fore, 'en tom nyckel ersätts aldrig av den i miljön');
});

test('det publika lagret hela vägen: adressen är den som publikAdress ger', async (t) => {
  const { filer, anrop } = pahittadLeverantor(t);
  const lager = skapaPubliktLager({ klient: async () => skapaPublikKlient(), nyckel: () => NYCKEL });
  const post = postFor(bytes, 'model/gltf-binary', 'dockor');
  const fil: Fil = { ...post, store: 'public', id: lasFilsokvag(post.path)?.id ?? '', slag: 'dockor', personId: null };
  assert.deepEqual(await lager.spara(fil, bytes), { url: publikAdress(fil.path, PUBLIK_VARD) });
  assert.deepEqual(anrop.map(installningar), [putFor(fil.path, 'public', '3600', 'model/gltf-binary')]);
  assert.deepEqual(filer.get(fil.path), { access: 'public', bytes, contentType: 'model/gltf-binary' });
  await lager.taBort(fil);
  assert.equal(filer.size, 0);
});

test('får en privat fil en publik adress till svar blir det lagring, och filen tas bort hos leverantören', async (t) => {
  const { lager, filer, anrop, byt, cachade } = await privat(t);
  byt(async (riktigt) => {
    const svar = (await riktigt().json()) as { url: string };
    return Response.json({ ...svar, url: svar.url.replace(PRIVAT_VARD, PUBLIK_VARD) });
  });
  await assert.rejects(lager.spara(postFor(bytes), bytes), { kod: 'lagring' });
  assert.deepEqual(
    anrop.map(({ metod }) => metod),
    ['PUT', 'POST'],
  );
  assert.equal(filer.size, 0);
  assert.deepEqual(await cachade(), []);
});

test('paketets fel blir lagring, och varken felet eller diagnosen bär nyckel, adress eller paketets text', async (t) => {
  sattMiljo(t, { VERCEL_BLOB_RETRIES: '0' });
  const { lager, filer, diagnoser, byt } = await privat(t);
  const post = postFor(bytes);
  const text = `privat text om https://${PRIVAT_VARD}/${post.path} och ${NYCKEL}`;
  const natfel = Object.assign(new Error(text), { code: 'ECONNREFUSED' });
  const fall: readonly (readonly [Bytt, Partial<Leverantorsfel>])[] = [
    [() => felsvar(403, 'forbidden', text), { namn: 'BlobAccessError' }],
    [() => felsvar(404, 'store_not_found', text), { namn: 'BlobStoreNotFoundError' }],
    [() => felsvar(400, 'bad_request', text), { namn: 'BlobError' }],
    [() => Promise.reject(new TypeError('fetch failed', { cause: natfel })), { namn: 'TypeError', slag: 'natet', orsak: { namn: 'Error', kod: 'ECONNREFUSED' } }],
  ];
  for (const [svar, vantad] of fall) {
    byt(svar);
    let fel: unknown;
    await assert.rejects(lager.spara(post, bytes), (orsak) => {
      fel = orsak;
      return orsak instanceof FilFel && orsak.kod === 'lagring';
    });
    const [diagnos, ...fler] = diagnoser.splice(0);
    assert.partialDeepStrictEqual(diagnos, vantad);
    assert.deepEqual(fler, []);
    const allt = inspect([fel, diagnos], { depth: null, showHidden: true });
    for (const hemligt of [NYCKEL, 'vercel-storage', 'vercel.com', post.path, 'privat text', 'Vercel Blob:', 'fetch failed']) {
      assert.ok(!allt.includes(hemligt), `${vantad.namn} bär ${hemligt}`);
    }
  }
  // Ett lager som saknas är inte en fil som saknas: då hade städningen trott att den var borta.
  byt(() => felsvar(404, 'store_not_found'));
  assert.equal(await lager.provaMetadata(post), 503);
  assert.equal(filer.size, 0);
});

test('anroparens avbrott ger avbruten, och en tidsgräns avbryter ett anrop som hänger', async (t) => {
  const { lager, filer, anrop, byt } = await privat(t);
  const post = postFor(bytes);
  const borjat = Promise.withResolvers<void>();
  const fragare = new AbortController();
  byt((_, signal) => {
    borjat.resolve();
    return hanger(signal);
  });
  const nekas = assert.rejects(lager.spara(post, bytes, fragare.signal), { kod: 'avbruten' });
  await borjat.promise;
  fragare.abort();
  await nekas;
  assert.equal(anrop.length, 1, 'ett avbrutet anrop görs aldrig om');
  assert.equal(filer.size, 0);

  const klient = skapaPrivatKlient();
  const kort = () => ({ nyckel: NYCKEL, abortSignal: AbortSignal.timeout(50) });
  for (const gor of [() => klient.head(post.path, kort()), () => klient.get(post.path, { ...kort(), access: 'private' })]) {
    byt((_, signal) => hanger(signal));
    await assert.rejects(gor(), { name: 'TimeoutError' });
  }
});
