// Jobbet baka-rorelser som rollen dealerworker i PGlite, med riktiga mappar på disken och riktiga bakningar. Hur en bakning blir
// till prövas i innehall/rigg, och dörrarna som sparar den i bakningar.test.ts. Här är det gången: omförsöken, avbrotten, personens
// ja och vilka filer och rader som står kvar. Dockan och spåren görs i kod, namnen är påhittade, och bara listan är den riktiga.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { type BlobKlient, type Fil, FilFel, filsokvag, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, koa } from '@scout/grund-jobb';
import { MATT } from '@scout/innehall-bord/matt';
import { bakmal, lasBakjobb } from '@scout/innehall-dockor/bakjobb';
import { lasBakade, sattDealerperson, skapaDealer, sparaBakning, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { docka } from '@scout/innehall-dockor/prov/docka';
import { skapaDockbakare } from '@scout/innehall-dockor/ta-emot';
import { knytPerson, kravPerson, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { lasBakning } from '@scout/innehall-rigg/bakfil';
import { HANDPROFILER } from '@scout/innehall-rigg/format';
import { sparaPaketlistan, sparaRorelse } from '@scout/innehall-rorelser/lagring';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { sparfil } from '@scout/innehall-rorelser/paket/lagret';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { helGiv, kallkort } from '@scout/innehall-rorelser/prov/provspar';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { fastId } from '@scout/innehall-scener/rader';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { begarAvbrottFor, borjaRaderingen, INGET_OFFENTLIGT, jobbraden, laggInUnderlag, nyPerson } from '../prov/hjalp.ts';
import { grinden } from '../prov/hjalp-leverantor.ts';
import { skapaBakaRorelser } from './baka-rorelser.ts';
import { JOBBKODER } from './index.ts';
import { rorelseId } from './provets-rorelser.ts';
import type { Sparkalla } from './sparkalla.ts';
import { laggInDealern, RIGG } from './startinnehall/dealern.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const A = { id: nyttId(701), namn: 'Provperson A' };
/** Den ena dockan visar personen, den andra ingen. */
const [MED, UTAN] = [nyttId(711), nyttId(712)];
const skapadAv = ID.konton.scout;
const sha = (innehall: Uint8Array): string => createHash('sha256').update(innehall).digest('hex');

/** Tre korta rader ur den riktiga listan, i schemats ordning: vilan, till skon och hem igen. */
const RADER = (['vila', 'till-skon', 'fran-skon'] as const).map((handling) =>
  FORSTA_RADERNA.find((rad) => rad.handling === handling && ['A1', 'A2.3'].includes(rad.fran.namn) && ['A1', 'A2.3'].includes(rad.till.namn))!);
/** Listans rörelser har det id som deras film ger. */
const RORELSER = RADER.map((rad) => rorelseId(rad)) as [string, string, string];
const iListan = (a: string, b: string): number => RORELSER.indexOf(a) - RORELSER.indexOf(b);
const FILMEN = RADER.map(({ kedja }) => kedja[0]!.avtryck);

/** Påhittade rutor, lika många som listan säger. */
const RUTORNA = helGiv(kallkort('P2H1C1')).spar;
const spar: Sparkalla = async () => ({
  klipp: (avtryck) => ({ hip: [...RUTORNA.hip], frames: RUTORNA.frames.slice(0, LISTA.rader.find((rad) => rad.avtryck === avtryck)!.rutor).map((ruta) => ({ ...ruta, card: null })) }),
  helGiv: () => assert.fail('ingen av raderna ger ett kort'),
});
/** Samma spår, men rörelserna i `nummer` har en marker på bordet. En sådan rörelse nekar bakaren. */
const sparUtan = (...nummer: readonly number[]): Sparkalla => async (rad, avbryt) => {
  const hela = await spar(rad, avbryt);
  return { ...hela, klipp(avtryck) {
    const klippet = hela.klipp(avtryck);
    const bord = [{ slag: 'marker', antal: 1, c: [0, 0, 0] }];
    return nummer.includes(FILMEN.indexOf(avtryck)) ? { ...klippet, frames: klippet.frames.map((ruta) => ({ ...ruta, bord })) } : klippet;
  } };
};

const TUNG = docka();
const MATTEN = (await skapaDockbakare(TUNG, { namn: 'man', version: HANDPROFILER.version })).rad;
/** Måtten ur en äldre kod. */
const GAMLA = { ...MATTEN, code_version: 'aldre-kod' };

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-bakningen-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const iStudion = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);

  // Ett prov kan göra något innan en fråga ställs, när en fil är sparad och när spåren till en rörelse hämtas. Numret räknas från 0.
  const krokar = { foreFraga: async (_sql: string): Promise<void> => {}, efterFil: async (): Promise<void> => {}, foreSpar: async (_nr: number, _avbryt: AbortSignal): Promise<void> => {} };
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
      await krokar.efterFil();
      return svar;
    },
  };
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const omvarld: Omvarld = {
    // Livstecknet kommer fort, så att en begäran om avbrott når jobbet som i drift.
    db, mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider: { ...TIDER, livsteckenMs: 20 }, offentligt: INGET_OFFENTLIGT,
    privat: (cacheMapp) => skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp }),
  };

  /** En fil som redan finns i det privata lagret, med sin rad. */
  const laggFil = async (fil: Fil, innehall: Uint8Array): Promise<void> => {
    await lokal.put(fil.path, Buffer.from(innehall), { access: 'private', contentType: fil.contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
    await transaktion(admin, (tx) => registreraFil(tx, fil));
  };
  const laggUpp = async (nr: number, slag: 'dockor' | 'personer' | 'rorelser', innehall: Uint8Array, contentType: string, personId: string | null): Promise<string> => {
    const [id, sha256] = [nyttId(nr), sha(innehall)];
    await laggFil({ id, slag, store: 'blob', path: filsokvag(slag, id, sha256, contentType), sha256, bytes: innehall.byteLength, contentType, personId }, innehall);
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
  for (const [dealerId, nr, personId] of [[MED, 721, A.id], [UTAN, 723, null]] as const) {
    const tung = await laggUpp(nr, 'dockor', TUNG, 'model/gltf-binary', personId);
    const latt = await laggUpp(nr + 1, 'dockor', Buffer.from(`en lätt fil ${nr}`), 'model/gltf-binary', personId);
    await iStudion(async (tx) => {
      await sparaDockversion(tx, { dealerId, version: 1, riggId: RIGG.id, kalla: tung, dator: latt, telefon: latt, kallhojdMm: 1_720, rad: MATTEN });
      // Som Standarddealern: en version utan tung fil.
      await sparaDockversion(tx, { dealerId, version: 2, riggId: RIGG.id, kalla: null, dator: latt, telefon: latt, kallhojdMm: 1_720, rad: MATTEN });
    });
  }
  await iStudion(async (tx) => {
    const filId = nyttId(740);
    await sparaPaketlistan(tx, { filId });
    for (const [nr, { handling, mal, fran, till, rutor }] of RADER.entries()) {
      await sparaRorelse(tx, {
        id: RORELSER[nr]!, slug: `provrorelse-${nr}`, namn: 'Provrörelse', version: 1, filId, handling, mal, fran, till,
        bilderPerSekund: LISTA.bilderPerSekund, rutor, handbyte: null, bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
      });
    }
    await frysSchema(tx, {
      id: fastId('schema', 'standard-1'), version: 1, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
      rader: RADER.map((rad, nr) => ({ rad, rorelse: { id: RORELSER[nr]!, version: 1 } })),
    });
  });

  return {
    admin, studio, krokar, iStudion, laggFil, laggUpp,
    /** Köar jobbet som studion gör. Utan valda rörelser är det hela listan. */
    koa: (dealer: string, rorelser: readonly string[] = [], version = 1): Promise<string> => iStudion(async (tx) => {
      const [nu, payload] = [new Date(), { dealer, version, rorelser }];
      assert.ok(lasBakjobb(payload));
      const person = dealer === MED ? await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu }) : null;
      return (await koa(tx, { typ: 'baka-rorelser', payload, bestallning: null, mal: bakmal(payload), person, efter: null, skapadAv, nu })).jobb.id;
    }),
    /** Hämtar jobbet, vad det än väntar på, och kör ett försök som i slingan. Svaret är läget, felet och det sista framsteget. */
    async varv(jobbId: string, kalla: Sparkalla | null = spar): Promise<unknown[]> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(db, { typer: ['baka-rorelser'], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      let nr = 0;
      const kod = kalla === null ? JOBBKODER['baka-rorelser']! : skapaBakaRorelser(async () => async (rad, avbryt) => {
        await krokar.foreSpar(nr++, avbryt);
        return kalla(rad, avbryt);
      });
      assert.equal(await korForsok(omvarld, hamtat, kod, new AbortController().signal), true);
      const allt = logg.join('\n');
      const { rows } = await admin.query<{ path: string }>('SELECT path FROM studio.assets');
      for (const hemligt of [A.namn, 'Provperson', 'Provdocka', tmpdir(), rot, ...rows.map(({ path }) => path)]) assert.ok(!allt.includes(hemligt), 'loggen bär ett namn eller en sökväg');
      const { lage, fel, framsteg } = await jobbraden(admin, jobbId);
      return [lage, fel, framsteg];
    },
    /** Numret och rörelserna som går att läsa, i listans ordning. */
    async bakade(dealerId: string): Promise<[number | null, string[]]> {
      const { bakning, rader } = await lasBakade(studio, { dealerId, version: 1 });
      return [bakning, rader.map(({ id }) => id).toSorted(iListan)];
    },
    /** Måtten på raderna som går att läsa, i listans ordning. */
    matten: async (dealerId: string): Promise<unknown[]> =>
      (await lasBakade(studio, { dealerId, version: 1 })).rader.toSorted((a, b) => iListan(a.id, b.id)).map(({ rad }) => rad),
    /** Lägger in dockan utan persons tre rörelser som bakning 1, ur en äldre kod. */
    async laggGamla(): Promise<void> {
      const gamla = await Promise.all(RORELSER.map(async (id, nr) => ({ id, version: 1, filId: await laggUpp(751 + nr, 'rorelser', Buffer.from(`gammal ${nr}`), 'application/gzip', null), rad: GAMLA })));
      await iStudion((tx) => sparaBakning(tx, { dealerId: UTAN, version: 1, bakning: 1, rorelser: gamla }));
    },
    /** Alla rader, också i äldre bakningar, med tiden då de skrevs. */
    allaRader: async (): Promise<{ bakning: number; rorelse: string; kod: string }[]> => (await admin.query<{ bakning: number; rorelse: string; kod: string }>(
      `SELECT bake_version AS bakning, motion_id AS rorelse, code_version AS kod, asset_id AS fil, xmin::text AS skriven FROM studio.motion_bakes
       WHERE dealer_id IN ($1, $2) ORDER BY dealer_id, bake_version, array_position($3::uuid[], motion_id)`, [MED, UTAN, RORELSER])).rows,
    /** Filerna som jobbet har lagt till. */
    nyaFiler: async (): Promise<{ id: string; store: string; slag: string; person: string | null; path: string }[]> => (await admin.query<{
      id: string; store: string; slag: string; person: string | null; path: string;
    }>(`SELECT id, store, kind AS slag, person_id AS person, path FROM studio.assets WHERE id::text NOT LIKE '00000000-0000-4000-8000-%' AND id <> $1 ORDER BY id`, [RIGG.filId])).rows,
    innehall: (path: string): Promise<Buffer> => readFile(join(filer, 'private', path)),
    taTillbakaJa: async (): Promise<void> => void (await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [A.id])),
  };
}

