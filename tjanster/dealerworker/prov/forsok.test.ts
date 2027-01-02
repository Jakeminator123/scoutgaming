// Ett försök i taget, som rollen dealerworker i PGlite och med riktiga mappar på disken. Vad kön får när ett försök tar slut
// står i planens avgörande 7, och varje rad där har ett fall här.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, Lagringsfel, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, lasFil, type Filpost, type PrivatLager, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, type Hamtat } from '@scout/grund-jobb';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import { Hanger, korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { type Allalager, type Jobbkod, type Jobbkoder, Jobbstopp, type Klipplager, type Raderingslager } from '../typer.ts';
import { begarAvbrottFor, INGET_OFFENTLIGT, jobbraden, koaJobb, laggInUnderlag, mapprader, PROVTYP } from './hjalp.ts';

type Varld = Omvarld & {
  admin: Databaspool; studio: Databaspool; worker: Databaspool; rot: string; rader: string[];
  /** Köar ett jobb och hämtar det. Tidsgränsen är en minut, så att ett prov som väntar för evigt faller. */
  ta(nr?: number): Promise<Hamtat>;
  /** Händelserna i loggen, i ordning. */
  handelser(): string[];
};

async function varld(t: TestContext): Promise<Varld> {
  const rot = await mkdtemp(join(tmpdir(), 'scout-forsok-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const rader: string[] = [];
  const db = markDatabasen(worker);
  return {
    admin: pool, studio, worker, rot, rader, db, mappar,
    privat: (cacheMapp) => skapaPrivatLager({ klient: async () => skapaLokalKlient(join(rot, 'filer')), nyckel: () => 'lokal', cacheMapp }),
    offentligt: INGET_OFFENTLIGT,
    logg: skapaLogg((rad) => void rader.push(rad)),
    nu: () => new Date(),
    tider: { ...TIDER, livsteckenMs: 20 },
    async ta(nr = 101) {
      await koaJobb(studio, nr);
      const hamtat = await hamta(db, { typer: [PROVTYP], arbetare: mappar.arbetare, nu: new Date() });
      assert.ok(hamtat, 'inget jobb gick att hämta');
      return { ...hamtat, tidsgransS: 60 };
    },
    handelser: () => rader.map((rad) => (JSON.parse(rad) as { handelse: string }).handelse),
  };
}

const ALDRIG = new AbortController().signal;
const jobbmappen = (v: Varld, id: string): string => join(v.rot, 'arbete', 'jobb', id);
/** Väntar tills koden ombeds att sluta. Ger då felet som en avbruten läsning hade gett. */
const tillsAvbrott = (avbryt: AbortSignal): Promise<never> =>
  new Promise((_, nekad) => {
    const sluta = (): void => nekad(new Error('läsningen avbröts'));
    if (avbryt.aborted) sluta();
    avbryt.addEventListener('abort', sluta);
  });
/** En rad som hör till resultatet. */
const skrivRad = async (tx: Tx, id: string): Promise<void> => {
  await tx.query("INSERT INTO studio.assets (kind, store, path, sha256, bytes, content_type) VALUES ('rorelser', 'blob', $1, $2, 1, 'application/json')",
    [`forsok/${id}`, 'ab'.repeat(32)]);
};
const antalRader = async (v: Varld): Promise<number> => (await v.admin.query("SELECT FROM studio.assets WHERE path LIKE 'forsok/%'")).rows.length;

test('ett försök: raden öppen före filen, las före avslutet och spara efter, sedan tom mapp och svar', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const { id } = hamtat;
  const laget = async (tx: Tx): Promise<unknown> => (await tx.query('SELECT status FROM studio.jobs WHERE id = $1', [id])).rows[0]?.status;
  const sett: unknown[] = [];
  const mappar: Omvarld['mappar'] = {
    ...v.mappar,
    async oppna(jobbId) {
      sett.push((await mapprader(v.admin)).map(({ jobb, tomd }) => [jobb, tomd]));
      return v.mappar.oppna(jobbId);
    },
  };
  const kod: Jobbkod = async ({ mapp, hamtat: mitt }) => {
    assert.deepEqual(mitt, hamtat);
    sett.push(readdirSync(jobbmappen(v, id)));
    await writeFile(await mapp.plats('ut/svar.json'), '{}');
    return {
      lage: 'klart',
      las: async (tx) => void sett.push(await laget(tx)),
      spara: async (tx) => {
        sett.push(await laget(tx), existsSync(join(jobbmappen(v, id), 'ut', 'svar.json')));
        await skrivRad(tx, id);
      },
    };
  };

  assert.equal(await korForsok({ ...v, mappar }, hamtat, kod, ALDRIG), true);
  assert.deepEqual(sett, [[[id, null]], [], 'running', 'succeeded', true]);
  assert.equal(await antalRader(v), 1);
  assert.equal((await jobbraden(v.admin, id)).lage, 'succeeded');
  assert.equal(existsSync(jobbmappen(v, id)), false);
  assert.ok((await mapprader(v.admin))[0]?.tomd);
  assert.deepEqual(v.handelser(), ['jobb_hamtat', 'mapp_oppnad', 'jobb_klart', 'mapp_tom']);
});

// worker.test.mjs: avbrott och förlorat jobb, krasch, fel och tidsgräns
test('slutet på ett försök, en rad i taget: kön får rätt läge, försök och kod, och mappen är alltid tömd och svarad', async (t) => {
  const v = await varld(t);
  const stopp = { stopp: new Jobbstopp('stoppad'), krasch: new Jobbstopp('okant', { omtag: true }) };
  type Fall = {
    namn: string; kod: (val: Parameters<Jobbkod>[0], bryt: (skal: keyof typeof stopp) => void) => ReturnType<Jobbkod>;
    kon: readonly [lage: string, forsok: number, fel: string | null]; handelse: string; tidsgransS?: number; fore?: (id: string) => Promise<unknown>;
  };
  const kasta = (fel: () => unknown): Fall['kod'] => async () => {
    throw fel();
  };
  const fall: readonly Fall[] = [
    { namn: 'stopp', kod: ({ avbryt }, bryt) => (bryt('stopp'), tillsAvbrott(avbryt)), kon: ['queued', 0, null], handelse: 'jobb_lamnat' },
    {
      namn: 'stopp av ett betalt jobb', kod: ({ avbryt }, bryt) => (bryt('stopp'), tillsAvbrott(avbryt)), kon: ['failed', 1, 'stoppad'], handelse: 'jobb_misslyckat',
      fore: async (id) => {
        const { rows: [dealer] } = await v.admin.query("INSERT INTO studio.dealers (slug, label) VALUES ('dealer-101', 'Dealer 101') RETURNING id");
        await v.admin.query(
          "INSERT INTO studio.purchases (job_id, step, dealer_id, provider, credits_max, approved_by) VALUES ($1, 'steg-1', $2, 'leverantor-1', 30, $3)",
          [id, dealer?.id, ID.konton.scout]);
      },
    },
    { namn: 'krasch', kod: ({ avbryt }, bryt) => (bryt('krasch'), tillsAvbrott(avbryt)), kon: ['queued', 1, 'okant'], handelse: 'jobb_misslyckat' },
    {
      namn: 'koden svarar klart fast den ombads sluta', kod: async (_, bryt) => (bryt('stopp'), { lage: 'klart', spara: (tx) => skrivRad(tx, 'halvt') }),
      kon: ['queued', 0, null], handelse: 'jobb_lamnat',
    },
    { namn: 'avbryt ur livstecknet', kod: ({ avbryt }) => tillsAvbrott(avbryt), kon: ['cancelled', 1, 'avbruten'], handelse: 'jobb_avbrutet', fore: (id) => begarAvbrottFor(v.studio, id) },
    {
      namn: 'förlorat ur livstecknet', kod: async ({ avbryt, hamtat }) => {
        await v.admin.query("UPDATE studio.jobs SET worker_id = 'dator-annan' WHERE id = $1", [hamtat.id]);
        return tillsAvbrott(avbryt);
      },
      kon: ['running', 1, null], handelse: 'jobb_forlorat',
    },
    { namn: 'tidsgränsen', kod: ({ avbryt }) => tillsAvbrott(avbryt), kon: ['queued', 1, 'tidsgrans'], handelse: 'jobb_misslyckat', tidsgransS: 0.3 },
    { namn: 'Jobbstopp', kod: kasta(() => new Jobbstopp('underlag')), kon: ['failed', 1, 'underlag'], handelse: 'jobb_misslyckat' },
    { namn: 'Jobbstopp med omtag', kod: kasta(() => new Jobbstopp('lagring', { omtag: true })), kon: ['queued', 1, 'lagring'], handelse: 'jobb_misslyckat' },
    { namn: 'fel ur databasen', kod: async ({ db }) => (await db.query('SELECT 1/0'), { lage: 'klart' }), kon: ['queued', 1, 'databas'], handelse: 'jobb_misslyckat' },
    { namn: 'databasens säkra fel', kod: kasta(() => new Lagringsfel('konflikt')), kon: ['queued', 1, 'databas'], handelse: 'jobb_misslyckat' },
    { namn: 'fel ur fillagret', kod: kasta(() => new FilFel('lagring')), kon: ['queued', 1, 'lagring'], handelse: 'jobb_misslyckat' },
    { namn: 'allt annat', kod: kasta(() => new TypeError('okänt fel')), kon: ['failed', 1, 'okant'], handelse: 'jobb_misslyckat' },
    { namn: 'koden vill vänta', kod: async () => ({ lage: 'vanta', till: new Date('2040-01-01') }), kon: ['queued', 0, null], handelse: 'jobb_lamnat' },
    {
      namn: 'framsteg med fel form', kod: ({ avbryt, framsteg }) => (framsteg({ steg: 'två ord', tal: {} }), tillsAvbrott(avbryt)),
      kon: ['failed', 1, 'okant'], handelse: 'jobb_misslyckat',
    },
  ];
  for (const [nr, { namn, kod, kon, handelse, tidsgransS, fore }] of fall.entries()) {
    const hamtat = await v.ta(200 + nr);
    await fore?.(hamtat.id);
    v.rader.length = 0;
    const avbrott = new AbortController();
    const svar = await korForsok(
      v, { ...hamtat, ...(tidsgransS !== undefined && { tidsgransS }) },
      async (val) => {
        await writeFile(await val.mapp.plats('halv.bin'), 'x');
        return kod(val, (skal) => avbrott.abort(stopp[skal]));
      },
      avbrott.signal,
    );
    const { lage, forsok, fel, tidigast } = await jobbraden(v.admin, hamtat.id);
    assert.deepEqual([lage, forsok, fel], kon, namn);
    if (namn === 'koden vill vänta') assert.deepEqual(tidigast, new Date('2040-01-01'));
    assert.equal(svar, true, namn);
    assert.equal(existsSync(jobbmappen(v, hamtat.id)), false, namn);
    assert.ok((await mapprader(v.admin)).find(({ jobb }) => jobb === hamtat.id)?.tomd, namn);
    assert.deepEqual(v.handelser(), ['jobb_hamtat', 'mapp_oppnad', handelse, 'mapp_tom'], namn);
    // Annars hade ett jobb som köats om hämtats i nästa fall.
    await v.admin.query("UPDATE studio.jobs SET available_at = '2040-01-01' WHERE id = $1 AND status = 'queued'", [hamtat.id]);
  }
  assert.equal(await antalRader(v), 0);
});

test('avbrottet begärs precis före avslutet: resultatet rullas tillbaka och jobbet blir avbrutet', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const kod: Jobbkod = async () => {
    await begarAvbrottFor(v.studio, hamtat.id);
    return { lage: 'klart', las: (tx) => skrivRad(tx, 'fore'), spara: (tx) => skrivRad(tx, 'efter') };
  };
  await korForsok({ ...v, tider: TIDER }, hamtat, kod, ALDRIG);
  const { lage, fel } = await jobbraden(v.admin, hamtat.id);
  assert.deepEqual([lage, fel, await antalRader(v)], ['cancelled', 'avbruten', 0]);
});

