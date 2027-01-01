// Kommandot som lägger paketet i det privata lagret, med minipaketet, databasen i processen och det lokala lagret.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { databasensNamn, transaktion } from '@scout/grund-databas';
import { type BlobKlient, registreraFil } from '@scout/grund-filer';
import { laggILagret, lasVal, provaMalet } from '../lagg-i-lagret.ts';
import { sparkallaUr } from '../paket/kalla.ts';
import { skrivKlippfil } from '../paket/klippfil.ts';
import { lasSparUrLagret, originalfil, sparfil } from '../paket/lagret.ts';
import { lasSpar } from '../paket/spar.ts';
import { NYCKEL, nyMapp, oppnaLagring, oppnaPaket, type Provlagring, type Provpaket } from './lagret-hjalp.ts';
import { FILMER } from './minipaket.ts';

type Val = Parameters<typeof laggILagret>[0];

const kor = ({ mapp, lista, kvitto }: Provpaket, { som, klient }: Provlagring, andrat: Partial<Val> = {}) =>
  laggILagret({ mapp, pool: som('studio'), klient, nyckel: NYCKEL, lista, kvitto, ...andrat });

const sha256 = (innehall: Uint8Array): string => createHash('sha256').update(innehall).digest('hex');

/** Registrets rader utan klockslaget, och varje fil i lagret med sitt avtryck. */
async function allt({ admin, filer }: Provlagring) {
  const { rows } = await admin.query<{ rad: Record<string, unknown> }>(`SELECT to_jsonb(r) - 'created_at' AS rad FROM studio.assets r ORDER BY id`);
  const poster = readdirSync(filer, { recursive: true, withFileTypes: true }).filter((post) => post.isFile());
  const filerna = poster.map((post) => join(post.parentPath, post.name)).map((fil) => [relative(filer, fil).replaceAll('\\', '/'), sha256(readFileSync(fil))]);
  return { rader: rows.map(({ rad }) => rad), filer: filerna.sort(([a], [b]) => (a! < b! ? -1 : 1)) };
}

/** Varje fil ligger privat och har en rad med samma sökväg och avtryck. En rad utan fil går bra, och är det ett avbrott lämnar. */
function kravRader({ rader, filer }: Awaited<ReturnType<typeof allt>>): void {
  const iRegistret = new Map(rader.map((rad) => [`private/${rad['path']}`, rad['sha256']]));
  for (const [fil] of filer) assert.ok(iRegistret.has(fil!), 'en fil i lagret saknar rad');
}

const sparetAv = ({ paket, kvitto }: Provpaket, film: string) => sparfil(kvitto, film, skrivKlippfil(film, sparkallaUr(paket)));
const filenAv = ({ mapp, paket }: Provpaket, film: string) => join(mapp, paket.filmer.find((en) => en.sha256 === film)!.fil);

const ADRESS = 'https://lager.example/hemlig-sokvag';
const IGEN = 'Kör samma kommando igen: det som redan ligger i lagret läggs inte in en gång till.';
const avbrutet = (steg: string) => [`Det gick inte ${steg}: lagring.`, IGEN];

test('spåren läggs in ett per klipp, går att läsa med dörren, och en körning till ändrar inget', async (t) => {
  const [paket, lagring] = [await oppnaPaket(t), await oppnaLagring(t)];
  const antal = paket.lista.rader.length;
  assert.deepEqual(await kor(paket, lagring), { rader: [`Spåren: ${antal} nya, 0 fanns redan.`], kod: 0 });

  const fore = await allt(lagring);
  assert.deepEqual([fore.rader.length, fore.filer.length], [antal, antal]);
  assert.deepEqual(new Map(fore.rader.map((rad) => [`private/${rad['path']}`, rad['sha256']])), new Map(fore.filer.map(([fil, avtryck]) => [fil!, avtryck])));
  for (const rad of fore.rader) {
    assert.deepEqual([rad['kind'], rad['store'], rad['content_type'], rad['person_id']], ['rorelser', 'blob', 'application/json', null]);
  }

  const klipp = [paket.avtryck('drag'), paket.avtryck('giv'), paket.avtryck('hem')];
  const ur = await lasSparUrLagret({ db: lagring.som('dealerworker'), lager: lagring.lager }, paket.lista, paket.kvitto, { klipp });
  const facit = await lasSpar(paket.mapp, paket.lista, paket.kvitto);
  for (const film of klipp) assert.deepEqual(ur.klipp(film), facit.klipp(film));

  assert.deepEqual(await kor(paket, lagring), { rader: [`Spåren: 0 nya, ${antal} fanns redan.`], kod: 0 });
  assert.deepEqual(await allt(lagring), fore);
});

