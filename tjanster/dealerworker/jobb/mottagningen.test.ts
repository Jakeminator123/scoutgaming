// Jobben som tar emot en färdig docka och personens bilder, som rollen dealerworker i PGlite med riktiga mappar på disken. Vad som
// är fel på en docka och vad som tvättas prövas i innehall/dockor/prov. Här är det raderna, filerna, personens ja och avbrotten.
// Dockan görs i kod, namnen är påhittade, och efter varje varv prövas att loggen varken har ett namn eller en sökväg.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { type BlobKlient, type Fil, filsokvag, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, type Jobbtyp, koa, type Koder } from '@scout/grund-jobb';
import { MATT } from '@scout/innehall-bord/matt';
import { bakmal } from '@scout/innehall-dockor/bakjobb';
import { DOCKDELAR, type Docksvar, HANDPROFILER } from '@scout/innehall-dockor/format';
import {
  godkannGranskad, laggTillBakad, lasDealrarUtanPerson, lasDockkalla, lasDockor, lasGranskning, lasRorelselage, sattBock, sattDealerperson, skapaDealer,
  sparaDockversion, taEmotDockversion, underkannDockversion,
} from '@scout/innehall-dockor/lagring';
import { docka, type Dokument } from '@scout/innehall-dockor/prov/docka';
import { knytPerson, kravPerson, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { lasBakning } from '@scout/innehall-rigg/bakfil';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { sparfil } from '@scout/innehall-rorelser/paket/lagret';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { provpaket } from '@scout/prov-klick/provpaket';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { markDatabasen } from '../felkod.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { INGET_OFFENTLIGT, type Jobbfacit, jobbraden, laggInUnderlag, nyPerson } from '../prov/hjalp.ts';
import { grinden } from '../prov/hjalp-leverantor.ts';
import type { Jobbkod } from '../typer.ts';
import { JOBBKODER } from './index.ts';
import { LISTANS_FIL, PROVETS_RADER, rorelseId } from './provets-rorelser.ts';
import { oppnaSparkalla } from './sparkalla.ts';
import { laggInDealern, RIGG } from './startinnehall/dealern.ts';
import { laggInRader } from './startinnehall/dockan.ts';
import { SCHEMAT } from './startinnehall/dockscener.ts';
import { skapaTaEmotDocka } from './ta-emot-docka.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const A = { id: nyttId(701), namn: 'Provperson A' };
/** Den ena dockan visar personen, den andra ingen. */
const [MED, UTAN] = [nyttId(711), nyttId(712)];
const GLB = 'model/gltf-binary';
const skapadAv = ID.konton.scout;

/** En docka med personens namn i en nod och på en led. */
const MED_NAMN = docka(undefined, (dok) => {
  dok.nodes.push({ name: 'Provperson_A_final' });
  dok.nodes.find(({ name }: Dokument) => name === 'Spine1').name = 'Provperson_A_rygg';
});
const stelMun = (dok: Dokument): void => void (dok.meshes[0].extras.targetNames[0] = 'egenForm');
/** Bakningen tar några sekunder, och en docka med stel mun får ingen. De två används där den inte är det som prövas. */
const [STEL_MUN, STEL_HAND] = [docka(undefined, stelMun), docka({ handrygg: 92, langd: 180 }, stelMun)];

/** Spåren till provets filmer, som de ligger i det privata lagret. */
const SPAREN = provpaket().map(({ film, innehall }) => ({ fil: sparfil(KVITTO, film, innehall), innehall }));
const RADER = PROVETS_RADER.map((rad) => ({ rad, handbyte: null }));
/** Så många filer ger provet. Dockan själv ger en lätt, för utan bilder är datorns och telefonens samma, och en tvättad källa när den har en person. */
const PROVET = PROVETS_RADER.length;

type Version = { version: number; lage: string; kalla: string; dator: string; telefon: string; profil: string };
type Filrad = { id: string; store: string; slag: string; person: string | null; path: string };

async function varld(t: TestContext, { spar = SPAREN, rader = RADER }: { spar?: typeof SPAREN; rader?: typeof RADER } = {}) {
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
  const laggUpp = async (nr: number, slag: 'dockor' | 'personer' | 'rorelser', innehall: Uint8Array, contentType: string, personId: string | null): Promise<string> => {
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
  const laggInSpar = async (nya: typeof SPAREN): Promise<void> => {
    for (const { fil, innehall } of nya) {
      await lokal.put(fil.path, Buffer.from(innehall), { access: 'private', contentType: fil.contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
      await iStudion((tx) => registreraFil(tx, fil));
    }
  };
  const laggInRorelser = async (nya: typeof RADER): Promise<void> => void (nya.length > 0 && (await iStudion((tx) => laggInRader(tx, nya))));
  await laggInSpar(spar);
  await laggInRorelser(rader);
  const annans = [RIGG.filId, LISTANS_FIL, ...SPAREN.map(({ fil }) => fil.id)];

  return {
    admin, studio, db, krokar, iStudion, laggUpp, laggInSpar, laggInRorelser,
    /** Köar jobbet som studion gör, med personens bevis när det gäller henne. */
    koa: (typ: Jobbtyp, mal: string, payload: Koder, medPerson: boolean): Promise<string> => iStudion(async (tx) => {
      const nu = new Date();
      const person = medPerson ? await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu }) : null;
      return (await koa(tx, { typ, payload, bestallning: null, mal, person, efter: null, skapadAv, nu })).jobb.id;
    }),
    /** Hämtar jobbet, vad det än väntar på, och kör ett försök som i slingan. Svaret är jobbets rad efteråt. */
    async varv(jobbId: string, kod?: Jobbkod): Promise<Jobbfacit> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: Object.keys(JOBBKODER) as Jobbtyp[], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      assert.equal(await korForsok(omvarld, hamtat, kod ?? JOBBKODER[hamtat.typ]!, new AbortController().signal), true);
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
    /** De bakade rörelserna, i provets ordning: dockans version, bakningens nummer och filen. */
    async bakade(dealerId: string): Promise<{ version: number; bakning: number; fil: string }[]> {
      return (await admin.query<{ version: number; bakning: number; fil: string }>(
        `SELECT dealer_version AS version, bake_version AS bakning, asset_id AS fil FROM studio.motion_bakes WHERE dealer_id = $1 AND motion_version = 1
         ORDER BY dealer_version, bake_version, array_position($2::uuid[], motion_id)`, [dealerId, PROVETS_RADER.map(rorelseId)])).rows;
    },
    /** Filerna som jobben har lagt till, utöver fixturens, paketets och de som provet själv la upp. */
    async nyaFiler(): Promise<Filrad[]> {
      return (await admin.query<Filrad>(
        `SELECT id, store, kind AS slag, person_id AS person, path FROM studio.assets WHERE id::text NOT LIKE '00000000-0000-4000-8000-%' AND id <> ALL ($1::uuid[])
         ORDER BY created_at, id`, [annans])).rows;
    },
    underlag: async (): Promise<unknown[]> => (await admin.query('SELECT person_id AS person, kind AS slag, asset_id AS fil FROM studio.person_inputs')).rows,
    innehall: ({ path }: Filrad): Promise<Buffer> => readFile(join(filer, 'private', path)),
    taTillbakaJa: async (): Promise<void> => void (await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [A.id])),
  };
}

const svaret = ({ lage, framsteg }: Jobbfacit): unknown[] => [lage, framsteg];
const klar = (version: number, tal: Record<string, number> = {}): unknown[] => ['succeeded', { steg: 'klar', tal: { ...tal, version } }];
const nej = (steg: Docksvar, tal: Record<string, number> = {}): unknown[] => ['succeeded', { steg, tal }];

test('en docka av en person ger en version som väntar med rörelseprovet bakat, privata filer med personens märke och inget namn i dem', async (t) => {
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
  const [dockor, bakade] = [nya.filter(({ slag }) => slag === 'dockor'), nya.filter(({ slag }) => slag === 'rorelser')];
  assert.deepEqual(new Set(dockor.map(({ id }) => id)), new Set([version!.kalla, version!.dator, version!.telefon]));
  assert.deepEqual([dockor.length, bakade.length, nya.length], [2, PROVET, 2 + PROVET]);
  for (const en of nya) {
    assert.deepEqual([en.store, en.person], ['blob', A.id]);
    const innehall = await v.innehall(en);
    assert.doesNotMatch((en.slag === 'rorelser' ? gunzipSync(innehall) : innehall).toString('latin1'), /provperson/i);
  }

  // Provet går att spela: en fil per rörelse, i ordning, bakad på den här dockan.
  const provet = await v.bakade(MED);
  assert.deepEqual(provet.map((rad) => [rad.version, rad.bakning]), PROVETS_RADER.map(() => [1, 1]));
  const kallan = createHash('sha256').update(await v.innehall(dockor.find(({ id }) => id === version!.kalla)!)).digest('hex');
  for (const [nr, { fil: id }] of provet.entries()) {
    const { huvud } = await lasBakning(await v.innehall(bakade.find((en) => en.id === id)!));
    const { handling, fran, till, rutor } = PROVETS_RADER[nr]!;
    assert.deepEqual([huvud.handling, huvud.fran, huvud.till, huvud.tider.at(-1), huvud.lage], [handling, fran, till, rutor - 1, 'person']);
    assert.equal(huvud.docka, kallan);
  }
  const granskningen = await lasGranskning(v.studio, MED);
  assert.deepEqual([granskningen?.version, granskningen?.lage, granskningen?.rorelser?.map((en) => en.fil)], [1, 'vantar', provet.map((en) => en.fil)]);
  const listan = await lasDockor(v.studio);
  assert.deepEqual(listan.find(({ id }) => id === MED), { id: MED, namn: 'Provdocka 1', medPerson: true, version: 1, lage: 'vantar', telefon: version!.telefon, fil: null });
  assert.deepEqual(listan.find(({ id }) => id === UTAN), { id: UTAN, namn: 'Provdocka 2', medPerson: false, version: null, lage: null, telefon: null, fil: null });
});

test('utan handprofil sparas inget, och samma jobb med storleken ger versionen', async (t) => {
  const v = await varld(t);
  const fil = await v.laggUpp(722, 'dockor', STEL_HAND, GLB, null);
  const mal = `dealer/${UTAN}/fil/${fil}`;
  const forsta = await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: null }, false));
  assert.deepEqual(svaret(forsta), nej('handstorlek', { ogonMun: 1, narmast: HANDPROFILER.indexOf('prov70') }));
  assert.deepEqual([await v.versioner(UTAN), await v.nyaFiler()], [[], []]);
  const iListan = async () => (await lasDockor(v.studio)).find(({ id }) => id === UTAN);
  assert.equal((await iListan())?.fil, fil, 'listan hittar tillbaka till valet');

  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: 'kvinna' }, false))), klar(1, { ogonMun: 1, namnBort: 0 }));
  const [version] = await v.versioner(UTAN);
  assert.deepEqual([version?.kalla, version?.profil], [fil, 'kvinna'], 'utan person är källan filen som den kom');
  assert.equal((await iListan())?.fil, null);

  // Ett nej om filen är ett svar, aldrig ett fel som jobbet försöker igen med.
  const trasig = await v.laggUpp(723, 'dockor', MED_NAMN.subarray(0, 4_000), GLB, null);
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${trasig}`, { handprofil: null }, false))), nej('olaslig'));
  assert.equal((await v.versioner(UTAN)).length, 1);
});

test('ett avbrott mitt bland filerna, ett vid avslutet och samma docka en gång till ger en version, ett prov och inga dubbla filer', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const fil = await v.laggUpp(724, 'dockor', MED_NAMN, GLB, A.id);
  const mal = `dealer/${MED}/fil/${fil}`;
  const jobbId = await v.koa('ta-emot-docka', mal, { handprofil: null }, true);
  v.krokar.efterFil = async (path) => {
    if (path.startsWith('rorelser/')) throw new Error('anslutningen bröts');
  };
  const { lage, fel } = await v.varv(jobbId);
  assert.deepEqual([lage, fel, await v.versioner(MED)], ['queued', 'lagring', []]);
  const efterAvbrottet = await v.nyaFiler();
  assert.deepEqual(efterAvbrottet.map(({ slag, person }) => [slag, person]), [['dockor', A.id], ['dockor', A.id], ['rorelser', A.id]], 'raden finns före filen, så raderingen hittar den');

  // Nu är allt gjort, men jobbet får aldrig sitt avslut. Versionen ska inte ligga kvar utan det.
  v.krokar.efterFil = async () => {};
  v.krokar.foreFraga = async (sql) => {
    if (sql.includes('finished_at = $4')) throw new Error('anslutningen bröts');
  };
  assert.notEqual((await v.varv(jobbId)).lage, 'succeeded');
  assert.deepEqual([await v.versioner(MED), await v.bakade(MED)], [[], []]);

  v.krokar.foreFraga = async () => {};
  assert.deepEqual(svaret(await v.varv(jobbId)), klar(1, { ogonMun: 0, namnBort: 1 }));
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: null }, true))), klar(1, { ogonMun: 0, namnBort: 1 }));
  const sparat = async (): Promise<number[]> => [(await v.versioner(MED)).length, (await v.bakade(MED)).length, (await v.nyaFiler()).length];
  assert.deepEqual(await sparat(), [1, PROVET, 2 + PROVET]);

  // Godkänn inte går inte att ångra: samma docka får samma underkända version till svar, och inget nytt prov.
  await v.iStudion((tx) => underkannDockversion(tx, { dealerId: MED, version: 1, av: skapadAv }));
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', mal, { handprofil: null }, true))), klar(1, { ogonMun: 0, namnBort: 1 }));
  assert.deepEqual([await sparat(), (await v.versioner(MED))[0]!.lage], [[1, PROVET, 2 + PROVET], 'rejected']);
});

// Numret räknas ut när alla filer är sparade, precis före transaktionen som sparar versionen.
for (const [nar, filer] of [['efter den första filen', 1], ['när numret räknas ut', 2]] as const) {
  test(`ett ja som tas tillbaka ${nar} sparar ingen version`, async (t) => {
    grinden(t)(true);
    const v = await varld(t);
    const fil = await v.laggUpp(725, 'dockor', STEL_MUN, GLB, A.id);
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
  const kalla = await v.laggUpp(733, 'dockor', STEL_MUN, GLB, A.id);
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
  assert.deepEqual((await v.bakade(UTAN)).map(({ version, bakning }) => [version, bakning]), PROVETS_RADER.map(() => [2, 1]), 'den nya versionen har ett eget prov');
  assert.equal((await lasGranskning(v.studio, UTAN))?.rorelser?.length, PROVET);
  const [forsta, andra] = await v.versioner(UTAN);
  assert.deepEqual([andra?.kalla, andra?.profil, andra?.lage], [kalla, 'man', 'pending']);
  assert.ok(forsta?.dator === gammal && andra?.dator !== gammal && andra?.telefon !== gammal, 'den sparade versionen är orörd');
  assert.deepEqual(await latta(2), klar(2));
  assert.deepEqual([(await v.versioner(UTAN)).length, (await v.bakade(UTAN)).length, (await v.nyaFiler()).length], [2, PROVET, 1 + PROVET]);
});

// Var för sig: saknas båda på en gång märks det inte om det ena slutar prövas innan något sparas.
for (const saknas of ['rörelsernas rader', 'ett av rörelsernas spår'] as const) {
  test(`saknas ${saknas} sparas inget, och samma jobb går klart sedan`, async (t) => {
    const v = await varld(t, saknas === 'rörelsernas rader' ? { rader: [] } : { spar: SPAREN.slice(1) });
    const jobbet = async (nr: number, innehall: Uint8Array): Promise<string> => {
      const fil = await v.laggUpp(nr, 'dockor', innehall, GLB, null);
      return v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${fil}`, { handprofil: null }, false);
    };
    const jobbId = await jobbet(741, docka());
    const { lage, fel } = await v.varv(jobbId);
    assert.deepEqual([lage, fel, await v.versioner(UTAN), await v.nyaFiler()], ['queued', 'lagring', [], []]);
    // En docka som inte duger får sitt svar ändå, för provet läses först när dockan är godtagen.
    assert.deepEqual(svaret(await v.varv(await jobbet(742, docka().subarray(0, 4_000)))), nej('olaslig'));
    assert.deepEqual(svaret(await v.varv(await jobbet(743, docka({ handrygg: 92, langd: 180 })))), nej('handstorlek', { ogonMun: 0, narmast: HANDPROFILER.indexOf('prov70') }));
    await (saknas === 'rörelsernas rader' ? v.laggInRorelser(RADER) : v.laggInSpar(SPAREN.slice(0, 1)));
    assert.deepEqual(svaret(await v.varv(jobbId)), klar(1, { ogonMun: 0, namnBort: 0 }));
    assert.equal((await v.bakade(UTAN)).length, PROVET);
  });
}

