// Köpet hos en påhittad leverantör, genom hela slingan i PGlite: ett stopp mitt i anropet, ett oklart svar och personens ja.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Rad, transaktion } from '@scout/grund-databas';
import { filsokvag, type PrivatLager, registreraFil } from '@scout/grund-filer';
import type { Leverantorssvar } from '@scout/grund-jobb';
import { lamnaSamtycke, skapaPerson } from '@scout/innehall-personer/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { inom } from '../forsok.ts';
import { JOBBKODER } from '../jobb/index.ts';
import { skickaTillLeverantor } from '../leverantor/skicka.ts';
import type { Leverantor } from '../leverantor/typer.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { skapaSlinga, type Slinga } from '../slinga.ts';
import type { Jobbkod } from '../typer.ts';
import { INGET_OFFENTLIGT, jobbraden, koaJobb, laggInUnderlag, PROVTYP } from './hjalp.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const NAMN = 'leverantor-1';

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-leverantor-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  await admin.query('INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ($1, 30, 1000, $2)', [NAMN, ID.konton.scout]);
  const mappar = await oppnaMappar(rot);
  t.after(() => mappar.slapp());
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const rader: { handelse: string; jobb?: string; kod?: string }[] = [];
  return {
    admin, rader,
    /** Ett jobb. Med ett köp finns också dealern och köpets rad, godkänd förbi koden. senare är personen som dealern får efter köpet. */
    async jobb(nr: number, kop?: { personId?: string; senare?: string; leverantor?: string; hogst?: number }): Promise<string> {
      const id = await koaJobb(studio, nr);
      if (kop) {
        await admin.query('INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, $2, $3, $4)', [nyttId(nr), `dealer-${nr}`, `Dealer ${nr}`, kop.personId]);
        await admin.query(
          `INSERT INTO studio.purchases (job_id, step, dealer_id, person_id, provider, credits_max, approved_by) VALUES ($1, 'kop', $2, $3, $4, $5, $6)`,
          [id, nyttId(nr), kop.personId, kop.leverantor ?? NAMN, kop.hogst ?? 30, ID.konton.scout]);
        if (kop.senare) await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [kop.senare, nyttId(nr)]);
      }
      return id;
    },
    /** En påhittad person som har sagt ja till det som står i listan, med en bevisfil. */
    async person(nr: number, samtycken: readonly ('bygga-och-visa' | 'leverantor')[]): Promise<string> {
      const [personId, filId, sha256, nu] = [nyttId(nr), nyttId(nr + 50), 'ab'.repeat(32), new Date(Date.now() - 60_000)];
      const kontoId = ID.konton.scout;
      await transaktion(studio, (tx) => skapaPerson(tx, { id: personId, namn: `Provfigur ${nr}`, kontoId, nu }));
      await transaktion(admin, (tx) => registreraFil(tx, {
        id: filId, slag: 'personer', store: 'blob', sha256, bytes: 4, contentType: 'application/pdf', personId, path: filsokvag('personer', filId, sha256, 'application/pdf'),
      }));
      for (const samtycke of samtycken) {
        await transaktion(studio, (tx) => lamnaSamtycke(tx, { personId, samtycke, textversion: 'text-1', satt: 'papper', bevisFilId: filId, kontoId, nu }));
      }
      return personId;
    },
    kopet: async (id: string): Promise<Rad | undefined> =>
      (await admin.query('SELECT state AS lage, provider_task_id AS uppgift FROM studio.purchases WHERE job_id = $1', [id])).rows[0],
    slinga(kod: Jobbkod, nu?: () => Date): Slinga {
      const ny = skapaSlinga({
        db: worker, mappar, offentligt: INGET_OFFENTLIGT, stada: null, logg: skapaLogg((rad) => void rader.push(JSON.parse(rad) as (typeof rader)[number])), jobbkoder: { [PROVTYP]: kod },
        privat: () => new Proxy({} as PrivatLager, { get: () => assert.fail('fillagret används inte här') }),
        tider: { vilaMs: 5, langstaVilaMs: 20, langstaFelMs: 20 }, ...(nu && { nu }),
      });
      t.after(() => inom(ny.stoppa('stopp'), 5_000).catch(() => {}));
      return ny;
    },
    /** Väntar tills jobbets mapp är tömd. Då är jobbet slut och nästa kan hämtas. */
    async tills(jobb: string): Promise<void> {
      while (!rader.some((rad) => rad.handelse === 'mapp_tom' && rad.jobb === jobb)) await vanta(5);
    },
  };
}

