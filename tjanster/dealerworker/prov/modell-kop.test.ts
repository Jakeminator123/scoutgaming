// Köpen av vyer och yta genom hela slingan och den riktiga köpspärren, i PGlite och mot en påhittad tjänst. Varje fall räknar
// beställningarna hos tjänsten: aldrig mer än en per köp, och ingen alls när taket, grinden, personens ja, valet eller bygget säger nej.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { crc32 } from 'node:zlib';
import { Document, NodeIO } from '@gltf-transform/core';
import { transaktion } from '@scout/grund-databas';
import { type Felkod, JobbFel, type Koder, kopLage, lasKop, redUt } from '@scout/grund-jobb';
import { lasBygge, stangBygge } from '@scout/innehall-dockor/lagring';
import { draTillbaka, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { ID, sparraNat } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { JOBBKODER } from '../jobb/index.ts';
import { hamtaKopet, type Kopval } from '../jobb/modellkop.ts';
import { skapaKopaVyer, VYER } from '../jobb/vyer.ts';
import { skapaKopaYta, YTA } from '../jobb/yta.ts';
import { lasModellpayload, MODELLTJANSTEN, type Modelledning, type Modellpayload, type Modellsteg, type Modelltjanst, skapaModelltjanst } from '../leverantor/modell.ts';
import { type Bevisprov, skickaTillLeverantor } from '../leverantor/skicka.ts';
import type { Underlagsfil } from '../leverantor/typer.ts';
import { type Jobbkod, type Jobbkoder, Jobbstopp } from '../typer.ts';
import { borjaRaderingen, jobbraden, PROVTYP } from './hjalp.ts';
import { grinden, nyttId, type Provbygge, varld } from './hjalp-leverantor.ts';
import { pahittadModelltjanst, type Satt } from './pahittad-modelltjanst.ts';

type Utfall = Parameters<ReturnType<typeof pahittadModelltjanst>['slutfor']>[1];
const ALDRIG = new AbortController().signal;
const imorgon = (): Date => new Date(Date.now() + 86_400_000);

/** Påhittade värden. Kopplingen i provet får dem, och ingen annan. */
const ATKOMST = { adress: 'https://modelltjanst.test', nyckel: 'prov-nyckel' };
const MILJO = { adress: 'DEALERWORKER_MODELLTJANST_ADRESS', nyckel: 'DEALERWORKER_MODELLTJANST_NYCKEL' } as const;

const ALLA = ['front', 'vyer', 'yta'] as const satisfies readonly Modellsteg[];
/** Det högsta priset är alltid mer än det som dras, så att inget prov kan ta det ena för det andra. */
const MARGINAL = 3;
/** vinklar är det som skickas, i den ordningen. Sidan är vy-2 och ryggen vy-1: en människa har sagt det, inte tjänsten. */
const STEG = {
  front: { typ: 'kopa-vyer', vinklar: ['rakt-fram', 'hoger-25', 'hoger-45', 'vanster-25', 'vanster-45'], krediter: 12, ger: [['vy', 'front']] },
  vyer: { typ: 'kopa-vyer', vinklar: ['front', 'hoger-45', 'vanster-45'], krediter: 12, ger: [['vy', 'vy-1'], ['vy', 'vy-2'], ['vy', 'vy-3']] },
  yta: { typ: 'kopa-yta', vinklar: ['front', 'vy-2', 'vy-1'], krediter: 30, ger: [['yta', null]] },
} as const;

// Det som tjänsten levererar, ritat här -----------------------------------------------------------------------------

const bild = (ljus: number, sida = 64) => sharp({ create: { width: sida, height: sida, channels: 3, background: { r: ljus, g: 90, b: 40 } } });
const BILDER = await Promise.all([60, 120, 180].map((ljus) => bild(ljus).png().toBuffer()));

/** En triangel med en bild på. lage 1 är linjer. */
async function modell({ textur = true, skelett = false, klipp = false, lage = 4 }: { textur?: boolean; skelett?: boolean; klipp?: boolean; lage?: 1 | 4 } = {}): Promise<Uint8Array> {
  const dok = new Document();
  const lager = dok.createBuffer();
  const lista = (typ: 'SCALAR' | 'VEC2' | 'VEC3', tal: number[]) => dok.createAccessor().setBuffer(lager).setType(typ).setArray(new Float32Array(tal));
  const material = dok.createMaterial();
  if (textur) material.setBaseColorTexture(dok.createTexture().setImage(BILDER[0]!).setMimeType('image/png'));
  const yta = dok.createPrimitive().setMode(lage).setMaterial(material)
    .setAttribute('POSITION', lista('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0])).setAttribute('TEXCOORD_0', lista('VEC2', [0, 0, 1, 0, 0, 1]));
  const nod = dok.createNode().setMesh(dok.createMesh().addPrimitive(yta));
  const scen = dok.createScene().addChild(nod);
  if (skelett) {
    const led = dok.createNode();
    scen.addChild(led);
    nod.setSkin(dok.createSkin().addJoint(led));
  }
  if (klipp) {
    const takt = dok.createAnimationSampler().setInput(lista('SCALAR', [0, 1])).setOutput(lista('VEC3', [0, 0, 0, 0, 1, 0]));
    dok.createAnimation().addSampler(takt).addChannel(dok.createAnimationChannel().setTargetNode(nod).setTargetPath('translation').setSampler(takt));
  }
  return new NodeIO().writeBinary(dok);
}
const YTAN = await modell();
const LEVERANS: Readonly<Record<Modellsteg, readonly Uint8Array[]>> = { front: [BILDER[0]!], vyer: BILDER, yta: [YTAN] };

/** Dörren som innehall/personer ska få före köpen: sant när filen är beviset för någons ja. */
const arBevis: Bevisprov = async (tx, filId) => (await tx.query('SELECT FROM studio.person_consents WHERE document_asset_id = $1', [filId])).rows.length > 0;

// Världen ------------------------------------------------------------------------------------------------------------

/** Miljövärdena i provets egen process. null tar bort dem. */
function miljon(t: TestContext): (val: Partial<typeof ATKOMST> | null) => void {
  const satt = (namn: string, varde: string | undefined): void => {
    if (varde === undefined) delete process.env[namn];
    else process.env[namn] = varde;
  };
  const fore = Object.values(MILJO).map((namn) => [namn, process.env[namn]] as const);
  t.after(() => fore.forEach(([namn, varde]) => satt(namn, varde)));
  return (val) => {
    for (const falt of ['adress', 'nyckel'] as const) satt(MILJO[falt], val?.[falt]);
  };
}

async function modellvarld(t: TestContext, { perDygn = 400, bestallMs = 10_000 }: { perDygn?: number; bestallMs?: number } = {}) {
  sparraNat(t);
  const [oppna, miljo] = [grinden(t), miljon(t)];
  oppna(true);
  miljo(ATKOMST);
  const v = await varld(t, { namn: MODELLTJANSTEN, lager: true, perKop: 100, perDygn });
  const tjanst = pahittadModelltjanst();

  /** Så länge arbetar är sant blir inget klart. egna är det som tjänsten svarar i stället för rätt filer och rätt belopp. */
  const styrning: { arbetar: boolean; egna: Partial<Record<Modellsteg, Utfall>> } = { arbetar: false, egna: {} };
  const klara = new Set<string>();
  /** Allt som tjänsten har fått, som det kom fram. */
  const skickat: Underlagsfil[] = [];
  function gorKlar(uppgift: string): void {
    const bestallning = tjanst.bestallningar().find((rad) => rad.uppgift === uppgift);
    if (!bestallning || klara.has(uppgift)) return;
    const steg = bestallning.recept.steg as Modellsteg;
    klara.add(uppgift);
    tjanst.slutfor(uppgift, styrning.egna[steg] ?? { status: 'SUCCEEDED', krediter: STEG[steg].krediter, leverans: LEVERANS[steg] });
  }
  /** Den första frågan om en beställning får alltid svaret att den pågår. */
  const ledning: Modelledning = async (fraga, signal) => {
    if (fraga.vad === 'bestall') skickat.push(...fraga.filer);
    const svar = await tjanst.ledning(fraga, signal);
    if (fraga.vad === 'hamta' && !styrning.arbetar) gorKlar(fraga.uppgift);
    return svar;
  };
  const kopval: Kopval = {
    koppling: (atkomst) => {
      assert.deepEqual(atkomst, ATKOMST);
      return ledning;
    },
    arBevis,
    tider: { bestallMs, letaForsok: 3, vilaMs: 5 }, fragaMs: 5,
  };
  /** Klienten som en annan process hade haft den, utan minne av vad som är beställt. */
  const nyKlient = (): Modelltjanst => skapaModelltjanst({ ledning, underlag: new Map(), tider: kopval.tider! });
  /** Så som jobbet red-ut-kop ska göra: köpet och dess payload ur databasen, och samma väg hem. Den köper inget. */
  const redUtKop: Jobbkod = async (val) => {
    const [kop] = await lasKop(val.db, { id: val.hamtat.payload.kop as string });
    const { rows: [jobb] } = await val.db.query<{ payload: Koder }>('SELECT payload FROM studio.jobs WHERE id = $1', [kop!.jobbId]);
    const payload = lasModellpayload(jobb!.payload)!;
    return hamtaKopet(val, payload.steg === 'yta' ? YTA : VYER, { kop: kop!, payload, tjanst: nyKlient(), fragaMs: 5 });
  };
  const koder: Jobbkoder = {
    'kopa-vyer': skapaKopaVyer(kopval), 'kopa-yta': skapaKopaYta(kopval), 'red-ut-kop': redUtKop, [PROVTYP]: async () => ({ lage: 'klart' }),
  };

  const personId = await v.person(201, ['bygga-och-visa', 'leverantor']);
  /** Ett godkänt köp av ett steg, med ett eget bygge om inget annat sägs. */
  async function kop(
    nr: number, steg: Modellsteg, val: { bygge?: Provbygge; personId?: string; hogst?: number; payload?: Partial<Modellpayload> } = {},
  ): Promise<{ jobb: string; bygge: Provbygge; payload: Modellpayload; steg: Modellsteg }> {
    const { typ, vinklar, krediter } = STEG[steg];
    const bygge = val.bygge ?? (await v.bygge(nr, val.personId ?? personId, vinklar));
    const payload: Modellpayload = { bygge: bygge.id, steg, filer: vinklar.map((vinkel) => bygge.filer[vinkel]!), ...val.payload };
    const jobb = await v.jobb(nr, { personId: bygge.personId, dealerId: bygge.dealerId, hogst: val.hogst ?? krediter + MARGINAL }, { ...payload }, typ);
    return { jobb, bygge, payload, steg };
  }
  /** Ett bygge per steg, för köp som inte lämnar något efter sig. */
  const byggPerSteg = async (): Promise<Readonly<Record<Modellsteg, Provbygge>>> => ({
    front: await v.bygge(401, personId, STEG.front.vinklar), vyer: await v.bygge(402, personId, STEG.vyer.vinklar), yta: await v.bygge(403, personId, STEG.yta.vinklar),
  });
  /** Jobbets slut: läget, felkoden och steget i framsteget. */
  async function utfall(jobb: string): Promise<[lage: string, fel: Felkod | null, steg: unknown]> {
    await v.tills(jobb);
    const { lage, fel, framsteg } = await jobbraden(v.admin, jobb);
    return [lage, fel, (framsteg as { steg?: unknown } | null)?.steg];
  }
  /** Väntar tills tjänsten har tagit emot fler än antalet beställningar. */
  async function tillsBestalld(fore: number): Promise<void> {
    while (tjanst.bestallningar().length === fore) await vanta(5);
  }
  /** Det som kom hem till bygget, med registrets uppgifter och innehållet ur lagret. Ordnat efter vinkel. */
  async function hemma(bygge: Provbygge) {
    const nya = (await lasBygge(v.studio, bygge.id))!.filer.filter(({ filId }) => !Object.values(bygge.filer).includes(filId));
    const filer = await Promise.all(nya.map(async ({ slag, vy, vald, filId }) => {
      const { rows: [rad] } = await v.admin.query('SELECT kind, store, person_id, content_type FROM studio.assets WHERE id = $1', [filId]);
      return { slag, vy, vald, ...rad, innehall: await v.lagrad(filId) };
    }));
    return filer.sort((a, b) => String(a.vy).localeCompare(String(b.vy)));
  }
  /** Allt som ska vara hemma efter ett lyckat köp. */
  const ratt = (steg: Modellsteg, person: string = personId) => STEG[steg].ger.map(([slag, vy], nr) => ({
    slag, vy, vald: false, kind: steg === 'yta' ? 'dockor' : 'personer', store: 'blob', person_id: person,
    content_type: steg === 'yta' ? 'model/gltf-binary' : 'image/png', innehall: Buffer.from(LEVERANS[steg][nr]!),
  }));
  return {
    ...v, oppna, miljo, tjanst, styrning, skickat, gorKlar, kopval, koder, nyKlient, personId, kop, byggPerSteg, utfall, tillsBestalld, hemma, ratt,
    /** Filerna med ett märke, också de som inget bygge pekar på. */
    personfiler: async (): Promise<number> => (await v.admin.query('SELECT FROM studio.assets WHERE person_id IS NOT NULL')).rows.length,
    anvant: async (): Promise<number> => (await kopLage(v.studio, { leverantor: MODELLTJANSTEN, nu: new Date() })).anvant,
    /** Numret på köpets beställning. Faller när tjänsten har någon annan än en. */
    async uppgiften(jobb: string): Promise<string> {
      const referens = await v.kopId(jobb);
      const egna = tjanst.bestallningar().filter((rad) => rad.referens === referens);
      assert.equal(egna.length, 1, 'köpet har en beställning');
      return egna[0]!.uppgift;
    },
    /** En människa ber om att köpet reds ut, som i studion. Svaret är jobbets id. */
    async bedRedaUt(jobb: string): Promise<string> {
      const kopId = await v.kopId(jobb);
      return (await transaktion(v.studio, (tx) => redUt(tx, { kopId, hur: 'hamta', kontoId: ID.konton.scout, nu: new Date() }))).jobb.id;
    },
  };
}

// Proven -------------------------------------------------------------------------------------------------------------

/**
 * Ett fall i en egen värld. Sist prövas det som alltid gäller: högst en beställning per köp, och en logg utan namn, adress, nyckel
 * och tjänstens nummer. Det står inte i t.after: faller något där stoppas inte slingan, och då hänger körningen.
 */
const fall = (namn: string, val: Parameters<typeof modellvarld>[1], kor: (v: Awaited<ReturnType<typeof modellvarld>>) => Promise<void>): void =>
  void test(namn, { timeout: 300_000 }, async (t) => {
    const v = await modellvarld(t, val);
    await kor(v);
    const referenser = v.tjanst.bestallningar().map(({ referens }) => referens);
    assert.equal(new Set(referenser).size, referenser.length, 'två beställningar av samma köp');
    assert.doesNotMatch(JSON.stringify(v.rader), /Provperson|modelltjanst\.test|prov-nyckel|uppgift-/);
  });

fall('allt på plats: varje steg skickar bara de valda filerna, och det som kommer hem får rätt slag, vinkel, märke och belopp', {}, async (v) => {
  // Ytan en gång till med detaljer, som kostar mer.
  const detalj = { payload: { detalj: true }, hogst: 43 };
  const kopen = [await v.kop(301, 'front'), await v.kop(302, 'vyer'), await v.kop(303, 'yta')];
  void v.slinga(v.koder).kor();
  for (const { jobb, steg, bygge } of kopen) {
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['succeeded', null], steg);
    assert.deepEqual(await v.slutet(jobb), ['succeeded', await v.uppgiften(jobb), STEG[steg].krediter], steg);
    assert.deepEqual(await v.hemma(bygge), v.ratt(steg), steg);
  }
  v.styrning.egna.yta = { status: 'SUCCEEDED', krediter: 40, leverans: [YTAN] };
  kopen.push(await v.kop(304, 'yta', detalj));
  const { jobb: dyr } = kopen[3]!;
  assert.deepEqual([(await v.utfall(dyr))[0], await v.slutet(dyr)], ['succeeded', ['succeeded', 'uppgift-4', 40]]);

  assert.deepEqual(v.tjanst.bestallningar().map(({ filer }) => filer), kopen.map(({ payload }) => payload.filer));
  assert.equal(v.tjanst.fragor('bestall'), 4);
  const recepten = JSON.stringify(v.tjanst.bestallningar().map(({ recept }) => recept));
  for (const { bygge } of kopen) for (const id of [bygge.id, bygge.dealerId, bygge.personId]) assert.ok(!recepten.includes(id), 'receptet bär ett id');
  assert.doesNotMatch(recepten, /Provperson|Dealer \d/);
});

fall('ett tappat svar, ett fel som ändå togs emot och ett svar med fel form: köpet får sitt nummer och beställs en gång', {}, async (v) => {
  const oklara: readonly Satt[] = [
    { satt: 'tappa' }, { satt: 'svara', status: 503, kropp: { error: 'fel' }, mottagen: true }, { satt: 'svara', status: 200, kropp: { id: 'två ord' }, mottagen: true },
  ];
  const kopen = [];
  for (const steg of ALLA) for (const satt of oklara) {
    v.tjanst.styr('bestall', satt);
    kopen.push(await v.kop(301 + kopen.length, steg));
  }
  void v.slinga(v.koder).kor();
  for (const { jobb, steg, bygge } of kopen) {
    assert.equal((await v.utfall(jobb))[0], 'succeeded', steg);
    assert.deepEqual(await v.slutet(jobb), ['succeeded', await v.uppgiften(jobb), STEG[steg].krediter], steg);
    assert.equal((await v.hemma(bygge)).length, STEG[steg].ger.length, steg);
  }
  assert.deepEqual([v.tjanst.fragor('bestall'), v.tjanst.bestallningar().length], [9, 9]);
});

fall('tjänsten tiger och svaret kommer när jobbet har gett upp: oklart, ingen ny beställning ett dygn senare, och köpets id ger allt', { bestallMs: 50 }, async (v) => {
  const svaret = Promise.withResolvers<void>();
  const kopen = [];
  // De två första når tjänsten direkt, och frågorna efter dem kommer aldrig fram. Den sista når den först när jobbet har gett upp.
  for (const [steg, mottagen] of [['front', 'fore'], ['vyer', 'fore'], ['yta', 'efter']] as const) {
    v.tjanst.styr('bestall', { satt: 'hall', tills: svaret.promise, mottagen });
    if (mottagen === 'fore') v.tjanst.styr('leta', { satt: 'bryt' }, { satt: 'bryt' }, { satt: 'bryt' });
    kopen.push(await v.kop(301 + kopen.length, steg));
  }
  const slinga = v.slinga(v.koder);
  const kor = slinga.kor();
  for (const { jobb, steg } of kopen) {
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'leverantor'], steg);
    assert.deepEqual(await v.slutet(jobb), ['unknown', null, null], steg);
  }
  await slinga.stoppa('stopp');
  await kor;
  svaret.resolve();
  const nasta = await v.jobb(311);
  void v.slinga(v.koder, imorgon).kor();
  await v.tills(nasta);

  assert.equal(v.tjanst.fragor('bestall'), 3);
  assert.equal(await v.anvant(), 12 + 12 + 30 + 3 * MARGINAL, 'ett oklart köp räknas med högsta priset');
  const klient = v.nyKlient();
  for (const { jobb, steg, bygge } of kopen) {
    assert.equal((await jobbraden(v.admin, jobb)).forsok, 1, steg);
    assert.deepEqual(await v.slutet(jobb), ['unknown', null, null], steg);
    assert.deepEqual(await v.hemma(bygge), [], steg);
    const uppgift = await v.uppgiften(jobb);
    assert.deepEqual(await klient.leta(await v.kopId(jobb), ALDRIG), { lage: 'finns', uppgift }, steg);
    assert.deepEqual(await klient.hamta(uppgift, ALDRIG), { lage: 'pagar' }, steg);
    assert.deepEqual(await klient.hamta(uppgift, ALDRIG), { lage: 'klart', krediter: STEG[steg].krediter }, steg);
    assert.deepEqual(await klient.hamtaFiler(uppgift, { antal: LEVERANS[steg].length, storst: 1_000_000 }, ALDRIG), LEVERANS[steg], steg);
  }
  assert.equal(v.tjanst.fragor('bestall'), 3);
});

