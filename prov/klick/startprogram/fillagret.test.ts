// Studions fillager på den egna datorn, över riktig HTTP men utan webben. Adresserna signeras med studions egen signera, så
// att de två sidorna av protokollet hålls ihop. Filerna är några påhittade byte.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { filsokvag, type Slag } from '@scout/grund-filer/format';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { PUBLIKT } from './filerna.ts';
import { type Fillager, LAGERVAG, oppnaFillagret } from './fillagret.ts';

type Villkor = { sokvag: string; typ: string; bytes: number; till: number };
// Studion är inget paket som andra läser, så filen laddas.
const { signera } = (await import(pathToFileURL(join(import.meta.dirname, '../../../ytor/studio/lager.ts')).href)) as {
  signera(nyckel: string, villkor: Villkor): string;
};

const GLB = 'model/gltf-binary';
const FILEN = Buffer.from('glTF en liten påhittad fil');
const nySokvag = (typ = GLB): string => filsokvag('dockor', randomUUID(), createHash('sha256').update(FILEN).digest('hex'), typ);
const villkorFor = (sokvag: string, andrat: Partial<Villkor> = {}): Villkor => ({ sokvag, typ: GLB, bytes: FILEN.length, till: Date.now() + 60_000, ...andrat });
/** Det som står efter sökvägen. Med sagt står något annat i adressen än det som är signerat. */
const fragorna = (nyckel: string, villkor: Villkor, sagt: Partial<Villkor> = {}): string => {
  const { typ, bytes, till } = { ...villkor, ...sagt };
  return `?${new URLSearchParams({ typ, bytes: String(bytes), till: String(till), signatur: signera(nyckel, villkor) })}`;
};

type Svar = { status: number; huvuden: Record<string, unknown>; kropp: Buffer };
type Skick = { kropp?: Buffer; huvuden?: Record<string, string>; /** Utan längd i huvudet. */ strom?: true };

async function oppna(t: TestContext) {
  const lager = await oppnaFillagret();
  const server = createServer(lager.framfor((_fraga, ut) => void ut.writeHead(299).end())).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await lager.stang();
  });
  const { port } = server.address() as AddressInfo;
  /** Skickar adressen precis som den är skriven. fetch hade städat bort "..". */
  const skicka = (method: string, vag: string, { kropp, huvuden = {}, strom }: Skick = {}): Promise<Svar> =>
    new Promise((klar, avbruten) => {
      const headers = { ...huvuden, ...(kropp && !strom && { 'content-length': String(kropp.length) }) };
      const ut = request({ host: '127.0.0.1', port, path: `${LAGERVAG}/${vag}`, method, headers, agent: false }, async (svar) => {
        const bitar: Buffer[] = [];
        for await (const bit of svar) bitar.push(bit as Buffer);
        klar({ status: svar.statusCode ?? 0, huvuden: svar.headers, kropp: Buffer.concat(bitar) });
      }).once('error', avbruten);
      if (strom) ut.flushHeaders();
      ut.end(kropp);
    });
  const med = { authorization: `Bearer ${lager.nyckel}` };
  return {
    lager, port, skicka,
    /** Som webbläsaren: utan nyckel, med en signerad adress. */
    laggUpp: (vag: string, val: Skick = {}) => skicka('PUT', vag, { kropp: FILEN, ...val, huvuden: { 'content-type': GLB, ...val.huvuden } }),
    /** Som studion: med nyckeln. */
    studion: (method: string, sokvag: string, val: Skick = {}) => skicka(method, sokvag, { ...val, huvuden: { ...med, ...val.huvuden } }),
  };
}
/** Allt som ligger på disken. */
const filerna = async ({ mapp }: Fillager): Promise<string[]> =>
  (await readdir(mapp, { recursive: true, withFileTypes: true })).filter((del) => del.isFile()).map(({ name }) => name);

test('en signerad adress tar emot sin fil en enda gång, och studion läser och tar bort den med nyckeln', async (t) => {
  const { lager, laggUpp, studion } = await oppna(t);
  const sokvag = nySokvag();
  const adressen = sokvag + fragorna(lager.nyckel, villkorFor(sokvag));
  assert.equal((await studion('HEAD', sokvag)).status, 404);
  assert.equal((await laggUpp(adressen)).status, 201);
  assert.equal((await laggUpp(adressen, { kropp: Buffer.alloc(FILEN.length, 1) })).status, 409);
  const [huvudet, filen] = [await studion('HEAD', sokvag), await studion('GET', sokvag)];
  for (const svar of [huvudet, filen]) assert.deepEqual([svar.status, svar.huvuden['content-type'], svar.huvuden['content-length']], [200, GLB, String(FILEN.length)]);
  assert.deepEqual(filen.kropp, FILEN, 'den första filen skrevs över');

  for (const _ of [1, 2]) assert.equal((await studion('DELETE', sokvag)).status, 204);
  assert.deepEqual([(await studion('GET', sokvag)).status, await filerna(lager)], [404, []]);
  // Studions egen uppladdning säger ingen längd när den skickar en ström.
  assert.equal((await studion('PUT', sokvag, { kropp: FILEN, strom: true, huvuden: { 'content-type': GLB } })).status, 201);
  assert.equal((await studion('PUT', sokvag, { kropp: FILEN, huvuden: { 'content-type': GLB } })).status, 409);
});