const klar = (klara: number, alla: number, gickInte = 0): unknown[] => ['succeeded', null, { steg: 'klar', tal: { klara, alla, gickInte } }];

test('hela listan ger en privat fil och en rad per rörelse, och en gång till ger varken en ny fil eller en ny rad', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  assert.deepEqual(await v.varv(await v.koa(MED)), klar(3, 3));
  // Hela raden, så att också handprofilen är den som dockans version har.
  assert.deepEqual([await v.bakade(MED), await v.matten(MED)], [[1, RORELSER], RORELSER.map(() => MATTEN)]);
  const [filer, rader] = [await v.nyaFiler(), await v.allaRader()];
  assert.equal(filer.length, 3);
  const handlingar: string[] = [];
  for (const { store, slag, person, path } of filer) {
    assert.deepEqual([store, slag, person], ['blob', 'rorelser', A.id]);
    const { huvud } = await lasBakning(await v.innehall(path));
    assert.deepEqual([huvud.docka, huvud.lage, huvud.kodversion], [sha(TUNG), 'person', MATTEN.code_version]);
    handlingar.push(huvud.handling);
  }
  assert.deepEqual(new Set(handlingar), new Set(RADER.map(({ handling }) => handling)));

  v.krokar.foreSpar = async () => assert.fail('det som är klart görs inte om');
  assert.deepEqual(await v.varv(await v.koa(MED)), klar(3, 3));
  assert.deepEqual([await v.nyaFiler(), await v.allaRader()], [filer, rader]);
});

