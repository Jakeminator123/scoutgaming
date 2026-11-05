// The game core's import boundary and coreSha (tools/core-boundary.mjs). The real repository
// must pass; a fixture tree shows that a forbidden import, ambient or deterministic
// randomness and a stale exception each fail, and that coreSha follows only core bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MANIFEST, checkCoreBoundary, coreFiles, coreSha, readCoreBoundary } from '../../tools/core-boundary.mjs';

test('the repository core imports only the core, packages/game-rng and the shared rules', () => {
  const result = checkCoreBoundary();
  assert.deepEqual(result.problems, []);
  for (const file of ['services/game/games/blackjack/core.mjs', 'services/game/games/blackjack/native/shoe-game.mjs',
    'services/game/games/roulette/index.mjs', 'services/game/games/secure-random.mjs']) assert.ok(result.core.includes(file), file);
  assert.ok(result.shared.includes('packages/game-rng/index.mjs'));
  assert.ok(!result.core.some(file => file.startsWith('services/game/games/blackjack/presentation/')), 'presentation is outside the core');
  // Known crossings only shrink; none of them may be speech, studio, network or the client.
  for (const target of result.crossings) assert.doesNotMatch(target, /speech|studio|public\/|http|astrid/, target);
  const manifest = readCoreBoundary();
  assert.equal(manifest.rngPort, 'services/game/games/secure-random.mjs');
  assert.ok(manifest.exceptions.every(item => item.reason.length > 20), 'every exception says why and when it goes');
});

