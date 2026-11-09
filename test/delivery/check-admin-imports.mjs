import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAdminImports, formatFindings, moduleSpecifiers } from '../../tools/check-admin-imports.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const tool = join(repo, 'tools/check-admin-imports.mjs');

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'admin-imports-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  return root;
}

test('the lexer reads static, side-effect, re-exported, type and literal dynamic imports, never comments or strings', () => {
  const source = [
    "import a from 'pkg-a';", 'import { b } from "./b.mjs";', "import type { C } from '../c';", "import 'side-effect';",
    "export { d } from 'pkg-d';", "export * from './all.mjs';", "const e = () => import('pkg-e');",
    "// import nope from 'commented';", "/* import 'blocked'; */", "const text = \"import 'in-a-string'\";",
    'const tpl = `import x from "in-template"`;', "const o = { import: 1 }; o.import('method');", 'export default function f() { return 1; }',
  ].join('\n');
  assert.deepEqual(moduleSpecifiers(source), ['pkg-a', './b.mjs', '../c', 'side-effect', 'pkg-d', './all.mjs', 'pkg-e']);
});

test('a package imported by a module outside apps/admin that Admin reaches is a finding with its chain; builtins and Admin\'s own packages are not', t => {
  const root = fixture(t, {
    'apps/admin/lib/dealers/bank.mjs': "import next from 'next';\nimport { pure } from '../../../../services/game/pure.mjs';\nimport { blob } from '../../../../services/game/storage/blob.mjs';\nexport const x = [next, pure, blob];\n",
    'apps/admin/lib/bank.test.mjs': "import 'a-test-only-package';\n",
    'apps/admin/app/api/route.ts': "import { x } from '@/lib/dealers/bank.mjs';\nexport const GET = () => x;\n",
    'services/game/pure.mjs': "import { createHash } from 'node:crypto';\nimport { join } from 'path';\nexport const pure = () => createHash('sha256').update(join('a', 'b')).digest('hex');\n",
    'services/game/storage/blob.mjs': "const client = () => import('@vercel/blob');\nexport const blob = client;\n",
    'services/game/unreached.mjs': "import 'never-imported-by-admin';\n",
  });
  const result = checkAdminImports({ root });
  assert.deepEqual(result.findings, [{ specifier: '@vercel/blob', file: 'services/game/storage/blob.mjs',
    chain: ['apps/admin/lib/dealers/bank.mjs', 'services/game/storage/blob.mjs'] }]);
  assert.equal(result.files, 4, 'the test file and the unreached module are not in the graph');
  assert.match(formatFindings(result.findings), /services\/game\/storage\/blob\.mjs importerar paketet '@vercel\/blob' utanför apps\/admin\n  via apps\/admin\/lib\/dealers\/bank\.mjs\n    → services\/game\/storage\/blob\.mjs/);
  const cli = spawnSync(process.execPath, [tool, '--root', root], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /Module not found/);
  assert.match(cli.stderr, /@vercel\/blob/);
  assert.equal(cli.stdout, '');
});

test('a graph without package imports outside apps/admin passes, and a missing apps/admin cannot run', t => {
  const clean = fixture(t, { 'apps/admin/lib/a.mjs': "import x from 'next';\nimport { y } from '../../../packages/p/y.mjs';\nexport const z = [x, y];\n",
    'packages/p/y.mjs': "import { readFileSync } from 'node:fs';\nexport const y = readFileSync;\n" });
  assert.deepEqual(checkAdminImports({ root: clean }), { files: 2, findings: [] });
  const cli = spawnSync(process.execPath, [tool, '--root', clean], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /inga paketimporter utanför apps\/admin \(2 filer i grafen\)/);
  const empty = fixture(t, { 'README.md': '# tom\n' });
  assert.throws(() => checkAdminImports({ root: empty }), /admin_missing/);
  assert.equal(spawnSync(process.execPath, [tool, '--root', empty], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [tool, '--nope'], { encoding: 'utf8' }).status, 2);
});

test('the repository itself has no package import outside apps/admin in Admin\'s graph', () => {
  const result = checkAdminImports({ root: repo });
  assert.deepEqual(result.findings, [], formatFindings(result.findings));
  assert.ok(result.files > 100, `Admin's graph has ${result.files} files`);
});