type Avbrott = 'före' | 'mitt i' | 'efter' | 'metadata';

/** Faller på en enda fil: innan den sparas, när halva är sparad, när svaret tappas, eller när lagret inte svarar på om den finns. */
const trasig = ({ klient, filer }: Provlagring, path: string, nar: Avbrott): BlobKlient => ({
  ...klient,
  async put(sokvag, innehall, val) {
    if (sokvag !== path || nar === 'metadata') return klient.put(sokvag, innehall, val);
    if (nar === 'efter') await klient.put(sokvag, innehall, val);
    if (nar === 'mitt i') {
      const bytes = await new Response(innehall as ReadableStream<Uint8Array>).bytes();
      const fil = join(filer, 'private', path);
      mkdirSync(dirname(fil), { recursive: true });
      writeFileSync(fil, bytes.subarray(0, bytes.length / 2));
    }
    throw new Error(`${ADRESS} ${NYCKEL}`);
  },
  async head(sokvag, val) {
    if (sokvag === path && nar === 'metadata') throw new Error(ADRESS);
    return klient.head(sokvag, val);
  },
});

test('ett avbrott före, mitt i eller efter en sparad fil: varje fil har en rad, och nästa körning gör klart som en obruten', async (t) => {
  const paket = await oppnaPaket(t);
  const { rader } = paket.lista;
  const hel = await oppnaLagring(t);
  assert.equal((await kor(paket, hel, { original: true })).kod, 0);
  const facit = await allt(hel);
  assert.equal(facit.filer.length, 2 * rader.length);

  const tredje = rader[2]!.avtryck;
  const spar = sparetAv(paket, tredje).path;
  const original = originalfil(tredje, statSync(filenAv(paket, tredje)).size).path;
  const fall: [Avbrott, string][] = [['före', spar], ['mitt i', spar], ['efter', spar], ['metadata', spar], ['mitt i', original], ['efter', original]];
  for (const [nar, path] of fall) {
    const lagring = await oppnaLagring(t);
    const vad = `${nar}, ${path === spar ? 'spåret' : 'originalet'}`;
    const bruten = await kor(paket, lagring, { original: true, klient: trasig(lagring, path, nar) });
    const forst = path === spar ? [] : [`Spåren: ${rader.length} nya, 0 fanns redan.`];
    assert.deepEqual(bruten, { rader: [...forst, ...avbrutet(path === spar ? 'att lägga in spåren' : 'att lägga in originalen')], kod: 2 }, vad);

    const lage = await allt(lagring);
    kravRader(lage);
    assert.equal(lage.rader.length, forst.length * rader.length + 3, `${vad}: raden för filen som föll är skriven, och ingen efter den`);
    assert.equal(lage.filer.some(([fil]) => fil === `private/${path}`), nar === 'mitt i' || nar === 'efter', vad);

    assert.equal((await kor(paket, lagring, { original: true })).kod, 0, vad);
    assert.deepEqual(await allt(lagring), facit, vad);
  }
});

test('ett publikt lager och fel nyckel nekas utan en rad och utan en byte ur paketet', async (t) => {
  const [paket, lagring] = [await oppnaPaket(t), await oppnaLagring(t)];
  const { klient } = lagring;
  const nekas = async (): Promise<never> => {
    throw new Error(`${ADRESS} ${NYCKEL}`);
  };
  const fall: Record<string, Partial<Val>> = {
    'leverantören nekar privat åtkomst': { klient: { ...klient, put: nekas } },
    'lagret svarar med en publik adress': { klient: { ...klient, put: (path, innehall, val) => klient.put(path, innehall, { ...val, access: 'public' }) } },
    'fel nyckel': { klient: { ...klient, put: nekas, head: nekas, get: nekas, del: nekas }, nyckel: 'en-annan' },
    'ingen nyckel': { nyckel: ' ' },
    'nyckeln läser ett annat lager': { klient: { ...klient, head: async () => null } },
  };
  for (const [vad, andrat] of Object.entries(fall)) {
    const skickat: string[] = [];
    const bas = andrat.klient ?? klient;
    const lyssnar: BlobKlient = {
      ...bas,
      async put(path, innehall, val) {
        skickat.push(innehall instanceof Uint8Array ? Buffer.from(innehall).toString() : 'en ström');
        return bas.put(path, innehall, val);
      },
    };
    assert.deepEqual(await kor(paket, lagring, { original: true, ...andrat, klient: lyssnar }), { rader: avbrutet('att pröva lagret'), kod: 2 }, vad);
    assert.deepEqual(skickat, vad === 'ingen nyckel' ? [] : ['{}'], vad);
    assert.deepEqual(await allt(lagring), { rader: [], filer: [] }, vad);
  }
});