test('ett fel med fri text når varken loggen, last_error eller någon annan kolumn, varifrån det än kommer', async (t) => {
  const v = await varld(t);
  const TEXT = 'Person A, postgresql://roll:losen@vard.invalid/x';
  const fel = (): Error => Object.assign(new Error(TEXT, { cause: new Error(TEXT) }), { name: TEXT, code: TEXT, kod: TEXT, path: TEXT });
  const kasta = async (): Promise<never> => {
    throw fel();
  };
  const koder: readonly Jobbkod[] = [
    kasta,
    async () => Promise.reject(TEXT as unknown as Error),
    async () => ({ lage: 'klart', las: kasta }),
    async () => ({ lage: 'klart', spara: kasta }),
    async ({ db }) => (await db.query('SELECT $1::int', [TEXT]), { lage: 'klart' }),
    async ({ framsteg }) => (framsteg({ steg: TEXT, tal: {} }), { lage: 'klart' }),
    async () => Promise.reject(Object.assign(new Jobbstopp('underlag'), { kod: TEXT, message: TEXT })),
  ];
  for (const [nr, kod] of koder.entries()) {
    const { id } = await v.ta(300 + nr);
    await korForsok(v, await tagen(v, id), kod, ALDRIG);
    const { rows: [rad] } = await v.admin.query('SELECT * FROM studio.jobs WHERE id = $1', [id]);
    assert.match(String(rad?.last_error), nr === 4 ? /^databas$/ : /^okant$/);
    assert.doesNotMatch(JSON.stringify(rad), /Person A|losen/);
    await v.admin.query("UPDATE studio.jobs SET available_at = '2040-01-01' WHERE id = $1 AND status = 'queued'", [id]);
  }
  assert.equal(v.rader.length, koder.length * 4);
  assert.doesNotMatch(v.rader.join('\n'), /Person A|losen/);
});