test('en rörelse vars film är utbytt görs aldrig med den nya filmens spår, fast den ligger på samma väg och är lika lång', async (t) => {
  const v = await varld(t);
  // Listan är från före bytet: vilan har samma ankare och rutor som dagens rad, men en annan film.
  const [vilan, ...resten] = RADER;
  const rad = { ...vilan!, kedja: vilan!.kedja.map((bit) => ({ ...bit, avtryck: sha(Buffer.from('en äldre film')) })) };
  const gammal = rorelseId(rad);
  await v.iStudion(async (tx) => {
    const { handling, mal, fran, till, rutor } = rad;
    await sparaRorelse(tx, {
      id: gammal, slug: 'provrorelse-gammal', namn: 'Provrörelse', version: 1, filId: nyttId(740), handling, mal, fran, till,
      bilderPerSekund: LISTA.bilderPerSekund, rutor, handbyte: null, bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
    });
    await frysSchema(tx, {
      id: fastId('schema', 'standard-1'), version: 2, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
      rader: [{ rad, rorelse: { id: gammal, version: 1 } }, ...resten.map((en, nr) => ({ rad: en, rorelse: { id: RORELSER[nr + 1]!, version: 1 } }))],
    });
  });
  assert.deepEqual((await v.varv(await v.koa(UTAN, [gammal]))).slice(0, 2), ['failed', 'underlag']);
  assert.deepEqual([await v.allaRader(), await v.nyaFiler()], [[], []]);
  // De andra blir klara, och den gamla räknas som en som inte gick.
  assert.deepEqual(await v.varv(await v.koa(UTAN)), klar(2, 3, 1));
  assert.deepEqual(await v.bakade(UTAN), [1, RORELSER.slice(1)]);
});