test('fel mapp nekas innan lagret tillfrågas', async (t) => {
  const [paket, lagring] = [await oppnaPaket(t), await oppnaLagring(t)];
  const annat = await oppnaPaket(t, { kalla: (kalla) => { kalla.antal['nytt-antal'] = 5; } });
  const tom = nyMapp(t, 'tom');
  const anrop: string[] = [];
  const klient = new Proxy(lagring.klient, { get: (mal, namn) => (anrop.push(String(namn)), Reflect.get(mal, namn)) });
  const ANNAT = 'Mappen har ett annat paket än det som listan är gjord ur.';
  assert.deepEqual(await kor(paket, lagring, { klient, mapp: annat.mapp }), { rader: [ANNAT], kod: 2 });
  assert.deepEqual(await kor(paket, lagring, { klient, mapp: tom }), { rader: ['manifest.json saknas i mappen.'], kod: 2 });
  assert.deepEqual(await kor(paket, lagring, { klient, mapp: join(tom, 'finns-inte') }), { rader: ['Mappen med paketet finns inte.'], kod: 2 });
  // Utan egen lista och eget kvitto gäller repots.
  assert.deepEqual(await laggILagret({ mapp: paket.mapp, pool: lagring.som('studio'), klient, nyckel: NYCKEL }), { rader: [ANNAT], kod: 2 });
  assert.deepEqual(anrop, []);
  assert.deepEqual(await allt(lagring), { rader: [], filer: [] });
});

test('originalen kommer bara med flaggan, strömmade och oförändrade, och inget annat ur paketet', async (t) => {
  const [paket, lagring] = [await oppnaPaket(t), await oppnaLagring(t)];
  const antal = paket.lista.rader.length;
  const strommade: string[] = [];
  const klient: BlobKlient = {
    ...lagring.klient,
    async put(path, innehall, val) {
      if (!(innehall instanceof Uint8Array)) strommade.push(path);
      return lagring.klient.put(path, innehall, val);
    },
  };
  await kor(paket, lagring, { klient });
  const utan = await allt(lagring);
  assert.ok(utan.filer.every(([fil]) => fil!.endsWith('.json')));

  assert.deepEqual(await kor(paket, lagring, { klient, original: true }), {
    rader: [`Spåren: 0 nya, ${antal} fanns redan.`, `Originalen: ${antal} nya, 0 fanns redan.`], kod: 0,
  });
  const med = await allt(lagring);
  kravRader(med);
  const nya = med.filer.filter(([fil]) => !utan.filer.some(([gammal]) => gammal === fil));
  assert.deepEqual(nya.map(([, avtryck]) => avtryck).toSorted(), paket.lista.rader.map(({ avtryck }) => avtryck).toSorted());
  assert.deepEqual(strommade.map((path) => `private/${path}`).toSorted(), nya.map(([fil]) => fil));
  const filmrader = med.rader.filter((rad) => rad['content_type'] === 'video/mp4');
  assert.deepEqual(filmrader.map((rad) => [rad['kind'], rad['store'], rad['person_id']]), nya.map(() => ['rorelser', 'blob', null]));
});

test('en ändrad film nekas innan den får en rad, och när den är rätt igen går körningen klart', async (t) => {
  const [paket, lagring] = [await oppnaPaket(t), await oppnaLagring(t)];
  const film = paket.lista.rader[1]!.avtryck;
  const fil = filenAv(paket, film);
  const ratt = readFileSync(fil);
  writeFileSync(fil, Buffer.concat([ratt.subarray(0, -1), Buffer.from([1])]));
  const { rader, kod } = await kor(paket, lagring, { original: true });
  assert.deepEqual([rader.at(-1), kod], [`Filmen ${film.slice(0, 12)}: filen är en annan än den som manifestet beskriver.`, 2]);
  const { id } = originalfil(film, ratt.length);
  assert.equal((await allt(lagring)).rader.some((rad) => rad['id'] === id), false);

  writeFileSync(fil, ratt);
  assert.equal((await kor(paket, lagring, { original: true })).kod, 0);
  assert.equal((await allt(lagring)).rader.find((rad) => rad['id'] === id)!['bytes'], ratt.length);
});

