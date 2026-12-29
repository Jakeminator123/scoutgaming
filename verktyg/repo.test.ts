import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { brutnaLankar, filerICommits, nyJavascript, provaFil, repotsFiler } from './repo.ts';

// Körs proven från en Git-hook pekar GIT_DIR på det riktiga repot, också för de tillfälliga repona nedan.
for (const namn of Object.keys(process.env)) if (namn.startsWith('GIT_')) delete process.env[namn];

const ROT = join(import.meta.dirname, '..');
const MB = 1024 * 1024;
const fil = (sokvag: string, byte = 1) => ({ sokvag, byte });

test('repot: storlek och filtyper', () => {
  const filer = repotsFiler(ROT);
  assert.ok(filer.length > 0);
  assert.deepEqual(filer.flatMap(provaFil), []);
});

test('repot: länkar i Markdown', () => assert.deepEqual(brutnaLankar(ROT, repotsFiler(ROT)), []));

test('repot: ingen ny JavaScript', () => assert.deepEqual(nyJavascript(repotsFiler(ROT)), []));

const basgren = process.env.GITHUB_BASE_REF;
test('repot: storlek och filtyper i varje commit i PR:en', { skip: basgren ? false : 'ingen basgren är känd' }, () => {
  assert.deepEqual(filerICommits(ROT, `origin/${basgren}`).flatMap(provaFil), []);
});

test('en fil över 1 MB fälls', () => {
  assert.deepEqual(provaFil(fil('a.txt', MB)), []);
  assert.match(provaFil(fil('a.txt', MB + 1)).join(), /Gränsen är 1 MB/);
  assert.deepEqual(provaFil(fil('nystart/a.txt', MB + 1)), []);
});

test('dockor, spår och medier fälls', () => {
  for (const namn of ['docka.glb', 'docka.GLTF', 'docka.fbx', 'spar.bvh', 'bild.png', 'film.mp4', 'film.webm', 'ljud.wav', 'ljud.mp3']) {
    assert.match(provaFil(fil(`innehall/dockor/${namn}`)).join(), /får inte ligga i Git/, namn);
  }
  assert.deepEqual(provaFil(fil('nystart/bild.png')), []);
});

test('en binär fil fälls också när filslutet är okänt', () => {
  assert.match(provaFil({ ...fil('ytor/webb/docka'), binar: true }).join(), /binära filer/);
  medRepo(({ rot, skriv }) => {
    skriv('docka.okand', 'glTF\0\0');
    skriv('text.okand', `${'x'.repeat(9000)}\0`);
    const filer = repotsFiler(rot);
    assert.deepEqual(filer.filter((f) => f.binar).map((f) => f.sokvag), ['docka.okand']);
  });
});

test('i innehall/ ligger bara kod, dokument och JSON ur listan', () => {
  for (const namn of ['start/vila.json', 'vila.txt', 'vila.csv', 'vila.yaml', 'vila.json.txt', 'vila']) {
    assert.match(provaFil(fil(`innehall/rorelser/${namn}`)).join(), /kan vara ett spår/, namn);
  }
  for (const sokvag of ['innehall/rorelser/package.json', 'innehall/rorelser/LAS-MIG.md', 'innehall/rigg/leder.json', 'granser.json']) {
    assert.deepEqual(provaFil(fil(sokvag)), []);
  }
  assert.deepEqual(provaFil(fil('innehall/rorelser/vila.ts', 100 * 1024)), []);
  assert.match(provaFil(fil('innehall/rorelser/vila.ts', 100 * 1024 + 1)).join(), /ett spår kan ligga i en \.ts-fil/);
});

