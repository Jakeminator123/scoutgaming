// Raderingen av en person, varv för varv, som rollen dealerworker i PGlite med riktiga mappar på disken. Vad som räknas som kvar
// prövas i innehall/personer, och registret i grund/filer. Här är det filerna, väntan och avbrotten. Efter varje varv prövas att
// loggen varken har ett namn eller en sökväg. Namnen är påhittade och kan inte vara någons.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import {
  bestallTillstand, type BlobKlient, type Fil, filsokvag, lasTillstand, provaUppladdning, registreraFil, skapaPrivatLager, skapaPubliktLager, type Slag,
  slutforUppladdning,
} from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, klart, livstecken, oppnaMapp, svaraTom } from '@scout/grund-jobb';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { oppnaMolnlagren } from '../lagren.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { borjaRaderingen, type Jobbfacit, jobbraden, koaJobb, laggInUnderlag, nyPerson, PROVTYP } from '../prov/hjalp.ts';
import { MOLNMILJO, pahittatMoln } from '../prov/pahittat-moln.ts';
import { Jobbstopp } from '../typer.ts';
import { JOBBKODER } from './index.ts';
import { LANGSTA_VANTAN, SENASTE_SANDNINGEN } from './radera-person.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const A = { id: nyttId(301), namn: 'Provperson A', original: 311, visning: 312 };
const B = { id: nyttId(302), namn: 'Provperson B', original: 321, visning: 322 };
const TYP: Partial<Record<Slag, string>> = { personer: 'image/jpeg', dockor: 'model/gltf-binary' };
const KVART = 900_000;
const ALDRIG = new AbortController().signal;
const kvar = (tal: Partial<Record<'filer' | 'tillstand' | 'kop' | 'jobb' | 'mappar', number>>): unknown =>
  ({ steg: 'vantar', tal: { filer: 0, tillstand: 0, kop: 0, jobb: 0, mappar: 0, ...tal } });
const post = (innehall: string) => ({ sha256: createHash('sha256').update(innehall).digest('hex'), bytes: Buffer.byteLength(innehall) });

