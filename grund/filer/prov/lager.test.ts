// Det privata lagret: en fil sparas, prövas, öppnas och lämnas ut bara när storlek och avtryck stämmer.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readSync, utimesSync, writeFileSync } from 'node:fs';
import { type FileHandle, open, readFile, rename, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { type Filpost, filsokvag, provaFilpost, sammaFiltyp } from '../format.ts';
import type { Leverantorsfel } from '../typer.ts';
import { begaran, cachenamn, NYCKEL, postFor, rigg } from './hjalp-lager.ts';

const bytes = Buffer.from('0000ftypisom00000exakta-byte-i-en-privat-film');
const AVBRUTEN = { kod: 'avbruten', status: 408 };
const INAKTUELL = { kod: 'inaktuell', status: 409 };
const LAGRING = { kod: 'lagring', status: 503 };

const stangd = (fd: number): void => assert.throws(() => readSync(fd, Buffer.alloc(1), 0, 1, 0), { code: 'EBADF' });

/** Räknar läsningarna av hela filen, alltså varje gång avtrycket räknas om. */
async function raknaLasningar(t: TestContext, path: string): Promise<{ lasningar: { antal: number; bytes: number }; prototyp: FileHandle }> {
  const fil = await open(path, 'r');
  const prototyp = Object.getPrototypeOf(fil) as FileHandle;
  await fil.close();
  const riktig = prototyp.createReadStream;
  const lasningar = { antal: 0, bytes: 0 };
  t.mock.method(prototyp, 'createReadStream', function (this: FileHandle, val: Parameters<FileHandle['createReadStream']>[0]) {
    const strom = riktig.call(this, val);
    if (val?.autoClose === false && val.start === 0 && val.end === undefined) {
      lasningar.antal++;
      const { read } = strom;
      strom.read = function (...argument) {
        const bit = read.apply(this, argument) as Buffer | null;
        if (bit) lasningar.bytes += bit.length;
        return bit;
      };
    }
    return strom;
  });
  return { lasningar, prototyp };
}

test('den nya sökvägen godtas, och ett annat avtryck eller en väg uppåt nekas', () => {
  const [id, sha256] = [randomUUID(), 'a'.repeat(64)];
  const path = filsokvag('filmklipp', id, sha256, 'video/mp4');
  const post = { store: 'blob', path, sha256, bytes: 32, contentType: 'video/mp4' };
  assert.equal(provaFilpost(post)?.path, path);
  for (const fel of [path.replace(`/${id}/`, '/../../'), path.replace('filmklipp/', 'filmklipp/../bord/'), path.replace(sha256, 'b'.repeat(64))]) {
    assert.equal(provaFilpost({ ...post, path: fel }), null, fel);
  }
});

test('leverantörens teckenkodning godtas bara för JSON och glTF, bara som UTF-8, och SVG aldrig', () => {
  for (const [faktisk, vantad] of [
    ['application/json; charset=utf-8', 'application/json'],
    ['model/gltf+json;charset="UTF-8"', 'model/gltf+json'],
    ['video/mp4', 'video/mp4'],
  ] as const) {
    assert.equal(sammaFiltyp(faktisk, vantad), true, faktisk);
  }
  for (const faktisk of [
    'application/json; charset=iso-8859-1',
    'application/json; charset=utf-8; x=y',
    'text/html; charset=utf-8',
    'application/json;',
    'application/json;charset="utf-8',
  ]) {
    assert.equal(sammaFiltyp(faktisk, 'application/json'), false, faktisk);
  }
  assert.equal(sammaFiltyp('video/mp4; charset=utf-8', 'video/mp4'), false);
  assert.equal(sammaFiltyp('image/svg+xml; charset=utf-8', 'image/svg+xml'), false);
});

test('den prövade filen är samma öppna fil som läses, och den stängs efteråt', async (t) => {
  const { lager } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  let fd = -1;
  const svar = await lager.medProvadFil(post, async (fil) => {
    fd = fil.fd;
    const last = Buffer.alloc(bytes.length);
    await fil.read(last, 0, last.length, 0);
    assert.deepEqual(last, bytes);
    return { bredd: 32 };
  });
  assert.deepEqual(svar, { bredd: 32 });
  stangd(fd);
});

test('ett avbrott före läser ingenting, och ett avbrott under tiden ger inget svar', async (t) => {
  const { lager, lagg, anrop, cachade } = await rigg(t);
  const post = postFor(bytes);
  lagg(post, bytes);
  const fore = AbortSignal.abort(new Error('privat skäl'));
  let last = false;
  await assert.rejects(
    lager.medProvadFil(post, async () => void (last = true), fore),
    (fel: Error) => {
      assert.ok(!fel.message.includes('privat'));
      return (fel as unknown as typeof AVBRUTEN).kod === 'avbruten';
    },
  );
  assert.equal(last, false);
  assert.equal(anrop.length, 0);
  assert.deepEqual(await cachade(), []);
  let fd = -1;
  const under = new AbortController();
  await assert.rejects(
    lager.medProvadFil(
      post,
      async (fil) => {
        fd = fil.fd;
        under.abort();
      },
      under.signal,
    ),
    AVBRUTEN,
  );
  stangd(fd);
});

test('nedladdningen avbryts av den som frågar och av sin egen tidsgräns på 60 sekunder', async (t) => {
  let tidsgrans = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 60_000);
    return tidsgrans.signal;
  });
  for (const orsak of ['fragaren', 'tidsgransen']) {
    tidsgrans = new AbortController();
    const { lager, lagg, klient, cachade } = await rigg(t);
    const post = postFor(bytes);
    lagg(post, bytes);
    const { get } = klient;
    const borjat = Promise.withResolvers<AbortSignal>();
    const fragare = new AbortController();
    let last = false;
    klient.get = async (_path, { abortSignal }) => {
      borjat.resolve(abortSignal);
      return new Promise((_, reject) => abortSignal.addEventListener('abort', () => reject(new Error('privat text')), { once: true }));
    };
    const nekas = assert.rejects(
      lager.medProvadFil(post, async () => void (last = true), fragare.signal),
      AVBRUTEN,
    );
    const signal = await borjat.promise;
    assert.notEqual(signal, fragare.signal);
    (orsak === 'fragaren' ? fragare : tidsgrans).abort();
    await nekas;
    assert.equal(signal.aborted, true);
    assert.equal(last, false);
    assert.deepEqual(await cachade(), []);
    klient.get = get;
    tidsgrans = new AbortController();
    assert.equal(await lager.medProvadFil(post, async () => true), true, 'ingen misslyckad nedladdning ligger kvar');
  }
});

