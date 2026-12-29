import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { type Installning, provaForm } from './form.ts';

// Körs proven från en Git-hook pekar GIT_DIR på det riktiga repot, också för de tillfälliga repona nedan.
for (const namn of Object.keys(process.env)) if (namn.startsWith('GIT_')) delete process.env[namn];

const ROT = join(import.meta.dirname, '..');
const INSTALLNING: Installning = {
  form: {
    speltyp: ['kontrakt', 'karna', 'spelbord', 'klient', 'prov'],
    innehallsslag: ['format.ts', 'kontroll.ts', 'lagring.ts', 'prov'],
  },
  vantar: [],
  json_i_innehall: ['innehall/rigg/leder.json'],
};

const paket = (...mappar: string[]) => mappar.flatMap((mapp) => [`${mapp}/package.json`, `${mapp}/LAS-MIG.md`]);
const RUTT = 'ytor/webb/app/api/halsa/route.ts';
const HELT: Record<string, string> = {
  ...Object.fromEntries(
    [
      ...paket('ytor/webb', 'tjanster/dealerworker', 'spel/blackjack', 'spel/blackjack/klient', 'innehall/rigg', 'grund/konton'),
      ...['kontrakt/lage.ts', 'karna/regler.ts', 'spelbord/koordinator.ts', 'prov/regler.test.ts'].map((del) => `spel/blackjack/${del}`),
      ...['format.ts', 'kontroll.ts', 'lagring.ts', 'prov/format.test.ts', 'leder.json'].map((del) => `innehall/rigg/${del}`),
      'spel/LAS-MIG.md',
      'tjanster/dealerworker/python/rigg.py',
    ].map((fil) => [fil, '']),
  ),
  [RUTT]: "export const GET = oppen('hälsofråga', () => new Response('ok'));\n",
};