/** Beviset för ett jobb som redan är hämtat. */
async function tagen(v: Varld, id: string): Promise<Hamtat> {
  const { rows: [rad] } = await v.admin.query<{ started_at: Date; attempts: number }>('SELECT started_at, attempts FROM studio.jobs WHERE id = $1', [id]);
  assert.ok(rad);
  return {
    id, typ: PROVTYP, payload: {}, mal: null, bestallningId: null, personId: null, skapadAv: ID.konton.scout, arbetare: v.mappar.arbetare,
    forsok: rad.attempts, hogstForsok: 3, startad: rad.started_at, tidsgransS: 60,
  };
}

test('spara som faller lämnar inget halvt: varken raden före felet eller jobbets avslut', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  await korForsok(v, hamtat, async () => ({
    lage: 'klart',
    las: (tx) => skrivRad(tx, 'las'),
    // Andra raden har samma sökväg och nekas av databasen.
    spara: async (tx) => {
      await skrivRad(tx, 'dubbel');
      await skrivRad(tx, 'dubbel');
    },
  }), ALDRIG);
  const { lage, forsok, fel } = await jobbraden(v.admin, hamtat.id);
  assert.deepEqual([lage, forsok, fel, await antalRader(v)], ['queued', 1, 'databas', 0]);
});

