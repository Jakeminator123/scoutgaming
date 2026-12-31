// Borttagningen i båda lagren: bara den fil som nämns försvinner, och svaret kommer först när filen är borta.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { Filpost, Slag } from '../format.ts';
import { skapaLokalKlient } from '../lokal.ts';
import { skapaPubliktLager } from '../publikt.ts';
import type { Lagerval, Leverantorsfel } from '../typer.ts';
import { begaran, cachenamn, postFor, rigg } from './hjalp-lager.ts';

const bytes = Buffer.from('en fil som ska bort');
const AVBRUTEN = { kod: 'avbruten', status: 408 };
const LAGRING = { kod: 'lagring', status: 503 };
const OGILTIGT = { kod: 'ogiltigt', status: 422 };

/** Båda lagren mot samma påhittade leverantör, och en fil som redan ligger där. */
async function lagren(t: TestContext, val: Partial<Lagerval> = {}) {
  const r = await rigg(t, val);
  const nyFil = (slag: Slag = 'filmklipp', store: Filpost['store'] = 'blob'): Filpost => {
    const post = { ...postFor(bytes, 'video/mp4', slag), store };
    r.lagg(post, bytes);
    return post;
  };
  const publikt = skapaPubliktLager(r.lagerval);
  /** Varje lager med sin egen store, och nya filer som hör dit. */
  const bada = ([['privat', r.lager, 'blob'], ['publikt', publikt, 'public']] as const).map(([namn, lager, store]) => ({
    namn,
    lager,
    store,
    ny: () => nyFil('filmklipp', store),
  }));
  return { ...r, nyFil, publikt, bada };
}

test('bara filen som nämns tas bort, och grannen ligger kvar', async (t) => {
  const { bada, objekt, anrop } = await lagren(t);
  for (const { namn, lager, ny } of bada) {
    const [fil, granne] = [ny(), ny()];
    anrop.length = 0;
    await lager.taBort(fil);
    assert.equal(objekt.has(fil.path), false, namn);
    assert.deepEqual(objekt.get(granne.path)?.bytes, bytes, namn);
    assert.deepEqual(anrop, [{ metod: 'del', path: fil.path }, { metod: 'head', path: fil.path }], namn);
  }
});

test('en främmande sökväg nekas utan ett enda anrop', async (t) => {
  const { bada, nyFil, objekt, anrop } = await lagren(t);
  const { path } = nyFil();
  for (const { namn, lager, store } of bada) {
    for (const fel of [
      '',
      'filmklipp',
      'filmklipp/',
      `/${path}`,
      `../${path}`,
      `${path}/`,
      `${path}?x=1`,
      `${path}\n`,
      path.toUpperCase(),
      path.replace('filmklipp/', 'rigg/'),
      path.replace('filmklipp/', 'okant/'),
      path.replace('.mp4', '.svg'),
      `https://fixtur.private.blob.vercel-storage.com/${path}`,
    ]) {
      await assert.rejects(lager.taBort({ path: fel, store }), OGILTIGT, `${namn}: ${JSON.stringify(fel)}`);
    }
  }
  assert.deepEqual(anrop, []);
  assert.equal(objekt.has(path), true);
});

test('fel lager svarar aldrig att en fil är borta', async (t) => {
  // Två leverantörer, så att filen bara finns i det ena lagret. Så är det i molnet.
  const [privat, publikt] = [await lagren(t), await lagren(t)];
  const [docka, original] = [publikt.nyFil('dockor', 'public'), privat.nyFil('dockor')];
  await assert.rejects(privat.lager.taBort(docka), OGILTIGT);
  await assert.rejects(publikt.publikt.taBort(original), OGILTIGT);
  // Bara sökvägen räcker inte, och en fil i repot hör inte till något av lagren.
  for (const lager of [privat.lager, publikt.publikt]) {
    await assert.rejects(lager.taBort({ ...docka, store: 'repo' }), OGILTIGT);
    await assert.rejects(lager.taBort(docka.path as unknown as Filpost), OGILTIGT);
  }
  assert.deepEqual([...privat.anrop, ...publikt.anrop], []);
  assert.deepEqual([publikt.objekt.has(docka.path), privat.objekt.has(original.path)], [true, true]);

  await publikt.publikt.taBort(docka);
  await privat.lager.taBort(original);
  assert.deepEqual([publikt.objekt.size, privat.objekt.size], [0, 0]);
});