test('fel signatur, för sent och en ändrad adress nekas, och inget hamnar på disken', async (t) => {
  const { lager, laggUpp } = await oppna(t);
  const [sokvag, annan] = [nySokvag(), nySokvag()];
  const villkor = villkorFor(sokvag);
  const ratt = fragorna(lager.nyckel, villkor);
  const nekade: Record<string, string> = {
    'utan frågor': sokvag,
    'utan signatur': sokvag + ratt.replace(/&signatur=.*/, ''),
    'fel signatur': sokvag + ratt.replace(/signatur=.*/, `signatur=${'0'.repeat(64)}`),
    'en annan nyckel': sokvag + fragorna('x'.repeat(43), villkor),
    'en annan fil': annan + ratt,
    'en annan storlek': sokvag + fragorna(lager.nyckel, villkor, { bytes: FILEN.length + 1 }),
    'en annan typ': sokvag + fragorna(lager.nyckel, villkor, { typ: 'video/mp4' }),
    'en senare tid': sokvag + fragorna(lager.nyckel, villkorFor(sokvag, { till: Date.now() - 1 }), { till: Date.now() + 60_000 }),
    'för sent': sokvag + fragorna(lager.nyckel, villkorFor(sokvag, { till: Date.now() - 1 })),
    'en fråga för mycket': `${sokvag}${ratt}&mer=1`,
    'samma fråga två gånger': `${sokvag}${ratt}&bytes=1`,
  };
  for (const [vad, vag] of Object.entries(nekade)) assert.equal((await laggUpp(vag)).status, 403, vad);
  // Signaturen är rätt, men filen sägs vara något annat än det som är signerat.
  assert.equal((await laggUpp(sokvag + ratt, { huvuden: { 'content-type': 'video/mp4' } })).status, 415);
  assert.deepEqual(await filerna(lager), []);
  // Samma adress utan ändring. Annars hade nejen ovan kunnat bero på något annat.
  assert.equal((await laggUpp(sokvag + ratt)).status, 201);
});

test('för många eller för få byte och en avbruten sändning lämnar ingen fil, och sedan går samma adress att använda', async (t) => {
  const { lager, port, laggUpp } = await oppna(t);
  const sokvag = nySokvag();
  const adressen = sokvag + fragorna(lager.nyckel, villkorFor(sokvag));
  for (const [kropp, status] of [[Buffer.concat([FILEN, FILEN]), 413], [FILEN.subarray(1), 400], [Buffer.alloc(0), 400]] as const) {
    // Med längden i huvudet, och utan: då syns det först när kroppen läses.
    for (const val of [{ kropp }, { kropp, strom: true }] as const) {
      assert.equal((await laggUpp(adressen, val)).status, status, `${kropp.length} byte`);
      assert.deepEqual(await filerna(lager), []);
    }
  }

  const ut = request({
    host: '127.0.0.1', port, path: `${LAGERVAG}/${adressen}`, method: 'PUT', agent: false,
    headers: { 'content-type': GLB, 'content-length': String(FILEN.length) },
  }).on('error', () => {});
  ut.write(FILEN.subarray(0, 5));
  const tills = async (antal: number): Promise<void> => {
    for (const slut = Date.now() + 20_000; (await filerna(lager)).length !== antal; await vila(10)) assert.ok(Date.now() < slut, `inte ${antal} filer på disken`);
  };
  // Filen är öppnad, så det är en halv fil som ska bort.
  await tills(1);
  ut.destroy();
  await tills(0);
  assert.equal((await laggUpp(adressen)).status, 201);
});

