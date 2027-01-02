// Jobbet bygg-docka, som rollen dealerworker i PGlite med riktiga mappar på disken och ett lokalt lager. Kedjan är påhittad: den lämnar
// en fil per steg utan Python och Blender, och den riktiga prövas av CI:s jobb pythonkedjan. Ytan och dockan görs i kod, namnen är
// påhittade, och efter varje varv prövas att varken loggen eller jobbets rad har ett namn eller en sökväg.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { transaktion, type Tx } from '@scout/grund-databas';
import { begarPersonensRadering, type BlobKlient, type Fil, filsokvag, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { type Framsteg, hamta, type Hamtat, type Jobbtyp, koa, type Koder } from '@scout/grund-jobb';
import { type Byggfilslag, BYGGSTEG, type Byggsteg } from '@scout/innehall-dockor/byggformat';
import { byggmal, type Byggsvar } from '@scout/innehall-dockor/byggjobb';
import { HANDPROFILER } from '@scout/innehall-dockor/format';
import { lasBygge, lasGranskning, raderaDealer, sattDealerperson, skapaDealer, sparaByggfil, stangBygge, startaBygge, valjByggfil } from '@scout/innehall-dockor/lagring';
import { docka, type Dokument } from '@scout/innehall-dockor/prov/docka';
import { knytPerson, kravPerson, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { sparfil } from '@scout/innehall-rorelser/paket/lagret';
import { provpaket } from '@scout/prov-klick/provpaket';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { markDatabasen } from '../felkod.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { begarAvbrottFor, borjaRaderingen, INGET_OFFENTLIGT, type Jobbfacit, jobbraden, laggInUnderlag, mapprader, nyPerson } from '../prov/hjalp.ts';
import { grinden } from '../prov/hjalp-leverantor.ts';
import type { Dockval } from '../python/kor.ts';
import { korProgram, Stegfel } from '../steg.ts';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import { type Byggkallor, skapaByggDocka } from './dockbygge.ts';
import { JOBBKODER } from './index.ts';
import { PROVETS_RADER } from './provets-rorelser.ts';
import { laggInDealern, RIGG } from './startinnehall/dealern.ts';
import { laggInRader } from './startinnehall/dockan.ts';
import { YTA } from './yta.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const A = { id: nyttId(701), namn: 'Provperson A' };
/** Den ena dockan visar personen, den andra ingen. */
const [MED, UTAN] = [nyttId(711), nyttId(712)];
const GLB = 'model/gltf-binary';
const skapadAv = ID.konton.scout;
const ALDRIG = new AbortController().signal;
const avtryck = (innehall: Uint8Array): string => createHash('sha256').update(innehall).digest('hex');

/** En yta som tjänsten lämnar den: en triangel med en liten bild, utan leder. */
async function yta({ bild = true }: { bild?: boolean } = {}): Promise<Uint8Array> {
  const dok = new Document();
  const buffer = dok.createBuffer();
  const punkter = (typ: 'VEC3' | 'VEC2', tal: number[]) => dok.createAccessor().setType(typ).setArray(new Float32Array(tal)).setBuffer(buffer);
  const material = dok.createMaterial();
  if (bild) material.setBaseColorTexture(dok.createTexture().setMimeType('image/png').setImage(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#808080' } }).png().toBuffer()));
  const del = dok.createPrimitive().setMaterial(material).setAttribute('POSITION', punkter('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0])).setAttribute('TEXCOORD_0', punkter('VEC2', [0, 0, 1, 0, 0, 1]));
  dok.createScene().addChild(dok.createNode().setMesh(dok.createMesh().addPrimitive(del)));
  return new NodeIO().writeBinary(dok);
}
const YTAN = await yta();

const stelMun = (dok: Dokument): void => void (dok.meshes[0].extras.targetNames[0] = 'egenForm');
/** Bakningen tar några sekunder, så den färdiga dockan har en stel mun där slutet inte är det som prövas. Då blir svaret ror-sig-inte. */
const STEL = docka(undefined, stelMun);
const HEL = docka();

/** Spåren till provets filmer, som de ligger i det privata lagret. */
const SPAREN = provpaket().map(({ film, innehall }) => ({ fil: sparfil(KVITTO, film, innehall), innehall }));
const PROVET = PROVETS_RADER.length;

type Kedjeval = {
  /** Den färdiga dockan, filen ur steget slut. */
  slut?: Uint8Array;
  /** Körs när ett steg börjar. Kastar den har steget gått fel. */
  vid?: (steg: Byggsteg, val: Dockval) => Promise<void>;
};
/**
 * Kedjan utan Python: samma ordning och dörr som byggDockan, och samma fil av samma underlag. Den prövar som förlagan att filen den
 * fortsätter från är den som jobbet säger. `korda` är stegen som har börjat.
 */
function pahittadKedja({ slut = STEL, vid = async () => {} }: Kedjeval = {}) {
  const korda: Byggsteg[] = [];
  const val: Dockval[] = [];
  const kedja: NonNullable<Byggkallor['kedja']> = async (ett) => {
    val.push(ett);
    let fran = await readFile(ett.efter?.modell ?? ett.yta);
    if (ett.efter) assert.equal(avtryck(fran), ett.efter.sha256);
    let fil = { modell: '', sha256: '' };
    for (const steg of BYGGSTEG.slice(ett.efter ? BYGGSTEG.indexOf(ett.efter.steg) + 1 : 0)) {
      korda.push(steg);
      await vid(steg, ett);
      const innehall = steg === 'slut' ? slut : Buffer.from(`${steg} av ${avtryck(fran)}`);
      const mapp = join(ett.ut, steg);
      await mkdir(mapp, { recursive: true });
      fil = { modell: join(mapp, `${steg}.glb`), sha256: avtryck(innehall) };
      await writeFile(fil.modell, innehall);
      await ett.klart?.(steg, fil);
      fran = Buffer.from(innehall);
    }
    return { ...fil, leder: 1, ansiktsformer: 1 };
  };
  return { kedja, korda, val };
}
/** Jobbet med den påhittade kedjan, påhittade förval och verktyg som finns. */
const jobbet = (kedja: Byggkallor['kedja'], mer: Byggkallor = {}): Jobbkod => skapaByggDocka({ kedja, forval: async () => 'forvalen', verktyg: () => true, ...mer });

type Filrad = { id: string; slag: string; person: string | null; begard: boolean };

async function varld(t: TestContext, { tider = TIDER } = {}) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-dockbygge-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const db = markDatabasen(worker);
  const iStudion = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);

  // Ett prov kan göra något medan en fil läggs upp och när den är sparad, och låta lagret sluta svara.
  const krokar = { underFil: async (_avbryt: AbortSignal): Promise<void> => {}, efterFil: async (_path: string): Promise<void> => {} };
  const lokal = skapaLokalKlient(join(rot, 'filer'));
  const klient: BlobKlient = {
    ...lokal,
    async put(...val) {
      await krokar.underFil(val[2].abortSignal);
      const svar = await lokal.put(...val);
      await krokar.efterFil(val[0]);
      return svar;
    },
  };
  const arbete = join(rot, 'arbete');
  const mappar = await oppnaMappar(arbete);
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const omvarld: Omvarld = {
    db, mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider, offentligt: INGET_OFFENTLIGT,
    privat: (cacheMapp) => skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp }),
  };

  const put = (path: string, innehall: Uint8Array, contentType: string) =>
    lokal.put(path, Buffer.from(innehall), { access: 'private', contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
  /** En fil som studion har tagit emot. `bytes` är det som registret säger när filen själv inte ska finnas. */
  const laggUpp = async (nr: number, slag: 'dockor' | 'personer', innehall: Uint8Array, personId: string | null, bytes = innehall.byteLength): Promise<string> => {
    const [id, sha256, contentType] = [nyttId(nr), avtryck(innehall), slag === 'dockor' ? GLB : 'application/pdf'];
    const fil: Fil = { id, slag, store: 'blob', path: filsokvag(slag, id, sha256, contentType), sha256, bytes, contentType, personId };
    if (bytes === innehall.byteLength) await put(fil.path, innehall, contentType);
    await transaktion(admin, (tx) => registreraFil(tx, fil));
    return id;
  };

  await nyPerson(studio, A.id, A.namn);
  const bevisFilId = await laggUpp(702, 'personer', Buffer.from('ett påhittat papper'), A.id);
  const nu = new Date();
  await iStudion(async (tx) => {
    await laggInDealern(tx);
    await lamnaSamtycke(tx, { personId: A.id, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId, kontoId: skapadAv, nu });
    for (const id of [MED, UTAN]) await skapaDealer(tx, { id, namn: `Provdocka ${id.slice(-1)}`, slag: 'docka', person: null, agare: 'scout' });
    await knytPerson(tx, { dealerIds: [MED], personId: A.id, nu }, sattDealerperson);
    await laggInRader(tx, PROVETS_RADER.map((rad) => ({ rad, handbyte: null })));
    for (const { fil } of SPAREN) await registreraFil(tx, fil);
  });
  for (const { fil, innehall } of SPAREN) await put(fil.path, innehall, fil.contentType);
  /** Det som fanns innan jobben började: fixturens, startinnehållets och spårens filer. */
  const fran = new Set((await admin.query<{ id: string }>('SELECT id FROM studio.assets')).rows.map(({ id }) => id));

  let ytor = 0;
  const v = {
    admin, studio, krokar, iStudion, laggUpp, logg,
    /** En yta som läggs upp i bygget, och väljs om inget annat sägs. */
    async nyYta(bygge: string, dealerId: string, innehall: Uint8Array = YTAN, { vald = true, bytes = innehall.byteLength } = {}): Promise<string> {
      const filId = await laggUpp(720 + (ytor += 1), 'dockor', innehall, dealerId === MED ? A.id : null, bytes);
      fran.add(filId);
      await iStudion(async (tx) => {
        const { id } = await sparaByggfil(tx, { byggId: bygge, slag: 'yta', vy: null, filId, jobbId: null });
        if (vald) await valjByggfil(tx, { byggId: bygge, byggfilId: id, av: skapadAv });
      });
      return filId;
    },
    /** Ett öppet bygge med en vald yta. */
    async bygge(dealerId: string, innehall?: Uint8Array): Promise<string> {
      const { id } = await iStudion((tx) => startaBygge(tx, { dealerId, kalla: 'yta', riggId: RIGG.id, handprofil: 'man', av: skapadAv, nu: new Date() }));
      await v.nyYta(id, dealerId, innehall);
      return id;
    },
    /** Köar jobbet som rutten ska göra det, med personens bevis när det gäller henne. */
    koa: (dealer: string, bygge: string, steg: Byggsteg = 'kropp', andrat: { payload?: Koder; mal?: string } = {}): Promise<string> => iStudion(async (tx) => {
      const person = dealer === MED ? await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu: new Date() }) : null;
      const nytt = { typ: 'bygg-docka', payload: { bygge, steg }, mal: byggmal({ dealer, bygge }), bestallning: null, person, efter: null, skapadAv, nu: new Date(), ...andrat } as const;
      return (await koa(tx, nytt)).jobb.id;
    }),
    async hamta(jobbId: string): Promise<Hamtat> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: Object.keys(JOBBKODER) as Jobbtyp[], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      return hamtat;
    },
    /** Hämtar jobbet, vad det än väntar på, och kör ett försök som i slingan. Svaret är jobbets rad efteråt. */
    async varv(jobbId: string, kod?: Jobbkod, stopp: AbortSignal = ALDRIG): Promise<Jobbfacit> {
      const hamtat = await v.hamta(jobbId);
      assert.equal(await korForsok(omvarld, hamtat, (kod ?? JOBBKODER[hamtat.typ]!) as Jobbkod, stopp), true);
      const { rows } = await admin.query<{ path: string }>('SELECT path FROM studio.assets');
      const allt = [...logg, JSON.stringify((await admin.query('SELECT payload, progress, last_error FROM studio.jobs')).rows)].join('\n');
      for (const hemligt of [A.namn, 'Provperson', 'Provdocka', rot, JSON.stringify(rot).slice(1, -1), 'forvalen', ...rows.map(({ path }) => path)]) assert.ok(!allt.includes(hemligt), 'loggen eller jobbet bär ett namn eller en sökväg');
      assert.equal((await readdir(arbete)).filter((namn) => namn.includes(jobbId)).length, 0, 'jobbets mapp är tömd');
      return jobbraden(admin, jobbId);
    },
    /** Kör koden för hand, utan avslut, som när arbetaren försvinner mitt i. */
    async utanAvslut(hamtat: Hamtat, kod: Jobbkod): Promise<void> {
      const oppnad = await mappar.oppna(hamtat.id);
      await kod({ hamtat, db, privat: omvarld.privat(oppnad.hamtat), mapp: oppnad, avbryt: ALDRIG, framsteg: () => {} });
    },
    /** Byggets filer i den ordning de kom: slaget och jobbet. */
    async byggets(bygge: string): Promise<[slag: Byggfilslag, jobb: string | null][]> {
      return (await lasBygge(studio, bygge))!.filer.toReversed().map(({ slag, jobbId }) => [slag, jobbId]);
    },
    async stegfil(bygge: string, slag: Byggsteg): Promise<string | undefined> {
      return (await lasBygge(studio, bygge))!.filer.find((fil) => fil.slag === slag)?.filId;
    },
    async versioner(dealerId: string): Promise<{ version: number; lage: string; kalla: string; profil: string }[]> {
      return (await admin.query<{ version: number; lage: string; kalla: string; profil: string }>(
        'SELECT version, review AS lage, source_asset_id AS kalla, hand_profile AS profil FROM studio.dealer_versions WHERE dealer_id = $1 ORDER BY version', [dealerId])).rows;
    },
    /** Filerna som jobben har lagt till. */
    async nyaFiler(): Promise<Filrad[]> {
      const { rows } = await admin.query<Filrad>('SELECT id, kind AS slag, person_id AS person, delete_requested_at IS NOT NULL AS begard FROM studio.assets ORDER BY created_at, id');
      return rows.filter(({ id }) => !fran.has(id));
    },
    taTillbakaJa: async (): Promise<void> => void (await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [A.id])),
    mappen: async (jobbId: string) => (await mapprader(admin)).filter(({ jobb }) => jobb === jobbId),
  };
  return v;
}