test('det publika lagret svarar aldrig att en persons fil är borta, vad raden än säger', async (t) => {
  const { lager, publikt, nyFil, objekt, anrop } = await lagren(t);
  const fil = nyFil('personer');
  await assert.rejects(publikt.taBort(fil), OGILTIGT);
  await assert.rejects(publikt.taBort({ ...fil, store: 'public' }), { kod: 'nekad', status: 403 });
  assert.deepEqual(anrop, []);
  assert.equal(objekt.has(fil.path), true);
  await lager.taBort(fil);
  assert.equal(objekt.has(fil.path), false);
});

test('utan nyckel görs inget anrop', async (t) => {
  for (const nyckel of [null, ' ']) {
    const { bada, anrop } = await lagren(t, { nyckel: () => nyckel });
    for (const { lager, ny } of bada) await assert.rejects(lager.taBort(ny()), LAGRING);
    assert.deepEqual(anrop, []);
  }
});

test('en fil som redan är borta är inget fel, och två samtidiga går bra', async (t) => {
  const { bada, objekt } = await lagren(t);
  for (const { lager, ny } of bada) {
    const [fil, granne] = [ny(), ny()];
    await Promise.all([lager.taBort(fil), lager.taBort(fil)]);
    await lager.taBort(fil);
    assert.equal(objekt.has(fil.path), false);
    assert.equal(objekt.has(granne.path), true);
  }
});

test('säger leverantören klart men filen är kvar, eller svarar den inte, blir det lagring', async (t) => {
  const HEMLIGT = 'far-aldrig-synas';
  const sedda: Leverantorsfel[] = [];
  const { bada, klient } = await lagren(t, { vidFel: (fel) => sedda.push(fel) });
  const { del, head } = klient;
  const faller = async (): Promise<never> => {
    throw Object.assign(new Error(`https://privat.example/${HEMLIGT}`), { code: 'service_unavailable', status: 503 });
  };
  for (const { lager, ny } of bada) {
    for (const [fall, andrat] of [
      ['kvar', { del: async () => {}, head }],
      ['del faller', { del: faller, head }],
      ['head faller', { del, head: faller }],
    ] as const) {
      const fil = ny();
      Object.assign(klient, andrat);
      sedda.length = 0;
      await assert.rejects(lager.taBort(fil), LAGRING, fall);
      assert.equal(sedda.length, 1, fall);
      assert.equal(sedda[0]?.kod, fall === 'kvar' ? null : 'service_unavailable');
      assert.ok(!JSON.stringify(sedda).includes(HEMLIGT) && !JSON.stringify(sedda).includes(fil.path));
      // Nästa försök går igenom.
      Object.assign(klient, { del, head });
      await lager.taBort(fil);
    }
  }
});

test('båda anropen har metadatans tidsgräns, och den som frågar kan ge upp', async (t) => {
  let tid = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 15_000);
    return tid.signal;
  });
  const { bada, klient, objekt, anrop } = await lagren(t);
  const riktiga = { del: klient.del, head: klient.head };
  for (const { lager, ny } of bada) {
    for (const metod of ['del', 'head'] as const) {
      for (const orsak of ['tidsgransen', 'fragaren']) {
        tid = new AbortController();
        const fragare = new AbortController();
        const fil = ny();
        const borjat = Promise.withResolvers<void>();
        klient[metod] = (_path: string, { abortSignal }: { abortSignal: AbortSignal }) => {
          borjat.resolve();
          return new Promise<never>((_, reject) => abortSignal.addEventListener('abort', () => reject(new Error('privat text')), { once: true }));
        };
        const nekas = assert.rejects(lager.taBort(fil, fragare.signal), orsak === 'fragaren' ? AVBRUTEN : LAGRING, `${metod} ${orsak}`);
        await borjat.promise;
        (orsak === 'fragaren' ? fragare : tid).abort();
        await nekas;
        assert.equal(objekt.has(fil.path), metod === 'del');
        Object.assign(klient, riktiga);
      }
    }
    anrop.length = 0;
    const fil = ny();
    await assert.rejects(lager.taBort(fil, AbortSignal.abort()), AVBRUTEN);
    assert.deepEqual(anrop, []);
    assert.equal(objekt.has(fil.path), true);
  }
});

test('ger den som frågar upp medan filen tas bort görs inget anrop till', async (t) => {
  const { bada, klient, antal } = await lagren(t);
  const { del } = klient;
  for (const { lager, ny } of bada) {
    const fragare = new AbortController();
    klient.del = async (...argument) => {
      await del(...argument);
      fragare.abort();
    };
    await assert.rejects(lager.taBort(ny(), fragare.signal), AVBRUTEN);
  }
  assert.equal(antal('head'), 0);
});