test('saknas en enda av rörelserna sparas ingen version, och inte heller ett halvt prov', async (t) => {
  const v = await varld(t, { rader: RADER.slice(1) });
  const fil = await v.laggUpp(744, 'dockor', docka(), GLB, null);
  const jobbId = await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${fil}`, { handprofil: null }, false);
  const { lage, fel } = await v.varv(jobbId);
  assert.deepEqual([lage, fel, await v.versioner(UTAN), await v.bakade(UTAN)], ['queued', 'lagring', [], []]);
  await v.laggInRorelser(RADER);
  assert.deepEqual(svaret(await v.varv(jobbId)), klar(1, { ogonMun: 0, namnBort: 0 }));
  assert.equal((await v.nyaFiler()).length, 1 + PROVET, 'filerna från det första försöket används');
});

test('en docka vars mun inte rör sig får en version utan rörelseprov, också utan spår i lagret', async (t) => {
  const v = await varld(t, { rader: [], spar: [] });
  const fil = await v.laggUpp(745, 'dockor', STEL_MUN, GLB, null);
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${fil}`, { handprofil: null }, false))), klar(1, { ogonMun: 1, namnBort: 0 }));
  assert.deepEqual(svaret(await v.varv(await v.koa('latta-varianter', `dealer/${UTAN}/1`, { dealer: UTAN, version: 1 }, false))), klar(1));
  assert.deepEqual([await v.bakade(UTAN), (await v.nyaFiler()).map(({ slag }) => slag)], [[], ['dockor']]);
  assert.deepEqual([(await lasGranskning(v.studio, UTAN))?.version, (await lasGranskning(v.studio, UTAN))?.rorelser], [1, null]);
});