test('utskriften bär aldrig något ur paketet, också när en fil är begärd bort, har annat innehåll eller faller oväntat', async (t) => {
  const paket = await oppnaPaket(t);
  const [forsta, andra] = paket.lista.rader.map(({ avtryck }) => avtryck);
  const utskrifter: string[] = [];
  const utskrift = async (...argument: Parameters<typeof kor>) => {
    const svar = await kor(...argument);
    utskrifter.push(...svar.rader);
    return svar;
  };

  const lagring = await oppnaLagring(t);
  await utskrift(paket, lagring, { original: true });
  const { id, path } = sparetAv(paket, forsta!);
  await lagring.admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [id]);
  rmSync(join(lagring.filer, 'private', path));
  assert.deepEqual(await utskrift(paket, lagring), { rader: ['En av paketets filer är begärd bort. Den kommer aldrig tillbaka, så kommandot stannar där.'], kod: 2 });
  assert.equal((await allt(lagring)).filer.some(([fil]) => fil === `private/${path}`), false, 'filen är inte tillbaka');

  const ny = await oppnaLagring(t);
  // Samma id med annat innehåll, som när spårfilens form har ändrats utan ett nytt nummer.
  await transaktion(ny.som('studio'), (tx) => registreraFil(tx, sparfil(paket.kvitto, andra!, Buffer.from('en annan form'))));
  const annat = await utskrift(paket, ny);
  assert.equal(annat.kod, 2);
  assert.match(annat.rader[0]!, /^En av paketets filer finns redan med annat innehåll\. Den ändrades inte\./);

  const tredje = await oppnaLagring(t);
  await utskrift(paket, tredje, { klient: trasig(tredje, path, 'före') });
  assert.deepEqual(await utskrift(paket, tredje, { pool: tredje.som('webb') }), { rader: ['Det gick inte att lägga in spåren: otillganglig, 42501.', IGEN], kod: 2 });

  const text = utskrifter.join('\n');
  const hemligt = [NYCKEL, ADRESS, paket.mapp, lagring.filer, ...Object.values(FILMER), ...paket.paket.filmer.flatMap((film) => [film.sha256.slice(0, 12), film.id ?? film.fil])];
  for (const ord of hemligt) assert.ok(!text.includes(ord), 'utskriften bär något ur paketet, lagret eller nyckeln');
  assert.doesNotMatch(text, /[0-9a-f]{8}-|\/|\\|byte/);
});

// Kommandot ------------------------------------------------------------------------------------------------------

const LOSENORD = 'hemligt-provord';
const adress = (vard: string, roll = 'studio', lage = 'verify-full'): string => `postgresql://${roll}:${LOSENORD}@${vard}:1/prov?sslmode=${lage}`;