test('ett avbrott medan filen står still stänger strömmen och tar bort den halva filen', async (t) => {
  const { lager, lagg, klient, cachade } = await rigg(t);
  const post = postFor(bytes);
  lagg(post, bytes);
  const { get } = klient;
  const star = Promise.withResolvers<void>();
  const fragare = new AbortController();
  let stangda = 0;
  let last = false;
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    assert.ok(svar);
    await svar.stream.cancel();
    const stream = new ReadableStream<Uint8Array>({
      start: (styr) => styr.enqueue(bytes.subarray(0, 8)),
      pull() {
        star.resolve();
        return new Promise(() => {});
      },
      cancel: () => void stangda++,
    });
    return { ...svar, stream };
  };
  const nekas = assert.rejects(
    lager.medProvadFil(post, async () => void (last = true), fragare.signal),
    AVBRUTEN,
  );
  await star.promise;
  fragare.abort();
  await nekas;
  assert.equal(stangda, 1);
  assert.equal(last, false);
  assert.deepEqual(await cachade(), []);
  klient.get = get;
  assert.equal(await lager.medProvadFil(post, async () => true), true);
});

test('den som slutar vänta avbryter inte den som började nedladdningen', async (t) => {
  const { lager, lagg, klient } = await rigg(t);
  const post = postFor(bytes);
  lagg(post, bytes);
  const { get } = klient;
  const borjat = Promise.withResolvers<AbortSignal>();
  const slapp = Promise.withResolvers<void>();
  let hamtningar = 0;
  let last = false;
  klient.get = async (...argument) => {
    hamtningar++;
    borjat.resolve(argument[1].abortSignal);
    await slapp.promise;
    return get(...argument);
  };
  const forst = lager.medProvadFil(post, async () => true);
  const signal = await borjat.promise;
  const fragare = new AbortController();
  const nekas = assert.rejects(
    lager.medProvadFil(post, async () => void (last = true), fragare.signal),
    AVBRUTEN,
  );
  fragare.abort();
  await nekas;
  assert.equal(last, false);
  assert.equal(signal.aborted, false);
  slapp.resolve();
  assert.equal(await forst, true);
  assert.equal(hamtningar, 1);
});

