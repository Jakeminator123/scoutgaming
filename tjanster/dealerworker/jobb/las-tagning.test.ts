// Jobbet las-tagning som rollen dealerworker i PGlite, med riktiga mappar på disken. Filmläsningen ges av provet, så här behövs
// ingen FFmpeg: den provas i prov/klick/startat/film. Personerna är påhittade, och filmen är några byte text.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type BlobKlient, filsokvag, registreraFil, skapaPrivatLager, type Slag } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, type Koder, koa } from '@scout/grund-jobb';
import { lasSnitt, lasStillbilder, lasTagning, lasTagningar, lasTagningForFilm, sparaSnitt, sparaTagning } from '@scout/innehall-filmklipp/lagring';
import type { Snitt } from '@scout/innehall-filmklipp/tagning';
import { type Tagningsjobb, tagningsmal } from '@scout/innehall-filmklipp/tagningsjobb';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import type { lasTagningsfilm, Tagningsfilm } from '../film/tagningen.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { borjaRaderingen, INGET_OFFENTLIGT, type Jobbfacit, jobbraden, laggInUnderlag } from '../prov/hjalp.ts';
import { grinden, nyPersonMedJa, nyttId } from '../prov/hjalp-leverantor.ts';
import { JOBBKODER } from './index.ts';
import { skapaLasTagning } from './las-tagning.ts';

/** Bokstaven gör att inget id är fixturens. */
const egetId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const [DEALER, ANNAN, MED_PERSON] = [egetId(701), egetId(702), egetId(703)];
const [FILM, FILM_2] = [egetId(711), egetId(712)];
const [PERSON, PERSON_2] = [nyttId(301), nyttId(302)];
const NAMN = 'Provperson A';
const av = ID.konton.scout;
const JOBB: Tagningsjobb = { dealer: DEALER, fil: FILM, kort: true, genererad: false, foljd: ['ab'.repeat(32)] };

