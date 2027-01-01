// Filerna framför fördelaren, över riktig HTTP men utan webben. Mapparna och bilderna görs här.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inflateSync } from 'node:zlib';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import type { KortId } from '@scout/innehall-bord/format';
import { kortplats } from '@scout/innehall-bord/platser';
import { skapaBakare } from '@scout/innehall-rigg/baka';
import { lasBakning, stallningVid } from '@scout/innehall-rigg/bakfil';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { provaRorelse } from '@scout/innehall-rorelser/kontroll';
import { provfiler, provsparen } from '../provbakning.ts';
import { BORDSFIL, DOCKFILER, laggTillPublika, type LokalaFiler, medFiler, oppnaFiler, PUBLIKT, RUMSBILDER } from './filerna.ts';

type Svar = { status: number; typ: string | undefined; kropp: Buffer };

/** Skickar adressen precis som den är skriven. fetch hade städat bort "..". */
async function oppna(t: TestContext, filer: LokalaFiler): Promise<(vag: string, method?: string) => Promise<Svar>> {
  const server = createServer(medFiler((_fraga, ut) => void ut.writeHead(299).end('vidare'), filer)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  return (path, method = 'GET') =>
    new Promise((klar, avbruten) => {
      request({ host: '127.0.0.1', port, path, method, agent: false, signal: AbortSignal.timeout(10_000) }, async (svar) => {
        const bitar: Buffer[] = [];
        for await (const bit of svar) bitar.push(bit as Buffer);
        klar({ status: svar.statusCode ?? 0, typ: svar.headers['content-type'], kropp: Buffer.concat(bitar) });
      }).once('error', avbruten).end();
    });
}
async function tillfallig(t: TestContext): Promise<string> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-filerna-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  return mapp;
}

test('utan mappar svarar bordet och vart och ett av rummen, var för sig på sin adress och med rätt typ', async (t) => {
  const filer = await oppnaFiler();
  assert.deepEqual([filer.provbord, filer.provrum, filer.provdocka], [true, true, true]);
  const hamta = await oppna(t, filer);
  const bord = await hamta(BORDSFIL);
  assert.deepEqual([bord.status, bord.typ, bord.kropp.toString('latin1', 0, 4)], [200, 'model/gltf-binary', 'glTF']);

  const bilder = new Set<string>();
  for (const { id } of RUMMEN) {
    const { status, typ, kropp } = await hamta(`${RUMSBILDER}${id}`);
    assert.deepEqual([status, typ, kropp.toString('latin1', 1, 4)], [200, 'image/png', 'PNG'], id);
    bilder.add(kropp.toString('base64'));
  }
  assert.equal(bilder.size, RUMMEN.length, 'två provrum ser likadana ut');
});

test('ett provrum är en hel bild: väggen är ljusare än golvet, och höger och vänster skiljer sig', async () => {
  const { svar } = await oppnaFiler();
  const bild = Buffer.from(svar.get(`${RUMSBILDER}${RUMMEN[0]!.id}`)!.innehall);
  const [bredd, hojd] = [bild.readUInt32BE(16), bild.readUInt32BE(20)];
  const punkter = inflateSync(bild.subarray(41, 41 + bild.readUInt32BE(33)));
  assert.equal(punkter.length, hojd * (1 + bredd * 3));
  const rad = (y: number): Buffer => punkter.subarray(y * (1 + bredd * 3) + 1, (y + 1) * (1 + bredd * 3));
  const summa = (y: number): number => rad(y).reduce((a, b) => a + b, 0);
  assert.ok(summa(0) > 2 * summa(hojd - 1), `${summa(0)} mot ${summa(hojd - 1)}`);
  const halva = (bredd * 3) / 2;
  assert.ok(!rad(0).subarray(0, halva).equals(rad(0).subarray(halva)));
});