test('en fil som ändras eller byts ut medan den läses ger inget svar', async (t) => {
  for (const byt of [false, true]) {
    const { lager, mapp } = await rigg(t);
    const post = await lager.spara(postFor(bytes), bytes);
    const path = join(mapp, cachenamn(post));
    let fd = -1;
    await assert.rejects(
      lager.medProvadFil(post, async (fil) => {
        fd = fil.fd;
        if (byt) {
          await writeFile(`${path}.ny`, bytes);
          await rename(`${path}.ny`, path);
        } else await writeFile(path, Buffer.alloc(bytes.length, 0x7a));
      }),
      // Windows kan neka själva bytet av en öppen fil. Linux ska nå prövningen efteråt. Ingen av dem får ge ett svar.
      (fel: { kod?: string; code?: string }) => fel.kod === 'inaktuell' || (byt && process.platform === 'win32' && fel.code === 'EPERM'),
    );
    stangd(fd);
  }
});

test('en oförändrad fil läses bara en gång i sin helhet, hur många delar som än lämnas ut', async (t) => {
  const { lager, mapp } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  const { lasningar } = await raknaLasningar(t, join(mapp, cachenamn(post)));
  const forst = await lager.lamnaUt(post, begaran({}, 'HEAD'));
  assert.equal(forst.status, 200);
  assert.deepEqual(lasningar, { antal: 1, bytes: bytes.length });
  for (const range of ['bytes=0-3', 'bytes=10-13', 'bytes=-4']) {
    const svar = await lager.lamnaUt(post, begaran({ range }));
    assert.equal(svar.status, 206);
    assert.equal((await svar.arrayBuffer()).byteLength, 4);
  }
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 200);
  const samma = await lager.lamnaUt(post, begaran({ 'if-none-match': forst.headers.get('etag') ?? '' }));
  assert.equal(samma.status, 304);
  assert.equal(samma.body, null);
  assert.deepEqual(lasningar, { antal: 1, bytes: bytes.length });
});

test('en ny tid eller en ny fil på disken gör att avtrycket räknas om', async (t) => {
  const { lager, mapp } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  const path = join(mapp, cachenamn(post));
  const { lasningar } = await raknaLasningar(t, path);
  const huvud = async (): Promise<number> => (await lager.lamnaUt(post, begaran({}, 'HEAD'))).status;
  assert.equal(await huvud(), 200);
  const fore = await stat(path);
  await utimes(path, fore.atime, new Date(fore.mtimeMs + 3000));
  assert.equal(await huvud(), 200);
  assert.equal(lasningar.antal, 2);
  const { ino } = await stat(path, { bigint: true });
  await writeFile(`${path}.ny`, bytes);
  await rename(`${path}.ny`, path);
  assert.notEqual((await stat(path, { bigint: true })).ino, ino);
  const svar = await lager.lamnaUt(post, begaran({ range: 'bytes=0-3' }));
  assert.equal(svar.status, 206);
  assert.deepEqual(Buffer.from(await svar.arrayBuffer()), bytes.subarray(0, 4));
  assert.equal(lasningar.antal, 3);
  assert.equal(await huvud(), 200);
  assert.equal(lasningar.antal, 3);
});