test('flaggor, adress och databas som inte hör ihop nekas innan något läggs in', async (t) => {
  const mapp = nyMapp(t, 'flaggor');
  // En annan arbetskopia har en fil med namnet .git.
  const kopia = nyMapp(t, 'kopia');
  writeFileSync(join(kopia, '.git'), 'gitdir: någon annanstans');
  const lokalt = ['paketet', '--filer', join(mapp, 'filer')];
  const molnet = ['paketet', '--vard', 'databas.example', '--databas', 'prov'];
  const egen = { SCOUT_STUDIO_ADRESS: adress('127.0.0.1') };
  const moln = { SCOUT_STUDIO_ADRESS: adress('databas.example'), SCOUT_PRIVAT_NYCKEL: NYCKEL };
  const fall: [RegExp, string[], Record<string, string>][] = [
    [/^Skriv: node /, [], egen],
    [/^Skriv: node /, ['paketet'], egen],
    [/^Skriv: node /, ['--filer', mapp], egen],
    [/^Skriv: node /, [...lokalt, 'en-till'], egen],
    [/^Skriv: node /, [...lokalt, '--skriv'], egen],
    [/^--vard och --databas anges tillsammans/, ['paketet', '--vard', 'databas.example'], moln],
    [/^--vard och --databas anges tillsammans/, [...lokalt, '--databas', 'prov'], egen],
    [/^--filer gäller den egna datorn/, [...molnet, '--filer', mapp], moln],
    [/aldrig i produktionen/, lokalt, { ...egen, NODE_ENV: 'production' }],
    [/^Mappen för filer ligger i en arbetskopia/, ['paketet', '--filer', join(import.meta.dirname, 'filer')], egen],
    [/^Mappen för filer ligger i en arbetskopia/, ['paketet', '--filer', join(kopia, 'ny', 'filer')], egen],
    [/SCOUT_STUDIO_ADRESS saknas/, lokalt, {}],
    [/SCOUT_STUDIO_ADRESS saknas/, molnet, { SCOUT_PRIVAT_NYCKEL: NYCKEL }],
    // Filerna på den egna datorn och raderna i molnet, och tvärtom.
    [/^Databasen ligger inte på den egna datorn/, lokalt, moln],
    [/^Databasen ligger inte på den egna datorn/, lokalt, { SCOUT_STUDIO_ADRESS: adress('localhost.example') }],
    [/^Databasen ligger på den egna datorn/, ['paketet', '--vard', '127.0.0.1', '--databas', 'prov'], { ...moln, ...egen }],
    [/^Databasen ligger på den egna datorn/, ['paketet', '--vard', 'LOCALHOST', '--databas', 'prov'], { ...moln, SCOUT_STUDIO_ADRESS: adress('LOCALHOST') }],
    [/^Värden i SCOUT_STUDIO_ADRESS är en annan/, ['paketet', '--vard', 'annan.example', '--databas', 'prov'], moln],
    [/^Databasen i SCOUT_STUDIO_ADRESS är en annan/, ['paketet', '--vard', 'databas.example', '--databas', 'Prov'], moln],
    [/sslmode=verify-full/, molnet, { ...moln, SCOUT_STUDIO_ADRESS: adress('databas.example', 'studio', 'require') }],
    [/ska ha rollen studio/, molnet, { ...moln, SCOUT_STUDIO_ADRESS: adress('databas.example', 'migrator') }],
    [/ska ha rollen studio/, lokalt, { SCOUT_STUDIO_ADRESS: adress('localhost', 'dealerworker') }],
    [/SCOUT_PRIVAT_NYCKEL saknas/, molnet, { ...moln, SCOUT_PRIVAT_NYCKEL: ' ' }],
    [/^Miljön har en variabel som börjar med VERCEL_BLOB_/, molnet, { ...moln, NEXT_PUBLIC_VERCEL_BLOB_API_URL: 'https://annan.example' }],
  ];
  for (const [svar, argument, miljo] of fall) {
    assert.throws(() => lasVal(argument, miljo), (fel: Error) => fel.name === 'Stopp' && svar.test(fel.message) && !fel.message.includes(LOSENORD), String(svar));
  }
  assert.deepEqual(lasVal(lokalt, egen), { mapp: 'paketet', original: false, adress: egen.SCOUT_STUDIO_ADRESS, mal: null, filer: join(mapp, 'filer') });
  assert.deepEqual(lasVal([...molnet, '--original'], moln), {
    mapp: 'paketet', original: true, adress: moln.SCOUT_STUDIO_ADRESS, mal: { vard: 'databas.example', databas: 'prov' }, nyckel: NYCKEL,
  });

  // Databasen svarar själv på vilken den är och vem som är inloggad.
  const { som, admin } = await oppnaLagring(t);
  const namn = await databasensNamn(admin);
  await provaMalet(som('studio'), namn);
  await provaMalet(som('studio'), null);
  await assert.rejects(provaMalet(som('studio'), `${namn}_2`), { name: 'Stopp', message: /^Databasen svarar att den är en annan/ });
  for (const roll of ['migrator', 'dealerworker']) await assert.rejects(provaMalet(som(roll), namn), { kod: 'fel_roll' }, roll);

  // Hela kommandot: ingen databas svarar på port 1.
  const { NODE_ENV: _miljo, ...resten } = process.env;
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, '../lagg-i-lagret.ts'), ...lokalt], {
    encoding: 'utf8', timeout: 120_000, env: { ...resten, ...egen }, windowsHide: true,
  });
  assert.deepEqual([status, stdout], [2, '']);
  assert.match(stderr, /^Det gick inte att nå databasen: otillganglig/);
  assert.ok(!stderr.includes(LOSENORD) && !stderr.includes('postgresql://'));
  assert.deepEqual(readdirSync(mapp), []);
});