/** Med molnet är lagren de som programmet öppnar i produktionen, och bara nätet är påhittat. Krokarna gäller då bara databasen. */
async function varld(t: TestContext, { iMolnet = false } = {}) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-radera-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  for (const { id, namn } of [A, B]) await nyPerson(studio, id, namn);

  // Ett prov kan fälla en fråga, ge databasen en annan klocka, göra något när en fil är borta och låta en adress svara än.
  const krokar = {
    vidFraga: (_sql: string): void => {},
    klocka: null as Date | null,
    efterFil: (_path: string): void => {},
    nekar: (_path: string): boolean => true,
  };
  const genom = ({ query }: Pick<Databaspool, 'query'>): Databaspool['query'] => (async (sql: string, varden?: readonly unknown[]) => {
    krokar.vidFraga(sql);
    const svar = await query(sql, varden);
    return krokar.klocka && sql.includes('clock_timestamp()') ? { ...svar, rows: [{ nu: krokar.klocka }] } : svar;
  }) as Databaspool['query'];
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
  const klient: BlobKlient = { ...lokal, del: async (path, val) => (await lokal.del(path, val), krokar.efterFil(path)) };
  const val = { klient: async () => klient, nyckel: () => 'lokal' };
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const adresser: string[] = [];
  const sokvagar: string[] = [];
  const molnet = pahittatMoln(join(rot, 'moln'));
  if (iMolnet) t.mock.method(globalThis, 'fetch', molnet.hamta);
  const lagren = iMolnet
    ? await oppnaMolnlagren({
        slag: 'molnet', privatNyckel: MOLNMILJO.DEALERWORKER_PRIVAT_NYCKEL, publikNyckel: MOLNMILJO.DEALERWORKER_PUBLIK_NYCKEL,
        publikVard: MOLNMILJO.DEALERWORKER_PUBLIK_VARD,
      }, join(rot, 'arbete'))
    : {
        privat: (cacheMapp: string) => skapaPrivatLager({ ...val, cacheMapp }),
        offentligt: { publikt: skapaPubliktLager(val), adressenNekar: async (path: string) => (adresser.push(path), krokar.nekar(path)) },
      };
  const omvarld: Omvarld = {
    db, mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider: TIDER,
    privat: lagren.privat, offentligt: lagren.offentligt,
  };

  const laggPa = async (path: string, innehall: string, contentType: string, access: 'private' | 'public'): Promise<void> => {
    sokvagar.push(path);
    if (iMolnet) return molnet.laggUpp(access === 'public' ? 'publikt' : 'privat', path, Buffer.from(innehall));
    await lokal.put(path, Buffer.from(innehall), { access, contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
  };
  /** En fil som en arbetare har gjort, utan tillstånd. */
  const nyFil = async (nr: number, slag: Slag, personId: string | null, store: 'blob' | 'public' = 'blob'): Promise<Fil> => {
    const [id, innehall, contentType] = [nyttId(nr), `fil ${nr}`, TYP[slag]!];
    const fil: Fil = { id, slag, store, personId, contentType, ...post(innehall), path: filsokvag(slag, id, post(innehall).sha256, contentType) };
    await laggPa(fil.path, innehall, contentType, store === 'public' ? 'public' : 'private');
    return transaktion(admin, (tx) => registreraFil(tx, fil));
  };
  return {
    admin, studio, db, krokar, adresser, molnet, offentligt: lagren.offentligt, nyFil,
    /** En dealer till personen, med ett privat original och en publik fil för visningen. */
    async nyDealer(p: typeof A): Promise<{ original: Fil; visning: Fil }> {
      const dealer = nyttId(p.original);
      await admin.query("INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, $2, 'Provdealer', $3)", [dealer, `dealer-${p.original}`, p.id]);
      const [original, visning] = [await nyFil(p.original, 'dockor', p.id), await nyFil(p.visning, 'dockor', null, 'public')];
      await admin.query(
        `INSERT INTO studio.dealer_versions SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.dealer_versions r
         WHERE r.version = 1 AND r.dealer_id = (SELECT id FROM studio.dealers WHERE slug = 'dealer-1')`,
        [JSON.stringify({ dealer_id: dealer, source_asset_id: original.id, play_desktop_asset_id: visning.id, play_mobile_asset_id: null })]);
      return { original, visning };
    },
    /** En uppladdad bild vars tillstånd gavs då. Utan slutanropet får den ingen rad i registret. */
    async laggUpp(innehall: string, da: Date, slutfor: boolean): Promise<{ id: string; path: string }> {
      const begaran = { slag: 'personer', contentType: TYP.personer!, personId: A.id, skapadAv: ID.konton.scout, nu: da, ...post(innehall) } as const;
      const { id, path } = await transaktion(studio, (tx) => bestallTillstand(tx, begaran));
      await laggPa(path, innehall, begaran.contentType, 'private');
      if (slutfor) {
        const krav = { tillstandId: id, skapadAv: begaran.skapadAv, nu: da };
        const prov = await provaUppladdning(omvarld.privat(join(rot, 'cache')), await lasTillstand(studio, krav));
        await transaktion(studio, (tx) => slutforUppladdning(tx, { ...krav, prov }));
      }
      return { id, path };
    },
    /** Filen läggs upp igen, som av ett jobb som hade skrivit raden men inte hunnit längre. */
    laggTillbaka: (fil: Fil): Promise<void> => laggPa(fil.path, `fil ${Number(fil.id.slice(-3))}`, fil.contentType, 'private'),
    pa: ({ path }: { path: string }): boolean => ['private', 'public'].some((access) => existsSync(join(filer, access, path))),
    async borta({ id }: { id: string }): Promise<boolean> {
      const { rows: [rad] } = await admin.query<{ borta: boolean }>('SELECT deleted_at IS NOT NULL AS borta FROM studio.assets WHERE id = $1', [id]);
      return rad?.borta ?? false;
    },
    async personen({ id }: typeof A): Promise<unknown> {
      return (await admin.query('SELECT label AS namn, status AS lage FROM studio.persons WHERE id = $1', [id])).rows[0];
    },
    /** Hämtar jobbet, vad det än väntar på, och kör ett försök som i slingan. Svaret är jobbets rad efteråt. */
    async varv(jobbId: string, stopp: AbortSignal = ALDRIG): Promise<Jobbfacit> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: ['radera-person'], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      assert.equal(await korForsok(omvarld, hamtat, JOBBKODER['radera-person']!, stopp), true);
      const allt = logg.join('\n');
      for (const hemligt of [A.namn, B.namn, ...sokvagar]) assert.ok(!allt.includes(hemligt), 'loggen bär ett namn eller en sökväg');
      return jobbraden(admin, jobbId);
    },
  };
}
const utfall = ({ lage, forsok, fel }: Jobbfacit): unknown[] => [lage, forsok, fel];
const RADERAD = { namn: 'Raderad person', lage: 'erased' };

