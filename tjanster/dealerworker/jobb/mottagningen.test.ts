// Jobben som tar emot en färdig docka och personens bilder, som rollen dealerworker i PGlite med riktiga mappar på disken. Vad som
// är fel på en docka och vad som tvättas prövas i innehall/dockor/prov. Här är det raderna, filerna, personens ja och avbrotten.
// Dockan görs i kod, namnen är påhittade, och efter varje varv prövas att loggen varken har ett namn eller en sökväg.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { type BlobKlient, type Fil, filsokvag, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, type Jobbtyp, koa, type Koder } from '@scout/grund-jobb';
import { type Docksvar, HANDPROFILER } from '@scout/innehall-dockor/format';
import { lasDealrarUtanPerson, lasDockor, oppenBakning, sattDealerperson, skapaDealer, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { docka } from '@scout/innehall-dockor/prov/docka';
import { knytPerson, kravPerson, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { markDatabasen } from '../felkod.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { INGET_OFFENTLIGT, type Jobbfacit, jobbraden, laggInUnderlag, nyPerson } from '../prov/hjalp.ts';
import { grinden } from '../prov/hjalp-leverantor.ts';
import { JOBBKODER } from './index.ts';
import { laggInDealern, RIGG } from './startinnehall/dealern.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const A = { id: nyttId(701), namn: 'Provperson A' };
/** Den ena dockan visar personen, den andra ingen. */
const [MED, UTAN] = [nyttId(711), nyttId(712)];
const GLB = 'model/gltf-binary';
const skapadAv = ID.konton.scout;

/** En docka med personens namn i en nod, och en vars händer ligger mellan profilerna. */
const MED_NAMN = docka(undefined, (dok) => void dok.nodes.push({ name: 'Provperson_A_final' }));
const ANNAN_HAND = docka({ handrygg: 92, langd: 180 });

type Version = { version: number; lage: string; kalla: string; dator: string; telefon: string; profil: string };
type Filrad = { id: string; store: string; slag: string; person: string | null; path: string };

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-mottagning-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const iStudion = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);

  // Ett prov kan göra något innan en fråga ställs, och när en fil är sparad.
  const krokar = { foreFraga: async (_sql: string): Promise<void> => {}, efterFil: async (_path: string): Promise<void> => {} };
  const genom = ({ query }: Pick<Databaspool, 'query'>): Databaspool['query'] =>
    (async (sql: string, varden?: readonly unknown[]) => (await krokar.foreFraga(sql), query(sql, varden))) as Databaspool['query'];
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
  const klient: BlobKlient = {
    ...lokal,
    async put(...val) {
      const svar = await lokal.put(...val);
      await krokar.efterFil(val[0]);
      return svar;
    },
  };
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const omvarld: Omvarld = {
    db, mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider: TIDER, offentligt: INGET_OFFENTLIGT,
    privat: (cacheMapp) => skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp }),
  };

  /** En fil som studion har tagit emot, i det privata lagret. */
  const laggUpp = async (nr: number, slag: 'dockor' | 'personer', innehall: Uint8Array, contentType: string, personId: string | null): Promise<string> => {
    const [id, sha256] = [nyttId(nr), createHash('sha256').update(innehall).digest('hex')];
    const fil: Fil = { id, slag, store: 'blob', path: filsokvag(slag, id, sha256, contentType), sha256, bytes: innehall.byteLength, contentType, personId };
    await lokal.put(fil.path, Buffer.from(innehall), { access: 'private', contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
    await transaktion(admin, (tx) => registreraFil(tx, fil));
    return id;
  };

  await nyPerson(studio, A.id, A.namn);
  const bevisFilId = await laggUpp(702, 'personer', Buffer.from('ett påhittat papper'), 'application/pdf', A.id);
  await iStudion(async (tx) => {
    await laggInDealern(tx);
    await lamnaSamtycke(tx, { personId: A.id, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId, kontoId: skapadAv, nu: new Date() });
    for (const id of [MED, UTAN]) await skapaDealer(tx, { id, namn: `Provdocka ${id.slice(-1)}`, slag: 'docka', person: null, agare: 'scout' });
    await knytPerson(tx, { dealerIds: [MED], personId: A.id, nu: new Date() }, sattDealerperson);
  });

  return {
    admin, studio, db, krokar, iStudion, laggUpp,
    /** Köar jobbet som studion gör, med personens bevis när det gäller henne. */
    koa: (typ: Jobbtyp, mal: string, payload: Koder, medPerson: boolean): Promise<string> => iStudion(async (tx) => {
      const nu = new Date();
      const person = medPerson ? await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu }) : null;
      return (await koa(tx, { typ, payload, bestallning: null, mal, person, efter: null, skapadAv, nu })).jobb.id;
    }),
    /** Hämtar jobbet, vad det än väntar på, och kör ett försök som i slingan. Svaret är jobbets rad efteråt. */
    async varv(jobbId: string): Promise<Jobbfacit> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: Object.keys(JOBBKODER) as Jobbtyp[], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      assert.equal(await korForsok(omvarld, hamtat, JOBBKODER[hamtat.typ]!, new AbortController().signal), true);
      const allt = logg.join('\n');
      const { rows } = await admin.query<{ path: string }>('SELECT path FROM studio.assets');
      for (const hemligt of [A.namn, 'Provperson', 'Provdocka', ...rows.map(({ path }) => path)]) assert.ok(!allt.includes(hemligt), 'loggen bär ett namn eller en sökväg');
      return jobbraden(admin, jobbId);
    },
    async versioner(dealerId: string): Promise<Version[]> {
      return (await admin.query<Version>(
        `SELECT version, review AS lage, source_asset_id AS kalla, play_desktop_asset_id AS dator, play_mobile_asset_id AS telefon,
           hand_profile AS profil FROM studio.dealer_versions WHERE dealer_id = $1 ORDER BY version`, [dealerId])).rows;
    },
    /** Filerna som jobben har lagt till, utöver fixturens och de som provet själv la upp. */
    async nyaFiler(): Promise<Filrad[]> {
      return (await admin.query<Filrad>(
        `SELECT id, store, kind AS slag, person_id AS person, path FROM studio.assets WHERE id::text NOT LIKE '00000000-0000-4000-8000-%' AND id <> $1
         ORDER BY created_at, id`, [RIGG.filId])).rows;
    },
    underlag: async (): Promise<unknown[]> => (await admin.query('SELECT person_id AS person, kind AS slag, asset_id AS fil FROM studio.person_inputs')).rows,
    innehall: ({ path }: Filrad): Promise<Buffer> => readFile(join(filer, 'private', path)),
    taTillbakaJa: async (): Promise<void> => void (await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [A.id])),
  };
}

