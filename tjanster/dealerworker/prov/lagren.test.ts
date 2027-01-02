// Molnets två lager genom det riktiga paketet, mot en påhittad leverantör på disken. Inget når nätet, och nycklarna är påhittade.
// Det som skyddas: en persons fil rör aldrig det publika lagret, och fel nyckel märks innan en enda fil tas bort.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import type { Las, Rad } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, publikAdress, type Slag } from '@scout/grund-filer';
import { oppnaLokalaLagren, oppnaMolnlagren, provaMotRegistret } from '../lagren.ts';
import { type Filval, Startfel } from '../miljo.ts';
import { FORVAXLAD, type Molnanrop, type Molnlager, MOLNMILJO, pahittatMoln, type PahittatMoln } from './pahittat-moln.ts';

type Molnval = Extract<Filval, { slag: 'molnet' }>;
const valUr = (miljo: typeof MOLNMILJO): Molnval => ({
  slag: 'molnet', privatNyckel: miljo.DEALERWORKER_PRIVAT_NYCKEL, publikNyckel: miljo.DEALERWORKER_PUBLIK_NYCKEL, publikVard: miljo.DEALERWORKER_PUBLIK_VARD,
});
const RATT = valUr(MOLNMILJO);
const PAKETET = 'vercel.com';
const PERSON = '00000000-0000-4000-8000-000000000120';
const PUBLIK = MOLNMILJO.DEALERWORKER_PUBLIK_VARD;
const PRIVAT = MOLNMILJO.DEALERWORKER_PRIVAT_VARD;

/** En fil med påhittat innehåll och en rad som i registret. */
function filen(nr: number, slag: Slag, store: 'blob' | 'public', personId: string | null = null): { fil: Fil & { store: typeof store }; innehall: Buffer } {
  const [id, innehall, contentType] = [`00000000-0000-4000-8000-000000000${nr}`, Buffer.from(`fil ${nr}`), slag === 'personer' ? 'image/jpeg' : 'model/gltf-binary'];
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  return { fil: { store, id, slag, personId, contentType, sha256, bytes: innehall.byteLength, path: filsokvag(slag, id, sha256, contentType) }, innehall };
}

type Hamta = typeof fetch;
type Varld = {
  moln: PahittatMoln;
  mapp: string;
  /** Svarar i stället för leverantören när svaret inte är undefined. */
  byt(svar: ((adress: URL, val: RequestInit) => ReturnType<Hamta> | undefined) | null): void;
  /** Alla filer i lagret, med sökvägar som i registret. */
  filer(lager: Molnlager): string[];
};

async function varld(t: TestContext, val?: Parameters<typeof pahittatMoln>[1]): Promise<Varld> {
  const rot = await realpath(await mkdtemp(join(tmpdir(), 'scout-lagren-')));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const moln = pahittatMoln(join(rot, 'moln'), val);
  let bytt: Parameters<Varld['byt']>[0] = null;
  t.mock.method(globalThis, 'fetch', ((adress, fraga = {}) => bytt?.(new URL(String(adress)), fraga) ?? moln.hamta(adress, fraga)) satisfies Hamta);
  return {
    moln,
    mapp: join(rot, 'arbete'),
    byt: (svar) => void (bytt = svar),
    filer(lager) {
      const plats = join(rot, 'moln', lager);
      if (!existsSync(plats)) return [];
      return readdirSync(plats, { recursive: true, encoding: 'utf8' }).filter((en) => statSync(join(plats, en)).isFile()).map((en) => en.replaceAll('\\', '/')).sort();
    },
  };
}

