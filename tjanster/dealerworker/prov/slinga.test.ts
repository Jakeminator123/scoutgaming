// Slingan runt försöken, som rollen dealerworker i PGlite och med riktiga mappar: vila, väntan efter fel, stopp och krasch,
// och det som en tidigare process lämnade efter sig.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type PrivatLager, registreraFil } from '@scout/grund-filer';
import { filsokvag } from '@scout/grund-filer/format';
import { hamta, oppnaMapp } from '@scout/grund-jobb';
import { nyPglite } from '@scout/prov-databas';
import { Hanger, inom } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { skapaSlinga } from '../slinga.ts';
import type { Jobbkod, Mappar } from '../typer.ts';
import { begardaIgar, INGET_OFFENTLIGT, jobbraden, koaJobb, laggInUnderlag, mapprader, PROVTYP } from './hjalp.ts';

type Rad = { handelse: string; jobb?: string; kod?: string; antal?: number };
type Val = Partial<Parameters<typeof skapaSlinga>[0]>;

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-slinga-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const mappar: Mappar = await oppnaMappar(rot);
  t.after(() => mappar.slapp());
  const worker = som('dealerworker');
  const rader: Rad[] = [];
  const privat = (): PrivatLager => new Proxy({} as PrivatLager, { get: () => assert.fail('fillagret används inte här') });
  return {
    admin, worker, studio: som('studio'), mappar, rader,
    mappen: (id: string): string => join(rot, 'jobb', id),
    /** Med korta tider. Slingan stoppas när provet är slut, också när det faller. Slutar den inte väntar ingen på den. */
    slinga(kod: Jobbkod | null, { tider, ...val }: Val = {}) {
      const ny = skapaSlinga({
        db: worker, mappar, privat, offentligt: INGET_OFFENTLIGT, stada: null, logg: skapaLogg((rad) => void rader.push(JSON.parse(rad) as Rad)), jobbkoder: kod ? { [PROVTYP]: kod } : {},
        tider: { vilaMs: 5, langstaVilaMs: 20, langstaFelMs: 20, livsteckenMs: 1000, ...tider }, ...val,
      });
      t.after(() => inom(ny.stoppa('stopp'), 5_000).catch(() => {}));
      return ny;
    },
    /** Väntar tills loggen har så många av händelsen. Har slingan slutat kommer de aldrig, och provets tidsgräns fäller det. */
    async tills(handelse: string, antal = 1): Promise<void> {
      while (rader.filter((rad) => rad.handelse === handelse).length < antal) await vanta(5);
    },
  };
}

/** Säger till när koden har börjat, och slutar först när den ombeds. */
function langKod(): { kod: Jobbkod; borjat: Promise<void> } {
  const borjat = Promise.withResolvers<void>();
  const kod: Jobbkod = async ({ mapp, avbryt }) => {
    await writeFile(await mapp.plats('halv.bin'), 'x');
    borjat.resolve();
    return new Promise((_, nekad) => avbryt.addEventListener('abort', () => nekad(new Error('avbruten'))));
  };
  return { kod, borjat: borjat.promise };
}

/** Filer i registret som städningen ska ta. Sökvägarna, i den ordning de begärdes. */
async function begardaFiler(studio: Databaspool, antal: number): Promise<string[]> {
  const sokvagar: string[] = [];
  for (let nr = 0; nr < antal; nr += 1) {
    const id = `00000000-0000-4000-8000-00000000090${nr}`;
    const path = filsokvag('bakgrunder', id, 'a'.repeat(64), 'image/webp');
    await transaktion(studio, (tx) =>
      registreraFil(tx, { id, slag: 'bakgrunder', store: 'blob', path, sha256: 'a'.repeat(64), bytes: 4, contentType: 'image/webp', personId: null }));
    await begardaIgar(studio, [id]);
    sokvagar.push(path);
  }
  return sokvagar;
}