test('the client blackjack module only displays and imports nothing from the server core', () => {
  for (const name of readdirSync(new URL('../../services/game/public/', import.meta.url)).filter(name => name.endsWith('.mjs'))) {
    const source = readFileSync(new URL(`../../services/game/public/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /game-rng|secure-random|games\/blackjack\/(?:core|shoe-proof|native)/, name);
  }
  const client = readFileSync(new URL('../../services/game/public/blackjack.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(client, /getRandomValues|Math\.random|shuffle|freshShoe/);
});

// A minimal tree with the manifest shape of the repository.
function fixture(t, overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'core-boundary-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = {
    [MANIFEST]: JSON.stringify({
      schemaVersion: 1, about: 'fixture', core: ['services/game/games/**/*.mjs'], outside: ['services/game/games/view/**'],
      shared: ['packages/game-rng/index.mjs', 'packages/shared/rules.mjs'], builtins: ['node:crypto'],
      cryptoImports: ['createHash', 'randomBytes', 'randomUUID'], rngPort: 'services/game/games/secure-random.mjs', exceptions: [],
      ...overrides.manifest,
    }),
    'packages/game-rng/index.mjs': "import { createHash, randomFillSync } from 'node:crypto';\nexport const createRng = () => ({ next: () => randomFillSync(new Uint32Array(1))[0] });\n",
    'packages/shared/rules.mjs': 'export const DECKS = 8;\n',
    'services/game/games/secure-random.mjs': "// Seeded generators need allowDeterministic; this comment is prose, not code.\nimport { randomUUID } from 'node:crypto';\nimport { createRng } from '../../../packages/game-rng/index.mjs';\nexport const secureRandom = () => ({ rng: () => createRng({ mode: 'secure' }), uuid: randomUUID });\n",
    'services/game/games/table/core.mjs': "import { DECKS } from '../../../../packages/shared/rules.mjs';\nimport { secureRandom } from '../secure-random.mjs';\nexport const deal = (random = secureRandom()) => random.rng().shuffle(DECKS);\n",
    'services/game/games/view/screen.mjs': "import { render } from '../../presentation/screen.mjs';\nexport const show = () => Math.random() < 1 && render();\n",
    'services/game/presentation/screen.mjs': 'export const render = () => true;\n',
    ...overrides.files,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
const coreFile = 'services/game/games/table/core.mjs';
const withCore = (t, code, manifest) => fixture(t, { manifest, files: { [coreFile]: `import { DECKS } from '../../../../packages/shared/rules.mjs';\n${code}\n` } });

test('a clean fixture passes; files outside the core may use presentation and ambient randomness', t => {
  const root = fixture(t), result = checkCoreBoundary(root);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.core, ['services/game/games/secure-random.mjs', coreFile]);
});

test('a deliberately wrong import fails the boundary, and only a reasoned exception admits it', t => {
  const wrong = "import { render } from '../../presentation/screen.mjs';";
  const failed = checkCoreBoundary(withCore(t, wrong));
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.problems, [`${coreFile}:2: imports services/game/presentation/screen.mjs, outside the core boundary`]);
  for (const code of ["import { x } from '../view/screen.mjs';", "import { readFile } from 'node:fs';", "import ws from 'ws';", "export const load = () => import('./other.mjs');"]) {
    assert.equal(checkCoreBoundary(withCore(t, code)).ok, false, code);
  }
  const exception = { file: coreFile, import: 'services/game/presentation/screen.mjs', reason: 'Fixture: presentation port pending.' };
  const admitted = checkCoreBoundary(withCore(t, wrong, { exceptions: [exception] }));
  assert.deepEqual(admitted.problems, []);
  assert.deepEqual(admitted.crossings, ['services/game/presentation/screen.mjs']);
  assert.match(checkCoreBoundary(withCore(t, wrong, { exceptions: [{ ...exception, reason: ' ' }] })).problems.join('\n'), /needs a reason/);
  const stale = checkCoreBoundary(withCore(t, '', { exceptions: [exception] }));
  assert.deepEqual(stale.problems, [`stale exception ${coreFile} -> services/game/presentation/screen.mjs: remove it from ${MANIFEST}`]);
});

test('game randomness outside packages/game-rng and deterministic modes fail the boundary', t => {
  for (const [code, rule] of [
    ['export const n = () => Math.random();', /Math\.random/],
    ['export const n = () => crypto.getRandomValues(new Uint32Array(1))[0];', /getRandomValues/],
    ["import crypto from 'node:crypto';", /node:crypto only as named/],
    ["import * as crypto from 'node:crypto';", /node:crypto only as named/],
    ["import { randomInt } from 'node:crypto';", /node:crypto only as named|randomInt/],
    ["import { randomFillSync as fill } from 'node:crypto';", /node:crypto only as named|randomFill/],
    ['export const id = () => crypto.randomUUID();', /global crypto/],
    ["import { createRng } from '../../../../packages/game-rng/index.mjs';\nexport const r = () => createRng({ mode: 'secure' });", /createRng is called only in/],
    ["export const options = { mode: 'seeded', seed: 'x' };", /deterministic game-rng mode/],
    ['export const options = { allowDeterministic: true };', /allowDeterministic/],
  ]) {
    const result = checkCoreBoundary(withCore(t, code));
    assert.equal(result.ok, false, code);
    assert.match(result.problems.join('\n'), rule, code);
  }
  // Allowed: named hash, nonce and id imports, and the words in comments or strings.
  const allowed = "import { createHash, randomBytes, randomUUID as id } from 'node:crypto';\n// never Math.random()\nexport const label = 'createHash';";
  assert.deepEqual(checkCoreBoundary(withCore(t, allowed)).problems, []);
});

test('coreSha covers exactly the core, shared files and manifest, independent of CRLF line endings', t => {
  const root = fixture(t), first = coreSha(root);
  assert.match(first.sha, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.files, [...coreFiles(root).core, ...coreFiles(root).shared, MANIFEST].sort());
  const crlf = fixture(t, { files: { [coreFile]: readFileSync(join(root, coreFile), 'utf8').replace(/\n/g, '\r\n') } });
  assert.equal(coreSha(crlf).sha, first.sha, 'a Windows checkout hashes like the Linux image');
  const outside = fixture(t, { files: { 'services/game/games/view/screen.mjs': 'export const show = () => false;\n' } });
  assert.equal(coreSha(outside).sha, first.sha, 'presentation changes do not change coreSha');
  const changed = fixture(t, { files: { 'packages/shared/rules.mjs': 'export const DECKS = 6;\n' } });
  assert.notEqual(coreSha(changed).sha, first.sha, 'a rule change changes coreSha');
  const added = fixture(t, { files: { 'services/game/games/table/extra.mjs': 'export const x = 1;\n' } });
  assert.notEqual(coreSha(added).sha, first.sha, 'a new core file changes coreSha');
  assert.equal(coreSha().sha, coreSha().sha);
});