/** Samma pool, men livstecknen går genom svara i stället när den ger något. */
const medLivstecken = (pool: Databaspool, svara: () => Promise<never> | null): Databaspool =>
  markDatabasen({ connect: () => pool.connect(), end: () => pool.end(), query: (sql, varden) => (sql.includes('heartbeat_at = greatest') && svara()) || pool.query(sql, varden) });

// worker.test.mjs: tre livstecken
test('tre livstecken i rad utan svar stoppar jobbet, och ett svar emellan börjar om räkningen', async (t) => {
  const v = await varld(t);
  const brutet = (): Promise<never> => Promise.reject(new Error('Connection terminated unexpectedly'));
  const missar = (): unknown[] => v.rader.map((rad) => JSON.parse(rad) as { handelse: string; antal?: number }).filter(({ handelse }) => handelse === 'ko_fel').map(({ antal }) => antal);

  const forst = await v.ta(101);
  let nr = 0;
  const db = medLivstecken(v.worker, () => ((nr += 1) === 3 ? null : brutet()));
  await korForsok({ ...v, db }, forst, ({ avbryt }) => tillsAvbrott(avbryt), ALDRIG);
  const { lage, forsok, fel } = await jobbraden(v.admin, forst.id);
  assert.deepEqual([lage, forsok, fel], ['queued', 1, 'databas']);
  assert.deepEqual(missar(), [1, 2, 1, 2, 3]);

  v.rader.length = 0;
  const andra = await v.ta(102);
  const tyst = medLivstecken(v.worker, () => new Promise<never>(() => {}));
  await korForsok({ ...v, db: tyst, tider: { ...v.tider, svarMs: 20 } }, andra, ({ avbryt }) => tillsAvbrott(avbryt), ALDRIG);
  assert.equal((await jobbraden(v.admin, andra.id)).fel, 'databas', 'ett svar som aldrig kommer är också ett missat livstecken');
  assert.deepEqual(missar(), [1, 2, 3]);
});

// worker.test.mjs: det sista steget följer med avslutet
test('framsteget går med livstecknet medan koden kör, och det sista skickas före avslutet', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const kod: Jobbkod = async ({ framsteg }) => {
    framsteg({ steg: 'laser', tal: { klara: 1 } });
    while ((await jobbraden(v.admin, hamtat.id)).framsteg === null) await vanta(10);
    framsteg({ steg: 'skriver', tal: { klara: 2 } });
    return { lage: 'klart' };
  };
  await korForsok(v, hamtat, kod, ALDRIG);
  const { lage, framsteg } = await jobbraden(v.admin, hamtat.id);
  assert.deepEqual([lage, framsteg], ['succeeded', { steg: 'skriver', tal: { klara: 2 } }]);
});

test('framsteget skickas också före vanta, när varvet är kortare än takten på livstecknen', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const kod: Jobbkod = async ({ framsteg }) => (framsteg({ steg: 'vantar', tal: { jobb: 1 } }), { lage: 'vanta', till: new Date('2040-01-01') });
  await korForsok({ ...v, tider: TIDER }, hamtat, kod, ALDRIG);
  const { lage, forsok, framsteg } = await jobbraden(v.admin, hamtat.id);
  assert.deepEqual([lage, forsok, framsteg], ['queued', 0, { steg: 'vantar', tal: { jobb: 1 } }]);
});

test('en kod som inte slutar när den ombeds ger Hanger, och varken mappen, raden eller jobbet rörs', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const avbrott = new AbortController();
  const slapp = Promise.withResolvers<never>();
  const kod: Jobbkod = async ({ mapp }) => {
    await writeFile(await mapp.plats('halv.bin'), 'x');
    avbrott.abort(new Jobbstopp('stoppad'));
    return slapp.promise;
  };
  await assert.rejects(korForsok({ ...v, tider: { ...v.tider, slappMs: 50 } }, hamtat, kod, avbrott.signal), Hanger);
  assert.deepEqual(readdirSync(jobbmappen(v, hamtat.id)), ['halv.bin']);
  assert.equal((await mapprader(v.admin))[0]?.tomd, null);
  assert.equal((await jobbraden(v.admin, hamtat.id)).lage, 'running');
  assert.deepEqual(v.handelser(), ['jobb_hamtat', 'mapp_oppnad']);
});