const svaret = ({ lage, framsteg }: Jobbfacit): unknown[] => [lage, framsteg];
const svar = (steg: Byggsvar, tal: Record<string, number> = {}): unknown[] => ['succeeded', { steg, tal }];
const utfall = ({ lage, fel }: Jobbfacit): unknown[] => [lage, fel];

/** Koden, och varje framsteg den skickar. */
function medForlopp(kod: Jobbkod): { kod: Jobbkod; forlopp: Framsteg[] } {
  const forlopp: Framsteg[] = [];
  return { forlopp, kod: (val) => kod({ ...val, framsteg: (nytt) => (forlopp.push(nytt), val.framsteg(nytt)) }) };
}

test('en yta av en person blir fyra sparade steg och en version som väntar, och varje fil hittas när hon raderas', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const bygge = await v.bygge(MED);
  const jobbId = await v.koa(MED, bygge);
  const { kedja, korda, val } = pahittadKedja({ slut: docka(undefined, (dok) => void dok.nodes.push({ name: 'Provperson_A_final' })) });
  const { kod, forlopp } = medForlopp(jobbet(kedja));
  assert.deepEqual(svaret(await v.varv(jobbId, kod)), svar('klar', { namnBort: 1, version: 1 }));

  assert.deepEqual(korda, [...BYGGSTEG]);
  assert.deepEqual(forlopp, [
    { steg: 'hamtar', tal: { klara: 0, alla: 4 } }, ...BYGGSTEG.map((steg, nr) => ({ steg, tal: { klara: nr + 1, alla: 4 } })), { steg: 'klar', tal: { namnBort: 1, version: 1 } },
  ]);
  assert.deepEqual([val[0]?.beteckning, val[0]?.forval, val[0]?.efter, val[0]?.minbilder], [bygge, 'forvalen', undefined, undefined]);
  // Stegen, den tvättade källan, en lätt fil och provet. Varje fil har sin rad i bygget.
  const allaSlag = [...BYGGSTEG, 'docka', 'docka', ...Array<string>(PROVET).fill('prov')];
  assert.deepEqual(await v.byggets(bygge), [['yta', null], ...allaSlag.map((slag) => [slag, jobbId])]);

  const [version, ...fler] = await v.versioner(MED);
  assert.deepEqual([version?.lage, version?.profil, fler], ['pending', 'man', []]);
  assert.notEqual(version!.kalla, await v.stegfil(bygge, 'slut'), 'källan är den tvättade filen');
  assert.equal((await lasGranskning(v.studio, MED))?.rorelser?.length, PROVET);
  const nya = await v.nyaFiler();
  assert.deepEqual([nya.length, new Set(nya.map(({ person }) => person))], [allaSlag.length, new Set([A.id])]);

  await borjaRaderingen(v.studio, A.id, A.namn);
  await transaktion(v.admin, (tx) => begarPersonensRadering(tx, { personId: A.id }));
  assert.deepEqual((await v.nyaFiler()).filter(({ begard }) => !begard), []);
});

