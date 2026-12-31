// Dockerfilen och .dockerignore mot det spelservern når, utan docker. Avbilden själv byggs och startas av jobbet
// spelserver i CI, med node verktyg/avbild.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DOCKERFIL, IGNORERAS, ignoreras, kopieradeMappar, lasDockerfil, lasIgnorering, paketMed, provaDockerfil, provaFiler, provaIgnorering, SPELSERVERN,
  vantadDockerfil, vantadeFiler,
} from './avbild.ts';
import { type Installning, spelservernNar } from './granser.ts';
import { repotsFiler } from './repo.ts';

// Körs proven från en Git-hook pekar GIT_DIR på det riktiga repot.
for (const namn of Object.keys(process.env)) if (namn.startsWith('GIT_')) delete process.env[namn];

const ROT = join(import.meta.dirname, '..');
const las = (fil: string): string => readFileSync(join(ROT, fil), 'utf8');
type Paket = { name: string; engines?: { node: string }; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> };
const lasPaket = (mapp: string): Paket => JSON.parse(las(join(mapp, 'package.json'))) as Paket;

const REPOFILER = repotsFiler(ROT).map(({ sokvag }) => sokvag);
const FINNS = new Set(REPOFILER);
const NAR = spelservernNar(ROT, JSON.parse(las('granser.json')) as Installning);
const PAKET = paketMed(NAR, (fil) => FINNS.has(fil));
const NODE = lasPaket('.').engines!.node;
const DOCKERFILEN = las(DOCKERFIL);
const IGNORERINGEN = las('.dockerignore');

/** Dockerfilen med en rad bytt, struken (till tom text) eller tillagd efter sig. */
const andrad = (rad: string, till: string): string => {
  assert.equal(DOCKERFILEN.split('\n').filter((r) => r === rad).length, 1, rad);
  return DOCKERFILEN.split('\n').flatMap((r) => (r === rad ? (till === '' ? [] : till.split('\n')) : [r])).join('\n');
};
const fel = (text: string): string[] => provaDockerfil(text, { node: NODE, paket: PAKET });

test('Dockerfilen är rad för rad den som spelservern behöver', () => {
  assert.deepEqual(fel(DOCKERFILEN), []);
  // Kedjan är inte tom, och den har servern själv, kärnan och pengarna.
  assert.ok(NAR.length > 100);
  for (const mapp of [SPELSERVERN, 'spel/blackjack', 'grund/planbok', 'grund/databas']) assert.ok(PAKET.includes(mapp), mapp);
});

test('Dockerfilen kopierar in varje paket som spelservern når, och inget annat', () => {
  assert.deepEqual(kopieradeMappar(DOCKERFILEN), PAKET);
  for (const mapp of PAKET) {
    assert.deepEqual(fel(andrad(`COPY ${mapp} ${mapp}`, '')), [`${DOCKERFIL}: raden saknas: COPY ${mapp} ${mapp} Spelservern når ${mapp}, så utan raden saknas mappen i avbilden.`]);
    assert.match(fel(andrad(`COPY ${mapp}/package.json ${mapp}/`, '')).join('\n'), new RegExp(`^${DOCKERFIL}: raden saknas: COPY ${mapp}/package\\.json`));
  }
  const sist = `COPY ${SPELSERVERN} ${SPELSERVERN}`;
  for (const mapp of ['innehall/bord', 'visning/scen3d', 'ytor/webb', 'grund/filer', 'prov/fixtur', 'spel/blackjack/klient', '.']) {
    assert.deepEqual(fel(andrad(sist, `${sist}\nCOPY ${mapp} ${mapp}`)), [`${DOCKERFIL}: raden hör inte dit: COPY ${mapp} ${mapp} Spelservern når inte ${mapp}. Stryk raden.`]);
  }
  assert.match(fel(andrad(sist, `${sist}\nCOPY --from=bygge /app/dist dist`)).join('\n'), /raden hör inte dit: COPY --from=bygge/);
});

// Kedjan följer importerna, och npm ci följer package.json. Skiljer de sig saknas en mapp som npm ska länka, eller så
// installeras något som aldrig läses.
test('paketen som spelservern når är precis de som dess package.json drar in', () => {
  const perNamn = new Map(REPOFILER.filter((fil) => /(?:^|\/)package\.json$/.test(fil) && fil !== 'package.json').map((fil) => {
    const mapp = fil.slice(0, -'/package.json'.length);
    return [lasPaket(mapp).name, mapp] as const;
  }));
  const dragna = new Set([SPELSERVERN]);
  for (const mapp of dragna) {
    const { dependencies = {}, optionalDependencies = {} } = lasPaket(mapp);
    for (const namn of Object.keys({ ...dependencies, ...optionalDependencies })) if (perNamn.has(namn)) dragna.add(perNamn.get(namn)!);
  }
  assert.deepEqual([...dragna].sort(), PAKET);
});