test('en docka vars mun inte rör sig går varken att bocka eller godkänna, inte heller när rörelserna är bakade', async (t) => {
  // Listan som baka-rorelser gör: provets fem och vilan på stället, som varje schema har. Den sista har inget spår i lagret.
  const pa = FORSTA_RADERNA.find(({ handling, fran, till }) => handling === 'vila' && fran.namn === 'A1' && till.namn === 'A1')!;
  const listan = [...RADER, { rad: pa, handbyte: null }];
  const v = await varld(t, { rader: listan });
  await v.iStudion((tx) => frysSchema(tx, {
    ...SCHEMAT, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER, rader: listan.map(({ rad }) => ({ rad, rorelse: { id: rorelseId(rad), version: 1 } })),
  }));
  const fil = await v.laggUpp(748, 'dockor', STEL_MUN, GLB, null);
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${fil}`, { handprofil: null }, false))), klar(1, { ogonMun: 1, namnBort: 0 }));
  const medgrind = (version: number) => ({ dealerId: UTAN, version, av: skapadAv, personfilerOppna: false, nu: new Date() });
  const nekas = async (version: number, vad: string): Promise<void> => {
    const svar = await lasGranskning(v.studio, UTAN);
    assert.deepEqual([svar?.version, svar?.lage, svar?.rorelser, svar?.bockar], [version, 'vantar', null, []], vad);
    for (const del of DOCKDELAR) await assert.rejects(v.iStudion((tx) => sattBock(tx, { ...medgrind(version), del })), { kod: 'inaktuell' }, `${vad}: ${del}`);
    await assert.rejects(v.iStudion((tx) => godkannGranskad(tx, medgrind(version))), { kod: 'inaktuell' }, vad);
  };
  const kanGoras = async (version: number) => (await lasRorelselage(v.studio, { dealerId: UTAN, version, lista: [] }))?.kanGoras;

  // Jobbet nekar direkt: inget nytt försök, och varken en fil eller en rad.
  const uppgift = { dealer: UTAN, version: 1, rorelser: [] };
  const { lage, fel } = await v.varv(await v.koa('baka-rorelser', bakmal(uppgift), uppgift, false));
  assert.deepEqual([lage, fel, await v.bakade(UTAN), (await v.nyaFiler()).map(({ slag }) => slag)], ['failed', 'underlag', [], ['dockor']]);
  assert.equal(await kanGoras(1), false);
  await nekas(1, 'utan rörelser');

  // Finns rörelserna ändå, som efter ett jobb ur en äldre kod, nekar servern själv. Det gäller också en ny version ur samma källa.
  const kallan = (await lasDockkalla(v.studio, { dealerId: UTAN, version: 1 }))!;
  const bakad = await v.laggUpp(749, 'rorelser', Buffer.from('en bakad rörelse'), 'application/gzip', null);
  const bakaAnda = (version: number): Promise<unknown> => transaktion(v.db, (tx) => laggTillBakad(tx, {
    dealerId: UTAN, version, rorelser: PROVETS_RADER.map((rad) => ({ id: rorelseId(rad), version: 1, filId: bakad, rad: kallan.rad })),
  }));
  await bakaAnda(1);
  await nekas(1, 'med rörelser');
  const { dator, telefon } = (await v.versioner(UTAN))[0]!;
  const nasta = await transaktion(v.db, (tx) => taEmotDockversion(tx, { dealerId: UTAN, ...kallan, dator, telefon, rad: { ...kallan.rad, code_version: 'prov-2' } }));
  assert.deepEqual(nasta, { version: 2, utfall: 'ny' });
  await bakaAnda(2);
  await nekas(2, 'en ny version ur samma källa');

  // En hel docka hos samma dealer går samma väg hela vägen fram.
  const hel = await v.laggUpp(750, 'dockor', docka(), GLB, null);
  assert.deepEqual(svaret(await v.varv(await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${hel}`, { handprofil: null }, false))), klar(3, { ogonMun: 0, namnBort: 0 }));
  assert.deepEqual([await kanGoras(2), await kanGoras(3)], [false, true]);
  for (const del of DOCKDELAR) assert.equal(await v.iStudion((tx) => sattBock(tx, { ...medgrind(3), del })), 'ny');
  assert.equal(await v.iStudion((tx) => godkannGranskad(tx, medgrind(3))), 'ny');
});