const svaret = ({ lage, framsteg }: Jobbfacit): unknown[] => [lage, framsteg];
const klar = (version: number, tal: Record<string, number> = {}): unknown[] => ['succeeded', { steg: 'klar', tal: { ...tal, version } }];
const nej = (steg: Docksvar, tal: Record<string, number> = {}): unknown[] => ['succeeded', { steg, tal }];

test('en docka av en person ger en version som väntar, privata filer med personens märke och inget namn i dem', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  assert.deepEqual((await lasDealrarUtanPerson(v.studio)).map(({ id }) => id).includes(MED), false, 'personen är knuten');
  const fil = await v.laggUpp(721, 'dockor', MED_NAMN, GLB, A.id);
  const jobbId = await v.koa('ta-emot-docka', `dealer/${MED}/fil/${fil}`, { dealer: MED, fil, handprofil: null }, true);
  assert.deepEqual(svaret(await v.varv(jobbId)), klar(1, { ogonMun: 0, namnBort: 1 }));

  const [version, ...fler] = await v.versioner(MED);
  assert.deepEqual([version?.version, version?.lage, version?.profil, fler], [1, 'pending', 'man', []]);
  assert.notEqual(version!.kalla, fil, 'källan är den tvättade filen');
  const nya = await v.nyaFiler();
  assert.deepEqual(new Set(nya.map(({ id }) => id)), new Set([version!.kalla, version!.dator, version!.telefon]));
  for (const en of nya) {
    assert.deepEqual([en.store, en.slag, en.person], ['blob', 'dockor', A.id]);
    assert.doesNotMatch((await v.innehall(en)).toString('latin1'), /provperson/i);
  }
  const listan = await lasDockor(v.studio);
  assert.deepEqual(listan.find(({ id }) => id === MED), { id: MED, namn: 'Provdocka 1', medPerson: true, version: 1, telefon: version!.telefon, fil: null });
  assert.deepEqual(listan.find(({ id }) => id === UTAN), { id: UTAN, namn: 'Provdocka 2', medPerson: false, version: null, telefon: null, fil: null });
});