test('utan person gäller den närmaste handstorleken, och Radera dealern hittar varje fil', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  const okandHand = docka({ handrygg: 92, langd: 180 });
  assert.deepEqual(svaret(await v.varv(await v.koa(UTAN, bygge), jobbet(pahittadKedja({ slut: okandHand }).kedja))), svar('klar', { namnBort: 0, narmast: HANDPROFILER.indexOf('prov70'), version: 1 }));
  const [version] = await v.versioner(UTAN);
  assert.deepEqual([version?.profil, version?.kalla], ['prov70', await v.stegfil(bygge, 'slut')], 'versionens rad gäller, inte byggets handprofil');
  assert.equal((await v.nyaFiler()).length, BYGGSTEG.length + 1 + PROVET);

  assert.partialDeepStrictEqual(await v.iStudion((tx) => raderaDealer(tx, { dealerId: UTAN })), { utfall: 'raderad' });
  assert.deepEqual((await v.nyaFiler()).filter(({ begard }) => !begard), []);
});

test('försvinner arbetaren efter mun gör nästa försök bara tal och slut, och ett nytt jobb på samma bygge ger samma filer', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const bygge = await v.bygge(MED);
  const jobbId = await v.koa(MED, bygge);
  const borta = pahittadKedja({ vid: async (steg) => {
    if (steg === 'tal') throw new Error('arbetaren försvann');
  } });
  await assert.rejects(v.utanAvslut(await v.hamta(jobbId), jobbet(borta.kedja)), { message: 'arbetaren försvann' });
  assert.deepEqual(await v.byggets(bygge), [['yta', null], ['kropp', jobbId], ['mun', jobbId]]);
  // Kön märker det när arbetaren har varit tyst för länge, och jobbet hämtas igen.
  await v.admin.query("UPDATE studio.jobs SET heartbeat_at = now() - interval '1 day', started_at = now() - interval '1 day' WHERE id = $1", [jobbId]);
  await v.admin.query("UPDATE studio.job_workdirs SET cleared_at = now() WHERE job_id = $1", [jobbId]);
  // Städningen körs av nästa hämtning, och jobbet får sedan vänta en stund.
  assert.equal(await hamta(v.admin, { typer: ['bygg-docka'], arbetare: 'provarbetare-2', nu: new Date() }), null);

  const igen = pahittadKedja({ slut: HEL });
  const utanForval = jobbet(igen.kedja, { forval: async () => assert.fail('munnen är redan gjord') });
  const { kod, forlopp } = medForlopp(utanForval);
  assert.deepEqual(svaret(await v.varv(jobbId, kod)), svar('klar', { namnBort: 0, version: 1 }));
  assert.deepEqual([igen.korda, igen.val[0]?.efter?.steg, igen.val[0]?.yta], [['tal', 'slut'], 'mun', '']);
  assert.deepEqual(forlopp[0], { steg: 'hamtar', tal: { klara: 2, alla: 4 } });

  const fore = [await v.byggets(bygge), await v.nyaFiler(), await v.versioner(MED)];
  const andra = pahittadKedja({ slut: HEL });
  assert.deepEqual(svaret(await v.varv(await v.koa(MED, bygge), jobbet(andra.kedja))), svar('klar', { namnBort: 0, version: 1 }));
  assert.deepEqual(andra.korda, [...BYGGSTEG]);
  assert.deepEqual([await v.byggets(bygge), await v.nyaFiler(), await v.versioner(MED)], fore, 'inga nya rader');
});