test('ett sparande som aldrig blir klart ger också Hanger', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const slapp = Promise.withResolvers<void>();
  await assert.rejects(korForsok({ ...v, tider: { ...v.tider, avslutMs: 50 } }, hamtat, async () => ({ lage: 'klart', las: () => slapp.promise }), ALDRIG), Hanger);
  assert.ok(existsSync(jobbmappen(v, hamtat.id)));
  // Anslutningen lämnas tillbaka, så att databasen går att stänga.
  slapp.resolve();
});

// worker.test.mjs: kort och långt jobb vid stopp
test('ett stopp före koden kör den aldrig, och ett stopp medan resultatet sparas sparar det', async (t) => {
  const v = await varld(t);
  const forst = await v.ta(101);
  let kord = false;
  await korForsok(v, forst, async () => ((kord = true), { lage: 'klart' }), AbortSignal.abort(new Jobbstopp('stoppad')));
  const rad = await jobbraden(v.admin, forst.id);
  assert.deepEqual([kord, rad.lage, rad.forsok], [false, 'queued', 0]);
  await v.admin.query("UPDATE studio.jobs SET available_at = '2040-01-01' WHERE id = $1", [forst.id]);

  const andra = await v.ta(102);
  const avbrott = new AbortController();
  await korForsok(v, andra, async () => ({ lage: 'klart', las: async () => avbrott.abort(new Jobbstopp('stoppad')), spara: (tx) => skrivRad(tx, 'hel') }), avbrott.signal);
  assert.deepEqual([(await jobbraden(v.admin, andra.id)).lage, await antalRader(v)], ['succeeded', 1]);
});

test('går raden inte att öppna skapas ingen mapp och koden körs inte', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  await v.admin.query("UPDATE studio.jobs SET worker_id = 'dator-annan' WHERE id = $1", [hamtat.id]);
  let oppnad = false;
  const mappar: Omvarld['mappar'] = { ...v.mappar, oppna: (jobbId) => ((oppnad = true), v.mappar.oppna(jobbId)) };
  assert.equal(await korForsok({ ...v, mappar }, hamtat, async () => assert.fail('koden kördes'), ALDRIG), true);
  assert.equal(oppnad, false);
  assert.deepEqual([await mapprader(v.admin), existsSync(jobbmappen(v, hamtat.id))], [[], false]);
  assert.deepEqual(v.handelser(), ['jobb_hamtat', 'jobb_forlorat', 'mapp_tom']);
});

test('en mapp som inte går att tömma ger inget svar, fast jobbet är klart', async (t) => {
  const v = await varld(t);
  const hamtat = await v.ta();
  const mappar = { ...v.mappar, tom: async () => false };
  assert.equal(await korForsok({ ...v, mappar }, hamtat, async () => ({ lage: 'klart' }), ALDRIG), false);
  assert.equal((await jobbraden(v.admin, hamtat.id)).lage, 'succeeded');
  assert.equal((await mapprader(v.admin))[0]?.tomd, null);
  assert.deepEqual(v.handelser().slice(-2), ['jobb_klart', 'mapp_kvar']);
});

/** En ny fils post i det privata lagret. */
function post(innehall: Buffer): { id: string; fil: Filpost } {
  const [id, sha256] = [randomUUID(), createHash('sha256').update(innehall).digest('hex')];
  return { id, fil: { store: 'blob', path: filsokvag('rorelser', id, sha256, 'application/json'), sha256, bytes: innehall.length, contentType: 'application/json' } };
}