fall('två anrop samtidigt och ett till efteråt för samma jobb ger en beställning och en leverans', {}, async (v) => {
  const svaren: string[][] = [];
  const dubbelt = (kod: Jobbkod): Jobbkod => async (val) => {
    const svar = await Promise.allSettled([kod(val), kod(val)]);
    svar.push(...(await Promise.allSettled([kod(val)])));
    svaren.push(svar.map(({ status }) => status).sort());
    return svar.find((ett) => ett.status === 'fulfilled')!.value;
  };
  const kopen = [];
  for (const [nr, steg] of ALLA.entries()) kopen.push(await v.kop(301 + nr, steg));
  void v.slinga({ 'kopa-vyer': dubbelt(v.koder['kopa-vyer']!), 'kopa-yta': dubbelt(v.koder['kopa-yta']!) }).kor();
  for (const { jobb, steg, bygge } of kopen) {
    assert.equal((await v.utfall(jobb))[0], 'succeeded', steg);
    assert.deepEqual(await v.slutet(jobb), ['succeeded', await v.uppgiften(jobb), STEG[steg].krediter], steg);
    assert.deepEqual(await v.hemma(bygge), v.ratt(steg), steg);
  }
  assert.deepEqual(svaren, ALLA.map(() => ['fulfilled', 'rejected', 'rejected']));
  assert.equal(v.tjanst.fragor('bestall'), 3);
});