test('är bara slutet kvar hämtas den färdiga filen, och varken kedjan eller verktygen behövs', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  const jobbId = await v.koa(UTAN, bygge);
  // Lagret slutar svara när den lätta filen ska sparas, efter de fyra stegen.
  let sparade = 0;
  v.krokar.efterFil = async () => {
    if ((sparade += 1) > BYGGSTEG.length) throw new Error('anslutningen bröts');
  };
  assert.deepEqual(utfall(await v.varv(jobbId, jobbet(pahittadKedja({ slut: HEL }).kedja))), ['queued', 'lagring']);
  assert.deepEqual([(await v.byggets(bygge)).map(([slag]) => slag), await v.versioner(UTAN)], [['yta', ...BYGGSTEG, 'docka'], []]);
  v.krokar.efterFil = async () => {};
  const kod = jobbet(async () => assert.fail('kedjan är klar'), { verktyg: () => assert.fail('inget ska köras') });
  assert.deepEqual(svaret(await v.varv(jobbId, kod)), svar('klar', { namnBort: 0, version: 1 }));
  assert.equal((await v.nyaFiler()).length, BYGGSTEG.length + 1 + PROVET, 'filen från det första försöket används');
});

test('ett avbrott mitt i ett steg dödar programmet, tömmer mappen och lämnar de sparade stegen', async (t) => {
  const v = await varld(t, { tider: { ...TIDER, livsteckenMs: 20 } });
  const bygge = await v.bygge(UTAN);
  const jobbId = await v.koa(UTAN, bygge);
  let pid = 0;
  const { kedja } = pahittadKedja({
    async vid(steg, { mapp, avbryt }) {
      if (steg !== 'mun') return;
      await korProgram({
        program: process.execPath, argument: ['-e', 'console.log(process.pid); setInterval(() => {}, 1000)'], mapp, tid: 60_000, avbryt,
        async las(ut) {
          for await (const bit of ut) {
            pid = Number(Buffer.from(bit).toString());
            await begarAvbrottFor(v.studio, jobbId);
          }
        },
      });
    },
  });
  assert.deepEqual(utfall(await v.varv(jobbId, jobbet(kedja))), ['cancelled', 'avbruten']);
  assert.ok(pid > 0);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'programmet lever');
  assert.deepEqual([await v.byggets(bygge), await v.versioner(UTAN)], [[['yta', null], ['kropp', jobbId]], []]);
  assert.ok((await v.mappen(jobbId)).every(({ tomd }) => tomd !== null));
});