test('det som koden startade och inte väntade på stoppas före tömningen, och når varken fillagret eller mappen efteråt', async (t) => {
  const v = await varld(t);
  const innehall = Buffer.from('{"rutor":1}');
  const [kalla, sen] = [post(innehall), post(innehall)];
  await v.privat(join(v.rot, 'cache')).spara(kalla.fil, innehall);
  const slutkoder: readonly [Jobbkod, readonly unknown[]][] = [
    [async () => Promise.reject(new Jobbstopp('underlag')), ['failed', 'underlag']],
    [async () => ({ lage: 'klart' }), ['succeeded', null]],
  ];
  for (const [nr, [slut, kon]] of slutkoder.entries()) {
    const hamtat = await v.ta(401 + nr);
    const las = Promise.withResolvers<void>();
    const tomd = Promise.withResolvers<void>();
    let laser = false;
    let grenen: Promise<unknown[]> | undefined;
    const kod: Jobbkod = async (val) => {
      const { privat, mapp, avbryt } = val;
      grenen = (async () => {
        // Utan avbryt, som när den som skrev koden glömde den.
        await privat.medProvadFil(kalla.fil, async () => {
          laser = true;
          las.resolve();
          await tillsAvbrott(avbryt).catch(() => {});
          await vanta(100);
          laser = false;
        }).catch(() => {});
        await tomd.promise;
        const nekade = await Promise.allSettled([
          privat.spara(sen.fil, innehall), privat.medProvadFil(kalla.fil, async () => {}), privat.provaInnehall(kalla.fil), privat.provaMetadata(kalla.fil),
          mapp.plats('sen.bin'),
        ]);
        return nekade.map((svar) => (svar.status === 'rejected' ? (svar.reason as { kod?: unknown }).kod : 'gick'));
      })();
      await las.promise;
      return slut(val);
    };
    const mappar: Omvarld['mappar'] = {
      ...v.mappar,
      async tom(jobbId) {
        assert.equal(laser, false, 'mappen töms medan en fil används');
        return v.mappar.tom(jobbId);
      },
    };
    assert.equal(await korForsok({ ...v, mappar }, hamtat, kod, ALDRIG), true);
    // Mappen finns igen med samma namn, som när jobbet hämtas en gång till. Det som är kvar av det gamla försöket når den inte.
    await v.mappar.oppna(hamtat.id);
    tomd.resolve();
    assert.deepEqual(await grenen, ['avbruten', 'avbruten', 'avbruten', 'avbruten', 'stoppad']);
    assert.deepEqual(readdirSync(jobbmappen(v, hamtat.id)), []);
    const { lage, fel } = await jobbraden(v.admin, hamtat.id);
    assert.deepEqual([lage, fel], kon);
  }
});

/** Köar raderingen av en påhittad person förbi studion, eftersom bara innehall/personer får utfärda beviset, och hämtar den. */
async function taRadering(v: Varld): Promise<Hamtat> {
  const { rows: [person] } = await v.admin.query<{ id: string }>(
    "INSERT INTO studio.persons (slug, label, status, created_by) VALUES ('person-501', 'Person 501', 'erasing', $1) RETURNING id", [ID.konton.scout]);
  assert.ok(person);
  await v.admin.query(
    `INSERT INTO studio.jobs (kind, payload, target_key, person_id, max_attempts, lease_seconds, created_by, available_at)
     VALUES ('radera-person', '{}', $1, $2, 20, 300, $3, now() - interval '1 minute')`, [`person/${person.id}`, person.id, ID.konton.scout]);
  const hamtat = await hamta(v.db, { typer: ['radera-person'], arbetare: v.mappar.arbetare, nu: new Date() });
  assert.ok(hamtat);
  return hamtat;
}

test('bara raderingen av en person får taBort och det publika lagret, och de slutar gälla med försöket', async (t) => {
  // Tar emot signalen som lagren gör: är den bruten nekas anropet.
  const publika: string[] = [];
  const nekaBrutet = (avbryt?: AbortSignal): void => {
    if (avbryt?.aborted) throw new FilFel('avbruten');
  };
  const v: Varld = {
    ...(await varld(t)),
    offentligt: {
      publikt: {
        taBort: async ({ path }, avbryt) => (nekaBrutet(avbryt), void publika.push(path)),
        spara: async () => assert.fail('raderingen sparar inget'),
      },
      adressenNekar: async (_, avbryt) => (nekaBrutet(avbryt), true),
    },
  };
  const innehall = Buffer.from('{"rutor":1}');
  const [fil, granne] = [post(innehall).fil, post(innehall).fil];
  const utanfor = v.privat(join(v.rot, 'cache'));
  for (const en of [fil, granne]) await utanfor.spara(en, innehall);

  // En annan typ har den inte när koden kör, också om koden skriver sig förbi typen.
  let sett: unknown;
  await korForsok(v, await v.ta(501), async ({ privat }) => {
    sett = (['taBort', 'publikt', 'adressenNekar'] satisfies (keyof Raderingslager)[]).map((namn) => namn in privat);
    return { lage: 'klart' };
  }, ALDRIG);
  assert.deepEqual(sett, [false, false, false]);

  const hamtat = await taRadering(v);
  let sparat: Raderingslager | undefined;
  const radera: Jobbkod<Raderingslager> = async ({ privat }) => {
    sparat = privat;
    await privat.taBort(fil);
    await privat.publikt.taBort(fil);
    assert.equal(await privat.adressenNekar(fil.path), true);
    return { lage: 'klart' };
  };
  await korForsok(v, hamtat, radera, ALDRIG);
  assert.equal((await jobbraden(v.admin, hamtat.id)).lage, 'succeeded');
  assert.deepEqual([await utanfor.provaMetadata(fil), await utanfor.provaMetadata(granne)], [404, 200]);
  for (const sent of [() => sparat!.taBort(granne), () => sparat!.publikt.taBort(granne), () => sparat!.adressenNekar(granne.path)]) {
    await assert.rejects(sent, { kod: 'avbruten' });
  }
  assert.deepEqual([await utanfor.provaMetadata(granne), publika], [200, [fil.path]], 'efter försöket tas ingenting bort');

  // Listan i jobb/index.ts tar bara emot en sådan kod under radera-person. Går det andra igenom fäller npm run typer raden.
  const ratt: Jobbkoder = { 'radera-person': radera, [PROVTYP]: async () => ({ lage: 'klart' }) };
  // @ts-expect-error taBort finns inte för den typen
  const fel: Jobbkoder = { 'baka-rorelser': radera };
  assert.deepEqual([ratt['radera-person'], fel['baka-rorelser']], [radera, radera]);
});

