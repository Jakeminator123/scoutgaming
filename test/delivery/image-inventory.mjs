import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { END, IMAGE, LEDGER, PAGE, START, VERSIONS_API, checkInventory, isTestPath, locksIn, main, mergeLedger, renderTable } from '../../tools/image-inventory.mjs';

const repository = join(dirname(fileURLToPath(import.meta.url)), '../..');
const digest = letter => `sha256:${letter.repeat(64)}`;
const A = digest('a'), B = digest('b'), C = digest('c');
const entry = (versionId, sha, extra = {}) => ({ versionId, digest: sha, created: `2026-11-0${versionId % 10}T10:00:00Z`, tags: [`sha-${String(versionId).repeat(40)}`],
  commit: String(versionId).repeat(40), sizeBytes: 1e9, role: 'Prov.', usedBy: [], status: 'oanvänd', ...extra });
const ledgerOf = versions => ({ schemaVersion: 1, package: IMAGE, note: 'prov', measuredAt: '2026-11-10', uniqueBytes: 2e9, versions });
const pageOf = ledger => `# Images\n\n${START}\n${renderTable(ledger)}\n${END}\n`;

test('a lock is found also when the string is split over lines, and tests and fixtures lock nothing', () => {
  assert.deepEqual(locksIn(`IMAGE = ("ghcr.io/jakeminator123/moving-gpu-worker@sha256:"\n         "${'a'.repeat(64)}")`), [A]);
  assert.deepEqual(locksIn(`FROM ${IMAGE}@sha256:${'b'.repeat(64)}\nFROM ${IMAGE}@sha256:${'b'.repeat(64)}`), [B]);
  assert.deepEqual(locksIn(`/^ghcr\\.io\\/jakeminator123\\/moving-gpu-worker@sha256:[a-f0-9]{64}$/`), []);
  for (const path of ['test/x.mjs', 'services/a/tests/test_x.py', 'services/a/test/python/test_y.py', 'apps/a/x.test.mjs', 'test/fixtures/x.mjs']) assert.ok(isTestPath(path), path);
  for (const path of ['services/moving-gpu-prep/Dockerfile', 'services/studio-worker/dealer-factory/dealer_factory/speech_series.py']) assert.ok(!isTestPath(path), path);
});

test('the check finds a locked digest that is not booked, a stale user and a table that does not match', () => {
  const ledger = ledgerOf([entry(1, A, { usedBy: ['services/x/Dockerfile'], status: 'i bruk' }), entry(2, B)]);
  assert.deepEqual(checkInventory({ ledger, locks: new Map([[A, ['services/x/Dockerfile']]]), page: pageOf(ledger) }), []);
  const unbooked = checkInventory({ ledger, locks: new Map([[A, ['services/x/Dockerfile']], [C, ['services/y/contracts.py']]]), page: pageOf(ledger) });
  assert.equal(unbooked.length, 1);
  assert.match(unbooked[0], /services\/y\/contracts\.py låser sha256:cccc.*inte är bokförd/);
  assert.match(checkInventory({ ledger, locks: new Map([[B, ['services/x/Dockerfile']]]), page: pageOf(ledger) }).join('\n'),
    /Dockerfile låser sha256:bbbb.*"oanvänd"[\s\S]*Version 1 .*anger services\/x\/Dockerfile som användare, men filen låser den inte längre/);
  const edited = pageOf(ledger).replace('| oanvänd |', '| i bruk |');
  assert.deepEqual(checkInventory({ ledger, locks: new Map([[A, ['services/x/Dockerfile']]]), page: edited }), [`${PAGE}: tabellen stämmer inte med ${LEDGER}.`]);
  assert.match(checkInventory({ ledger, locks: new Map([[A, ['services/x/Dockerfile']]]), page: '# utan markeringar\n' })[0], /saknar markeringarna/);
});

