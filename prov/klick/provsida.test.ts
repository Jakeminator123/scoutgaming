import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { byggKod, kodEllerFel, lasFlaggor, startaProvsida, taPort } from './provsida.ts';
import { SCENER } from './sida/lista.ts';
import { ADRESSER } from './sida/mall.ts';

const sidan = await startaProvsida();
after(() => sidan.stang());

const hamta = async (sok: string, adress = sidan.adress): Promise<string> => {
  const svar = await fetch(`${adress}/${sok}`);
  assert.equal(svar.status, 200);
  return svar.text();
};
const valda = (html: string): string[] => [...html.matchAll(/<a [^>]*aria-current="true">([^<]*)</g)].map(([, namn = '']) => namn);

/** Statuskoden för en adress precis som den skrivs. fetch hade städat bort "..". */
const status = (path: string, method = 'GET', adress = sidan.adress): Promise<number | undefined> =>
  new Promise((klar, avbruten) => {
    request(adress, { path, method }, (svar) => klar(svar.resume().statusCode)).once('error', avbruten).end();
  });

test('sidan har varje scen och varje val ur listan, och länken väljer det den säger', async () => {
  for (const scen of SCENER) {
    const forsta = await hamta(`?scen=${scen.id}`);
    assert.ok(forsta.includes(`<h1>${scen.namn}</h1>`) && forsta.includes(scen.text));
    assert.doesNotMatch(forsta, /class="okand"/);
    const namnen = scen.val.flatMap(({ svar }) => svar.map(({ namn }) => namn));
    assert.equal(new Set(namnen).size, namnen.length, `${scen.namn}: två svar har samma namn`);
    for (const { id, svar } of scen.val) {
      assert.ok(valda(forsta).includes(svar[0]?.namn ?? ''), `${id}: det första svaret är förvalet`);
      for (const ett of svar) {
        const lank = new RegExp(`href="/([^"]*)"[^>]*>${ett.namn}<`).exec(forsta)?.[1];
        assert.ok(lank, `${ett.namn} saknar länk`);
        const html = await hamta(lank.replaceAll('&amp;', '&'));
        assert.ok(valda(html).includes(ett.namn), `länken till ${ett.namn} väljer något annat`);
        assert.ok(html.includes(`&quot;${id}&quot;:&quot;${ett.id}&quot;`), `webbläsarens kod får inte veta ${ett.id}`);
        // Titeln och bildens text är det enda en skärmläsare säger om bilden.
        const text = /<title>([^<]*)</.exec(html)?.[1] ?? '';
        assert.ok(text.startsWith(scen.namn) && text.includes(ett.namn), `titeln är ${text}`);
        assert.ok(html.includes(`role="img" aria-label="${text}"`), `bildens text säger inte ${text}`);
      }
    }
  }
});

test('ett okänt värde ger förvalet och en rad, och skrivs ut som text', async () => {
  const html = await hamta(`?scen=finns-inte&filt=${encodeURIComponent('"><script>x</script>')}`);
  assert.deepEqual(valda(html), ['Bordet', 'Grafit', 'Grön']);
  assert.match(html, /class="okand">”finns-inte” finns inte\. Du ser Bordet\./);
  assert.match(html, /class="okand">”&quot;&gt;&lt;script&gt;x&lt;\/script&gt;” finns inte\. Du ser Grafit\./);
  assert.ok(!html.includes('<script>x'));
});

