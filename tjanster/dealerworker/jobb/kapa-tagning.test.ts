// Jobbet kapa-tagning som rollen dealerworker i PGlite, med riktiga mappar och båda lagren på disken. Filmläsningen ges av provet, så
// här behövs ingen FFmpeg: den provas i prov/klick/startat/film. Det som skyddas: en publik fil har alltid ett klipp som raderingen av
// personen hittar, och ett avbrott var som helst ger till sist ett klipp per led. Personerna, listorna och filmerna är påhittade.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type BlobKlient, filsokvag, registreraFil, skapaPrivatLager, skapaPubliktLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, type Koder, koa } from '@scout/grund-jobb';
import { MATT } from '@scout/innehall-bord/matt';
import { kapgeneration, KAPSATT } from '@scout/innehall-filmklipp/generation';
import { type Kapjobb, kapmal } from '@scout/innehall-filmklipp/kapjobb';
import { tillTal } from '@scout/innehall-filmklipp/kapskal';
import { klippId } from '@scout/innehall-filmklipp/klippid';
import { lasDealernsKartfilmer, sparaSnitt, sparaTagning, taBortTagning } from '@scout/innehall-filmklipp/lagring';
import { foreslaSnitt, type Snitt, type Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { sparaPaketlistan, sparaRorelse } from '@scout/innehall-rorelser/lagring';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { fastId } from '@scout/innehall-scener/rader';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import type { kapaFilmen } from '../film/kapa.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { borjaRaderingen, type Jobbfacit, jobbraden, laggInUnderlag } from '../prov/hjalp.ts';
import { grinden, nyPersonMedJa, nyttId } from '../prov/hjalp-leverantor.ts';
import { avtryck, HELA, KAPADE, rorelseUr } from '../prov/pahittade-rorelser.ts';
import { type Jobbkod, Jobbstopp, type Klipplager } from '../typer.ts';
import { JOBBKODER } from './index.ts';
import { skapaKapaTagning } from './kapa-tagning.ts';
import { rorelseId } from './provets-rorelser.ts';
import { raknaKort } from './rakna-kort.ts';
import type { oppnaSparkalla } from './sparkalla.ts';

/** Bokstaven gör att inget id är fixturens. */
const egetId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const [DEALER, ANNAN, MED_PERSON] = [egetId(701), egetId(702), egetId(703)];
const PERSON = nyttId(301);
const av = ID.konton.scout;
const GRONT = { form: 1, kolumner: 1, rader: 1, farger: [0, 177, 64] } as const;
type Kapa = typeof kapaFilmen;
type Oppna = typeof oppnaSparkalla;
type Skrivning = { readonly path: string; readonly nr: number; readonly nar: 'före' | 'efter' };

const ALLA_RADER = new Map([...HELA.rader, ...KAPADE.rader].map((rad) => [rad.avtryck, rad]));
const paketfel = (): Error => Object.assign(new Error('klippet finns inte'), { name: 'Paketfel' });
/** Rörelserna ur de påhittade listorna. Filmerna i `utan` saknas i paketet. */
const spar = (...utan: readonly number[]): Oppna => async () => async () => ({
  klipp(film) {
    const rad = ALLA_RADER.get(film);
    if (!rad || utan.some((nr) => avtryck(nr) === film)) throw paketfel();
    return rorelseUr(rad);
  },
  helGiv: () => assert.fail('ett led är aldrig en hel giv'),
});
/** Filmläsningen: samma led ger samma byte. `lasta` är leden som varje läsning bad om. */
function kapar(film: (nr: number) => Uint8Array | null | Promise<Uint8Array | null> = (nr) => Buffer.from(`klipp ${nr}`)): { kapa: Kapa; lasta: number[][] } {
  const lasta: number[][] = [];
  return {
    lasta,
    async kapa(_fil, { led }, _korning, klart) {
      lasta.push(led.map(({ nr }) => nr));
      for (const { nr } of led) await klart(nr, await film(nr));
    },
  };
}
const ingen: Kapa = async () => assert.fail('filmen läses inte');
const utfall = ({ lage, forsok, fel }: Jobbfacit): unknown[] => [lage, forsok, fel];
/** Det sista framsteget, med talen som de står i kön. */
const framsteget = (tal: Record<string, number>) => ({ steg: 'klipper', tal: { satt: KAPSATT, ...tal } });

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-kapning-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  await nyPersonMedJa({ admin, studio }, 301, 'Provperson A', ['bygga-och-visa']);
  const nyDealer = async (id: string, person: string | null): Promise<void> => void (await admin.query(
    "INSERT INTO studio.dealers (id, slug, label, kind, person_id) VALUES ($1, $2, 'Provdealer', 'film', $3)", [id, `prov-${id.slice(-3)}`, person]));
  for (const [id, person] of [[DEALER, null], [ANNAN, null], [MED_PERSON, PERSON]] as const) await nyDealer(id, person);

  /** Ett prov kan fälla en fråga, och göra något före och efter varje fil som läggs i det publika lagret. Filerna räknas från 1. */
  const krokar = { vidFraga: (_sql: string): void => {}, vidSkrivning: (async () => {}) as (en: Skrivning) => Promise<void> };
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
  const klippens = async (): Promise<Set<string>> => new Set((await admin.query<{ path: string }>(
    'SELECT a.path FROM studio.film_clips c JOIN studio.assets a ON a.id IN (c.film_asset_id, c.track_asset_id)')).rows.map(({ path }) => path));
  const skrivna: string[] = [];
  /** Filer som lades upp utan att klippet fanns. Jobbet sväljer lagrets fel, så de samlas här. */
  const foreKlippet: string[] = [];
  let skrivning = 0;
  const klient: BlobKlient = {
    ...lokal,
    async put(path, innehall, val) {
      assert.equal(val.access, 'public', 'jobbet skriver inget i det privata lagret');
      assert.equal(val.livslangdSek, 3600, 'en kopia ute på nätet är borta inom en timme');
      if (!(await klippens()).has(path)) foreKlippet.push(path);
      const nr = (skrivning += 1);
      await krokar.vidSkrivning({ path, nr, nar: 'före' });
      const svar = await lokal.put(path, innehall, val);
      skrivna.push(path);
      await krokar.vidSkrivning({ path, nr, nar: 'efter' });
      return svar;
    },
  };
  const val = { klient: async () => klient, nyckel: () => 'lokal' };
  const publika = (): string[] => {
    const mapp = join(filer, 'public');
    if (!existsSync(mapp)) return [];
    return readdirSync(mapp, { recursive: true, encoding: 'utf8' }).filter((en) => statSync(join(mapp, en)).isFile()).map((en) => en.replaceAll('\\', '/')).sort();
  };
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const omvarld: Omvarld = {
    db, mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider: TIDER,
    privat: (cacheMapp) => skapaPrivatLager({ ...val, cacheMapp }),
    offentligt: { publikt: skapaPubliktLager(val), adressenNekar: async (path) => !existsSync(join(filer, 'public', path)) },
  };
  let nasta = 710;

  const v = {
    admin, studio, worker, krokar, skrivna, publika, nyDealer, publikMapp: join(filer, 'public'),
    publikaRader: async (): Promise<number | null> => (await admin.query("SELECT FROM studio.assets WHERE store = 'public' AND kind = 'filmklipp'")).rowCount,
    bort: (path: string): Promise<void> => rm(join(filer, 'public', path)),
    nollstall(): void {
      skrivning = 0;
      krokar.vidFraga = () => {};
      krokar.vidSkrivning = async () => {};
    },
    /** En läst tagning med sitt snitt. Snittet följer filmerna i `foljd`, en bit per film. */
    async tagningen(val: { lista?: Lista; foljd?: readonly number[]; dealer?: string; personId?: string | null; uppgift?: Partial<Tagningsuppgift>; andra?: (snitt: Snitt) => Snitt } = {}): Promise<Kapjobb> {
      const { lista = HELA, foljd = [1, 3, 5], dealer = DEALER, personId = null, uppgift = {}, andra = (snitt) => snitt } = val;
      const original = egetId((nasta += 1));
      const innehall = Buffer.from(`film ${original}`);
      const sha256 = createHash('sha256').update(innehall).digest('hex');
      const path = filsokvag('filmklipp', original, sha256, 'video/mp4');
      await lokal.put(path, innehall, { access: 'private', contentType: 'video/mp4', nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
      await transaktion(admin, (tx) => registreraFil(tx, { id: original, slag: 'filmklipp', store: 'blob', path, sha256, bytes: innehall.byteLength, contentType: 'video/mp4', personId }));
      const avtrycken = lista === LISTA ? foljd.map((nr) => LISTA.rader[nr]!.avtryck) : foljd.map(avtryck);
      const rutor = avtrycken.reduce((summa, ett) => summa + lista.rader.find((rad: Rad) => rad.avtryck === ett)!.rutor - 1, 1);
      const { snitt, brister } = foreslaSnitt(lista, avtrycken, { forsta: 0, sista: rutor - 1 });
      assert.deepEqual(brister, []);
      const { id } = await transaktion(worker, async (tx) => {
        const sparad = await sparaTagning(tx, {
          dealerId: dealer, bestallningId: null, original, bearbetad: null, av,
          uppgift: {
            metod: personId === null ? 'docka-filmad' : 'filmad-person', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor, bilderPerSekund: 24,
            bild: { bredd: 1920, hojd: 1080 }, kort: 'syns-inte', gront: GRONT, ...uppgift,
          },
        });
        await sparaSnitt(tx, { tagningId: sparad.id, version: 1, snitt: andra(snitt!), av });
        return sparad;
      });
      return { dealer, tagning: id, version: 1 };
    },
    /** Köar som studion gör, med dealerns bevis. */
    async koa(jobb: Kapjobb, payload: Koder = jobb): Promise<string> {
      const nu = new Date();
      return (await transaktion(studio, async (tx) => koa(tx, {
        typ: 'kapa-tagning', payload, bestallning: null, mal: kapmal(jobb), person: await dealerbevis(tx, { dealerId: jobb.dealer, andamal: 'bygga', nu }),
        efter: null, skapadAv: av, nu,
      }))).jobb.id;
    },
    /** Ett försök som i slingan. Loggen får aldrig bära ett namn eller en sökväg, och varje publik fil ska ha sitt klipp. */
    async varv(jobbId: string, kapa: Kapa = kapar().kapa, val: { oppna?: Oppna; stopp?: AbortSignal; kod?: Jobbkod<Klipplager> } = {}): Promise<Jobbfacit> {
      const { oppna = spar(), stopp = new AbortController().signal, kod = skapaKapaTagning({ kapa, oppna }) } = val;
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: ['kapa-tagning'], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      await korForsok(omvarld, hamtat, kod, stopp);
      await v.ingenUtanRad();
      return jobbraden(admin, jobbId);
    },
    async ingenUtanRad(): Promise<void> {
      for (const hemligt of ['Provperson', 'filmklipp/', rot]) assert.ok(!logg.join('\n').includes(hemligt), 'loggen bär ett namn eller en sökväg');
      assert.deepEqual(foreKlippet, [], 'filen läggs upp före sitt klipp');
      const rader = await klippens();
      for (const path of publika()) assert.ok(rader.has(path), 'en publik fil utan klipp');
    },
    /** Klippen ur tagningen, i ledens ordning. `ligger` säger om alla klippets filer är i lagret. */
    async klippen({ tagning }: Kapjobb): Promise<{ led: number; film: string; spar: string | null; ligger: boolean }[]> {
      const { rows } = await admin.query<{ led: number; film: string; spar: string | null }>(
        `SELECT c.cut_position AS led, f.path AS film, s.path AS spar FROM studio.film_clips c JOIN studio.assets f ON f.id = c.film_asset_id
         LEFT JOIN studio.assets s ON s.id = c.track_asset_id WHERE c.take_id = $1 ORDER BY c.cut_position`, [tagning]);
      const lagret = new Set(publika());
      return rows.map((rad) => ({ ...rad, ligger: lagret.has(rad.film) && (rad.spar === null || lagret.has(rad.spar)) }));
    },
    /** Ett klipp per led, och alla har sina filer. */
    async allaKlara(jobb: Kapjobb, leden: readonly number[], vad: string): Promise<void> {
      const klippen = await v.klippen(jobb);
      assert.deepEqual(klippen.map(({ led, ligger }) => [led, ligger]), leden.map((led) => [led, true]), vad);
      assert.equal(new Set(klippen.map(({ film }) => film)).size, leden.length, vad);
    },
    /** Raderingen av personen, varv för varv tills den är klar. */
    async radera(jobbId: string, varv: number): Promise<string> {
      for (let nr = 1; ; nr += 1) {
        await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
        const hamtat = await hamta(db, { typer: ['radera-person'], arbetare: mappar.arbetare, nu: new Date() });
        assert.equal(hamtat?.id, jobbId);
        assert.equal(await korForsok(omvarld, hamtat, JOBBKODER['radera-person']!, new AbortController().signal), true);
        const { lage } = await jobbraden(admin, jobbId);
        if (nr === varv || lage !== 'queued') return lage;
      }
    },
  };
  return v;
}

test('varje led blir ett klipp i det publika lagret, ur två påhittade listor med andra handlingar, platser och ankare', async (t) => {
  const v = await varld(t);
  for (const [lista, foljd, dealer] of [[HELA, [1, 3, 4, 5], DEALER], [KAPADE, [17, 19, 20, 21], ANNAN]] as const) {
    v.nollstall();
    const jobb = await v.tagningen({ lista, foljd, dealer });
    const { rows: [tagningen] } = await v.admin.query<{ snitt: Snitt; original: string }>(
      'SELECT s.cuts AS snitt, t.original_asset_id AS original FROM studio.film_takes t JOIN studio.film_take_cuts s ON s.take_id = t.id WHERE t.id = $1', [jobb.tagning]);
    const { snitt, original } = tagningen!;
    const forsok = await v.varv(await v.koa(jobb), async (fil, val, { mapp, tid }, klart) => {
      assert.equal(await readFile(fil, 'utf8'), `film ${original}`, 'filmen är hämtad');
      assert.ok(fil.startsWith(mapp), 'i jobbets mapp');
      assert.equal(tid, 1_800_000);
      assert.deepEqual(val, {
        gront: GRONT, bild: { bredd: 1280, hojd: 720 }, bilderPerSekund: 24, led: snitt.led.map(({ forsta, sista }, i) => ({ nr: i + 1, forsta, sista })),
      });
      await kapar().kapa(fil, val, { mapp, tid }, klart);
    });
    assert.deepEqual(utfall(forsok), ['succeeded', 1, null]);
    assert.deepEqual(forsok.framsteg, framsteget({ klara: 4, alla: 4 }));
    await v.allaKlara(jobb, [1, 2, 3, 4], 'alla leden');

    const generation = kapgeneration(jobb.tagning);
    const raderna = (await v.admin.query(
      `SELECT c.*, f.content_type AS filmtyp, s.content_type AS spartyp, f.person_id AS filmperson, s.person_id AS sparperson, s.path AS sparvag, f.path AS filmvag
       FROM studio.film_clips c JOIN studio.assets f ON f.id = c.film_asset_id LEFT JOIN studio.assets s ON s.id = c.track_asset_id
       WHERE c.take_id = $1 ORDER BY c.cut_position`, [jobb.tagning])).rows;
    for (const [i, led] of snitt.led.entries()) {
      const rad = raderna[i]!;
      const raknat = raknaKort(led, rorelseUr(ALLA_RADER.get(led.rorelse!.avtryck)!), 24)!;
      assert.deepEqual(
        [rad.id, rad.action, rad.seat, rad.hand, rad.card, rad.start_anchor, rad.end_anchor, rad.first_frame, rad.last_frame, rad.release_frame, rad.handover_frame],
        [klippId({ tagning: jobb.tagning, version: 1, led: i + 1, generation }), led.handling, led.plats, led.hand, led.kort, led.fran.namn, led.till.namn, led.forsta, led.sista,
          raknat.slappruta, null],
      );
      assert.deepEqual(
        [rad.generation, rad.transparency, rad.crop, rad.rights, rad.review, rad.original_asset_id, rad.filmtyp, rad.filmperson, rad.sparperson, rad.motion_id],
        [generation, 'mask', { bild: { bredd: 1280, hojd: 720 }, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild } }, 'unclear', 'pending', original, 'video/mp4', null, null, null],
      );
      assert.equal(rad.spartyp, led.kort === null ? null : 'application/json');
      if (led.kort === null) continue;
      const filen = await readFile(join(v.publikMapp, rad.sparvag as string), 'utf8');
      assert.deepEqual(JSON.parse(filen), JSON.parse(JSON.stringify(raknat.spar)));
      assert.ok(v.skrivna.indexOf(rad.sparvag as string) < v.skrivna.indexOf(rad.filmvag as string), 'spåret ligger där före filmen');
    }
    // Kartan i studion ser dem, och de är inte granskade.
    assert.equal((await lasDealernsKartfilmer(v.studio, dealer)).length, 4);
  }
});

// Ett avbrott var som helst --------------------------------------------------------------------------------------------

/** Leden [1, 3, 5] blir fem filer: filmen i led 1, och spåret och filmen i led 2 och 3. */
const FILER = 5;
const LEDEN = [1, 2, 3];

test('ett fel eller ett stopp var som helst ger till sist ett klipp per led, och varje fil läggs upp en gång', async (t) => {
  const v = await varld(t);
  /** Ett försök som bryts, och sedan ett som går. `direkt` är sant när felet inte hindrade något. */
  const prova = async (vad: string, bryt: (stopp: AbortController) => void, direkt = false): Promise<void> => {
    v.nollstall();
    const fore = v.skrivna.length;
    const jobb = await v.tagningen();
    const id = await v.koa(jobb);
    const stopp = new AbortController();
    bryt(stopp);
    const forst = await v.varv(id, kapar().kapa, { stopp: stopp.signal });
    assert.equal(forst.lage, direkt ? 'succeeded' : 'queued', vad);
    v.nollstall();
    const { lasta, kapa } = kapar();
    if (!direkt) {
      const klara = (await v.klippen(jobb)).filter(({ ligger }) => ligger).map(({ led }) => led);
      assert.equal((await v.varv(id, kapa)).lage, 'succeeded', vad);
      const saknades = LEDEN.filter((nr) => !klara.includes(nr));
      assert.deepEqual(lasta, saknades.length > 0 ? [saknades] : [], `${vad}: bara leden som saknades`);
    }
    await v.allaKlara(jobb, LEDEN, vad);
    assert.equal(v.skrivna.length - fore, FILER, `${vad}: varje fil en gång`);
    assert.deepEqual((await jobbraden(v.admin, id)).framsteg, framsteget({ klara: 3, alla: 3 }), vad);
  };
  for (const nr of LEDEN) {
    await prova(`raderna för klipp ${nr}`, () => {
      let gang = 0;
      v.krokar.vidFraga = (sql) => {
        if (sql.includes('INSERT INTO studio.film_clips') && (gang += 1) === nr) throw Object.assign(new Error('databasen svarar inte'), { code: '08006' });
      };
    });
  }
  for (let nr = 1; nr <= FILER; nr += 1) {
    for (const nar of ['före', 'efter'] as const) {
      const vid = (gor: () => void) => async (en: Skrivning): Promise<void> => {
        if (en.nr === nr && en.nar === nar) gor();
      };
      // Kom filen fram är den gjord, också när svaret uteblev.
      await prova(`felet ${nar} fil ${nr}`, () => {
        v.krokar.vidSkrivning = vid(() => {
          throw new Error('nätet svarar inte');
        });
      }, nar === 'efter');
      await prova(`stoppet ${nar} fil ${nr}`, (stopp) => {
        v.krokar.vidSkrivning = vid(() => stopp.abort(new Jobbstopp('stoppad')));
      });
    }
  }
});

test('efter tre försök som faller, och efter ett jobb som dog, gör nästa bara det som saknas', async (t) => {
  const v = await varld(t);
  const faller = (fore: number) => async ({ nar }: Skrivning): Promise<void> => {
    if (nar === 'före' && v.skrivna.length - fore === 2) throw new Error('nätet svarar inte');
  };
  const trott = await v.tagningen();
  const id = await v.koa(trott);
  v.krokar.vidSkrivning = faller(0);
  for (const facit of [['queued', 1, 'lagring'], ['queued', 2, 'lagring'], ['failed', 3, 'lagring']]) assert.deepEqual(utfall(await v.varv(id)), facit);
  assert.deepEqual((await v.klippen(trott)).map(({ led, ligger }) => [led, ligger]), [[1, true], [2, false]], 'raden finns, men inte filmen');
  v.nollstall();
  const igen = kapar();
  assert.equal((await v.varv(await v.koa(trott), igen.kapa)).lage, 'succeeded');
  assert.deepEqual(igen.lasta, [[2, 3]]);
  await v.allaKlara(trott, LEDEN, 'ett nytt jobb');
  assert.equal(v.skrivna.length, FILER);

  // Processen dör mitt i: inget svar når kön, och jobbet hämtas igen när dess tid har gått ut.
  const dott = await v.tagningen();
  const dottId = await v.koa(dott);
  v.krokar.vidSkrivning = async (en) => {
    if (en.nar === 'efter' || v.skrivna.length - FILER !== 2) return;
    v.krokar.vidFraga = () => {
      throw Object.assign(new Error('databasen svarar inte'), { code: '08006' });
    };
    throw new Error('nätet svarar inte');
  };
  assert.equal((await v.varv(dottId)).lage, 'running', 'kön vet inget');
  v.nollstall();
  await v.admin.query("UPDATE studio.jobs SET heartbeat_at = now() - interval '1 day', started_at = now() - interval '1 day' WHERE id = $1", [dottId]);
  assert.equal(await hamta(v.worker, { typer: ['kapa-tagning'], arbetare: 'prov', nu: new Date() }), null, 'städningen köar om det');
  const efter = kapar();
  assert.deepEqual(utfall(await v.varv(dottId, efter.kapa)), ['succeeded', 2, null]);
  assert.deepEqual(efter.lasta, [[2, 3]]);
  await v.allaKlara(dott, LEDEN, 'det döda jobbet');
  assert.equal(v.skrivna.length, 2 * FILER);
});

// Personen och tagningen försvinner ------------------------------------------------------------------------------------

test('dras personens ja tillbaka mitt i läggs inget mer upp, varken nästa klipp eller filmen efter sitt spår', async (t) => {
  const v = await varld(t);
  grinden(t)(true);
  for (const [i, [efter, rader]] of ([[1, 1], [2, 2], [3, 2]] as const).entries()) {
    const [nr, dealer] = [302 + i, egetId(790 + i)];
    const personId = await nyPersonMedJa(v, nr, `Provperson ${nr}`, ['bygga-och-visa']);
    await v.nyDealer(dealer, personId);
    const jobb = await v.tagningen({ dealer, personId });
    const id = await v.koa(jobb);
    v.nollstall();
    const fore = v.skrivna.length;
    v.krokar.vidSkrivning = async (en) => {
      if (en.nar === 'efter' && en.nr === efter) await v.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [personId]);
    };
    assert.deepEqual(utfall(await v.varv(id)), ['failed', 1, 'samtycke'], `efter fil ${efter}`);
    assert.equal(v.skrivna.length - fore, efter);
    assert.equal((await v.klippen(jobb)).length, rader, 'inget nytt klipp');
  }
});

