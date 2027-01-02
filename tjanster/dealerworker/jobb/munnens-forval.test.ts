// Munnens förval ur det privata lagret, och kommandot som lägger in dem. Filen är påhittad och har ett eget avtryck: den riktiga ligger
// utanför Git och läses aldrig av ett prov. Inget prov skriver ut vad som står i den.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { type Fil, type Filpost, FilFel, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { nyPglite } from '@scout/prov-databas';
import type { Val } from './filer.ts';
import { laggInForvalen, laggInRaden, lasVal } from './lagg-in-forval.ts';
import { FORVALENS_AVTRYCK, forvalsfil, skapaForvalskalla } from './munnens-forval.ts';
import { Stopp } from './startinnehall/rad.ts';

const INNEHALL = Buffer.from('{"pahittat":1}');
const AVTRYCK = createHash('sha256').update(INNEHALL).digest('hex');
const RATT = forvalsfil(AVTRYCK, INNEHALL.byteLength);

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-forval-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  const klient = skapaLokalKlient(join(rot, 'filer'));
  const vag = join(rot, 'forval.json');
  await writeFile(vag, INNEHALL);
  const lager = skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp: join(rot, 'cache') });
  let jobb = 0;
  return {
    rot, admin, klient, vag, lager, studio: som('studio'),
    rad: (fil: Fil): Promise<unknown> => transaktion(admin, (tx) => registreraFil(tx, fil)),
    /** Det som en jobbkod får, i en egen mapp. Källan rör inget annat. */
    async val(privat: Pick<Val['privat'], 'medProvadFil'> = lager): Promise<Val> {
      const mappen = join(rot, `jobb-${(jobb += 1)}`);
      await mkdir(join(mappen, 'forval'), { recursive: true });
      return { db: som('dealerworker'), privat, mapp: { plats: async (namn: string) => join(mappen, namn) }, avbryt: new AbortController().signal } as unknown as Val;
    },
  };
}

test('kommandot lägger filen och raden på den egna datorn, en gång, och jobbet får den i sin mapp', async (t) => {
  const v = await varld(t);
  const kalla = skapaForvalskalla(AVTRYCK);
  assert.equal(await kalla(await v.val()), null, 'inget är inlagt');
  const lagg = () => laggInForvalen({ pool: v.studio, klient: v.klient, vag: v.vag, avtryck: AVTRYCK });
  assert.deepEqual(await lagg(), ['Munnens förval: raden är inlagd', 'Filen: är inlagd']);
  assert.deepEqual(await lagg(), ['Munnens förval: raden fanns redan', 'Filen: fanns redan']);
  const { rows } = await v.admin.query('SELECT id, kind, store, content_type, sha256, person_id FROM studio.assets WHERE id = $1', [RATT.id]);
  assert.deepEqual(rows, [{ id: RATT.id, kind: 'rorelser', store: 'blob', content_type: 'application/json', sha256: AVTRYCK, person_id: null }]);

  const plats = await kalla(await v.val());
  assert.ok(typeof plats === 'string' && INNEHALL.equals(await readFile(plats)));
  // Utan eget avtryck letar källan efter kvittots fil, och den har ett annat id.
  assert.equal(await skapaForvalskalla()(await v.val()), null);
  assert.notEqual(forvalsfil(FORVALENS_AVTRYCK, 1).id, RATT.id);
});