test('utan nyckeln syns det aldrig om en fil finns, och ingen annan väg än filens egen når disken', async (t) => {
  const { lager, skicka, studion, laggUpp } = await oppna(t);
  const loggen = t.mock.method(console, 'error', () => {});
  const [finns, saknas] = [nySokvag(), nySokvag()];
  const ratt = fragorna(lager.nyckel, villkorFor(finns));
  assert.equal((await laggUpp(finns + ratt)).status, 201);

  const svaren: Svar[] = [];
  for (const metod of ['GET', 'HEAD', 'DELETE', 'POST']) {
    for (const huvuden of [{}, { authorization: 'Bearer fel' }, { authorization: lager.nyckel }] as Record<string, string>[]) {
      for (const vag of [finns, saknas, finns + ratt, '']) {
        const svar = await skicka(metod, vag, { huvuden });
        assert.deepEqual([svar.status, svar.kropp.length], [403, 0], `${metod} ${vag === finns}`);
        svaren.push(svar);
      }
    }
  }
  for (const vag of ['', '..', '../bord.glb', `dockor/../${finns}`, finns.replace('/', '%2F'), `${finns}/`, `/${finns}`, finns.toUpperCase(), finns.replace('dockor', 'rigg')]) {
    for (const metod of ['GET', 'PUT', 'DELETE']) svaren.push(await studion(metod, vag, metod === 'PUT' ? { kropp: FILEN, huvuden: { 'content-type': GLB } } : {}));
  }
  assert.ok(svaren.slice(-27).every(({ status }) => status === 404));
  assert.equal((await studion('POST', finns)).status, 405);
  assert.equal((await filerna(lager)).length, 1);

  const [, id = ''] = finns.split('/');
  for (const { huvuden, kropp } of svaren) {
    const allt = JSON.stringify(huvuden) + kropp.toString();
    assert.ok(!allt.includes(id) && !allt.includes(lager.nyckel) && !allt.includes(lager.mapp));
  }
  assert.equal(loggen.mock.callCount(), 0);
});

test('bara ett publikt filmklipp lämnas ut utan nyckeln, och aldrig ett privat original', async (t) => {
  const { lager } = await oppna(t);
  const klient = skapaLokalKlient(lager.mapp);
  const filen = async (access: 'private' | 'public', slag: Slag, typ: string): Promise<string> => {
    const sokvag = filsokvag(slag, randomUUID(), createHash('sha256').update(FILEN).digest('hex'), typ);
    await klient.put(sokvag, FILEN, { access, nyckel: lager.nyckel, contentType: typ, abortSignal: AbortSignal.timeout(20_000) });
    return sokvag;
  };
  const [film, spar] = [await filen('public', 'filmklipp', 'video/mp4'), await filen('public', 'filmklipp', 'application/json')];
  const iMinnet = { svar: new Map([[`${PUBLIKT}/${spar}`, { typ: 'application/json', innehall: Buffer.from('minnets') }]]) };
  // Servern svarar 299 på det som går vidare.
  const server = createServer(lager.framfor((_fraga, ut) => void ut.writeHead(299).end(), iMinnet)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const fraga = async (sokvag: string, method = 'GET') => {
    const svar = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${PUBLIKT}/${sokvag}`, { method });
    return { status: svar.status, typ: svar.headers.get('content-type'), kropp: Buffer.from(await svar.arrayBuffer()) };
  };
  assert.deepEqual(await fraga(film), { status: 200, typ: 'video/mp4', kropp: FILEN });
  const vidare = { status: 299, typ: null, kropp: Buffer.alloc(0) };
  const nekade = {
    'ett privat original': await filen('private', 'filmklipp', 'video/mp4'),
    'en privat stillbild': await filen('private', 'filmklipp', 'image/webp'),
    'en publik fil av ett annat slag': await filen('public', 'dockor', GLB),
    'en privat docka': await filen('private', 'dockor', GLB),
    'en som inte finns': filsokvag('filmklipp', randomUUID(), 'a'.repeat(64), 'video/mp4'),
    'en annan form': `${film}/`,
    'en kodad väg': film.replace('/', '%2F'),
  };
  for (const [vad, sokvag] of Object.entries(nekade)) assert.deepEqual(await fraga(sokvag), vidare, vad);
  // Det som startprogrammet redan har i minnet svarar det på själv, och bara en läsning svarar lagret på.
  assert.deepEqual(await fraga(spar), vidare);
  for (const metod of ['HEAD', 'PUT', 'DELETE']) assert.equal((await fraga(film, metod)).status, 299, metod);
});

test('allt annat går vidare, och mappen är borta när lagret är stängt', async (t) => {
  const { lager, port, laggUpp } = await oppna(t);
  for (const vag of ['/lokala-filer/bord.glb', '/lokala-filer/lagret', '/studio', '/']) {
    const svar = await fetch(`http://127.0.0.1:${port}${vag}`);
    assert.equal(svar.status, 299, vag);
  }
  const sokvag = nySokvag();
  assert.equal((await laggUpp(sokvag + fragorna(lager.nyckel, villkorFor(sokvag)))).status, 201);
  const annat = await oppnaFillagret();
  assert.notEqual(annat.nyckel, lager.nyckel);
  await annat.stang();
  assert.ok(existsSync(lager.mapp));
  await lager.stang();
  assert.ok(!existsSync(lager.mapp));
});
