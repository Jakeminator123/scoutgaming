// Studions fillager: vilka inställningar som duger, den signerade adressen, filklienten mot ett lager i minnet, och molnets lager
// mot en påhittad leverantör.
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { setImmediate as varv } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { provaUppladdning, type Tillstandsrad } from '@scout/grund-filer';
import { skapaUtfardare } from '@scout/grund-filer/blob';
import { filsokvag, UPPLADDNINGSADRESS } from '@scout/grund-filer/format';
import { filbegaran } from '../app/api/fil/[id]/filbegaran.ts';
import { skapaUppladdning } from '../delar/uppladdning.ts';
import { lagret, signera } from '../lager.ts';
import { lasLagerval, uppladdningsadress } from '../lagerval.ts';
import type { Miljo } from '../miljo.ts';
import { egenTemp } from './miljohjalp.ts';
import { molnfel, MOLNMILJO, molnnyckel, pahittatMoln } from './pahittat-moln.ts';

const FILLAGER = 'http://localhost:4850/lokala-filer/lager';
const FILLAGER_NYCKEL = 'prov_'.repeat(8);
const ID = '00000000-0000-4000-8000-000000000001';
const INNEHALL = Buffer.from('bara ett prov');
const sha256 = createHash('sha256').update(INNEHALL).digest('hex');
const contentType = 'model/gltf-binary';
const post = { store: 'blob', path: filsokvag('dockor', ID, sha256, contentType), sha256, bytes: INNEHALL.length, contentType } as const;

test('bara ett lager på den egna datorn duger, och aldrig utan en lång nyckel', () => {
  assert.ok(lagret({ FILLAGER, FILLAGER_NYCKEL }));
  assert.equal(lagret({}), null);
  assert.equal(lagret({ FILLAGER }), null);
  assert.equal(lagret({ FILLAGER_NYCKEL }), null);
  for (const nyckel of ['', 'kort', `${FILLAGER_NYCKEL}\r\nx: y`, `${FILLAGER_NYCKEL} `]) assert.equal(lagret({ FILLAGER, FILLAGER_NYCKEL: nyckel }), null, nyckel);
  for (const adress of [
    '', '/lokala-filer/lager', 'https://localhost:4850/lokala-filer/lager', 'http://127.0.0.1:4850/lokala-filer/lager', 'http://lagret.example.test/lager',
    'http://localhost.example.test/lager', 'http://localhost:4850@lagret.example.test/lager', 'http://prov@localhost:4850/lager', 'http://localhost:99999/lager',
    `${FILLAGER}/`, `${FILLAGER}?a=1`, `${FILLAGER}#a`, 'http://localhost:4850/../lager', 'http://localhost:4850', 'file:///lager',
  ]) assert.equal(lagret({ FILLAGER: adress, FILLAGER_NYCKEL }), null, adress);
});

test('adressen till webbläsaren är signerad för just filen, typen, storleken och tiden, och bär aldrig nyckeln', async () => {
  const { path, bytes } = post;
  const gallerTill = new Date('2027-01-02T12:15:00Z');
  const svar = await lagret({ FILLAGER, FILLAGER_NYCKEL })!.tillstand({ id: ID, path, sha256, bytes, contentType, gallerTill });
  const { origin, pathname, searchParams } = new URL(svar.adress);
  assert.equal(origin + pathname, `${FILLAGER}/${path}`);
  // Protokollet, räknat för hand: fillagret i prov/klick räknar likadant.
  const signatur = createHmac('sha256', FILLAGER_NYCKEL).update(`${path}\n${contentType}\n${bytes}\n${gallerTill.getTime()}`).digest('hex');
  assert.deepEqual(Object.fromEntries(searchParams), { typ: contentType, bytes: String(bytes), till: String(gallerTill.getTime()), signatur });
  assert.deepEqual({ ...svar, adress: '' }, { id: ID, adress: '', huvuden: { 'content-type': contentType }, gallerTill: gallerTill.toISOString() });
  assert.doesNotMatch(JSON.stringify(svar), new RegExp(FILLAGER_NYCKEL));
});