test('en vald rörelse görs om i ett nytt nummer och behåller de andra, och de gamla bakningarna är orörda', async (t) => {
  const v = await varld(t);
  await v.laggGamla();
  const forst = await v.allaRader();

  assert.deepEqual(await v.varv(await v.koa(UTAN, [RORELSER[1]])), klar(1, 1));
  assert.deepEqual(await v.bakade(UTAN), [2, RORELSER]);
  const efter = await v.allaRader();
  assert.deepEqual(efter.slice(0, 3), forst);
  assert.deepEqual(efter.slice(3).map(({ kod }) => kod), [GAMLA.code_version, MATTEN.code_version, GAMLA.code_version]);

  // Hela listan gör om bara de två som är kvar. Den som redan är gjord följer med.
  assert.deepEqual(await v.varv(await v.koa(UTAN)), klar(3, 3));
  const sist = await v.allaRader();
  assert.deepEqual([await v.bakade(UTAN), (await v.nyaFiler()).length], [[3, RORELSER], 3]);
  assert.deepEqual([sist.slice(0, 6), sist.slice(6).map(({ kod }) => kod)], [efter, RORELSER.map(() => MATTEN.code_version)]);
});

test('en gammal rörelse som inte går att göra om står kvar, och ett avbrott eller ett fel mitt i tar inte bort någon', async (t) => {
  const NYA = MATTEN.code_version;
  const koderna = async (v: Awaited<ReturnType<typeof varld>>): Promise<unknown[]> =>
    [await v.bakade(UTAN), (await v.matten(UTAN)).map((rad) => (rad as typeof MATTEN).code_version)];
  await t.test('handen går under filten, två gånger', async (t) => {
    const v = await varld(t);
    await v.laggGamla();
    assert.deepEqual(await v.varv(await v.koa(UTAN), sparUtan(0)), klar(2, 3, 1));
    assert.deepEqual(await koderna(v), [[2, RORELSER], [GAMLA.code_version, NYA, NYA]]);
    assert.deepEqual((await v.varv(await v.koa(UTAN), sparUtan(0))).slice(0, 2), ['failed', 'underlag']);
    assert.deepEqual(await koderna(v), [[2, RORELSER], [GAMLA.code_version, NYA, NYA]]);
  });
  await t.test('ett klipp saknas', async (t) => {
    const v = await varld(t);
    await v.laggGamla();
    v.krokar.foreSpar = async (nr) => {
      if (nr === 1) throw new FilFel('saknas');
    };
    assert.deepEqual(await v.varv(await v.koa(UTAN)), klar(2, 3, 1));
    assert.deepEqual(await koderna(v), [[2, RORELSER], [NYA, GAMLA.code_version, NYA]]);
  });
  for (const [vad, slut] of [['avbrott', ['cancelled', 'avbruten']], ['lagret svarar inte', ['queued', 'lagring']]] as const) {
    await t.test(vad, async (t) => {
      const v = await varld(t);
      await v.laggGamla();
      const jobbId = await v.koa(UTAN);
      v.krokar.foreSpar = async (nr, avbryt) => {
        if (nr !== 1) return;
        // Ingen är bytt än: de gamla går att spela medan jobbet går.
        assert.deepEqual(await koderna(v), [[1, RORELSER], RORELSER.map(() => GAMLA.code_version)]);
        if (vad !== 'avbrott') throw new FilFel('lagring');
        await begarAvbrottFor(v.studio, jobbId);
        await new Promise<void>((klart) => void (avbryt.aborted ? klart() : avbryt.addEventListener('abort', () => klart(), { once: true })));
      };
      assert.deepEqual((await v.varv(jobbId)).slice(0, 2), slut);
      assert.deepEqual(await koderna(v), [[2, RORELSER], [NYA, GAMLA.code_version, GAMLA.code_version]]);
    });
  }
});

