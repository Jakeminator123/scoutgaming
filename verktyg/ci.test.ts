// Läser arbetsflödena som text. Mönstren är stränga: en fil som skrivs i en annan form fälls också.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const MAPP = join(import.meta.dirname, '../.github/workflows');
// Kommentarer på egen rad tas bort, så att de varken uppfyller eller bryter en regel.
const las = (fil: string) => readFileSync(join(MAPP, fil), 'utf8').replaceAll('\r\n', '\n').replace(/^ *#.*\n/gm, '');

const FLODEN = readdirSync(MAPP).map((fil) => ({ fil, text: las(fil) }));
const CI = las('ci.yml');
const VAKT = las('foreign-branch-guard.yml');

/** Blocket under en nyckel längst till vänster. Sista raden slutar med radbrytning, annars missar mönstren den. */
const block = (text: string, nyckel: string): string =>
  `${new RegExp(`^${nyckel}:\\n((?: .*\\n|\\n)*)`, 'm').exec(text)?.[1]?.trimEnd() ?? ''}\n`;

/** Varje jobbs id och text. */
const jobben = (text: string): [string, string][] =>
  block(text, 'jobs').split(/^(?= {2}\S)/m).map((del) => [/^ {2}([\w-]+):\n/.exec(del)?.[1] ?? assert.fail(`Oläsbart jobb: ${del}`), del]);

/** Alla skript i flödet, med indrag. Strecket i en lista räknas som indrag. */
const skripten = (text: string): string[] =>
  [...text.replace(/^( *)- /gm, '$1  ').matchAll(/^( *)run: *(.*)\n((?:\1 .*\n|\n)*)/gm)].map((traff) => `${traff[2]}\n${traff[3]}`);

const slutjobb = jobben(CI).filter(([, text]) => /^ {4}name: CI$/m.test(text));

test('de två obligatoriska checknamnen finns på exakt ett jobb var', () => {
  const namn = FLODEN.flatMap(({ text }) => jobben(text)).map(([id, text]) => /^ {4}name: (.+)$/m.exec(text)?.[1] ?? id);
  for (const check of ['CI', 'Foreign branch guard']) assert.equal(namn.filter((n) => n === check).length, 1, check);
  assert.equal(slutjobb.length, 1);
  assert.match(VAKT, /^ {4}name: Foreign branch guard$/m);
});

test('CI körs på varje PR, på push till main och för hand, och vakten på varje PR', () => {
  assert.equal(block(CI, 'on'), '  pull_request:\n  push:\n    branches: [main]\n  workflow_dispatch:\n');
  assert.equal(block(VAKT, 'on'), '  pull_request_target:\n');
});

test('slutjobbet körs alltid och beror på alla andra jobb', () => {
  const [id, text] = slutjobb[0] ?? assert.fail('Jobbet CI saknas.');
  assert.match(text, /^ {4}if: always\(\)$/m);
  const beror = /^ {4}needs: \[(.+)\]$/m.exec(text)?.[1]?.split(', ') ?? [];
  assert.deepEqual(beror.sort(), jobben(CI).map(([namn]) => namn).filter((namn) => namn !== id).sort());
  assert.match(text, /^ {10}JOBB: \$\{\{ toJSON\(needs\) \}\}$/m);
});

test('slutjobbet godkänner bara om alla jobb lyckades', () => {
  const skript = skripten(slutjobb[0]?.[1] ?? '')[0]?.replace(/^\|/, '') ?? '';
  const kor = (jobb: Record<string, string>) => {
    const JOBB = JSON.stringify(Object.fromEntries(Object.entries(jobb).map(([namn, result]) => [namn, { result, outputs: {} }])));
    return spawnSync(process.execPath, ['-e', skript], { env: { ...process.env, JOBB } }).status;
  };
  assert.equal(kor({ kod: 'success', bygg: 'success' }), 0);
  for (const utfall of ['failure', 'cancelled', 'skipped', '']) assert.equal(kor({ kod: 'success', bygg: utfall }), 1, utfall);
  assert.equal(kor({}), 1);
});

test('jobbet kod har hela historiken och kör alla kontroller', () => {
  const kod = jobben(CI).find(([id]) => id === 'kod')?.[1] ?? '';
  assert.match(kod, /^ {10}fetch-depth: 0$/m);
  for (const kommando of ['ci', 'run typer', 'run lint', 'run granser', 'run form', 'run prov']) {
    assert.match(kod, new RegExp(`^ {6}- run: npm ${kommando}$`, 'm'), kommando);
  }
});

test('grenvakten hämtar ingen kod och har inga rättigheter', () => {
  assert.match(VAKT, /^permissions: \{\}$/m);
  assert.doesNotMatch(VAKT, /\buses\b/);
  assert.equal(skripten(VAKT).length, 1);
  assert.doesNotMatch(skripten(VAKT).join(), /\b(?:import|require|fetch|git|gh|curl|npm|eval)\b/);
});

for (const { fil, text } of FLODEN) {
  test(`${fil}: inget schema, inget sökvägsfilter, ingen hemlighet och ingen extra rättighet`, () => {
    assert.doesNotMatch(text, /\bschedule\b|\bpaths(?:-ignore)?:|\bsecrets\b|github\.token/);
    assert.equal(text.match(/\bpermissions:/g)?.length, 1);
    assert.match(text, /^permissions:(?: \{\}|\n {2}contents: read)\n\n/m);
  });

  test(`${fil}: varje action är låst till ett commit-id`, () => {
    for (const rad of text.split('\n').filter((r) => /\buses\b/.test(r))) assert.match(rad, /^ *(?:- )?uses: [\w./-]+@[\da-f]{40} # v[\d.]+$/);
  });

  test(`${fil}: inget uttryck står direkt i ett skript, bara som en miljövariabels hela värde`, () => {
    for (const rad of text.split('\n').filter((r) => r.includes('${{'))) assert.match(rad, /^ {10}[A-Z_]+: \$\{\{ [\w.()]+ \}\}$/);
    assert.ok(skripten(text).length > 0);
    for (const skript of skripten(text)) assert.doesNotMatch(skript, /\$\{\{/);
  });

  test(`${fil}: varje jobb har en tidsgräns på högst tio minuter, och inget fel går att svälja`, () => {
    for (const [id, jobb] of jobben(text)) {
      const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
      assert.ok(minuter > 0 && minuter <= 10, id);
    }
    assert.doesNotMatch(text, /continue-on-error/);
  });
}