fall('stoppas jobbet medan tjänsten arbetar står köpet kvar med sitt nummer, och red-ut-kop hämtar hem det utan att köpa', {}, async (v) => {
  for (const [nr, steg] of ALLA.entries()) {
    v.styrning.arbetar = true;
    const { jobb, bygge } = await v.kop(301 + nr, steg);
    const slinga = v.slinga(v.koder);
    const kor = slinga.kor();
    for (const fore = v.tjanst.fragor('hamta'); v.tjanst.fragor('hamta') < fore + 2; ) await vanta(5);
    await slinga.stoppa('stopp');
    await kor;
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'stoppad'], steg);
    const uppgift = await v.uppgiften(jobb);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['submitted', uppgift, null], []], steg);

    // Tjänsten blir klar medan ingen frågar.
    v.gorKlar(uppgift);
    // Den första hämtningen dör när filerna är uppe men inget är avslutat.
    let gang = 0;
    const redar: Jobbkod = async (val) => {
      const svar = await v.koder['red-ut-kop']!(val);
      if ((gang += 1) === 1) throw new Jobbstopp('lagring');
      return svar;
    };
    const andra = v.slinga({ ...v.koder, 'red-ut-kop': redar }, imorgon);
    const korAndra = andra.kor();
    await v.tills(await v.jobb(311 + nr));
    assert.deepEqual(await v.slutet(jobb), ['submitted', uppgift, null], `${steg}: ett nytt jobb en dag senare rör inte köpet`);
    const filer = (await v.personfiler()) + LEVERANS[steg].length;
    assert.deepEqual((await v.utfall(await v.bedRedaUt(jobb))).slice(0, 2), ['failed', 'lagring'], steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge), await v.personfiler()], [['submitted', uppgift, null], [], filer], steg);
    assert.deepEqual((await v.utfall(await v.bedRedaUt(jobb))).slice(0, 2), ['succeeded', null], steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['succeeded', uppgift, STEG[steg].krediter], v.ratt(steg)], steg);
    assert.equal(await v.personfiler(), filer, `${steg}: en hämtning till ger samma filer`);
    await andra.stoppa('stopp');
    await korAndra;
  }
  assert.equal(v.tjanst.fragor('bestall'), 3);
});