test('cachens kopia försvinner, grannens ligger kvar, och filen lämnas inte ut igen', async (t) => {
  const { lager, annatLager, nyFil, cachade } = await lagren(t);
  const [fil, granne] = [nyFil(), nyFil()];
  for (const post of [fil, granne]) assert.equal((await lager.lamnaUt(post, begaran())).status, 200);
  assert.deepEqual(await cachade(), [cachenamn(fil), cachenamn(granne)].sort());
  // Har den som frågar redan gett upp rörs ingenting, inte heller kopian.
  await assert.rejects(lager.taBort(fil, AbortSignal.abort()), AVBRUTEN);
  assert.deepEqual(await cachade(), [cachenamn(fil), cachenamn(granne)].sort());
  // Ett annat lager i samma process har samma cache.
  await annatLager({}).taBort(fil);
  assert.deepEqual(await cachade(), [cachenamn(granne)]);
  assert.equal((await lager.lamnaUt(fil, begaran())).status, 404);
  assert.equal((await lager.lamnaUt(granne, begaran())).status, 200);
});

test('en hämtning som pågår lägger inte tillbaka kopian', async (t) => {
  const { lager, nyFil, klient, objekt, cachade } = await lagren(t);
  const fil = nyFil();
  const { get, head } = klient;
  const [framme, slapp, borta] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    framme.resolve();
    await slapp.promise;
    return svar;
  };
  klient.head = async (...argument) => {
    const svar = await head(...argument);
    borta.resolve();
    return svar;
  };
  const hamtar = lager.medProvadFil(fil, async () => {}).catch(() => {});
  await framme.promise;
  let klar = false;
  const tarBort = lager.taBort(fil).then(() => void (klar = true));
  await borta.promise;
  await new Promise((nasta) => setTimeout(nasta, 50));
  assert.equal(objekt.has(fil.path), false);
  assert.equal(klar, false, 'svaret väntar på hämtningen');
  slapp.resolve();
  await Promise.all([tarBort, hamtar]);
  assert.deepEqual(await cachade(), []);
});

test('väntan på en hämtning som aldrig blir klar har också en gräns', async (t) => {
  const { lager, nyFil, klient } = await lagren(t);
  const fil = nyFil();
  const { get } = klient;
  const [framme, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  klient.get = async (...argument) => {
    const svar = await get(...argument);
    framme.resolve();
    await slapp.promise;
    return svar;
  };
  const hamtar = lager.medProvadFil(fil, async () => {}).catch(() => {});
  await framme.promise;
  const tid = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => tid.signal);
  const { head } = klient;
  klient.head = async (...argument) => {
    const svar = await head(...argument);
    setImmediate(() => tid.abort());
    return svar;
  };
  await assert.rejects(lager.taBort(fil), LAGRING);
  slapp.resolve();
  await hamtar;
});

test('en kopia som inte går att ta bort ger lagring', async (t) => {
  const { lager, nyFil, mapp } = await lagren(t);
  const fil = nyFil();
  // En mapp i filens ställe går inte att ta bort som en fil.
  await mkdir(join(mapp, cachenamn(fil)));
  await assert.rejects(lager.taBort(fil), LAGRING);
});

test('kopian försvinner också när leverantören inte svarar', async (t) => {
  const { lager, nyFil, klient, cachade } = await lagren(t);
  const fil = nyFil();
  await lager.medProvadFil(fil, async () => {});
  assert.equal((await cachade()).length, 1);
  klient.del = async () => {
    throw new Error('nere');
  };
  await assert.rejects(lager.taBort(fil), LAGRING);
  assert.deepEqual(await cachade(), []);
});

test('på den egna datorn försvinner filen ur mappen, och grannen ligger kvar', async (t) => {
  const { mapp, lagerval } = await rigg(t);
  const filer = join(mapp, 'filer');
  const klient = skapaLokalKlient(filer);
  const lager = skapaPubliktLager({ ...lagerval, klient: async () => klient });
  const [fil, granne] = [postFor(bytes), postFor(bytes)].map((post) => ({ ...post, store: 'public' as const })) as [Filpost, Filpost];
  for (const post of [fil, granne]) {
    await lager.spara({ ...post, id: post.path.split('/')[1] ?? '', slag: 'filmklipp', personId: null }, bytes);
  }
  await lager.taBort(fil);
  assert.equal(existsSync(join(filer, 'public', fil.path)), false);
  assert.equal(existsSync(join(filer, 'public', granne.path)), true);
});