/** Poolen, med något som händer före varje fråga och varje anslutning. */
const medFore = (pool: Databaspool, fore: (sql: string | null) => Promise<void>): Databaspool => ({
  query: async (sql, varden) => (await fore(sql), pool.query(sql, varden)),
  connect: async () => (await fore(null), pool.connect()),
  end: () => pool.end(),
});

test('två jobb körs ett i taget i var sin mapp, och ett stopp i vilan avslutar direkt', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const tid = new Date();
  const idn = [await koaJobb(v.studio, 101, { nu: new Date(tid.getTime() - 2) }), await koaJobb(v.studio, 102, { nu: new Date(tid.getTime() - 1) })];
  const platser: string[] = [];
  let samtidigt = 0;
  const slinga = v.slinga(async ({ mapp }) => {
    assert.equal((samtidigt += 1), 1);
    platser.push(await mapp.plats('fil'));
    await vanta(20);
    samtidigt -= 1;
    return { lage: 'klart' };
  }, { tider: { vilaMs: 60_000, langstaVilaMs: 60_000 } });
  const kor = slinga.kor();
  assert.equal(slinga.kor(), kor, 'ett andra anrop startar ingen andra slinga');
  await v.tills('mapp_tom', 2);
  assert.deepEqual(platser, idn.map((id) => join(v.mappen(id), 'fil')));
  for (const id of idn) assert.equal((await jobbraden(v.admin, id)).lage, 'succeeded');
  const fore = performance.now();
  await slinga.stoppa('stopp');
  await kor;
  assert.ok(performance.now() - fore < 30_000, 'vilan på en minut avbryts');
});

test('utan jobbkoder vilar slingan och frågar aldrig kön, och utan lager städar den inte', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  await begardaFiler(v.studio, 1);
  const id = await koaJobb(v.studio, 101);
  const fragor: (string | null)[] = [];
  const slinga = v.slinga(null, { db: medFore(v.worker, async (sql) => void fragor.push(sql)) });
  const kor = slinga.kor();
  await vanta(200);
  await slinga.stoppa('stopp');
  await kor;
  assert.equal(fragor.length, 1, 'bara frågan om mappar som blev kvar, en gång');
  assert.match(fragor[0] ?? '', /studio\.job_workdirs/);
  assert.deepEqual(v.rader, [], 'en vila är inget fel');
  assert.equal((await jobbraden(v.admin, id)).lage, 'queued');
});

test('ett jobb som köas medan den första av tre filer tas körs före den andra', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const sokvagar = await begardaFiler(v.studio, 3);
  const gjort: string[] = [];
  const slinga = v.slinga(async () => {
    gjort.push('jobb');
    return { lage: 'klart' };
  }, {
    stada: {
      privat: {
        async taBort({ path }) {
          gjort.push(path);
          if (gjort.length === 1) await koaJobb(v.studio, 101);
        },
      },
      publikt: { taBort: async () => assert.fail('ingen av filerna är publik') },
      adressenNekar: async () => assert.fail('bara en publik fil har en adress'),
    },
  });
  const kor = slinga.kor();
  await v.tills('stadning_klar');
  await slinga.stoppa('stopp');
  await kor;
  assert.deepEqual(gjort, [sokvagar[0], 'jobb', ...sokvagar.slice(1)]);
  assert.equal(v.rader.find(({ handelse }) => handelse === 'stadning_klar')?.antal, 3);
});

// shutdown-and-storage.test.mjs: stopp under en hämtning
test('ett stopp medan jobbet hämtas lämnar tillbaka det utan att köra det', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await koaJobb(v.studio, 101);
  let stoppat: Promise<void> | undefined;
  const slinga = v.slinga(async () => assert.fail('koden kördes'), {
    // hamta är det enda i slingan som öppnar en transaktion innan ett jobb finns.
    db: medFore(v.worker, async (sql) => {
      if (sql === null) stoppat ??= slinga.stoppa('stopp');
    }),
  });
  await slinga.kor();
  await stoppat;
  const { lage, forsok } = await jobbraden(v.admin, id);
  assert.deepEqual([lage, forsok, await mapprader(v.admin)], ['queued', 0, []]);
  assert.deepEqual(v.rader.map(({ handelse }) => handelse), ['jobb_lamnat']);
});