test('ett avbrott medan en fil läggs upp: nästa jobb gör om steget, och Radera dealern hittar varje fil', async (t) => {
  const v = await varld(t, { tider: { ...TIDER, livsteckenMs: 20 } });
  const bygge = await v.bygge(UTAN);
  /** Avbryts under den fil som är `nr` i ordningen. Den når då aldrig lagret. Svaret är stegen som kedjan körde. */
  const avbrutet = async (nr: number, steg: Byggsteg): Promise<Byggsteg[]> => {
    const jobbId = await v.koa(UTAN, bygge, steg);
    let filer = 0;
    v.krokar.underFil = async (avbryt) => {
      if ((filer += 1) !== nr) return;
      await begarAvbrottFor(v.studio, jobbId);
      if (!avbryt.aborted) await once(avbryt, 'abort');
    };
    const { kedja, korda } = pahittadKedja({ slut: HEL });
    assert.deepEqual(utfall(await v.varv(jobbId, jobbet(kedja))), ['cancelled', 'avbruten']);
    assert.equal(filer, nr);
    return korda;
  };
  assert.deepEqual(await avbrutet(1, 'kropp'), ['kropp'], 'kroppen');
  // Raden för kroppen finns, men inte filen. Jobbet som skulle börja på mun börjar därför om.
  assert.deepEqual(await avbrutet(BYGGSTEG.length + 1, 'mun'), [...BYGGSTEG], 'den lätta filen');
  // Slutet finns redan i lagret, så den lätta filen är den första som läggs upp.
  assert.deepEqual(await avbrutet(2, 'slut'), ['slut'], 'rörelseprovet');

  const nya = await v.nyaFiler();
  assert.deepEqual([nya.map(({ slag }) => slag), await v.versioner(UTAN)], [[...BYGGSTEG, 'docka', 'prov'].map((slag) => (slag === 'prov' ? 'rorelser' : 'dockor')), []]);
  assert.deepEqual((await v.byggets(bygge)).map(([slag]) => slag), ['yta', ...BYGGSTEG, 'docka', 'prov']);
  assert.deepEqual(await v.iStudion((tx) => raderaDealer(tx, { dealerId: UTAN })), { utfall: 'raderad', filer: nya.length + 1 });
  assert.deepEqual((await v.nyaFiler()).filter(({ begard }) => !begard), []);
});

