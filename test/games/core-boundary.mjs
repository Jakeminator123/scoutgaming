// The game core's import boundary and coreSha (tools/core-boundary.mjs). The real repository
// must pass; a fixture tree shows that a forbidden import in any syntax, ambient or
// deterministic randomness, module loading or network in the core, product code that wires
// test or generator code, and a stale exception each fail, and that coreSha follows only
// the bytes of the core, its shared files and the excepted import targets.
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
  assert.ok(result.product.includes('services/game/server.mjs') && result.product.includes('services/game/storage/async-partner-api.mjs'), 'the wiring around the core is guarded');
  assert.ok(!result.product.some(file => result.core.includes(file)), 'core files follow the stricter core rules');
  const manifest = readCoreBoundary();
  assert.equal(manifest.rngPort, 'services/game/games/secure-random.mjs');
  assert.deepEqual(manifest.cryptoImports, ['createHash'], 'only the port draws nonce and id bytes');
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
      cryptoImports: ['createHash'], rngPortCryptoImports: ['randomBytes', 'randomUUID'], rngPort: 'services/game/games/secure-random.mjs',
      product: ['services/game/**/*.mjs'], productOutside: [], exceptions: [],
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
  // Compact and unusual syntax is read like the conventional form.
  for (const code of [
    "import{render}from'../../presentation/screen.mjs';",
    "import'../../presentation/screen.mjs';",
    "export{render}from'../../presentation/screen.mjs';",
    "export*from'../../presentation/screen.mjs';",
    "export const a = 1; import { render } from '../../presentation/screen.mjs';",
    "import {\n  render,\n} from \"../../presentation/screen.mjs\";",
    "const n = 2 / 1; import * as view from '../../presentation/screen.mjs';",
  ]) {
    assert.match(checkCoreBoundary(withCore(t, code)).problems.join('\n'), /imports services\/game\/presentation\/screen\.mjs, outside the core boundary/, code);
  }
  // The keyword inside strings, templates, regular expressions and comments is not an import.
  const prose = "const quote = /['\"]/g;\nexport const s = \"import x from '../../presentation/screen.mjs'\";\n"
    + "export const t = `export * from '../../presentation/screen.mjs' ${quote.source}`; // import y from '../../presentation/screen.mjs'";
  assert.deepEqual(checkCoreBoundary(withCore(t, prose)).problems, []);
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
    // Raw CSPRNG bytes outside the port could decide an outcome without game-rng.
    ["import { randomBytes } from 'node:crypto';\nexport const spin = () => randomBytes(4).readUInt32BE(0) % 37;", /node:crypto only as named createHash here/],
    ["import { createHash, randomUUID as id } from 'node:crypto';", /node:crypto only as named createHash here/],
    ["export{randomInt}from'node:crypto';", /node:crypto only as named|randomInt/],
    ["export const r = () => Math['random']();", /Math\.random/],
    ['export const id = () => globalThis.crypto.randomUUID();', /global crypto/],
    ["export const id = () => globalThis['crypto'].randomUUID();", /global crypto/],
  ]) {
    const result = checkCoreBoundary(withCore(t, code));
    assert.equal(result.ok, false, code);
    assert.match(result.problems.join('\n'), rule, code);
  }
  // Allowed: the named hash import, and the words in comments or strings.
  const allowed = "import { createHash as hash } from 'node:crypto';\n// never Math.random()\nexport const label = 'createHash randomBytes fetch';";
  assert.deepEqual(checkCoreBoundary(withCore(t, allowed)).problems, []);
  // The port alone draws nonce and id bytes.
  const port = "import { createHash, randomBytes, randomUUID } from 'node:crypto';\nimport { createRng } from '../../../packages/game-rng/index.mjs';\n"
    + "export const secureRandom = () => ({ rng: () => createRng({ mode: 'secure' }), nonce: () => randomBytes(32), uuid: randomUUID, hash: createHash });\n";
  assert.deepEqual(checkCoreBoundary(fixture(t, { files: { 'services/game/games/secure-random.mjs': port } })).problems, []);
});

test('the core loads no modules at run time and reaches no network', t => {
  for (const [code, rule] of [
    ["export const h = () => process.getBuiltinModule('node:http');", /module loading outside static imports/],
    ["import { createRequire } from 'node:module';", /module loading outside static imports|node:module is outside/],
    ['export const load = name => require(name);', /require\(\)/],
    ['export const run = source => eval(source);', /dynamic code/],
    ['export const run = source => new Function(source);', /dynamic code/],
    ["export const f = () => fetch('https://example.invalid');", /network access/],
    ['export const w = url => new WebSocket(url);', /network access/],
  ]) {
    const result = checkCoreBoundary(withCore(t, code));
    assert.equal(result.ok, false, code);
    assert.match(result.problems.join('\n'), rule, code);
  }
  // Method names and words in strings are not the globals.
  assert.deepEqual(checkCoreBoundary(withCore(t, "export const read = store => store.fetch('x') && 'fetch(require)';")).problems, []);
});

test('product code around the core wires neither test code nor its own game-rng generators', t => {
  const server = 'services/game/server.mjs';
  for (const [code, rule] of [
    ["import { seededRandom } from '../../test/fixtures/game-random.mjs';", /product code imports test code test\/fixtures\/game-random\.mjs/],
    ["export const load = () => import('../../test/fixtures/game-random.mjs');", /product code imports test code/],
    ["import { createRng } from '../../packages/game-rng/index.mjs';", /product code imports packages\/game-rng\/index\.mjs/],
    ["export const options = { mode: 'seeded', seed: 'x', allowDeterministic: true };", /creates a game-rng generator/],
  ]) {
    const result = checkCoreBoundary(fixture(t, { files: { [server]: code } }));
    assert.equal(result.ok, false, code);
    assert.match(result.problems.join('\n'), rule, code);
  }
  const wired = "import { secureRandom } from './games/secure-random.mjs';\nexport const random = secureRandom(); // never allowDeterministic\n";
  const result = checkCoreBoundary(fixture(t, { files: { [server]: wired } }));
  assert.deepEqual(result.problems, []);
  assert.ok(result.product.includes(server));
  const excluded = fixture(t, { manifest: { productOutside: [server] }, files: { [server]: "import '../../test/x.mjs';" } });
  assert.deepEqual(checkCoreBoundary(excluded).problems, [], 'productOutside leaves a file to its own rules');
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

test('coreSha also covers the excepted import targets that run inside the core', t => {
  const wrong = "import { render } from '../../presentation/screen.mjs';";
  const exception = { file: coreFile, import: 'services/game/presentation/screen.mjs', reason: 'Fixture: presentation port pending.' };
  const first = coreSha(withCore(t, wrong, { exceptions: [exception] }));
  assert.ok(first.files.includes('services/game/presentation/screen.mjs'));
  const veto = fixture(t, { manifest: { exceptions: [exception] }, files: { [coreFile]: `import { DECKS } from '../../../../packages/shared/rules.mjs';\n${wrong}\n`,
    'services/game/presentation/screen.mjs': 'export const render = () => false;\n' } });
  assert.notEqual(coreSha(veto).sha, first.sha, 'a changed veto changes coreSha');
  assert.ok(coreSha().files.includes('services/game/presentation/partner-presentation.mjs'), 'the repository counts its crossings');
});
