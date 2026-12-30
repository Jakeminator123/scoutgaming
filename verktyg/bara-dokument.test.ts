import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { baraDokument } from './bara-dokument.ts';

const PROGRAM = join(import.meta.dirname, 'bara-dokument.ts');

test('bara filer under nystart/ räknas som dokument, och ingen fil alls räknas inte', () => {
  assert.equal(baraDokument(['nystart/PROTOKOLL.md', 'nystart/etapp-5/plan-5-1.md']), true);
  assert.equal(baraDokument(['nystart/korfiler/etapp-5-led.mjs']), true);
  assert.equal(baraDokument([]), false);
  for (const fil of ['AGENTS.md', 'grund/databas/LAS-MIG.md', 'nystart.md', 'ytor/nystart/sida.tsx', 'nystart/../grund/planbok/index.ts', '.github/workflows/ci.yml']) {
    assert.equal(baraDokument([fil]), false, fil);
    assert.equal(baraDokument(['nystart/PLAN.md', fil]), false, fil);
  }
});

/** Ett repo med en basgren och en PR, sammanslagna som GitHub gör: HEAD har basgrenen som första förälder. */
function sammanslagning(t: TestContext, andra: (rot: string) => void): { kor: (handelse?: string, bas?: string) => { slutkod: number | null; text: string }; git: (...a: string[]) => void } {
  const rot = mkdtempSync(join(tmpdir(), 'bara-dokument-'));
  t.after(() => rmSync(rot, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...argument: string[]): void => {
    const svar = spawnSync('git', ['-c', 'user.name=prov', '-c', 'user.email=prov@example.invalid', '-c', 'commit.gpgsign=false', ...argument], { cwd: rot, encoding: 'utf8' });
    assert.equal(svar.status, 0, `git ${argument.join(' ')}: ${svar.stderr}`);
  };
  const skriv = (fil: string, text: string): void => {
    mkdirSync(dirname(join(rot, fil)), { recursive: true });
    writeFileSync(join(rot, fil), text);
  };
  git('init', '--quiet', '--initial-branch=main');
  skriv('nystart/PLAN.md', 'plan\n');
  skriv('grund/kod.ts', 'export const a = 1;\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'bas');
  git('checkout', '--quiet', '-b', 'pr');
  andra(rot);
  git('add', '-A');
  git('commit', '--quiet', '-m', 'ändring');
  git('checkout', '--quiet', 'main');
  skriv('grund/annat.ts', 'export const b = 2;\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'main går vidare');
  git('merge', '--quiet', '--no-ff', '-m', 'sammanslagning', 'pr');
  const kor = (handelse = 'pull_request', bas = 'main') => {
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const svar = spawnSync(process.execPath, [PROGRAM], { cwd: rot, env: { ...env, GITHUB_EVENT_NAME: handelse, GITHUB_BASE_REF: bas }, encoding: 'utf8' });
    return { slutkod: svar.status, text: svar.stdout + svar.stderr };
  };
  return { kor, git };
}

test('en PR som bara ändrar dokument ger slutkod 0, också när main har gått vidare med kod', (t) => {
  const { kor } = sammanslagning(t, (rot) => writeFileSync(join(rot, 'nystart/PLAN.md'), 'ny plan\n'));
  const svar = kor();
  assert.equal(svar.slutkod, 0, svar.text);
  assert.match(svar.text, /bara dokument under nystart\/ \(1 filer\)/);
});

test('minsta ändring utanför dokumenten ger slutkod 1, så att proven körs', (t) => {
  const { kor } = sammanslagning(t, (rot) => {
    writeFileSync(join(rot, 'nystart/PLAN.md'), 'ny plan\n');
    writeFileSync(join(rot, 'grund/kod.ts'), 'export const a = 2;\n');
  });
  assert.equal(kor().slutkod, 1);
});

test('en fil som flyttas ut ur dokumenten räknas som kod', (t) => {
  const { kor } = sammanslagning(t, (rot) => renameSync(join(rot, 'nystart/PLAN.md'), join(rot, 'grund/PLAN.md')));
  assert.equal(kor().slutkod, 1);
});

test('utanför en PR körs alltid proven: push till main, för hand och utan händelse', (t) => {
  const { kor } = sammanslagning(t, (rot) => writeFileSync(join(rot, 'nystart/PLAN.md'), 'ny plan\n'));
  for (const handelse of ['push', 'workflow_dispatch', '', 'pull_request_target']) assert.equal(kor(handelse).slutkod, 1, handelse);
});

test('en PR mot en annan gren än main kör alltid proven, också när den bara ändrar dokument', (t) => {
  const { kor } = sammanslagning(t, (rot) => writeFileSync(join(rot, 'nystart/PLAN.md'), 'ny plan\n'));
  for (const bas of ['jakob/kod', 'Main', 'main ', 'refs/heads/main', '']) assert.equal(kor('pull_request', bas).slutkod, 1, bas);
  assert.equal(kor('pull_request', 'main').slutkod, 0);
});

test('står HEAD inte på en sammanslagning körs proven', (t) => {
  const { kor, git } = sammanslagning(t, (rot) => writeFileSync(join(rot, 'nystart/PLAN.md'), 'ny plan\n'));
  git('checkout', '--quiet', 'pr');
  assert.equal(kor().slutkod, 1);
});

test('utanför ett repo körs proven', (t) => {
  const rot = mkdtempSync(join(tmpdir(), 'bara-dokument-tom-'));
  t.after(() => rmSync(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const svar = spawnSync(process.execPath, [PROGRAM], { cwd: rot, env: { ...env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main', GIT_CEILING_DIRECTORIES: dirname(rot) }, encoding: 'utf8' });
  assert.equal(svar.status, 1);
});