test('raderas personen mitt i ett klipp, också under en uppladdning, är till sist ingen fil kvar i det publika lagret', async (t) => {
  const v = await varld(t);
  grinden(t)(true);
  for (const [i, nar] of (['före', 'efter'] as const).entries()) {
    const [nr, dealer] = [312 + i, egetId(790 + i)];
    const namn = `Provperson ${nr}`;
    const personId = await nyPersonMedJa(v, nr, namn, ['bygga-och-visa']);
    await v.nyDealer(dealer, personId);
    const jobb = await v.tagningen({ dealer, personId });
    const id = await v.koa(jobb);
    v.nollstall();
    let raderingen = '';
    v.krokar.vidSkrivning = async (en) => {
      // Den andra klippets film är på väg upp, eller precis uppe.
      if (en.nr !== 3 || en.nar !== nar) return;
      raderingen = await borjaRaderingen(v.studio, personId, namn);
      assert.equal(await v.radera(raderingen, 1), 'queued', 'raderingen väntar på jobbet');
      assert.deepEqual(v.publika(), [], 'det som låg där är borta redan');
    };
    const { lage } = await v.varv(id);
    assert.ok(lage === 'failed' || lage === 'cancelled', lage);
    assert.equal(v.publika().length, nar === 'före' ? 1 : 0, 'uppladdningen som pågick blev klar');
    assert.equal(await v.radera(raderingen, 10), 'succeeded');
    assert.deepEqual(v.publika(), []);
    assert.equal((await v.klippen(jobb)).filter(({ ligger }) => ligger).length, 0);
  }
});