/** Starten nekas, och felet säger vilken variabel det gäller men inget om nyckeln, adressen, filen eller orsaken. */
async function nekas(oppnar: Promise<unknown>, namn: 'DEALERWORKER_PRIVAT_NYCKEL' | 'DEALERWORKER_PUBLIK_NYCKEL'): Promise<void> {
  await assert.rejects(oppnar, (fel) => {
    assert.ok(fel instanceof Startfel, inspect(fel));
    assert.equal(fel.kod, 'lagring');
    assert.match(fel.message, new RegExp(`\\b${namn}\\b`));
    assert.equal(fel.message.includes('DEALERWORKER_PRIVAT_NYCKEL'), namn === 'DEALERWORKER_PRIVAT_NYCKEL');
    assert.equal(fel.cause, undefined);
    assert.doesNotMatch(inspect(fel, { showHidden: true }), /hemligt|privatprov|publiktprov|vercel|rorelser\//i);
    return true;
  });
}

/** Fetch som aldrig svarar, och faller med signalens skäl. */
function hanger(signal: AbortSignal | null | undefined): Promise<never> {
  const { promise, reject } = Promise.withResolvers<never>();
  signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  return promise;
}

test('prövningen går genom ett lager i taget med rätt nyckel, och lämnar inget kvar', async (t) => {
  const { moln, mapp, filer } = await varld(t);
  const [privat, publik] = [filen(101, 'dockor', 'blob'), filen(102, 'dockor', 'public')];
  await moln.laggUpp('privat', privat.fil.path, privat.innehall);
  await moln.laggUpp('publikt', publik.fil.path, publik.innehall);
  await oppnaMolnlagren(RATT, mapp);

  const anrop = moln.anrop();
  const rad = (metod: string, vard: string, nyckel: Molnanrop['nyckel']): Omit<Molnanrop, 'path'> => ({ metod, vard, nyckel });
  assert.deepEqual(anrop.map(({ metod, vard, nyckel }) => rad(metod, vard, nyckel)), [
    // Sparad, läst av lagret, läst av prövningen, borttagen och läst som borta.
    rad('PUT', PAKETET, 'privat'), rad('GET', PRIVAT, 'privat'), rad('GET', PRIVAT, 'privat'), rad('POST', PAKETET, 'privat'), rad('GET', PAKETET, 'privat'),
    // Adressen frågas utan nyckel.
    rad('PUT', PAKETET, 'publikt'), rad('GET', PUBLIK, null), rad('POST', PAKETET, 'publikt'), rad('GET', PAKETET, 'publikt'),
  ]);
  const vagar = [...new Set(anrop.map(({ path }) => path))];
  assert.equal(vagar.length, 2, 'varje lager prövas med sin egen nya fil');
  for (const path of vagar) assert.match(path, /^rorelser\/[0-9a-f-]{36}\/[0-9a-f]{64}\.json$/);
  assert.deepEqual([filer('privat'), filer('publikt')], [[privat.fil.path], [publik.fil.path]]);
  assert.deepEqual(readdirSync(join(mapp, 'stadcache')), []);
});

test('förväxlade nycklar nekas innan något tas bort, hur leverantören än svarar på fel åtkomst', async (t) => {
  for (const felLager of ['nekar', 'svarar'] as const) {
    const { moln, mapp, filer } = await varld(t, { felLager });
    const [privat, publik] = [filen(111, 'personer', 'blob', PERSON), filen(112, 'dockor', 'public')];
    await moln.laggUpp('privat', privat.fil.path, privat.innehall);
    await moln.laggUpp('publikt', publik.fil.path, publik.innehall);
    const orort = (): void => assert.deepEqual([filer('privat'), filer('publikt')], [[privat.fil.path], [publik.fil.path]], felLager);

    await nekas(oppnaMolnlagren(valUr(FORVAXLAD), mapp), 'DEALERWORKER_PRIVAT_NYCKEL');
    orort();
    // Det privata är rätt, men den publika nyckeln hör till ett privat lager.
    const { publikNyckel, publikVard } = valUr(FORVAXLAD);
    await nekas(oppnaMolnlagren({ ...RATT, publikNyckel, publikVard }, mapp), 'DEALERWORKER_PUBLIK_NYCKEL');
    orort();
    for (const { path } of moln.anrop()) assert.ok(path !== privat.fil.path && path !== publik.fil.path, 'prövningen rör bara sina egna filer');
    t.mock.restoreAll();
  }
});

test('ett lager som hänger och en adress utan filen nekas, och prövningens fil tas bort ändå', async (t) => {
  const { mapp, filer, byt } = await varld(t);
  const inget = (): void => assert.deepEqual([filer('privat'), filer('publikt')], [[], []]);

  // Inget svarar, inte heller borttagningen: tiden för hela prövningen gäller.
  byt((_, { signal }) => hanger(signal));
  const start = performance.now();
  await nekas(oppnaMolnlagren(RATT, mapp, 400), 'DEALERWORKER_PRIVAT_NYCKEL');
  assert.ok(performance.now() - start < 10_000, 'prövningen väntade ut anropens egna gränser');

  // Filen är sparad när läsningen hänger.
  byt(({ host }, { signal }) => (host === PRIVAT ? hanger(signal) : undefined));
  await nekas(oppnaMolnlagren(RATT, mapp, 4_000), 'DEALERWORKER_PRIVAT_NYCKEL');
  inget();
  byt(({ host }, { signal }) => (host === PUBLIK ? hanger(signal) : undefined));
  await nekas(oppnaMolnlagren(RATT, mapp, 4_000), 'DEALERWORKER_PUBLIK_NYCKEL');
  inget();

  let fragor = 0;
  const borta = (antal: number) => ({ host }: URL) => (host === PUBLIK && (fragor += 1) <= antal ? Promise.resolve(new Response(null, { status: 404 })) : undefined);
  byt(borta(Infinity));
  await nekas(oppnaMolnlagren(RATT, mapp), 'DEALERWORKER_PUBLIK_NYCKEL');
  assert.equal(fragor, 5);
  inget();
  // En ny fil får dröja en stund.
  fragor = 0;
  byt(borta(1));
  await oppnaMolnlagren(RATT, mapp);
  assert.equal(fragor, 2);
  inget();
});

test('en persons fil som sparas, läses och tas bort når bara det privata lagret, med dess nyckel', async (t) => {
  const { moln, mapp, filer } = await varld(t);
  const { privat, offentligt, stada } = await oppnaMolnlagren(RATT, mapp);
  const [bild, granne, publik] = [filen(121, 'personer', 'blob', PERSON), filen(122, 'personer', 'blob', PERSON), filen(123, 'dockor', 'public')];
  // Samma sökväg i det publika lagret avslöjar ett anrop till fel lager.
  await moln.laggUpp('publikt', bild.fil.path, bild.innehall);
  await moln.laggUpp('privat', publik.fil.path, publik.innehall);
  let fore = moln.anrop().length;
  const sedan = (): Molnanrop[] => {
    const alla = moln.anrop();
    const nya = alla.slice(fore);
    fore = alla.length;
    return nya;
  };
  const baraMed = (nyckel: Molnlager, vardar: string[]): void => {
    const nya = sedan();
    assert.ok(nya.length > 0);
    for (const ett of nya) assert.ok(ett.nyckel === nyckel && vardar.includes(ett.vard), JSON.stringify(ett));
  };

  const lager = privat(join(mapp, 'hamtat'));
  await lager.spara(bild.fil, bild.innehall);
  await lager.spara(granne.fil, granne.innehall);
  assert.equal(await lager.provaMetadata(bild.fil), 200);
  await lager.provaInnehall(bild.fil);
  // Ett nytt försök har en egen mapp och hämtar filen igen.
  assert.deepEqual(await privat(join(mapp, 'hamtat-2')).medProvadFil(bild.fil, (fil) => fil.readFile()), bild.innehall);
  await lager.taBort(bild.fil);
  assert.deepEqual(filer('privat'), [publik.fil.path, granne.fil.path].sort());
  await stada.privat.taBort(granne.fil);
  baraMed('privat', [PAKETET, PRIVAT]);
  assert.deepEqual(filer('privat'), [publik.fil.path]);
  assert.deepEqual(filer('publikt'), [bild.fil.path]);

  // Städningen får ta bort i det publika lagret, men aldrig spara där.
  assert.deepEqual([Object.keys(stada).sort(), Object.keys(stada.publikt)], [['adressenNekar', 'privat', 'publikt'], ['taBort']]);
  for (const { publikt } of [offentligt, stada]) {
    await moln.laggUpp('publikt', publik.fil.path, publik.innehall);
    await publikt.taBort(publik.fil);
  }
  baraMed('publikt', [PAKETET]);
  assert.deepEqual([filer('privat'), filer('publikt')], [[publik.fil.path], [bild.fil.path]]);

  // Fel lager för raden nekas utan anrop.
  for (const fel of [() => offentligt.publikt.taBort(bild.fil), () => stada.publikt.taBort({ ...bild.fil, store: 'public' }), () => lager.taBort(publik.fil)]) {
    await assert.rejects(fel, FilFel);
  }
  assert.deepEqual(sedan(), []);
});

test('adressen nekar bara vid 404 och 410, och frågas som av vem som helst', async (t) => {
  const { mapp, byt } = await varld(t);
  const { offentligt, stada } = await oppnaMolnlagren(RATT, mapp);
  const { fil } = filen(131, 'dockor', 'public');
  const fragade: { adress: string; val: RequestInit }[] = [];
  let stangda = 0;
  const svarar = (gor: (val: RequestInit) => Promise<Response>): void => byt((adress, val) => (fragade.push({ adress: adress.href, val }), gor(val)));
  const kropp = (): ReadableStream => new ReadableStream({ cancel: () => void (stangda += 1) });

  for (const { adressenNekar } of [offentligt, stada]) {
    for (const [status, nekar] of [[404, true], [410, true], [200, false]] as const) {
      svarar(async () => new Response(kropp(), { status }));
      assert.equal(await adressenNekar(fil.path), nekar, String(status));
    }
    assert.equal(stangda, 3, 'kroppen ska stängas');
    stangda = 0;
    for (const status of [206, 302, 403, 429, 500, 503]) {
      svarar(async () => new Response(null, { status, ...(status === 302 && { headers: { location: 'https://annan.example.test/' } }) }));
      await assert.rejects(adressenNekar(fil.path), { name: 'FilFel', kod: 'lagring' }, String(status));
    }
    svarar(() => Promise.reject(new TypeError('fetch failed')));
    await assert.rejects(adressenNekar(fil.path), { name: 'FilFel', kod: 'lagring' });
    svarar(({ signal }) => hanger(signal));
    await assert.rejects(adressenNekar(fil.path, AbortSignal.timeout(20)), { name: 'FilFel', kod: 'lagring' });
  }
  assert.equal(fragade.length, 22);
  for (const { adress, val } of fragade) {
    assert.equal(adress, publikAdress(fil.path, PUBLIK));
    assert.equal(val.redirect, 'manual');
    assert.ok(val.signal, 'frågan har ingen tidsgräns');
    assert.deepEqual([val.headers, val.method ?? 'GET'], [undefined, 'GET']);
  }
  // En persons fil har ingen publik adress, och då frågas ingen.
  await assert.rejects(offentligt.adressenNekar(filen(132, 'personer', 'blob').fil.path), { name: 'FilFel', kod: 'lagring' });
  assert.equal(fragade.length, 22);

  // Lokalt är det filen i mappen som svarar, också för städningen.
  const lokala = await oppnaLokalaLagren(join(mapp, 'filer'), mapp);
  const { fil: lokal, innehall } = filen(133, 'dockor', 'blob');
  await lokala.privat(join(mapp, 'hamtat')).spara(lokal, innehall);
  for (const { adressenNekar } of [lokala.offentligt, lokala.stada]) assert.equal(await adressenNekar(lokal.path), false);
  await lokala.stada.privat.taBort(lokal);
  for (const { adressenNekar } of [lokala.offentligt, lokala.stada]) assert.equal(await adressenNekar(lokal.path), true);
});

/** Registret med de här raderna, nyast först. Det ger aldrig fler än det blir ombett om. */
const registret = (...filer: Fil[]): Las => ({
  async query<R extends Rad>(_: string, varden: readonly unknown[] = []) {
    const rows = filer.slice(0, Number(varden[0])).map(({ slag, contentType, personId, ...fil }) => ({ ...fil, kind: slag, content_type: contentType, person_id: personId }));
    return { rows: rows as Rad[] as R[], rowCount: rows.length, command: 'SELECT' };
  },
});

/** Lagren i molnet som de är efter prövningen, med filer i registret: finns, saknas, annan storlek i lagret, och en ogiltig post. */
async function motRegistret(t: TestContext) {
  const v = await varld(t);
  const { privat } = await oppnaMolnlagren(RATT, v.mapp);
  const fore = v.moln.anrop().length;
  const rad = (nr: number): ReturnType<typeof filen> => filen(nr, 'personer', 'blob', PERSON);
  return {
    ...v,
    saknas: (nr: number): Fil => rad(nr).fil,
    async finns(nr: number): Promise<Fil> {
      const { fil, innehall } = rad(nr);
      await v.moln.laggUpp('privat', fil.path, innehall);
      return fil;
    },
    async annanStorlek(nr: number): Promise<Fil> {
      const { fil } = rad(nr);
      await v.moln.laggUpp('privat', fil.path, Buffer.from('en halv'));
      return fil;
    },
    ogiltig: (nr: number): Fil => ({ ...rad(nr).fil, path: `prov/${nr}.jpg` }),
    prova: (db: Las, langst?: number) => provaMotRegistret(db, privat, v.mapp, langst),
    /** Sökvägarna som lagret har fått frågor om sedan prövningen i starten. Alla frågor bär den privata nyckeln och läser bara. */
    fragade(): string[] {
      return v.moln.anrop().slice(fore).map(({ metod, vard, nyckel, path }) => {
        assert.deepEqual([metod, vard, nyckel], ['GET', PAKETET, 'privat']);
        return path;
      });
    },
  };
}

test('registret: den första filen som finns visar att lagret är rätt, och ett tomt register prövar inget', async (t) => {
  const { saknas, finns, prova, fragade } = await motRegistret(t);
  assert.equal(await prova(registret()), 'tomt');
  assert.deepEqual(fragade(), []);

  const [borta, forsta, andra] = [saknas(201), await finns(202), await finns(203)];
  assert.equal(await prova(registret(borta, forsta, andra)), 'ratt');
  assert.deepEqual(fragade(), [borta.path, forsta.path], 'prövningen slutar vid den första som finns');
  // Många avbrutna uppladdningar i rad fäller inte ett rätt lager.
  assert.equal(await prova(registret(...Array.from({ length: 19 }, (_, nr) => saknas(210 + nr)), forsta)), 'ratt');
});

test('registret: tre filer som alla saknas nekar starten, och en eller två går inte att bekräfta', async (t) => {
  const { saknas, prova, fragade } = await motRegistret(t);
  const filer = [saknas(231), saknas(232), saknas(233)];
  assert.equal(await prova(registret(...filer.slice(0, 1))), 'obekraftat');
  assert.equal(await prova(registret(...filer.slice(0, 2))), 'obekraftat');
  const fore = fragade().length;
  await nekas(prova(registret(...filer)), 'DEALERWORKER_PRIVAT_NYCKEL');
  assert.deepEqual(fragade().slice(fore), filer.map(({ path }) => path));
});

test('registret: en ogiltig post hoppas över, och en fil med annan storlek eller typ ligger i rätt lager', async (t) => {
  const { saknas, finns, annanStorlek, ogiltig, prova, fragade, byt } = await motRegistret(t);
  const ogiltiga = [ogiltig(241), ogiltig(242), ogiltig(243)];
  const borta = [saknas(244), saknas(245), saknas(246)];
  assert.equal(await prova(registret(...ogiltiga)), 'obekraftat');
  assert.deepEqual(fragade(), [], 'en ogiltig post når aldrig leverantören');
  assert.equal(await prova(registret(...ogiltiga, ...borta.slice(0, 2))), 'obekraftat', 'en ogiltig post räknas inte som saknad');
  await nekas(prova(registret(...ogiltiga, ...borta)), 'DEALERWORKER_PRIVAT_NYCKEL');
  assert.equal(await prova(registret(...ogiltiga, await finns(247))), 'ratt');

  assert.equal(await prova(registret(...borta, await annanStorlek(248))), 'ratt');
  const { path, bytes } = saknas(249);
  byt(({ searchParams }) => (searchParams.get('url') === path
    ? Promise.resolve(Response.json({ url: `https://${PRIVAT}/${path}`, downloadUrl: '', pathname: path, size: bytes, contentType: 'image/png', uploadedAt: new Date(0), etag: 'prov' }))
    : undefined));
  assert.equal(await prova(registret(...borta, saknas(249))), 'ratt');
});

test('registret: ett lager som inte svarar nekar starten, och räknas aldrig som att filen saknas', async (t) => {
  const { saknas, finns, prova, byt } = await motRegistret(t);
  // Paketet gör annars om ett 503 i 15 sekunder.
  const forsok = process.env.VERCEL_BLOB_RETRIES;
  process.env.VERCEL_BLOB_RETRIES = '0';
  t.after(() => {
    if (forsok === undefined) delete process.env.VERCEL_BLOB_RETRIES;
    else process.env.VERCEL_BLOB_RETRIES = forsok;
  });
  const [borta, nere, ratt] = [saknas(251), saknas(252), await finns(253)];
  let fragor = 0;
  for (const [status, code] of [[503, 'service_unavailable'], [404, 'store_not_found']] as const) {
    byt(({ searchParams }) => {
      fragor += 1;
      return searchParams.get('url') === nere.path ? Promise.resolve(Response.json({ error: { code, message: 'privat text' } }, { status })) : undefined;
    });
    // En enda rad: hade den räknats som saknad hade starten gått vidare.
    await nekas(prova(registret(nere)), 'DEALERWORKER_PRIVAT_NYCKEL');
    fragor = 0;
    await nekas(prova(registret(borta, nere, ratt)), 'DEALERWORKER_PRIVAT_NYCKEL');
    assert.equal(fragor, 2, code);
  }
});

test('registret: prövningen har en övre tid, också när anropet inte lyssnar på avbrottet, och ett fel i databasen behåller sin kod', async (t) => {
  const { saknas, prova, byt } = await motRegistret(t);
  let signal: AbortSignal | null | undefined;
  byt((_, val) => {
    signal = val.signal;
    return new Promise<never>(() => {});
  });
  const start = performance.now();
  await nekas(prova(registret(saknas(261)), 200), 'DEALERWORKER_PRIVAT_NYCKEL');
  assert.ok(performance.now() - start < 10_000, 'prövningen väntade ut anropets egen gräns');
  assert.equal(signal?.aborted, true, 'anropet ska avbrytas när prövningen ger upp');

  const trasig: Las = { query: () => Promise.reject(Object.assign(new Error('privat text'), { code: '42P01' })) };
  await assert.rejects(prova(trasig), { name: 'Lagringsfel', kod: 'saknar_tabell' });
});