test('slutar lagret svara mitt i en fil gör nästa försök om det steget, efter de egna som är hela', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  const jobbId = await v.koa(UTAN, bygge);
  let filer = 0;
  v.krokar.underFil = async () => {
    if ((filer += 1) === 2) throw new Error('anslutningen bröts');
  };
  assert.deepEqual(utfall(await v.varv(jobbId, jobbet(pahittadKedja().kedja))), ['queued', 'lagring']);
  const igen = pahittadKedja();
  assert.deepEqual(svaret(await v.varv(jobbId, jobbet(igen.kedja))), svar('ror-sig-inte'));
  assert.deepEqual([igen.val[0]?.efter?.steg, igen.korda], ['kropp', ['mun', 'tal', 'slut']]);
  assert.deepEqual(await v.byggets(bygge), [['yta', null], ...BYGGSTEG.map((steg) => [steg, jobbId])], 'ingen rad till');
});

// Jaet prövas före varje fil. Det som redan är sparat ligger kvar, med hennes märke, så att raderingen hittar det.
// Raderingen begär också avbrott på hennes jobb, och då är det avbrottet som står i kön. Koden slutar på samma sätt.
for (const [vad, slutet] of [['tar tillbaka sitt ja', ['failed', 'samtycke']], ['raderas', ['cancelled', 'avbruten']]] as const) {
  test(`en person som ${vad} mellan två steg: nästa fil sparas inte, och ingen version`, async (t) => {
    grinden(t)(true);
    const v = await varld(t);
    const bygge = await v.bygge(MED);
    const jobbId = await v.koa(MED, bygge);
    const { kedja, korda } = pahittadKedja({ slut: HEL, async vid(steg) {
      if (steg === 'mun') await (vad === 'raderas' ? borjaRaderingen(v.studio, A.id, A.namn) : v.taTillbakaJa());
    } });
    let skal: unknown;
    const kod: Jobbkod = (val) => jobbet(kedja)(val).catch((fel: unknown) => {
      skal = fel;
      throw fel;
    });
    assert.deepEqual(utfall(await v.varv(jobbId, kod)), slutet);
    assert.ok(skal instanceof Jobbstopp && skal.kod === 'samtycke');
    const nya = await v.nyaFiler();
    assert.deepEqual([korda, nya.map(({ slag, person }) => [slag, person]), await v.versioner(MED)], [['kropp', 'mun'], [['dockor', A.id]], []]);
  });
}