test('raderas tagningen innan det första klippet är sparat sparas inget', async (t) => {
  const v = await varld(t);
  const jobb = await v.tagningen();
  const id = await v.koa(jobb);
  const { kapa } = kapar(async (nr) => {
    if (nr === 1) {
      const svar = await transaktion(v.studio, (tx) => taBortTagning(tx, { id: jobb.tagning, dealerId: jobb.dealer, av }));
      assert.equal(svar.utfall, 'borttagen');
    }
    return Buffer.from(`klipp ${nr}`);
  });
  assert.deepEqual(utfall(await v.varv(id, kapa)), ['failed', 1, 'underlag']);
  assert.deepEqual([await v.klippen(jobb), v.publika()], [[], []]);
  assert.equal(await v.publikaRader(), 0, 'inte ens en rad');
});

// Det som inte blir klipp, och det som redan finns ---------------------------------------------------------------------

test('ett led med hål, utan handling eller utan spår stoppar inte de andra, och ett nytt jobb gör bara det som går nu', async (t) => {
  const v = await varld(t);
  const jobb = await v.tagningen({
    foljd: [1, 3, 4, 5], andra: ({ led, ...resten }) => ({ ...resten, led: led.map((ett, i) => (i === 0 ? { ...ett, handling: null } : ett)) }),
  });
  const forst = kapar((nr) => (nr === 2 ? null : Buffer.from(`klipp ${nr}`)));
  const svar = await v.varv(await v.koa(jobb), forst.kapa, { oppna: spar(4) });
  assert.deepEqual([utfall(svar), svar.framsteg], [['succeeded', 1, null], framsteget({ klara: 1, alla: 4, led1: 1, led2: 3, led3: 2 })]);
  assert.deepEqual(svar.framsteg, { steg: 'klipper', tal: tillTal({ satt: KAPSATT, klara: 1, alla: 4, skal: { 1: 'utan-handling', 2: 'hal', 3: 'utan-spar' } }) });
  assert.deepEqual(forst.lasta, [[2, 4]]);
  await v.allaKlara(jobb, [4], 'det hela ledet');

  const sedan = kapar();
  const nytt = await v.varv(await v.koa(jobb), sedan.kapa);
  assert.deepEqual(nytt.framsteg, framsteget({ klara: 3, alla: 4, led1: 1 }));
  assert.deepEqual(sedan.lasta, [[2, 3]]);
  await v.allaKlara(jobb, [2, 3, 4], 'det som saknades');
  assert.equal(v.skrivna.length, 6);
  assert.deepEqual((await v.varv(await v.koa(jobb), ingen)).framsteg, nytt.framsteg, 'skälen står kvar när inget är kvar att göra');
});

