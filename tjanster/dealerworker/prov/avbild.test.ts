// Reglerna för Dockerfile och Dockerfile.dockerignore, utan docker. Låsfilerna prövas av python/prov/lasfiler.test.ts. Avbilden
// själv byggs och startas av jobbet dealerworker i CI, med avbild.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { arProv, BLENDER, DEALERWORKERN, DOCKERFIL, instruktioner, kopieradeMappar, PYTHONMILJOER, ROT, ROTFILER } from './avbild.ts';

const las = (fil: string): string => readFileSync(join(ROT, fil), 'utf8');
type Paket = { name: string; engines?: { node: string }; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> };
const lasPaket = (mapp: string): Paket => JSON.parse(las(`${mapp}/package.json`)) as Paket;

/** Paketen i repot som dealerworkern drar in, i alla led. Mappen står i namnet: @scout/<lager>-<mapp>. */
function dragnaPaket(): string[] {
  const mappar = new Set([DEALERWORKERN]);
  for (const mapp of mappar) {
    const { name, dependencies, optionalDependencies } = lasPaket(mapp);
    assert.equal(name, `@scout/${mapp.replace('/', '-')}`);
    for (const namn of Object.keys({ ...dependencies, ...optionalDependencies })) if (namn.startsWith('@scout/')) mappar.add(namn.slice('@scout/'.length).replace('-', '/'));
  }
  return [...mappar].sort();
}

const PAKET = dragnaPaket();
const NODE = lasPaket('.').engines!.node;
const DOCKERFILEN = las(DOCKERFIL);
const RADER = instruktioner(DOCKERFILEN);

