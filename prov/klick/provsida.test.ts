import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { byggKod, kodEllerFel, startaProvsida, taPort } from './provsida.ts';
import { SCENER } from './sida/lista.ts';
import { ADRESSER } from './sida/mall.ts';

const sidan = await startaProvsida();
after(() => sidan.stang());

const hamta = async (sok: string): Promise<string> => {
  const svar = await fetch(`${sidan.adress}/${sok}`);
  assert.equal(svar.status, 200);
  return svar.text();
};
const valda = (html: string): string[] => [...html.matchAll(/aria-current="true">([^<]*)</g)].map(([, namn = '']) => namn);

/** Statuskoden för en adress precis som den skrivs. fetch hade städat bort "..". */
const status = (path: string, method = 'GET'): Promise<number | undefined> =>
  new Promise((klar, avbruten) => {
    request(sidan.adress, { path, method }, (svar) => klar(svar.resume().statusCode)).once('error', avbruten).end();
  });

test('sidan har varje scen och varje val ur listan, och länken väljer det den säger', async () => {
  for (const scen of SCENER) {
    const forsta = await hamta(`?scen=${scen.id}`);
    assert.ok(forsta.includes(`<h1>${scen.namn}</h1>`) && forsta.includes(scen.text));
    assert.doesNotMatch(forsta, /class="okand"/);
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
  const html = await hamta(`?scen=finns-inte&rorelse=${encodeURIComponent('"><script>x</script>')}`);
  // Med fler än en scen i listan är också scenens länk markerad.
  assert.deepEqual(valda(html).filter((namn) => namn !== SCENER[0].namn), ['Vila']);
  assert.match(html, /class="okand">”finns-inte” finns inte\. Du ser Provdockan\./);
  assert.match(html, /class="okand">”&quot;&gt;&lt;script&gt;x&lt;\/script&gt;” finns inte\. Du ser Vila\./);
  assert.ok(!html.includes('<script>x'));
});

test('bara de fasta adresserna svarar', async () => {
  for (const adress of Object.values(ADRESSER)) assert.equal(await status(adress), 200, adress);
  for (const adress of [ADRESSER.docka, ADRESSER.bord]) {
    const fil = Buffer.from(await (await fetch(sidan.adress + adress)).arrayBuffer());
    assert.equal(fil.toString('latin1', 0, 4), 'glTF', adress);
  }
  const okanda = ['/finns-inte', '/provsida.ts', '/../package.json', '/sida/../provsida.ts', '/%2e%2e/package.json', '/x/../kod.js', '//'];
  for (const adress of okanda) assert.equal(await status(adress), 404, adress);
  assert.equal(await status('/', 'POST'), 404);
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
  const igen = await taPort(() => {}, ['127.0.0.1'], [Number(new URL(andra.adress).port)]);
  await igen.stang();
});