test('ett stopp medan en tom kö läses förbrukar inte dygnets städning', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  await begardaFiler(v.studio, 1);
  let stoppat: Promise<void> | undefined;
  const nej = async (): Promise<void> => assert.fail('städade efter stoppet');
  const slinga = v.slinga(async () => assert.fail('koden kördes'), {
    db: medFore(v.worker, async (sql) => {
      if (sql === null) stoppat ??= slinga.stoppa('stopp');
    }),
    stada: { privat: { taBort: nej }, publikt: { taBort: nej }, adressenNekar: () => assert.fail('frågade adressen efter stoppet') },
  });
  await slinga.kor();
  await stoppat;
  assert.equal(await v.mappar.senastStadat(), null);
  assert.deepEqual(v.rader, []);
});

// worker.test.mjs: stopp och krasch mitt i ett jobb
test('ett stopp mitt i jobbet räknar inte försöket, en krasch gör det, och båda tömmer mappen', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  for (const [nr, skal, vantat] of [[101, 'stopp', ['queued', 0, null]], [102, 'krasch', ['queued', 1, 'okant']]] as const) {
    const id = await koaJobb(v.studio, nr);
    const { kod, borjat } = langKod();
    const slinga = v.slinga(kod);
    const kor = slinga.kor();
    await borjat;
    assert.ok(existsSync(v.mappen(id)));
    await slinga.stoppa(skal);
    await kor;
    const { lage, forsok, fel } = await jobbraden(v.admin, id);
    assert.deepEqual([lage, forsok, fel], vantat, skal);
    assert.equal(existsSync(v.mappen(id)), false);
    assert.ok((await mapprader(v.admin)).find(({ jobb }) => jobb === id)?.tomd);
    await v.admin.query("UPDATE studio.jobs SET available_at = '2040-01-01' WHERE id = $1", [id]);
  }
});

test('en kod som inte slutar fäller kor med Hanger, och mappen och raden står kvar till nästa start', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await koaJobb(v.studio, 101);
  const borjat = Promise.withResolvers<void>();
  const slinga = v.slinga(async ({ mapp }) => {
    await writeFile(await mapp.plats('halv.bin'), 'x');
    borjat.resolve();
    return new Promise(() => {});
  }, { tider: { slappMs: 50 } });
  const faller = assert.rejects(slinga.kor(), Hanger);
  await borjat.promise;
  await slinga.stoppa('stopp');
  await faller;
  assert.ok(existsSync(v.mappen(id)));
  assert.equal((await mapprader(v.admin))[0]?.tomd, null);
  assert.deepEqual(v.rader.slice(1).map(({ handelse, jobb }) => [handelse, jobb]), [['mapp_oppnad', id], ['jobb_hanger', id]]);
});

test('svarar inte databasen efter ett stopp slutar slingan ändå', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const fragat = Promise.withResolvers<void>();
  const slinga = v.slinga(async () => ({ lage: 'klart' }), {
    db: medFore(v.worker, async () => {
      fragat.resolve();
      await new Promise(() => {});
    }),
    tider: { avslutMs: 50 },
  });
  const faller = assert.rejects(slinga.kor(), Hanger);
  await fragat.promise;
  await slinga.stoppa('stopp');
  await faller;
});