test('en dealer utan person får ingen medan jobbet går, och ingen fil utan hennes märke blir kvar', async (t) => {
  const knyt = (v: Awaited<ReturnType<typeof varld>>, skrivning = sattDealerperson): Promise<void> =>
    v.iStudion((tx) => knytPerson(tx, { dealerIds: [UTAN], personId: A.id, nu: new Date() }, skrivning));
  const marken = async (v: Awaited<ReturnType<typeof varld>>): Promise<unknown[]> => (await v.nyaFiler()).map(({ person }) => person);
  await t.test('knytningen väntar på jobbet', async (t) => {
    const v = await varld(t);
    const jobbId = await v.koa(UTAN);
    await assert.rejects(knyt(v), { kod: 'inaktuell' }, 'jobbet står i kön');
    v.krokar.foreSpar = (nr) => (nr === 1 ? assert.rejects(knyt(v), { kod: 'inaktuell' }, 'jobbet går') : Promise.resolve());
    assert.deepEqual([await v.varv(jobbId), await marken(v)], [klar(3, 3), [null, null, null]]);
    await knyt(v);
    assert.deepEqual(await marken(v), [A.id, A.id, A.id]);
    // Samma person en gång till går också medan ett jobb går: det har hennes ja.
    await v.iStudion(async (tx) => {
      const nu = new Date();
      const person = await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu });
      const payload = { dealer: UTAN, version: 2, rorelser: [] };
      await koa(tx, { typ: 'baka-rorelser', payload, bestallning: null, mal: bakmal(payload), person, efter: null, skapadAv, nu });
    });
    await knyt(v);
  });
  await t.test('jobbet prövar dealern före varje fil', async (t) => {
    const v = await varld(t);
    // Förbi spärren i sattDealerperson.
    const forbi: typeof sattDealerperson = async (tx, { dealerId, personId }) =>
      void (await tx.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [dealerId, personId]));
    v.krokar.foreSpar = async (nr) => void (nr === 1 && (await knyt(v, forbi)));
    assert.deepEqual((await v.varv(await v.koa(UTAN))).slice(0, 2), ['failed', 'underlag']);
    assert.deepEqual(await marken(v), [A.id]);
  });
});

