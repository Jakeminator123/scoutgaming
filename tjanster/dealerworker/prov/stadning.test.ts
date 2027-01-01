// Städningen som rollen dealerworker i PGlite, med den lokala filklienten och riktiga mappar. Tillstånden ligger i förfluten tid
// mot den riktiga klockan, för städningen läser databasens. Disken och alla rader i registret jämförs före och efter.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { type Databaspool, pagar, type Rad, transaktion } from '@scout/grund-databas';
import {
  begarRadering, bestallTillstand, type BlobKlient, type Fil, FilFel, type Filpost, filsokvag, lasTillstand, provaUppladdning, registreraFil, skapaPrivatLager,
  skapaPubliktLager, slutforUppladdning, type Tillstandsrad,
} from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { DYGN_MS, skapaStadning, type Stadning } from '../stadning.ts';
import { Jobbstopp, type Mappar, type Stadlager } from '../typer.ts';
import { begardaIgar, laggInUnderlag } from './hjalp.ts';

const TIMME = 3_600_000;
const KVART = 900_000;
const SKAPARE = ID.konton.scout;
const BILD = { slag: 'scener', contentType: 'image/webp' } as const;

type Uppladdad = { rad: Tillstandsrad; nu: Date };
type Rader = ReadonlyMap<string, Rad>;