test('en fil som ändras medan avtrycket räknas får inget bevis', async (t) => {
  const { lager, mapp } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  const path = join(mapp, cachenamn(post));
  const { lasningar, prototyp } = await raknaLasningar(t, path);
  const riktig = prototyp.stat as (this: FileHandle, ...argument: unknown[]) => Promise<unknown>;
  let anrop = 0;
  t.mock.method(prototyp, 'stat', async function (this: FileHandle, ...argument: unknown[]) {
    if (++anrop === 2) {
      const info = await stat(path);
      await utimes(path, info.atime, new Date(info.mtimeMs + 3000));
    }
    return riktig.apply(this, argument);
  });
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 409);
  assert.equal(lasningar.antal, 1);
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 200);
  assert.equal(lasningar.antal, 2, 'det misslyckade beviset används aldrig');
});

test('en fil som ändras medan den lämnas ut fäller strömmen och tar bort beviset', async (t) => {
  const { lager, mapp } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  const path = join(mapp, cachenamn(post));
  const { lasningar, prototyp } = await raknaLasningar(t, path);
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 200);
  const riktig = prototyp.createReadStream;
  let andrad = false;
  t.mock.method(prototyp, 'createReadStream', function (this: FileHandle, val: Parameters<FileHandle['createReadStream']>[0]) {
    const strom = riktig.call(this, val);
    if (val?.end === undefined) return strom;
    const { read } = strom;
    strom.read = function (...argument) {
      const bit = read.apply(this, argument);
      if (bit && !andrad) {
        andrad = true;
        writeFileSync(path, Buffer.alloc(bytes.length, 0x7a));
        // Windows kan ge två snabba skrivningar samma tid, så ändringen görs tydlig.
        utimesSync(path, new Date(0), new Date(0));
      }
      return bit;
    };
    return strom;
  });
  const svar = await lager.lamnaUt(post, begaran({ range: 'bytes=0-3' }));
  assert.equal(svar.status, 206);
  await assert.rejects(svar.arrayBuffer(), INAKTUELL);
  assert.equal(andrad, true);
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 409);
  assert.equal(lasningar.antal, 2);
});

const json = Buffer.from('{"version":1,"orord":true}');
const jsonpost = (): Filpost => postFor(json, 'application/json', 'scener');

test('JSON lämnas ut byte för byte när leverantören lägger till charset=utf-8', async (t) => {
  const { lager, klient } = await rigg(t);
  const { get } = klient;
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    return svar && { ...svar, blob: { ...svar.blob, contentType: 'application/json; charset=utf-8' } };
  };
  const post = await lager.spara(jsonpost(), json);
  const svar = await lager.lamnaUt(post, begaran());
  assert.equal(svar.status, 200);
  assert.equal(svar.headers.get('content-type'), 'application/json');
  assert.deepEqual(Buffer.from(await svar.arrayBuffer()), json);
});

test('ett komprimerat svar eller en saknad längd godtas bara när byte och avtryck stämmer efter uppackning', async (t) => {
  for (const [headers, size] of [
    [new Headers({ 'content-encoding': 'gzip', 'content-length': '10' }), 10],
    [new Headers(), 0],
  ] as const) {
    const { lager, annatLager, klient, mapp } = await rigg(t);
    const { get } = klient;
    klient.get = async (...argument) => {
      const svar = await get(...argument);
      return svar && { ...svar, headers, blob: { ...svar.blob, size, contentType: 'application/json; charset=utf-8' } };
    };
    const post = await lager.spara(jsonpost(), json);
    assert.deepEqual(Buffer.from(await (await lager.lamnaUt(post, begaran())).arrayBuffer()), json);
    const komprimerad = klient.get;
    klient.get = async (...argument) => {
      const svar = await komprimerad(...argument);
      return svar && { ...svar, stream: new Response('en helt annan kropp').body as ReadableStream<Uint8Array> };
    };
    assert.equal((await annatLager({ cacheMapp: join(mapp, 'ny') }).lamnaUt(post, begaran())).status, 409);
  }
});