test('a version\'s release (releaseSha256, written by hand) is kept by --write and is never on two versions in use', () => {
  const release = 'e'.repeat(64);
  const ledger = ledgerOf([entry(1, A, { releaseSha256: release }), entry(2, B)]);
  assert.deepEqual(checkInventory({ ledger, locks: new Map(), page: pageOf(ledger) }), []);
  const { ledger: next } = mergeLedger(ledger, { locks: new Map(), today: '2026-11-11',
    ghcr: [{ versionId: 1, digest: A, created: '2026-11-01T10:00:00Z', tags: [] }, { versionId: 2, digest: B, created: '2026-11-02T10:00:00Z', tags: [] }] });
  assert.deepEqual(next.versions.map(item => item.releaseSha256), [undefined, release], 'newest first; only the booked one carries it');
  const twice = ledgerOf([entry(1, A, { releaseSha256: release }), entry(2, B, { releaseSha256: release })]);
  assert.match(checkInventory({ ledger: twice, locks: new Map(), page: pageOf(twice) }).join('\n'), /releaseSha256 står redan på version 1/);
  // A deleted version may share the release; a malformed one is refused.
  const deleted = ledgerOf([entry(1, A, { releaseSha256: release }), entry(2, B, { releaseSha256: release, status: 'raderad', deletedAt: '2026-11-11' })]);
  assert.deepEqual(checkInventory({ ledger: deleted, locks: new Map(), page: pageOf(deleted) }), []);
  const malformed = ledgerOf([entry(1, A, { releaseSha256: 'E'.repeat(64) })]);
  assert.match(checkInventory({ ledger: malformed, locks: new Map(), page: pageOf(malformed) })[0], /releaseSha256 ska vara 64 hex/);
});