test('en fil med fel avtryck, fel typ eller fel slag är inga förval, och ett lager som inte svarar är ett fel', async (t) => {
  const kalla = skapaForvalskalla(AVTRYCK);
  const fall: Record<string, Partial<Fil>> = {
    'ett annat avtryck i registret': { sha256: 'ab'.repeat(32), path: RATT.path.replace(AVTRYCK, 'ab'.repeat(32)) },
    'en annan typ': { contentType: 'application/gzip', path: RATT.path.replace('.json', '.gz') },
    'ett annat slag': { slag: 'dockor', path: RATT.path.replace('rorelser/', 'dockor/') },
    'i det publika lagret': { store: 'public' },
  };
  for (const [vad, andrat] of Object.entries(fall)) {
    await t.test(vad, async (del) => {
      const v = await varld(del);
      await v.rad({ ...RATT, ...andrat });
      assert.equal(await kalla(await v.val({ medProvadFil: async () => assert.fail('filen lästes') })), null);
    });
  }
  const v = await varld(t);
  await v.rad(RATT);
  assert.equal(await kalla(await v.val()), null, 'raden finns men inte filen');
  await assert.rejects(kalla(await v.val({ medProvadFil: async () => Promise.reject(new FilFel('lagring')) })), { kod: 'lagring' });
  // Filen på platsen är en annan än den som raden säger.
  await v.klient.put(RATT.path, Buffer.from('{"pahittat":2}'), { access: 'private', contentType: 'application/json', nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
  assert.equal(await kalla(await v.val()), null, 'ett annat innehåll');
  await v.admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [RATT.id]);
  assert.equal(await kalla(await v.val({ medProvadFil: async () => assert.fail('filen lästes') })), null, 'begärd bort');
});

test('mot en databas som redan finns skrivs bara raden, och svaret säger var filen ska ligga', async (t) => {
  const v = await varld(t);
  const { rows: [databasen] } = await v.admin.query<{ namn: string }>('SELECT current_database() AS namn');
  const val = { pool: v.studio, vag: v.vag, avtryck: AVTRYCK };
  await assert.rejects(laggInRaden({ ...val, mal: { vard: 'prov.example', databas: 'en-annan' } }), { name: 'Stopp', message: /en annan än den efter --databas/ });
  assert.equal((await v.admin.query('SELECT 1 FROM studio.assets WHERE id = $1', [RATT.id])).rows.length, 0);

  const mal = { vard: 'prov.example', databas: databasen!.namn };
  const rader = await laggInRaden({ ...val, mal });
  assert.deepEqual(rader, [
    `Mål: värd prov.example, databas ${mal.databas}, roll studio`, 'Munnens förval: raden är inlagd',
    `Filen laddas inte upp här. Den ska ligga i det privata lagret på platsen ${RATT.path}, med typen application/json.`,
  ]);
  assert.equal((await laggInRaden({ ...val, mal }))[1], 'Munnens förval: raden fanns redan');
  const post: Filpost = RATT;
  assert.equal(await v.lager.provaMetadata(post), 404, 'inget är uppladdat');
  assert.ok(!rader.join('').includes('pahittat'));
});

test('en fil med ett annat avtryck än kvittots läggs aldrig in, och inte heller en som ligger i Git', async (t) => {
  const v = await varld(t);
  const val = { pool: v.studio, klient: v.klient };
  // Utan eget avtryck gäller kvittots, som den påhittade filen inte har.
  await assert.rejects(laggInForvalen({ ...val, vag: v.vag }), { name: 'Stopp', message: /inte det avtryck/ });
  await assert.rejects(laggInForvalen({ ...val, vag: join(v.vag, 'finns-inte'), avtryck: AVTRYCK }), { name: 'Stopp', message: 'Filen efter --fil går inte att läsa.' });
  await assert.rejects(laggInForvalen({ ...val, vag: join(import.meta.dirname, 'forval.json'), avtryck: AVTRYCK }), { name: 'Stopp', message: /arbetskopia/ });
  assert.equal((await v.admin.query("SELECT 1 FROM studio.assets WHERE kind = 'rorelser' AND content_type = 'application/json'")).rows.length, 0);
});

const lokal = { SCOUT_STUDIO_ADRESS: 'postgresql://studio:prov@localhost:5432/prov?sslmode=verify-full' };

test('en länk som ligger utanför men leder in i en arbetskopia nekas, både för filen och för filmappen', async (t) => {
  const v = await varld(t);
  const inne = join(v.rot, 'repo', 'under');
  await mkdir(inne, { recursive: true });
  // En annan arbetskopia har .git som en fil.
  await writeFile(join(v.rot, 'repo', '.git'), 'gitdir: någon annanstans');
  await writeFile(join(inne, 'forval.json'), INNEHALL);
  const lank = join(v.rot, 'lank');
  await symlink(inne, lank, 'junction');

  await assert.rejects(laggInForvalen({ pool: v.studio, klient: v.klient, vag: join(lank, 'forval.json'), avtryck: AVTRYCK }), { name: 'Stopp', message: /arbetskopia/ });
  assert.equal((await v.admin.query('SELECT 1 FROM studio.assets WHERE id = $1', [RATT.id])).rows.length, 0);
  // Också när den sista delen av vägen inte finns än.
  for (const filer of [lank, join(lank, 'ny', 'mapp')]) assert.throws(() => lasVal(['--fil', v.vag, '--filer', filer], lokal), { name: 'Stopp', message: /arbetskopia/ }, filer);
  assert.deepEqual(await readdir(inne), ['forval.json']);

  // En länk åt andra hållet, och en mapp som inte finns än, duger.
  const ute = join(v.rot, 'ute');
  await mkdir(ute);
  await symlink(ute, join(v.rot, 'lank-ut'), 'junction');
  for (const filer of [join(v.rot, 'lank-ut', 'ny'), join(ute, 'ny')]) assert.ok(lasVal(['--fil', v.vag, '--filer', filer], lokal));
  await rm(ute, { recursive: true });
  assert.throws(() => lasVal(['--fil', v.vag, '--filer', join(v.rot, 'lank-ut', 'ny')], lokal), { name: 'Stopp', message: /inte leder någonstans/ });
});

test('kommandot prövar målet innan det öppnar databasen', () => {
  const moln = { SCOUT_STUDIO_ADRESS: 'postgresql://studio:prov@prov.example/prov?sslmode=verify-full' };
  const mot = ['--fil', 'f.json', '--vard', 'prov.example', '--databas', 'prov'];
  const utanfor = join(tmpdir(), 'scout-filer');
  assert.deepEqual(lasVal(['--fil', 'f.json', '--filer', utanfor], lokal), { vag: 'f.json', adress: lokal.SCOUT_STUDIO_ADRESS, mal: null, filer: utanfor });
  assert.deepEqual(lasVal(mot, moln), { vag: 'f.json', adress: moln.SCOUT_STUDIO_ADRESS, mal: { vard: 'prov.example', databas: 'prov' } });

  const nekas: [argument: string[], miljo: NodeJS.ProcessEnv, text: RegExp][] = [
    [[], lokal, /^Skriv: /],
    [['--fil', 'f.json'], lokal, /^Skriv: /],
    [['--filer', utanfor], lokal, /^Skriv: /],
    [['--fil', 'f.json', '--ladda-upp'], lokal, /^Skriv: /],
    [['--fil', 'f.json', '--vard', 'prov.example'], moln, /anges tillsammans/],
    [[...mot, '--filer', utanfor], moln, /Välj --filer/],
    [['--fil', 'f.json', '--filer', import.meta.dirname], lokal, /arbetskopia/],
    [['--fil', 'f.json', '--filer', utanfor], moln, /inte på den egna datorn/],
    [['--fil', 'f.json', '--filer', utanfor], {}, /SCOUT_STUDIO_ADRESS saknas/],
    [mot, { SCOUT_STUDIO_ADRESS: 'postgresql://studio:prov@prov.example/prov?sslmode=require' }, /sslmode=verify-full/],
    [mot, { ...moln, NODE_ENV: 'production' }, /aldrig i produktionen/],
  ];
  for (const [argument, miljo, text] of nekas) {
    assert.throws(() => lasVal(argument, miljo), (fel: unknown) => fel instanceof Stopp && text.test(fel.message) && !fel.message.includes(':prov@'), argument.join(' '));
  }
});