test('en sparad fil läses tillbaka och lämnas ut hel, i delar och som HEAD utan att avslöja nyckel eller adress', async (t) => {
  const { lager, annatLager, anrop, antal, mapp } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  assert.deepEqual(
    anrop.map(({ metod }) => metod),
    ['put', 'get'],
  );
  assert.ok(!JSON.stringify(post).includes('https://'));
  assert.ok(!JSON.stringify(post).includes(NYCKEL));
  for (const [range, start, slut] of [
    ['bytes=0-15', 0, 16],
    ['bytes=16-', 16, bytes.length],
    ['bytes=-5', bytes.length - 5, bytes.length],
    ['bytes=0-999', 0, bytes.length],
  ] as const) {
    const svar = await lager.lamnaUt(post, begaran({ range }));
    assert.equal(svar.status, 206);
    assert.equal(svar.headers.get('content-range'), `bytes ${start}-${slut - 1}/${bytes.length}`);
    assert.equal(svar.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await svar.arrayBuffer()), bytes.subarray(start, slut));
  }
  const huvud = await lager.lamnaUt(post, begaran({}, 'HEAD'));
  assert.equal(huvud.status, 200);
  assert.equal(huvud.body, null);
  assert.equal(huvud.headers.get('content-length'), String(bytes.length));
  const gammalt = await lager.lamnaUt(post, begaran({ range: 'bytes=0-1', 'if-range': 'gammalt' }));
  assert.equal(gammalt.status, 200);
  assert.deepEqual(Buffer.from(await gammalt.arrayBuffer()), bytes);
  const omstart = annatLager({ cacheMapp: join(mapp, 'omstartad') });
  const igen = await omstart.lamnaUt(JSON.parse(JSON.stringify(post)) as Filpost, begaran());
  assert.equal(igen.status, 200);
  assert.deepEqual(Buffer.from(await igen.arrayBuffer()), bytes);
  assert.equal(antal('get'), 2);
});

test('främmande ursprung, fel intervall och främmande sökvägar nekas innan leverantören tillfrågas', async (t) => {
  const { lager, annatLager, anrop } = await rigg(t);
  const post = postFor(bytes);
  for (const [namn, varde] of [
    ['origin', 'https://annan.example'],
    ['sec-fetch-site', 'cross-site'],
  ] as const) {
    assert.equal((await lager.lamnaUt(post, begaran({ [namn]: varde }))).status, 403);
  }
  assert.equal((await lager.lamnaUt(post, begaran({}, 'POST'))).status, 405);
  for (const range of ['bytes=0-1,4-5', 'bytes=999-', 'bytes=-0', 'bytes=3-1', 'x=0-1']) {
    const svar = await lager.lamnaUt(post, begaran({ range }));
    assert.equal(svar.status, 416);
    assert.equal(svar.headers.get('content-range'), `bytes */${bytes.length}`);
  }
  for (const path of ['https://ond.example/a.mp4', '../hemligt', `filmklipp/${randomUUID()}/fel.mp4`]) {
    assert.equal((await lager.lamnaUt({ ...post, path }, begaran())).status, 422);
    await assert.rejects(lager.medProvadFil({ ...post, path }, async () => {}), { kod: 'ogiltigt', status: 422 });
  }
  for (const nyckel of [null, '', '  ']) {
    const utan = annatLager({ nyckel: () => nyckel });
    assert.equal((await utan.lamnaUt(post, begaran())).status, 503);
    await assert.rejects(utan.spara(post, bytes), LAGRING);
  }
  assert.equal(anrop.length, 0);
});