test('personens privata och publika filer försvinner ur var sitt lager, och raden blir erased i samma varv', async (t) => {
  const v = await varld(t);
  const [mina, grannens] = [await v.nyDealer(A), await v.nyDealer(B)];
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  assert.deepEqual(utfall(await v.varv(jobbId)), ['succeeded', 1, null]);
  for (const fil of Object.values(mina)) assert.deepEqual([v.pa(fil), await v.borta(fil)], [false, true], fil.store);
  assert.deepEqual(v.adresser, [mina.visning.path], 'bara den publika filen har en adress att fråga');
  assert.deepEqual(await v.personen(A), RADERAD);
  for (const fil of Object.values(grannens)) assert.deepEqual([v.pa(fil), await v.borta(fil)], [true, false], 'grannens');
  assert.deepEqual(await v.personen(B), { namn: B.namn, lage: 'active' });
});

test('med molnets lager försvinner filerna ur var sitt lager med rätt nyckel, den publika adressen nekar och grannens filer är kvar', async (t) => {
  const v = await varld(t, { iMolnet: true });
  const [mina, grannens] = [await v.nyDealer(A), await v.nyDealer(B)];
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  assert.deepEqual(utfall(await v.varv(jobbId)), ['succeeded', 1, null]);
  const ligger = ({ original, visning }: typeof mina): boolean[] => [v.molnet.finns('privat', original.path), v.molnet.finns('publikt', visning.path)];
  assert.deepEqual([ligger(mina), await v.borta(mina.original), await v.borta(mina.visning)], [[false, false], true, true]);
  assert.deepEqual([ligger(grannens), await v.borta(grannens.original), await v.borta(grannens.visning)], [[true, true], false, false]);
  assert.deepEqual(await v.personen(A), RADERAD);

  const nycklar = ({ path }: Fil): unknown => new Set(v.molnet.anrop().filter((ett) => ett.path === path).map(({ nyckel }) => nyckel));
  assert.deepEqual(nycklar(mina.original), new Set(['privat']), 'den privata filen nås bara med det privata lagrets nyckel');
  assert.deepEqual(nycklar(mina.visning), new Set(['publikt', null]), 'den publika adressen frågas utan nyckel');
  for (const fil of Object.values(grannens)) assert.deepEqual(nycklar(fil), new Set(), 'grannens filer rörs aldrig');
  assert.deepEqual([await v.offentligt.adressenNekar(mina.visning.path), await v.offentligt.adressenNekar(grannens.visning.path)], [true, false]);
});