test('utan handprofil sparas inget, och samma jobb med storleken ger versionen', async (t) => {
  const v = await varld(t);
  const fil = await v.laggUpp(722, 'dockor', ANNAN_HAND, GLB, null);
  const mal = `dealer/${UTAN}/fil/${fil}`;
  const forsta = await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: null }, false));
  assert.deepEqual(svaret(forsta), nej('handstorlek', { ogonMun: 0, narmast: HANDPROFILER.indexOf('prov70') }));
  assert.deepEqual([await v.versioner(UTAN), await v.nyaFiler()], [[], []]);
  const iListan = async () => (await lasDockor(v.studio)).find(({ id }) => id === UTAN);
  assert.equal((await iListan())?.fil, fil, 'listan hittar tillbaka till valet');

  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: 'kvinna' }, false))), klar(1, { ogonMun: 0, namnBort: 0 }));
  const [version] = await v.versioner(UTAN);
  assert.deepEqual([version?.kalla, version?.profil], [fil, 'kvinna'], 'utan person är källan filen som den kom');
  assert.equal((await iListan())?.fil, null);

  // Ett nej om filen är ett svar, aldrig ett fel som jobbet försöker igen med.
  const trasig = await v.laggUpp(723, 'dockor', MED_NAMN.subarray(0, 4_000), GLB, null);
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${trasig}`, { handprofil: null }, false))), nej('olaslig'));
  assert.equal((await v.versioner(UTAN)).length, 1);
});

test('ett avbrott efter en fil, ett vid avslutet och samma docka en gång till ger en version och inga dubbla filer', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const fil = await v.laggUpp(724, 'dockor', MED_NAMN, GLB, A.id);
  const mal = `dealer/${MED}/fil/${fil}`;
  const jobbId = await v.koa('ta-emot-docka', mal, { handprofil: null }, true);
  v.krokar.efterFil = async () => {
    throw new Error('anslutningen bröts');
  };
  const { lage, fel } = await v.varv(jobbId);
  assert.deepEqual([lage, fel, await v.versioner(MED)], ['queued', 'lagring', []]);
  assert.equal((await v.nyaFiler()).length, 1, 'raden finns före filen, så raderingen hittar den');

  // Nu är allt gjort, men jobbet får aldrig sitt avslut. Versionen ska inte ligga kvar utan det.
  v.krokar.efterFil = async () => {};
  v.krokar.foreFraga = async (sql) => {
    if (sql.includes('finished_at = $4')) throw new Error('anslutningen bröts');
  };
  assert.notEqual((await v.varv(jobbId)).lage, 'succeeded');
  assert.deepEqual(await v.versioner(MED), []);

  v.krokar.foreFraga = async () => {};
  assert.deepEqual(svaret(await v.varv(jobbId)), klar(1, { ogonMun: 0, namnBort: 1 }));
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: null }, true))), klar(1, { ogonMun: 0, namnBort: 1 }));
  // Den tvättade källan och en lätt fil: utan bilder är datorns och telefonens samma.
  assert.deepEqual([(await v.versioner(MED)).length, (await v.nyaFiler()).length], [1, 2]);
});

// Numret räknas ut när alla filer är sparade, precis före transaktionen som sparar versionen.
for (const [nar, filer] of [['efter den första filen', 1], ['när numret räknas ut', 2]] as const) {
  test(`ett ja som tas tillbaka ${nar} sparar ingen version`, async (t) => {
    grinden(t)(true);
    const v = await varld(t);
    const fil = await v.laggUpp(725, 'dockor', MED_NAMN, GLB, A.id);
    const jobbId = await v.koa('ta-emot-docka', `dealer/${MED}/fil/${fil}`, { handprofil: null }, true);
    if (filer === 1) v.krokar.efterFil = v.taTillbakaJa;
    else v.krokar.foreFraga = async (sql) => void (sql.includes('AS hogst') && (await v.taTillbakaJa()));
    const { lage, fel } = await v.varv(jobbId);
    assert.deepEqual([lage, fel, await v.versioner(MED), (await v.nyaFiler()).length], ['failed', 'samtycke', [], filer]);
  });
}

test('med stängd grind läser inget av jobben en persons fil, och stängs den mitt i sparas ingen fil till', async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  const kalla = await v.laggUpp(733, 'dockor', MED_NAMN, GLB, A.id);
  const gammal = await v.laggUpp(734, 'dockor', Buffer.from('en äldre lätt fil'), GLB, A.id);
  const farg = sharp({ create: { width: 8, height: 8, channels: 3, background: '#808080' } });
  const bild = await v.laggUpp(735, 'personer', await farg.png().toBuffer(), 'image/png', A.id);
  const rad = { hand_profile: 'man', hand_profile_version: 3, scene_height_mm: 1_700, footrest_mm: 12, profile_revision: 1, code_version: 'prov-1' };
  await v.iStudion((tx) => sparaDockversion(tx, { dealerId: MED, version: 1, riggId: RIGG.id, kalla, dator: gammal, telefon: gammal, kallhojdMm: 1_720, rad }));
  const jobben = {
    'ta-emot-docka': [`dealer/${MED}/fil/${kalla}`, { handprofil: null }], 'tvatta-bild': [`person/${A.id}/fil/${bild}`, { fil: bild }],
    'latta-varianter': [`dealer/${MED}/1`, { dealer: MED, version: 1 }],
  } as const;
  const kor = async (typ: keyof typeof jobben): Promise<Jobbfacit> => {
    const [mal, payload] = jobben[typ];
    return v.varv(await v.koa(typ, mal, payload, true));
  };
  const sparat = async (): Promise<number[]> => [(await v.versioner(MED)).length, (await v.nyaFiler()).length, (await v.underlag()).length];
  const alla = Object.keys(jobben) as (keyof typeof jobben)[];
  for (const typ of alla) {
    const { lage, fel } = await kor(typ);
    assert.deepEqual([lage, fel, await sparat()], ['failed', 'samtycke', [1, 0, 0]], typ);
  }

  oppna(true);
  v.krokar.efterFil = async () => oppna(false);
  const { lage, fel } = await kor('ta-emot-docka');
  assert.deepEqual([lage, fel, await sparat()], ['failed', 'samtycke', [1, 1, 0]], 'stängd efter den första filen');
  v.krokar.efterFil = async () => {};
  // Samma jobb med öppen grind. Annars hade nejen ovan kunnat bero på något annat.
  oppna(true);
  for (const typ of alla) assert.partialDeepStrictEqual(await kor(typ), { lage: 'succeeded', framsteg: { steg: 'klar' } }, typ);
});

test('en fil som inte bär precis jobbets person tas aldrig emot', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const hennes = await v.laggUpp(731, 'dockor', MED_NAMN, GLB, A.id);
  const ingens = await v.laggUpp(732, 'dockor', docka(), GLB, null);
  for (const [dealer, fil, medPerson] of [[UTAN, hennes, false], [MED, ingens, true]] as const) {
    const { lage, fel } = await v.varv(await v.koa('ta-emot-docka', `dealer/${dealer}/fil/${fil}`, { handprofil: null }, medPerson));
    assert.deepEqual([lage, fel, await v.versioner(dealer), await v.nyaFiler()], ['failed', 'underlag', [], []]);
  }
});

test('en bild blir rätt vänd, högst 4 096 punkter och utan plats och kamera, och en SVG nekas', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const bild = await sharp({ create: { width: 5_000, height: 50, channels: 3, background: '#808080' } })
    .withExif({ IFD0: { Make: 'Provkamera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '59/1 20/1 0/1' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const fore = await sharp(bild).metadata();
  assert.ok(fore.orientation === 6 && fore.exif?.includes('Provkamera'), 'bilden bär det som ska bort');

  const fil = await v.laggUpp(726, 'personer', bild, 'image/jpeg', A.id);
  const tvatta = async (id: string): Promise<unknown[]> => svaret(await v.varv(await v.koa('tvatta-bild', `person/${A.id}/fil/${id}`, { fil: id }, true)));
  for (let gang = 0; gang < 2; gang++) assert.deepEqual(await tvatta(fil), ['succeeded', { steg: 'klar', tal: {} }]);
  const [ny, ...fler] = await v.nyaFiler();
  assert.deepEqual([ny?.store, ny?.slag, ny?.person, fler], ['blob', 'personer', A.id, []]);
  assert.deepEqual(await v.underlag(), [{ person: A.id, slag: 'image', fil: ny!.id }]);
  const efter = await sharp(await v.innehall(ny!)).metadata();
  assert.deepEqual([efter.format, efter.width, efter.height], ['jpeg', 41, 4_096]);
  for (const falt of ['exif', 'orientation', 'xmp', 'iptc', 'icc'] as const) assert.equal(efter[falt], undefined, falt);

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><text>Provperson A</text></svg>');
  assert.deepEqual(await tvatta(await v.laggUpp(727, 'personer', svg, 'image/png', A.id)), nej('olaslig'));
  assert.deepEqual([(await v.underlag()).length, (await v.nyaFiler()).length], [1, 1]);
});

test('nya lätta filer ur samma källa ger en ny version, och en gång till samma', async (t) => {
  const v = await varld(t);
  const kalla = await v.laggUpp(728, 'dockor', docka(), GLB, null);
  const gammal = await v.laggUpp(729, 'dockor', Buffer.from('en äldre lätt fil'), GLB, null);
  const rad = { hand_profile: 'man', hand_profile_version: 3, scene_height_mm: 1_700, footrest_mm: 12, profile_revision: 1, code_version: 'prov-1' };
  await v.iStudion((tx) => sparaDockversion(tx, { dealerId: UTAN, version: 1, riggId: RIGG.id, kalla, dator: gammal, telefon: gammal, kallhojdMm: 1_720, rad }));
  const latta = async (version: number): Promise<unknown[]> =>
    svaret(await v.varv(await v.koa('latta-varianter', `dealer/${UTAN}/${version}`, { dealer: UTAN, version }, false)));
  assert.deepEqual(await latta(1), klar(2));
  const [forsta, andra] = await v.versioner(UTAN);
  assert.deepEqual([andra?.kalla, andra?.profil, andra?.lage], [kalla, 'man', 'pending']);
  assert.ok(forsta?.dator === gammal && andra?.dator !== gammal && andra?.telefon !== gammal, 'den sparade versionen är orörd');
  assert.deepEqual(await latta(2), klar(2));
  assert.equal((await v.versioner(UTAN)).length, 2);
});

test('nästa bakning är den högsta som ingen scen pekar på, och en ny när alla är låsta', async (t) => {
  const v = await varld(t);
  const { rows } = await v.admin.query<{ id: string }>("SELECT id FROM studio.dealers WHERE slug = 'dealer-1'");
  const dealerId = rows[0]!.id;
  const nasta = (): Promise<number> => transaktion(v.db, (tx) => oppenBakning(tx, { dealerId, version: 1 }));
  /** En rad till, lik den som finns, med det som skiljer. */
  const kopia = (tabell: string, vilken: string, skiljer: object) => v.admin.query(
    `INSERT INTO studio.${tabell} SELECT (jsonb_populate_record(r, $2::jsonb)).* FROM studio.${tabell} r WHERE r.dealer_id = $1 AND ${vilken}`,
    [dealerId, JSON.stringify(skiljer)]);
  assert.equal(await nasta(), 2, 'fixturens scener pekar på bakning 1');
  await kopia('motion_bakes', 'r.bake_version = 1', { bake_version: 2 });
  assert.equal(await nasta(), 2, 'bakningen som ingen scen pekar på fylls på');
  await kopia('scene_versions', 'r.version = 2', { version: 3, bake_version: 2 });
  assert.equal(await nasta(), 3);
  await assert.rejects(transaktion(v.db, (tx) => oppenBakning(tx, { dealerId, version: 9 })), { kod: 'saknas' });
});