test('en fil som saknas i lagret läggs upp igen om den är densamma, och aldrig när den är begärd bort', async (t) => {
  const v = await varld(t);
  const jobb = await v.tagningen();
  assert.equal((await v.varv(await v.koa(jobb))).lage, 'succeeded');
  const andra = (await v.klippen(jobb))[1]!;
  const klart = framsteget({ klara: 3, alla: 3 });

  await v.bort(andra.film);
  const annan = kapar((nr) => Buffer.from(`ett annat klipp ${nr}`));
  const nej = await v.varv(await v.koa(jobb), annan.kapa);
  assert.deepEqual([nej.lage, nej.framsteg, annan.lasta], ['succeeded', framsteget({ klara: 2, alla: 3, led2: 6 }), [[2]]]);
  assert.equal(v.skrivna.length, FILER, 'andra byte än raden läggs inte upp');

  const samma = kapar();
  assert.deepEqual([(await v.varv(await v.koa(jobb), samma.kapa)).framsteg, samma.lasta], [klart, [[2]]]);
  assert.deepEqual(v.skrivna.slice(FILER), [andra.film]);

  await v.bort(andra.spar!);
  assert.deepEqual((await v.varv(await v.koa(jobb), ingen)).framsteg, klart, 'spåret går att räkna utan filmen');
  assert.deepEqual(v.skrivna.slice(FILER + 1), [andra.spar]);

  await v.bort(andra.film);
  await v.bort(andra.spar!);
  await v.admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE path = $1', [andra.film]);
  assert.deepEqual((await v.varv(await v.koa(jobb), ingen)).framsteg, klart);
  assert.equal(v.skrivna.length, FILER + 2, 'inget av det som är begärt bort kommer tillbaka');
});