/** Ett publikt filmklipp utan person, som i registret. */
function klippfil(innehall: Buffer): Fil {
  const { id, fil } = post(innehall);
  return { ...fil, id, slag: 'filmklipp', store: 'public', personId: null, path: filsokvag('filmklipp', id, fil.sha256, fil.contentType) };
}

/** Köar och hämtar ett jobb av typen, som `ta` gör för provets egen typ. */
async function taAv(v: Varld, typ: Hamtat['typ'], nr: number): Promise<Hamtat> {
  if (typ === 'radera-person') return taRadering(v);
  await koaJobb(v.studio, nr, { typ });
  const hamtat = await hamta(v.db, { typer: [typ], arbetare: v.mappar.arbetare, nu: new Date() });
  assert.ok(hamtat);
  return hamtat;
}

test('bara klippen ur en tagning får läggas i det publika lagret, och bara publika filmklipp utan person', async (t) => {
  const sparade: unknown[][] = [];
  const v: Varld = {
    ...(await varld(t)),
    offentligt: {
      publikt: { taBort: async () => assert.fail('inget tas bort'), spara: async (...allt) => (sparade.push(allt), { url: '' }) },
      adressenNekar: async () => true,
    },
  };
  const innehall = Buffer.from('klippet');
  const klippet = klippfil(innehall);

  const NAMN = ['sparaFilmklipp', 'adressenNekar', 'taBort', 'publikt'] as const satisfies readonly (keyof Allalager)[];
  const nar = async (typ: Hamtat['typ'], nr: number): Promise<string[]> => {
    let sett: string[] = [];
    await korForsok(v, await taAv(v, typ, nr), async ({ privat }) => {
      sett = NAMN.filter((namn) => namn in privat);
      return { lage: 'klart' };
    }, ALDRIG);
    return sett;
  };
  for (const [i, typ] of (['las-tagning', 'baka-rorelser', 'tvatta-bild', 'ta-emot-docka', 'latta-varianter'] as const).entries()) {
    assert.deepEqual(await nar(typ, 511 + i), [], typ);
  }
  assert.deepEqual(await nar('radera-person', 520), ['adressenNekar', 'taBort', 'publikt']);
  assert.deepEqual(await nar('kapa-tagning', 521), ['sparaFilmklipp', 'adressenNekar']);

  let sparat: Klipplager | undefined;
  const kapa: Jobbkod<Klipplager> = async ({ privat }) => {
    sparat = privat;
    await privat.sparaFilmklipp(klippet, innehall);
    for (const fel of [{ slag: 'dockor' }, { slag: 'scener' }, { store: 'blob' }, { personId: ID.konton.scout }] satisfies Partial<Fil>[]) {
      await assert.rejects(privat.sparaFilmklipp({ ...klippet, ...fel }, innehall), { kod: 'nekad' }, JSON.stringify(fel));
    }
    return { lage: 'klart' };
  };
  const hamtat = await taAv(v, 'kapa-tagning', 522);
  await korForsok(v, hamtat, kapa, ALDRIG);
  assert.equal((await jobbraden(v.admin, hamtat.id)).lage, 'succeeded');
  await assert.rejects(sparat!.sparaFilmklipp(klippet, innehall), { kod: 'avbruten' }, 'efter försöket sparas inget');
  // Bara filen och innehållet: inget val som ger kopiorna ute på nätet en längre livslängd.
  assert.deepEqual(sparade, [[klippet, innehall]]);

  const ratt: Jobbkoder = { 'kapa-tagning': kapa };
  // @ts-expect-error sparaFilmklipp finns inte för den typen
  const fel: Jobbkoder = { 'las-tagning': kapa };
  assert.deepEqual([ratt['kapa-tagning'], fel['las-tagning']], [kapa, kapa]);
});