const post = (innehall: string) => ({ sha256: createHash('sha256').update(innehall).digest('hex'), bytes: Buffer.byteLength(innehall) });
const utan = <T>(alla: readonly T[], tagna: readonly T[]): T[] => alla.filter((en) => !tagna.includes(en));

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-stadning-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const studio = som('studio');

  // Varje fråga från städningen går hit först. Ett prov kan räkna dem eller fälla en.
  let vidFraga: (sql: string) => void = () => {};
  const worker = som('dealerworker');
  const db: Databaspool = markDatabasen({
    query: async (sql, varden) => (vidFraga(sql), worker.query(sql, varden)),
    async connect() {
      const klient = await worker.connect();
      return { query: async (sql, varden) => (vidFraga(sql), klient.query(sql, varden)), release: (kasta) => klient.release(kasta) };
    },
    end: () => worker.end(),
  });

  // Båda lagren i en mapp, som i programmet. Ett prov kan göra något före och efter att filen tas.
  const filer = join(rot, 'filer');
  const lokal = skapaLokalKlient(filer);
  let fore: (path: string) => void = () => {};
  let efter: (path: string) => void = () => {};
  const klient: BlobKlient = { ...lokal, del: async (path, val) => (fore(path), await lokal.del(path, val), efter(path)) };
  const val = { klient: async () => klient, nyckel: () => 'lokal' };
  const privat = skapaPrivatLager({ ...val, cacheMapp: join(rot, 'cache') });
  const publikt = skapaPubliktLager(val);
  /** Varje anrop om att ta bort, i ordning. */
  const anrop: string[] = [];
  let sist: (path: string) => void = () => {};
  /** Varje fråga till den publika adressen. Ett prov kan låta den ge filen än, eller falla. */
  const fragade: string[] = [];
  let nekar: (path: string) => boolean = () => true;
  const bevakat = (lager: Stadlager['privat']): Stadlager['privat'] => ({
    async taBort(fil, avbryt) {
      assert.equal(pagar(db), false, 'lagret anropas aldrig inne i en transaktion');
      anrop.push(fil.path);
      await lager.taBort(fil, avbryt);
      sist(fil.path);
    },
  });
  const lager: Stadlager = {
    privat: bevakat(privat), publikt: bevakat(publikt),
    async adressenNekar(path) {
      assert.equal(pagar(db), false, 'adressen frågas aldrig inne i en transaktion');
      assert.ok(anrop.includes(path), 'adressen frågas först när filen är tagen');
      fragade.push(path);
      return nekar(path);
    },
  };

  const arbetsmapp = join(rot, 'arbete');
  let mappar: Mappar = await oppnaMappar(arbetsmapp);
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const klocka = { nu: new Date() };

  /** Lägger upp filen, men avslutar inte uppladdningen. Tillståndet gick ut för så länge sedan. Ett negativt tal gäller än. */
  const laggUpp = async (innehall: string, sedan: number): Promise<Uppladdad> => {
    const nu = new Date(Date.now() - KVART - sedan);
    const rad = await transaktion(studio, (tx) => bestallTillstand(tx, { ...BILD, ...post(innehall), personId: null, skapadAv: SKAPARE, nu }));
    await lokal.put(rad.path, Buffer.from(innehall), { access: 'private', nyckel: 'lokal', contentType: rad.contentType, abortSignal: AbortSignal.timeout(30_000) });
    return { rad, nu };
  };
  /** Slutanropet, som kom in i tid. */
  const slutfor = async ({ rad: { id: tillstandId }, nu }: Uppladdad): Promise<Fil> => {
    const prov = await provaUppladdning(privat, await lasTillstand(studio, { tillstandId, skapadAv: SKAPARE, nu }));
    return transaktion(studio, (tx) => slutforUppladdning(tx, { tillstandId, skapadAv: SKAPARE, prov, nu }));
  };
  const uppladdad = async (innehall: string, sedan: number): Promise<Fil> => slutfor(await laggUpp(innehall, sedan));
  /** En fil som arbetaren har gjort, utan tillstånd. */
  const bakad = async (innehall: string, store: Filpost['store'] = 'blob'): Promise<Fil> => {
    const id = randomUUID();
    const [slag, contentType] = store === 'public' ? (['dockor', 'model/gltf-binary'] as const) : ([BILD.slag, BILD.contentType] as const);
    const fil: Fil = { id, slag, store, contentType, personId: null, ...post(innehall), path: filsokvag(slag, id, post(innehall).sha256, contentType) };
    if (store === 'public') await publikt.spara(fil, Buffer.from(innehall));
    else await privat.spara({ ...post(innehall), store, path: fil.path, contentType }, Buffer.from(innehall));
    return transaktion(studio, (tx) => registreraFil(tx, fil));
  };
  const begar = (...lista: Fil[]): Promise<void> => begardaIgar(studio, lista.map(({ id }) => id));
  /** Som studion gör, just nu. */
  const begarNu = (...lista: Fil[]): Promise<void> => transaktion(studio, (tx) => begarRadering(tx, { ids: lista.map(({ id }) => id) }));

  return {
    admin, studio, klocka, logg, anrop, fragade, arbetsmapp, laggUpp, slutfor, uppladdad, bakad, begar, begarNu,
    vidFraga: (gor: typeof vidFraga) => void (vidFraga = gor),
    /** Vid filen: före och efter att den försvinner ur mappen, och när hela borttagningen är klar. */
    vidFil(gor: { fore?: typeof fore; efter?: typeof efter; sist?: typeof sist }) {
      [fore, efter, sist] = [gor.fore ?? (() => {}), gor.efter ?? (() => {}), gor.sist ?? (() => {})];
    },
    adressen: (gor: typeof nekar) => void (nekar = gor),
    /** Som en ny process: tidpunkten finns bara på disken. */
    stadning: (andrat: Partial<Parameters<typeof skapaStadning>[0]> = {}): Stadning =>
      skapaStadning({ db, mappar, lager, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => klocka.nu, ...andrat }),
    async startaOm(): Promise<void> {
      await mappar.slapp();
      mappar = await oppnaMappar(arbetsmapp);
    },
    async disken(): Promise<string[]> {
      const alla = await readdir(filer, { recursive: true, withFileTypes: true });
      return alla.filter((en) => en.isFile()).map((en) => en.name).sort();
    },
    async rader(): Promise<Rader> {
      const { rows } = await admin.query<Rad & { id: string }>('SELECT * FROM studio.assets ORDER BY id');
      return new Map(rows.map((rad) => [rad.id, rad]));
    },
    /** Loggens rader sedan sist, utan tiden. */
    loggen: () => logg.splice(0).map((rad) => {
      const { tid, ...resten } = JSON.parse(rad) as Record<string, unknown>;
      assert.equal(typeof tid, 'string');
      return resten;
    }),
  };
}