fall('taken 100 per köp och 400 per dygn prövas före varje anrop, med skickade, oklara och avslutade köp, och utan de äldre än ett dygn', {}, async (v) => {
  void v.slinga(v.koder).kor();
  let nr = 300;
  const byggen = await v.byggPerSteg();
  const provaKop = async (steg: Modellsteg, hogst: number): Promise<boolean> => {
    const fore = v.tjanst.fragor('bestall');
    const { jobb } = await v.kop((nr += 1), steg, { bygge: byggen[steg], hogst });
    const [lage, fel] = await v.utfall(jobb);
    const gick = lage === 'succeeded';
    assert.deepEqual([lage, fel, v.tjanst.fragor('bestall') - fore], gick ? ['succeeded', null, 1] : ['failed', 'leverantor', 0], `${steg} ${hogst}`);
    return gick;
  };
  for (const steg of ALLA) assert.equal(await provaKop(steg, 101), false, `${steg}: mer än ett köp får kosta`);
  assert.equal(await v.anvant(), 0);

  // Köp som redan är gjorda: ett skickat, ett oklart, ett lyckat, ett misslyckat utan känt belopp och ett som är äldre än ett dygn.
  for (const [hogst, lage, uppgift, krediter, slut] of [
    [100, 'submitted', 'tidigare-1', null, null], [100, 'unknown', null, null, null], [100, 'succeeded', 'tidigare-2', 60, '23 hours'],
    [50, 'failed', 'tidigare-3', null, '1 hour'], [100, 'succeeded', 'tidigare-4', 100, '25 hours'],
  ] as const) {
    const id = await v.jobb((nr += 1), { hogst });
    await v.tills(id);
    await v.admin.query(
      `UPDATE studio.purchases SET state = $2, provider_task_id = $3, credits_charged = $4, finished_at = now() - $5::interval WHERE job_id = $1`,
      [id, lage, uppgift, krediter, slut]);
  }
  let anvant = 100 + 100 + 60 + 50;
  for (const steg of ALLA) {
    assert.equal(await v.anvant(), anvant, steg);
    assert.equal(await provaKop(steg, 400 - anvant + 1), false, `${steg}: en kredit för mycket`);
    assert.equal(await provaKop(steg, 400 - anvant), true, `${steg}: precis så mycket som är kvar`);
    anvant += STEG[steg].krediter;
  }
  assert.equal(await v.anvant(), anvant);
  assert.equal(v.tjanst.fragor('bestall'), 3);
});