test('bara de fasta adresserna svarar: .., kodade tecken, okända id:n och andra metoder ger 404, och resten går vidare', async (t) => {
  const hamta = await oppna(t, await oppnaFiler());
  const id = RUMMEN[0]!.id;
  for (const vag of [
    '/lokala-filer', '/lokala-filer/', '/lokala-filer?x', RUMSBILDER, `${RUMSBILDER}finns-inte`, `${RUMSBILDER}${id}/`, `${RUMSBILDER}${id}.jpg`,
    `${RUMSBILDER}${RUMMEN[0]!.fil}`, `${RUMSBILDER}../bord.glb`, `${RUMSBILDER}%2e%2e/bord.glb`, `${RUMSBILDER}..%2fbord.glb`, `${RUMSBILDER}..\\bord.glb`,
    '/lokala-filer/../package.json', '/lokala-filer/%62ord.glb', '/lokala-filer/BORD.glb', DOCKFILER, `${DOCKFILER}__proto__`, `${DOCKFILER}../bord.glb`, `${DOCKFILER}1`, '/lokala-filer//bord.glb', `${RUMSBILDER}__proto__`, `${RUMSBILDER}constructor`,
  ]) {
    const { status, typ, kropp } = await hamta(vag);
    assert.deepEqual([status, typ, String(kropp)], [404, 'text/plain; charset=utf-8', 'Filen finns inte.'], vag);
  }
  for (const metod of ['HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await hamta(BORDSFIL, metod)).status, 404, metod);
  for (const vag of ['/', '/studio/4-gra-studio?bakgrund=venedig', '/lokala-filerna', '/x/lokala-filer/bord.glb', '/lokala-filer.txt']) {
    assert.deepEqual(await hamta(vag), { status: 299, typ: undefined, kropp: Buffer.from('vidare') }, vag);
  }
});

test('det publika lagrets filer svarar med sin typ så snart de är tillagda, och allt annat under vägen ger 404', async (t) => {
  const filer = await oppnaFiler();
  const hamta = await oppna(t, filer);
  const [id, avtryck] = ['0f9b1c1e-6a52-4a0e-9d2b-6f1f5f0c7a11', 'a'.repeat(64)];
  const [docka, rorelse] = [`dockor/${id}/${avtryck}.glb`, `rorelser/${id}/${avtryck}.gz`];
  assert.equal((await hamta(`${PUBLIKT}/${docka}`)).status, 404);

  laggTillPublika(filer, [[docka, Buffer.from('dockan')], [rorelse, Buffer.from('rörelsen')]]);
  assert.deepEqual(await hamta(`${PUBLIKT}/${docka}`), { status: 200, typ: 'model/gltf-binary', kropp: Buffer.from('dockan') });
  assert.deepEqual(await hamta(`${PUBLIKT}/${rorelse}`), { status: 200, typ: 'application/gzip', kropp: Buffer.from('rörelsen') });
  for (const vag of [
    PUBLIKT, `${PUBLIKT}/`, `${PUBLIKT}/dockor`, `${PUBLIKT}/dockor/${id}`, `${PUBLIKT}/${docka}/`, `${PUBLIKT}/${docka}.gz`, `${PUBLIKT}//${docka}`,
    `${PUBLIKT}/dockor/../${docka}`, `${PUBLIKT}/%64ockor/${id}/${avtryck}.glb`, `${PUBLIKT}/../../package.json`, `/lokala-filer/${docka}`,
  ]) assert.equal((await hamta(vag)).status, 404, vag);

  for (const path of ['bord.glb', `dockor/${id}/../${avtryck}.glb`, `dockor/${id}/${avtryck}.exe`, `rigg/${id}/${avtryck}.json`]) {
    assert.throws(() => laggTillPublika(filer, [[path, Buffer.from('')]]), /inte är lagrets/, path);
  }
});

test('med mapparna lämnas de riktiga filerna ut, och en bild med fel avtryck nekas med sitt namn', async (t) => {
  const mapp = await tillfallig(t);
  const innehall = Buffer.from('påhittad bild');
  const rum = { id: 'ett', fil: 'natur/ett.jpg', sha256: createHash('sha256').update(innehall).digest('hex') };
  await mkdir(join(mapp, 'natur'));
  await writeFile(join(mapp, rum.fil), innehall);
  await writeFile(join(mapp, 'bord.glb'), 'glTF och resten');

  const filer = await oppnaFiler({ filer: mapp, bilder: mapp }, [rum]);
  assert.deepEqual([filer.provbord, filer.provrum, filer.provdocka], [false, false, true]);
  const hamta = await oppna(t, filer);
  assert.deepEqual(await hamta(BORDSFIL), { status: 200, typ: 'model/gltf-binary', kropp: Buffer.from('glTF och resten') });
  assert.deepEqual(await hamta(`${RUMSBILDER}ett`), { status: 200, typ: 'image/jpeg', kropp: innehall });
  assert.equal((await hamta(`${RUMSBILDER}natur/ett.jpg`)).status, 404);

  await writeFile(join(mapp, rum.fil), 'en annan bild');
  await assert.rejects(oppnaFiler({ bilder: mapp }, [rum]), /^Error: Bilden natur\/ett\.jpg .* har ändrats/);
});

test('dockan och hennes rörelser lämnas ut på sina namn: provdockans utan mapp, och mappens egna med den', async (t) => {
  const namn = 'ge-kort.p4.h1.k1.A2.3-A2.3';
  const prov = await oppna(t, await oppnaFiler());
  const dockan = await prov(`${DOCKFILER}docka.glb`);
  assert.deepEqual([dockan.status, dockan.typ, dockan.kropp.toString('latin1', 0, 4)], [200, 'model/gltf-binary', 'glTF']);
  const given = await prov(DOCKFILER + namn);
  assert.deepEqual([given.status, given.typ], [200, 'application/octet-stream']);

  const mapp = await tillfallig(t);
  await writeFile(join(mapp, 'hemlig-docka.glb'), 'mappens docka');
  await writeFile(join(mapp, 'hemlig-ett.bakad'), given.kropp);
  await writeFile(join(mapp, 'hemlig-trasig.bakad'), 'skräp');
  const filer = await oppnaFiler({ docka: mapp });
  assert.deepEqual([filer.provdocka, filer.spar], [false, []]);
  const hamta = await oppna(t, filer);
  assert.deepEqual(await hamta(`${DOCKFILER}docka.glb`), { status: 200, typ: 'model/gltf-binary', kropp: Buffer.from('mappens docka') });
  assert.deepEqual((await hamta(DOCKFILER + namn)).kropp, given.kropp);
  // Provdockans andra rörelser följer inte med, och varken filnamnet eller löpnumret är en adress.
  for (const annat of ['vila.A1-A1', 'hemlig-ett.bakad', 'hemlig-docka.glb', '1', `${namn}.bakad`, `${namn}.spar`, 'vila.A1-A1.spar', 'figur.glb']) {
    const { status, kropp } = await hamta(DOCKFILER + annat);
    assert.deepEqual([status, String(kropp)], [404, 'Filen finns inte.'], annat);
  }
  assert.equal((await hamta(DOCKFILER + namn, 'HEAD')).status, 404);
  // En rörelse som inte går att göra är en fil som saknas, aldrig ett svar som hänger.
  const trasig = await oppna(t, { ...filer, rorelser: new Map([[DOCKFILER + namn, () => Promise.reject(new Error(mapp))]]) });
  assert.deepEqual(await trasig(DOCKFILER + namn), { status: 404, typ: 'text/plain; charset=utf-8', kropp: Buffer.from('Filen finns inte.') });
});

test('provdockans spår håller kontrollen, heter som de bakade filerna och lägger kortet på dess plats', () => {
  const sparen = [...provsparen()].map(([namn, gor]) => [namn, gor()] as const);
  assert.deepEqual(sparen.map(([namn]) => namn), [...provfiler().keys()]);
  assert.equal(new Set(sparen.map(([, { id }]) => id)).size, sparen.length, 'två spår har samma id');
  for (const [namn, rorelse] of sparen) {
    assert.deepEqual(provaRorelse(rorelse), [], namn);
    const { plats, hand, kort, landning, spar } = rorelse;
    if (kort === null) continue;
    const { c } = spar.frames[landning!]!.card!;
    kortplats((plats ? `P${plats}H${hand}C${kort}` : `DC${kort}`) as KortId).mitt.forEach((x, i) => assert.ok(Math.abs(x - c[i]!) < 1e-9, namn));
  }
});

test('provdockans spår hämtas bredvid den bakade filen, med samma rutor, landning och kort, och hör till figur.glb', async (t) => {
  const filer = await oppnaFiler();
  // Studion öppnar Justera bara på namnen i listan.
  assert.deepEqual(filer.spar, [...provsparen().keys()]);
  const hamta = await oppna(t, filer);
  const figur = await hamta(`${DOCKFILER}figur.glb`);
  assert.deepEqual(figur, await hamta(`${DOCKFILER}docka.glb`));
  const avtryck = createHash('sha256').update(figur.kropp).digest('hex');
  const bakare = await skapaBakare({ fil: figur.kropp, avtryck, lage: 'docka' });
  for (const namn of ['vila.A1-A1', 'till-skon.A1-A2.3', 'fran-skon.A2.3-A1', 'ge-kort.p4.h1.k1.A2.3-A2.3', 'ge-kort.k2.A2.3-A2.3']) {
    const { status, typ, kropp } = await hamta(`${DOCKFILER}${namn}.spar`);
    assert.deepEqual([status, typ], [200, 'application/json; charset=utf-8'], namn);
    const { docka, rorelse } = JSON.parse(String(kropp)) as { docka: string; rorelse: Rorelse };
    assert.equal(docka, avtryck);
    const bakning = await lasBakning((await hamta(DOCKFILER + namn)).kropp);
    const { handling, plats, hand, kort, fran, till, bilderPerSekund, landning, tider } = bakning.huvud;
    assert.deepEqual(
      [rorelse.handling, rorelse.plats, rorelse.hand, rorelse.kort, rorelse.fran, rorelse.till, rorelse.bilderPerSekund, rorelse.landning, rorelse.spar.frames.length],
      [handling, plats, hand, kort, fran, till, bilderPerSekund, landning, tider.length], namn,
    );
    for (const [n, { card }] of rorelse.spar.frames.entries()) {
      const syns = stallningVid(bakning, n).kort;
      assert.equal(!!card, !!syns, `${namn}, ruta ${n}`);
      if (card && syns) [...card.c, ...card.l, ...card.n].forEach((x, i) => assert.ok(Math.abs(x - [...syns.c, ...syns.l, ...syns.n][i]!) < 1e-4, `${namn}, ruta ${n}, tal ${i}`));
    }
    // Figurmodellen kan ställa varje spår som det är.
    assert.ok(Object.keys(bakare.ruta(rorelse, rorelse.spar.frames.length - 1).leder).length > 20, namn);
  }
});

test('en mapp eller en fil som saknas ger en mening om flaggan, aldrig sökvägen', async (t) => {
  const mapp = await tillfallig(t);
  const borta = join(mapp, 'finns-inte');
  const nekas = async (val: Parameters<typeof oppnaFiler>[0], vantat: RegExp) =>
    assert.rejects(oppnaFiler(val), (fel: Error) => vantat.test(fel.message) && !fel.message.includes(mapp));
  await nekas({ filer: borta }, /^Mappen i --filer finns inte\.$/);
  await nekas({ bilder: borta }, /^Mappen i --bilder finns inte\.$/);
  await nekas({ docka: borta }, /^Mappen i --docka finns inte/);
  await nekas({ docka: mapp }, /^Mappen i --docka ska ha precis en 3D-fil/);
  await nekas({ filer: mapp }, /--filer har ingen bord\.glb/);
  await nekas({ bilder: mapp }, /^Bilden \S+\.jpg \S+ finns inte i mappen i --bilder\.$/);
  await writeFile(join(mapp, 'bord.glb'), 'inte ett bord');
  await nekas({ filer: mapp }, /ingen 3D-fil/);
});