const namnet = ({ path }: { path: string }): string => path.slice(path.lastIndexOf('/') + 1);
const inget = new AbortController().signal;

/** Till slutet. Svaret är antalet steg. */
async function helaVagen(stadning: Stadning): Promise<number> {
  for (let steg = 1; steg < 50; steg += 1) if (!(await stadning.steg(inget))) return steg;
  return assert.fail('städningen blir aldrig klar');
}

/** Id:na på de rader som är nya eller ändrade. En rad stryks aldrig. */
function andrade(fore: Rader, efter: Rader): string[] {
  assert.ok([...fore.keys()].every((id) => efter.has(id)));
  return [...efter].filter(([id, rad]) => JSON.stringify(rad) !== JSON.stringify(fore.get(id))).map(([id]) => id);
}

test('bara det som är begärt och det som aldrig blev klart tas, ett dygn efter tillståndet eller begäran, och en fil per steg', async (t) => {
  const v = await varld(t);
  // Tas.
  const [utanTillstand, begard, publik] = [await v.bakad('begärd utan tillstånd'), await v.uppladdad('begärd 25', 25 * TIMME), await v.bakad('publik', 'public')];
  const foraldralos = await v.laggUpp('föräldralös 25', 25 * TIMME);
  // Ligger kvar. De två första är det ingen som pekar på, men ingen har heller begärt bort dem.
  await v.uppladdad('obegärd', 25 * TIMME);
  await v.bakad('obegärd och publik', 'public');
  const [galler, ung] = [await v.uppladdad('begärd, gäller', -KVART / 3), await v.uppladdad('begärd 23', 23 * TIMME)];
  // Ett jobb på en annan dator kan ha skrivit raden och lägga upp filen först nu. Sades den vara borta letade ingen efter den.
  const [nyss, nyssPublik] = [await v.bakad('begärd nyss utan tillstånd'), await v.bakad('begärd nyss och publik', 'public')];
  await v.laggUpp('föräldralös, gäller', -KVART / 3);
  await v.laggUpp('föräldralös 23', 23 * TIMME);
  await v.begar(utanTillstand, begard, publik, galler, ung);
  await v.begarNu(nyss, nyssPublik);
  // En fil i lagret som varken har rad eller tillstånd.
  const okand = await v.laggUpp('okänd', 25 * TIMME);
  await v.admin.query('DELETE FROM studio.upload_permits WHERE id = $1', [okand.rad.id]);

  const [disk, rader] = [await v.disken(), await v.rader()];
  assert.equal(disk.length, 13);
  const stadning = v.stadning();
  assert.equal(await stadning.steg(inget), true);
  assert.deepEqual([await v.disken(), andrade(rader, await v.rader())], [disk, []], 'listan rör inget');
  for (const kvar of [3, 2, 1, 0]) {
    assert.equal(await stadning.steg(inget), kvar > 0);
    assert.equal((await v.disken()).length, 9 + kvar);
  }

  const tagna = [utanTillstand, begard, publik, foraldralos.rad];
  assert.deepEqual(await v.disken(), utan(disk, tagna.map(namnet)));
  assert.deepEqual([...v.anrop].sort(), tagna.map(({ path }) => path).sort());
  const efter = await v.rader();
  assert.deepEqual(andrade(rader, efter).sort(), tagna.map(({ id }) => id).sort());
  for (const { id } of [utanTillstand, begard, publik]) assert.deepEqual({ ...efter.get(id), deleted_at: null }, rader.get(id), 'bara tiden då filen försvann är ny');
  for (const { id } of tagna) assert.ok(efter.get(id)?.deleted_at);
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 4 }]);
});

