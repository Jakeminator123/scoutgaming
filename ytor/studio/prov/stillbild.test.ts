// Scenens bild från webbläsaren: kroppen prövas ur innehållet, och vägen till det publika lagret, på den egna datorn och i molnet. Inget
// når nätet. Rutten mot en riktig databas provas i prov/klick/startat/studion/scenrutterna.test.ts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { type BlobKlient, type Fil, filsokvag } from '@scout/grund-filer';
import { lasBildform } from '@scout/grund-filer/bildform';
import { lasStillbild, STORSTA_BILDKROPP } from '../app/api/scener/indata.ts';
import { lasBildlager } from '../lagg-ut/bildlager.ts';
import { medEgetTal } from '../lagg-ut/stillbild.ts';
import { STILLBILD } from '../scenrutter.ts';

/** Riktiga huvuden och påhittade bildpunkter: servern avkodar aldrig bilden. `antal` är byten i svepningen. */
function jpeg(bredd: number, hojd: number, antal = 8): Buffer {
  const ram = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  ram.writeUInt16BE(hojd, 5);
  ram.writeUInt16BE(bredd, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ram, Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]), Buffer.alloc(antal, 0x12), Buffer.from([0xff, 0xd9])]);
}
function png(bredd: number, hojd: number, rorlig = false): Buffer {
  const del = (slag: string, innehall: Uint8Array): Buffer => {
    const kropp = Buffer.concat([Buffer.from(slag, 'latin1'), innehall]);
    const [langd, summa] = [Buffer.alloc(4), Buffer.alloc(4)];
    langd.writeUInt32BE(innehall.length);
    summa.writeUInt32BE(crc32(kropp));
    return Buffer.concat([langd, kropp, summa]);
  };
  const huvud = Buffer.alloc(13);
  huvud.writeUInt32BE(bredd, 0);
  huvud.writeUInt32BE(hojd, 4);
  huvud[8] = 8;
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), del('IHDR', huvud), ...(rorlig ? [del('acTL', Buffer.alloc(8))] : []),
    del('IDAT', deflateSync(Buffer.alloc((bredd + 1) * hojd))), del('IEND', Buffer.alloc(0)),
  ]);
}

const RATT = jpeg(STILLBILD.bredd, STILLBILD.hojd);
const som64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

test('kroppen har exakt två fält, och bilden är en hel JPEG i rätt mått, läst ur innehållet', () => {
  assert.deepEqual(lasStillbild({ revision: 3, bild: som64(RATT) }), { revision: 3, bild: RATT });
  const bilder: Record<string, Uint8Array> = {
    'fel bredd': jpeg(1279, 720), 'fel höjd': jpeg(1280, 721), 'på höjden': jpeg(720, 1280), png: png(1280, 720), 'rörlig png': png(1280, 720, true),
    svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"/>'), gif: Buffer.from('GIF89a'), tom: Buffer.alloc(0),
    avhuggen: RATT.subarray(0, -2), 'något efter slutet': Buffer.concat([RATT, Buffer.from('<script>')]),
  };
  for (const [vad, bytes] of Object.entries(bilder)) assert.equal(lasStillbild({ revision: 3, bild: som64(bytes) }), null, vad);
  const ratt = som64(RATT);
  for (const bild of [`data:image/jpeg;base64,${ratt}`, ` ${ratt}`, `${ratt}\n`, `${ratt.slice(0, 8)}*${ratt.slice(8)}`, ratt.slice(0, -1), ratt.replace(/=*$/, '==='), '', null, [ratt], 1]) {
    assert.equal(lasStillbild({ revision: 3, bild }), null, String(bild).slice(0, 30));
  }
  for (const revision of [0, -1, 1.5, '3', null, 2 ** 53]) assert.equal(lasStillbild({ revision, bild: ratt }), null, String(revision));
  for (const mer of [{ typ: 'image/jpeg' }, { namn: 'bild.jpg' }, { sceneId: 'x' }]) assert.equal(lasStillbild({ revision: 3, bild: ratt, ...mer }), null, JSON.stringify(mer));
  for (const ra of [null, [], 'x', {}, { revision: 3 }, { bild: ratt }]) assert.equal(lasStillbild(ra), null, JSON.stringify(ra));
});