test('hinner någon annan före blir klippet hennes, och inget skrivs över', async (t) => {
  const v = await varld(t);
  for (const [text, tal] of [['klipp', { klara: 3, alla: 3 }], ['ett annat klipp', { klara: 0, alla: 3, led1: 5, led2: 5, led3: 5 }]] as const) {
    const jobb = await v.tagningen();
    const fore = v.skrivna.length;
    // Ett försök som kön trodde var dött gör hela tagningen medan det här läser sitt första klipp.
    const kod: Jobbkod<Klipplager> = (val) => skapaKapaTagning({
      oppna: spar(),
      kapa: kapar(async (nr) => {
        if (nr === 1) await skapaKapaTagning({ oppna: spar(), kapa: kapar((ett) => Buffer.from(`${text} ${ett}`)).kapa })(val);
        return Buffer.from(`klipp ${nr}`);
      }).kapa,
    })(val);
    const { lage, framsteg } = await v.varv(await v.koa(jobb), ingen, { kod });
    assert.deepEqual([lage, framsteg], ['succeeded', framsteget(tal)], text);
    await v.allaKlara(jobb, LEDEN, text);
    assert.equal(v.skrivna.length - fore, FILER, text);
    const [forsta] = await v.klippen(jobb);
    assert.equal(await readFile(join(v.publikMapp, forsta!.film), 'utf8'), `${text} 1`);
  }
  assert.equal(await v.publikaRader(), 2 * FILER, 'inga rader utan klipp');

  // Det andra försöket dör mellan raden och filen. Då finns inget klipp att visa, och skälet får inte säga att det gamla är kvar.
  v.nollstall();
  const jobb = await v.tagningen();
  const kod: Jobbkod<Klipplager> = (val) => skapaKapaTagning({
    oppna: spar(),
    kapa: kapar(async (nr) => {
      if (nr === 1) {
        v.krokar.vidSkrivning = async () => {
          throw new Error('nätet svarar inte');
        };
        await assert.rejects(skapaKapaTagning({ oppna: spar(), kapa: kapar((ett) => Buffer.from(`ett annat klipp ${ett}`)).kapa })(val));
        v.nollstall();
      }
      return Buffer.from(`klipp ${nr}`);
    }).kapa,
  })(val);
  const { lage, framsteg } = await v.varv(await v.koa(jobb), ingen, { kod });
  assert.deepEqual([lage, framsteg], ['succeeded', framsteget({ klara: 2, alla: 3, led1: 6 })]);
  assert.deepEqual((await v.klippen(jobb)).map(({ led, ligger }) => [led, ligger]), [[1, false], [2, true], [3, true]]);
});