test('ett avbrott mellan två rörelser lämnar den första läsbar och resten saknade, och nästa jobb gör bara resten', async (t) => {
  const v = await varld(t);
  const jobbId = await v.koa(UTAN);
  v.krokar.foreSpar = async (nr, avbryt) => {
    if (nr !== 1) return;
    await begarAvbrottFor(v.studio, jobbId);
    await new Promise<void>((klart) => void (avbryt.aborted ? klart() : avbryt.addEventListener('abort', () => klart(), { once: true })));
  };
  const [lage] = await v.varv(jobbId);
  // Den andra räknades färdigt men sparades inte.
  assert.deepEqual([lage, await v.bakade(UTAN), (await v.nyaFiler()).length], ['cancelled', [1, [RORELSER[0]]], 1]);
  const forsta = await v.allaRader();

  const gjorda: number[] = [];
  v.krokar.foreSpar = async (nr) => void gjorda.push(nr);
  assert.deepEqual(await v.varv(await v.koa(UTAN)), klar(3, 3));
  assert.deepEqual([gjorda, await v.bakade(UTAN), (await v.nyaFiler()).length], [[0, 1], [1, RORELSER], 3]);
  assert.deepEqual((await v.allaRader()).slice(0, 1), forsta);
});

test('ett fel när filen är sparad men inte raden ger en enda fil och en enda rad efter omförsöket', async (t) => {
  const v = await varld(t);
  const jobbId = await v.koa(UTAN, [RORELSER[2]]);
  v.krokar.foreFraga = async (sql) => {
    if (sql.includes('INTO studio.motion_bakes')) throw new Error('anslutningen bröts');
  };
  assert.deepEqual((await v.varv(jobbId)).slice(0, 2), ['queued', 'databas']);
  const filer = await v.nyaFiler();
  assert.deepEqual([filer.length, await v.bakade(UTAN)], [1, [null, []]]);

  v.krokar.foreFraga = async () => {};
  assert.deepEqual(await v.varv(jobbId), klar(1, 1));
  assert.deepEqual([await v.nyaFiler(), await v.bakade(UTAN), (await v.allaRader()).length], [filer, [1, [RORELSER[2]]], 1]);
});

test('ett ja som tas tillbaka, en person som raderas och en dealer som tas ur bruk mitt i stoppar jobbet', async (t) => {
  for (const [vad, nar, handelse, vantat] of [
    // Filen stoppas före sin rad.
    ['ja före den andra', 'spar', 'ja', ['failed', 'samtycke', 1, 1]],
    // Filen är redan uppe, och raden nekas i sin egen transaktion.
    ['ja efter den första filen', 'fil', 'ja', ['failed', 'samtycke', 0, 1]],
    ['personen raderas', 'spar', 'radera', ['cancelled', 'avbruten', 1, 1]],
    ['dealern ur bruk', 'spar', 'bruk', ['failed', 'underlag', 1, 2]],
  ] as const) {
    await t.test(vad, async (t) => {
      grinden(t)(true);
      const v = await varld(t);
      const gor = {
        ja: v.taTillbakaJa, radera: async () => void (await borjaRaderingen(v.studio, A.id, A.namn)),
        bruk: async () => void (await v.admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [MED])),
      }[handelse];
      if (nar === 'fil') v.krokar.efterFil = gor;
      else v.krokar.foreSpar = async (nr) => void (nr === 1 && (await gor()));
      const [lage, fel] = await v.varv(await v.koa(MED));
      assert.deepEqual([lage, fel, (await v.allaRader()).length, (await v.nyaFiler()).length], vantat);
    });
  }
});