test('en egen färg hamnar i adressen, i titeln och hos webbläsarens kod, och de andra valen är kvar', async () => {
  const fore = await hamta('?scen=bordet&filt=vinrod&bakgrund=studio');
  const formular = /<form action="\/">([^]*?)<\/form>/.exec(fore)?.[1] ?? '';
  // Det webbläsaren skickar: varje fält i formuläret, med färgen som någon har valt.
  const falt = [...formular.matchAll(/<input type="(\w+)" name="(\w+)" value="([^"]*)"/g)].map(([, typ, namn = '', varde = '']): [string, string] => [
    namn,
    typ === 'color' ? '#1A7F4b' : varde,
  ]);
  assert.deepEqual(falt, [['scen', 'bordet'], ['filt', 'vinrod'], ['bakgrund', '#1A7F4b']]);

  const html = await hamta(`?${new URLSearchParams(falt)}`);
  assert.doesNotMatch(html, /class="okand"/);
  assert.deepEqual(valda(html), ['Bordet', 'Vinröd']);
  assert.ok(html.includes('<title>Bordet: Vinröd, Egen färg</title>'));
  assert.ok(html.includes('{&quot;filt&quot;:&quot;vinrod&quot;,&quot;bakgrund&quot;:&quot;#1a7f4b&quot;}'));
  assert.match(html, /<input type="color" name="bakgrund" value="#1a7f4b" aria-current="true">/);
  // Ett annat filt byter inte bort färgen.
  assert.match(html, /href="\/\?scen=bordet&amp;bakgrund=%231a7f4b&amp;filt=nattbla"/);
});