test('en fil som kan ha hemligheter fälls, är ignorerad och är dold för Cursor', () => {
  const namn = ['.env', '.env.local', 'prod.env', 'a.pem', 'a.p12', 'a.pfx', 'hemlig.key', 'a.jks', 'a.keystore', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519.pub', '.npmrc', '.netrc', '.pgpass'];
  for (const n of namn) {
    assert.match(provaFil(fil(`ytor/webb/${n}`)).join(), /kan ha hemligheter/, n);
    assert.match(provaFil(fil(`nystart/${n}`)).join(), /kan ha hemligheter/, n);
  }
  assert.deepEqual(provaFil(fil('ytor/webb/miljo.ts')), []);
  medRepo(({ rot, git, skriv }) => {
    for (const lista of ['.gitignore', '.cursorignore']) {
      skriv('.gitignore', readFileSync(join(ROT, lista), 'utf8'));
      assert.deepEqual(git('check-ignore', '--no-index', ...namn.map((n) => `a/${n}`)).trim().split('\n'), namn.map((n) => `a/${n}`), lista);
    }
    assert.ok(rot);
  });
});

test('hookarna är körbara, annars hoppar Git över dem på Linux', () => {
  const rader = execFileSync('git', ['ls-files', '-s', '.githooks'], { cwd: ROT, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const rad of rader) assert.match(rad, /^100755 /, 'Kör git add --chmod=+x på filen.');
});

test('som kommando: skriver ut felen och slutar med kod 1', () => {
  medRepo(({ rot, skriv }) => {
    const kor = () => spawnSync(process.execPath, [join(import.meta.dirname, 'repo.ts')], { cwd: rot, encoding: 'utf8' });
    skriv('a.md', '');
    assert.equal(kor().status, 0);
    skriv('a.md', '[x](borta.md)');
    skriv('a.glb', '');
    skriv('a.js', '');
    const { status, stderr } = kor();
    assert.equal(status, 1);
    assert.equal(stderr.trim().split('\n').length, 3, stderr);
  });
});

test('ny JavaScript fälls', () => {
  for (const slut of ['js', 'mjs', 'cjs', 'jsx']) assert.equal(nyJavascript([fil(`verktyg/a.${slut}`)]).length, 1, slut);
  assert.deepEqual(nyJavascript([fil('verktyg/a.ts'), fil('nystart/a.mjs')]), []);
  assert.deepEqual(nyJavascript([fil('ytor/webb/a.mjs')], new Map([['ytor/webb/a.mjs', 'skäl']])), []);
});

type Repo = { rot: string; git: (...argument: string[]) => string; skriv: (sokvag: string, innehall: string) => void };

function medRepo(kor: (repo: Repo) => void): void {
  const rot = mkdtempSync(join(tmpdir(), 'repo-'));
  const installningar = ['user.name=prov', 'user.email=prov@example.invalid', 'commit.gpgsign=false', 'core.autocrlf=false', 'core.hooksPath=ingen'];
  const git = (...argument: string[]) =>
    execFileSync('git', [...installningar.flatMap((rad) => ['-c', rad]), ...argument], { cwd: rot, encoding: 'utf8', stdio: 'pipe' });
  const skriv = (sokvag: string, innehall: string) => {
    mkdirSync(join(rot, dirname(sokvag)), { recursive: true });
    writeFileSync(join(rot, sokvag), innehall);
  };
  try {
    git('init', '-q', '-b', 'main');
    kor({ rot, git, skriv });
  } finally {
    rmSync(rot, { recursive: true, force: true, maxRetries: 5 });
  }
}

test('en länk som inte leder till en fil fälls', () => {
  medRepo(({ rot, skriv }) => {
    skriv('docs/finns (1).md', '');
    skriv('.gitignore', 'dold.md\n');
    skriv('dold.md', '');
    skriv('docs/a.md', [
      '[a](finns%20(1).md#rubrik) [b](<finns (1).md>) [c](../docs/) [d](#har) [e](https://example.invalid/x) [f](../README.md)',
      '`[kod](borta-1.md)`', '```', '[kod](borta-2.md)', '```', '[ref]: ../README.md',
      '[x](borta-3.md)', '[x](../dold.md)', '[x](Finns%20(1).md)', '![x](../../utanfor.png)', '[y]: borta-4.md',
      '[rot](/README.md) [rot](/) [x](/docs/borta-5.md)',
      '<a href="../README.md">a</a> <a class="b" href="borta-6.md">b</a> <img src=\'borta-7.png\'> `<a href="borta-8.md">`',
    ].join('\n'));
    skriv('README.md', '[docs](docs/a.md)');
    const fel = brutnaLankar(rot, repotsFiler(rot)).map((rad) => /länken (\S+)/.exec(rad)?.[1]);
    assert.deepEqual(fel, ['borta-3.md', '../dold.md', 'Finns%20(1).md', '../../utanfor.png', '/docs/borta-5.md', 'borta-4.md', 'borta-6.md', 'borta-7.png']);
  });
});

test('en stor fil eller docka som läggs till och tas bort i samma PR fälls', () => {
  medRepo(({ rot, git, skriv }) => {
    const spara = () => { git('add', '-A'); git('commit', '-qm', 'x'); };
    skriv('kod.ts', 'export {};\n');
    spara();
    git('switch', '-qc', 'pr');
    skriv('å/docka.glb', 'x');
    skriv('okand', 'glTF\0');
    skriv('tom', '');
    skriv('kod.ts', 'x'.repeat(MB + 1));
    skriv('nystart/bild.png', 'x');
    spara();
    git('rm', '-q', 'å/docka.glb', 'okand', 'tom');
    skriv('kod.ts', 'export {};\n');
    spara();
    // Det som main har fått under tiden hör inte till PR:en, men det som läggs till i själva mergen gör det.
    git('switch', '-q', 'main');
    skriv('gammal.png', 'x');
    spara();
    const bas = git('rev-parse', 'HEAD').trim();
    git('switch', '-q', 'pr');
    git('merge', '-q', '--no-commit', '--no-ff', 'main');
    skriv('i-mergen.mp3', 'y');
    spara();
    git('rm', '-q', 'i-mergen.mp3');
    spara();

    assert.deepEqual(repotsFiler(rot).map((f) => f.sokvag).sort(), ['gammal.png', 'kod.ts', 'nystart/bild.png']);
    const fel = filerICommits(rot, bas).flatMap(provaFil).sort();
    assert.equal(fel.length, 4, fel.join('\n'));
    assert.match(fel[0] ?? '', /^i-mergen\.mp3: \.mp3/);
    assert.match(fel[1] ?? '', /^kod\.ts är 1\.00 MB/);
    assert.match(fel[2] ?? '', /^okand: binära filer/);
    assert.match(fel[3] ?? '', /^å\/docka\.glb: \.glb/);
    assert.throws(() => filerICommits(rot, 'origin/finns-inte'));
  });
});

test('en avkortad historik fälls i stället för att se tom ut', () => {
  medRepo(({ rot, git, skriv }) => {
    skriv('kod.ts', '');
    git('add', '-A');
    git('commit', '-qm', 'x');
    writeFileSync(join(rot, '.git', 'shallow'), git('rev-parse', 'HEAD'));
    assert.throws(() => filerICommits(rot, 'HEAD'), /avkortad/);
  });
});