/** Ett lager i minnet i stället för nätet. Kopian på disken hamnar i en egen mapp. */
function iMinnet(t: TestContext): { filer: Map<string, { typ: string; byte: Buffer }>; svara: { status: number | null } } {
  egenTemp(t);
  const filer = new Map<string, { typ: string; byte: Buffer }>();
  const svara: { status: number | null } = { status: null };
  t.mock.method(globalThis, 'fetch', async (adress: string, val: RequestInit) => {
    const fraga = new Request(adress, val);
    const [sokvag = '', sok] = adress.slice(FILLAGER.length + 1).split('?');
    if (sok === undefined) assert.equal(fraga.headers.get('authorization'), `Bearer ${FILLAGER_NYCKEL}`);
    else {
      // Webbläsaren har ingen nyckel, bara den signerade adressen.
      const { typ = '', bytes, till, signatur } = Object.fromEntries(new URLSearchParams(sok));
      assert.deepEqual([fraga.method, fraga.headers.get('authorization')], ['PUT', null]);
      assert.equal(signatur, signera(FILLAGER_NYCKEL, { sokvag, typ, bytes: Number(bytes), till: Number(till) }));
    }
    if (svara.status !== null) return new Response(null, { status: svara.status });
    const fil = filer.get(sokvag);
    if (fraga.method === 'PUT') {
      if (fil) return new Response(null, { status: 409 });
      filer.set(sokvag, { typ: fraga.headers.get('content-type')!, byte: Buffer.from(await fraga.arrayBuffer()) });
      return new Response(null, { status: 201 });
    }
    if (fraga.method === 'DELETE') return new Response(null, { status: filer.delete(sokvag) ? 204 : 404 });
    if (!fil) return new Response(null, { status: 404 });
    const huvuden = { 'content-type': fil.typ, 'content-length': String(fil.byte.length) };
    return new Response(fraga.method === 'HEAD' ? null : new Uint8Array(fil.byte), { headers: huvuden });
  });
  return { filer, svara };
}

test('en fil går att spara, pröva, lämna ut i delar och ta bort', async (t) => {
  const { filer } = iMinnet(t);
  const { privat } = lagret({ FILLAGER, FILLAGER_NYCKEL })!;
  assert.equal(await privat.provaMetadata(post), 404);
  await assert.rejects(privat.provaInnehall(post), { kod: 'saknas' });
  await privat.spara(post, new Blob([INNEHALL]).stream());
  assert.deepEqual([...filer.keys()], [post.path]);
  assert.equal(await privat.provaMetadata(post), 200);
  await privat.provaInnehall(post);
  await assert.rejects(privat.spara(post, INNEHALL), { kod: 'lagring' });

  // Utanför Next finns inga huvuden, och då kommer hela filen.
  const hel = await privat.lamnaUt(post, await filbegaran('GET'));
  assert.deepEqual([hel.status, await hel.text()], [200, INNEHALL.toString()]);
  const inkomna = new Headers({ range: 'bytes=0-3', origin: 'https://ond.exempel.invalid', 'sec-fetch-site': 'cross-site', cookie: 'a=b' });
  const begaran = await filbegaran('GET', async () => inkomna);
  assert.deepEqual([...begaran.headers.keys()], ['range']);
  const del = await privat.lamnaUt(post, begaran);
  assert.deepEqual([del.status, del.headers.get('content-range'), await del.text()], [206, `bytes 0-3/${post.bytes}`, 'bara']);
  const huvud = await privat.lamnaUt(post, await filbegaran('HEAD'));
  assert.deepEqual([huvud.status, huvud.body], [200, null]);

  await privat.taBort(post);
  assert.equal(filer.size, 0);
});