fall('personens gräns: utan öppen grind, båda ja:en och valda vyer i köpets eget öppna bygge får tjänsten ingenting', { perDygn: 100_000 }, async (v) => {
  const [bara, tillbaka] = [await v.person(202, ['bygga-och-visa']), await v.person(203, ['bygga-och-visa', 'leverantor'])];
  await transaktion(v.studio, (tx) => draTillbaka(tx, { personId: tillbaka, nu: new Date() }));
  let medBevisprov = true;
  /** En jobbkod som inte prövar något själv, så att nej:et kommer ur transaktionen som sparar köpet. */
  const utanEgenProvning: Jobbkod = async (val) => {
    const filer = val.hamtat.payload.filer as string[];
    const underlag = new Map(filer.map((id) => [id, { id, typ: 'image/png', innehall: Buffer.from('prov') }]));
    const tjansten = skapaModelltjanst({ ledning: v.tjanst.ledning, underlag, tider: v.kopval.tider! });
    await skickaTillLeverantor(val, { [MODELLTJANSTEN]: tjansten }, medBevisprov ? { arBevis } : {});
    return { lage: 'klart' };
  };

  type Rad = {
    readonly vad: string; readonly person?: string; readonly stangd?: true;
    /** Det som ändras när bygget finns. Svaret är det som skiljer i payloaden. */
    readonly andra?: (bygge: Provbygge, filer: readonly string[], nr: number) => Promise<Partial<Modellpayload>>;
    /** Felet ur jobbkoden, och ur transaktionen när jobbkoden inte prövar något. */
    readonly fel: readonly [jobbkoden: Felkod | null, transaktionen: Felkod | null];
  };
  const tabell: readonly Rad[] = [
    { vad: 'stängd grind', stangd: true, fel: ['leverantor', 'leverantor'] },
    { vad: 'bara det första ja:et', person: bara, fel: ['samtycke', 'samtycke'] },
    { vad: 'ett återkallat ja', person: tillbaka, fel: ['samtycke', 'samtycke'] },
    { vad: 'beviset för personens ja', andra: async (_bygge, filer) => ({ filer: [nyttId(251), ...filer.slice(1)] }), fel: ['underlag', 'samtycke'] },
    {
      vad: 'beviset för personens ja, som någon har valt som en vy', fel: ['samtycke', 'samtycke'],
      andra: async (bygge, filer) => {
        const [vinkel] = Object.keys(bygge.filer);
        const bevisFilId = await v.vy(bygge.id, bygge.personId, vinkel!);
        // En annan bevisfil än den första, så det blir ett ja till.
        await transaktion(v.studio, (tx) => lamnaSamtycke(tx, {
          personId: bygge.personId, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId, kontoId: ID.konton.scout, nu: new Date(Date.now() - 60_000),
        }));
        return { filer: [bevisFilId, ...filer.slice(1)] };
      },
    },
    {
      vad: 'en vy som inte är vald', fel: ['underlag', 'samtycke'],
      andra: async (bygge, filer) => ({ filer: [...filer.slice(0, -1), await v.vy(bygge.id, bygge.personId, 'hoger-45', false)] }),
    },
    {
      vad: 'ett val som har ändrats sedan köpet godkändes', fel: ['underlag', 'samtycke'],
      andra: async (bygge) => {
        const [vinkel] = Object.keys(bygge.filer);
        await v.vy(bygge.id, bygge.personId, vinkel!);
        return {};
      },
    },
    {
      vad: 'ett annat bygge, hos en annan dealer med samma person', fel: ['underlag', 'samtycke'],
      andra: async (bygge, _filer, nr) => {
        const annat = await v.bygge(nr + 400, bygge.personId, Object.keys(bygge.filer));
        return { bygge: annat.id, filer: Object.values(annat.filer) };
      },
    },
    {
      vad: 'filerna ur ett annat bygge', fel: ['underlag', 'samtycke'],
      andra: async (bygge, _filer, nr) => ({ filer: Object.values((await v.bygge(nr + 400, bygge.personId, Object.keys(bygge.filer))).filer) }),
    },
    {
      vad: 'ett stängt bygge', fel: ['underlag', 'samtycke'],
      andra: async (bygge) => (await transaktion(v.studio, (tx) => stangBygge(tx, bygge.id)), {}),
    },
    { vad: 'ett bygge som inte finns', andra: async () => ({ bygge: nyttId(997) }), fel: ['underlag', 'samtycke'] },
    // Ordningen är stegets, och den prövar bara jobbkoden.
    { vad: 'fel ordning', andra: async (_bygge, filer) => ({ filer: filer.toReversed() }), fel: ['underlag', null] },
    { vad: 'allt på plats', fel: [null, null] },
  ];

  let nr = 300;
  // Transaktionen prövar varje steg på samma sätt, så där räcker ett.
  for (const [vems, koder, stegen] of [['jobbkoden', v.koder, ALLA], ['transaktionen', { 'kopa-vyer': utanEgenProvning }, ['vyer']]] as const) {
    const slinga = v.slinga(koder);
    const kor = slinga.kor();
    for (const { vad, person = v.personId, stangd = false, andra, fel } of tabell) for (const steg of stegen) {
      nr += 1;
      const fore = v.tjanst.fragor('bestall');
      const bygge = await v.bygge(nr, person, STEG[steg].vinklar);
      const payload = await andra?.(bygge, STEG[steg].vinklar.map((vinkel) => bygge.filer[vinkel]!), nr);
      v.oppna(!stangd);
      const { jobb } = await v.kop(nr, steg, { bygge, ...(payload && { payload }) });
      const vantat = fel[vems === 'jobbkoden' ? 0 : 1];
      assert.deepEqual((await v.utfall(jobb)).slice(0, 2), [vantat === null ? 'succeeded' : 'failed', vantat], `${vems}, ${steg}: ${vad}`);
      assert.equal(v.tjanst.fragor('bestall') - fore, vantat === null ? 1 : 0, `${vems}, ${steg}: ${vad}`);
      if (vantat !== null) assert.equal((await v.kopet(jobb))?.uppgift, null, `${vems}, ${steg}: ${vad}`);
    }
    await slinga.stoppa('stopp');
    await kor;
  }
  assert.equal(v.tjanst.bestallningar().length, 3 + 2);

  // Utan svar på om en fil är ett bevis går ingen vy, fast allt annat är på plats.
  medBevisprov = false;
  void v.slinga({ 'kopa-vyer': utanEgenProvning }).kor();
  const { jobb } = await v.kop((nr += 1), 'vyer');
  assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'samtycke']);
  assert.equal(v.tjanst.bestallningar().length, 3 + 2);
});