test('den största bilden går igenom och får plats i kroppen, och en byte till är för stor', () => {
  const fyllnad = STILLBILD.storst - jpeg(STILLBILD.bredd, STILLBILD.hojd, 0).length;
  const storst = { revision: Number.MAX_SAFE_INTEGER, bild: som64(jpeg(STILLBILD.bredd, STILLBILD.hojd, fyllnad)) };
  assert.equal(lasStillbild(storst)?.bild.byteLength, STILLBILD.storst);
  assert.equal(medEgetTal(lasStillbild(storst)!.bild).byteLength, 1_000_000);
  assert.ok(Buffer.byteLength(JSON.stringify(storst)) <= STORSTA_BILDKROPP);
  assert.throws(() => lasStillbild({ revision: 1, bild: som64(jpeg(STILLBILD.bredd, STILLBILD.hojd, fyllnad + 1)) }), { kod: 'for_stor', status: 413 });
});

test('varje anrop får sin egen bild: samma mått och innehåll, ett eget tal efter appdelarna, och aldrig samma avtryck', () => {
  // Som webbläsaren skriver den: JFIF först och en appdel till.
  const medAppdelar = Buffer.concat([RATT.subarray(0, 2), Buffer.from([0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xe2, 0, 3, 7]), RATT.subarray(2)]);
  for (const [bild, vid] of [[RATT, 2], [medAppdelar, 13]] as const) {
    // En vy mitt i en större buffert, som Node ger för en liten bild.
    const vy = new Uint8Array(Buffer.concat([Buffer.alloc(3), bild])).subarray(3);
    const [ett, tva] = [Buffer.from(medEgetTal(vy)), Buffer.from(medEgetTal(vy))];
    for (const en of [ett, tva]) {
      assert.deepEqual(lasBildform(en), { contentType: 'image/jpeg', bredd: STILLBILD.bredd, hojd: STILLBILD.hojd });
      assert.deepEqual(en.subarray(vid, vid + 4), Buffer.from([0xff, 0xfe, 0, 18]));
      assert.deepEqual(Buffer.concat([en.subarray(0, vid), en.subarray(vid + 20)]), bild);
    }
    assert.notDeepEqual(ett, tva);
  }
});

// Lagret ----------------------------------------------------------------------------------------------------------

const NYCKEL = 'prov_'.repeat(8);
const LOKALT = { FILLAGER: 'http://localhost:4850/lokala-filer/lager', FILLAGER_NYCKEL: NYCKEL, FILMFILER: '/lokala-filer/publikt' };
const VARD = 'fixtur.public.blob.vercel-storage.com';
const MOLNET = { FILVARD: VARD, STUDIO_PUBLIK_NYCKEL: NYCKEL };
const ID = '00000000-0000-4000-8000-000000000001';
const sha256 = createHash('sha256').update(RATT).digest('hex');
const FILEN: Fil = {
  id: ID, slag: 'scener', store: 'public', path: filsokvag('scener', ID, sha256, 'image/jpeg'), sha256, bytes: RATT.length, contentType: 'image/jpeg', personId: null,
};

test('utan en hel inställning finns inget lager, och bara den egna datorn godtas över http', () => {
  for (const miljo of [LOKALT, MOLNET]) {
    assert.ok(lasBildlager(miljo));
    for (const namn of Object.keys(miljo)) assert.equal(lasBildlager({ ...miljo, [namn]: undefined }), null, namn);
  }
  for (const FILLAGER of ['', 'https://localhost:4850/x', 'http://127.0.0.1:4850/x', 'http://lagret.example.test/x', 'http://localhost.example.test/x', 'http://localhost:99999/x']) {
    assert.equal(lasBildlager({ ...LOKALT, FILLAGER }), null, FILLAGER);
  }
  for (const nyckel of ['', 'kort', `${NYCKEL}\r\nx: y`]) assert.equal(lasBildlager({ ...LOKALT, FILLAGER_NYCKEL: nyckel }), null, nyckel);
  for (const fel of [{ FILVARD: 'https://a.example' }, { FILVARD: '' }, { STUDIO_PUBLIK_NYCKEL: ' ' }]) assert.equal(lasBildlager({ ...MOLNET, ...fel }), null, JSON.stringify(fel));
});