test('en rörelse som inte går att göra räknas och står kvar som saknad, de andra blir klara, och går ingen blir det underlag', async (t) => {
  const v = await varld(t);
  const jobbId = await v.koa(UTAN);
  // Ett jobb som faller skickar inget sista framsteg. Provet väntar därför in det första, som ska komma innan någon rörelse är gjord.
  v.krokar.foreSpar = async (nr) => {
    for (const slut = Date.now() + 30_000; nr === 0 && (await jobbraden(v.admin, jobbId)).framsteg === null; await vanta(5)) assert.ok(Date.now() < slut, 'framsteget kom aldrig');
  };
  assert.deepEqual(await v.varv(jobbId, sparUtan(0, 1, 2)), ['failed', 'underlag', { steg: 'bakar', tal: { klara: 0, alla: 3 } }]);
  assert.deepEqual([await v.bakade(UTAN), await v.nyaFiler()], [[null, []], []]);
  v.krokar.foreSpar = async () => {};
  assert.deepEqual(await v.varv(await v.koa(UTAN), sparUtan(0)), klar(2, 3, 1));
  assert.deepEqual(await v.bakade(UTAN), [1, RORELSER.slice(1)]);
});

test('en docka vars mun inte rör sig får inga rörelser: jobbet nekar i första försöket, före den första filen', async (t) => {
  const v = await varld(t);
  const stel = docka(undefined, (dok) => void (dok.meshes[0].extras.targetNames[0] = 'egenForm'));
  const kalla = await v.laggUpp(725, 'dockor', stel, 'model/gltf-binary', null);
  await v.iStudion((tx) => sparaDockversion(tx, { dealerId: UTAN, version: 3, riggId: RIGG.id, kalla, dator: nyttId(724), telefon: nyttId(724), kallhojdMm: 1_720, rad: MATTEN }));
  assert.deepEqual(await v.varv(await v.koa(UTAN, [], 3)), ['failed', 'underlag', null]);
  assert.deepEqual([await v.allaRader(), await v.nyaFiler()], [[], []]);
});

test('spåren läses ur lagret utan mapp, och utan spår eller tung fil blir det underlag', async (t) => {
  const v = await varld(t);
  const fore = process.env.DEALERWORKER_RORELSEPAKET;
  t.after(() => {
    if (fore === undefined) delete process.env.DEALERWORKER_RORELSEPAKET;
    else process.env.DEALERWORKER_RORELSEPAKET = fore;
  });
  const slutar = async (jobb: Promise<string>, kod: string, kalla: Sparkalla | null, vad: string): Promise<void> =>
    assert.deepEqual((await v.varv(await jobb, kalla)).slice(0, 2), ['failed', kod], vad);
  // Jobbet som det körs i drift, utan ett enda klipp i lagret och sedan med en mapp som inte finns.
  delete process.env.DEALERWORKER_RORELSEPAKET;
  await slutar(v.koa(UTAN), 'underlag', null, 'lagret');
  process.env.DEALERWORKER_RORELSEPAKET = join(tmpdir(), 'scout-finns-inte', 'paketet');
  await slutar(v.koa(UTAN), 'underlag', null, 'mappen');
  await slutar(v.koa(UTAN, [], 2), 'underlag', spar, 'utan tung fil');
  await slutar(v.koa(UTAN, [], 3), 'underlag', spar, 'okänd version');
  await slutar(v.koa(UTAN, [RORELSER[0], nyttId(799)].sort()), 'okant', spar, 'utanför listan');
  assert.deepEqual([await v.allaRader(), await v.nyaFiler()], [[], []]);

  // Med bara vilans klipp i lagret blir vilan klar, och de två andra räknas som sådana som inte gick.
  delete process.env.DEALERWORKER_RORELSEPAKET;
  const film = FILMEN[0]!;
  const rutor = (await spar(RADER[0]!, AbortSignal.timeout(1_000))).klipp(film).frames.map((f, id) => ({ id, f, synlig: false }));
  const klippet = Buffer.from(JSON.stringify({ format: 1, film, hoft: RUTORNA.hip, skon: null, rutor }));
  await v.laggFil(sparfil(KVITTO, film, klippet), klippet);
  assert.deepEqual(await v.varv(await v.koa(UTAN), null), klar(1, 3, 2));
  assert.deepEqual(await v.bakade(UTAN), [1, [RORELSER[0]]]);
});