test('det som inte får klippas nekas innan filmen läses', async (t) => {
  const v = await varld(t);
  const oppna = grinden(t);
  const nekas = async (vad: string, kod: string, jobb: Kapjobb, payload?: Koder): Promise<void> => {
    assert.deepEqual(utfall(await v.varv(await v.koa(jobb, payload), ingen)), ['failed', 1, kod], vad);
  };
  const hel = await v.tagningen();
  await nekas('uppgiften', 'underlag', hel, { dealer: hel.dealer, tagning: hel.tagning });
  await nekas('okänd tagning', 'underlag', { ...hel, tagning: egetId(799) });
  await nekas('en annan dealers', 'underlag', { ...hel, dealer: ANNAN });
  await nekas('okänd version', 'underlag', { ...hel, version: 2 });
  await nekas('inte grön', 'underlag', await v.tagningen({ uppgift: { gront: null } }));
  await nekas('fel form', 'underlag', await v.tagningen({ uppgift: { bild: { bredd: 1440, hojd: 1080 } } }));
  await nekas('kort i bilden', 'underlag', await v.tagningen({ uppgift: { kort: 'syns' } }));
  const borta = await v.tagningen();
  await transaktion(v.studio, (tx) => taBortTagning(tx, { id: borta.tagning, dealerId: borta.dealer, av }));
  await nekas('borttagen', 'underlag', borta);

  const personens = await v.tagningen({ dealer: MED_PERSON, personId: PERSON });
  await nekas('grinden är stängd', 'samtycke', personens);
  oppna(true);
  // Dealern får sin person efter att tagningen sparades, och filmen är inte hennes.
  await v.nyDealer(egetId(704), null);
  const utan = await v.tagningen({ dealer: egetId(704) });
  await v.admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [egetId(704), PERSON]);
  await nekas('filmen är inte personens', 'samtycke', utan);
  assert.deepEqual(v.publika(), []);
  assert.equal((await v.varv(await v.koa(personens))).lage, 'succeeded', 'med öppen grind går hennes egen');
});