test('en manipulerad fil sparas inte, och bara det nyskapade objektet tas bort', async (t) => {
  const { lager, klient, objekt, anrop, lagg, cachade } = await rigg(t);
  const { get } = klient;
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    return svar && { ...svar, stream: new Response(Buffer.alloc(bytes.length, 0x61)).body as ReadableStream<Uint8Array> };
  };
  await assert.rejects(lager.spara(postFor(bytes), bytes), INAKTUELL);
  assert.equal(objekt.size, 0);
  assert.equal(anrop.at(-1)?.metod, 'del');
  assert.deepEqual(await cachade(), []);
  const upptagen = postFor(bytes);
  lagg(upptagen, bytes);
  await assert.rejects(lager.spara(upptagen, bytes), LAGRING);
  assert.equal(objekt.has(upptagen.path), true);
  assert.equal(anrop.at(-1)?.metod, 'put');
});

test('en trasig fil med rätt storlek lämnas aldrig ut, varken ur cachen eller från leverantören', async (t) => {
  const { lager, annatLager, klient, lagg, objekt, mapp } = await rigg(t);
  const post = await lager.spara(postFor(bytes), bytes);
  const path = join(mapp, cachenamn(post));
  assert.deepEqual(await readFile(path), bytes);
  assert.equal((await lager.lamnaUt(post, begaran({}, 'HEAD'))).status, 200);
  await writeFile(path, Buffer.alloc(bytes.length, 0x7a));
  assert.equal((await lager.lamnaUt(post, begaran({ range: 'bytes=0-1' }))).status, 409);
  lagg(post, Buffer.alloc(bytes.length, 0x79));
  assert.equal((await annatLager({ cacheMapp: join(mapp, 'ny') }).lamnaUt(post, begaran())).status, 409);
  await klient.del(post.path, { nyckel: NYCKEL, abortSignal: AbortSignal.timeout(1000) });
  assert.equal(objekt.size, 0);
});

test('diagnosen av leverantörens fel bär bara namn, kod, status och sort', async (t) => {
  const sedda: Leverantorsfel[] = [];
  const { lager, klient } = await rigg(t, { vidFel: (fel) => sedda.push(fel) });
  const fall = async (fel: () => Error): Promise<void> => {
    klient.put = async () => {
      throw fel();
    };
    await assert.rejects(lager.spara(postFor(bytes), bytes), LAGRING);
  };
  const HEMLIGT = 'far-aldrig-synas';
  await fall(() => Object.assign(new Error(`https://privat.example/?x=${HEMLIGT}`), { name: 'BlobAlreadyExistsError', code: 'already_exists', statusCode: 409 }));
  assert.deepEqual(sedda[0], { namn: 'BlobAlreadyExistsError', kod: 'already_exists', status: 409, slag: 'okant', ursprung: 'filer', orsak: null });
  await fall(() => new TypeError('fetch failed', { cause: Object.assign(new Error(HEMLIGT), { code: 'UND_ERR_CONNECT_TIMEOUT' }) }));
  assert.deepEqual(sedda[1], {
    namn: 'TypeError',
    kod: null,
    status: null,
    slag: 'natet',
    ursprung: 'filer',
    orsak: { namn: 'Error', kod: 'UND_ERR_CONNECT_TIMEOUT' },
  });
  const last = new TypeError(`Response body object should not be disturbed or locked https://privat.example/?x=${HEMLIGT}`);
  last.stack = `TypeError: ${HEMLIGT}\n at fetch (/app/node_modules/undici/index.js:1:2)`;
  await fall(() => last);
  assert.deepEqual(sedda[2], { namn: 'TypeError', kod: null, status: null, slag: 'kropp_gar_inte_att_skicka_igen', ursprung: 'undici', orsak: null });
  assert.ok(!JSON.stringify(sedda).includes(HEMLIGT));
});

test('en publik adress från leverantören nekas, och dess fel avslöjar aldrig nyckeln', async (t) => {
  const { lager, klient, objekt } = await rigg(t);
  const { put } = klient;
  klient.put = async (...argument) => {
    const svar = await put(...argument);
    return { ...svar, url: svar.url.replace('.private.', '.public.') };
  };
  await assert.rejects(lager.spara(postFor(bytes), bytes), LAGRING);
  assert.equal(objekt.size, 0);
  klient.get = async () => {
    throw new Error(`Leverantören föll med ${NYCKEL}`);
  };
  const svar = await lager.lamnaUt(postFor(bytes), begaran());
  assert.equal(svar.status, 503);
  assert.ok(!(await svar.text()).includes(NYCKEL));
});