function iTrad<T>(filer: Record<string, string>, kor: (rot: string) => T): T {
  const rot = mkdtempSync(join(tmpdir(), 'form-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: rot });
    for (const [fil, innehall] of Object.entries(filer)) {
      mkdirSync(join(rot, dirname(fil)), { recursive: true });
      writeFileSync(join(rot, fil), innehall);
    }
    return kor(rot);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
}

/** Brotten i det hela trädet med några filer tillagda och några borttagna. */
function brott(till: Record<string, string>, bort: string[] = [], installning: Partial<Installning> = {}): string[] {
  const filer = Object.fromEntries(Object.entries({ ...HELT, ...till }).filter(([fil]) => !bort.includes(fil)));
  return iTrad(filer, (rot) => provaForm(rot, { ...INSTALLNING, ...installning }));
}

function ettBrott(fel: string[], monster: RegExp): void {
  assert.equal(fel.length, 1, fel.join('\n'));
  assert.match(fel[0] ?? '', monster);
}

test('ett helt träd har inga brott', () => assert.deepEqual(brott({}), []));

test('regel 6: en rutt utan skyddad() eller oppen() fälls', () => {
  const saknar = /^ytor\/webb\/app\/api\/halsa\/route\.ts: GET saknar skydd/;
  for (const text of [
    'export async function GET() {}',
    'export const GET = hamta;',
    'export const { GET } = hamtare;',
    'function hamta() {}\nexport { hamta as GET };',
    "export { GET } from './hamta.ts';",
    '// GET = skyddad()\nexport const GET = hamta;',
    'export const GET = /* skyddad() */ hamta;',
    "export const GET = hamta; const ord = 'export const GET = skyddad()';",
  ]) {
    ettBrott(brott({ [RUTT]: text }), saknar);
  }
  const oppnar = "export const GET = oppen('hälsa', hamta);\nexport * from './spara.ts';";
  for (const text of ['', "export * from './hamta.ts';", oppnar]) ettBrott(brott({ [RUTT]: text }), /visar inte sina metoder/);
  ettBrott(brott({ 'ytor/webb/app/route.tsx': '' }), /^ytor\/webb\/app\/route\.tsx: /);
});

test('regel 6: ett skydd på en metod räcker inte för nästa', () => {
  const text = "export const GET = skyddad('lasa', hamta);\nexport const POST = spara;\n";
  ettBrott(brott({ [RUTT]: text }), /POST saknar skydd/);
});

test('regel 6: skyddade rutter går igenom', () => {
  const text = [
    "import { skyddad } from '@scout/grund-konton';",
    '// GET hämtar och POST sparar',
    "export const GET = skyddad('lasa', async (fraga: Request) => svar(fraga.method === 'DELETE'));",
    "export const POST: Rutt = skyddad<Kropp>('skriva', spara);",
  ].join('\n');
  assert.deepEqual(brott({ 'ytor/webb/app/(spelare)/bord/[id]/route.ts': text }), []);
});

test("regel 6: 'use server' fälls i all kod", () => {
  for (const [fil, text] of [
    ['ytor/webb/app/spara.ts', "'use server';\n"],
    ['ytor/webb/app/page.tsx', 'async function spara() {\n  "use server"\n}\n'],
    ['grund/konton/spara.ts', "'use server'\n"],
  ] as const) {
    ettBrott(brott({ [fil]: text }), /'use server' ger en öppen adress/);
  }
  assert.deepEqual(brott({ 'ytor/webb/app/Knapp.tsx': "'use client';\n" }), []);
});

test('regel 9: en speltyp eller ett innehållsslag som saknar en del fälls', () => {
  ettBrott(brott({}, ['spel/blackjack/karna/regler.ts']), /^spel\/blackjack\/karna saknas/);
  ettBrott(brott({}, ['innehall/rigg/lagring.ts']), /^innehall\/rigg\/lagring\.ts saknas/);
  ettBrott(brott({}, ['innehall/rigg/prov/format.test.ts']), /^innehall\/rigg\/prov saknas/);
});

test('regel 9: en del får vänta, men listan ska stämma åt båda håll', () => {
  const vantar = ['spel/blackjack/karna'];
  assert.deepEqual(brott({}, ['spel/blackjack/karna/regler.ts'], { vantar }), []);
  ettBrott(brott({}, [], { vantar }), /^spel\/blackjack\/karna finns men står i vantar/);
  ettBrott(brott({}, [], { vantar: ['spel/blackjack/kärna'] }), /är ingen del enligt form/);
});

test('regel 10: JSON i innehall/ utanför listan fälls', () => {
  for (const fil of ['innehall/rigg/start/vila.json', 'innehall/rigg/vila.JSON', 'innehall/rigg/vila.jsonl', 'innehall/vila.json']) {
    ettBrott(brott({ [fil]: '{}' }), /JSON i innehall\/ kan vara ett spår/);
  }
  assert.deepEqual(brott({ 'innehall/rigg/mimik.json': '{}' }, [], { json_i_innehall: ['innehall/rigg/*'] }), []);
});

test('regel 10: Python utanför dealerworkerns mapp fälls', () => {
  for (const fil of ['verktyg/mata.py', 'tjanster/dealerworker/jobb/mata.py', 'grund/konton/mata.ipynb']) {
    ettBrott(brott({ [fil]: '' }), /Python får bara ligga i/);
  }
});

test('trädet: ett paket utan package.json eller LAS-MIG.md fälls', () => {
  for (const lager of ['ytor', 'tjanster', 'visning', 'grund', 'prov']) {
    const mapp = `${lager}/ny`;
    ettBrott(brott({ [`${mapp}/package.json`]: '{}' }), new RegExp(`^${mapp}/ saknar LAS-MIG.md`));
    ettBrott(brott({ [`${mapp}/LAS-MIG.md`]: '' }), new RegExp(`^${mapp}/ saknar package.json`));
  }
  for (const mapp of ['innehall/rigg', 'spel/blackjack', 'spel/blackjack/klient']) {
    ettBrott(brott({}, [`${mapp}/LAS-MIG.md`]), new RegExp(`^${mapp}/ saknar LAS-MIG.md`));
    ettBrott(brott({}, [`${mapp}/package.json`]), new RegExp(`^${mapp}/ saknar package.json`));
  }
});

test('kommandot skriver ut brotten och slutar med kod 1', () => {
  const kor = (till: Record<string, string>) =>
    iTrad({ ...HELT, ...till, 'granser.json': JSON.stringify(INSTALLNING) }, (cwd) =>
      spawnSync(process.execPath, [join(import.meta.dirname, 'form.ts')], { cwd, encoding: 'utf8' }),
    );
  assert.equal(kor({}).status, 0);
  const svar = kor({ 'mata.py': '' });
  assert.equal(svar.status, 1);
  assert.match(svar.stderr, /^mata\.py: Python/);
});

test('repot följer formen', () => {
  assert.deepEqual(provaForm(ROT, JSON.parse(readFileSync(join(ROT, 'granser.json'), 'utf8')) as Installning), []);
});