// worker.test.mjs: det som en död process lämnade
test('det som blev kvar efter en död process töms och svaras för innan något hämtas', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const { arbetare } = v.mappar;
  const lamna = async (nr: number, medMapp: boolean): Promise<string> => {
    await koaJobb(v.studio, nr);
    const hamtat = await hamta(v.worker, { typer: [PROVTYP], arbetare, nu: new Date() });
    assert.ok(hamtat);
    await oppnaMapp(v.worker, hamtat, new Date());
    if (medMapp) await writeFile(await (await v.mappar.oppna(hamtat.id)).plats('halv.bin'), 'x');
    return hamtat.id;
  };
  const kvar = [await lamna(101, true), await lamna(102, false)];
  const nytt = await koaJobb(v.studio, 103);
  const slinga = v.slinga(async () => ({ lage: 'klart' }));
  const kor = slinga.kor();
  await v.tills('mapp_tom', 3);
  await slinga.stoppa('stopp');
  await kor;
  assert.deepEqual(v.rader.slice(0, 2).map(({ handelse }) => handelse), ['mapp_tom', 'mapp_tom']);
  assert.deepEqual(new Set(v.rader.slice(0, 2).map(({ jobb }) => jobb)), new Set(kvar));
  assert.deepEqual([v.rader[2]?.handelse, v.rader[2]?.jobb], ['jobb_hamtat', nytt]);
  assert.ok((await mapprader(v.admin)).every(({ tomd }) => tomd));
  assert.equal(existsSync(v.mappen(kvar[0] ?? '')), false);
});

test('en mapp som inte går att tömma prövas igen i vilan, och raden får sitt svar först då', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const id = await koaJobb(v.studio, 101);
  const lasta: (Date | null | undefined)[] = [];
  const mappar: Mappar = {
    ...v.mappar,
    async tom(jobbId) {
      if (lasta.length === 3) return v.mappar.tom(jobbId);
      lasta.push((await mapprader(v.admin))[0]?.tomd);
      return false;
    },
  };
  const slinga = v.slinga(async () => ({ lage: 'klart' }), { mappar });
  const kor = slinga.kor();
  await v.tills('mapp_tom');
  await slinga.stoppa('stopp');
  await kor;
  assert.deepEqual(lasta, [null, null, null]);
  assert.deepEqual(v.rader.map(({ handelse }) => handelse), ['jobb_hamtat', 'mapp_oppnad', 'jobb_klart', 'mapp_kvar', 'mapp_kvar', 'mapp_kvar', 'mapp_tom']);
  assert.ok((await mapprader(v.admin)).find(({ jobb }) => jobb === id)?.tomd);
});

// worker.test.mjs: vila och väntan efter fel
test('vilan och väntan efter fel dubblas till sitt tak, och slingan hämtar jobb igen när databasen svarar', { timeout: 120_000 }, async (t) => {
  const v = await varld(t);
  const tider: number[] = [];
  let trasig = true;
  const slinga = v.slinga(async () => ({ lage: 'klart' }), {
    db: medFore(v.worker, async (sql) => {
      if (sql !== null) return;
      tider.push(performance.now());
      if (trasig) throw new Error('Connection terminated unexpectedly');
    }),
    tider: { vilaMs: 50, langstaFelMs: 200, langstaVilaMs: 100 },
  });
  const kor = slinga.kor();
  await v.tills('ko_fel', 10);
  trasig = false;
  const fel = v.rader.filter(({ handelse }) => handelse === 'ko_fel');
  assert.deepEqual(fel.map(({ kod, antal }) => [kod, antal]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((antal) => ['otillganglig', antal]));
  // Den undre gränsen mäts med fem millisekunders marginal: en väntan på 100 mättes till 98,7 i CI, för klockan som väcker
  // och klockan som mäter går inte i takt. Dubblingen syns ändå: stegen är 50, 100 och 200. En lastad dator väntar längre.
  const avstand = (fran: number): number => (tider[fran + 1] ?? 0) - (tider[fran] ?? 0) + 5;
  assert.ok(avstand(0) >= 50 && avstand(1) >= 100 && avstand(2) >= 200 && avstand(3) >= 200, tider.join(' '));
  assert.ok(avstand(8) < 12_000, 'utan tak hade den nionde väntan varit 12,8 sekunder');

  while (tider.length < 14) await vanta(5);
  assert.ok(avstand(10) >= 50 && avstand(11) >= 100 && avstand(12) >= 100, `vilan börjar om från den kortaste: ${tider.join(' ')}`);
  const id = await koaJobb(v.studio, 101);
  await v.tills('jobb_klart');
  await slinga.stoppa('stopp');
  await kor;
  assert.equal((await jobbraden(v.admin, id)).lage, 'succeeded');
});