fall('filer som inte duger och ett misslyckat försök ger ett besked och ett avslutat köp, och ett oläsligt belopp blir aldrig 0', { perDygn: 100_000 }, async (v) => {
  const [ett, tva, tre] = BILDER as [Buffer, Buffer, Buffer];
  const klart = (krediter: unknown, ...leverans: Uint8Array[]): Utfall => ({ status: 'SUCCEEDED', krediter, leverans });
  const trasiga: readonly (readonly [vad: string, steg: Modellsteg, utfall: Utfall, besked: string])[] = [
    ['inte en bild', 'front', klart(12, Buffer.from('prov')), 'duger-inte'],
    ['en för liten bild', 'front', klart(12, await bild(60, 16).png().toBuffer()), 'duger-inte'],
    ['en för stor fil', 'front', klart(12, Buffer.alloc(VYER.storst + 1)), 'duger-inte'],
    ['en filtyp som inte går att spara', 'front', klart(12, await bild(60).gif().toBuffer()), 'duger-inte'],
    ['två bilder i stället för en', 'front', klart(12, ett, tva), 'duger-inte'],
    ['två bilder i stället för tre', 'vyer', klart(12, ett, tva), 'duger-inte'],
    ['samma bild två gånger', 'vyer', klart(12, ett, tva, ett), 'duger-inte'],
    ['en av tre är avhuggen mitt i bilden', 'vyer', klart(12, ett, tva, tre.subarray(0, -40)), 'duger-inte'],
    ['inte en modell', 'yta', klart(30, ett), 'duger-inte'],
    ['en avhuggen modell', 'yta', klart(30, YTAN.subarray(0, -40)), 'duger-inte'],
    ['en modell utan bild', 'yta', klart(30, await modell({ textur: false })), 'duger-inte'],
    ['en modell med skelett', 'yta', klart(30, await modell({ skelett: true })), 'duger-inte'],
    ['en modell med klipp', 'yta', klart(30, await modell({ klipp: true })), 'duger-inte'],
    ['en modell utan trianglar', 'yta', klart(30, await modell({ lage: 1 })), 'duger-inte'],
    ...ALLA.map((steg) => ['tjänsten misslyckades', steg, { status: 'FAILED', krediter: 5 }, 'misslyckades'] as const),
    ['tjänsten avbröt utan att ta betalt', 'yta', { status: 'CANCELED', krediter: 0 }, 'misslyckades'],
  ];
  const byggen = await v.byggPerSteg();
  void v.slinga(v.koder).kor();
  let nr = 300;
  for (const [vad, steg, utfall, besked] of trasiga) {
    v.styrning.egna = { [steg]: utfall };
    const { jobb, bygge } = await v.kop((nr += 1), steg, { bygge: byggen[steg] });
    const filer = await v.personfiler();
    assert.deepEqual(await v.utfall(jobb), ['succeeded', null, besked], `${steg}: ${vad}`);
    assert.deepEqual(await v.slutet(jobb), ['failed', await v.uppgiften(jobb), utfall.krediter], `${steg}: ${vad}`);
    assert.deepEqual([await v.hemma(bygge), await v.personfiler()], [[], filer], `${steg}: ${vad}`);
  }

  for (const steg of ALLA) {
    const fore = await v.anvant();
    v.styrning.egna = { [steg]: klart('gratis', ...LEVERANS[steg]) };
    const { jobb, bygge } = await v.kop((nr += 1), steg, { bygge: byggen[steg], hogst: 70 });
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'leverantor'], steg);
    const uppgift = await v.uppgiften(jobb);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['submitted', uppgift, null], []], steg);
    assert.equal((await v.anvant()) - fore, 70, 'räknas med högsta priset');
    // Tjänsten rättar beloppet, och köpet hämtas hem.
    v.tjanst.slutfor(uppgift, klart(STEG[steg].krediter, ...LEVERANS[steg]));
    assert.equal((await v.utfall(await v.bedRedaUt(jobb)))[0], 'succeeded', steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['succeeded', uppgift, STEG[steg].krediter], v.ratt(steg)], steg);
  }
  assert.equal(v.tjanst.fragor('bestall'), trasiga.length + 3);
});

/** Framsteget när tjänsten säger misslyckat utan ett belopp som går att läsa. Inget tal, så att inget kan visas som 0. */
const OKANT_BELOPP = { steg: 'misslyckades-okant-belopp', tal: {} };

fall('säger tjänsten misslyckat utan ett läsbart belopp avslutas köpet direkt med okänt belopp, aldrig 0, och räknas med högsta priset', {}, async (v) => {
  void v.slinga(v.koder).kor();
  let nr = 300;
  const byggen = await v.byggPerSteg();
  for (const steg of ALLA) for (const [status, krediter] of [['FAILED', undefined], ['CANCELED', '12'], ['FAILED', -1]] as const) {
    const vad = `${steg} ${status} ${krediter}`;
    v.styrning.egna = { [steg]: { status, krediter } };
    const [anvant, filer, fragor] = [await v.anvant(), await v.personfiler(), v.tjanst.fragor('hamta')];
    const { jobb, bygge } = await v.kop((nr += 1), steg, { bygge: byggen[steg] });
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['succeeded', null], vad);
    assert.deepEqual((await jobbraden(v.admin, jobb)).framsteg, OKANT_BELOPP, vad);
    assert.deepEqual(await v.slutet(jobb), ['failed', await v.uppgiften(jobb), null], vad);
    // Den första frågan kom medan tjänsten arbetade. Det första svaret om misslyckat räcker.
    assert.equal(v.tjanst.fragor('hamta') - fragor, 2, vad);
    assert.equal((await v.anvant()) - anvant, STEG[steg].krediter + MARGINAL, vad);
    assert.deepEqual([await v.hemma(bygge), await v.personfiler()], [[], filer], vad);
  }

  // Raderingen av personen kräver att köpet avslutas, också när grinden är stängd.
  v.styrning.egna = { front: { status: 'FAILED', krediter: undefined } };
  v.styrning.arbetar = true;
  const personId = await v.person(211, ['bygga-och-visa', 'leverantor']);
  const fore = v.tjanst.bestallningar().length;
  const { jobb } = await v.kop((nr += 1), 'front', { personId });
  await v.tillsBestalld(fore);
  const { rows } = await v.admin.query<{ label: string }>('SELECT label FROM studio.persons WHERE id = $1', [personId]);
  await borjaRaderingen(v.studio, personId, rows[0]!.label);
  v.oppna(false);
  v.styrning.arbetar = false;
  assert.deepEqual(await v.utfall(jobb), ['succeeded', null, OKANT_BELOPP.steg]);
  assert.deepEqual(await v.slutet(jobb), ['failed', await v.uppgiften(jobb), null]);
  assert.equal(v.tjanst.fragor('bestall'), 10);
});

fall('ett tappat svar och ett avbrott före avslutet: red-ut-kop avslutar ett misslyckat köp med okänt belopp en gång, utan ett andra köp', {}, async (v) => {
  const sluttid = async (db: Pick<typeof v.admin, 'query'>, jobb: string): Promise<Date | null> =>
    (await db.query<{ slut: Date | null }>('SELECT finished_at AS slut FROM studio.purchases WHERE job_id = $1', [jobb])).rows[0]!.slut;
  /** Köpets jobb dör när svaret om misslyckat är hämtat men inget är avslutat. */
  const dor = (kod: Jobbkod): Jobbkod => async (val) => {
    await kod(val);
    throw new Jobbstopp('lagring');
  };
  let kopet = '';
  let gang = 0;
  let forsta: Date | null = null;
  /** Varannan gång dör den i transaktionen efter avslutet. Varannan får den samma svar två gånger och avslutar båda gångerna. */
  const redar: Jobbkod = async (val) => {
    const hamta = async () => {
      const svar = await v.koder['red-ut-kop']!(val);
      assert.ok(svar.lage === 'klart' && svar.las);
      return svar.las;
    };
    const dorEfter = (gang += 1) % 2 === 1;
    const avslut = [await hamta(), await hamta()];
    return {
      lage: 'klart',
      async las(tx) {
        await avslut[0]!(tx);
        forsta = await sluttid(tx, kopet);
        assert.ok(forsta, 'köpet är avslutat i transaktionen');
        if (dorEfter) throw new Jobbstopp('databas');
        // Nästa avslut har en senare klocka, så att en ny sluttid hade synts.
        await vanta(20);
        await avslut[1]!(tx);
      },
    };
  };
  void v.slinga({ 'kopa-vyer': dor(v.koder['kopa-vyer']!), 'kopa-yta': dor(v.koder['kopa-yta']!), 'red-ut-kop': redar }).kor();

  for (const [nr, steg] of ALLA.entries()) {
    v.styrning.egna = { [steg]: { status: 'FAILED', krediter: undefined } };
    v.tjanst.styr('bestall', { satt: 'tappa' });
    const fore = await v.anvant();
    const { jobb, bygge } = await v.kop(301 + nr, steg);
    kopet = jobb;
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'lagring'], steg);
    const uppgift = await v.uppgiften(jobb);
    const oppet = async (): Promise<void> => {
      assert.deepEqual([await v.slutet(jobb), await sluttid(v.admin, jobb)], [['submitted', uppgift, null], null], steg);
      assert.equal((await v.anvant()) - fore, STEG[steg].krediter + MARGINAL, `${steg}: räknas med högsta priset`);
    };
    await oppet();

    assert.deepEqual(await v.utfall(await v.bedRedaUt(jobb)), ['failed', 'databas', 'vantar'], steg);
    await oppet();

    assert.deepEqual(await v.utfall(await v.bedRedaUt(jobb)), ['succeeded', null, OKANT_BELOPP.steg], steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['failed', uppgift, null], []], steg);
    assert.deepEqual(await sluttid(v.admin, jobb), forsta, `${steg}: den första sluttiden står kvar`);
    assert.equal((await v.anvant()) - fore, STEG[steg].krediter + MARGINAL, steg);
    await assert.rejects(v.bedRedaUt(jobb), (fel) => fel instanceof JobbFel && fel.kod === 'saknas', steg);
  }
  assert.deepEqual([v.tjanst.fragor('bestall'), v.tjanst.bestallningar().length], [3, 3]);
});