test('ett tillstånd väntas in tills ingen uppladdning kan komma efter, och ett utan rad får sedan en gravsten och tas', async (t) => {
  const v = await varld(t);
  const nu = new Date();
  const utgangen = await v.laggUpp('utgången', new Date(nu.getTime() - KVART - SENASTE_SANDNINGEN - 60_000), false);
  // Tillståndet gick ut nyss. En sändning som började före det kan bli klar än, och då låg filen kvar för gott.
  const nyss = await v.laggUpp('kommer sent', new Date(nu.getTime() - KVART - 1_000), false);
  const utanRad = await v.laggUpp('utan rad', nu, false);
  const medRad = await v.laggUpp('med rad', new Date(nu.getTime() - 60_000), true);
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);

  const fore = Date.now();
  const forsta = await v.varv(jobbId);
  assert.deepEqual([forsta.lage, forsta.forsok, forsta.framsteg], ['queued', 0, kvar({ filer: 1, tillstand: 3 })]);
  const langst = forsta.tidigast.getTime();
  assert.ok(langst >= fore + LANGSTA_VANTAN && langst <= Date.now() + LANGSTA_VANTAN, 'det är en timme kvar, så väntan är den längsta');
  assert.deepEqual([v.pa(utgangen), await v.borta(utgangen)], [false, true]);
  for (const fil of [nyss, utanRad, medRad]) assert.deepEqual([v.pa(fil), await v.borta(fil)], [true, false], 'filen kan läggas upp igen');

  // Fyra sekunder innan den första av de tre kan tas, på databasens klocka.
  v.krokar.klocka = new Date(nu.getTime() - 1_000 + SENASTE_SANDNINGEN - 4_000);
  const innan = Date.now();
  const tidigast = (await v.varv(jobbId)).tidigast.getTime();
  assert.ok(tidigast >= innan + 4_000 && tidigast <= Date.now() + 4_000, 'nästa varv kommer när filen kan tas');

  v.krokar.klocka = null;
  await v.admin.query("UPDATE studio.upload_permits SET created_at = created_at - interval '2 hours', expires_at = expires_at - interval '2 hours'");
  assert.equal((await v.varv(jobbId)).lage, 'succeeded');
  for (const fil of [nyss, utanRad, medRad]) assert.deepEqual([v.pa(fil), await v.borta(fil)], [false, true]);
  assert.deepEqual(await v.personen(A), RADERAD);
});

test('ett jobb som pågår och en öppen mapp väntas in, och antalen står i framsteget', async (t) => {
  const v = await varld(t);
  const { original, visning } = await v.nyDealer(A);
  await koaJobb(v.studio, A.original);
  const bygget = await hamta(v.db, { typer: [PROVTYP], arbetare: 'dator-annan', nu: new Date() });
  assert.ok(bygget);
  await oppnaMapp(v.db, bygget, new Date());
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  const vantar = async (tal: Parameters<typeof kvar>[0]): Promise<void> => {
    const { lage, forsok, framsteg } = await v.varv(jobbId);
    assert.deepEqual([lage, forsok, framsteg], ['queued', 0, kvar(tal)]);
    assert.deepEqual(await v.personen(A), { namn: A.namn, lage: 'erasing' });
  };
  // Filerna är borta ur lagren, men räknas tills jobbet är slut: det kan lägga upp en fil vars rad redan är skriven.
  await vantar({ filer: 2, jobb: 1, mappar: 1 });
  assert.deepEqual([v.pa(original), v.pa(visning), await v.borta(original)], [false, false, false]);
  await v.laggTillbaka(original);
  assert.equal(await livstecken(v.db, bygget, { framsteg: null, nu: new Date() }), 'avbryt');
  await transaktion(v.db, (tx) => klart(tx, bygget, { lage: 'avbrutet' }, new Date()));
  await vantar({ filer: 2, mappar: 1 });
  assert.equal(v.pa(original), false, 'filen som jobbet lade upp efteråt är tagen igen');
  await svaraTom(v.db, { jobbId: bygget.id, arbetare: bygget.arbetare, nu: new Date() });
  assert.equal((await v.varv(jobbId)).lage, 'succeeded');
  for (const fil of [original, visning]) assert.deepEqual([v.pa(fil), await v.borta(fil)], [false, true]);
  assert.deepEqual(await v.personen(A), RADERAD);
});