test('Dockerfilen har samma Node som engines, låst med summa', () => {
  assert.match(NODE, /^\d+\.\d+\.\d+$/);
  const fran = DOCKERFILEN.split('\n').find((rad) => rad.startsWith('FROM ')) ?? '';
  assert.match(fran, new RegExp(`^FROM node:${NODE.replaceAll('.', '\\.')}-bookworm-slim@sha256:[\\da-f]{64}$`));
  assert.equal(DOCKERFILEN.match(/^FROM /gm)?.length, 1);
  const annan = fel(andrad(fran, fran.replace(NODE, '24.0.0')));
  assert.deepEqual(annan.map((rad) => rad.split(': ')[1]), ['raden saknas', 'raden hör inte dit']);
  // Utan summan kan taggen peka på en annan avbild i morgon.
  assert.equal(fel(andrad(fran, fran.split('@')[0]!)).length, 2);
  assert.equal(fel(andrad(fran, `FROM node:${NODE}-bookworm-slim@sha256:kort`)).length, 2);
  assert.equal(fel(andrad(fran, `FROM node:${NODE}@sha256:${'a'.repeat(64)}`)).length, 2);
});

test('processen kör som node, aldrig som root', () => {
  for (const till of ['', 'USER root', 'USER 0', 'USER node:root', 'user node']) {
    assert.ok(fel(andrad('USER node', till)).includes(`${DOCKERFIL}: raden saknas: USER node`), till);
  }
  // En rad till efteråt byter tillbaka.
  assert.match(fel(`${DOCKERFILEN}USER root\n`).join('\n'), /raden hör inte dit: USER root/);
  assert.match(fel(`${DOCKERFILEN}USER node\n`).join('\n'), /fel ordning eller flera gånger/);
});

test('installationen är npm ci ur låsfilen för spelserverns arbetsyta, utan utvecklingsberoenden och utan skript', () => {
  const kor = lasDockerfil(DOCKERFILEN).filter((rad) => rad.startsWith('RUN '));
  assert.equal(kor.length, 1);
  assert.equal(lasPaket(SPELSERVERN).name, '@scout/tjanster-spelserver');
  for (const del of ['npm ci', '--workspace=@scout/tjanster-spelserver', '--omit=dev', '--ignore-scripts']) assert.ok(kor[0]!.includes(` ${del} `), del);
  for (const till of ['RUN npm install', `${kor[0]!.replace(' --ignore-scripts', '')}`, `${kor[0]}\nRUN apt-get update && apt-get install -y ffmpeg`]) {
    assert.notDeepEqual(fel(andrad(kor[0]!, till)), [], till);
  }
  // Låsfilen kopieras in före installationen, och koden efter den: annars installeras om vid varje ändrad rad.
  const rader = lasDockerfil(DOCKERFILEN);
  assert.ok(rader.indexOf('COPY package.json package-lock.json ./') < rader.indexOf(kor[0]!));
  assert.ok(rader.indexOf(kor[0]!) < rader.indexOf(`COPY ${PAKET[0]} ${PAKET[0]}`));
});

test('starten är den som LAS-MIG.md säger, och bara commiten är ett byggargument', () => {
  const rader = lasDockerfil(DOCKERFILEN);
  assert.deepEqual(rader.slice(-2), [`WORKDIR /app/${SPELSERVERN}`, 'CMD ["node", "start.ts"]']);
  assert.match(las(join(SPELSERVERN, 'LAS-MIG.md')), /\| `node start\.ts` \| Hela starten/);
  // Render ger varje miljövariabel som byggargument. En ARG till skulle kunna baka in en hemlighet i avbilden.
  assert.deepEqual(rader.filter((rad) => /^(?:ARG|ENV) /.test(rad)), ['ARG SPELSERVER_COMMIT=""', 'ENV NODE_ENV=production SPELSERVER_COMMIT=$SPELSERVER_COMMIT']);
  assert.match(las(join(SPELSERVERN, 'miljo.ts')), /las\(miljo, 'SPELSERVER_COMMIT', COMMIT\) \?\? las\(miljo, 'RENDER_GIT_COMMIT', COMMIT\)/, 'miljo.ts läser commiten på ett annat sätt');
  for (const till of ['ENTRYPOINT ["node", "start.ts"]', 'CMD node start.ts', 'CMD ["node", "start.ts", "--prova"]']) {
    assert.notDeepEqual(fel(andrad('CMD ["node", "start.ts"]', till)), [], till);
  }
  assert.match(fel(andrad('USER node', 'ARG INGRESS_HEMLIGHET\nUSER node')).join('\n'), /raden hör inte dit: ARG INGRESS_HEMLIGHET/);
});