test('med stängd grind läses inget av en person, och stängs den mitt i sparas inget mer', async (t) => {
  const oppna = grinden(t);
  const v = await varld(t);
  const bygge = await v.bygge(MED);
  const aldrig = jobbet(async () => assert.fail('kedjan startade'));
  assert.deepEqual(utfall(await v.varv(await v.koa(MED, bygge), aldrig)), ['failed', 'samtycke']);
  oppna(true);
  const { kedja } = pahittadKedja({ async vid(steg) {
    if (steg === 'mun') oppna(false);
  } });
  assert.deepEqual(utfall(await v.varv(await v.koa(MED, bygge), jobbet(kedja))), ['failed', 'samtycke']);
  assert.equal((await v.nyaFiler()).length, 1);

  // Har hon tagit tillbaka sitt ja innan jobbet börjar frågas det inte ens efter programmen.
  oppna(true);
  const vantar = await v.koa(MED, bygge);
  await v.taTillbakaJa();
  const tyst = jobbet(async () => assert.fail('kedjan startade'), { verktyg: () => assert.fail('jaet prövas först') });
  assert.deepEqual(utfall(await v.varv(vantar, tyst)), ['failed', 'samtycke']);
});

test('får dealern en person medan jobbet går sparas inget mer, för filerna hade saknat hennes märke', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  // Dörren nekar det medan ett jobb går, så raden skrivs direkt.
  const { kedja } = pahittadKedja({ async vid(steg) {
    if (steg === 'mun') await v.admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.id, UTAN]);
  } });
  assert.deepEqual(utfall(await v.varv(await v.koa(UTAN, bygge), jobbet(kedja))), ['failed', 'underlag']);
  assert.deepEqual([(await v.nyaFiler()).length, await v.versioner(UTAN)], [1, []]);
});

test('ett bygge har ett jobb åt gången, och ett som stängs under tiden tar ändå emot filerna', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  const jobbId = await v.koa(UTAN, bygge);
  const { kedja } = pahittadKedja({ async vid(steg) {
    if (steg !== 'mun') return;
    assert.equal(await v.koa(UTAN, bygge), jobbId, 'samma uppgift är samma jobb');
    await assert.rejects(v.koa(UTAN, bygge, 'slut'), { kod: 'pagar_redan' });
    await v.iStudion((tx) => stangBygge(tx, bygge));
  } });
  assert.deepEqual(svaret(await v.varv(jobbId, jobbet(kedja))), svar('ror-sig-inte'));
  const fore = await v.byggets(bygge);
  assert.deepEqual(fore.map(([slag]) => slag), ['yta', ...BYGGSTEG]);

  // Nästa jobb börjar på sitt steg, med filen som det förra sparade.
  const nasta = pahittadKedja();
  assert.deepEqual(svaret(await v.varv(await v.koa(UTAN, bygge, 'tal'), jobbet(nasta.kedja))), svar('ror-sig-inte'));
  assert.deepEqual([nasta.korda, await v.byggets(bygge)], [['tal', 'slut'], fore]);
});

test('en uppgift med fel form, ett annat mål, en annans bygge och en yta som är borta tar slut utan att något startar', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  // Ett fel ur kedjan hade också blivit okant. Därför räknas det hur långt koden kom.
  let fragat = 0;
  const aldrig = jobbet(async () => assert.fail('kedjan startade'), { verktyg: () => (fragat += 1) > 0 });
  const nekas = async (vad: string, fel: string, jobb: Promise<string>): Promise<void> => assert.deepEqual(utfall(await v.varv(await jobb, aldrig)), ['failed', fel], vad);
  await nekas('ett fält för mycket', 'okant', v.koa(UTAN, bygge, 'kropp', { payload: { bygge, steg: 'kropp', dealer: UTAN } }));
  await nekas('ett annat mål', 'okant', v.koa(UTAN, bygge, 'kropp', { mal: byggmal({ dealer: UTAN, bygge: nyttId(799) }) }));
  await nekas('ett okänt bygge', 'underlag', v.koa(UTAN, nyttId(799)));
  await nekas('en annans bygge', 'underlag', v.koa(MED, bygge));
  const [forsta] = (await lasBygge(v.studio, bygge))!.filer;
  await v.admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [forsta!.filId]);
  await nekas('ytan är begärd bort', 'underlag', v.koa(UTAN, bygge));
  await v.nyYta(bygge, UTAN, await yta({ bild: false }), { vald: false });
  await nekas('ingen yta är vald', 'underlag', v.koa(UTAN, bygge));
  assert.deepEqual([fragat, await v.nyaFiler()], [0, []]);
});