test('the check passes for the ledger and code on this branch', () => {
  const result = spawnSync(process.execPath, ['tools/image-inventory.mjs', '--check'], { cwd: repository, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('a new version in GHCR is booked without a code change, and an unread RunPod account keeps its rows', () => {
  const ledger = ledgerOf([entry(1, A, { usedBy: ['RunPod Kevin: endpoint k1 (paow)', 'RunPod Jakob: mall j1 (maud)'], status: 'i bruk' })]);
  const { ledger: next, changes } = mergeLedger(ledger, { locks: new Map(), today: '2026-11-11',
    ghcr: [{ versionId: 1, digest: A, created: '2026-11-01T10:00:00Z', tags: [] }, { versionId: 8, digest: B, created: '2026-11-11T10:00:00Z', tags: [`sha-${'1'.repeat(40)}`] }],
    sizes: new Map([[A, new Map([['sha256:l1', 5], ['sha256:l2', 7]])], [B, new Map([['sha256:l1', 5], ['sha256:l3', 1]])]]),
    runpod: [{ label: 'Jakob', ok: true, uses: [] }, { label: 'Kevin', ok: false, reason: 'nyckeln saknas' }] });
  const added = next.versions.find(item => item.versionId === 8);
  assert.equal(added.status, 'oanvänd');
  assert.equal(added.commit, '1'.repeat(40));
  assert.match(added.role, /Workerimage från commit 11111111/);
  assert.equal(next.uniqueBytes, 13, 'shared layers counted once');
  assert.deepEqual(next.versions.find(item => item.versionId === 1).usedBy, ['RunPod Kevin: endpoint k1 (paow)']);
  assert.ok(changes.some(line => /Ny version i GHCR: 8/.test(line)));
  assert.ok(changes.some(line => /användaren RunPod Jakob: mall j1 \(maud\) finns inte längre/.test(line)));
});

// A Git repository with the ledger, the page and one file that locks version 1; GitHub and RunPod are fakes.
function world({ scopes = 'read:packages, repo' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'image-inventory-'));
  const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root, encoding: 'utf8' }).status, 0);
  git('init', '-q');
  mkdirSync(join(root, 'docs/operations'), { recursive: true });
  mkdirSync(join(root, 'services/prep'), { recursive: true });
  const ledger = ledgerOf([entry(1, A, { usedBy: ['services/prep/Dockerfile'], status: 'i bruk' }), entry(2, B), entry(3, C, { usedBy: ['RunPod Jakob: endpoint e3 (maud)'], status: 'i bruk' })]);
  writeFileSync(join(root, LEDGER), `${JSON.stringify(ledger, null, 2)}\n`);
  writeFileSync(join(root, PAGE), pageOf(ledger));
  writeFileSync(join(root, 'services/prep/Dockerfile'), `FROM ${IMAGE}@sha256:${'a'.repeat(64)}\n`);
  git('add', '.');
  const calls = [];
  const gh = async args => {
    calls.push(args.join(' '));
    if (args[0] === 'api' && args[1].startsWith(VERSIONS_API)) {
      return { status: 0, stdout: JSON.stringify(ledger.versions.map(item => ({ id: item.versionId, name: item.digest, created_at: item.created, metadata: { container: { tags: item.tags } } }))) };
    }
    if (args.join(' ') === 'auth token') return { status: 0, stdout: 'fixture-gh-token\n' };
    if (args.join(' ') === 'api user --include') return { status: 0, stdout: `HTTP/2.0 200 OK\nX-Oauth-Scopes: ${scopes}\n\n{}` };
    return { status: 1, stdout: '', stderr: 'HTTP 403: unexpected call' };
  };
  const json = body => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async url => {
    if (url.startsWith('https://ghcr.io/v2/')) return json({ config: { digest: digest('f'), size: 1 }, layers: [{ digest: url.slice(-71), size: 1000 }] });
    if (url.endsWith('/serverless')) return json({ endpoints: [{ id: 'e3', name: 'maud', image: `${IMAGE}@${C}` }], pagination: { hasNextPage: false } });
    if (url.endsWith('/templates')) return json({ templates: [], pagination: { hasNextPage: false } });
    if (url.endsWith('/pods')) return json({ pods: [], pagination: { hasNextPage: false } });
    throw Error(`unexpected ${url}`);
  };
  const lines = [];
  const options = { root, gh, fetchImpl, env: { RUNPOD_API_KEY_JAKOB_PRIVAT: 'fixture-jakob', RUNPOD_API_KEY: 'fixture-kevin' }, files: [],
    log: line => lines.push(line), error: line => lines.push(line), today: '2026-11-10' };
  const files = () => readFileSync(join(root, LEDGER), 'utf8') + readFileSync(join(root, PAGE), 'utf8');
  return { root, calls, lines, options, files, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('delete refuses a version in use and deletes nothing without --apply', async () => {
  const fake = world();
  try {
    const before = fake.files();
    assert.equal(await main(['--delete', '1', C], fake.options), 1);
    const refused = fake.lines.join('\n');
    assert.match(refused, /Version 1 .*låst i koden \(services\/prep\/Dockerfile\)/);
    assert.match(refused, /Version 3 .*används av RunPod Jakob: endpoint e3 \(maud\)/);
    fake.lines.length = 0;
    assert.equal(await main(['--delete', '2'], fake.options), 0);
    const dry = fake.lines.join('\n');
    assert.match(dry, /Torrkörning, inget raderas: 1 version/);
    assert.match(dry, /node tools\/image-inventory\.mjs --delete 2 --apply/);
    assert.match(dry, /gh auth refresh -h github\.com -s delete:packages/);
    assert.ok(!dry.includes('fixture-gh-token') && !dry.includes('fixture-jakob'), 'no token or key is printed');
    assert.ok(!fake.calls.some(call => call.includes('DELETE')), 'no delete request');
    assert.equal(fake.files(), before, 'nothing written');
    fake.lines.length = 0;
    assert.equal(await main(['--delete', '2', '--apply'], fake.options), 1, 'without delete:packages --apply stops');
    assert.ok(!fake.calls.some(call => call.includes('DELETE')));
  } finally { fake.done(); }
});

test('delete --apply with the scope marks the version deleted and rewrites the table', async () => {
  const fake = world({ scopes: 'read:packages, delete:packages, repo' });
  const gh = fake.options.gh;
  fake.options.gh = async args => args.includes('DELETE') ? (fake.calls.push(args.join(' ')), { status: 0, stdout: '' }) : gh(args);
  try {
    assert.equal(await main(['--delete', B, '--apply'], fake.options), 0, fake.lines.join('\n'));
    assert.deepEqual(fake.calls.filter(call => call.includes('DELETE')), [`api -X DELETE ${VERSIONS_API}/2`]);
    const ledger = JSON.parse(readFileSync(join(fake.root, LEDGER), 'utf8'));
    assert.deepEqual(ledger.versions.find(item => item.versionId === 2), { ...entry(2, B), sizeBytes: 1001, status: 'raderad', deletedAt: '2026-11-10' });
    assert.match(readFileSync(join(fake.root, PAGE), 'utf8'), /\| raderad 2026-11-10 \|/);
    fake.lines.length = 0;
    assert.equal(await main(['--check'], fake.options), 0, fake.lines.join('\n'));
  } finally { fake.done(); }
});