const SNITT: Snitt = {
  form: 1,
  led: [{
    handling: 'ge-kort', plats: 4, hand: 1, kort: 1, riktning: null, forsta: 0, sista: 30, fran: { namn: 'A1', version: 'v1' }, till: { namn: 'A1', version: 'v1' },
    rorelse: null, knutar: [],
  }],
};
const LAST: Tagningsfilm = {
  fakta: { rutor: 90, bilderPerSekund: 30, bild: { bredd: 1280, hojd: 720 }, gront: { form: 1, kolumner: 1, rader: 1, farger: [0, 177, 64] } },
  snitt: SNITT,
  bilder: [0, 29, 30, 31, 89].map((ruta) => ({ ruta, webp: Buffer.from(`bild ${ruta}`) })),
};
type Lasning = typeof lasTagningsfilm;

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-tagning-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  await nyPersonMedJa({ admin, studio }, 301, NAMN, ['bygga-och-visa']);
  await nyPersonMedJa({ admin, studio }, 302, 'Provperson B', ['bygga-och-visa']);
  for (const [id, person] of [[DEALER, null], [ANNAN, null], [MED_PERSON, PERSON]] as const) {
    await admin.query("INSERT INTO studio.dealers (id, slug, label, kind, person_id) VALUES ($1, $2, 'Provdealer', 'film', $3)", [id, `prov-${id.slice(-3)}`, person]);
  }

  /** Ett prov kan fälla en fråga och titta i databasen just när en fil ska skrivas. */
  const krokar = { vidFraga: (_sql: string): void => {}, vidSkrivning: async (_path: string): Promise<void> => {} };
  const genom = ({ query }: Pick<Databaspool, 'query'>): Databaspool['query'] =>
    (async (sql: string, varden?: readonly unknown[]) => (krokar.vidFraga(sql), query(sql, varden))) as Databaspool['query'];
  const db = markDatabasen({
    query: genom(worker),
    async connect() {
      const klient = await worker.connect();
      return { query: genom(klient), release: (kasta) => klient.release(kasta) };
    },
    end: () => worker.end(),
  });
  const filer = join(rot, 'filer');
  const lokal = skapaLokalKlient(filer);
  const skrivna: string[] = [];
  const klient: BlobKlient = {
    ...lokal,
    async put(path, innehall, val) {
      await krokar.vidSkrivning(path);
      skrivna.push(path);
      return lokal.put(path, innehall, val);
    },
  };
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const omvarld: Omvarld = {
    db, mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider: TIDER, offentligt: INGET_OFFENTLIGT,
    privat: (cacheMapp) => skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp }),
  };
  const antal = async (fraga: string): Promise<number> => (await admin.query<{ antal: number }>(`SELECT count(*)::integer AS antal FROM ${fraga}`)).rows[0]!.antal;
  return {
    admin, studio, krokar, skrivna, som,
    pa: (path: string): boolean => existsSync(join(filer, 'private', path)),
    /** En uppladdad film i registret, och i det privata lagret om den inte är publik. */
    async film(id: string, val: { personId?: string; slag?: Slag; store?: 'blob' | 'public'; typ?: string; lagrad?: boolean } = {}): Promise<void> {
      const { personId = null, slag = 'filmklipp', store = 'blob', typ = 'video/mp4', lagrad = true } = val;
      const innehall = Buffer.from(`film ${id}`);
      const sha256 = createHash('sha256').update(innehall).digest('hex');
      const path = filsokvag(slag, id, sha256, typ);
      if (lagrad) await lokal.put(path, innehall, { access: 'private', contentType: typ, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
      await transaktion(admin, (tx) => registreraFil(tx, { id, slag, store, path, sha256, bytes: innehall.byteLength, contentType: typ, personId }));
    },
    /** Köar som studion gör, med dealerns bevis. */
    async koa(jobb: Tagningsjobb, payload: Koder = jobb): Promise<string> {
      const nu = new Date();
      return (await transaktion(studio, async (tx) => koa(tx, {
        typ: 'las-tagning', payload, bestallning: null, mal: tagningsmal(jobb), person: await dealerbevis(tx, { dealerId: jobb.dealer, andamal: 'bygga', nu }),
        efter: null, skapadAv: av, nu,
      }))).jobb.id;
    },
    /** Ett försök som i slingan. Loggen får aldrig bära ett namn eller en sökväg. */
    async varv(jobbId: string, lasning: Lasning = async () => LAST): Promise<Jobbfacit> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: ['las-tagning'], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      assert.equal(await korForsok(omvarld, hamtat, skapaLasTagning(lasning), new AbortController().signal), true);
      for (const hemligt of [NAMN, 'filmklipp/', rot]) assert.ok(!logg.join('\n').includes(hemligt), 'loggen bär ett namn eller en sökväg');
      return jobbraden(admin, jobbId);
    },
    async sparat(): Promise<{ tagningar: number; bilder: number; snitt: number; bildfiler: number }> {
      return {
        tagningar: await antal('studio.film_takes'), bilder: await antal('studio.film_take_stills'), snitt: await antal('studio.film_take_cuts'),
        bildfiler: await antal("studio.assets WHERE content_type = 'image/webp' AND kind = 'filmklipp'"),
      };
    },
  };
}
const utfall = ({ lage, forsok, fel }: Jobbfacit): unknown[] => [lage, forsok, fel];
const INGET = { tagningar: 0, bilder: 0, snitt: 0, bildfiler: 0 };
const ALLT = { tagningar: 1, bilder: 5, snitt: 1, bildfiler: 5 };
const ingen: Lasning = async () => assert.fail('filmen läses inte');

test('filmen blir en tagning med bilder och snitt, och bara studion och dealerworkern når den', async (t) => {
  const v = await varld(t);
  await v.film(FILM);
  const id = await v.koa(JOBB);
  const forsok = await v.varv(id, async (fil, val, { mapp, tid }) => {
    assert.equal(await readFile(fil, 'utf8'), `film ${FILM}`, 'filmen är hämtad');
    assert.ok(fil.startsWith(mapp), 'i jobbets mapp');
    assert.deepEqual([val, tid], [{ foljd: JOBB.foljd }, 1_800_000]);
    return LAST;
  });
  assert.deepEqual(utfall(forsok), ['succeeded', 1, null]);
  const [tagning] = await lasTagningar(v.studio, DEALER);
  assert.ok(tagning);
  const { id: tagningId, skapad: _, ...resten } = tagning;
  assert.deepEqual(resten, {
    ...LAST.fakta, dealerId: DEALER, bestallningId: null, original: FILM, bearbetad: null, borttagen: null,
    metod: 'docka-filmad', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', kort: 'syns',
  });
  const bilder = await lasStillbilder(v.studio, tagningId);
  assert.deepEqual(bilder.map(({ ruta }) => ruta), [0, 29, 30, 31, 89]);
  for (const path of v.skrivna) assert.ok(v.pa(path));
  assert.deepEqual(v.skrivna.map((path) => path.split('/')[1]), bilder.map(({ filId }) => filId), 'varje bild har sin fil');
  const sparat = await lasSnitt(v.studio, { tagningId });
  assert.deepEqual([sparat?.version, sparat?.snitt], [1, SNITT]);
  assert.deepEqual(await lasTagningForFilm(v.studio, FILM), { id: tagningId, dealerId: DEALER });
  assert.equal(await lasTagningForFilm(v.studio, FILM_2), null);

  for (const roll of ['webb', 'spelserver'] as const) {
    for (const tabell of ['film_takes', 'film_take_stills', 'film_take_cuts', 'assets']) {
      await assert.rejects(v.som(roll).query(`SELECT FROM studio.${tabell}`), { code: '42501' }, `${roll} ${tabell}`);
    }
  }
});