test('en fil med fel innehåll går aldrig igenom, och ett fel säger varken adress eller nyckel', async (t) => {
  const { filer, svara } = iMinnet(t);
  const { privat } = lagret({ FILLAGER, FILLAGER_NYCKEL })!;
  for (const byte of [INNEHALL.subarray(1), Buffer.from('BARA ETT PROV'), Buffer.alloc(0)]) {
    filer.set(post.path, { typ: contentType, byte });
    await assert.rejects(privat.provaInnehall(post), { kod: 'inaktuell' });
  }
  svara.status = 500;
  await assert.rejects(privat.provaInnehall(post), (fel: Error & { kod: string }) => {
    assert.equal(fel.kod, 'lagring');
    assert.doesNotMatch(`${fel.stack}`, /localhost|prov_prov|\/dockor\//);
    return true;
  });
});

// Molnet ---------------------------------------------------------------------------------------------------------

const rad = (andrat: Partial<Tillstandsrad> = {}): Tillstandsrad => ({
  id: ID, path: post.path, sha256, bytes: post.bytes, contentType, gallerTill: new Date(Date.now() + 15 * 60_000), ...andrat,
});
/** En egen nyckel, så att prövningen av lagret görs i just det här provet. */
const egenMiljo = (slut: string) => ({ ...MOLNMILJO, STUDIO_PRIVAT_NYCKEL: molnnyckel(slut) });
const metoder = (anrop: { metod: string }[]): string[] => anrop.map(({ metod }) => metod);
/** Väntar tills villkoret stämmer. Taket gör ett fel rött: provets egen tidsgräns avbryter inte en slinga. */
async function tills(villkor: () => boolean, vad: string): Promise<void> {
  for (let i = 0; !villkor(); i++) {
    assert.ok(i < 100_000, `Kom aldrig: ${vad}`);
    await varv();
  }
}

test('valet av lager: lokalt, molnet eller inget, och bara molnet släpper fram en adress', () => {
  const lokal = { FILLAGER, FILLAGER_NYCKEL };
  const molnet = { slag: 'molnet', nyckel: MOLNMILJO.STUDIO_PRIVAT_NYCKEL };
  const val = (miljo: Miljo) => [lasLagerval(miljo), lagret(miljo) !== null, uppladdningsadress(miljo)];
  const inget = [null, false, null];

  // Lokalt krävs varken webbens adress eller att paketets namn saknas.
  for (const mer of [{}, { STUDIO_PRIVAT_NYCKEL: '' }, { PUBLIK_ADRESS: 'http://localhost:4550' }, { DEBUG: '*', BLOB_READ_WRITE_TOKEN: 'x' }]) {
    assert.deepEqual(val({ ...lokal, ...mer }), [{ slag: 'lokalt', adress: FILLAGER, nyckel: FILLAGER_NYCKEL }, true, null]);
  }
  for (const mer of [{}, { FILLAGER: '', FILLAGER_NYCKEL: '' }, { NODE_ENV: 'production', VERCEL: '1', FILVARD: 'x.example.test' }]) {
    assert.deepEqual(val({ ...MOLNMILJO, ...mer }), [molnet, true, UPPLADDNINGSADRESS]);
  }

  assert.deepEqual(val({}), inget);
  // Båda lägena ifyllda, också till hälften eller med fel form.
  for (const mer of [lokal, { FILLAGER }, { FILLAGER_NYCKEL }, { FILLAGER: 'trasig' }, { FILLAGER: ' ' }]) assert.deepEqual(val({ ...MOLNMILJO, ...mer }), inget, JSON.stringify(mer));
  assert.deepEqual(val({ ...lokal, STUDIO_PRIVAT_NYCKEL: 'trasig' }), inget);
  for (const adress of [undefined, '', 'http://localhost:4550', 'http://webb.example.test', 'webb.example.test', `${MOLNMILJO.PUBLIK_ADRESS}/`, `${MOLNMILJO.PUBLIK_ADRESS}/studio`]) {
    assert.deepEqual(val({ ...MOLNMILJO, PUBLIK_ADRESS: adress }), inget, adress);
  }
  const paketets = [
    'BLOB_READ_WRITE_TOKEN', 'BLOB_STORE_ID', 'BLOB_WEBHOOK_PUBLIC_KEY', 'VERCEL_BLOB_API_URL', 'VERCEL_BLOB_RETRIES', 'VERCEL_BLOB_CALLBACK_URL',
    'NEXT_PUBLIC_VERCEL_BLOB_API_URL', 'NEXT_PUBLIC_VERCEL_BLOB_PROXY_THROUGH_ALTERNATIVE_API', 'DEBUG', 'NEXT_PUBLIC_DEBUG',
  ];
  for (const namn of paketets) for (const varde of ['', '0', 'https://annan-vard.invalid']) assert.deepEqual(val({ ...MOLNMILJO, [namn]: varde }), inget, `${namn}="${varde}"`);
});

test('nyckelns form är densamma som utfärdaren i grund/filer kräver', async () => {
  const ratt = MOLNMILJO.STUDIO_PRIVAT_NYCKEL;
  const klientnyckel = ['vercel', 'blob', 'client', 'molnprov', 'cHJvdg=='].join('_');
  for (const nyckel of [ratt, ' ', 'kort', klientnyckel, `${ratt} `, ` ${ratt}`, `${ratt}\r\nx: y`, ratt.replace('molnprov', 'moln.prov'), ratt.replace('molnprov', ''), ratt.toUpperCase()]) {
    const utfardat = await skapaUtfardare(() => nyckel)(rad()).then(() => true, () => false);
    assert.equal(utfardat, nyckel === ratt, nyckel);
    assert.equal(lasLagerval({ ...MOLNMILJO, STUDIO_PRIVAT_NYCKEL: nyckel }) !== null, utfardat, nyckel);
  }
});

test('molnets tillstånd gäller exakt en sökväg, en typ, så många byte och till tiden är ute, och bär aldrig lagrets nyckel', async (t) => {
  const { filer, anrop } = pahittatMoln(t);
  const begard = rad();
  const svar = await lagret(MOLNMILJO)!.tillstand(begard);
  assert.deepEqual(Object.keys(svar), ['id', 'adress', 'huvuden', 'gallerTill']);
  assert.deepEqual([svar.id, svar.gallerTill], [ID, begard.gallerTill.toISOString()]);
  assert.equal(svar.adress, `${UPPLADDNINGSADRESS}?${new URLSearchParams({ pathname: post.path })}`);
  const nyckel = svar.huvuden.authorization!.split('_').at(-1)!;
  const [, innehall = ''] = Buffer.from(nyckel, 'base64').toString().split('.');
  assert.deepEqual(JSON.parse(Buffer.from(innehall, 'base64').toString()), {
    pathname: post.path, allowedContentTypes: [contentType], maximumSizeInBytes: post.bytes, validUntil: begard.gallerTill.getTime(),
    addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 60,
  });
  for (const text of [JSON.stringify(svar), Buffer.from(nyckel, 'base64').toString(), Buffer.from(innehall, 'base64').toString()]) {
    assert.ok(!text.includes(MOLNMILJO.STUDIO_PRIVAT_NYCKEL) && !text.includes('bara-ett-prov'));
  }

  // Leverantören nekar allt annat än just den filen, och nyckeln kan varken läsa eller ta bort.
  const annan = `${UPPLADDNINGSADRESS}?${new URLSearchParams({ pathname: filsokvag('personer', ID, sha256, 'application/pdf') })}`;
  const skicka = async (adress: string, huvuden: Record<string, string>, kropp: BodyInit, metod = 'PUT') => (await fetch(adress, { method: metod, headers: huvuden, body: kropp })).status;
  assert.equal(await skicka(annan, svar.huvuden, INNEHALL), 403);
  assert.equal(await skicka(svar.adress, { ...svar.huvuden, 'x-content-type': 'image/png' }, INNEHALL), 403);
  assert.equal(await skicka(svar.adress, svar.huvuden, Buffer.concat([INNEHALL, INNEHALL])), 403);
  assert.equal(await skicka('https://vercel.com/api/blob/delete', svar.huvuden, JSON.stringify({ urls: [post.path] }), 'POST'), 403);
  assert.equal(filer.size, 0);
  assert.equal(await skicka(svar.adress, svar.huvuden, INNEHALL), 200);
  assert.deepEqual([...filer.keys()], [post.path]);
  const { authorization } = svar.huvuden;
  assert.equal((await fetch(`https://molnprov.private.blob.vercel-storage.com/${post.path}`, { headers: { authorization: authorization! } })).status, 403);

  // Ett tillstånd som har gått ut ger ingen nyckel, och inget nytt anrop.
  const fore = anrop.length;
  await assert.rejects(lagret(MOLNMILJO)!.tillstand(rad({ gallerTill: new Date(Date.now() - 1) })), { kod: 'lagring' });
  assert.equal(anrop.length, fore);
});

for (const [lage, miljo, oppna] of [['lokalt', { FILLAGER, FILLAGER_NYCKEL }, iMinnet], ['molnet', MOLNMILJO, pahittatMoln]] as const) {
  test(`webbläsarens kod laddar upp, och servern godtar bara rätt innehåll: ${lage}`, async (t) => {
    const { filer } = oppna(t);
    const lager = lagret(miljo)!;
    const begard = rad();
    const ladda = (skickat: Buffer) => skapaUppladdning({
      visa() {},
      // Studions två rutter, utan konto och databas.
      hamta: async (vag) => {
        if (String(vag).endsWith('/tillstand')) return Response.json(await lager.tillstand(begard));
        const prov = await provaUppladdning(lager.privat, begard).catch(() => null);
        return prov ? Response.json({ fil: { id: ID, sha256: prov.sha256, bytes: prov.bytes, typ: prov.contentType } }) : Response.json({ kod: 'inaktuell' }, { status: 409 });
      },
      sand: async ({ adress, huvuden }) => (await fetch(adress, { method: 'PUT', headers: huvuden, body: new Uint8Array(skickat) })).status,
    }).starta(new File([INNEHALL], 'docka.glb'), { slag: 'dockor', person: null });

    assert.deepEqual(await ladda(INNEHALL), { lage: 'klar', fil: { id: ID, sha256, bytes: post.bytes, typ: contentType } });
    assert.deepEqual(filer.get(post.path), { typ: contentType, byte: INNEHALL });
    filer.clear();
    assert.deepEqual(await ladda(Buffer.from('BARA ETT PROV')), { lage: 'fel', fel: 'gick_inte' });
  });
}

test('prövningen före den första nyckeln görs en gång för två samtidiga och lämnar inget kvar', async (t) => {
  const miljo = egenMiljo('en-gang');
  const { filer, anrop } = pahittatMoln(t, { nyckel: miljo.STUDIO_PRIVAT_NYCKEL });
  const [ett, tva] = await Promise.all([lagret(miljo)!.tillstand(rad()), lagret(miljo)!.tillstand(rad())]);
  assert.ok(ett.huvuden.authorization && tva.huvuden.authorization);
  const sparade = anrop.filter(({ metod }) => metod === 'PUT').map(({ adress }) => adress.searchParams.get('pathname')!);
  assert.equal(sparade.length, 1);
  assert.match(sparade[0]!, /^rorelser\/[0-9a-f-]{36}\/[0-9a-f]{64}\.json$/);
  assert.ok(metoder(anrop).includes('POST'), 'filen togs bort');
  assert.equal(filer.size, 0);
  const fore = anrop.length;
  await lagret(miljo)!.tillstand(rad());
  assert.equal(anrop.length, fore);
});

for (const felLager of ['nekar', 'svarar'] as const) {
  test(`en nyckel till ett publikt lager ger aldrig webbläsaren en nyckel, och prövas om nästa gång: lagret ${felLager}`, async (t) => {
    const miljo = egenMiljo(`publikt-${felLager}`);
    const { filer, anrop } = pahittatMoln(t, { felLager, nyckel: miljo.STUDIO_PRIVAT_NYCKEL });
    for (let forsok = 1; forsok <= 2; forsok++) {
      await assert.rejects(lagret(miljo)!.tillstand(rad()), { name: 'FilFel', kod: 'lagring' });
      assert.equal(metoder(anrop).filter((metod) => metod === 'PUT').length, forsok);
      assert.equal(filer.size, 0);
    }
  });
}

test('ett nej, ett nätfel och ett fel med nyckeln i texten ger lagring, och felet bär varken nyckel, sökväg eller adress', async (t) => {
  const miljo = egenMiljo('hemligt-slut');
  const { filer, byt } = pahittatMoln(t, { nyckel: miljo.STUDIO_PRIVAT_NYCKEL });
  // Annars gör paketet om ett nätfel, och då går prövningen igenom.
  process.env.VERCEL_BLOB_RETRIES = '0';
  t.after(() => void delete process.env.VERCEL_BLOB_RETRIES);
  const text = `privat text om https://vercel.com/${post.path} och ${miljo.STUDIO_PRIVAT_NYCKEL}`;
  const fall: (() => Response)[] = [
    () => molnfel(403, 'forbidden', text),
    () => molnfel(404, 'store_not_found', text),
    () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error(text), { code: 'ECONNREFUSED' }) }); },
    () => { throw new TypeError(text); },
  ];
  for (const svar of fall) {
    byt(svar);
    await assert.rejects(lagret(miljo)!.tillstand(rad()), (fel: Error & { kod: string }) => {
      assert.deepEqual([fel.name, fel.kod], ['FilFel', 'lagring']);
      const allt = inspect(fel, { depth: null, showHidden: true });
      for (const hemligt of [miljo.STUDIO_PRIVAT_NYCKEL, 'hemligt-slut', 'privat text', 'vercel', '/dockor/', post.path]) assert.ok(!allt.includes(hemligt), hemligt);
      return true;
    });
    assert.equal(filer.size, 0);
  }
  // Felen sitter inte kvar: nästa försök går igenom.
  assert.ok((await lagret(miljo)!.tillstand(rad())).huvuden.authorization);
});

test('ett lager som inte svarar ger lagring efter tio sekunder, och filen städas ändå', { timeout: 30_000 }, async (t) => {
  const miljo = egenMiljo('hanger');
  const { anrop, byt } = pahittatMoln(t, { nyckel: miljo.STUDIO_PRIVAT_NYCKEL });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const svaret = Promise.withResolvers<Response>();
  byt(() => svaret.promise);
  const nekas = assert.rejects(lagret(miljo)!.tillstand(rad()), { kod: 'lagring' });
  await tills(() => anrop.length > 0, 'det första anropet');
  t.mock.timers.tick(10_000);
  await nekas;
  svaret.resolve(molnfel(403, 'forbidden'));
  await tills(() => metoder(anrop).includes('POST'), 'borttagningen');
  await tills(() => metoder(anrop).at(-1) === 'GET', 'läsningen efter borttagningen');
});