test('följer ledet en rörelse i den låsta listan bär klippet rörelsen och dess rutor', async (t) => {
  const v = await varld(t);
  // En rörelse som är en hel film och inte har något kort, så att provet inte behöver paketets rörelser.
  const vald = FORSTA_RADERNA.find(({ kedja, mal }) => kedja.length === 1 && mal.kort === undefined
    && LISTA.rader.some((rad) => rad.avtryck === kedja[0]!.avtryck && rad.handling !== undefined && rad.segment.length === 1 && !rad.kort));
  assert.ok(vald, 'listan har ingen sådan rad');
  const [listan, rorelse, schemat] = [egetId(781), rorelseId(vald), fastId('schema', 'standard-1')];
  await transaktion(v.studio, (tx) => sparaPaketlistan(tx, { filId: listan }));
  const { handling, mal, fran, till, rutor } = vald;
  await transaktion(v.studio, (tx) => sparaRorelse(tx, {
    id: rorelse, slug: 'provrorelse', namn: 'Provrörelse', version: 1, filId: listan, handling, mal, fran, till, bilderPerSekund: LISTA.bilderPerSekund, rutor,
    handbyte: null, bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
  }));
  await v.admin.query("INSERT INTO studio.motion_schedules (id, version, game_kind, label, table_shape) VALUES ($1, 1, 'blackjack', 'Provlistan', $2)", [schemat, MATT.form]);
  await v.admin.query(
    `INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, position, level, action, required, motion_id, motion_version)
     VALUES ($1, 1, 0, 1, $2, false, $3, 1)`, [schemat, handling, rorelse]);
  const jobb = await v.tagningen({ lista: LISTA, foljd: [LISTA.rader.findIndex(({ avtryck: ett }) => ett === vald.kedja[0]!.avtryck)] });
  assert.equal((await v.varv(await v.koa(jobb))).lage, 'succeeded');
  const { rows } = await v.admin.query('SELECT motion_id, motion_version, motion_first_frame, motion_last_frame, track_asset_id FROM studio.film_clips WHERE take_id = $1', [jobb.tagning]);
  assert.deepEqual(rows, [{ motion_id: rorelse, motion_version: 1, motion_first_frame: 0, motion_last_frame: rutor - 1, track_asset_id: null }]);
});

test('dealerworkern har jobbkoden', () => assert.equal(typeof JOBBKODER['kapa-tagning'], 'function'));