test('utan följd sparas tagningen utan snitt, en film som är gjord med AI sägs vara det, och många bilder sparas i omgångar', async (t) => {
  const v = await varld(t);
  await v.film(FILM, { typ: 'video/quicktime' });
  const id = await v.koa({ ...JOBB, kort: false, genererad: true, foljd: [] });
  // En bild mer än det som ryms i en sats.
  const bilder = Array.from({ length: 101 }, (_, ruta) => ({ ruta, webp: Buffer.from(`bild ${ruta}`) }));
  const utanSnitt: Tagningsfilm = { snitt: null, bilder, fakta: { ...LAST.fakta, rutor: 120, gront: null } };
  assert.equal((await v.varv(id, async () => utanSnitt)).lage, 'succeeded');
  assert.deepEqual(await v.sparat(), { tagningar: 1, bilder: 101, snitt: 0, bildfiler: 101 });
  const [tagning] = await lasTagningar(v.studio, DEALER);
  assert.deepEqual([tagning?.metod, tagning?.kvalitet, tagning?.kort, tagning?.gront], ['genererad-ankarbild', 'slutlig', 'syns-inte', null]);
});

test('körs jobbet om blir det samma tagning och inga nya filer', async (t) => {
  const v = await varld(t);
  await v.film(FILM);
  await v.varv(await v.koa(JOBB));
  const skrivna = v.skrivna.length;
  assert.deepEqual(utfall(await v.varv(await v.koa(JOBB), ingen)), ['succeeded', 1, null]);
  assert.deepEqual([await v.sparat(), v.skrivna.length], [ALLT, skrivna]);

  // Någon annan hinner spara samma film medan den läses. Då är snittet redan inne.
  await v.film(FILM_2);
  const { fakta, snitt } = LAST;
  const uppgift = { ...fakta, metod: 'docka-filmad', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', kort: 'syns' } as const;
  const svar = await v.varv(await v.koa({ ...JOBB, fil: FILM_2 }), async () => {
    await transaktion(v.som('dealerworker'), async (tx) => {
      const { id } = await sparaTagning(tx, { dealerId: DEALER, bestallningId: null, original: FILM_2, bearbetad: null, uppgift, av });
      await sparaSnitt(tx, { tagningId: id, version: 1, snitt: snitt!, av });
    });
    return LAST;
  });
  assert.deepEqual(utfall(svar), ['succeeded', 1, null]);
  const { tagningar, snitt: antalSnitt } = await v.sparat();
  assert.deepEqual([tagningar, antalSnitt], [2, 2]);
});

test('ett fel mitt i sparandet lämnar varken tagning, bilder eller snitt, och nästa försök använder samma filer', async (t) => {
  const v = await varld(t);
  await v.film(FILM);
  const id = await v.koa(JOBB);
  v.krokar.vidFraga = (sql) => {
    if (sql.includes('INSERT INTO studio.film_take_cuts')) throw new Error('anslutningen bröts');
  };
  assert.deepEqual(utfall(await v.varv(id)), ['queued', 1, 'databas']);
  assert.deepEqual(await v.sparat(), { ...INGET, bildfiler: 5 });
  v.krokar.vidFraga = () => {};
  assert.deepEqual(utfall(await v.varv(id)), ['succeeded', 2, null]);
  assert.deepEqual([await v.sparat(), v.skrivna.length], [ALLT, 5]);
});

test('en film av en person kräver öppen grind, och bilderna bär personen innan de laddas upp', async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  await v.film(FILM, { personId: PERSON });
  const jobb = { ...JOBB, dealer: MED_PERSON };
  assert.deepEqual(utfall(await v.varv(await v.koa(jobb), ingen)), ['failed', 1, 'samtycke'], 'stängd grind');
  assert.deepEqual(await v.sparat(), INGET);

  oppna(true);
  const agare: unknown[] = [];
  v.krokar.vidSkrivning = async (path) => {
    agare.push((await v.admin.query('SELECT person_id FROM studio.assets WHERE path = $1', [path])).rows[0]?.person_id);
  };
  assert.equal((await v.varv(await v.koa(jobb))).lage, 'succeeded');
  assert.deepEqual(agare, Array(5).fill(PERSON));
  assert.deepEqual((await lasTagningar(v.studio, MED_PERSON)).map(({ metod }) => metod), ['filmad-person']);
});

