import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, mock, test } from 'node:test';
import { inspect } from 'node:util';
import { lasBakning, packaBakning } from '@scout/innehall-rigg/bakfil';
import { PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { provmapp } from './dockmappen.ts';
import { GIVAR } from './given.ts';
import type { Givpar } from './kontrakt.ts';
import { oppnaPaket } from './paketet.ts';
import { byggKod, kodEllerFel, lasFlaggor, skapaSvar, startaProvsida, taPort } from './provsida.ts';
import { SCENER } from './sida/lista.ts';
import { ADRESSER, bakadAdress, FILMADRESS, GIVADRESS, handAdress, sidansHtml } from './sida/mall.ts';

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
  for (const adress of [ADRESSER.docka, ADRESSER.bord, ADRESSER.bordsfil, ADRESSER.dealer]) {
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

test('med ett paket svarar filmens adress, och inget annat i mappen', async () => {
  const rot = await mkdtemp(join(tmpdir(), 'provsida-'));
  const avtryck = (text: string): string => createHash('sha256').update(text).digest('hex');
  const manifest = JSON.stringify({ filmer: ['film', 'borta'].map((namn) => ({ fil: `hemlig-${namn}.mp4`, sha256: avtryck(namn) })) });
  await writeFile(join(rot, 'manifest.json'), manifest);
  await writeFile(join(rot, 'hemlig-film.mp4'), 'film');
  const lista = { rader: ['film', 'borta'].map((namn) => ({ avtryck: avtryck(namn) })) };
  const paket = await oppnaPaket(rot, lista, { paket: avtryck(manifest) });
  const [film, borta] = ['film', 'borta'].map((namn) => `${FILMADRESS}${avtryck(namn).slice(0, 12)}.mp4`) as [string, string];
  const { port, stang } = await taPort(skapaSvar(undefined, paket), ['127.0.0.1']);
  const adress = `http://127.0.0.1:${port}`;
  const skrivet = mock.method(console, 'error', () => {});
  try {
    const svar = await fetch(adress + film);
    assert.deepEqual([svar.status, svar.headers.get('content-type'), await svar.text()], [200, 'video/mp4', 'film']);
    assert.match(await hamta('', adress), /<body [^>]*data-paket="ja"/);
    const okanda = [
      FILMADRESS, `${FILMADRESS}.mp4`, film.slice(0, -4), `/x${film}`, `${film}/`, `${FILMADRESS}${avtryck('film')}.mp4`, `${FILMADRESS}hemlig-film.mp4`, '/hemlig-film.mp4',
      '/manifest.json', `${FILMADRESS}../hemlig-film.mp4`, `${FILMADRESS}%2e%2e/hemlig-film.mp4`, `${FILMADRESS}${encodeURI(join(rot, 'hemlig-film.mp4'))}`, `${FILMADRESS}/etc/hosts.mp4`,
    ];
    for (const fel of okanda) assert.equal(await status(fel, 'GET', adress), 404, fel);
    assert.equal(await status(film, 'POST', adress), 404);

    // Filen är borta ur mappen. Terminalen får veta vilken film, men aldrig var den låg.
    assert.equal(await status(borta, 'GET', adress), 500);
    const text = inspect(skrivet.mock.calls.map(({ arguments: skrev }) => skrev), { depth: 9 });
    assert.ok(text.includes(avtryck('borta').slice(0, 12)) && !text.includes('hemlig') && !text.includes(rot), text);
  } finally {
    skrivet.mock.restore();
    await stang();
    await rm(rot, { recursive: true });
  }
  // Utan --paket finns varken adressen eller märket.
  assert.equal(await status(film), 404);
  assert.doesNotMatch(await hamta(''), /data-paket/);
  await assert.rejects(startaProvsida({ paket: join(rot, 'finns-inte') }), /inget uppackat paket/);
});

test('Paketfilmen säger vad som är filmat, och att dealern är en fyrkant när filmerna saknas', () => {
  const html = (scen: string, paket: boolean): string => sidansHtml(new URLSearchParams({ scen }), { provbord: false, paket });
  const [med, utan] = [html('paketfilmen', true), html('paketfilmen', false)];
  assert.match(med, /class="filmen">Dealern är filmad\. Kortet i handen är vitt/);
  assert.match(utan, /class="filmen">Dealern är en ritad fyrkant/);
  assert.doesNotMatch(utan, /är filmad/);
  assert.doesNotMatch(html('korten', true), /class="filmen"/);
});

test('ett klick på Paketfilmen i listan ger bakgrunden Studio, och Grön går att välja', async () => {
  const lanken = (html: string, namn: string): string => new RegExp(`href="/([^"]*)"[^>]*>${namn}<`).exec(html)![1]!.replaceAll('&amp;', '&');
  const filmen = await hamta(lanken(await hamta('?scen=korten'), 'Paketfilmen'));
  assert.deepEqual(valda(filmen), ['Paketfilmen', 'Grafit', 'Studio', 'Grön film']);
  assert.deepEqual(valda(await hamta(lanken(filmen, 'Grön'))), ['Paketfilmen', 'Grafit', 'Grön', 'Grön film']);
});

test('givens adress svarar bara för givarna i listan, och de gamla filmerna svarar som paketets', async () => {
  const [forsta = 'DC1', ...fler] = GIVAR;
  assert.ok(fler.length > 0, 'sidan har för få givar för provet');
  const [ny, gammal] = ['0123456789ab', 'ba9876543210'] as const;
  const ur = (tecken: string, namn: string) => async (fraga: string) => (fraga === tecken ? Buffer.from(namn) : null);
  const par = { gammal: { landning: 1 }, ny: { landning: 2 } } as unknown as Givpar;
  const giv = async (kort: string): Promise<Givpar | null> => {
    if (kort === fler[0]) throw new Error('Den gamla mappen har ingen giv.');
    return kort === forsta ? par : null;
  };
  const { port, stang } = await taPort(skapaSvar(undefined, ur(ny, 'ny'), { film: ur(gammal, 'gammal'), giv }), ['127.0.0.1']);
  const adress = `http://127.0.0.1:${port}`;
  const skrivet = mock.method(console, 'error', () => {});
  try {
    const svar = await fetch(`${adress}${GIVADRESS}${forsta}.json`);
    assert.deepEqual([svar.status, svar.headers.get('content-type'), await svar.json()], [200, 'application/json; charset=utf-8', par]);
    for (const [tecken, namn] of [[ny, 'ny'], [gammal, 'gammal']] as const) {
      assert.equal(await (await fetch(`${adress}${FILMADRESS}${tecken}.mp4`)).text(), namn);
    }
    for (const fel of [GIVADRESS, `${GIVADRESS}.json`, `${GIVADRESS}${forsta}`, `${GIVADRESS}P9H1C1.json`, `${GIVADRESS}../${forsta}.json`, `${GIVADRESS}${forsta}.json/`, `/x${GIVADRESS}${forsta}.json`, `${FILMADRESS}${ny}.json`]) {
      assert.equal(await status(fel, 'GET', adress), 404, fel);
    }
    assert.equal(await status(`${GIVADRESS}${forsta}.json`, 'POST', adress), 404);
    // En giv som inte går att räkna fram fäller frågan, inte servern.
    assert.equal(await status(`${GIVADRESS}${fler[0]}.json`, 'GET', adress), 500);
    assert.match(await hamta('?scen=jamfor', adress), /<body [^>]*data-gammal="ja"/);
  } finally {
    skrivet.mock.restore();
    await stang();
  }
  assert.equal(await status(`${GIVADRESS}${forsta}.json`), 404);
  assert.doesNotMatch(await hamta('?scen=jamfor'), /data-gammal/);
});

test('--gammal utan --paket nekas med hela kommandot, också när sidan startas från kod', async () => {
  assert.throws(() => lasFlaggor(['--gammal', 'en mapp']), /^Error: --gammal behöver också --paket\. Skriv: node prov\/klick\/provsida\.ts .*--paket <mapp> \[--gammal <mapp>\]/);
  assert.deepEqual({ ...lasFlaggor(['--paket', 'en mapp', '--gammal', 'en annan']) }, { paket: 'en mapp', gammal: 'en annan', port: undefined });
  // Den som startar från kod får samma nej, i stället för en sida med ritade bilder. Startar den ändå stängs den, annars hänger provet.
  await assert.rejects(startaProvsida({ gammal: 'en mapp' }).then((startad) => startad.stang()), /--gammal behöver också --paket/);
});

test('Gammalt och nytt säger att bilderna är ritade när mapparna saknas', () => {
  const html = (scen: string, gammal: boolean): string => sidansHtml(new URLSearchParams({ scen }), { provbord: true, paket: true, gammal });
  assert.match(html('jamfor', false), /Bilderna är ritade, eftersom filmerna saknas/);
  assert.match(html('jamfor', true), /Bilderna är filmade.*slutar visa kortet när det har landat/);
  assert.doesNotMatch(html('jamfor', true), /är ritade/);
  assert.doesNotMatch(html('korten', false), /Bilderna är ritade/);
});

test('flaggorna läses, och en som är fel säger hela kommandot', () => {
  assert.deepEqual({ ...lasFlaggor([]) }, { port: undefined });
  assert.deepEqual({ ...lasFlaggor(['--telefon', '--filer', 'en mapp', '--paket', 'en annan', '--port', '4420', '--docka', 'en tredje']) }, { telefon: true, filer: 'en mapp', paket: 'en annan', port: 4420, docka: 'en tredje' });
  for (const fel of [['--okand'], ['mapp'], ['--filer'], ['--filer', '--port'], ['--paket'], ['--gammal'], ['--docka'], ['--port', 'x'], ['--port', '80'], ['--port', '4420.5'], ['--port', '']]) {
    assert.throws(() => lasFlaggor(fel), /Skriv: node prov\/klick\/provsida\.ts/, fel.join(' '));
  }
});

test('webbläsarens kod byggs, och en Node-modul i den fäller bygget och syns på sidan', async () => {
  const kod = Buffer.from(await byggKod()).toString();
  assert.ok(kod.includes('provsida') && kod.includes('WebGLRenderer'));
  // De fasta händerna har de dolda korten och stannar på servern. Texten står i spelbord/provhand.ts.
  assert.ok(!kod.includes('Provhanden'));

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

test('dealerns rörelser svarar bara på löpnummer ur listan, med och utan --docka', async () => {
  const rot = await mkdtemp(join(tmpdir(), 'provsida-hemlig-'));
  const rorelse = Buffer.from((await (await provmapp()).bakad(1))!);
  await writeFile(join(rot, 'hemlig-docka.glb'), 'dockan');
  await writeFile(join(rot, 'hemlig-1.bakad'), rorelse);
  await writeFile(join(rot, 'hemlig-2.bakad'), 'trasig');
  const med = await startaProvsida({ docka: rot });
  try {
    const [docka, bakad] = await Promise.all([ADRESSER.dealer, bakadAdress(1)].map((adress) => fetch(med.adress + adress)));
    assert.deepEqual([docka!.status, docka!.headers.get('content-type'), await docka!.text()], [200, 'model/gltf-binary', 'dockan']);
    assert.deepEqual([bakad!.status, Buffer.from(await bakad!.arrayBuffer())], [200, rorelse]);
    const okanda = [
      '/dealer/', '/dealer/0.bakad', '/dealer/2.bakad', '/dealer/01.bakad', '/dealer/1', '/dealer/1.bakad/', '/x/dealer/1.bakad', '/dealer/.bakad', '/dealer/-1.bakad',
      '/dealer/hemlig-1.bakad', '/dealer/hemlig-docka.glb', '/hemlig-1.bakad', '/dealer/../hemlig-1.bakad', '/dealer/%2e%2e/hemlig-1.bakad',
    ];
    for (const adress of okanda) assert.equal(await status(adress, 'GET', med.adress), 404, adress);
    assert.equal(await status(bakadAdress(1), 'POST', med.adress), 404);
    assert.ok(!(await hamta('?scen=dealern', med.adress)).includes('hemlig'));
  } finally {
    await med.stang();
    await rm(rot, { recursive: true });
  }
  assert.equal(await status(bakadAdress(1)), 200);
  await assert.rejects(startaProvsida({ docka: join(rot, 'finns-inte') }), /Mappen i --docka finns inte/);
});

test('scenen Dealern har listan och knapparna, och sidans kod får raderna och vilorna', async () => {
  const html = await hamta('?scen=dealern');
  const { rader, vilor } = await provmapp();
  const listan = /<select id="rorelse"[^>]*>([^]*?)<\/select>/.exec(html)?.[1] ?? '';
  assert.deepEqual([...listan.matchAll(/<option value="(\d+)">([^<]*)</g)].map(([, varde, namn]) => [varde, namn]), rader.map(({ namn }, i) => [String(i), namn]));
  const data = /<body [^>]*data-dealer="([^"]*)"/.exec(html)?.[1] ?? '';
  assert.deepEqual(JSON.parse(data.replaceAll('&quot;', '"')), { rader, vilor });
  for (const [id, namn] of [['spela', 'Spela'], ['pausa', 'Pausa'], ['bak', 'En ruta bak'], ['fram', 'En ruta fram']]) {
    assert.ok(html.includes(`<button id="${id}" type="button">${namn}</button>`), id);
  }
  for (const id of ['rutan', 'besked']) assert.ok(html.includes(`<p id="${id}"`), id);
  assert.doesNotMatch(await hamta('?scen=bordet'), /id="(rorelse|spela|rutan)"|data-dealer/);
});

test('sidan säger att provdockan visas, eller hur många rörelser som inte gick att läsa', async () => {
  const lista = await provmapp();
  const raderna = (prov: boolean, trasiga: number): string[] => {
    const html = sidansHtml(new URLSearchParams({ scen: 'dealern' }), { provbord: false, paket: false, dealer: { ...lista, prov, trasiga } });
    return [...html.matchAll(/class="dockan">([^<]*)</g)].map(([, rad = '']) => rad);
  };
  assert.deepEqual(raderna(true, 0), ['Det här är en provdocka, eftersom dealerns filer saknas.']);
  assert.deepEqual(raderna(false, 0), []);
  assert.deepEqual(raderna(false, 1), ['En rörelse gick inte att läsa och finns inte i listan.']);
  assert.deepEqual(raderna(false, 3), ['3 rörelser gick inte att läsa och finns inte i listan.']);
  assert.match(await hamta('?scen=dealern'), /class="dockan">Det här är en provdocka/);
});

test('handens adress svarar bara på de fasta händerna och deras steg', async () => {
  for (const { id, antalSteg } of PROVHANDER) {
    const svar = await fetch(sidan.adress + handAdress(id, antalSteg));
    assert.deepEqual([svar.status, svar.headers.get('content-type')], [200, 'application/json; charset=utf-8'], id);
    const { lage, presentation } = (await svar.json()) as { lage: { phase: string }; presentation: { ver: number } };
    assert.deepEqual([lage.phase, presentation.ver], ['bets', antalSteg], id);
    assert.equal(await status(handAdress(id, antalSteg + 1)), 404, id);
  }
  const { id } = PROVHANDER[0]!;
  const okanda = [
    '/hand/', `/hand/${id}`, `/hand/${id}/`, `/hand/${id}/0.json`, `/hand/${id}/01.json`, `/hand/${id}/-1.json`, `/hand/${id}/1.5.json`, `/hand/${id}/100.json`, `/hand/${id}/1`,
    `/hand/${id}/1.json/`, `/x/hand/${id}/1.json`, '/hand/finns-inte/1.json', '/hand/constructor/1.json', '/hand/../kod.js', `/hand/%2e%2e/${id}/1.json`,
  ];
  for (const adress of okanda) assert.equal(await status(adress), 404, adress);
  assert.equal(await status(handAdress(id, 1), 'POST'), 404);
});

test('scenen En hand har de tolv händerna och knapparna, och sidans kod får bara raderna som spelet känner', async () => {
  const rot = await mkdtemp(join(tmpdir(), 'provsida-hemlig-'));
  const mappen = await provmapp();
  const filer = await Promise.all(mappen.klipp.map(async ({ nr }) => lasBakning((await mappen.bakad(nr))!)));
  const given = filer.find(({ huvud }) => huvud.handling === 'ge-kort')!;
  const { huvud } = given;
  await writeFile(join(rot, 'hemlig-docka.glb'), 'dockan');
  const andra = [
    huvud,
    // Samma väg en gång till, en handling som spelet inte känner, och ett ankare som ingen har skrivit in.
    huvud,
    { ...huvud, handling: 'hemlig-handling' },
    { ...huvud, till: { ...huvud.till, namn: 'hemligt-ankare' } },
  ].map((ett) => ({ ...ett, fran: { ...ett.fran, version: 'hemlig-version' } }));
  for (const [i, ett] of andra.entries()) await writeFile(join(rot, `hemlig-${i}.bakad`), await packaBakning({ ...given, huvud: ett }));
  const med = await startaProvsida({ docka: rot });
  try {
    for (const [adress, vantat] of [[sidan.adress, mappen.klipp.map(({ handling, val }) => [handling, val])], [med.adress, [['ge-kort', 'forval'], ['ge-kort', 'variant']]]] as const) {
      const html = await hamta('?scen=handen', adress);
      const listan = /<select id="hand"[^>]*>([^]*?)<\/select>/.exec(html)?.[1] ?? '';
      assert.deepEqual([...listan.matchAll(/<option value="([a-z-]+)">([^<]*)</g)].map(([, id, namn]) => [id, namn]), PROVHANDER.map(({ id, namn }) => [id, namn]));
      for (const [id, namn] of [['spela', 'Spela'], ['utan-klipp', 'Utan klipp']]) assert.ok(html.includes(`<button id="${id}" type="button">${namn}</button>`), id);
      const data = JSON.parse((/<body [^>]*data-hand="([^"]*)"/.exec(html)?.[1] ?? '').replaceAll('&quot;', '"')) as { klipp: { handling: string; val: string }[] };
      assert.deepEqual(data.klipp.map(({ handling, val }) => [handling, val]), vantat);
      assert.ok(!html.includes('hemlig') && !html.includes(rot));
    }
  } finally {
    await med.stang();
    await rm(rot, { recursive: true });
  }
  assert.doesNotMatch(await hamta('?scen=dealern'), /id="(hand|utan-klipp|momenten)"|data-hand/);
});