/** Bara skicka används här. anrop är payloaden i varje anrop. */
function pahittad(svara: (signal: AbortSignal) => Promise<Leverantorssvar>) {
  const anrop: unknown[] = [];
  const leverantor = {
    skicka: (payload, signal) => (anrop.push(payload), svara(signal)),
    hamta: async () => assert.fail('hamta används inte här'),
    radera: async () => assert.fail('radera används inte här'),
  } satisfies Leverantor;
  return { anrop, leverantor };
}
/** Jobbkoden som köper när jobbet har ett köp. De andra jobben är vanliga. */
const koper = (leverantor: Leverantor, medKop: ReadonlySet<string>): Jobbkod => async (val) => {
  if (medKop.has(val.hamtat.id)) await skickaTillLeverantor(val, { [NAMN]: leverantor });
  return { lage: 'klart' };
};

test('ett stopp mitt i anropet bryter det inte: numret sparas, jobbet är slut och inget skickas igen', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await v.jobb(101, {});
  const [borjat, svar] = [Promise.withResolvers<AbortSignal>(), Promise.withResolvers<Leverantorssvar>()];
  const { anrop, leverantor } = pahittad((signal) => (borjat.resolve(signal), svar.promise));
  const kod = koper(leverantor, new Set([id]));
  const slinga = v.slinga(kod);
  const kor = slinga.kor();
  const signal = await borjat.promise;
  assert.deepEqual(await v.kopet(id), { lage: 'submitted', uppgift: null }, 'sparat före anropet');
  const stoppat = slinga.stoppa('stopp');
  await vanta(50);
  assert.equal(signal.aborted, false);
  svar.resolve({ svar: 'mottagen', uppgift: 'uppgift-1' });
  await stoppat;
  await kor;
  const { lage, fel } = await jobbraden(v.admin, id);
  assert.deepEqual([lage, fel], ['failed', 'stoppad']);
  assert.deepEqual(await v.kopet(id), { lage: 'submitted', uppgift: 'uppgift-1' });

  const nasta = await v.jobb(102);
  void v.slinga(kod).kor();
  await v.tills(nasta);
  assert.deepEqual([anrop, await v.kopet(id)], [[{}], { lage: 'submitted', uppgift: 'uppgift-1' }]);
});

test('ett stopp innan köpet är sparat skickar inget, också när det kommer medan köpet prövas, och jobbet är slut', { timeout: 120_000 }, async (t) => {
  for (const nar of ['före', 'medan']) {
    const v = await varld(t);
    const id = await v.jobb(101, {});
    const { anrop, leverantor } = pahittad(async () => ({ svar: 'mottagen', uppgift: 'uppgift-1' }));
    let stoppat: Promise<void> | undefined;
    const slinga = v.slinga(async (val) => {
      if (nar === 'före') stoppat = slinga.stoppa('stopp');
      // Leverantören slås upp i transaktionen som sparar köpet.
      await skickaTillLeverantor(val, {
        get [NAMN]() {
          stoppat ??= slinga.stoppa('stopp');
          return leverantor;
        },
      });
      return { lage: 'klart' };
    });
    await slinga.kor();
    await stoppat;
    const { lage, fel } = await jobbraden(v.admin, id);
    assert.deepEqual([lage, fel, anrop], ['failed', 'stoppad', []], nar);
    assert.deepEqual(await v.kopet(id), { lage: 'approved', uppgift: null }, nar);
  }
});