// Nytt i det här repot -------------------------------------------------------------------------------------------

/** En ström i små bitar som säger till när den stängs i förtid. */
function strom(innehall: Uint8Array, vidStangd = (): void => {}): ReadableStream<Uint8Array> {
  let skickat = 0;
  return new ReadableStream<Uint8Array>({
    pull(styr) {
      if (skickat >= innehall.byteLength) return styr.close();
      styr.enqueue(innehall.subarray(skickat, (skickat += 7)));
    },
    cancel: vidStangd,
  });
}

test('fel avtryck med rätt storlek ger aldrig en enda byte, från leverantören eller ur cachen', async (t) => {
  const { lager, lagg, mapp, cachade } = await rigg(t);
  const post = postFor(bytes);
  const fel = Buffer.alloc(bytes.length, 0x78);
  const nekas = async (plats: string): Promise<void> => {
    for (const headers of [{}, { range: 'bytes=0-3' }]) {
      const svar = await lager.lamnaUt(post, begaran(headers as Record<string, string>));
      assert.equal(svar.status, 409, plats);
      assert.deepEqual(await svar.json(), { kod: 'inaktuell' });
    }
    let oppnad = false;
    await assert.rejects(
      lager.medProvadFil(post, async () => void (oppnad = true)),
      INAKTUELL,
      plats,
    );
    assert.equal(oppnad, false);
  };
  lagg(post, fel);
  await nekas('leverantören');
  assert.deepEqual(await cachade(), []);
  await writeFile(join(mapp, cachenamn(post)), fel);
  await nekas('cachen');
});

test('hela innehållet prövas utan att något skrivs på disk', async (t) => {
  const { lager, lagg, antal, cachade } = await rigg(t);
  const post = postFor(bytes);
  await assert.rejects(lager.provaInnehall(post), { kod: 'saknas', status: 404 });
  lagg(post, bytes);
  await lager.provaInnehall(post);
  lagg(post, Buffer.alloc(bytes.length, 1));
  await assert.rejects(lager.provaInnehall(post), INAKTUELL, 'fel avtryck');
  lagg(post, bytes.subarray(1));
  await assert.rejects(lager.provaInnehall(post), INAKTUELL, 'fel storlek');
  lagg(post, bytes, { contentType: 'text/html' });
  await assert.rejects(lager.provaInnehall(post), INAKTUELL, 'fel typ');
  const fore = antal('get');
  await assert.rejects(lager.provaInnehall(post, AbortSignal.abort()), AVBRUTEN);
  assert.equal(antal('get'), fore);
  assert.deepEqual(await cachade(), []);
});

test('en leverantör som ljuger om storleken avslöjas av antalet byte', async (t) => {
  const { lager, lagg, klient } = await rigg(t);
  const post = postFor(bytes);
  lagg(post, bytes);
  const { get } = klient;
  for (const kropp of [bytes.subarray(1), Buffer.concat([bytes, bytes])]) {
    klient.get = async (...argument) => {
      const svar = await get(...argument);
      return svar && { ...svar, stream: strom(kropp) };
    };
    await assert.rejects(lager.provaInnehall(post), INAKTUELL);
  }
});

test('en fil som inte ryms i cachen läses tillbaka utan att skrivas på disk', async (t) => {
  const { lager, anrop, objekt, klient, cachade } = await rigg(t, { cacheByte: bytes.length - 1 });
  const post = await lager.spara(postFor(bytes), bytes);
  assert.deepEqual(
    anrop.map(({ metod }) => metod),
    ['put', 'get'],
  );
  assert.deepEqual(await cachade(), []);
  assert.ok(objekt.delete(post.path));
  const { get } = klient;
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    return svar && { ...svar, stream: strom(Buffer.alloc(bytes.length, 1)) };
  };
  await assert.rejects(lager.spara(postFor(bytes), bytes), INAKTUELL);
  assert.equal(objekt.size, 0);
});