test('en uppladdning som pågår när försöket slutar hinner sluta före tömningen', async (t) => {
  const v = await varld(t);
  const slapp = Promise.withResolvers<void>();
  const handelser: string[] = [];
  const spara: Omvarld['offentligt']['publikt']['spara'] = async () => {
    handelser.push('börjar');
    await slapp.promise;
    handelser.push('slutar');
    return { url: '' };
  };
  const mappar: Omvarld['mappar'] = { ...v.mappar, tom: async (jobbId) => (handelser.push('töms'), v.mappar.tom(jobbId)) };
  const kapa: Jobbkod<Klipplager> = async ({ privat }) => {
    const innehall = Buffer.from('x');
    void privat.sparaFilmklipp(klippfil(innehall), innehall).catch(() => {});
    setTimeout(slapp.resolve, 100);
    return { lage: 'klart' };
  };
  const offentligt = { ...INGET_OFFENTLIGT, publikt: { ...INGET_OFFENTLIGT.publikt, spara } };
  assert.equal(await korForsok({ ...v, offentligt, mappar }, await taAv(v, 'kapa-tagning', 531), kapa, ALDRIG), true);
  assert.deepEqual(handelser, ['börjar', 'slutar', 'töms']);
});

test('en radering som pågår när försöket slutar hinner sluta före tömningen', async (t) => {
  const v = await varld(t);
  const slapp = Promise.withResolvers<void>();
  const handelser: string[] = [];
  const privat = (): PrivatLager => ({
    taBort: async () => {
      handelser.push('börjar');
      await slapp.promise;
      handelser.push('slutar');
    },
  } as Partial<PrivatLager> as PrivatLager);
  const mappar: Omvarld['mappar'] = { ...v.mappar, tom: async (jobbId) => (handelser.push('töms'), v.mappar.tom(jobbId)) };
  const radera: Jobbkod<Raderingslager> = async (val) => {
    void val.privat.taBort(post(Buffer.from('x')).fil).catch(() => {});
    setTimeout(slapp.resolve, 100);
    return { lage: 'klart' };
  };
  assert.equal(await korForsok({ ...v, privat, mappar }, await taRadering(v), radera, ALDRIG), true);
  assert.deepEqual(handelser, ['börjar', 'slutar', 'töms']);
});

test('ett anrop till fillagret som aldrig slutar ger Hanger, och raden för mappen står öppen', async (t) => {
  const v = await varld(t);
  const innehall = Buffer.from('{"rutor":1}');
  const { fil } = post(innehall);
  await v.privat(join(v.rot, 'cache')).spara(fil, innehall);
  const hamtat = await v.ta();
  const slapp = Promise.withResolvers<void>();
  let sista: Promise<unknown> | undefined;
  const kod: Jobbkod = async ({ privat }) => {
    const las = Promise.withResolvers<void>();
    sista = privat.medProvadFil(fil, () => (las.resolve(), slapp.promise)).catch(() => {});
    await las.promise;
    return { lage: 'klart' };
  };
  await assert.rejects(korForsok({ ...v, tider: { ...v.tider, slappMs: 50 } }, hamtat, kod, ALDRIG), Hanger);
  assert.ok(existsSync(jobbmappen(v, hamtat.id)));
  assert.equal((await mapprader(v.admin))[0]?.tomd, null);
  slapp.resolve();
  await sista;
});

test('en fil går ur det privata lagret, genom jobbets mapp och tillbaka som en ny fil i registret, och det hämtade töms med mappen', async (t) => {
  const v = await varld(t);
  const [fore, efter] = [Buffer.from('{"rutor":1}'), Buffer.from('{"rutor":1}\n')];
  const [kalla, ny] = [post(fore), post(efter)];
  const utanfor = v.privat(join(v.rot, 'cache'));
  await utanfor.spara(kalla.fil, fore);
  const hamtat = await v.ta();
  let lagrets: string[] = [];
  const kod: Jobbkod = async ({ privat, mapp, avbryt }) => {
    const plats = await mapp.plats('in/rorelse.json');
    await privat.medProvadFil(kalla.fil, async (fil) => writeFile(plats, `${await fil.readFile('utf8')}\n`), avbryt);
    await privat.spara(ny.fil, await readFile(plats), avbryt);
    lagrets = readdirSync(join(jobbmappen(v, hamtat.id), '~hamtat'));
    // Inget hämtat får ligga någon annanstans: bara jobbets mapp töms.
    assert.deepEqual(readdirSync(join(v.rot, 'arbete')).sort(), ['arbetare', 'jobb']);
    await assert.rejects(mapp.plats('~hamtat/fil'), Jobbstopp);
    return {
      lage: 'klart',
      spara: async (tx) => void (await registreraFil(tx, { ...ny.fil, store: 'blob', id: ny.id, slag: 'rorelser', personId: null })),
    };
  };
  await korForsok(v, hamtat, kod, ALDRIG);
  assert.equal((await jobbraden(v.admin, hamtat.id)).lage, 'succeeded');
  assert.equal(lagrets.length, 2, 'den lästa och den sparade');
  await utanfor.provaInnehall(ny.fil);
  assert.equal((await lasFil(v.worker, ny.id)).sha256, ny.fil.sha256);
  assert.equal(existsSync(jobbmappen(v, hamtat.id)), false);
});
