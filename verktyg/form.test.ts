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
const SIDA = "import { oppenSida } from '../../sida.ts';\nexport default oppenSida('/pages', rita);\n";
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

// Spelservern har inga route.ts: vägarna står i en lista i rutter.ts. Den första är som filen ser ut i dag.
const SPELSERVER = paket('tjanster/spelserver');
const SERVERRUTTER = 'tjanster/spelserver/rutter.ts';
const KANALSKYDD = "import { oppen, skyddad } from '@scout/grund-konton/kanal';\n";
const rutter = (...poster: string[]): Record<string, string> =>
  Object.fromEntries([...SPELSERVER.map((fil) => [fil, '']), [SERVERRUTTER, `${KANALSKYDD}export function rutter(tjanst: Kanaltjanst): readonly Rutt[] {\n  return [\n    ${poster.join(',\n    ')},\n  ];\n}\n`]]);
const HALSA = "{ slag: 'halsa', verk: oppen(async () => Response.json(tjanst.halsa(), { status: 200 })) }";
const KOMMANDO = "{ slag: 'kommando', verk: skyddad(kanal, { yta: 'player' }, svaraKommando(tjanst, felkoder)) }";

test('regel 6: spelserverns rutter går igenom när varje post skapas med skyddad() eller oppen()', () => {
  assert.deepEqual(brott(rutter(HALSA, KOMMANDO)), []);
  for (const post of [
    // Så skriver en annan gren kommandots rad.
    "{ slag: 'kommando', verk: skyddad(kommandokanal(kanal), { yta: 'player' }, svaraKommando(tjanst, felkoder)) }",
    "{\n      slag: 'version',\n      // 503 utan commit\n      verk: oppen(async () => {\n        const [a, b] = [1, 2];\n        return Response.json({ a, b }, { status: a > b ? 503 : 200 });\n      }),\n    }",
    "{ verk: skyddad<Kropp>(kanal, { yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' }, svaraSkobevis(tjanst)), slag: 'skobevis' }",
  ]) {
    assert.deepEqual(brott(rutter(HALSA, post)), [], post);
  }
});

test('regel 6: en post i spelserverns rutter utan skyddad() eller oppen() fälls', () => {
  for (const [post, namn] of [
    ["{ slag: 'kommando', verk: svaraKommando(tjanst, felkoder) }", 'kommando'],
    ["{ slag: 'kommando', verk: async (fraga) => Response.json({}) }", 'kommando'],
    ["{ slag: 'kommando', verk: medLogg(skyddad(kanal, { yta: 'player' }, svara)) }", 'kommando'],
    ["{ slag: 'kommando', verk: /* skyddad( */ svara }", 'kommando'],
    ["{ slag: 'kommando', verk: svara, text: 'verk: skyddad(' }", 'kommando'],
    ["{ slag: 'kommando', verk }", 'kommando'],
    ["{ slag: 'kommando', verk: tjanst.skyddad(kanal, svara) }", 'kommando'],
    // Det sista fältet gäller, så ett skydd som skrivs över är inget skydd.
    ["{ slag: 'kommando', verk: skyddad(kanal, { yta: 'player' }, svara), verk: svara }", 'kommando'],
    ["{ slag: 'kommando', verk: skyddad(kanal, { yta: 'player' }, svara), ...oskyddad }", 'kommando'],
    ["{ slag: 'kommando', verk: skyddad(kanal, { yta: 'player' }, svara), ['verk']: svara }", 'kommando'],
    ["{ slag: 'kommando', inre: { verk: skyddad(kanal, { yta: 'player' }, svara) } }", 'kommando'],
    ['kommandot', '2'],
    ['kommandot(skyddad(kanal, { yta: \'player\' }, svara))', '2'],
    ['...fler', '2'],
  ] as const) {
    ettBrott(brott(rutter(HALSA, post)), new RegExp(`^tjanster/spelserver/rutter\\.ts: posten ${namn} saknar skydd`));
  }
  // Ett skydd på en post räcker inte för nästa.
  const tva = brott(rutter(HALSA, "{ slag: 'version', verk: svaraVersion }", KOMMANDO, "{ slag: 'skobevis', verk: svaraSkobevis(tjanst) }"));
  assert.deepEqual(tva.map((rad) => /posten (\w+) saknar skydd/.exec(rad)?.[1]), ['skobevis', 'version']);
});