test('det som inte är en färg ger förvalet och en rad, och bara bakgrunden tar en egen färg', async () => {
  for (const fel of ['#xyz', '#1a7f4', '#1a7f4b0', '#1a7f4b;x']) {
    const html = await hamta(`?bakgrund=${encodeURIComponent(fel)}`);
    assert.deepEqual(valda(html), ['Bordet', 'Grafit', 'Grön'], fel);
    assert.ok(html.includes(`class="okand">”${fel}” är ingen färg. En färg skrivs som #1a7f4b. Du ser Grön.`), fel);
  }
  assert.match(await hamta('?bakgrund=rosa'), /class="okand">”rosa” finns inte\. Du ser Grön\./);
  assert.match(await hamta('?filt=%231a7f4b'), /class="okand">”#1a7f4b” finns inte\. Du ser Grafit\./);
});

test('bara de fasta adresserna svarar', async () => {
  for (const adress of Object.values(ADRESSER)) assert.equal(await status(adress), 200, adress);
  for (const adress of [ADRESSER.docka, ADRESSER.bord, ADRESSER.bordsfil]) {
    const fil = Buffer.from(await (await fetch(sidan.adress + adress)).arrayBuffer());
    assert.equal(fil.toString('latin1', 0, 4), 'glTF', adress);
  }
  const okanda = ['/finns-inte', '/provsida.ts', '/../package.json', '/sida/../provsida.ts', '/%2e%2e/package.json', '/x/../kod.js', '//'];
  for (const adress of okanda) assert.equal(await status(adress), 404, adress);
  assert.equal(await status('/', 'POST'), 404);
});

test('--filer lämnar ut bara bord.glb, och sidan säger när provbordet visas i stället', async () => {
  const rot = await mkdtemp(join(tmpdir(), 'provsida-'));
  const filer = join(rot, 'filer');
  await mkdir(filer);
  await writeFile(join(rot, 'utanfor.glb'), 'fel fil');
  await writeFile(join(filer, 'annan.glb'), 'fel fil');
  const andra = await startaProvsida({ filer });
  const bordsfil = async (adress: string): Promise<Buffer> => Buffer.from(await (await fetch(adress + ADRESSER.bordsfil)).arrayBuffer());
  const rad = /class="provbord">Ett enkelt provbord visas/;
  try {
    const provbordet = Buffer.from(await (await fetch(sidan.adress + ADRESSER.bord)).arrayBuffer());
    // Utan flaggan, och med en mapp där filen saknas.
    for (const adress of [sidan.adress, andra.adress]) {
      assert.deepEqual(await bordsfil(adress), provbordet);
      for (const scen of ['bordet', 'korten']) assert.match(await hamta(`?scen=${scen}`, adress), rad, scen);
    }
    assert.doesNotMatch(await hamta('?scen=provdockan'), rad);

    // Filen syns utan att servern startas om.
    await writeFile(join(filer, 'bord.glb'), 'bordets fil');
    assert.equal(String(await bordsfil(andra.adress)), 'bordets fil');
    assert.doesNotMatch(await hamta('', andra.adress), rad);
    for (const adress of ['/annan.glb', '/utanfor.glb', '/../utanfor.glb', '/bord.glb/../annan.glb', '/bord.glb/', '/filer/bord.glb']) {
      assert.equal(await status(adress, 'GET', andra.adress), 404, adress);
    }
  } finally {
    await andra.stang();
    await rm(rot, { recursive: true });
  }
});

test('flaggorna läses, och en som är fel säger hela kommandot', () => {
  assert.deepEqual({ ...lasFlaggor([]) }, { port: undefined });
  assert.deepEqual({ ...lasFlaggor(['--telefon', '--filer', 'en mapp', '--port', '4420']) }, { telefon: true, filer: 'en mapp', port: 4420 });
  for (const fel of [['--okand'], ['mapp'], ['--filer'], ['--filer', '--port'], ['--port', 'x'], ['--port', '80'], ['--port', '4420.5'], ['--port', '']]) {
    assert.throws(() => lasFlaggor(fel), /Skriv: node prov\/klick\/provsida\.ts/, fel.join(' '));
  }
});

test('webbläsarens kod byggs, och en Node-modul i den fäller bygget och syns på sidan', async () => {
  const kod = Buffer.from(await byggKod()).toString();
  assert.ok(kod.includes('provsida') && kod.includes('WebGLRenderer'));

  const mapp = await mkdtemp(join(tmpdir(), 'provsida-'));
  try {
    const fil = join(mapp, 'start.ts');
    await writeFile(fil, "import { readFileSync } from 'node:fs';\nconsole.log(readFileSync);\n");
    await assert.rejects(byggKod(fil), /node:fs/);
    const reserv = String(await kodEllerFel(fil));
    const ruta = { textContent: '' };
    const body = { dataset: { lage: 'laddar' } };
    new Function('document', reserv)({ body, getElementById: (id: string) => (id === 'fel' ? ruta : null) });
    assert.match(ruta.textContent, /gick inte att bygga[^]*start\.ts:1[^]*node:fs/);
    assert.equal(body.dataset.lage, 'fel');
  } finally {
    await rm(mapp, { recursive: true });
  }
});

test('utan --telefon når bara den egna datorns adress sidan', async () => {
  assert.equal(new URL(sidan.adress).hostname, '127.0.0.1');
  assert.deepEqual(sidan.telefonadresser, []);
  // Servern får själv säga var den lyssnar. Ett anrop till en annan adress kan besvaras av ett annat program.
  assert.deepEqual(sidan.lyssnar, ['127.0.0.1']);
});

test('en upptagen port ger nästa, och när alla är tagna säger felet det', async () => {
  const andra = await startaProvsida();
  try {
    const portar = [sidan.adress, andra.adress].map((adress) => Number(new URL(adress).port));
    assert.notEqual(portar[0], portar[1]);
    for (const port of portar) assert.ok(port >= 4410 && port <= 4419, String(port));
    assert.equal((await fetch(andra.adress)).status, 200);
    // Får den ändå en port stängs den, annars hänger provet i stället för att bli rött.
    await assert.rejects(taPort(() => {}, ['127.0.0.1'], portar).then((tagen) => tagen.stang()), /är upptagna/);
  } finally {
    await andra.stang();
  }
  // Porten är släppt efter stang(), så den går att ta igen.
  const port = Number(new URL(andra.adress).port);
  const igen = await startaProvsida({ port });
  try {
    assert.equal(igen.adress, andra.adress);
    await assert.rejects(startaProvsida({ port }).then((tagen) => tagen.stang()), new RegExp(`Porten ${port} är upptagen\\.`));
  } finally {
    await igen.stang();
  }
});