test('ett oklart svar ger ett enda anrop, också när slingan går vidare och startas om en dag senare', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await v.jobb(101, {});
  const { anrop, leverantor } = pahittad(() => Promise.reject(new Error('anslutningen bröts')));
  const kod = koper(leverantor, new Set([id]));
  const slinga = v.slinga(kod);
  const kor = slinga.kor();
  await v.tills(id);
  await v.tills(await v.jobb(102));
  await slinga.stoppa('stopp');
  await kor;
  const nasta = await v.jobb(103);
  void v.slinga(kod, () => new Date(Date.now() + 86_400_000)).kor();
  await v.tills(nasta);
  const { lage, forsok, fel } = await jobbraden(v.admin, id);
  assert.deepEqual([lage, forsok, fel], ['failed', 1, 'leverantor']);
  assert.deepEqual([anrop, await v.kopet(id)], [[{}], { lage: 'unknown', uppgift: null }]);
  assert.doesNotMatch(JSON.stringify(v.rader), /anslutningen/);
});

test('bara personens ja till leverantören, leverantören som köpet gäller och ett köp som ryms i taket ger ett anrop', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const [bara, bada] = [await v.person(201, ['bygga-och-visa']), await v.person(202, ['bygga-och-visa', 'leverantor'])];
  const fall = [
    [await v.jobb(101, { personId: bara }), 'failed', 'samtycke'],
    [await v.jobb(105, { senare: bada }), 'failed', 'samtycke'],
    [await v.jobb(102, { leverantor: 'leverantor-2' }), 'failed', 'leverantor'],
    [await v.jobb(103, { leverantor: 'constructor' }), 'failed', 'leverantor'],
    [await v.jobb(106, { hogst: 31 }), 'failed', 'leverantor'],
    [await v.jobb(104, { personId: bada }), 'succeeded', null],
  ] as const;
  const { anrop, leverantor } = pahittad(async () => ({ svar: 'mottagen', uppgift: 'uppgift-1' }));
  void v.slinga(koper(leverantor, new Set(fall.map(([id]) => id)))).kor();
  for (const [id, ...vantat] of fall) {
    await v.tills(id);
    const { lage, fel } = await jobbraden(v.admin, id);
    assert.deepEqual([lage, fel], vantat);
    const kopet = await v.kopet(id);
    assert.equal(kopet?.uppgift, lage === 'succeeded' ? 'uppgift-1' : null);
    // Städningen kan redan ha stängt det som aldrig skickades.
    assert.ok((lage === 'succeeded' ? ['submitted'] : ['approved', 'failed']).includes(String(kopet?.lage)), String(kopet?.lage));
  }
  assert.equal(anrop.length, 1);
});

test('ingen riktig leverantör finns: mappen har två filer, ingen betald typ har en kod och bara skicka.ts når köpet', async () => {
  const rot = join(import.meta.dirname, '..');
  // En ny fil här är en leverantör. LAS-MIG.md i grund/jobb säger vad som ska vara klart innan köpen öppnas.
  assert.deepEqual((await readdir(join(rot, 'leverantor'))).toSorted(), ['skicka.ts', 'typer.ts']);
  // De kostnadsfria typerna. En betald typ får inte stå här.
  const FRIA = ['radera-person', 'ta-emot-docka', 'tvatta-bild', 'latta-varianter', 'baka-rorelser', 'filma-docka', 'red-ut-kop'];
  assert.deepEqual(Object.keys(JOBBKODER).filter((typ) => !FRIA.includes(typ)), []);
  const filer = (await readdir(rot, { recursive: true })).filter((fil) => fil.endsWith('.ts') && !fil.startsWith('prov')).map((fil) => fil.replaceAll('\\', '/'));
  const koper = [];
  for (const fil of filer) if (/\bskickaKop\b/.test(await readFile(join(rot, fil), 'utf8'))) koper.push(fil);
  assert.deepEqual(koper, ['leverantor/skicka.ts']);
});