test('regel 6: spelserverns rutter står i en enda lista som skrivs på plats', () => {
  const fil = (kropp: string): Record<string, string> => ({ ...rutter(HALSA), [SERVERRUTTER]: `${KANALSKYDD}export function rutter(tjanst: Kanaltjanst): readonly Rutt[] {\n${kropp}\n}\n` });
  for (const kropp of [
    '  return [];',
    '  return andraRutter(tjanst);',
    `  const lista = [${HALSA}];\n  return lista;`,
    `  return [${HALSA}].concat(fler);`,
    `  return [${HALSA}, ${KOMMANDO}].map((rutt) => ({ ...rutt, verk: oskyddad }));`,
    `  if (tjanst.prov) return [${HALSA}, { slag: 'kommando', verk: svara }];\n  return [${HALSA}, ${KOMMANDO}];`,
    `  return [${HALSA}`,
  ]) {
    ettBrott(brott(fil(kropp)), /^tjanster\/spelserver\/rutter\.ts: vägarna ska stå i en enda lista med en post per väg/);
  }
  ettBrott(brott({ ...rutter(HALSA), [SERVERRUTTER]: '' }), /vägarna ska stå i en enda lista/);
  // Filen ska finnas så snart spelservern finns. Under ett annat namn prövas vägarna inte.
  const flyttad = Object.fromEntries(Object.entries(rutter(HALSA, KOMMANDO)).map(([namn, text]) => [namn.replace('rutter.ts', 'vagar.ts'), text]));
  ettBrott(brott(flyttad), /^tjanster\/spelserver\/rutter\.ts saknas/);
});

test('regel 6: skyddad och oppen i spelserverns rutter kommer från grund/konton, under sina egna namn', () => {
  const kropp = `export function rutter(tjanst: Kanaltjanst): readonly Rutt[] {\n  return [${HALSA}, ${KOMMANDO}];\n}\n`;
  for (const [fore, ord] of [
    ['const oppen = (svara: Verk) => svara;\nconst skyddad = (_k: unknown, _v: unknown, svara: Verk) => svara;', 'skyddad'],
    ["import { oppen, skyddad } from './skydd.ts';", 'oppen'],
    ["import { oppen } from '@scout/grund-konton/kanal';\nimport type { skyddad } from '@scout/grund-konton/kanal';", 'skyddad'],
    ["import { oppen, oppen as skyddad } from '@scout/grund-konton/kanal';", 'skyddad'],
  ] as const) {
    const fel = brott({ ...rutter(HALSA), [SERVERRUTTER]: `${fore}\n${kropp}` });
    assert.ok(fel.includes(`${SERVERRUTTER}: ${ord} ska importeras från @scout/grund-konton, utan nytt namn.`), `${fore}\n${fel.join('\n')}`);
  }
});

test('regel 6: bara server.ts i spelservern skapar en server', () => {
  const server = "import http from 'node:http';\nexport const skapaSpelserver = () => kopplaServer(http.createServer(), rutter(tjanst));\n";
  const hel = { ...rutter(HALSA, KOMMANDO), 'tjanster/spelserver/server.ts': server };
  assert.deepEqual(brott(hel), []);
  // Proven startar egna servrar, och andra tjänster har sina egna regler.
  const tillatna = { 'tjanster/spelserver/prov/start.test.ts': server, 'tjanster/spelserver/prov/starta.ts': server, 'tjanster/dealerworker/start.ts': server };
  assert.deepEqual(brott({ ...hel, ...tillatna }), []);
  for (const text of [
    server,
    "import { createServer } from 'node:http';\nconst server = createServer((fraga, svar) => svar.end());\n",
    "import { createServer as skapa } from 'node:http';\nskapa().listen(8080);\n",
    "import https from 'node:https';\nhttps.createServer({}, svara).listen(8443);\n",
    "import { createSecureServer } from 'node:http2';\ncreateSecureServer({}).listen(8443);\n",
    "import { Server } from 'node:http';\nnew Server(svara).listen(8080);\n",
    "import http from 'node:http';\nnew http.Server(svara).listen(8080);\n",
  ]) {
    const filer = ['tjanster/spelserver/kanal/extra.ts', 'tjanster/spelserver/start.ts'];
    const fel = brott({ ...hel, ...Object.fromEntries(filer.map((fil) => [fil, text])) });
    assert.deepEqual(fel, filer.map((fil) => `${fil}: bara tjanster/spelserver/server.ts skapar en server. Där kopplas ingressen in före varje anrop.`), text);
  }
  const ofarligt = "import type { Server } from 'node:http';\nimport { WebSocketServer } from 'ws';\n// createServer() står i server.ts\nconst OPPNA = new WeakMap<Server, string>();\nexport const ws = new WebSocketServer({ noServer: true });\nexport const text = 'createServer(';\n";
  assert.deepEqual(brott({ ...hel, 'tjanster/spelserver/kanal/anslutning.ts': ofarligt }), []);
});

