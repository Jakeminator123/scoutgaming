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
const RIKTIG = JSON.parse(readFileSync(join(ROT, 'granser.json'), 'utf8')) as Installning;
// Delarna är de riktiga, så att en struken del i granser.json märks här.
const INSTALLNING: Installning = {
  form: RIKTIG.form,
  vantar: [],
  json_i_innehall: ['innehall/rigg/leder.json'],
};

const paket = (...mappar: string[]) => mappar.flatMap((mapp) => [`${mapp}/package.json`, `${mapp}/LAS-MIG.md`]);
const RUTT = 'ytor/webb/app/api/halsa/route.ts';
const SKYDD = "import { oppen, skyddad } from '@scout/grund-konton';\n";
const YTA = { engines: { node: '24.x' }, scripts: { typer: 'tsc', bygg: 'next build' } };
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
  'package.json': '{ "engines": { "node": "24.22.3" } }',
  'ytor/webb/package.json': JSON.stringify(YTA),
  'ytor/webb/tsconfig.json': '{}',
  [RUTT]: `${SKYDD}export const GET = oppen('hälsofråga', () => new Response('ok'));\n`,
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
    'export const GET = medLogg(hamta);',
    // Ett citattecken i ett reguljärt uttryck döljer inte det som kommer efter.
    'const a = /`/;\nexport const GET = hamta;\nconst b = /`/;',
    "const a = /'/; export const GET = hamta; const b = /'/;",
  ]) {
    ettBrott(brott({ [RUTT]: text }), saknar);
  }
  const oppnar = SKYDD + "export const GET = oppen('hälsa', hamta);\nexport * from './spara.ts';";
  for (const text of ['', "export * from './hamta.ts';", oppnar]) ettBrott(brott({ [RUTT]: text }), /visar inte sina metoder/);
  ettBrott(brott({ 'ytor/webb/app/route.tsx': '' }), /^ytor\/webb\/app\/route\.tsx: /);
});

test('regel 6: ett skydd på en metod räcker inte för nästa', () => {
  const text = `${SKYDD}export const GET = skyddad('lasa', hamta);\nexport const POST = spara;\n`;
  ettBrott(brott({ [RUTT]: text }), /POST saknar skydd/);
});

test('regel 6: skyddade rutter går igenom', () => {
  const text = [
    "import { skyddad } from '@scout/grund-konton';",
    '// GET hämtar och POST sparar',
    "export const GET = skyddad('lasa', async (fraga: Request) => svar(fraga.method === 'DELETE'));",
    "export const POST: Rutt = skyddad<Kropp>('skriva', spara);",
    "export const PUT: (fraga: Request) => Promise<Response> = skyddad('skriva', spara);",
  ].join('\n');
  assert.deepEqual(brott({ 'ytor/webb/app/(spelare)/bord/[id]/route.ts': text }), []);
});

test('regel 6: skyddad och oppen kommer från grund/konton, under sina egna namn', () => {
  const rutt = "export const GET = skyddad('lasa', hamta);\n";
  for (const fore of [
    'const skyddad = (_: string, f: unknown) => f;',
    "import { skyddad } from './hjalp.ts';",
    "import type { skyddad } from '@scout/grund-konton';",
    "import { oppen as skyddad } from '@scout/grund-konton';",
    "import { skyddad as oppen, oppen as skyddad } from '@scout/grund-konton';",
  ]) {
    const fel = brott({ [RUTT]: `${fore}\n${rutt}` });
    assert.ok(fel.some((rad) => rad.includes('skyddad ska importeras från @scout/grund-konton, utan nytt namn')), `${fore}\n${fel.join('\n')}`);
  }
  assert.deepEqual(brott({ [RUTT]: `import { skyddad } from '@scout/grund-konton/skydd';\n${rutt}` }), []);
});