/** Startprogrammets sida, i minnet. */
function iMinnet(t: TestContext) {
  const filer = new Map<string, number>();
  const anrop: string[] = [];
  const lage: { status: number | null } = { status: null };
  t.mock.method(globalThis, 'fetch', async (adress: string, { method = '', headers, body }: RequestInit) => {
    assert.equal(new Headers(headers).get('authorization'), `Bearer ${NYCKEL}`);
    anrop.push(`${method} ${adress}`);
    if (lage.status !== null) return new Response(null, { status: lage.status });
    const langd = filer.get(adress);
    if (method === 'PUT' && langd === undefined) filer.set(adress, (body as Uint8Array).byteLength);
    if (method === 'DELETE') filer.delete(adress);
    if (method === 'HEAD' && langd !== undefined) return new Response(null, { status: 200, headers: { 'content-length': String(langd), 'content-type': 'image/jpeg' } });
    return new Response(null, { status: { PUT: langd === undefined ? 201 : 409, DELETE: 204 }[method] ?? 404 });
  });
  return { filer, anrop, lage };
}

test('på den egna datorn läggs bilden där webben läser den, samma bild en gång till är ett ja, och den går att ta bort', async (t) => {
  const { filer, anrop, lage } = iMinnet(t);
  const lager = lasBildlager(LOKALT)!;
  const adress = `http://localhost:4850/lokala-filer/publikt/${FILEN.path}`;
  await lager.spara(FILEN, RATT);
  assert.deepEqual([...filer], [[adress, RATT.length]]);
  await lager.spara(FILEN, RATT);
  assert.deepEqual(anrop, [`PUT ${adress}`, `PUT ${adress}`, `HEAD ${adress}`]);
  // Något annat på platsen är inte samma bild.
  filer.set(adress, 1);
  await assert.rejects(lager.spara(FILEN, RATT), { kod: 'lagring' });
  await lager.taBort(FILEN);
  assert.equal(filer.size, 0);
  for (const status of [403, 404, 500]) {
    lage.status = status;
    await assert.rejects(lager.spara(FILEN, RATT), { kod: 'lagring', status: 503 }, String(status));
  }
});

/** En klient som svarar med värden, och säger vad som hände. */
function pahittad(vard: string, andrat: Partial<BlobKlient> = {}): { klient: () => Promise<BlobKlient>; anrop: unknown[] } {
  const anrop: unknown[] = [];
  const objekt = (pathname: string) => ({ url: `https://${vard}/${pathname}`, pathname, contentType: 'image/jpeg' });
  const klient: BlobKlient = {
    async put(pathname, _innehall, { access, livslangdSek, nyckel }) {
      anrop.push(['put', access, livslangdSek, nyckel === NYCKEL]);
      return objekt(pathname);
    },
    head: async () => null,
    get: () => Promise.reject(new Error('Bilden läses aldrig.')),
    async del() {
      anrop.push(['del']);
    },
    ...andrat,
  };
  return { klient: async () => klient, anrop };
}

test('i molnet går bilden till det publika lagret, och svarar ett annat lager än FILVARD tas den bort igen', async () => {
  const ratt = pahittad(VARD);
  await lasBildlager(MOLNET, { klient: ratt.klient })!.spara(FILEN, RATT);
  assert.deepEqual(ratt.anrop, [['put', 'public', undefined, true]]);
  const annat = pahittad('annat.public.blob.vercel-storage.com');
  await assert.rejects(lasBildlager(MOLNET, { klient: annat.klient })!.spara(FILEN, RATT), { kod: 'lagring', status: 503 });
  assert.deepEqual(annat.anrop, [['put', 'public', undefined, true], ['del']]);
  // En persons fil och en bild som inte stämmer med sin rad når aldrig klienten.
  const inget = pahittad(VARD);
  const lager = lasBildlager(MOLNET, { klient: inget.klient })!;
  await assert.rejects(lager.spara({ ...FILEN, personId: ID }, RATT), { kod: 'nekad' });
  await assert.rejects(lager.spara(FILEN, jpeg(1280, 720, 9)), { kod: 'inaktuell' });
  assert.deepEqual(inget.anrop, []);
});

test('ett lager som hänger ger ett nej när väntan är slut', async () => {
  const hanger = async (_sokvag: string, _innehall: unknown, { abortSignal }: { abortSignal: AbortSignal }): Promise<never> => {
    await vanta(20_000, undefined, { signal: abortSignal }).catch(() => {});
    throw abortSignal.reason;
  };
  const start = performance.now();
  await assert.rejects(lasBildlager(MOLNET, { ...pahittad(VARD, { put: hanger }), vantan: 50 })!.spara(FILEN, RATT), { kod: 'lagring', status: 503 });
  assert.ok(performance.now() - start < 15_000);
});
