import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

test('JSON i innehall/ fälls utanför listan', () => {
  assert.match(provaFil(fil('innehall/rorelser/start/vila.json')).join(), /kan vara ett spår/);
  for (const sokvag of ['innehall/rorelser/package.json', 'innehall/rigg/leder.json', 'granser.json']) {
    assert.deepEqual(provaFil(fil(sokvag)), []);
  }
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
    ].join('\n'));
    skriv('README.md', '[docs](docs/a.md)');
    const fel = brutnaLankar(rot, repotsFiler(rot)).map((rad) => /länken (\S+)/.exec(rad)?.[1]);
    assert.deepEqual(fel, ['borta-3.md', '../dold.md', 'Finns%20(1).md', '../../utanfor.png', 'borta-4.md']);
  });
});

test('en stor fil eller docka som läggs till och tas bort i samma PR fälls', () => {
  medRepo(({ rot, git, skriv }) => {
    const spara = () => { git('add', '-A'); git('commit', '-qm', 'x'); };
    skriv('kod.ts', 'export {};\n');
    spara();
    git('switch', '-qc', 'pr');
    skriv('å/docka.glb', 'x');
    skriv('kod.ts', 'x'.repeat(MB + 1));
    skriv('nystart/bild.png', 'x');
    spara();
    git('rm', '-q', 'å/docka.glb');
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
    assert.equal(fel.length, 3, fel.join('\n'));
    assert.match(fel[0] ?? '', /^i-mergen\.mp3: \.mp3/);
    assert.match(fel[1] ?? '', /^kod\.ts är 1\.00 MB/);
    assert.match(fel[2] ?? '', /^å\/docka\.glb: \.glb/);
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