test('regel 6 och 7: Nexts äldre mapp pages/ används inte', () => {
  for (const fil of ['ytor/webb/pages/api/spara.ts', 'ytor/webb/src/pages/api/spara.ts', 'ytor/webb/pages/index.tsx']) {
    ettBrott(brott({ [fil]: 'export default function h() {}\n' }), /Använd app\//);
  }
  assert.deepEqual(brott({ 'ytor/webb/app/pages/page.tsx': 'export default function h() {}\n' }), []);
});

test("regel 6: 'use server' fälls i all kod", () => {
  for (const [fil, text] of [
    ['ytor/webb/app/spara.ts', "'use server';\n"],
    ['ytor/webb/app/page.tsx', 'async function spara() {\n  "use server"\n}\n'],
    ['grund/konton/spara.ts', "'use server'\n"],
  ] as const) {
    ettBrott(brott({ [fil]: text }), /'use server' ger en öppen adress/);
  }
  assert.deepEqual(brott({ 'ytor/webb/app/Knapp.tsx': "'use client';\n// 'use server' används aldrig här\n" }), []);
});

test('regel 9: en speltyp eller ett innehållsslag som saknar en del fälls', () => {
  const delar = { 'spel/blackjack': ['kontrakt/lage.ts', 'karna/regler.ts', 'spelbord/koordinator.ts', 'prov/regler.test.ts'], 'innehall/rigg': ['format.ts', 'kontroll.ts', 'lagring.ts', 'prov/format.test.ts'] };
  for (const [mapp, filer] of Object.entries(delar)) {
    for (const fil of filer) ettBrott(brott({}, [`${mapp}/${fil}`]), new RegExp(`^${mapp}/${fil.split('/')[0]} saknas`));
  }
  assert.match(brott({}, ['spel/blackjack/klient/package.json', 'spel/blackjack/klient/LAS-MIG.md']).join(), /^spel\/blackjack\/klient saknas/);
});

test('regel 9: en del får vänta, men listan ska stämma åt båda håll', () => {
  const vantar = ['spel/blackjack/karna'];
  assert.deepEqual(brott({}, ['spel/blackjack/karna/regler.ts'], { vantar }), []);
  ettBrott(brott({}, [], { vantar }), /^spel\/blackjack\/karna finns men står i vantar/);
  ettBrott(brott({}, [], { vantar: ['spel/blackjack/kärna'] }), /är ingen del enligt form/);
});

test('regel 10: i innehall/ ligger bara kod, dokument och JSON ur listan', () => {
  for (const fil of ['start/vila.json', 'vila.JSON', 'vila.jsonl', 'vila.txt', 'vila.csv', 'vila.json.gz', 'vila.spar', 'vila']) {
    ettBrott(brott({ [`innehall/rigg/${fil}`]: '{}' }), /kan vara ett spår/);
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
    ettBrott(brott({ [`${mapp}/package.json`]: JSON.stringify(YTA) }), new RegExp(`^${mapp}/ saknar LAS-MIG.md`));
    ettBrott(brott({ [`${mapp}/LAS-MIG.md`]: '' }), new RegExp(`^${mapp}/ saknar package.json`));
  }
  for (const mapp of ['innehall/rigg', 'spel/blackjack', 'spel/blackjack/klient']) {
    ettBrott(brott({}, [`${mapp}/LAS-MIG.md`]), new RegExp(`^${mapp}/ saknar LAS-MIG.md`));
    ettBrott(brott({}, [`${mapp}/package.json`]), new RegExp(`^${mapp}/ saknar package.json`));
  }
});

test('trädet: det som Vercel bygger säger sin Node-version och har kommandona', () => {
  const kanal = { 'tjanster/realtidskanal/LAS-MIG.md': '', 'tjanster/realtidskanal/package.json': JSON.stringify({ engines: { node: '24.x' }, scripts: { bygg: 'esbuild' } }) };
  assert.deepEqual(brott(kanal), []);
  for (const engines of [undefined, { node: '22.x' }, { node: '>=24' }]) {
    for (const mapp of ['ytor/webb', 'tjanster/realtidskanal']) {
      ettBrott(brott({ ...kanal, [`${mapp}/package.json`]: JSON.stringify({ ...YTA, engines }) }), new RegExp(`^${mapp}/package.json: skriv "engines"`));
    }
  }
  for (const kommando of ['typer', 'bygg'] as const) {
    const { [kommando]: _, ...scripts } = YTA.scripts;
    ettBrott(brott({ 'ytor/webb/package.json': JSON.stringify({ ...YTA, scripts }) }), new RegExp(`kommandot ${kommando} saknas`));
  }
});

test('trädet: Vercels tjänster har samma installCommand, som namnger varje tjänsts arbetsyta och roten', () => {
  const ALLA = 'npm ci --ignore-scripts --include-workspace-root --workspace @scout/ytor-webb --workspace @scout/tjanster-realtidskanal';
  const PAKET = {
    'tjanster/realtidskanal/LAS-MIG.md': '',
    'tjanster/realtidskanal/package.json': JSON.stringify({ name: '@scout/tjanster-realtidskanal', engines: { node: '24.x' }, scripts: { bygg: 'esbuild' } }),
    'ytor/webb/package.json': JSON.stringify({ ...YTA, name: '@scout/ytor-webb' }),
  };
  const tjanst = (root: string, installCommand?: string) => ({ root, installCommand });
  /** De två tjänsterna. Utan kommando saknar tjänsten installCommand. */
  const tva = (kanal?: string, webb?: string) => ({ realtidskanal: tjanst('tjanster/realtidskanal', kanal), webb: tjanst('ytor/webb', webb) });
  const prova = (services: object, till: Record<string, string> = {}) => brott({ ...PAKET, ...till, 'vercel.json': JSON.stringify({ services }) });
  /** Felen utan förklaringen, som står på varje rad. */
  const kort = (fel: string[]) =>
    fel.map((rad) => {
      assert.match(rad, /^vercel\.json: [^\n]*\. Tjänsterna delar node_modules i roten[^\n]*$/);
      return rad.slice('vercel.json: '.length, rad.indexOf('. '));
    });

  assert.deepEqual(prova(tva(ALLA, ALLA)), []);
  // Reservvägen i webbens LAS-MIG: samma kommando, kört från roten.
  assert.deepEqual(prova(tva(`cd ../.. && ${ALLA}`, `cd ../.. && ${ALLA}`)), []);
  // Utan services finns inget att jämföra, och en ensam tjänst delar inte node_modules med någon.
  assert.deepEqual(brott({ 'vercel.json': '{ "rewrites": [] }' }), []);
  assert.deepEqual(prova({ webb: tjanst('ytor/webb', 'npm ci') }), []);
  // En tjänst i roten har ingen egen arbetsyta att namnge.
  assert.deepEqual(prova({ allt: tjanst('.', ALLA), ...tva(ALLA, ALLA) }), []);

  // Olika kommandon, fast båda installerar allt.
  assert.deepEqual(kort(prova(tva(ALLA, `${ALLA} --no-audit`))), ['tjänsten webb har ett annat installCommand än realtidskanal']);
  assert.deepEqual(kort(prova(tva(ALLA))), ['tjänsten webb saknar installCommand']);
  assert.deepEqual(kort(prova(tva(undefined, ALLA))), ['tjänsten realtidskanal saknar installCommand']);
  // Lika kommandon räcker inte: i tjänstens mapp installerar npm bara den egna arbetsytan. Ett längre namn är ett annat paket.
  const utanKanalen = ALLA.replace('realtidskanal', 'realtidskanalen');
  assert.deepEqual(kort(prova(tva(utanKanalen, utanKanalen))), [
    'installCommand i tjänsten realtidskanal saknar --workspace @scout/tjanster-realtidskanal',
    'installCommand i tjänsten webb saknar --workspace @scout/tjanster-realtidskanal',
  ]);
  const utanRoten = ALLA.replace(' --include-workspace-root', '');
  assert.deepEqual(kort(prova(tva(utanRoten, utanRoten))), [
    'installCommand i tjänsten realtidskanal saknar --include-workspace-root',
    'installCommand i tjänsten webb saknar --include-workspace-root',
  ]);
  // Utrullningen som föll: var sitt kommando, och ingen installerade åt den andra.
  assert.deepEqual(kort(prova(tva('npm ci --ignore-scripts', 'npm ci --ignore-scripts --include-workspace-root'))), [
    'installCommand i tjänsten realtidskanal saknar --include-workspace-root, --workspace @scout/tjanster-realtidskanal, --workspace @scout/ytor-webb',
    'installCommand i tjänsten webb saknar --workspace @scout/tjanster-realtidskanal, --workspace @scout/ytor-webb',
    'tjänsten webb har ett annat installCommand än realtidskanal',
  ]);
  // Ett paket utan namn går inte att namnge i kommandot.
  ettBrott(prova(tva(ALLA, ALLA), { 'ytor/webb/package.json': JSON.stringify(YTA) }), /^vercel\.json: tjänsten webb har inget paketnamn i ytor\/webb\/package\.json/);
});

test('trädet: ett paket som rotens tsconfig hoppar över har egna inställningar och eget typer', () => {
  const rot = (...poster: string[]) => ({ 'tsconfig.json': `{\n  // React.\n  "exclude": [\n    ${poster.map((post) => JSON.stringify(post)).join(',\n    ')}\n  ]\n}\n` });
  const utseende = { 'visning/utseende/LAS-MIG.md': '', 'visning/utseende/tsconfig.json': '{}', 'visning/utseende/package.json': JSON.stringify({ scripts: { typer: 'tsc' } }) };
  const vanlig = rot('**/node_modules', 'visning/utseende', 'nystart', '**/dist');
  assert.deepEqual(brott(vanlig), []);
  assert.deepEqual(brott({ ...vanlig, ...utseende }), []);
  // Varje sätt att skriva mappen gäller, också efter en post med stjärna och när posten är en förälder.
  for (const post of ['visning/utseende', './visning/utseende', 'visning/utseende/', 'visning/utseende/**', 'visning']) {
    const trad = { ...rot('**/dist', post), ...utseende };
    assert.deepEqual(brott(trad), [], post);
    ettBrott(brott(trad, ['visning/utseende/tsconfig.json']), /^visning\/utseende\/ står i exclude .* saknar egen tsconfig\.json/);
    ettBrott(brott({ ...trad, 'visning/utseende/package.json': '{}' }), /^visning\/utseende\/package\.json: kommandot typer saknas/);
  }
  // Ytorna står i exclude som förälder: varje yta behöver egna inställningar.
  assert.deepEqual(brott(rot('ytor')), []);
  ettBrott(brott(rot('ytor'), ['ytor/webb/tsconfig.json']), /^ytor\/webb\/ står i exclude/);
  ettBrott(brott({ ...rot('visning/*'), ...utseende }), /^tsconfig\.json: posten "visning\/\*" i exclude går inte att pröva/);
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
  assert.deepEqual(provaForm(ROT, RIKTIG), []);
});
