// Snabblägets mediesteg i imagen: bankuppladdningen skriver exakt det BANK.json-format workern läser, adaptern hämtar
// materialbanken, speglar ny-dealers skript och Dealer Factorys kod till tillståndet och nekar det som kräver studions server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readlinkSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { BANKS, FILMBANKS, REQUIREMENTS, STANDARD_FILMBANK, createSnabblageKind, defaultChecks, defaultRoots, prepareState } from '../kinds/snabblage.mjs';
import { createBankReader } from '../lib/bank.mjs';
import { BANKS as UPLOAD_BANKS, localBank, parseSums, uploadBank } from '../tools/upload-bank.mjs';

const code = expected => error => error?.code === expected;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const job = payload => ({ id: '6f1c2b3a-4d5e-4f60-8a71-000000000201', kind: 'snabblage', attempt: 1, maxAttempts: 1,
  payload: validateStudioJobRequest({ kind: 'snabblage', payload }).payload });
function fakeJournal() {
  const notes = [];
  return { notes, journal: { async step(_id, _label, work) { return work(); }, async plan() {}, async paid() {}, async note(text) { notes.push(text); }, async artifact() {} } };
}
function memoryBlob() {
  const store = new Map(), order = [];
  class BlobNotFoundError extends Error {}
  return { store, order, sdk: { BlobNotFoundError,
    async put(key, body, options) {
      assert.equal(options.access, 'private'); assert.equal(options.addRandomSuffix, false);
      order.push(key); store.set(key, Buffer.from(body)); return { pathname: key };
    },
    async get(key, options) {
      assert.equal(options.access, 'private');
      if (!store.has(key)) throw new BlobNotFoundError(key);
      return { statusCode: 200, stream: new Blob([store.get(key)]).stream(), blob: { url: `https://fixture123.private.blob.vercel-storage.com/${key}` } };
    } } };
}

