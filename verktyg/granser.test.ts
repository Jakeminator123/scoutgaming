// Varje förbud i granser.ts har ett eget litet träd. Fallen med importer, slump och nät kommer från den gamla
// kärngränsens prov, test/games/core-boundary.mjs på 09a3002b.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { type Installning, provaGranser, spelservernNar } from './granser.ts';

// Körs proven från en Git-hook pekar GIT_DIR på det riktiga repot, också för det tillfälliga repot nedan.
for (const namn of Object.keys(process.env)) if (namn.startsWith('GIT_')) delete process.env[namn];

const ROT = join(import.meta.dirname, '..');
const RADER = readFileSync(join(ROT, 'granser.json'), 'utf8');
const RIKTIG = JSON.parse(RADER) as Installning;
// Reglerna är de riktiga. Bara tabellerna är påhittade, eftersom stommen inte har några.
const INSTALLNING: Installning = {
  ...RIKTIG,
  tabeller: {
    'play.tables': { agare: 'grund/spelbord', lasare: ['grund/publicering'] },
    'play.players': { agare: 'grund/planbok', lasare: [] },
  },
};

type Filer = Record<string, string>;

/** Ett paket med alla sina filer öppna: ./karna/regler leder till karna/regler.ts. */
function paket(mapp: string, beroenden: string[] = [], extra: object = {}): Filer {
  const namn = (m: string) => `@scout/${m.replaceAll('/', '-')}`;
  const dependencies = Object.fromEntries(beroenden.map((b) => [/^\w+\//.test(b) ? namn(b) : b, '*']));
  return { [`${mapp}/package.json`]: JSON.stringify({ name: namn(mapp), exports: { './*': './*.ts' }, dependencies, ...extra }, null, 2) };
}

const HELT: Filer = {
  'package.json': '{ "name": "rot" }',
  ...paket('ytor/webb', ['spel/blackjack', 'spel/blackjack/klient', 'grund/planbok', 'next']),
  ...paket('tjanster/spelserver', ['spel/blackjack', 'grund/planbok']),
  ...paket('spel/blackjack', ['grund/slump', 'grund/planbok'], { devDependencies: { '@scout/prov-fixtur': '*', '@scout/spel-blackjack-klient': '*' } }),
  ...paket('spel/blackjack/klient', ['spel/blackjack', 'visning/scen3d', 'grund/planbok', 'react'], { exports: { './Spelbord': './Spelbord.tsx', './*': './*.ts' } }),
  ...paket('visning/scen3d', ['innehall/bord', 'three']),
  ...paket('innehall/bord', ['grund/databas']),
  ...paket('innehall/rorelser', ['innehall/bord']),
  ...paket('grund/planbok', ['grund/databas']),
  ...paket('grund/slump'),
  ...paket('grund/databas', ['pg']),
  ...paket('prov/fixtur'),
  'ytor/webb/app/page.tsx': "import { saldo } from '@scout/grund-planbok/saldo';\nimport { Spelbord } from '@scout/spel-blackjack-klient/Spelbord';\nexport default () => <p>Det är `ditt` saldo // {saldo}<Spelbord /></p>;\n",
  'ytor/webb/app/knapp.tsx': "'use client';\nimport Link from 'next/link';\nexport const Knapp = () => <Link href=\"/\">Hem</Link>;\n",
  'tjanster/spelserver/start.ts': "import { createServer } from 'node:http';\nimport { koordinera } from '@scout/spel-blackjack/spelbord/koordinator';\ncreateServer(koordinera).listen(process.env.PORT);\n",
  'spel/blackjack/kontrakt/lage.ts': 'export type Lage = { runda: number };\nexport const PLATSER = 7;\n',
  'spel/blackjack/karna/regler.ts': "import { dra } from '@scout/grund-slump/kvitto';\nimport type { Lage } from '../kontrakt/lage.ts';\nexport const ge = (lage: Lage, nu: number) => dra(lage.runda) + new Date(nu).getTime();\n",
  'spel/blackjack/spelbord/koordinator.ts': "import type { saldo } from '@scout/grund-planbok/saldo';\nimport { ge } from '../karna/regler.ts';\nexport const koordinera = (runda: typeof saldo, nu: () => number) => ge({ runda }, nu());\n",
  'spel/blackjack/prov/regler.test.ts': "import { test } from 'node:test';\nimport { SCEN } from '@scout/prov-fixtur/scen';\nimport { valj } from '@scout/spel-blackjack-klient/valj-rorelse';\nimport { ge } from '../karna/regler.ts';\ntest('select * from tables', () => valj(ge(SCEN, Math.random())));\n",
  'spel/blackjack/klient/Spelbord.tsx': "import { useState } from 'react';\nimport type { saldo } from '@scout/grund-planbok/saldo';\nimport { PLATSER } from '@scout/spel-blackjack/kontrakt/lage';\nimport { rita } from '@scout/visning-scen3d/rita';\nexport const Spelbord = (p: { s: typeof saldo }) => <b>{rita(useState(PLATSER), p)}</b>;\n",
  'spel/blackjack/klient/valj-rorelse.ts': 'export const valj = (n: number) => n;\n',
  'visning/scen3d/rita.ts': "import { MATT } from '@scout/innehall-bord/matt';\nimport { Scene } from 'three';\nexport const rita = (...x: unknown[]) => [new Scene(), MATT, x];\n",
  'innehall/bord/matt.ts': 'export const MATT = { bredd: 2 };\n',
  'innehall/bord/lagring.ts': "import { fraga } from '@scout/grund-databas/pool';\nexport const spara = () => fraga('select 1 from pg_class');\n",
  'innehall/rorelser/format.ts': "import { MATT } from '@scout/innehall-bord/matt';\nexport const FORMAT = MATT;\n",
  'grund/planbok/saldo.ts': "import { fraga } from '@scout/grund-databas/pool';\nexport const saldo = fraga(`with nya as (select id from play.players)\n  update play.players p set saldo = ${1} from nya where p.id = nya.id`);\n",
  'grund/slump/kvitto.ts': "import { createHash as hash } from 'node:crypto';\n// aldrig Math.random() eller fetch()\nexport const dra = (n: number) => structuredClone(n) + hash('sha256').digest().length;\n",
  'grund/slump/kalla.ts': "import { randomBytes } from 'node:crypto';\nexport const kasta = () => randomBytes(4);\n",
  'grund/databas/pool.ts': "import { Pool } from 'pg';\nexport const fraga = (sql: string) => new Pool().query(sql);\n",
  'grund/databas/schema/001-grund.sql': '-- create table play.gammal\ncreate table play.players (id text);\ncreate table if not exists play.tables (id text references play.players);\n',
  'prov/fixtur/scen.ts': "export const SCEN = { runda: 1 };\nexport const SQL = 'insert into play.tables values (1)';\n",
  'nystart/skript.mjs': "import '../grund/planbok/saldo.ts';\n",
};

/** Det hela trädet med några filer tillagda, i en tillfällig mapp. Med baklanges ges filerna i omvänd ordning. */
function iTrad<T>(filer: Filer, kor: (rot: string, ordning: string[]) => T, baklanges = false): T {
  const rot = mkdtempSync(join(tmpdir(), 'granser-'));
  try {
    const alla = { ...HELT, ...filer };
    for (const [fil, innehall] of Object.entries(alla)) {
      mkdirSync(join(rot, dirname(fil)), { recursive: true });
      writeFileSync(join(rot, fil), innehall);
    }
    return kor(rot, baklanges ? Object.keys(alla).reverse() : Object.keys(alla));
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
}

/** Brotten i det hela trädet med några filer tillagda, som [regel, fil, rad]. */
function brott(filer: Filer, installning = INSTALLNING, baklanges = false): { platser: [number, string, number][]; text: string } {
  const svar = iTrad(filer, (rot, ordning) => provaGranser(rot, installning, ordning), baklanges);
  return { platser: svar.map((b) => [b.regel, b.fil, b.rad]), text: svar.map((b) => b.text).join('\n') };
}

/** Kräver exakt ett brott, på rätt plats. */
function ettBrott(filer: Filer, regel: number, fil: string, rad: number, monster: RegExp, installning = INSTALLNING): void {
  const svar = brott(filer, installning);
  assert.deepEqual(svar.platser, [[regel, fil, rad]], `${Object.values(filer).join('\n---\n')}\n=> ${svar.text}`);
  assert.match(svar.text, monster);
}
const inga = (filer: Filer) => assert.deepEqual(brott(filer).text, '');

test('repot har inga brott', () => assert.deepEqual(provaGranser(ROT, RIKTIG), []));

test('ett riktigt träd går igenom', () => inga({}));

test('regel 1: en import mot läsriktningen', () => {
  ettBrott(
    { ...paket('visning/scen3d', ['innehall/bord', 'three'], { devDependencies: { '@scout/spel-blackjack': '*' } }) },
    1, 'visning/scen3d/package.json', 11, /visning\/scen3d läser spel\/blackjack mot läsriktningen/,
  );
  const fil = 'visning/scen3d/kort.ts';
  const svar = brott({
    ...paket('visning/scen3d', ['innehall/bord', 'three', 'spel/blackjack']),
    [fil]: "\nimport type { Lage } from '@scout/spel-blackjack/kontrakt/lage';\nexport type Kort = Lage;\n",
  });
  assert.deepEqual(svar.platser, [[1, fil, 2], [1, 'visning/scen3d/package.json', 9]]);
});

test('regel 1: en tjänst och en sida läser inte varandra', () => {
  for (const [fran, till] of [['ytor/webb', 'tjanster/spelserver/start.ts'], ['tjanster/spelserver', 'ytor/webb/app/knapp.tsx']] as const) {
    const svar = brott({ [`${fran}/fel.ts`]: `export {};\nimport '../../${till}';\n` });
    assert.deepEqual(svar.platser, [[1, `${fran}/fel.ts`, 2], [2, `${fran}/fel.ts`, 2]], svar.text);
  }
});

test('regel 1: innehall läser aldrig spel, och planboken läser aldrig spelbordet', () => {
  const slapptIn: Installning = {
    ...INSTALLNING,
    mappar: { ...INSTALLNING.mappar, 'grund/planbok': { ...INSTALLNING.mappar['grund/planbok'], far_lasa: ['grund/spelbord'] } },
  };
  for (const [fran, till, riktigt] of [
    ['innehall/bord', 'spel/blackjack', 'spel/blackjack/kontrakt/lage'],
    ['grund/planbok', 'grund/spelbord', 'grund/spelbord/port'],
  ] as const) {
    const namn = `@scout/${riktigt.split('/').slice(0, 2).join('-')}/${riktigt.split('/').slice(2).join('/')}`;
    const svar = brott({
      ...paket('grund/spelbord', ['grund/planbok', 'grund/slump']),
      'grund/spelbord/port.ts': 'export const port = 1;\n',
      ...paket(fran, ['grund/databas', till]),
      [`${fran}/fel.ts`]: `import '${namn}';\n`,
    }, slapptIn);
    assert.deepEqual(svar.platser, [[1, `${fran}/fel.ts`, 1], [1, `${fran}/package.json`, 8]], svar.text);
    assert.match(svar.text, new RegExp(`${fran} läser aldrig ${till}`));
  }
});

test('regel 1: spelservern läser aldrig speltypens klient, varken i koden eller som beroende', () => {
  const svar = brott({
    ...paket('tjanster/spelserver', ['spel/blackjack', 'spel/blackjack/klient']),
    'tjanster/spelserver/fel.ts': "import '@scout/spel-blackjack-klient/valj-rorelse';\n",
  });
  assert.deepEqual(svar.platser, [[1, 'tjanster/spelserver/fel.ts', 1], [1, 'tjanster/spelserver/package.json', 8]], svar.text);
});

// Mapparna som dealerworkern inte får nå, och ett innehållsslag som den läser. Typen Scenprov kommer ur publiceringen.
const NEKADE = ['grund/konton', 'grund/bolag', 'grund/planbok', 'grund/publicering', 'grund/spelbord'];
const DEALERWORKERN: Filer = {
  ...paket('grund/konton', ['grund/databas']),
  ...paket('grund/bolag', ['grund/databas', 'grund/konton']),
  ...paket('grund/publicering', ['grund/databas', 'grund/bolag']),
  ...paket('grund/spelbord', ['grund/databas', 'grund/planbok', 'grund/publicering', 'grund/slump']),
  ...paket('grund/filer', ['grund/databas']),
  ...paket('innehall/scener', ['grund/databas', 'grund/publicering']),
  ...paket('tjanster/dealerworker', ['grund/databas', 'grund/filer', 'innehall/bord', 'innehall/scener']),
  ...Object.fromEntries([...NEKADE, 'grund/filer'].map((mapp) => [`${mapp}/dorr.ts`, 'export type Dorr = number;\nexport const dorr = 1;\n'])),
  'innehall/scener/kontroll.ts': "import type { Dorr } from '@scout/grund-publicering/dorr';\nexport type Scenprov = { tider: Dorr[] };\nexport const provaScen = (p: Scenprov) => p.tider.length;\n",
};

test('regel 1: dealerworkern läser aldrig konton, bolag, pengar, publicering eller spel', () => {
  const [fil, beroenden] = ['tjanster/dealerworker/jobb/fel.ts', 'tjanster/dealerworker/package.json'];
  const svar = brott({
    ...DEALERWORKERN,
    ...paket('tjanster/dealerworker', [...NEKADE, 'spel/blackjack', 'spel/blackjack/klient']),
    [fil]: [
      "import { dorr } from '@scout/grund-konton/dorr';",
      "import type { Dorr as bolag } from '@scout/grund-bolag/dorr';",
      "export const saldo = () => import('@scout/grund-planbok/saldo');",
      "export * from '@scout/grund-publicering/dorr';",
      "import '@scout/grund-spelbord/dorr';",
      "import { koordinera } from '@scout/spel-blackjack/spelbord/koordinator';",
      "import type { ge } from '@scout/spel-blackjack/karna/regler';",
      "import type { Lage } from '@scout/spel-blackjack/kontrakt/lage';",
      "import { valj } from '@scout/spel-blackjack-klient/valj-rorelse';",
      'export type A = [bolag, typeof ge, Lage];\nexport const a = [dorr, koordinera, valj];\n',
    ].join('\n'),
  });
  // Utan 'får aldrig nå', som är nästa provs regel, är svaret exakt ett brott per import och beroende. Typer räknas med.
  const direkt = svar.platser.filter((_, i) => svar.text.split('\n')[i]!.includes(' läser aldrig '));
  assert.deepEqual(direkt, [...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((rad) => [1, fil, rad]), ...[7, 8, 9, 10, 11, 12, 13].map((rad) => [1, beroenden, rad])], svar.text);
  assert.ok(svar.platser.every(([regel]) => regel === 1), svar.text);
  for (const mapp of [...NEKADE, 'spel/blackjack', ...['spelbord', 'karna', 'kontrakt', 'klient'].map((del) => `spel/blackjack/${del}`)]) {
    assert.match(svar.text, new RegExp(`tjanster/dealerworker läser aldrig ${mapp}\\.`));
  }
  // Databasen, filerna och innehållet behövs när startinnehållet läses in.
  inga({
    ...DEALERWORKERN,
    'tjanster/dealerworker/jobb/start.ts': [
      "import { fraga } from '@scout/grund-databas/pool';",
      "import { dorr } from '@scout/grund-filer/dorr';",
      "import { spara } from '@scout/innehall-bord/lagring';",
      "import { type Scenprov, provaScen } from '@scout/innehall-scener/kontroll';",
      'const prov: Scenprov = { tider: [dorr] };\nexport const start = [fraga, spara, provaScen(prov)];\n',
    ].join('\n'),
  });
});

test('regel 1: dealerworkern når inte konton, pengar eller spel genom ett innehållsslag heller', () => {
  const [start, mellan] = ['tjanster/dealerworker/jobb/start.ts', 'innehall/scener/lagring.ts'];
  const trad = (rad: string): Filer => ({
    ...DEALERWORKERN,
    ...paket('innehall/scener', ['grund/databas', ...NEKADE]),
    [start]: "import '@scout/innehall-scener/lagring';\n",
    [mellan]: `import { fraga } from '@scout/grund-databas/pool';\n${rad}\nexport const las = fraga;\n`,
  });
  for (const mapp of NEKADE) {
    const mal = `@scout/${mapp.replace('/', '-')}/dorr`;
    const fel = new RegExp(`^${mapp}/dorr\\.ts får aldrig nå tjanster/dealerworker\\. Filen dras in av ${start}\\.$`);
    for (const rad of [`export { dorr } from '${mal}';`, `export const hamta = () => import('${mal}');`]) ettBrott(trad(rad), 1, mellan, 2, fel);
    inga(trad(`export type { Dorr } from '${mal}';`));
    // Slaget får läsa mappen själv, bara inte ta med den till dealerworkern.
    inga({ ...trad(`export { dorr } from '${mal}';`), [start]: 'export {};\n' });
  }
  const spel = brott(trad("export { PLATSER } from '@scout/spel-blackjack/kontrakt/lage';"));
  assert.match(spel.text, /^spel\/blackjack\/kontrakt\/lage\.ts får aldrig nå tjanster\/dealerworker\./m);
});

test('regel 1: bara spelservern läser slumpens källa, och ingen utanför prov läser generatorn', () => {
  const nekade = ['ytor/webb', 'visning/scen3d', 'innehall/bord', 'grund/spelbord', 'spel/blackjack/spelbord', 'tjanster/realtidskanal', 'tjanster/dealerworker'];
  const mappar = [...nekade, 'tjanster/spelserver'];
  const fall: [string, string[]][] = [['kalla', nekade], ['generator', mappar], ['kvitto', []]];
  for (const [dorr, nekas] of fall) {
    const svar = brott({
      ...Object.assign({}, ...mappar.map((mapp) => paket(mapp.split('/').slice(0, 2).join('/'), ['grund/slump']))),
      'grund/slump/generator.ts': 'export const dra = 1;\n',
      ...Object.fromEntries(mappar.map((mapp) => [`${mapp}/a.ts`, `import * as x from '@scout/grund-slump/${dorr}';\nexport const y = x;\n`])),
    });
    const texter = svar.text.split('\n');
    for (const mapp of mappar) {
      const egna = svar.platser.flatMap(([regel, fil, rad], i) => (fil === `${mapp}/a.ts` ? [`${regel} ${rad} ${texter[i]}`] : []));
      // Felet pekar ut filen, för resten av grund/slump är tillåten. Realtidskanalen når ingenting i paketet.
      const helt = mapp === 'tjanster/realtidskanal';
      const vantat = helt ? [`1 1 ${mapp} läser aldrig grund/slump.`] : nekas.includes(mapp) ? [`1 1 ${mapp} läser aldrig grund/slump/${dorr}.ts.`] : [];
      assert.deepEqual(egna, vantat, svar.text);
    }
  }
});

test('regel 1: spelserverns egen rad gäller bredvid raden för alla tjänster', () => {
  const fil = 'tjanster/spelserver/a.ts';
  for (const [paketet, extra, beroende] of [
    ['visning/scen3d', 'rita', 'visning-scen3d'], ['innehall/bord', 'matt', 'innehall-bord'], ['spel/blackjack/klient', 'valj-rorelse', 'spel-blackjack-klient'],
  ] as const) {
    const svar = brott({ ...paket('tjanster/spelserver', ['spel/blackjack', 'grund/slump', paketet]), [fil]: `import '@scout/${beroende}/${extra}';\nimport '@scout/grund-slump/kalla';\n` });
    assert.ok(svar.platser.some(([regel, f, rad]) => regel === 1 && f === fil && rad === 1), svar.text);
    assert.match(svar.text, new RegExp(`tjanster/spelserver läser aldrig ${paketet}\\.`));
    assert.ok(!svar.platser.some(([, f, rad]) => f === fil && rad === 2), svar.text);
  }
});

test('regel 1: inga cirklar, inte ens när granser.json släpper in båda', () => {
  const svar = brott({
    ...paket('innehall/bord', ['grund/databas', 'innehall/rorelser']),
    'innehall/bord/form.ts': "import { FORMAT } from '@scout/innehall-rorelser/format';\nexport const FORM = FORMAT;\n",
  }, { ...INSTALLNING, mappar: { ...INSTALLNING.mappar, 'innehall/bord': { far_lasa: ['innehall/rorelser'] } } });
  assert.deepEqual(svar.platser, [[1, 'innehall/bord/form.ts', 1], [1, 'innehall/rorelser/format.ts', 1]]);
  assert.match(svar.text, /i en cirkel/);
});

test('regel 1: produktkod läser inga prov', () => {
  ettBrott({ 'spel/blackjack/spelbord/a.ts': "import { SCEN } from '@scout/prov-fixtur/scen';\nexport const a = SCEN;\n" }, 1, 'spel/blackjack/spelbord/a.ts', 1, /Bara prov läser prov/);
  ettBrott({ 'grund/planbok/prov/hjalp.ts': 'export const x = 1;\n', 'grund/planbok/a.ts': "export * from './prov/hjalp.ts';\n" }, 1, 'grund/planbok/a.ts', 1, /Bara prov läser prov/);
  ettBrott({ ...paket('grund/slump', ['prov/fixtur']) }, 1, 'grund/slump/package.json', 7, /prov\/fixtur/);
});

test('regel 2: en relativ import som lämnar paketet, i varje skrivsätt', () => {
  const fil = 'innehall/bord/fel.ts';
  const mal = '../../grund/databas/pool.ts';
  for (const kod of [
    `import { fraga } from '${mal}';`,
    `import{fraga}from'${mal}';`,
    `import'${mal}';`,
    `import type { fraga } from "${mal}";`,
    `import type{fraga}from'${mal}';`,
    `import type fraga from '${mal}';`,
    `import type, { fraga } from '${mal}';`,
    `import standard, * as allt from '${mal}';`,
    `import fråga from '${mal}';`,
    `export{fraga}from'${mal}';`,
    `export*from'${mal}';`,
    `export type * as databas from '${mal}';`,
    `export const a = 1; import {\n fraga, // kommentar }\n} from '${mal}';`,
    `const n = 2 / 1; import { fraga } from '${mal}';`,
    `const n = tal! / 2; import { fraga } from '${mal}'; const m = 1 / 2;`,
    `export const las = () => import('${mal}');`,
    `export const las = () => import(/* 1 */ "${mal}", {});`,
    `export const las = \`a \${await import('${mal}')} b\`;`,
    `export const las = /['"\`]/.test('') || import('${mal}');`,
    `export type Fraga = import('${mal}').fraga;`,
    "import '../../innehall/bord/../../grund/databas/pool';",
  ]) ettBrott({ [fil]: `// å\n${kod}\n` }, 2, fil, 2, /lämnar paketet/);
  ettBrott({ [fil]: "import '../../../utanfor.ts';\n" }, 2, fil, 1, /lämnar paketet/);
  ettBrott({ 'verktyg/fel.ts': `import '../grund/databas/pool.ts';\n` }, 2, 'verktyg/fel.ts', 1, /lämnar paketet/);
  const sida = 'ytor/webb/app/fel.tsx';
  ettBrott({ [sida]: `const A = () => <><b a={1} /><i a={\`\${1}/\${2}\`} /></>; import('../../${mal}');\n` }, 2, sida, 1, /lämnar paketet/);
  // Samma ord i strängar, mallar, reguljära uttryck och kommentarer är ingen import.
  inga({ [fil]: `const citat = /['"]/g;\nexport const s = "import x from '${mal}'";\nexport const t = \`export * from '${mal}' \${citat.source}\`; // import y from '${mal}'\n/* import '${mal}' */\n` });
});

test('regel 2: ett paket som inte står i det egna paketets package.json', () => {
  const fil = 'grund/slump/fel.ts';
  for (const [mal, namn] of [['zod', 'zod'], ['@scout/grund-databas/pool', '@scout/grund-databas'], ['pg/lib/x.js', 'pg'], ['@/hjalp', '@/hjalp']] as const) {
    ettBrott({ [fil]: `\n\nimport x from '${mal}';\nexport default x;\n` }, 2, fil, 3, new RegExp(`Paketet ${namn} står inte i grund/slump/package.json`));
  }
  inga({ [fil]: "import { readFileSync } from 'fs';\nexport default readFileSync;\n" });
});

test('regel 2: paketets dörr', () => {
  const fil = 'grund/planbok/fel.ts';
  const kod = { [fil]: "import '@scout/grund-databas/inre/hemligt';\n" };
  ettBrott(kod, 2, fil, 1, /släpper inte ut/);
  ettBrott({ ...kod, 'grund/databas/inre/hemligt.ts': '', ...paket('grund/databas', ['pg'], { exports: { './pool': './pool.ts' } }) }, 2, fil, 1, /släpper inte ut/);
  const utan = brott({ ...paket('grund/slump', [], { exports: undefined }) });
  assert.deepEqual(utan.platser, [[2, 'spel/blackjack/karna/regler.ts', 1]]);
  assert.match(utan.text, /saknar exports/);
});

test('regel 2: en dörr i dorrar läses bara av mapparna i sin rad, det egna paketet och prov', () => {
  // Dörren, en mapp som nekas och mapparna som får. Skrivna för hand, så att en felstavad rad i granser.json syns.
  const dorrar: [string, string, string[]][] = [
    ['grund/planbok/index.ts', 'ytor/webb', ['grund/spelbord', 'tjanster/spelserver']],
    ['grund/planbok/bocker.ts', 'ytor/webb', ['tjanster/spelserver']],
    ['grund/databas/utfarda.ts', 'grund/planbok', ['grund/konton', 'grund/bolag']],
    ['grund/bolag/borttagning.ts', 'ytor/webb', ['grund/publicering']],
    ['grund/spelbord/index.ts', 'ytor/webb', ['tjanster/spelserver']],
    ['grund/konton/kanal.ts', 'ytor/webb', ['tjanster/spelserver']],
    ['grund/jobb/utfarda.ts', 'innehall/dockor', ['innehall/personer']],
    // Övningsspelen är låtsas. Bara startsidan får läsa dem, aldrig något som rör det riktiga spelet.
    ['visning/ovningsspel/motor/index.ts', 'ytor/studio', ['ytor/webb']],
    ['visning/ovningsspel/blackjack/index.ts', 'ytor/studio', ['ytor/webb']],
    ['visning/ovningsspel/roulette/index.ts', 'ytor/studio', ['ytor/webb']],
    ['visning/ovningsspel/baccarat/index.ts', 'ytor/studio', ['ytor/webb']],
    ['visning/ovningsspel/trekort/index.ts', 'ytor/studio', ['ytor/webb']],
  ];
  assert.deepEqual(RIKTIG.dorrar, Object.fromEntries(dorrar.map(([dorr, , far]) => [dorr, far])));
  for (const [dorr, nekad, far] of dorrar) {
    const agare = dorr.split('/').slice(0, 2).join('/');
    const fil = dorr.slice(agare.length + 1, -'.ts'.length);
    const mal = `@scout/${agare.replace('/', '-')}/${fil}`;
    // En import av bara typer räknas också.
    const kod = `import type { x } from '${mal}';\nexport * from '${mal}';\nexport type X = typeof x;\n`;
    const svar = brott({
      ...Object.assign({}, ...[nekad, ...far, 'prov/fixtur'].map((mapp) => paket(mapp, [agare]))),
      ...paket(agare),
      [dorr]: 'export const x = 1;\n',
      ...Object.fromEntries([nekad, ...far, 'prov/fixtur'].map((mapp) => [`${mapp}/a.ts`, kod])),
      [`${nekad}/a.test.ts`]: kod,
      [`${agare}/b.ts`]: `export * from './${fil}.ts';\n`,
    });
    const texter = svar.text.split('\n');
    const egna = svar.platser.flatMap(([regel, f, rad], i) => (/\/(?:a|a\.test|b)\.ts$/.test(f) ? [`${regel} ${f}:${rad} ${texter[i]}`] : []));
    const text = `Dörren ${dorr} läses bara av ${[...far, 'prov'].join(', ')}.`;
    assert.deepEqual(egna, [`2 ${nekad}/a.ts:1 ${text}`, `2 ${nekad}/a.ts:2 ${text}`], svar.text);
  }
  // Resten av paketet är öppet, och en rad vars fil inte finns stör ingen.
  inga({ 'grund/planbok/index.ts': 'export {};\n' });
});

test('regel 2: paketens beroenden mot granser.json, åt båda håll', () => {
  ettBrott({ ...paket('innehall/bord', ['grund/databas', 'innehall/rorelser']) }, 9, 'innehall/bord/package.json', 8, /Beroendet @scout\/innehall-rorelser: innehall\/bord läser syskonet/);
  const konton = paket('grund/konton', ['grund/databas']);
  ettBrott({ ...konton, ...paket('grund/bolag') }, 2, 'grund/bolag/package.json', 1, /granser\.json säger att grund\/bolag läser grund\/konton, men beroendet @scout\/grund-konton saknas/);
  inga({ ...konton, ...paket('grund/bolag', ['grund/konton']) });
  // Plånboken får läsa konton men måste inte, eftersom den byggs först.
  inga(konton);
  inga({ ...konton, ...paket('grund/planbok', ['grund/databas', 'grund/konton']) });
});

test('regel 2: ett beroende under ett annat namn än paketets eget', () => {
  const fil = 'innehall/bord/package.json';
  for (const varde of ['file:../../spel/blackjack', 'link:../../spel/blackjack', '../../spel/blackjack', 'npm:@scout/spel-blackjack@*', 'nagon/repo', 'git+ssh://example.invalid/a.git']) {
    const dependencies = { '@scout/grund-databas': '*', spelet: varde };
    ettBrott({ ...paket('innehall/bord', [], { dependencies }), 'innehall/bord/fel.ts': "import 'spelet/karna/regler';\n" }, 2, fil, 8, /Beroendet spelet pekar på/);
  }
  ettBrott({ 'package.json': '{ "name": "rot",\n"overrides": { "pg": {\n"kassa": "npm:@scout/grund-planbok@*" } } }' }, 2, 'package.json', 3, /Beroendet kassa pekar på/);
  inga({ ...paket('innehall/bord', [], { dependencies: { '@scout/grund-databas': '*' }, devDependencies: { three: '0.180.0', zod: '>=3 <5 || ^6.0.0-rc.1' } }) });
});

test('regel 2 och 7: en kodfil som hämtas med new URL räknas som en import', () => {
  const klient = 'ytor/webb/app/fel.tsx';
  const kod = (mal: string) => `'use client';\nexport const w = () => new Worker(new URL('${mal}', import.meta.url));\n`;
  const svar = brott({ [klient]: kod('../../../grund/planbok/saldo.ts') });
  assert.deepEqual(svar.platser, [[2, klient, 2], [7, klient, 2]], svar.text);
  const arbetare = 'ytor/webb/app/arbetare.ts';
  ettBrott({ [klient]: kod('arbetare.ts'), [arbetare]: "import '@scout/grund-planbok/saldo';\n" }, 7, arbetare, 1, /dras in av ytor\/webb\/app\/fel\.tsx/);
  inga({ [klient]: "'use client';\nexport const a = [new URL('./bild.svg', import.meta.url), new URL('/a.ts', location.href), `new URL('./x.ts', import.meta.url)`];\n" });
});

test('regel 2 och 7: varje sätt att skriva adressen i new URL som Next tar med i bygget', () => {
  const [klient, arbetare] = ['ytor/webb/app/fel.tsx', 'ytor/webb/app/arbetare.ts'];
  const kod = (adress: string, fore = '') => `'use client';\nexport const w = (n: string) => { ${fore}new Worker(new URL(${adress})); };\n`;
  const saldo = { [arbetare]: "import '@scout/grund-planbok/saldo';\n" };
  // Målet går att läsa: filen följs som en import.
  for (const adress of ['`./arbetare.ts`', '`arbetare.ts`', '"./arbetare"', "'./arbetare.ts?x'", "/* a, b */ './arbetare.ts' , import.meta.url,"]) {
    const hel = adress.includes('meta') ? adress : `${adress}, import.meta.url`;
    ettBrott({ ...saldo, [klient]: kod(hel) }, 7, arbetare, 1, /dras in av ytor\/webb\/app\/fel\.tsx/);
  }
  // Målet räknas ut: adressen ska skrivas ut.
  for (const adress of ['`./${n}.ts`', '`./${n}`', '`./${[n, `)`].join(",")}.ts`', "'./arbetare' + '.ts'", 'n', "('./arbetare.ts')", "n ? './arbetare.ts' : './bild.svg'", "'./arb\\u0065tare.ts'"]) {
    ettBrott({ ...saldo, [klient]: kod(`${adress}, import.meta.url`) }, 2, klient, 2, /räknas ut i koden/);
  }
  ettBrott({ ...saldo, [klient]: kod("'./arbetare.ts', bas", 'const bas = import.meta.url; ') }, 2, klient, 2, /laddar en modul utan import/);
  // En datafil, en mapp och en adress på nätet är ingen kod.
  inga({
    'grund/databas/las.ts': "export const las = (n: string) => [new URL(`./roller/${n}.sql`, import.meta.url), new URL('./schema/', import.meta.url), new URL(n), new URL(n, 'https://example.invalid')];\nexport const start = (n: string) => n === import.meta.url;\n",
    'grund/databas/prov/a.test.ts': "export const las = (n: string) => new URL(n, import.meta.url);\n",
  });
});

test('regel 2: en import som inte går att följa', () => {
  const fil = 'grund/slump/fel.ts';
  for (const kod of [
    'export const las = (namn: string) => import(namn);',
    "export const las = (namn: string) => import('./' + namn);",
    'export const las = (namn: string) => import(`./${namn}.ts`);',
    "export const las = () => require('./kvitto.ts');",
    "import { createRequire } from 'node:module';",
    "export const las = () => process.getBuiltinModule('node:http');",
    'export const las = `aldrig slut;',
  ]) {
    const svar = brott({ [fil]: `${kod}\n` });
    assert.deepEqual(svar.platser, [[2, fil, 1]], kod);
  }
  inga({ 'grund/slump/prov/a.test.ts': "import { createRequire } from 'node:module';\nawait import(createRequire(import.meta.url).resolve('x'));\n" });
  ettBrott({ [fil]: "import './finns-inte.ts';\n" }, 2, fil, 1, /leder inte till någon fil/);
});

test('regel 3: klocka, slump, nät, miljö och Node-moduler i ren kod', () => {
  for (const [kod, monster] of [
    ['export const nu = () => Date.now();', /Date\.now/],
    ['export const nu = () => Date.prototype.constructor();', /bara Date\.UTC och Date\.parse/],
    ["export const nu = () => Date['now']();", /Date\[/],
    ['export const nu = () => new Date(...[]);', /new Date/],
    ['export const nu = () => [Date][0]!.now();', /nytt namn/],
    ['export const nu = () => (Date).now();', /nytt namn/],
    ['export const nu = () => Date!.now();', /nytt namn/],
    ['export const nu = () => Reflect.construct(Date, []);', /nytt namn/],
    ['export const nu = (f: (n: number, x: unknown) => number) => f(1, Date);', /nytt namn/],
    ["export const nu = () => new Intl.DateTimeFormat('sv').format();", /Intl/],
    ['export const nu = () => new Date();', /new Date/],
    ['export const nu = () => new Date;', /new Date/],
    ['export const nu = () => Date();', /Date\(\)/],
    ['export const { now } = Date;', /nytt namn/],
    ['export const nu = () => performance.now();', /performance/],
    ['export const vanta = () => setTimeout(() => {}, 1);', /timern/],
    ['export const n = () => Math.random();', /Math\.random/],
    ["export const n = () => Math['random']();", /nytt namn/],
    ['export const n = () => (Math).random();', /nytt namn/],
    ['export const n = (f: (m: Math) => number) => f(Math);', /nytt namn/],
    ['export const o = { m: Math };', /nytt namn/],
    ['export const id = (f: (c: unknown) => string) => f(crypto);', /nytt namn/],
    ["import { Pool } from 'pg';", /importerar inte pg/],
    ['export const { random } = Math;', /nytt namn/],
    ['export const id = () => crypto.randomUUID();', /crypto/],
    ['export const id = () => crypto.getRandomValues(new Uint32Array(1))[0];', /crypto/],
    ["export const f = () => fetch('https://example.invalid');", /nätet/],
    ['export const w = (url: string) => new WebSocket(url);', /nätet/],
    ['export const m = process.env.NAMN;', /miljön/],
    ['export const m = globalThis.process;', /globalThis/],
    ["export const k = (s: string) => eval(s);", /skapas när den körs/],
    ["import { readFile } from 'node:fs';", /node:fs/],
    ["import 'fs';", /node:fs/],
    ["import crypto from 'node:crypto';", /createHash/],
    ["import * as crypto from 'node:crypto';", /createHash/],
    ["import { createHash, randomUUID as id } from 'node:crypto';", /createHash/],
    ["export{randomInt}from'node:crypto';", /createHash/],
    ["export const las = () => import('./regler.ts');", /import\(\)/],
  ] as const) {
    // pg står som beroende, så att det bara är regel 3 som kan fälla importen.
    const spel = paket('spel/blackjack', ['grund/slump', 'grund/planbok', 'pg'], { devDependencies: { '@scout/prov-fixtur': '*', '@scout/spel-blackjack-klient': '*' } });
    ettBrott({ ...spel, 'spel/blackjack/karna/fel.ts': `// kommentar\n${kod}\n` }, 3, 'spel/blackjack/karna/fel.ts', 2, monster);
  }
  ettBrott({ 'spel/roulette/kontrakt/fel.ts': 'export const nu = Date.now;\n' }, 3, 'spel/roulette/kontrakt/fel.ts', 1, /Date\.now/);
  ettBrott({ 'spel/blackjack/spelbord/fel.ts': 'export const nu = Date.now;\n' }, 3, 'spel/blackjack/spelbord/fel.ts', 1, /Date\.now/);
  // Metodnamn, strängar, en given tid och createHash är tillåtna.
  inga({
    'spel/blackjack/karna/ok.ts':
      "import { createHash as hash } from 'node:crypto';\n// aldrig Math.random()\ntype Tid = Date;\ntype Lager = Record<string, (n: string) => string>;\nexport const ok = (lager: Lager, nu: number, t: Tid) =>\n  [lager.fetch('Date.now() fetch(x)'), new Date(nu), new Date('2026-01-01'), Date.UTC(2026, 1), Math.floor(1), structuredClone(hash), t instanceof Date];\n",
  });
});

test('regel 3: kontraktet är lika rent som kärnan', () => {
  for (const mapp of ['spel/blackjack/karna', 'spel/blackjack/kontrakt']) {
    for (const kod of ['export const nu = () => Date.now();', "import { readFileSync } from 'node:fs';", 'export const m = () => process.env.NAMN;', "export const f = () => fetch('/x');"]) {
      ettBrott({ [`${mapp}/fel.ts`]: `// kommentar\n${kod}\n` }, 3, `${mapp}/fel.ts`, 2, /Ren kod/);
    }
  }
});

test('regel 3: koden runt kärnan drar ingen egen slump', () => {
  const fel = [
    'export const a = () => Math.random();',
    "export const a = () => Math['random']();",
    'export const { random } = Math;',
    'export const m = globalThis.Math;',
    "import { randomInt as r } from 'node:crypto'; export const a = () => r(7);",
    "import * as c from 'node:crypto'; export const a = () => c['randomInt'](7);",
    "import { randomFillSync } from 'node:crypto';",
    'export const a = () => crypto.getRandomValues(new Uint32Array(1));',
  ];
  for (const mapp of ['grund/spelbord', 'tjanster/spelserver']) {
    const fil = `${mapp}/a.ts`;
    const egna = mapp === 'grund/spelbord' ? paket(mapp, ['grund/planbok', 'grund/slump']) : {};
    const svar = brott({ ...egna, [fil]: `${fel.join('\n')}\n` });
    assert.deepEqual(svar.platser, fel.map((_, i) => [3, fil, i + 1]), svar.text);
    for (const text of svar.text.split('\n')) assert.match(text, /^Egen slump\. .*slumpporten/);
    // Engångstal, id och vanlig matematik är inga utfall, och prov får slumpa.
    inga({
      ...egna,
      [fil]: "import { randomBytes, randomUUID } from 'node:crypto';\n// aldrig Math.random() eller randomInt\nexport const id = () => [randomUUID(), randomBytes(32), Math.floor(1.5), 'Math.random'];\n",
      [`${mapp}/a.test.ts`]: 'export const n = Math.random();\n',
    });
  }
});

test('regel 3: ingen utanför grund/slump och prov gör en slumpport förutsägbar', () => {
  const fel = [
    'export const port = { allowDeterministic: true };',
    "export const port = { 'allowDeterministic': true };",
    'export const a = (m: { createRng: () => void }) => m.createRng;',
  ];
  for (const fil of ['spel/blackjack/spelbord/a.ts', 'tjanster/spelserver/a.ts', 'grund/planbok/a.ts', 'ytor/webb/a.ts']) {
    const svar = brott({ [fil]: `${fel.join('\n')}\n` });
    assert.deepEqual(svar.platser, fel.map((_, i) => [3, fil, i + 1]), svar.text);
    assert.match(svar.text, /allowDeterministic hör till grund\/slump och prov/);
  }
  inga({
    'grund/slump/generator.ts': 'export const createRng = (val: { allowDeterministic?: true }) => val;\n',
    'tjanster/spelserver/a.test.ts': 'export const port = { allowDeterministic: true };\n',
    'prov/fixtur/slump.ts': 'export const port = { allowDeterministic: true };\n',
  });
});

test('regel 3: det som ren kod drar in ska också vara rent', () => {
  ettBrott({ 'spel/blackjack/karna/a.ts': "import { kasta } from '@scout/grund-slump/kalla';\nexport const a = kasta;\n" }, 3, 'grund/slump/kalla.ts', 1, /dras in av spel\/blackjack\/karna\/a\.ts/);
  inga({ 'spel/blackjack/karna/a.ts': "import type { kasta } from '@scout/grund-slump/kalla';\nexport type A = typeof kasta;\n" });
  inga({ 'spel/blackjack/karna/a.ts': "export * from '@scout/grund-slump/typ';\n", 'grund/slump/typ.ts': "import type { Hash } from 'node:crypto';\nexport type H = Hash;\n" });
});

test('regel 4: en tabell läses bara av ägaren och de som får, och skrivs bara av ägaren', () => {
  const fraga = (sql: string) => `import { fraga } from '@scout/grund-databas/pool';\nexport const a = () =>\n  fraga(${sql});\n`;
  const fil = 'grund/planbok/fel.ts';
  for (const sql of ["'select id from play.tables'", '`\nselect id\nfrom "play"."tables" where id = ${1}`', "'select 1 ' + ' join play.tables t on true'", '"select id\\nfrom PLAY.TABLES"']) {
    const svar = brott({ [fil]: fraga(sql) });
    assert.equal(svar.platser.length, 1, `${sql}\n${svar.text}`);
    assert.deepEqual(svar.platser[0], [4, fil, sql.startsWith('`') ? 5 : 3]);
    assert.match(svar.text, /grund\/planbok varken äger eller får läsa play\.tables/);
  }
  const lasare = paket('grund/publicering', ['grund/databas']);
  inga({ ...lasare, 'grund/publicering/lista.ts': fraga("'select id from play.tables for update of play.tables'") });
  for (const sql of ["'update play.tables set id = $1'", "'insert into play.tables (id) values ($1)'", "'delete from only play.tables'", "'truncate play.tables'"]) {
    ettBrott({ ...lasare, 'grund/publicering/lista.ts': fraga(sql) }, 4, 'grund/publicering/lista.ts', 3, /Bara grund\/spelbord skriver i play\.tables/);
  }
  const medLista = { ...INSTALLNING, tabeller: { ...INSTALLNING.tabeller, 'publish.lista': { agare: 'grund/publicering', lasare: [] } } };
  for (const sql of [
    "'copy play.tables (id) from stdin'", "'create unique index x on play.tables (id)'", "'create trigger x after insert or update on play.tables for each row execute function play.f()'",
    "`do $$ begin execute 'update play.tables set id = 1'; end $$`", "'lock table play.tables'", "'truncate publish.lista, play.tables'", "'update -- hej\\n play.tables set id = 1'", "'update /* hej */ play.tables set id = 1'", "'select id into play.tables from publish.lista'",
  ]) {
    ettBrott({ ...lasare, 'grund/publicering/lista.ts': fraga(sql) }, 4, 'grund/publicering/lista.ts', 3, /Bara grund\/spelbord skriver i play\.tables/, medLista);
  }
  inga({ ...lasare, 'grund/publicering/lista.ts': fraga("'copy play.tables to stdout'") });
  inga({ ...lasare, 'grund/publicering/lista.ts': fraga("'-- insert into play.tables\\nselect id from play.tables'") });
  ettBrott({ 'grund/planbok/fel.ts': fraga("`select '--', id from play.tables`") }, 4, 'grund/planbok/fel.ts', 3, /varken äger/);
  ettBrott({ 'grund/planbok/fel.sql': 'select 1;\nselect id from play.tables; -- play.players\n' }, 4, 'grund/planbok/fel.sql', 2, /varken äger/);
});

test('regel 4: ett tabellnamn skrivs ut med schema och har en ägare', () => {
  const fil = 'grund/planbok/fel.ts';
  for (const [sql, monster] of [
    ["'select id from play.rounds'", /play\.rounds saknar ägare/],
    ["'select id from players'", /players saknar schema/],
    ["'insert into rounds (id) values (1)'", /rounds saknar schema/],
    ['`select id from ${tabell}`', /sätts ihop/],
    ['`select id from play.${tabell}`', /sätts ihop/],
    ['`play.${tabell}`', /sätts ihop/],
    ["'play.' + tabell", /sätts ihop/],
    ["'delete from ' + tabell", /sätts ihop/],
    ["'select id from play' + '.tables'", /sätts ihop/],
    ["['select id from', ['play', 'tables'].join('.')].join(' ')", /sätts ihop/],
    ["'select id from play.players, play.rounds'", /play\.rounds saknar ägare/],
    ["'select id from play.players p, tables t'", /tables saknar schema/],
    ["'select id from tables as t, play.players p'", /tables saknar schema/],
    ["'delete from play.players using play.rounds r where true'", /play\.rounds saknar ägare/],
    ["'insert into play.rounds (id) values (1)'", /play\.rounds saknar ägare/],
  ] as const) ettBrott({ [fil]: `const tabell = 'x';\nexport const a = ${sql};\n` }, 4, fil, 2, monster);
  for (const sql of [
    'select p.id from play.players p where a is distinct from ${1} and b = play.hash(1)',
    'select id from play.hash(1)',
    'with players (id) as (select 1) select id from players',
    'insert into play.players (id) values (1) on conflict (id) do update set id = 2',
    '\n select id from play.players for update\n',
    'select id from play.players for no key update',
    'select id from "play"."players" as p, play.hash(1) h order by p.id, h',
  ]) inga({ [fil]: `export const a = \`${sql}\`;\n` });
  for (const schema of ['identity', 'play', 'publish', 'studio', 'ops']) {
    ettBrott({ [fil]: `export const a = 'select id from ${schema}.okand';\n` }, 4, fil, 1, new RegExp(`${schema}\\.okand saknar ägare`));
  }
  ettBrott({ 'grund/databas/schema/002-mer.sql': '\ncreate table play.rounds (id text);\n' }, 4, 'grund/databas/schema/002-mer.sql', 2, /play\.rounds saknar ägare/);
});

test('regel 4: SQL finns bara i grund, lagring.ts och prov', () => {
  for (const fil of ['spel/blackjack/spelbord/fel.ts', 'innehall/bord/kontroll.ts', 'ytor/webb/fel.ts', 'verktyg/fel.ts']) {
    for (const sql of ["'select now() from pg_class'", "'SELECT * FROM x'", '`\n  update x set a = 1`', "'insert into play.players values (1)'", "'select play.skapa($1)'", "'Select * from x'", "'alter table x add y int'", "'CREATE OR REPLACE FUNCTION play.a() returns int'", '`/* a */ select b from x`', "'grant select, insert on play.x to y'"]) {
      const svar = brott({ [fil]: `export const a =\n  ${sql};\n` });
      assert.ok(svar.platser.some(([regel, f, rad]) => regel === 4 && f === fil && rad === (sql.startsWith('`\n') ? 3 : 2)), `${fil} ${sql}\n${svar.text}`);
      assert.match(svar.text, /SQL får bara finnas i/);
    }
  }
  for (const sql of ['"select id from x"', "'update x set saldo = 1'", 'f"""\n  create table x (id int)"""']) {
    ettBrott({ 'tjanster/dealerworker/python/fel.py': `# it's\nSQL = ${sql}\n` }, 4, 'tjanster/dealerworker/python/fel.py', sql.startsWith('f') ? 3 : 2, /SQL får bara/);
  }
  inga({ 'tjanster/dealerworker/python/rigg.py': 'from os import path\n# insert into x\nselect = ["select", "from"]\n' });
  ettBrott({ 'tjanster/spelserver/fel.sql': 'select 1;\n' }, 4, 'tjanster/spelserver/fel.sql', 1, /SQL får bara/);
  // Vanlig text och namn med punkt är inte SQL.
  inga({ 'ytor/webb/text.ts': "export const t = ['Select a seat from the list', 'update', 'select', 'Join a table', 'https://studio.example/play.css', 'studio.css', `play.${1}`, 'studio.' + 'x', 'copy the text from the list'];\n" });
});

test('regel 7: en klientfil drar aldrig in servern, inte ens genom en mellanfil', () => {
  const klient = 'ytor/webb/app/fel.tsx';
  for (const start of ["'use client';", '"use client"', "/* x */ 'use strict';\n'use client';"]) {
    const rad = start.split('\n').length + 1;
    ettBrott({ [klient]: `${start}\nimport { saldo } from '@scout/grund-planbok/saldo';\nexport const a = saldo;\n` }, 7, klient, rad, /grund\/planbok\/saldo\.ts får aldrig nå webbläsaren/);
  }
  const mellan = 'ytor/webb/app/mellan.ts';
  for (const kod of ["export * from '@scout/spel-blackjack/karna/regler';", "export const a = () => import('@scout/spel-blackjack/spelbord/koordinator');", "import { type ge } from '@scout/spel-blackjack/karna/regler';", "import type from '@scout/spel-blackjack/karna/regler';", "import typen from '@scout/spel-blackjack/karna/regler';", "import 'node:fs';"]) {
    ettBrott({ [klient]: "'use client';\nexport * from './mellan';\n", [mellan]: `\n${kod}\n` }, 7, mellan, 2, /dras in av ytor\/webb\/app\/fel\.tsx/);
    inga({ [mellan]: `\n${kod}\n` });
  }
  const spelbord = { ...paket('grund/spelbord', ['grund/planbok', 'grund/slump']), 'grund/spelbord/port.ts': 'export const port = 1;\n' };
  const webb = paket('ytor/webb', ['spel/blackjack', 'spel/blackjack/klient', 'grund/planbok', 'grund/databas', 'grund/spelbord', 'next', 'pg']);
  for (const [mal, namn] of [['@scout/grund-databas/pool', /grund\/databas\/pool\.ts/], ['@scout/grund-spelbord/port', /grund\/spelbord\/port\.ts/], ['pg', /^pg får aldrig/]] as const) {
    ettBrott({ ...webb, ...spelbord, [klient]: `'use client';\nimport '${mal}';\n` }, 7, klient, 2, namn);
  }
  ettBrott({ 'spel/blackjack/klient/fel.ts': "import '@scout/spel-blackjack/karna/regler';\n" }, 9, 'spel/blackjack/klient/fel.ts', 1, /syskonet/, { ...INSTALLNING, aldrig_i_webblasaren: [] });
  const direkt = brott({ 'spel/blackjack/klient/fel.ts': "import '@scout/spel-blackjack/karna/regler';\n" });
  assert.deepEqual(direkt.platser, [[7, 'spel/blackjack/klient/fel.ts', 1], [9, 'spel/blackjack/klient/fel.ts', 1]]);
  ettBrott({ ...paket('visning/scen3d', ['innehall/bord', 'three']), 'visning/scen3d/rita.ts': "import { spara } from '@scout/innehall-bord/lagring';\nexport const rita = (..._x: unknown[]) => spara;\n" }, 7, 'visning/scen3d/rita.ts', 1, /innehall\/bord\/lagring\.ts/);
  ettBrott({ 'ytor/webb/instrumentation-client.ts': "import '@scout/grund-planbok/saldo';\n" }, 7, 'ytor/webb/instrumentation-client.ts', 1, /webbläsaren/);
  ettBrott({ 'innehall/bord/lagring.ts': "'use client';\nexport const spara = 1;\n" }, 7, 'innehall/bord/lagring.ts', 1, /är en klientfil/);
});

// Dockans räkning ligger i innehall/rigg. Filerna i visning/scen3d delas av studion, som får räkna, och spelaren, som aldrig får.
const RIGG: Filer = {
  ...paket('innehall/rigg'),
  'innehall/rigg/figur/modell.ts': 'export type Led = number;\nexport const stall = (n: Led) => n;\n',
  'innehall/rigg/baka.ts': 'export type Bakning = number;\nexport const baka = (n: Bakning) => n;\n',
  ...paket('visning/scen3d', ['innehall/bord', 'innehall/rigg', 'three']),
  ...paket('ytor/webb', ['spel/blackjack', 'spel/blackjack/klient', 'visning/scen3d', 'innehall/rigg', 'grund/planbok', 'next']),
  ...paket('ytor/studio', ['visning/scen3d', 'innehall/rigg']),
};
const DELAD = 'visning/scen3d/docka.ts';

test('regel 7: spelarens sidor når aldrig figurmodellen eller bakningen, inte ens genom en delad fil', () => {
  for (const [mal, namn] of [['figur/modell', 'stall'], ['baka', 'baka']] as const) {
    const [paketet, vag] = ['@scout/innehall-rigg', `innehall/rigg/${mal}.ts`];
    for (const [mapp, start, sida] of [
      ['spel/*/klient', 'spel/blackjack/klient/docka.ts', "export * from '@scout/visning-scen3d/docka';\n"],
      ['ytor/webb', 'ytor/webb/app/docka.tsx', "'use client';\nexport * from '@scout/visning-scen3d/docka';\n"],
      // En sida på servern som visar en klientfil. Kedjan börjar då utanför ytor/webb om bara 'use client' följs.
      ['ytor/webb', 'ytor/webb/app/docka/page.tsx', "import { las } from '@scout/visning-scen3d/docka';\nexport default () => <p>{String(las)}</p>;\n"],
    ] as const) {
      const klient = { ...RIGG, [start]: sida };
      const fel = new RegExp(`^${vag} får aldrig nå ${mapp.replace('*', '\\*')}\\. Filen dras in av ${start}\\.$`);
      for (const las of [`import { ${namn} } from '${paketet}/${mal}';\nexport const las = ${namn};`, `export const las = () => import('${paketet}/${mal}');`]) {
        ettBrott({ ...klient, [DELAD]: `'use client';\n${las}\n` }, 7, DELAD, 2, fel);
      }
      inga({ ...klient, [DELAD]: `'use client';\nimport type * as rakning from '${paketet}/${mal}';\nexport const las = 1 as unknown as typeof rakning;\n` });
    }
    // En Worker i riggen, med adressen i en mall. Next tar med filen i det som skickas till spelaren.
    const arbetare = 'innehall/rigg/starta.ts';
    ettBrott({
      ...RIGG, [arbetare]: `export const las = () => new Worker(new URL(\`./${mal}.ts\`, import.meta.url));\n`,
      'ytor/webb/app/docka.tsx': `'use client';\nexport * from '${paketet}/starta';\n`,
    }, 7, arbetare, 1, new RegExp(`^${vag} får aldrig nå ytor/webb\\. Filen dras in av ytor/webb/app/docka\\.tsx\\.$`));
    // Utan mellanfil, också i en fil som bara servern kör.
    ettBrott({ ...RIGG, 'ytor/webb/app/rakna.ts': `import '${paketet}/${mal}';\n` }, 7, 'ytor/webb/app/rakna.ts', 1, /^innehall\/rigg\/\S+ får aldrig nå ytor\/webb\.$/);
    inga({ ...RIGG, 'ytor/webb/app/rakna.test.ts': `import '${paketet}/${mal}';\n` });
  }
  // Fältet gäller också paket som inte ligger i repot.
  const medThree: Installning = { ...INSTALLNING, nar_aldrig: { 'ytor/webb': ['three'] } };
  ettBrott({}, 7, 'visning/scen3d/rita.ts', 2, /^three får aldrig nå ytor\/webb\. Filen dras in av ytor\/webb\/app\/page\.tsx\.$/, medThree);
});

test('regel 7: studion får räkna dockan, och varje sida hos spelaren som når samma fil fälls för sig', () => {
  const kod = "export * from '@scout/visning-scen3d/docka';\n";
  const studion: Filer = { ...RIGG, [DELAD]: "export { stall } from '@scout/innehall-rigg/figur/modell';\n", 'ytor/studio/app/docka.tsx': `'use client';\n${kod}` };
  const [webb, klient] = ['ytor/webb/app/docka.tsx', 'spel/blackjack/klient/docka.ts'];
  const fel = (mapp: string, start: string): string => `innehall/rigg/figur/modell.ts får aldrig nå ${mapp}. Filen dras in av ${start}.`;
  for (const baklanges of [false, true]) {
    for (const [sidor, vantade] of [
      [{}, []],
      [{ [webb]: `'use client';\n${kod}` }, [fel('ytor/webb', webb)]],
      [{ [klient]: kod }, [fel('spel/*/klient', klient)]],
      [{ [webb]: `'use client';\n${kod}`, [klient]: kod }, [fel('spel/*/klient', klient), fel('ytor/webb', webb)]],
    ] as [Filer, string[]][]) {
      const svar = brott({ ...studion, ...sidor }, INSTALLNING, baklanges);
      assert.deepEqual(svar.platser, vantade.map(() => [7, DELAD, 1]), svar.text);
      assert.deepEqual(svar.text.split('\n').filter(Boolean).sort(), vantade);
    }
  }
});

test('regel 7: verktyget som gör dockans fil lätt, och sharp, når aldrig webbläsaren', () => {
  const trad: Filer = {
    ...paket('innehall/dockor', ['sharp']),
    'innehall/dockor/latt.ts': "import sharp from 'sharp';\nexport type Matt = number;\nexport const latta = sharp;\n",
    ...paket('visning/scen3d', ['innehall/bord', 'innehall/dockor', 'sharp', 'three']),
    ...paket('ytor/studio', ['visning/scen3d', 'innehall/dockor', 'sharp']),
  };
  // Studions klient får räkna dockan, men inte göra om filen: det gör ett jobb på servern.
  const klient = 'ytor/studio/app/docka.tsx';
  for (const [mal, vag] of [['@scout/innehall-dockor/latt', 'innehall/dockor/latt.ts'], ['sharp', 'sharp']] as const) {
    const fel = new RegExp(`^${vag} får aldrig nå webbläsaren`, 'm');
    const direkt = brott({ ...trad, [klient]: `'use client';\nimport '${mal}';\n` });
    assert.ok(direkt.platser.some(([regel, fil, rad]) => regel === 7 && fil === klient && rad === 2), direkt.text);
    assert.match(direkt.text, fel);
    const delad = brott({ ...trad, [DELAD]: `import '${mal}';\nexport const las = 1;\n`, [klient]: "'use client';\nexport * from '@scout/visning-scen3d/docka';\n" });
    assert.ok(delad.platser.some(([regel, fil, rad]) => regel === 7 && fil === DELAD && rad === 1), delad.text);
    assert.match(delad.text, fel);
    // Samma fil på servern går bra.
    inga({ ...trad, [klient]: `import '${mal}';\n` });
  }
  inga({ ...trad, [klient]: "'use client';\nimport type { Matt } from '@scout/innehall-dockor/latt';\nexport const matt: Matt = 1;\n" });
});

test('regel 8: spelservern når varken visning eller innehall, inte ens för en typ', () => {
  const server = paket('tjanster/spelserver', ['spel/blackjack', 'grund/planbok', 'visning/scen3d']);
  const direkt = brott({ ...server, 'tjanster/spelserver/fel.ts': "\nimport { rita } from '@scout/visning-scen3d/rita';\nexport const a = rita;\n" });
  assert.deepEqual(direkt.platser, [[1, 'tjanster/spelserver/fel.ts', 2], [8, 'tjanster/spelserver/fel.ts', 2], [1, 'tjanster/spelserver/package.json', 9]], direkt.text);
  const spel = paket('spel/blackjack', ['grund/slump', 'grund/planbok', 'innehall/bord'], { devDependencies: { '@scout/prov-fixtur': '*', '@scout/spel-blackjack-klient': '*' } });
  const mellan = 'spel/blackjack/spelbord/mellan.ts';
  const filer = { ...spel, [mellan]: "import type { MATT } from '@scout/innehall-bord/matt';\nexport type Matt = typeof MATT;\n" };
  inga(filer);
  ettBrott({ ...filer, 'tjanster/spelserver/a.ts': "export type { Matt } from '@scout/spel-blackjack/spelbord/mellan';\n" }, 8, mellan, 1, /dras in av tjanster\/spelserver\/a\.ts/);
});

// Kedjan i regel 8 är också listan som verktyg/avbild.test.ts jämför med Dockerfilen.
const SERVERNS_KEDJA = [
  'grund/databas/pool.ts', 'grund/planbok/saldo.ts', 'grund/slump/kvitto.ts', 'spel/blackjack/karna/regler.ts', 'spel/blackjack/kontrakt/lage.ts',
  'spel/blackjack/spelbord/koordinator.ts', 'tjanster/spelserver/start.ts',
];

test('spelservernNar: serverns egna filer och allt de drar in, också för en typ, men inga prov och inget annat', () => {
  // saldo.ts och lage.ts nås bara genom import type. Klienten, visningen, innehållet, sidorna och slumpens källa nås inte.
  for (const baklanges of [false, true]) assert.deepEqual(iTrad({}, (rot, ordning) => spelservernNar(rot, INSTALLNING, ordning), baklanges), SERVERNS_KEDJA);
  const med = iTrad({
    'tjanster/spelserver/kanal/tjanst.ts': "import { kasta } from '@scout/grund-slump/kalla';\nimport './lokal.ts';\nexport const a = kasta;\n",
    'tjanster/spelserver/kanal/lokal.ts': 'export {};\n',
    'tjanster/spelserver/oanvand.ts': 'export {};\n',
    // Ett prov är ingen start, och det ett prov drar in följer inte med.
    'tjanster/spelserver/prov/starta.ts': "import '@scout/prov-fixtur/scen';\nimport '../bara-i-prov.ts';\n",
    'tjanster/spelserver/kanal/tjanst.test.ts': "import '@scout/prov-fixtur/scen';\n",
    'spel/blackjack/spelbord/oanvand.ts': 'export {};\n',
  }, (rot, ordning) => spelservernNar(rot, INSTALLNING, ordning));
  const nya = ['grund/slump/kalla.ts', 'tjanster/spelserver/kanal/lokal.ts', 'tjanster/spelserver/kanal/tjanst.ts', 'tjanster/spelserver/oanvand.ts'];
  assert.deepEqual(med, [...SERVERNS_KEDJA, ...nya].sort());
});

test('spelservernNar: kedjan stannar vid det som regel 8 förbjuder', () => {
  const filer = {
    ...paket('tjanster/spelserver', ['spel/blackjack', 'grund/planbok', 'visning/scen3d']),
    'tjanster/spelserver/fel.ts': "import { rita } from '@scout/visning-scen3d/rita';\nexport const a = rita;\n",
  };
  assert.ok(brott(filer).platser.some(([regel]) => regel === 8));
  // Varken visningen eller innehållet den drar in står i listan. Brottet fälls av regel 8, inte av en tyst kopia till avbilden.
  assert.deepEqual(iTrad(filer, (rot, ordning) => spelservernNar(rot, INSTALLNING, ordning)), [...SERVERNS_KEDJA, 'tjanster/spelserver/fel.ts'].sort());
});

test('spelservernNar: i repot når spelservern sin start, kärnan och pengarna, men inget prov och inget ur visning, innehall eller ytor', () => {
  const nar = spelservernNar(ROT, RIKTIG);
  for (const fil of ['tjanster/spelserver/start.ts', 'tjanster/spelserver/rutter.ts', 'grund/planbok/index.ts', 'grund/databas/pool.ts', 'grund/slump/kalla.ts']) {
    assert.ok(nar.includes(fil), fil);
  }
  assert.ok(nar.some((fil) => fil.startsWith('spel/blackjack/karna/')) && nar.some((fil) => fil.startsWith('spel/blackjack/spelbord/')));
  assert.deepEqual(nar.filter((fil) => /^(?:visning|innehall|ytor|prov|verktyg|nystart)\/|\/prov\/|\/klient\/|\.test\.ts$/.test(fil)), []);
  assert.deepEqual(nar, nar.toSorted());
  assert.equal(new Set(nar).size, nar.length);
});

test('regel 9: syskon läser inte varandra utan en rad i granser.json', () => {
  const svar = brott({
    ...paket('innehall/bakgrunder', ['innehall/bord']),
    'innehall/bakgrunder/format.ts': "import { MATT } from '@scout/innehall-bord/matt';\nexport const A = MATT;\n",
  });
  assert.deepEqual(svar.platser, [[9, 'innehall/bakgrunder/format.ts', 1], [9, 'innehall/bakgrunder/package.json', 7]]);
  ettBrott({ 'spel/blackjack/karna/a.ts': "export * from '../spelbord/tom.ts';\n", 'spel/blackjack/spelbord/tom.ts': 'export {};\n' }, 9, 'spel/blackjack/karna/a.ts', 1, /spel\/blackjack\/karna läser syskonet spel\/blackjack\/spelbord/);
  ettBrott({ 'spel/blackjack/kontrakt/a.ts': "export * from '../karna/tom.ts';\n", 'spel/blackjack/karna/tom.ts': 'export {};\n' }, 9, 'spel/blackjack/kontrakt/a.ts', 1, /spel\/blackjack\/kontrakt läser syskonet spel\/blackjack\/karna/);
  for (const [fran, till] of [['innehall/rigg', 'innehall/dockor'], ['innehall/rorelser', 'innehall/rigg'], ['innehall/rorelser', 'innehall/dockor'], ['grund/slump', 'grund/planbok'], ['grund/slump', 'grund/konton']] as const) {
    const par = brott({ ...paket(till), [`${till}/tom.ts`]: 'export {};\n', ...paket(fran, [till]), [`${fran}/a.ts`]: `import '@scout/${till.replace('/', '-')}/tom';\n` });
    assert.ok(par.platser.some(([regel, fil]) => regel === 9 && fil === `${fran}/a.ts`), `${fran} ${till}\n${par.text}`);
    assert.ok(par.platser.some(([regel, fil]) => regel === 9 && fil === `${fran}/package.json`), `${fran} ${till}\n${par.text}`);
  }
  // Stjärnan i en rad är samma speltyp på båda sidor.
  const roulette = brott({ ...paket('spel/roulette', ['spel/blackjack']), 'spel/roulette/spelbord/a.ts': "import '@scout/spel-blackjack/kontrakt/lage';\n" });
  assert.deepEqual(roulette.platser, [[9, 'spel/roulette/package.json', 7], [9, 'spel/roulette/spelbord/a.ts', 1]]);
});

test('regel 9: ett innehållsslag läser bara slagen före sig i ordningen', () => {
  const ordning = [
    ['innehall/bord', 'innehall/bakgrunder', 'innehall/personer'],
    ['innehall/rorelser'],
    ['innehall/rigg'],
    ['innehall/dockor', 'innehall/rorelsescheman'],
    ['innehall/filmklipp'],
    ['innehall/scener'],
  ];
  const slag = ordning.flat();
  const steg = (mapp: string): number => ordning.findIndex((plats) => plats.includes(mapp));
  const par = slag.flatMap((fran) => slag.filter((till) => till !== fran).map((till) => ({ fran, till, fil: `${fran}/laser-${till.split('/')[1]}.ts` })));
  const nekade = par.filter(({ fran, till }) => steg(till) >= steg(fran));
  assert.deepEqual([par.length, nekade.length], [72, 40]);
  const svar = brott(Object.assign(
    {},
    ...slag.map((mapp) => ({ ...paket(mapp, ['grund/databas', ...slag.filter((annat) => annat !== mapp)]), [`${mapp}/dorr.ts`]: 'export const dorr = 1;\n' })),
    ...par.map(({ till, fil }) => ({ [fil]: `export * from '@scout/${till.replace('/', '-')}/dorr';\n` })),
  ) as Filer);
  assert.deepEqual(svar.platser.filter(([, fil]) => fil.endsWith('.ts')), nekade.map(({ fil }) => [9, fil, 1]).sort((a, b) => String(a[1]).localeCompare(String(b[1]))), svar.text);
  // Beroendena i package.json får samma svar som importerna.
  assert.equal(svar.platser.filter(([regel, fil]) => regel === 9 && fil.endsWith('/package.json')).length, nekade.length);
  assert.equal(svar.platser.length, 2 * nekade.length);
});

// Flera PR:er stryker var sin rad i vantar. Git slår ihop dem bara om varje del har en egen textrad.
test('vantar i granser.json har en del per textrad, i ordning och utan dubbletter', () => {
  const lista = (delar: string[]): string => (delar.length ? `[\n${delar.map((del) => `    "${del}"`).join(',\n')}\n  ]` : '[]');
  const prova = (text: string): void => {
    const vantar = /^ {2}"vantar": (\[[^\]]*\])/m.exec(text)?.[1] ?? 'saknas';
    assert.equal(vantar, lista([...new Set(JSON.parse(vantar) as string[])].sort()));
  };
  const med = (vantar: string): string => `{\n  "form": {},\n  "vantar": ${vantar},\n  "sql": []\n}\n`;
  prova(RADER);
  prova(med('[]'));
  prova(med(lista(['a/b', 'a/c'])));
  for (const fel of ['["a/b", "a/c"]', '[\n    "a/b", "a/c"\n  ]', lista(['a/c', 'a/b']), lista(['a/b', 'a/b'])]) assert.throws(() => prova(med(fel)), assert.AssertionError, fel);
});

test('ett felstavat fält i granser.json stoppar kontrollen', () => {
  assert.throws(() => brott({}, { ...INSTALLNING, mappar: { 'ytor/*': { lasar: [] } as object } }), /okända fältet lasar/);
});

test('som kommando: skriver ut brotten och slutar med kod 1', () => {
  const rot = mkdtempSync(join(tmpdir(), 'granser-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: rot });
    mkdirSync(join(rot, 'grund/slump'), { recursive: true });
    writeFileSync(join(rot, 'granser.json'), JSON.stringify(RIKTIG));
    writeFileSync(join(rot, 'grund/slump/package.json'), '{ "name": "@scout/grund-slump" }');
    const kor = () => spawnSync(process.execPath, [join(import.meta.dirname, 'granser.ts'), rot], { encoding: 'utf8' });
    assert.equal(kor().status, 0);
    writeFileSync(join(rot, 'grund/slump/a.ts'), "import 'zod';\n");
    const svar = kor();
    assert.equal(svar.status, 1);
    assert.match(svar.stderr, /^grund\/slump\/a\.ts:1: regel 2: Paketet zod/);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});