test('en fil i en låst scen ligger kvar, också när den har blivit underlag', async (t) => {
  const v = await varld(t);
  const [iScenen, granne] = [await v.uppladdad('i scenen', 25 * TIMME), await v.uppladdad('granne', 25 * TIMME)];
  // Scenens stillbild, som sedan också blir dockans original.
  await v.studio.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`,
    [ID.scener.scen1, JSON.stringify({ version: 3, still_asset_id: iScenen.id })]);
  const underlag = await v.studio.query(
    `INSERT INTO studio.dealer_versions SELECT (jsonb_populate_record(d, $1::jsonb)).* FROM studio.dealer_versions d WHERE d.version = 1 LIMIT 1`,
    [JSON.stringify({ version: 2, source_asset_id: iScenen.id })]);
  assert.equal(underlag.rowCount, 1);

  await assert.rejects(v.begarNu(iScenen), (fel) => fel instanceof FilFel && fel.kod === 'anvands');
  await v.begar(granne);
  const [disk, rader] = [await v.disken(), await v.rader()];
  await helaVagen(v.stadning());
  assert.deepEqual(await v.disken(), utan(disk, [namnet(granne)]));
  assert.deepEqual(andrade(rader, await v.rader()), [granne.id]);
});

test('en uppladdning som blir klar efter att listan lästes ligger kvar', async (t) => {
  const v = await varld(t);
  const sen = await v.laggUpp('sen', 25 * TIMME);
  const stadning = v.stadning();
  assert.equal(await stadning.steg(inget), true);
  await v.slutfor(sen);
  const [disk, rader] = [await v.disken(), await v.rader()];
  assert.equal(await stadning.steg(inget), false);
  assert.deepEqual([await v.disken(), andrade(rader, await v.rader()), v.anrop], [disk, [], []]);
  assert.equal(rader.get(sen.rad.id)?.delete_requested_at, null);
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 0 }]);
});

test('ett fel på en fil stoppar inte resten, loggen säger bara kod och antal, och nästa dygn tas filen', async (t) => {
  const v = await varld(t);
  const [forst, sist] = [await v.bakad('först'), await v.bakad('sist')];
  const svar1 = await v.bakad('svar 1');
  const svar = [svar1, (await v.laggUpp('svar 2', 25 * TIMME)).rad];
  const okant = await v.bakad('okänt');
  await v.begar(forst, svar1, okant, sist);
  const alla = [forst, sist, ...svar, okant];
  const [NAMN, MAPP] = ['Provfigur Ett', 'C:/hemlig-mapp'];
  const fall = (path: string): never => {
    throw new Error(`${NAMN} i ${MAPP}/${path}`);
  };
  v.vidFil({
    // Ett fel från leverantören blir ett FilFel i lagret. Ett som lagret självt släpper ut har ingen kod.
    fore: (path) => void (svar.some((en) => en.path === path) && fall(path)),
    sist: (path) => void (path === okant.path && fall(path)),
  });
  const disk = await v.disken();
  await helaVagen(v.stadning());
  assert.deepEqual(await v.disken(), utan(disk, [forst, sist, okant].map(namnet)));
  const efter = await v.rader();
  assert.deepEqual(alla.filter(({ id }) => efter.get(id)?.deleted_at).map(({ id }) => id), [forst.id, sist.id]);

  const text = v.logg.join('\n');
  for (const { id, path } of alla) for (const del of [id, path, namnet({ path })]) assert.ok(!text.includes(del));
  for (const del of [NAMN, MAPP, 'hemlig']) assert.ok(!text.includes(del));
  const [klar, ...fel] = v.loggen();
  assert.deepEqual(klar, { handelse: 'stadning_klar', antal: 2 });
  assert.deepEqual(fel.sort((a, b) => Number(b.antal) - Number(a.antal)), [
    { handelse: 'stadning_fel', kod: 'lagring', antal: 2 },
    { handelse: 'stadning_fel', kod: 'okant', antal: 1 },
  ]);

  v.vidFil({});
  v.klocka.nu = new Date(v.klocka.nu.getTime() + DYGN_MS);
  await helaVagen(v.stadning());
  assert.deepEqual(await v.disken(), []);
  const slut = await v.rader();
  assert.ok(alla.every(({ id }) => slut.get(id)?.deleted_at));
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 3 }]);
});

test('en publik fil markeras först när adressen nekar: ger den filen än, eller svarar den inte, står raden kvar till nästa dygn', async (t) => {
  const v = await varld(t);
  const [envis, tyst, granne] = [await v.bakad('envis', 'public'), await v.bakad('tyst', 'public'), await v.bakad('granne', 'public')];
  const privat = await v.bakad('privat');
  await v.begar(envis, tyst, granne, privat);
  const rader = await v.rader();
  v.adressen((path) => {
    if (path === tyst.path) throw new FilFel('lagring');
    return path !== envis.path;
  });
  await helaVagen(v.stadning());
  assert.deepEqual(await v.disken(), [], 'alla fyra är borta ur lagren');
  assert.deepEqual(andrade(rader, await v.rader()).sort(), [granne.id, privat.id].sort());
  const publika = [envis, tyst, granne].map(({ path }) => path).sort();
  assert.deepEqual([...v.fragade].sort(), publika, 'en privat fil har ingen adress att fråga');
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 2 }, { handelse: 'stadning_fel', kod: 'lagring', antal: 1 }]);

  v.adressen(() => true);
  v.klocka.nu = new Date(v.klocka.nu.getTime() + DYGN_MS);
  await helaVagen(v.stadning());
  assert.ok([...(await v.rader()).values()].filter(({ id }) => rader.get(id as string)?.delete_requested_at).every((rad) => rad.deleted_at));
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 2 }]);
});

test('det städas en gång per dygn, också efter en omstart', async (t) => {
  const v = await varld(t);
  const borjan = v.klocka.nu.getTime();
  let fragor = 0;
  v.vidFraga(() => void (fragor += 1));
  const stadning = v.stadning();
  await v.begar(await v.bakad('första dygnet'));
  assert.equal(await helaVagen(stadning), 2);
  await v.begar(await v.bakad('samma dygn'));

  const efterForsta = fragor;
  for (const ms of [0, DYGN_MS - 1]) {
    v.klocka.nu = new Date(borjan + ms);
    assert.equal(await stadning.steg(inget), false);
    await v.startaOm();
    assert.equal(await v.stadning().steg(inget), false);
  }
  assert.equal(fragor, efterForsta, 'mellan städningarna frågas databasen inte');
  assert.equal((await v.disken()).length, 1);

  v.klocka.nu = new Date(borjan + DYGN_MS);
  assert.equal(await helaVagen(v.stadning()), 2);
  assert.deepEqual(await v.disken(), []);
  // Klockan ställs tillbaka en vecka. Då ligger tidpunkten i framtiden, och ingen väntar på den.
  await v.begar(await v.bakad('klockan ställdes'));
  v.klocka.nu = new Date(borjan - 7 * DYGN_MS);
  assert.equal(await helaVagen(v.stadning()), 2);
  assert.deepEqual(await v.disken(), []);
});

test('svarar inte databasen är dygnet inte förbrukat, och går tidpunkten inte att spara tas inget', async (t) => {
  const v = await varld(t);
  await v.begar(await v.bakad('fil'));
  const stadning = v.stadning();
  for (const nr of [1, 2, 3]) {
    let fragor = 0;
    v.vidFraga(() => {
      fragor += 1;
      if (fragor === nr) throw new Error('databasen svarar inte');
    });
    await assert.rejects(stadning.steg(inget), { message: 'databasen svarar inte' }, `fråga ${nr}`);
    assert.equal(fragor, nr);
    assert.equal(existsSync(join(v.arbetsmapp, 'stadad')), false);
  }
  v.vidFraga(() => {});
  assert.deepEqual(v.loggen(), []);

  const utanDisk = v.stadning({ mappar: { senastStadat: async () => null, sparaStadat: () => Promise.reject(new Jobbstopp('lagring', { omtag: true })) } });
  for (const ms of [0, DYGN_MS - 1]) {
    v.klocka.nu = new Date(v.klocka.nu.getTime() + ms);
    assert.equal(await utanDisk.steg(inget), false);
  }
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_fel', kod: 'lagring', antal: 1 }], 'en gång på ett dygn');
  assert.deepEqual([v.anrop, (await v.disken()).length], [[], 1]);

  assert.equal(await helaVagen(stadning), 2, 'samma städning, när databasen svarar igen');
  assert.deepEqual(await v.disken(), []);
});

test('ett stopp lämnar inget halvt: nästa städning tar resten', async (t) => {
  // Vid den sista av två filer, en föräldralös: innan steget börjar, mellan gravstenen och borttagningen, och på två ställen efter.
  for (const [nar, markerade, borta] of [['mellan', 1, 1], ['fore', 1, 1], ['efter', 1, 2], ['sist', 2, 2]] as const) {
    await t.test(nar, async (t) => {
      const v = await varld(t);
      const forst = await v.bakad('först');
      await v.begar(forst);
      const alla = [forst.id, (await v.laggUpp('sist', 25 * TIMME)).rad.id];
      const markerat = async (): Promise<number> => {
        const rader = await v.rader();
        return alla.filter((id) => rader.get(id)?.deleted_at).length;
      };
      const stopp = new AbortController();
      const stadning = v.stadning();
      await stadning.steg(stopp.signal);
      await stadning.steg(stopp.signal);
      const avbryt = (): void => stopp.abort(new Jobbstopp('stoppad'));
      if (nar === 'mellan') avbryt();
      else {
        v.vidFil({ [nar]: avbryt });
        await stadning.steg(stopp.signal);
      }
      assert.deepEqual([await markerat(), (await v.disken()).length], [markerade, 2 - borta]);
      assert.deepEqual(v.loggen(), nar === 'sist' ? [{ handelse: 'stadning_klar', antal: 2 }] : [], 'ett stopp är inget fel');

      v.vidFil({});
      v.klocka.nu = new Date(v.klocka.nu.getTime() + DYGN_MS);
      await helaVagen(v.stadning());
      assert.deepEqual([await markerat(), await v.disken()], [2, []]);
      assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 2 - markerade }]);
    });
  }
});

test('faller databasen när filen är borta räknas felet, och nästa städning markerar raden', async (t) => {
  const v = await varld(t);
  const [fil, granne] = [await v.bakad('fil'), await v.bakad('granne')];
  await v.begar(fil, granne);
  let foll = false;
  v.vidFraga((sql) => {
    if (foll || !sql.includes('SET deleted_at')) return;
    foll = true;
    throw new Error('anslutningen bröts');
  });
  await helaVagen(v.stadning());
  assert.equal(foll, true);
  assert.deepEqual(await v.disken(), []);
  const markerade = async (): Promise<number> => [...(await v.rader()).values()].filter((rad) => rad.deleted_at).length;
  assert.equal(await markerade(), 1);
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 1 }, { handelse: 'stadning_fel', kod: 'otillganglig', antal: 1 }]);

  v.klocka.nu = new Date(v.klocka.nu.getTime() + DYGN_MS);
  await helaVagen(v.stadning());
  assert.equal(await markerade(), 2);
  assert.deepEqual(v.loggen(), [{ handelse: 'stadning_klar', antal: 1 }]);
});