test('en Dockerfil i en annan form fälls', () => {
  const vantad = vantadDockerfil({ node: NODE, paket: PAKET });
  assert.deepEqual(fel(vantad.join('\n').replace('<summa>', 'b'.repeat(64))), []);
  assert.match(fel(vantad.toReversed().join('\n')).join('\n'), /fel ordning/);
  assert.notDeepEqual(fel(DOCKERFILEN.replace('WORKDIR /app\n', 'WORKDIR /app\nADD https://example.test/fil /app/\n')), []);
  assert.notDeepEqual(fel(DOCKERFILEN.replaceAll('COPY ', 'copy ')), []);
  assert.notDeepEqual(fel(DOCKERFILEN.replace(`COPY ${PAKET[0]} ${PAKET[0]}\n`, `COPY ${PAKET[0]} \\\n  ${PAKET[0]}\n`)), []);
});

test('.dockerignore har varje rad i listan och tar bort prov, nycklar och lagren som spelservern inte når', () => {
  const val = { nar: NAR, repofiler: REPOFILER };
  assert.deepEqual(provaIgnorering(IGNORERINGEN, val), []);
  for (const rad of IGNORERAS) {
    const utan = IGNORERINGEN.split('\n').filter((r) => r !== rad).join('\n');
    assert.deepEqual(provaIgnorering(utan, val), [`.dockerignore: raden ${rad} saknas.`]);
  }
  for (const rad of ['.env*', '**/prov', 'ytor', 'visning', 'innehall', 'nystart', '.git', '**/node_modules']) assert.ok(IGNORERAS.includes(rad) || IGNORERAS.includes(`**/${rad}`), rad);
  // Listan räcker inte: raderna ska också träffa. Utan dem ligger proven och klienten kvar i mapparna som kopieras in.
  const rader = lasIgnorering(IGNORERINGEN);
  const prov = REPOFILER.filter((fil) => PAKET.some((mapp) => fil.startsWith(`${mapp}/`)) && /\/prov\/|\.test\.ts$|\/klient\//.test(fil));
  assert.ok(prov.length > 100);
  for (const fil of prov) assert.ok(ignoreras(rader, fil), fil);
  for (const fil of ['ytor/webb/package.json', 'innehall/bord/format.ts', 'nystart/PROTOKOLL.md', 'verktyg/avbild.ts', 'prov/databas/kluster.ts', '.github/workflows/ci.yml']) {
    assert.ok(FINNS.has(fil) && ignoreras(rader, fil), fil);
  }
  for (const fil of ['.env', '.env.local', `${SPELSERVERN}/.env.production`, 'grund/databas/prod.env', `${SPELSERVERN}/kanal/server.key`, 'node_modules/pg/package.json', `${SPELSERVERN}/node_modules/ws/index.js`, '.git/config']) {
    assert.ok(ignoreras(rader, fil), fil);
  }
});

test('.dockerignore tar aldrig bort något som spelservern når, och en rad som inte går att pröva fälls', () => {
  const val = { nar: NAR, repofiler: REPOFILER };
  const rader = lasIgnorering(IGNORERINGEN);
  for (const fil of [...NAR, ...PAKET.map((mapp) => `${mapp}/package.json`), 'package.json', 'package-lock.json']) assert.equal(ignoreras(rader, fil), false, fil);
  // karnsumma.ts läser varje källfil i kärnans mappar, också dem som ingen importerar.
  const karnan = /KARNMAPPAR: readonly string\[\] = \[([^\]]+)\]/.exec(las(join(SPELSERVERN, 'karnsumma.ts')))?.[1]?.match(/[\w/]+/g) ?? [];
  assert.ok(karnan.length >= 8);
  for (const mapp of karnan) assert.ok(PAKET.some((paket) => mapp === paket || mapp.startsWith(`${paket}/`)), `${mapp} kopieras inte in`);
  const kallor = REPOFILER.filter((fil) => karnan.some((mapp) => fil.startsWith(`${mapp}/`)) && fil.endsWith('.ts') && !fil.endsWith('.test.ts') && !/\/prov\//.test(fil));
  assert.ok(kallor.length > 50);
  for (const fil of kallor) assert.equal(ignoreras(rader, fil), false, fil);

  assert.match(provaIgnorering(`${IGNORERINGEN}grund/spelbord\n`, val).join('\n'), /spelservern når grund\/spelbord\/index\.ts, men en rad tar bort filen/);
  assert.match(provaIgnorering(`${IGNORERINGEN}**/*.ts\n`, val).join('\n'), /spelservern når tjanster\/spelserver\/start\.ts/);
  for (const rad of ['!grund/databas/prov', '**/[a-z]*.pem', 'grund\\databas']) {
    assert.deepEqual(provaIgnorering(`${IGNORERINGEN}${rad}\n`, val), [`.dockerignore: raden ${rad} går inte att pröva. Skriv den utan !, [ och \\.`]);
  }
});

test('mönstren i .dockerignore läses som Docker läser dem', () => {
  const fall: [string, string, boolean][] = [
    ['**/prov', 'prov/databas/kor.ts', true],
    ['**/prov', 'grund/databas/prov/pool.test.ts', true],
    ['**/prov', 'grund/databas/provning.ts', false],
    ['**/prov', 'grund/provet/a.ts', false],
    ['**/.env*', '.env', true],
    ['**/.env*', 'a/b/.env.local', true],
    ['**/.env*', 'a/miljo.env', false],
    ['.env*', 'a/.env', false],
    ['**/*.test.ts', 'a/b.test.ts', true],
    ['**/*.test.ts', 'b.test.tsx', false],
    ['spel/*/klient', 'spel/blackjack/klient/index.ts', true],
    ['spel/*/klient', 'spel/blackjack/kontrakt/klient.ts', false],
    ['spel/*/klient', 'spel/a/b/klient/index.ts', false],
    ['ytor', 'ytor/webb/app/page.tsx', true],
    ['ytor', 'grund/ytor/a.ts', false],
    ['ytor', 'ytorna/a.ts', false],
    ['/ytor/', 'ytor/a.ts', true],
    ['a/**', 'a/b/c.ts', true],
    ['a/**/c.ts', 'a/c.ts', true],
    ['a?c', 'abc', true],
    ['a?c', 'a/c', false],
    ['a.c', 'abc', false],
  ];
  for (const [rad, sokvag, vantat] of fall) assert.equal(ignoreras([rad], sokvag), vantat, `${rad} ${sokvag}`);
  assert.deepEqual(lasIgnorering('# kommentar\n\n  ytor  \r\n**/prov\n'), ['ytor', '**/prov']);
});

test('avbildens fillista: det som kopieras in ur repot, det npm installerar, och inget annat', () => {
  const rader = lasIgnorering(IGNORERINGEN);
  const vantade = vantadeFiler(REPOFILER, PAKET, rader);
  assert.ok(vantade.includes('package.json') && vantade.includes('package-lock.json') && vantade.includes(`${SPELSERVERN}/start.ts`));
  for (const fil of NAR) assert.ok(vantade.includes(fil), fil);
  assert.deepEqual(vantade.filter((fil) => /(?:^|\/)(?:prov|klient|node_modules)\/|\.test\.ts$|^(?:ytor|visning|innehall|nystart|verktyg)\//.test(fil)), []);

  const npm = ['node_modules/.package-lock.json', 'node_modules/pg/package.json', 'node_modules/pg-protocol/dist/parser.test.js', 'node_modules/ws/index.js'];
  const hel = [...vantade, ...npm];
  assert.deepEqual(provaFiler(hel, vantade, ['typescript']), []);
  const med = (fil: string): string => provaFiler([...hel, fil], vantade, ['typescript', '@embedded-postgres/linux-x64']).join('\n');
  for (const [fil, monster] of [
    [`${SPELSERVERN}/prov/starta.ts`, /är ett prov/],
    ['grund/planbok/saldo.test.ts', /är ett prov/],
    ['grund/konton/fixtur.ts', /är en fixtur/],
    ['spel/blackjack/klient/index.ts', /hör till speltypens klient/],
    ['ytor/webb/package.json', /ligger i en mapp som spelservern aldrig når/],
    ['innehall/bord/matt.ts', /ligger i en mapp som spelservern aldrig når/],
    ['prov/fixtur/index.ts', /ligger i en mapp som spelservern aldrig når/],
    ['.git/config', /ligger i en mapp som spelservern aldrig når/],
    [`${SPELSERVERN}/.env`, /kan ha hemligheter/],
    ['.env.production', /kan ha hemligheter/],
    ['node_modules/pg/nyckel.pem', /kan ha hemligheter/],
    ['grund/konton/logga.png', /är media/],
    ['node_modules/ws/film.mp4', /är media/],
    ['node_modules/typescript/lib/tsc.js', /node_modules\/typescript är installerat/],
    ['node_modules/@embedded-postgres/linux-x64/package.json', /hör bara till utvecklingen/],
    ['grund/filer/index.ts', /ligger i avbilden men kopieras inte in av Dockerfilen/],
    ['granser.json', /ligger i avbilden men kopieras inte in av Dockerfilen/],
  ] as const) {
    assert.match(med(fil), monster, fil);
    assert.equal(med(fil).split('\n').length, 1, med(fil));
  }
  assert.deepEqual(provaFiler(hel.filter((fil) => fil !== 'grund/slump/kalla.ts'), vantade), ['Avbilden: grund/slump/kalla.ts saknas i avbilden.']);
});