const INSTALLERA = `RUN npm ci --workspace=${lasPaket(DEALERWORKERN).name} --omit=dev --ignore-scripts --no-audit --no-fund --cache=/tmp/npm && rm -rf /tmp/npm`;
const DEBIAN = [
  'RUN rm -f /etc/apt/sources.list.d/*',
  "echo 'deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg check-valid-until=no] http://snapshot.debian.org/archive/debian/<datum> trixie main' > /etc/apt/sources.list",
  'apt-get update -o Acquire::Retries=5',
  'apt-get install -y --no-install-recommends -o Acquire::Retries=5 ffmpeg=<version> python3.13-venv=<version> ca-certificates curl xz-utils libegl1 libgl1 libgles2 libglib2.0-0t64 libsm6 libx11-6 libxext6 libxfixes3 libxi6 libxkbcommon0 libxrender1',
  'rm -rf /var/lib/apt/lists/*',
].join(' && ');
/** Hämtas, prövas och packas upp i samma RUN. Kedjan kräver serien 5.3, så bara det sista talet får bytas utan att raden här ändras. */
const HAMTA_BLENDER = [
  "RUN curl --silent --show-error --fail --location --proto '=https' --retry 5 --retry-all-errors --output /tmp/blender.tar.xz https://download.blender.org/release/Blender5.3/blender-<version>-linux-x64.tar.xz",
  "echo '<summa>  /tmp/blender.tar.xz' | sha256sum --check --strict",
  `mkdir ${dirname(BLENDER)}`,
  `tar --extract --xz --file /tmp/blender.tar.xz --directory ${dirname(BLENDER)} --strip-components=1 --no-same-owner`,
  'rm /tmp/blender.tar.xz',
].join(' && ');
const lasfil = (miljo: string): string => `${DEALERWORKERN}/python/${miljo}.txt`;
const PYTHON = [
  `COPY ${PYTHONMILJOER.map(lasfil).join(' ')} /opt/python/`,
  `RUN set -e; for miljo in ${PYTHONMILJOER.join(' ')}; do python3.13 -m venv /opt/python/$miljo; /opt/python/$miljo/bin/python -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --require-hashes --requirement /opt/python/$miljo.txt; done`,
];
/** Instruktionerna som de ska vara, i ordning. En ändring i Dockerfile skrivs här också. */
const vantade = (paket: readonly string[]): string[] => [
  `FROM node:${NODE}-trixie-slim@sha256:<summa>`,
  DEBIAN,
  HAMTA_BLENDER,
  ...PYTHON,
  'WORKDIR /app',
  `COPY ${ROTFILER.join(' ')} ./`,
  ...paket.map((mapp) => `COPY ${mapp}/package.json ${mapp}/`),
  INSTALLERA,
  ...paket.map((mapp) => `COPY ${mapp} ${mapp}`),
  'RUN mkdir /data && chown node:node /data',
  'ENV NODE_ENV=production',
  'USER node',
  `WORKDIR /app/${DEALERWORKERN}`,
  'CMD ["node", "start.ts"]',
];
/** Summorna, versionerna och arkivets datum går inte att räkna ut. De ska finnas, hela och i rätt form. */
const utanLasen = (rad: string): string => rad
  .replace(/^(FROM \S+)@sha256:[\da-f]{64}$/, '$1@sha256:<summa>')
  .replace(/ ffmpeg=\d+:\d+(?:\.\d+)+-[\w.+~]+ /, ' ffmpeg=<version> ')
  .replace(/ python3\.13-venv=3\.13\.\d+-[\w.+~]+ /, ' python3.13-venv=<version> ')
  .replace(/\/blender-5\.3\.\d+-linux-x64\.tar\.xz /, '/blender-<version>-linux-x64.tar.xz ')
  .replace(/ echo '[\da-f]{64} {2}\/tmp\/blender/, " echo '<summa>  /tmp/blender")
  .replace(/\/archive\/debian\/\d{8}T\d{6}Z /, '/archive/debian/<datum> ');

/** Felen i Dockerfile, ett per paket eller rad. */
function fel(text: string, paket: readonly string[] = PAKET): string[] {
  const skrivna = instruktioner(text).map(utanLasen);
  const ska = vantade(paket);
  const tvaRader = (mapp: string): string[] => [`COPY ${mapp}/package.json ${mapp}/`, `COPY ${mapp} ${mapp}`];
  const utan = paket.filter((mapp) => tvaRader(mapp).some((rad) => !skrivna.includes(rad)));
  const funna = [
    // En sådan rad ser ut som en kommentar, men den byter ut det som läser resten av filen.
    ...(text.match(/^#\s*(?:syntax|escape|check)\s*=.*$/gim) ?? []).map((rad) => `raden hör inte dit: ${rad}`),
    ...utan.map((mapp) => `dealerworkern drar in ${mapp}. Två rader ska finnas: "${tvaRader(mapp)[0]}" före npm ci och "${tvaRader(mapp)[1]}" efter.`),
    ...ska.filter((rad) => !skrivna.includes(rad) && !utan.some((mapp) => tvaRader(mapp).includes(rad))).map((rad) => `raden saknas: ${rad}`),
    ...skrivna.filter((rad) => !ska.includes(rad)).map((rad) => `raden hör inte dit: ${rad}`),
  ];
  return funna.length === 0 && skrivna.join('\n') !== ska.join('\n') ? ['raderna står i fel ordning eller flera gånger'] : funna;
}
/** Dockerfile med en instruktion bytt. Utan till är den struken. */
function med(rad: string, ...till: string[]): string {
  assert.equal(RADER.filter((r) => r === rad).length, 1, rad);
  return RADER.flatMap((r) => (r === rad ? till : [r])).join('\n');
}
const raden = (borjan: string): string => RADER.find((rad) => rad.startsWith(borjan)) ?? assert.fail(borjan);

test('Dockerfile är rad för rad den som dealerworkern behöver', () => {
  assert.deepEqual(fel(DOCKERFILEN), []);
  assert.deepEqual(fel(RADER.join('\n')), []);
  assert.deepEqual(fel(RADER.toReversed().join('\n')), ['raderna står i fel ordning eller flera gånger']);
  for (const rad of RADER) assert.notDeepEqual(fel(med(rad)), [], rad);
  for (const rad of ['# syntax=docker/dockerfile:1', '#escape=`']) assert.deepEqual(fel(`${rad}\n${DOCKERFILEN}`), [`raden hör inte dit: ${rad}`]);
});

test('paketen är precis de som package.json drar in, och felet säger vilka två rader som saknas', () => {
  assert.ok(PAKET.length > 10 && PAKET.includes('grund/jobb') && PAKET.includes('innehall/dockor'));
  assert.deepEqual(kopieradeMappar(DOCKERFILEN), PAKET);
  const saknas = (mapp: string): string => `dealerworkern drar in ${mapp}. Två rader ska finnas: "COPY ${mapp}/package.json ${mapp}/" före npm ci och "COPY ${mapp} ${mapp}" efter.`;
  for (const mapp of PAKET) {
    for (const rad of [`COPY ${mapp}/package.json ${mapp}/`, `COPY ${mapp} ${mapp}`]) assert.deepEqual(fel(med(rad)), [saknas(mapp)]);
  }
  assert.deepEqual(fel(DOCKERFILEN, [...PAKET, 'innehall/nytt']), [saknas('innehall/nytt')]);
  const sist = `COPY ${DEALERWORKERN} ${DEALERWORKERN}`;
  for (const rad of ['COPY ytor/webb ytor/webb', 'COPY grund/planbok grund/planbok', 'COPY prov/databas prov/databas']) assert.deepEqual(fel(med(sist, sist, rad)), [`raden hör inte dit: ${rad}`]);
});

/** Varje ändring av raden fälls: den rätta raden saknas, och den ändrade hör inte dit. */
function fallerVarForSig(rad: string, andringar: readonly (readonly [del: RegExp | string, till: string])[]): void {
  for (const [del, till] of andringar) {
    const andrad = rad.replace(del, () => till);
    assert.notEqual(andrad, rad, String(del));
    assert.equal(fel(med(rad, andrad)).length, 2, andrad);
  }
}

test('Node är versionen i engines, låst med sitt avtryck, och FFmpeg och Python är låsta till version och datum', () => {
  assert.match(NODE, /^\d+\.\d+\.\d+$/);
  const fran = raden('FROM ');
  for (const till of [fran.replace(NODE, '24.0.0'), fran.split('@')[0]!, `${fran.split('@')[0]}@sha256:kort`, fran.replace('-trixie-slim', ''), fran.replace('trixie', 'bookworm')]) {
    assert.equal(fel(med(fran, till)).length, 2, till);
  }
  fallerVarForSig(raden('RUN rm -f /etc/apt/'), [
    [/ffmpeg=\S+/, 'ffmpeg'],
    [/ffmpeg=\S+/, 'ffmpeg=7:*'],
    [/python3\.13-venv=\S+/, 'python3.13-venv'],
    [/python3\.13-venv=\S+/, 'python3-venv=3.13.5-1'],
    [/\/archive\/debian\/\S+/, '/debian'],
    [/\/archive\/debian\/\S+/, '/archive/debian/20261225'],
    [/signed-by=\S+/, 'trusted=yes'],
    [/rm -f \S+ && /, ''],
    [/ffmpeg=/, 'python3 ffmpeg='],
    [' libegl1 ', ' '],
  ]);
});

test('Blender hämtas ur den officiella källan, och avtrycket prövas innan något packas upp', () => {
  const blender = raden('RUN curl ');
  const prova = / && echo '[^']+' \| sha256sum --check --strict/;
  fallerVarForSig(blender, [
    // Utan avtryck, eller med ett som inte är helt.
    [prova, ''],
    [/[\da-f]{64}/, 'dacb8264'],
    [/echo '[^']+'/, 'curl https://download.blender.org/release/Blender5.3/blender-5.3.0.sha256'],
    // Avtrycket finns men prövas inte, eller utan att bygget stannar.
    [' | sha256sum --check --strict', ''],
    [' --strict', ''],
    ['--check --strict &&', '--check --strict;'],
    // Över http, också efter en omdirigering, eller från en annan värd.
    ['https://', 'http://'],
    [" --proto '=https'", ''],
    ['download.blender.org', 'download.example.test'],
    ['download.blender.org', 'download.blender.org.example.test'],
    // Kedjan kräver 5.3.
    [/Blender5\.3\/blender-5\.3\.\d+/, 'Blender5.4/blender-5.4.0'],
    [/blender-5\.3\.\d+/, 'blender-5.4.0'],
    [' --no-same-owner', ''],
  ]);
  assert.ok(blender.search(prova) < blender.indexOf(' && tar '));
});

test('Python installeras bara ur låsfilerna: avtryck krävs, inget byggs ur källkod, och ett fel i den första miljön stoppar', () => {
  fallerVarForSig(raden('RUN set -e; for miljo in '), [
    [' --require-hashes', ''],
    [' --only-binary=:all:', ''],
    [' --requirement ', ' --extra-index-url https://example.test/simple --requirement '],
    [/ --requirement [^;]+/, ' numpy'],
    [/$/, ' && /opt/python/rigg/bin/python -m pip install numpy'],
    ['set -e; ', ''],
    [' rigg;', ';'],
  ]);
  for (const miljo of PYTHONMILJOER) assert.equal(fel(med(PYTHON[0]!, PYTHON[0]!.replace(`${lasfil(miljo)} `, ''))).length, 2, miljo);
});

test('processen kör som node, och inget i filen öppnar en port, tar ett byggargument eller kopierar in hela repot', () => {
  const anvandaren = 'USER node';
  for (const till of ['USER root', 'USER 0', 'USER node:root', 'user node']) assert.equal(fel(med(anvandaren, till)).length, 2, till);
  for (const rad of [
    'USER root', 'ARG DEALERWORKER_DATABAS_URL', 'ENV DEALERWORKER_MAPP=/data/arbete', 'EXPOSE 3000', 'ADD https://example.test/fil /app/', 'COPY . .', 'COPY . /app',
    'COPY .env ./', 'COPY --from=bygge /app /app', 'RUN --mount=type=secret,id=nyckel true', 'VOLUME /data', 'ENTRYPOINT ["node"]',
  ]) {
    assert.deepEqual(fel(`${DOCKERFILEN}${rad}\n`), [`raden hör inte dit: ${rad}`]);
    assert.deepEqual(fel(med(anvandaren, rad, anvandaren)), [`raden hör inte dit: ${rad}`]);
  }
  // Byts användaren före det sista steget körs det som node, och byts den två gånger är det sista som gäller.
  assert.deepEqual(fel(med(raden('RUN mkdir'), anvandaren, raden('RUN mkdir'))), ['raderna står i fel ordning eller flera gånger']);
});

test('installationen är npm ci ur låsfilen, utan utvecklingsberoenden och utan skript', () => {
  const kor = raden('RUN npm ');
  for (const del of [' npm ci ', ` --workspace=@scout/tjanster-dealerworker `, ' --omit=dev ', ' --ignore-scripts ']) {
    assert.ok(kor.includes(del), del);
    assert.equal(fel(med(kor, kor.replace(del, ' '))).length, 2, del);
  }
  assert.equal(fel(med(kor, kor.replace('npm ci', 'npm install'))).length, 2);
});

/** Felen i ignorefilen mot rotens: samma rader, men innehall följer med och hela spel stannar. */
function ignorefelen(text: string, rotens: string): string[] {
  const rader = (fil: string): string[] => fil.replaceAll('\r\n', '\n').split('\n').map((rad) => rad.trim()).filter((rad) => rad !== '' && !rad.startsWith('#'));
  const ska = [...rader(rotens).filter((rad) => rad !== 'innehall' && rad !== 'spel/*/klient'), 'spel'];
  const har = rader(text);
  return [...ska.filter((rad) => !har.includes(rad)).map((rad) => `raden ${rad} saknas`), ...har.filter((rad) => !ska.includes(rad)).map((rad) => `raden ${rad} hör inte dit`)];
}

test('ignorefilen ligger bredvid Dockerfile och har varje rad ur rotens, utom att innehall följer med och hela spel stannar', () => {
  const [egen, rotens] = [las(`${DOCKERFIL}.dockerignore`), las('.dockerignore')];
  assert.deepEqual(ignorefelen(egen, rotens), []);
  // Listan är inte tom, och den har det som aldrig får följa med.
  for (const rad of ['.git', '**/.env*', '**/*.pem', '**/.npmrc', '**/node_modules', '**/prov', '**/*.test.ts', 'ytor', 'spel', 'verktyg']) {
    assert.deepEqual(ignorefelen(egen.replace(`\n${rad}\n`, '\n'), rotens), [`raden ${rad} saknas`]);
  }
  assert.deepEqual(ignorefelen(egen, `${rotens}**/*.hemlig\n`), ['raden **/*.hemlig saknas']);
  // Ett undantag släpper in det som en rad ovanför tog bort.
  for (const rad of ['!.env', 'innehall', 'grund/jobb']) assert.deepEqual(ignorefelen(`${egen}${rad}\n`, rotens), [`raden ${rad} hör inte dit`]);
  // arProv i avbild.ts säger vilka filer som saknas med flit, och ska stämma med raderna **/prov och **/*.test.ts.
  for (const fil of ['grund/a/prov/b.test.ts', 'grund/a/prov/b.ts', 'grund/a/b.test.ts']) assert.ok(arProv(fil), fil);
  for (const fil of ['grund/a/b.ts', 'grund/a/provning.ts', 'grund/a/Dockerfile']) assert.ok(!arProv(fil), fil);
});