/** En textrad i en PNG, som ett bildprogram skriver den. Den läggs efter bildens huvud, som alltid är 33 byte. */
function medTextrad(png: Buffer, text: string): Buffer {
  const innehall = Buffer.from(`tEXtAuthor\0${text}`, 'latin1');
  const [langd, summa] = [Buffer.alloc(4), Buffer.alloc(4)];
  langd.writeUInt32BE(innehall.byteLength - 4);
  summa.writeUInt32BE(crc32(innehall));
  return Buffer.concat([png.subarray(0, 33), langd, innehall, summa, png.subarray(33)]);
}

fall('bilderna går iväg utan sina uppgifter: inget namn, ingen plats, ingen text, och vridna rätt', {}, async (v) => {
  const NAMNET = 'Provperson A';
  // 64 gånger 40 punkter som ska vridas ett kvarts varv.
  const med = (typ: 'png' | 'jpeg' | 'webp', ljus: number) => sharp({ create: { width: 64, height: 40, channels: 3, background: { r: ljus, g: 90, b: 40 } } })
    .withExif({ IFD0: { ImageDescription: NAMNET, Artist: NAMNET }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '59/1 20/1 0/1' } })
    .withXmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="${NAMNET}"/></rdf:RDF></x:xmpmeta>`)
    .withMetadata({ orientation: 6 }).toFormat(typ).toBuffer();
  const bilder = [
    ['rakt-fram', 'image/jpeg', await med('jpeg', 60)], ['hoger-25', 'image/png', await med('png', 90)], ['hoger-45', 'image/webp', await med('webp', 120)],
    // Det som står efter bildens slut följer inte heller med.
    ['vanster-25', 'image/png', medTextrad(BILDER[1]!, NAMNET)], ['vanster-45', 'image/jpeg', Buffer.concat([await bild(150).jpeg().toBuffer(), Buffer.from(NAMNET)])],
  ] as const;
  const bygge = await v.bygge(401, v.personId, STEG.front.vinklar);
  const filer: Record<string, string> = {};
  for (const [vinkel, typ, innehall] of bilder) {
    assert.ok(innehall.includes(NAMNET), `${vinkel}: provbilden bär namnet`);
    filer[vinkel] = await v.vy(bygge.id, bygge.personId, vinkel, true, { typ, innehall });
  }
  void v.slinga(v.koder).kor();
  const { jobb, payload } = await v.kop(301, 'front', { bygge: { ...bygge, filer } });
  assert.equal((await v.utfall(jobb))[0], 'succeeded');

  assert.deepEqual(v.skickat.map(({ id, typ }) => [id, typ]), payload.filer.map((id, nr) => [id, bilder[nr]![1]]));
  for (const [nr, { typ, innehall }] of v.skickat.entries()) {
    const [vinkel] = bilder[nr]!;
    assert.ok(!Buffer.from(innehall).includes('Provperson'), `${vinkel}: namnet gick till tjänsten`);
    const { format, width, height, exif, xmp, iptc, icc, comments, orientation } = await sharp(innehall).metadata();
    assert.deepEqual([exif, xmp, iptc, icc, comments, orientation], Array.from({ length: 6 }, () => undefined), vinkel);
    assert.deepEqual([`image/${format}`, width, height], nr < 3 ? [typ, 40, 64] : [typ, 64, 64], vinkel);
  }
  // Originalet i lagret är orört.
  assert.deepEqual(await v.lagrad(filer['rakt-fram']!), bilder[0][2]);
});

fall('är tjänsten upptagen eller nere en stund frågar jobbet vidare, och köpet blir klart med en beställning', {}, async (v) => {
  void v.slinga(v.koder).kor();
  for (const [nr, steg] of ALLA.entries()) {
    const upptagen = [503, 429, 502, 503, 408, 500, 425].map((status): Satt => ({ satt: 'svara', status, kropp: { error: 'fel' } }));
    v.tjanst.styr('hamta', ...upptagen);
    v.tjanst.styr('fil', ...upptagen);
    const { jobb, bygge } = await v.kop(301 + nr, steg);
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['succeeded', null], steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['succeeded', await v.uppgiften(jobb), STEG[steg].krediter], v.ratt(steg)], steg);
  }
  assert.equal(v.tjanst.fragor('bestall'), 3);
});

fall('stängs grinden medan tjänsten arbetar hämtas inget hem, köpet står kvar med sitt nummer, och det går att hämta när den är öppen igen', {}, async (v) => {
  void v.slinga(v.koder).kor();
  for (const [nr, steg] of ALLA.entries()) {
    v.oppna(true);
    v.styrning.arbetar = true;
    const { jobb, bygge } = await v.kop(301 + nr, steg);
    await v.tillsBestalld(nr);
    v.oppna(false);
    const [filer, fragor] = [await v.personfiler(), v.tjanst.fragor('fil')];
    v.styrning.arbetar = false;
    assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'leverantor'], steg);
    const uppgift = await v.uppgiften(jobb);
    // Inte heller den som reder ut köpet får hem något.
    assert.deepEqual((await v.utfall(await v.bedRedaUt(jobb))).slice(0, 2), ['failed', 'leverantor'], steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge), await v.personfiler()], [['submitted', uppgift, null], [], filer], steg);
    assert.equal(v.tjanst.fragor('fil'), fragor, `${steg}: ingen fil laddas ned`);

    v.oppna(true);
    assert.deepEqual((await v.utfall(await v.bedRedaUt(jobb))).slice(0, 2), ['succeeded', null], steg);
    assert.deepEqual([await v.slutet(jobb), await v.hemma(bygge)], [['succeeded', uppgift, STEG[steg].krediter], v.ratt(steg)], steg);
  }
  assert.equal(v.tjanst.fragor('bestall'), 3);

  // Är den stängd från början läses inte ens bilderna ur lagret. Här saknas en, och det märks inte.
  v.oppna(false);
  const bygge = await v.bygge(402, v.personId, STEG.front.vinklar);
  const borta = await v.vy(bygge.id, bygge.personId, 'rakt-fram', true, { lagrat: null });
  const { jobb } = await v.kop(311, 'front', { bygge: { ...bygge, filer: { ...bygge.filer, 'rakt-fram': borta } } });
  assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'leverantor']);
  assert.equal(v.tjanst.fragor('bestall'), 3);
});

fall('drar tjänsten mer än det godkända sparas det verkliga beloppet, och framsteget säger hur mycket det blev över', { perDygn: 100_000 }, async (v) => {
  void v.slinga(v.koder).kor();
  let nr = 300;
  for (const steg of ALLA) {
    const hogst = STEG[steg].krediter + MARGINAL;
    for (const [krediter, status, slut, framsteg] of [
      [hogst, 'SUCCEEDED', 'succeeded', null],
      [hogst + 1, 'SUCCEEDED', 'succeeded', { steg: 'over-priset', tal: { krediter: hogst + 1, over: 1 } }],
      [170, 'SUCCEEDED', 'succeeded', { steg: 'over-priset', tal: { krediter: 170, over: 170 - hogst } }],
      [170, 'FAILED', 'failed', { steg: 'misslyckades', tal: { krediter: 170, over: 170 - hogst } }],
    ] as const) {
      v.styrning.egna = { [steg]: { status, krediter, leverans: LEVERANS[steg] } };
      const fore = await v.anvant();
      const { jobb, bygge } = await v.kop((nr += 1), steg);
      assert.equal((await v.utfall(jobb))[0], 'succeeded', `${steg} ${krediter}`);
      assert.deepEqual(await v.slutet(jobb), [slut, await v.uppgiften(jobb), krediter], `${steg} ${krediter}`);
      const last = (await jobbraden(v.admin, jobb)).framsteg;
      // Inom priset är det sista framsteget bara det som hann skrivas på vägen.
      if (framsteg) assert.deepEqual(last, framsteg, `${steg} ${krediter}`);
      else assert.ok(!JSON.stringify(last).includes('over'), `${steg} ${krediter}`);
      assert.deepEqual(await v.hemma(bygge), slut === 'succeeded' ? v.ratt(steg) : [], `${steg} ${krediter}`);
      assert.equal((await v.anvant()) - fore, krediter, 'dygnets tak räknar det som verkligen drogs');
    }
  }
  assert.equal(v.tjanst.fragor('bestall'), 12);
});

fall('tas ja:et tillbaka eller raderas personen medan tjänsten arbetar: köpet avslutas, tjänsten går att tömma, och inget sparas om den raderade', {}, async (v) => {
  void v.slinga(v.koder).kor();
  let nr = 300;
  for (const hur of ['tillbaka', 'raderas'] as const) for (const steg of ALLA) {
    nr += 1;
    v.styrning.arbetar = true;
    const personId = await v.person(nr - 90, ['bygga-och-visa', 'leverantor']);
    const fore = v.tjanst.bestallningar().length;
    const { jobb, bygge } = await v.kop(nr, steg, { personId });
    await v.tillsBestalld(fore);
    if (hur === 'tillbaka') await transaktion(v.studio, (tx) => draTillbaka(tx, { personId, nu: new Date() }));
    else {
      const { rows } = await v.admin.query<{ label: string }>('SELECT label FROM studio.persons WHERE id = $1', [personId]);
      await borjaRaderingen(v.studio, personId, rows[0]!.label);
    }
    const filer = await v.personfiler();
    // En stängd grind hindrar inte att köpet avslutas: raderingen kräver det, och inget hämtas hem.
    if (hur === 'raderas' && steg === 'yta') v.oppna(false);
    v.styrning.arbetar = false;

    const [lage, fel, besked] = await v.utfall(jobb);
    assert.deepEqual([lage, fel], ['succeeded', null], `${hur}, ${steg}`);
    const uppgift = await v.uppgiften(jobb);
    const [slut, nummer, krediter] = await v.slutet(jobb);
    assert.deepEqual([nummer, krediter], [uppgift, STEG[steg].krediter], `${hur}, ${steg}`);
    if (hur === 'tillbaka') assert.deepEqual([slut, await v.hemma(bygge)], ['succeeded', v.ratt(steg, personId)], steg);
    else {
      assert.ok(['succeeded', 'failed'].includes(slut), slut);
      assert.deepEqual([besked, await v.hemma(bygge), await v.personfiler()], ['sparas-inte', [], filer], steg);
    }
    // Det som ligger hos tjänsten går att ta bort, också utan ja:et.
    assert.deepEqual(await v.nyKlient().radera(uppgift, ALDRIG), { raderaStatus: 204, hamtaStatus: 404 }, `${hur}, ${steg}`);

    // Ett nytt köp av samma person kommer inte fram.
    if (hur === 'raderas') continue;
    const igen = await v.kop(nr + 50, steg, { bygge });
    assert.deepEqual((await v.utfall(igen.jobb)).slice(0, 2), ['failed', 'samtycke'], steg);
  }
  assert.equal(v.tjanst.fragor('bestall'), 6);
});

fall('utan miljövärden, koppling eller svar på vad som är ett bevis svarar jobbet leverantor före allt annat, och inget skickas', {}, async (v) => {
  const { koppling: _, ...utanKoppling } = v.kopval;
  const { arBevis: __, ...utanBevisprov } = v.kopval;
  const byggen = await v.byggPerSteg();
  let nr = 300;
  for (const [vad, varden, koder] of [
    ['ingen adress', { nyckel: ATKOMST.nyckel }, v.koder], ['ingen nyckel', { adress: ATKOMST.adress }, v.koder], ['ingenting', null, v.koder],
    ['ingen koppling', ATKOMST, { 'kopa-vyer': skapaKopaVyer(utanKoppling), 'kopa-yta': skapaKopaYta(utanKoppling) }],
    ['inget svar på vad som är ett bevis', ATKOMST, { 'kopa-vyer': skapaKopaVyer(utanBevisprov), 'kopa-yta': skapaKopaYta(utanBevisprov) }],
    // Det är de här som körs i drift.
    ['kodens egna jobb', ATKOMST, JOBBKODER],
  ] as const) {
    v.miljo(varden);
    const slinga = v.slinga(koder);
    const kor = slinga.kor();
    for (const steg of ALLA) for (const payload of [{}, { filer: [] }]) {
      const { jobb } = await v.kop((nr += 1), steg, { bygge: byggen[steg], payload });
      assert.deepEqual((await v.utfall(jobb)).slice(0, 2), ['failed', 'leverantor'], `${vad}, ${steg}`);
      const kopet = await v.kopet(jobb);
      assert.ok(kopet?.uppgift === null && ['approved', 'failed'].includes(kopet.lage), `${vad}, ${steg}`);
    }
    await slinga.stoppa('stopp');
    await kor;
  }
  for (const fraga of ['bestall', 'leta', 'hamta', 'radera', 'fil'] as const) assert.equal(v.tjanst.fragor(fraga), 0, fraga);
});