test('tas personens ja tillbaka medan filmen läses skrivs inte en enda bild', async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  oppna(true);
  await v.film(FILM, { personId: PERSON });
  const svar = await v.varv(await v.koa({ ...JOBB, dealer: MED_PERSON }), async () => {
    await v.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [PERSON]);
    return LAST;
  });
  assert.deepEqual([utfall(svar), await v.sparat(), v.skrivna], [['failed', 1, 'samtycke'], INGET, []]);
});

test('raderas personen medan bilderna laddas upp blir det ingen tagning, och raderingen hittar bilderna', async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  oppna(true);
  await v.film(FILM, { personId: PERSON });
  const id = await v.koa({ ...JOBB, dealer: MED_PERSON });
  v.krokar.vidSkrivning = async () => {
    if (v.skrivna.length === 4) await borjaRaderingen(v.studio, PERSON, NAMN);
  };
  const { lage } = await v.varv(id);
  assert.ok(lage === 'failed' || lage === 'cancelled', lage);
  assert.deepEqual(await v.sparat(), { ...INGET, bildfiler: 5 });
  const { rows } = await v.admin.query("SELECT FROM studio.person_files f JOIN studio.assets a ON a.id = f.asset_id WHERE f.person_id = $1 AND a.content_type = 'image/webp'", [PERSON]);
  assert.equal(rows.length, 5);
});

test('fel film ger ett besked, och inget sparas', async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  oppna(true);
  const nr = (slut: number): string => egetId(720 + slut);
  await v.film(nr(1), { slag: 'scener', typ: 'image/png' });
  await v.film(nr(2), { store: 'public' });
  await v.film(nr(3), { typ: 'image/png' });
  await v.film(nr(4), { lagrad: false });
  await v.film(nr(5), { personId: PERSON_2 });
  await v.film(nr(6));
  const fall: [vad: string, jobb: Tagningsjobb, fel: string, payload?: Koder][] = [
    ['okänd fil', { ...JOBB, fil: nr(0) }, 'underlag'], ['fel slag', { ...JOBB, fil: nr(1) }, 'underlag'], ['publik', { ...JOBB, fil: nr(2) }, 'underlag'],
    ['en bild', { ...JOBB, fil: nr(3) }, 'underlag'], ['borta ur lagret', { ...JOBB, fil: nr(4) }, 'underlag'],
    ['någon annans film', { ...JOBB, dealer: MED_PERSON, fil: nr(5) }, 'samtycke'], ['en persons film hos en dealer utan person', { ...JOBB, fil: nr(5) }, 'samtycke'],
    ['en film utan märke hos en dealer med person', { ...JOBB, dealer: MED_PERSON, fil: nr(6) }, 'samtycke'],
    ['trasig uppgift', { ...JOBB, fil: nr(6) }, 'underlag', { dealer: DEALER }],
  ];
  for (const [vad, jobb, fel, payload] of fall) {
    assert.deepEqual(utfall(await v.varv(await v.koa(jobb, payload ?? jobb), ingen)), ['failed', 1, fel], vad);
  }
  assert.deepEqual(await v.sparat(), INGET);

  // Filmen är redan en tagning hos en annan dealer.
  await v.film(FILM);
  await v.varv(await v.koa(JOBB));
  assert.deepEqual(utfall(await v.varv(await v.koa({ ...JOBB, dealer: ANNAN }), ingen)), ['failed', 1, 'underlag']);
  const { id } = (await lasTagningForFilm(v.studio, FILM))!;
  assert.equal(await lasTagning(v.studio, { id, dealerId: ANNAN }), null);
});

test('dealerworkern har koden i sin lista', () => {
  assert.equal(typeof JOBBKODER['las-tagning'], 'function');
});