test('en docka som inte klarar en av provets rörelser nekas, och inget sparas', async (t) => {
  const v = await varld(t);
  // Fingrarna är så långa att handen går under filten, och den går inte att lyfta fri.
  const fil = await v.laggUpp(746, 'dockor', docka({ handrygg: 98, langd: 900 }), GLB, null);
  const jobbId = await v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${fil}`, { handprofil: 'man' }, false);
  assert.deepEqual(svaret(await v.varv(jobbId)), nej('ror-sig-inte'));
  assert.deepEqual([await v.versioner(UTAN), await v.nyaFiler()], [[], []]);
});

test('ett fel i ett av provets spår är inget nej om dockan: jobbet faller, och samma docka går klart sedan', async (t) => {
  const v = await varld(t);
  const fil = await v.laggUpp(747, 'dockor', docka(), GLB, null);
  // Paketet godtar en marker på bordet, men den går inte att baka.
  const marker = { slag: 'marker', antal: 1, c: [0, 0, -1] };
  const medMarker = skapaTaEmotDocka(async (val) => {
    const spar = await oppnaSparkalla(val);
    return async (rad, avbryt) => {
      const kallan = await spar(rad, avbryt);
      return { ...kallan, klipp: (film) => ({ ...kallan.klipp(film), frames: kallan.klipp(film).frames.map((ruta) => ({ ...ruta, bord: [marker] })) }) };
    };
  });
  const igen = (): Promise<string> => v.koa('ta-emot-docka', `dealer/${UTAN}/fil/${fil}`, { handprofil: null }, false);
  const { lage, fel, framsteg } = await v.varv(await igen(), medMarker);
  assert.deepEqual([lage, fel, framsteg, await v.versioner(UTAN), await v.nyaFiler()], ['failed', 'okant', null, [], []]);
  assert.deepEqual(svaret(await v.varv(await igen())), klar(1, { ogonMun: 0, namnBort: 0 }));
});