test('ett avbrott mellan filen och raden, och ett efter tömningen, fortsätter i nästa försök och ger en radering', async (t) => {
  const v = await varld(t);
  const { original, visning } = await v.nyDealer(A);
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  const stopp = new AbortController();
  v.krokar.efterFil = () => stopp.abort(new Jobbstopp('stoppad'));
  const { lage, forsok } = await v.varv(jobbId, stopp.signal);
  assert.deepEqual([lage, forsok], ['queued', 0]);
  assert.deepEqual([v.pa(original), await v.borta(original), v.pa(visning)], [false, false, true], 'filen är borta men inte raden');

  // Nu töms namnen, men jobbet får aldrig sitt avslut.
  v.krokar.efterFil = () => {};
  v.krokar.vidFraga = (sql) => {
    if (sql.includes('finished_at = $4')) throw new Error('anslutningen bröts');
  };
  assert.notEqual((await v.varv(jobbId)).lage, 'succeeded');
  assert.deepEqual(await v.personen(A), RADERAD);
  v.krokar.vidFraga = () => {};
  assert.equal((await v.varv(jobbId)).lage, 'succeeded');
  for (const fil of [original, visning]) assert.deepEqual([v.pa(fil), await v.borta(fil)], [false, true]);
  assert.equal((await v.admin.query("SELECT FROM identity.journal WHERE action = 'person.erased'")).rows.length, 1);
});

test('en publik adress som ger filen än håller kvar jobbet, också när filen är borta ur lagret', async (t) => {
  const v = await varld(t);
  const { visning } = await v.nyDealer(A);
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  v.krokar.nekar = () => false;
  const { lage, forsok, framsteg } = await v.varv(jobbId);
  assert.deepEqual([lage, forsok, framsteg], ['queued', 0, kvar({ filer: 1 })]);
  assert.deepEqual([v.pa(visning), await v.borta(visning)], [false, false]);
  assert.deepEqual(await v.personen(A), { namn: A.namn, lage: 'erasing' });
  v.krokar.nekar = () => true;
  assert.equal((await v.varv(jobbId)).lage, 'succeeded');
  assert.deepEqual([v.adresser, await v.borta(visning)], [[visning.path, visning.path], true]);
});

test('ett fel som bär namnet och sökvägen blir en kod, och en fil som faller stoppar inte de andra', async (t) => {
  const v = await varld(t);
  const [forst, sedan] = [await v.nyFil(331, 'personer', A.id), await v.nyFil(332, 'personer', A.id)];
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  const text = `${A.namn} ${forst.path}`;
  v.krokar.efterFil = (path) => {
    if (path === forst.path) throw new Error(text);
  };
  assert.deepEqual(utfall(await v.varv(jobbId)), ['queued', 1, 'lagring']);
  assert.deepEqual([await v.borta(forst), await v.borta(sedan)], [false, true]);

  v.krokar.efterFil = () => {};
  const falla = (kod: string, antal: number): void => {
    v.krokar.vidFraga = (sql) => {
      if (sql.includes('erase_person') && antal-- > 0) throw Object.assign(new Error(text), { code: kod });
    };
  };
  falla('23505', 1);
  assert.deepEqual(utfall(await v.varv(jobbId)), ['queued', 2, 'databas']);
  // Ett bolag till fick scenen, och två väntade på varandra. Då körs transaktionen om i samma försök.
  falla('40001', 2);
  assert.deepEqual(utfall(await v.varv(jobbId)), ['succeeded', 3, null]);
  assert.deepEqual(await v.personen(A), RADERAD);
});