test('the bank upload writes the BANK.json the worker reads, checks sha256, skips matching files and writes BANK.json last', async () => {
  assert.deepEqual(Object.keys(UPLOAD_BANKS).sort(), [...FILMBANKS, BANKS.material].sort(), 'one upload list per bank the adapter hydrates');
  assert.ok(FILMBANKS.includes(BANKS.bank) && FILMBANKS.includes(STANDARD_FILMBANK) && STANDARD_FILMBANK === 'astrid2');
  // Standard 2 is a whole bank in paow-v1's format: plan, five blocks, VILA, the registered profile and the manifest.
  const astrid2 = UPLOAD_BANKS.astrid2.map(([path]) => path);
  assert.deepEqual(astrid2.filter(path => path.startsWith('motion_blocks/')), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map(n => `motion_blocks/block_${n}.mp4`), 'ett block per -iu-tagning');
  for (const path of ['plan.json', 'pose_references/VILA.png', 'reference/astrid2_filmed_profile_kevin-99d6447b.json', 'manifest.json']) assert.ok(astrid2.includes(path), path);
  assert.ok(UPLOAD_BANKS.astrid2.every(([path, from, size, hash]) => path === from && size > 0 && /^[a-f0-9]{64}$/.test(hash)));
  assert.deepEqual(parseSums(`${'a'.repeat(64)}  motion_blocks/block_01.mp4\r\n`), new Map([['motion_blocks/block_01.mp4', 'a'.repeat(64)]]));
  const spec = UPLOAD_BANKS['snabblage-material'], saved = spec.map(row => [...row]);
  const bytes = new Map(spec.map(([path]) => [join('src', ...path.split('/')), Buffer.from(`fixture ${path}`)]));
  // Fixture bytes: the pinned size and sha256 follow them for the test and are restored afterwards.
  for (const row of spec) { const body = bytes.get(join('src', ...row[1].split('/'))); row[2] = body.length; row[3] = sha(body); }
  try {
    const readBytes = async path => bytes.get(path) ?? Promise.reject(new Error('ENOENT'));
    const local = await localBank('snabblage-material', { source: 'src', readBytes });
    const { store, order, sdk } = memoryBlob();
    assert.deepEqual(await uploadBank(local, { sdk, token: 'vercel_blob_rw_x_y' }), { uploaded: spec.length, skipped: 0 });
    assert.equal(order.at(-1), 'croupier/bank/snabblage-material/BANK.json', 'BANK.json is written last');
    assert.deepEqual(await uploadBank(local, { sdk, token: 'vercel_blob_rw_x_y' }), { uploaded: 0, skipped: spec.length }, 'a matching file is not uploaded again');
    assert.ok([...store.keys()].every(key => key.startsWith('croupier/bank/snabblage-material/')));
    const dir = await mkdtemp(join(tmpdir(), 'bank-upload-'));
    const hydrated = await createBankReader({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_x' }, client: async () => sdk }).hydrate('snabblage-material', dir);
    assert.equal(hydrated.fetched, spec.length, 'the worker reads exactly what the script uploaded');
    assert.equal(await readFile(join(dir, '37-nordiskt-bord', 'N2-bord.png'), 'utf8'), 'fixture 37-nordiskt-bord/N2-bord.png');
    bytes.set(join('src', '31-stolskandidater', 'S1-stol-alfa.png'), Buffer.from('ändrad'));
    await assert.rejects(localBank('snabblage-material', { source: 'src', readBytes }), code('file_mismatch'));
    await assert.rejects(localBank('paow', { source: 'src', readBytes }), code('file_missing'));
  } finally { spec.forEach((row, i) => row.splice(0, 4, ...saved[i])); }
});

test('the image steps hydrate the material bank, mirror the reused scripts and refuse what needs the studio server', async () => {
  assert.deepEqual(['entre', 'lobbymedia'].map(step => REQUIREMENTS[step].includes('studioServer')), [true, true]);
  for (const step of ['portratt', 'bakgrund', 'bord', 'stol', 'dealer', 'placering', 'scen', 'loopar', 'paket']) {
    assert.equal(REQUIREMENTS[step].some(name => ['studioServer', 'chromium'].includes(name)), false, `${step} runs in the image`);
  }
  const state = await mkdtemp(join(tmpdir(), 'snabblage-image-')), roots = defaultRoots({ state });
  const checks = defaultChecks(roots);
  assert.deepEqual([checks.studioApp(), checks.skript(), checks.studioServer()], [true, true, false], 'the repository holds what the image copies');
  const script = join(state, 'step.mjs');
  await writeFile(script, "process.stdout.write(JSON.stringify({ type: 'result', files: {}, steg: { status: 'klar' } }) + '\\n');\n");
  const hydrations = [];
  const bank = { async hydrate(name, dir) { hydrations.push([name, dir]); await mkdir(dir, { recursive: true }); return { dir, files: ['a'], fetched: 1 }; } };
  const all = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'runway'].map(name => [name, () => true]));
  const run = createSnabblageKind({ roots, checks: all, bank, script });
  const { notes, journal } = fakeJournal(), signal = new AbortController().signal;
  assert.equal((await run({ job: job({ namn: 'jakob-3', steg: 'stol' }), journal, signal, workDir: state, env: {} })).summary, 'Stol för jakob-3: klar.');
  assert.deepEqual(hydrations, [['snabblage-material', roots.material]]);
  assert.ok(notes.includes('Materialbanken snabblage-material: 1 filer, 1 hämtade ur Blob.'));
  await run({ job: job({ namn: 'jakob-3', steg: 'paket' }), journal, signal, workDir: state, env: {} });
  assert.ok(['robot-import.mjs', 'robot/skript/build_klippkarta_robot.mjs', 'vera-stopp2/patch_floor.py', 'skript/entre-utgang/finish.py'].every(file => existsSync(join(state, file))));
  assert.equal(existsSync(join(state, 'SOURCE.md')), false);
  await assert.rejects(createSnabblageKind({ roots, checks: { ...all, chromium: () => true }, bank, script })({ job: job({ namn: 'jakob-3', steg: 'entre' }), journal, signal, workDir: state, env: {} }),
    error => error.code === 'snabblage_requirements_missing' && /videostudions server/.test(error.detail));
  // Dealer Factory's code is copied to the state, with bank/paow-v1 linked to the hydrated film bank.
  const image = join(state, 'image-df');
  await mkdir(join(image, 'dealer_factory'), { recursive: true });
  await writeFile(join(image, 'cli.py'), 'print(1)\n'); await writeFile(join(image, 'dealer_factory', 'bank.py'), 'X = 1\n');
  const dfRoots = { ...roots, dealerFactoryImage: image };
  assert.deepEqual(await prepareState(dfRoots, { dealerFactory: true }), { skript: 0, dealerFactory: 2 });
  assert.equal(await readFile(join(roots.dealerFactory, 'dealer_factory', 'bank.py'), 'utf8'), 'X = 1\n');
  assert.ok(existsSync(join(roots.dealerFactory, 'dealer_outputs')));
  assert.equal(readlinkSync(join(roots.dealerFactory, 'bank', 'paow-v1')).replace(/[\\/]+$/, '').toLowerCase(), roots.bank.toLowerCase());
  // Varje filmbank har sin fabriksmapp: bank/astrid2-v1 pekar på Standard 2:s hämtade bank, aldrig på PAOW.
  assert.equal(readlinkSync(join(roots.dealerFactory, 'bank', 'astrid2-v1')).replace(/[\\/]+$/, '').toLowerCase(), join(roots.bank, '..', 'astrid2').toLowerCase());
  assert.deepEqual(await prepareState(dfRoots, { dealerFactory: true }), { skript: 0, dealerFactory: 0 }, 'unchanged files are not copied again');
});