test('en ström räknas medan den skickas, och ett fel avtryck lämnar inget kvar', async (t) => {
  const { lager, objekt, antal, cachade } = await rigg(t);
  const post = await lager.spara(postFor(bytes), strom(bytes));
  assert.deepEqual(Buffer.from(objekt.get(post.path)?.bytes ?? []), bytes);
  objekt.clear();
  const [filer, hamtningar] = [await cachade(), antal('get')];
  for (const fel of [Buffer.alloc(bytes.length, 1), bytes.subarray(1), Buffer.concat([bytes, bytes])]) {
    await assert.rejects(lager.spara(postFor(bytes), strom(fel)), INAKTUELL);
    assert.equal(objekt.size, 0);
  }
  assert.equal(antal('get'), hamtningar, 'leverantören fick aldrig en hel fil att läsa tillbaka');
  assert.deepEqual(await cachade(), filer);
});

test('strömmen stängs när leverantören faller och när den som sparar ger upp', async (t) => {
  const { lager, klient, objekt } = await rigg(t);
  const { put } = klient;
  const forsta = Promise.withResolvers<void>();
  klient.put = async () => {
    throw new Error('nere');
  };
  await assert.rejects(lager.spara(postFor(bytes), strom(bytes, forsta.resolve)), LAGRING);
  await forsta.promise;
  klient.put = put;
  const andra = Promise.withResolvers<void>();
  const fragare = new AbortController();
  const trog = new ReadableStream<Uint8Array>({
    start: (styr) => styr.enqueue(bytes.subarray(0, 8)),
    pull() {
      fragare.abort();
      return new Promise(() => {});
    },
    cancel: () => andra.resolve(),
  });
  await assert.rejects(lager.spara(postFor(bytes), trog, fragare.signal), AVBRUTEN);
  await andra.promise;
  assert.equal(objekt.size, 0);
});

test('en stor fil får 60 sekunder för varje bit, inte för det hela', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { lager, lagg, klient } = await rigg(t);
  const post = postFor(bytes);
  lagg(post, bytes);
  const { get } = klient;
  let bitar = 0;
  let stannaVid = Number.POSITIVE_INFINITY;
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(styr) {
          const start = bitar++ * 10;
          t.mock.timers.tick(bitar === stannaVid ? 60_000 : 59_999);
          if (start >= bytes.length) styr.close();
          else styr.enqueue(bytes.subarray(start, start + 10));
        },
      },
      { highWaterMark: 0 },
    );
    return svar && { ...svar, stream };
  };
  await lager.provaInnehall(post);
  assert.ok(bitar > 3, 'prövningen tog flera minuter');
  bitar = 0;
  stannaVid = 3;
  await assert.rejects(lager.provaInnehall(post), LAGRING);
  assert.equal(bitar, 3);
});

test('en uppladdning där leverantören slutar läsa ger upp efter 60 sekunder', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { lager, klient } = await rigg(t);
  const stangd = Promise.withResolvers<void>();
  klient.put = async (_path, innehall) => {
    const lasare = (innehall as ReadableStream<Uint8Array>).getReader();
    await lasare.read();
    const nasta = lasare.read().then(() => lasare.closed);
    t.mock.timers.tick(60_000);
    await nasta;
    throw new Error('ska aldrig nås');
  };
  await assert.rejects(lager.spara(postFor(bytes), strom(bytes, stangd.resolve)), LAGRING);
  await stangd.promise;
});

test('den som lyssnar på fel kan inte hindra att det nyskapade objektet tas bort', async (t) => {
  const { lager, klient, objekt } = await rigg(t, {
    vidFel() {
      throw new Error('loggen är nere');
    },
  });
  klient.get = async () => null;
  await assert.rejects(lager.spara(postFor(bytes), bytes), { kod: 'saknas' });
  assert.equal(objekt.size, 0);
});