test('en yta som inte duger får sitt svar innan ett steg har startat', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN, HEL);
  const aldrig = jobbet(async () => assert.fail('kedjan startade'));
  const prova = async (vad: string): Promise<void> => assert.deepEqual(svaret(await v.varv(await v.koa(UTAN, bygge), aldrig)), svar('ytan-duger-inte'), vad);
  await prova('ytan har redan leder');
  await v.nyYta(bygge, UTAN, YTAN.subarray(0, -8));
  await prova('avhuggen');
  await v.nyYta(bygge, UTAN, await yta({ bild: false }));
  await prova('utan bild');
  await v.nyYta(bygge, UTAN, Buffer.from('för stor'), { bytes: YTA.storst + 1 });
  await prova('för stor, och läses aldrig');
  assert.deepEqual(await v.nyaFiler(), []);
});

test('saknas programmen eller munnens förval svarar jobbet det innan ytan hämtas', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  // Filen finns bara i registret. Hade den lästs hade svaret blivit underlag.
  await v.nyYta(bygge, UTAN, Buffer.from('finns inte'), { bytes: 1_000 });
  const kedja = async () => assert.fail('kedjan startade');
  const kor = async (kod?: Jobbkod): Promise<unknown[]> => svaret(await v.varv(await v.koa(UTAN, bygge), kod));
  // Datorn som kör provet har inte avbildens program.
  assert.deepEqual(await kor(), svar('verktyg-saknas'));
  assert.deepEqual(await kor(skapaByggDocka({ kedja, verktyg: () => true })), svar('forval-saknas'), 'källan ur lagret, som är tomt');
  assert.deepEqual(utfall(await v.varv(await v.koa(UTAN, bygge), jobbet(kedja))), ['failed', 'underlag']);
});

test('ett nej från ett steg är ett svar med stegets plats, och allt annat ger ett försök till', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  const jobbId = await v.koa(UTAN, bygge);
  const medFel = (vid: Byggsteg, fel: Error): Jobbkod => jobbet(pahittadKedja({ async vid(steg) {
    if (steg === vid) throw fel;
  } }).kedja);
  const LOGG = 'Traceback i /data/Provperson A/yta.glb\n';
  const datorns: [vad: string, kod: string, fel: Stegfel][] = [
    ['minnet tog slut', 'okant', new Stegfel('python', 'slutkod', null, LOGG)],
    ['Blender dödades inne i steget', 'okant', new Stegfel('python', 'slutkod', 1, `${LOGG}subprocess.CalledProcessError: Command '[...]' died with <Signals.SIGKILL: 9>.`)],
  ];
  for (const [vad, kod, fel] of datorns) assert.deepEqual(utfall(await v.varv(jobbId, medFel('mun', fel))), ['queued', kod], vad);
  // Det tredje försöket är det sista.
  assert.deepEqual(utfall(await v.varv(jobbId, medFel('mun', new Stegfel('python', 'tid', null, LOGG)))), ['failed', 'tidsgrans']);
  assert.deepEqual((await v.byggets(bygge)).map(([slag]) => slag), ['yta', 'kropp']);

  const nej = new Stegfel('python', 'slutkod', 1, `${LOGG}STOPP: stegets egna kontroller föll, ingen fil skrivs.`);
  for (const [nr, steg] of BYGGSTEG.entries()) {
    assert.deepEqual(svaret(await v.varv(await v.koa(UTAN, bygge), medFel(steg, nej))), svar('steget-gick-inte', { steg: nr }), steg);
  }
  // Ett annat fel ur kedjan kan bära en sökväg. Varvet prövar att den inte står någonstans.
  assert.deepEqual(utfall(await v.varv(await v.koa(UTAN, bygge), medFel('tal', new Error(`${LOGG}lämnade ett kvitto`)))), ['failed', 'okant']);
  assert.deepEqual(await v.versioner(UTAN), []);
});

test('en färdig fil som inte duger som docka får sitt svar och blir ingen version', async (t) => {
  const v = await varld(t);
  const bygge = await v.bygge(UTAN);
  const fall: [Byggsvar, Uint8Array][] = [
    ['ror-sig-inte', STEL], ['ror-sig-inte', docka({ handrygg: 92, langd: 180 }, stelMun)], ['olaslig', HEL.subarray(0, 4_000)],
    // Fingrarna är så långa att handen går under filten.
    ['ror-sig-inte', docka({ handrygg: 98, langd: 900 })],
  ];
  for (const [vantat, slut] of fall) assert.deepEqual(svaret(await v.varv(await v.koa(UTAN, bygge), jobbet(pahittadKedja({ slut }).kedja))), svar(vantat));
  // Stegen före är samma filer varje gång.
  assert.deepEqual([(await v.nyaFiler()).length, await v.versioner(UTAN)], [BYGGSTEG.length - 1 + fall.length, []]);
});