test('regel 6 och 7: Nexts äldre mapp pages/ används inte', () => {
  for (const fil of ['ytor/webb/pages/api/spara.ts', 'ytor/webb/src/pages/api/spara.ts', 'ytor/webb/pages/index.tsx']) {
    ettBrott(brott({ [fil]: 'export default function h() {}\n' }), /Använd app\//);
  }
  assert.deepEqual(brott({ 'ytor/webb/app/pages/page.tsx': SIDA }), []);
});

test("regel 6: 'use server' fälls i all kod", () => {
  for (const [fil, text] of [
    ['ytor/webb/app/spara.ts', "'use server';\n"],
    ['ytor/webb/app/formular.tsx', 'async function spara() {\n  "use server"\n}\n'],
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

// Ytans filer: sidor, ramar, kod som svarar själv och proxyn.

/** Varje fil ger exakt ett brott som börjar med filens namn och har orden i felet. Alla ligger i samma träd, för farten. */
function ettBrottVar(filer: Record<string, string>, ord: string): void {
  const fel = brott(filer);
  for (const [fil, text] of Object.entries(filer)) {
    const egna = fel.filter((rad) => rad.startsWith(`${fil}: `));
    assert.ok(egna.length === 1 && egna[0]?.includes(ord), `${fil}\n${text}\n${egna.join('\n')}`);
  }
  assert.equal(fel.length, Object.keys(filer).length, fel.join('\n'));
}
/** Texterna som var sin fil. */
const varSin = (texter: string[], fil: (nummer: number) => string) => Object.fromEntries(texter.map((text, nummer) => [fil(nummer), text]));

test('ytan: varje sida är skyddadSida() eller oppenSida() ur appens sida.ts', () => {
  const fil = (nummer: number) => `ytor/webb/app/s${nummer}/page.tsx`;
  const hamtar = "import { oppenSida, skyddadSida } from '../../sida.ts';\n";
  const utan = [
    'export default function Sida() {}',
    `${hamtar}export default Sida;`,
    `${hamtar}export default medLogg(skyddadSida('/chef', rita));`,
    `${hamtar}const Sida = skyddadSida('/chef', rita);\nexport { Sida as default };`,
    "export { default } from './annan.tsx';",
    `${hamtar}// export default skyddadSida('/chef', rita)\nexport default Sida;`,
    `${hamtar}const ord = "export default skyddadSida('/chef')";\nexport default Sida;`,
  ];
  ettBrottVar(varSin(utan, fil), 'sidan saknar skydd. Skriv export default skyddadSida(...) eller oppenSida(...).');
  const sida = "export default skyddadSida('/chef', rita);\n";
  const fel = [
    'const skyddadSida = (_: string, f: unknown) => f;',
    "import { skyddadSida } from './sida.ts';",
    "import { skyddadSida } from '../../hjalp.ts';",
    "import type { skyddadSida } from '../../sida.ts';",
    "import { oppenSida as skyddadSida } from '../../sida.ts';",
    "import { skyddadSida as oppenSida, oppenSida as skyddadSida } from '../../sida.ts';",
    "// import { skyddadSida } from '../../sida.ts';",
  ];
  ettBrottVar(varSin(fel.map((fore) => `${fore}\n${sida}`), fil), 'skyddadSida ska importeras från ytans sida.ts, utan nytt namn.');
  assert.deepEqual(
    brott({
      [fil(0)]: `${hamtar}${sida}`,
      'ytor/webb/app/(spelare)/bord/[id]/page.tsx': "import { skyddadSida } from '../../../../sida.ts';\nexport default skyddadSida<'/bord', Bord>('/bord', rita, las);\n",
      'ytor/webb/app/page.tsx': "import { oppenSida } from '../sida.ts';\nexport default oppenSida('/', rita);\n",
      'ytor/webb/delar/page.tsx': 'export default function Del() {}\n',
    }),
    [],
  );
});

test('ytan: en ram eller felsida läser aldrig sida.ts, miljo.ts eller grund/', () => {
  const namn = ['layout', 'template', 'loading', 'default', 'error', 'global-error', 'not-found', 'global-not-found', 'forbidden', 'unauthorized'];
  ettBrottVar(
    Object.fromEntries(namn.map((del) => [`ytor/webb/app/${del}.tsx`, "import { app } from '../miljo.ts';\n"])),
    'filen ritas utan sidans skydd och får inte läsa ../miljo.ts. Läs det i sidan',
  );
  const texter = [
    "import { skyddadSida } from '../../sida.ts';",
    "import { app as ram } from '../../miljo';",
    "import * as konton from '@scout/grund-konton';",
    "import { type Aktor } from '@scout/grund-konton/skydd';",
    "export { app } from '../../miljo.ts';",
    "const las = () => import('@scout/grund-databas');",
  ];
  ettBrottVar(varSin(texter, (nummer) => `ytor/webb/app/s${nummer}/layout.tsx`), 'får inte läsa');
  const lov = [
    "import type { Aktor } from '@scout/grund-konton';",
    "import type { Sidindata } from '../../sida.ts';",
    "import { Knapp } from '@scout/visning-utseende';",
    "import { ord } from '../../texter/sida.ts';",
    "// import { app } from '../../miljo.ts';",
    `const ord2 = "import { app } from '../../miljo.ts'";`,
  ].join('\n');
  assert.deepEqual(brott({ 'ytor/webb/app/chef/layout.tsx': lov, 'ytor/webb/delar/layout.tsx': "import { app } from '../miljo.ts';\n" }), []);
});

test('ytan: kod som svarar själv nekas, en fast fil går bra', () => {
  const filer = ['sitemap.ts', 'robots.ts', 'manifest.ts', 'icon.tsx', 'icon2.tsx', 'chef/apple-icon.tsx', 'opengraph-image.tsx', '(spelare)/twitter-image.jsx'];
  // Namnet på filen avgör. Ett omdöpt importnamn eller en kommentar om skydd ändrar inget.
  const text = "import { skyddad as svara } from '@scout/grund-konton';\n// skyddad()\nexport default svara('lasa', rita);\n";
  ettBrottVar(Object.fromEntries(filer.map((fil) => [`ytor/webb/app/${fil}`, text])), 'koden svarar själv, utan skydd. Lägg en fast fil där');
  assert.deepEqual(brott({ 'ytor/webb/app/icon.svg': '<svg/>', 'ytor/webb/app/robots.txt': '', 'ytor/webb/app/icons.tsx': '', 'ytor/webb/delar/icon.tsx': '' }), []);
});

test('ytan: proxy.ts svarar aldrig själv, och middleware.ts används inte', () => {
  const hamtar = "import { NextResponse } from 'next/server';\n";
  const texter = [
    "export const proxy = () => new Response('nej');",
    `${hamtar}export const proxy = () => new NextResponse<string>(null, { status: 403 });`,
    'export const proxy = () => new globalThis.Response();',
    'export const proxy = () => Response.json({});',
    `${hamtar}export const proxy = () => NextResponse\n  .json({});`,
    "import { NextResponse as Svar } from 'next/server';\nexport const proxy = () => new Svar();",
  ];
  // En yta har en enda proxy.ts, så varje fall får en egen yta. Hälften ligger i src/.
  const proxy = varSin(texter, (nummer) => `ytor/y${nummer}/${nummer % 2 ? 'src/' : ''}proxy.ts`);
  const ytor = Object.fromEntries(texter.flatMap((_, nummer) => [[`ytor/y${nummer}/package.json`, JSON.stringify(YTA)], [`ytor/y${nummer}/LAS-MIG.md`, '']]));
  const fel = brott({ ...ytor, ...proxy });
  assert.equal(fel.length, texter.length, fel.join('\n'));
  for (const fil of Object.keys(proxy)) {
    assert.ok(fel.some((rad) => rad.startsWith(`${fil}: proxyn svarar aldrig själv`) && rad.includes('Skicka vidare med NextResponse.next(...)')), fil);
  }
  const lov = `${hamtar}// new Response() och NextResponse.json() används aldrig här\nconst ord = 'new NextResponse()';\nexport const proxy = (): Response => NextResponse.next();\n`;
  assert.deepEqual(brott({ 'ytor/webb/proxy.ts': lov, 'ytor/webb/delar/proxy.ts': 'export const a = new Response();\n' }), []);
  ettBrottVar({ 'ytor/webb/middleware.ts': hamtar, 'ytor/webb/src/middleware.js': hamtar }, 'filen heter proxy.ts');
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
