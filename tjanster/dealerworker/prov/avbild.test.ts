// Reglerna för Dockerfile och Dockerfile.dockerignore, utan docker. Låsfilerna prövas av python/prov/lasfiler.test.ts. Avbilden
// själv byggs och startas av jobbet dealerworker i CI, med avbild.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { PLATSER } from '../python/kor.ts';
import { arProv, BLENDER, BORJAN, DEALERWORKERN, DOCKERFIL, instruktioner, kopieradeMappar, PYTHONMILJOER, ROT, ROTFILER, STARTFIL } from './avbild.ts';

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
/** Den officiella först, sedan speglar ur Blenders egen lista. Kedjan kräver serien 5.3, så bara det sista talet får bytas utan att raden här ändras. */
const BLENDERKALLOR = ['download.blender.org', 'mirror.clarkson.edu/blender', 'ftp.nluug.nl/graphics/blender', 'mirrors.ocf.berkeley.edu/blender']
  .map((plats) => `https://${plats}/release/Blender5.3/blender-<version>-linux-x64.tar.xz`);
/** Hämtas, prövas och packas upp i samma RUN. Uppackningen nås bara genom && efter avtrycket, och duger ingen källa är slutkoden 1. */
const HAMTA_BLENDER = [
  `RUN for kalla in ${BLENDERKALLOR.join(' ')} ; do echo "Hämtar $kalla";`,
  "curl --silent --show-error --fail --location --proto '=https' --proto-redir '=https' --connect-timeout 10 --speed-limit 1000000 --speed-time 15 --max-time 120",
  '--retry 2 --retry-all-errors --retry-max-time 30 --output /tmp/blender.tar.xz "$kalla"',
  "&& echo '<summa>  /tmp/blender.tar.xz' | sha256sum --check --strict",
  `&& { mkdir ${dirname(BLENDER)}`,
  `&& tar --extract --xz --file /tmp/blender.tar.xz --directory ${dirname(BLENDER)} --strip-components=1 --no-same-owner`,
  '&& rm /tmp/blender.tar.xz; exit $?; };',
  "rm -f /tmp/blender.tar.xz; done; echo 'Ingen av källorna gav Blender med rätt avtryck.' >&2; exit 1",
].join(' ');
/** Mätmodellerna som kedjan läser, med avtrycken som den själv prövar. Mappen i leverantörens lager heter som modellen utan storlek. */
const MODELLER = [...las(`${DEALERWORKERN}/python/bygge/lokalt.py`).matchAll(/^ {4}"(\w+)\.task": "([\da-f]{64})",$/gm)].map(([, namn = '', summa = '']) => `${summa}:${namn.replace(/_heavy$/, '')}/${namn}`);
const HAMTA_MODELLERNA = [
  `RUN set -e; mkdir ${PLATSER.matmodeller}; cd ${PLATSER.matmodeller}; for modell in ${MODELLER.join(' ')} ; do fil="\${modell##*/}.task";`,
  "curl --silent --show-error --fail --proto '=https' --connect-timeout 10 --max-time 120 --retry 5 --retry-all-errors",
  '--output "$fil" "https://storage.googleapis.com/mediapipe-models/${modell#*:}/float16/1/$fil"; echo "${modell%%:*}  $fil" | sha256sum --check --strict; done',
].join(' ');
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
  HAMTA_MODELLERNA,
  ...PYTHON,
  'WORKDIR /app',
  `COPY ${ROTFILER.join(' ')} ./`,
  ...paket.map((mapp) => `COPY ${mapp}/package.json ${mapp}/`),
  INSTALLERA,
  ...paket.map((mapp) => `COPY ${mapp} ${mapp}`),
  'RUN mkdir /data && chown node:node /data',
  'ENV NODE_ENV=production',
  `WORKDIR /app/${DEALERWORKERN}`,
  `ENTRYPOINT [${BORJAN.map((del) => `"${del}"`).join(', ')}]`,
  'CMD ["node", "start.ts"]',
];
/** Alla källor ska ha samma version av Blender. Den som skiljer sig från den första står kvar i raden. */
function utanBlendersVersion(rad: string): string {
  const fil = /\/blender-5\.3\.\d+-linux-x64\.tar\.xz /.exec(rad)?.[0];
  return fil ? rad.replaceAll(fil, '/blender-<version>-linux-x64.tar.xz ') : rad;
}
/** Summorna, versionerna och arkivets datum går inte att räkna ut. De ska finnas, hela och i rätt form. */
const utanLasen = (rad: string): string => utanBlendersVersion(rad)
  .replace(/^(FROM \S+)@sha256:[\da-f]{64}$/, '$1@sha256:<summa>')
  .replace(/ ffmpeg=\d+:\d+(?:\.\d+)+-[\w.+~]+ /, ' ffmpeg=<version> ')
  .replace(/ python3\.13-venv=3\.13\.\d+-[\w.+~]+ /, ' python3.13-venv=<version> ')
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

/** Adresserna i Blenders rad, i den ordning de prövas. */
const kallorna = (rad: string): string[] => (/ for kalla in (.+?) ; do /.exec(rad)?.[1] ?? '').split(' ');
/** Varje väg till uppackningen går genom avtrycket: den står en gång, i gruppen direkt efter provet, och gruppen avslutar skalet. */
const packarBaraUppProvat = (rad: string): boolean =>
  (rad.match(/\btar --/g) ?? []).length === 1
  && /"\$kalla" && echo '[\da-f]{64} {2}(\S+)' \| sha256sum --check --strict && \{ mkdir \S+ && tar [^;|&]*--file \1 [^;|&]*&& rm \1; exit \$\?; \}; rm -f \1; done; [^;]+; exit 1$/.test(rad);

test('Blender hämtas ur en av källorna: alla är https och har samma fil, och inget packas upp utan att avtrycket har prövats', () => {
  const blender = raden('RUN for kalla in ');
  const kallor = kallorna(blender);
  assert.ok(kallor.length >= 3 && new Set(kallor.map((kalla) => new URL(kalla).host)).size === kallor.length);
  assert.equal(new URL(kallor[0]!).host, 'download.blender.org');
  for (const kalla of kallor) assert.match(kalla, /^https:\/\/[\w./-]+$/);
  assert.equal(new Set(kallor.map((kalla) => kalla.split('/').slice(-3).join('/'))).size, 1);
  // Varje källa för sig: över http, en annan värd, en annan version, en annan fil eller struken.
  for (const kalla of kallor) {
    const { host } = new URL(kalla);
    fallerVarForSig(blender, [
      [kalla, kalla.replace('https:', 'http:')],
      [kalla, kalla.replace(host, 'download.example.test')],
      [kalla, kalla.replace(host, `${host}.example.test`)],
      [kalla, kalla.replace(/blender-5\.3\.\d+/, 'blender-5.3.99')],
      [kalla, kalla.replace(/Blender5\.3\/blender-5\.3\.\d+/, 'Blender5.4/blender-5.4.0')],
      [kalla, kalla.replace('linux-x64', 'windows-x64')],
      [`${kalla} `, ''],
    ]);
  }
  fallerVarForSig(blender, [
    [/[\da-f]{64}/, 'dacb8264'],
    // Över http efter en omdirigering, eller utan gräns för en källa som hänger.
    [" --proto '=https'", ''],
    [" --proto-redir '=https'", ''],
    [' --fail', ''],
    [' --max-time 120', ''],
    [' --speed-time 15', ''],
    [' --no-same-owner', ''],
  ]);
  assert.ok(packarBaraUppProvat(blender));
  const oprovat: readonly (readonly [del: RegExp | string, till: string])[] = [
    // Utan avtryck, eller med ett som hämtas från samma ställe som filen.
    [/ && echo '[^']+' \| sha256sum --check --strict/, ''],
    [/echo '[\da-f]{64}[^']+'/, 'curl https://download.blender.org/release/Blender5.3/blender-5.3.0.sha256'],
    // Avtrycket finns men prövas inte, gäller en annan fil, eller stoppar inte uppackningen.
    [' | sha256sum --check --strict', ''],
    [' --strict', ''],
    ['--check --strict &&', '--check --strict;'],
    ['--check --strict &&', '--check --strict ||'],
    ['  /tmp/blender.tar.xz', '  /tmp/annan.tar.xz'],
    // En andra uppackning, före provet eller efter slingan.
    [' && echo ', ' && tar --extract --file /tmp/blender.tar.xz && echo '],
    [/exit 1$/, 'tar --extract --file /tmp/blender.tar.xz'],
    // Arkivet ligger kvar, slingan går vidare efter uppackningen, eller bygget blir grönt utan Blender.
    [' && rm /tmp/blender.tar.xz', ''],
    [' rm -f /tmp/blender.tar.xz;', ''],
    [' exit $?;', ''],
    ['exit $?', 'exit 0'],
    [/; exit 1$/, ''],
  ];
  fallerVarForSig(blender, oprovat);
  for (const [del, till] of oprovat) assert.ok(!packarBaraUppProvat(blender.replace(del, () => till)), `${String(del)} -> ${till}`);
});

test('mätmodellerna är de tre som kedjan kräver, i en låst version och med kedjans avtryck, och ett fel stoppar bygget', () => {
  assert.equal(MODELLER.length, 3);
  assert.deepEqual([PLATSER.blender, PLATSER.rigg, PLATSER.matning], [BLENDER, '/opt/python/rigg/bin/python', '/opt/python/matning/bin/python']);
  fallerVarForSig(raden('RUN set -e; mkdir '), [
    [/[\da-f]{64}/, '0'.repeat(64)],
    [` ${MODELLER[1]}`, ''],
    ['set -e; ', ''],
    ["--proto '=https' ", ''],
    [' --fail', ''],
    ['float16/1/', 'float16/latest/'],
    ['storage.googleapis.com', 'example.test'],
    [' --strict', ''],
    [/; echo [^;]+/, ''],
  ]);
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

// Värdens disk ägs av root, så avbilden börjar som root. Att programmet ändå aldrig gör det hänger på startfilen: proven av den
// står sist här, och avbild.ts visar det i containern.
test('avbilden börjar i startfilen, och inget i filen går förbi den, öppnar en port, tar ett byggargument eller kopierar in hela repot', () => {
  const borjan = raden('ENTRYPOINT ');
  for (const till of ['ENTRYPOINT ["node"]', 'ENTRYPOINT []', borjan.replace('ENTRYPOINT [', 'CMD ['), `ENTRYPOINT ${BORJAN.join(' ')}`, borjan.replace('"/bin/sh", ', '')]) {
    assert.equal(fel(med(borjan, till)).length, 2, till);
  }
  for (const rad of [
    'USER root', 'USER node', 'ARG DEALERWORKER_DATABAS_URL', 'ENV DEALERWORKER_MAPP=/data/arbete', 'EXPOSE 3000', 'ADD https://example.test/fil /app/', 'COPY . .', 'COPY . /app',
    'COPY .env ./', 'COPY --from=bygge /app /app', 'RUN --mount=type=secret,id=nyckel true', 'VOLUME /data', 'ENTRYPOINT ["node"]',
  ]) {
    assert.deepEqual(fel(`${DOCKERFILEN}${rad}\n`), [`raden hör inte dit: ${rad}`]);
    assert.deepEqual(fel(med(borjan, rad, borjan)), [`raden hör inte dit: ${rad}`]);
  }
  // Står den två gånger är det den sista som gäller.
  assert.deepEqual(fel(med(borjan, borjan, borjan)), ['raderna står i fel ordning eller flera gånger']);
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

// ---------------------------------------------------------------------------------------------------------------
// Startfilen, utan docker. Att setpriv och chown gör det de ska visar avbild.ts i containern.

/** id säger PROV_UID, och chown och setpriv skriver vad de fick. setpriv kör sedan kommandot, om det inte ska falla. */
const PAHITTADE = {
  id: '[ -n "$PROV_UID" ] && echo "$PROV_UID"',
  chown: 'echo "chown $*" >> "$PROV_LOGG"',
  setpriv: 'echo "setpriv $1 $2 $3 $4 HOME=$HOME" >> "$PROV_LOGG"; [ -z "$PROV_NEKAS" ] || exit 1; shift 4; exec "$@"',
};
const SLAPPER = 'setpriv --reuid=node --regid=node --init-groups -- HOME=/home/node';
const KOMMANDOT = ['printf', '<%s>', 'ett två', '', '$HOME'];
type Startat = { kod: number | null; ut: string; fel: string; logg: string[]; finns: (namn: string) => boolean };

/** Kör startfilen med /data utbytt mot en mapp i en tom mapp. @ i mapp är den tomma mappen, och ordna ställer i ordning den. */
function starta(val: { mapp?: string; uid?: string; nekas?: boolean; ordna?: (rot: string) => void; kommando?: string[] } = {}): Startat {
  const rot = mkdtempSync(join(tmpdir(), 'scout-som-node-'));
  try {
    const sh = (argument: string[], env = {}) => spawnSync('sh', argument, { encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } });
    // Som sh själv skriver sökvägen. I Windows är den inte den som Node har.
    const skalets = sh(['-c', 'cd "$1" && pwd -P', 'sh', rot]).stdout.trim();
    assert.match(skalets, /^\//, 'Provet kräver sh. I Windows följer det med Git.');
    mkdirSync(join(rot, 'bin'));
    for (const [namn, kod] of Object.entries(PAHITTADE)) writeFileSync(join(rot, 'bin', namn), `#!/bin/sh\n${kod}\n`, { mode: 0o755 });
    writeFileSync(join(rot, 'logg'), '');
    writeFileSync(join(rot, 'start.sh'), las(STARTFIL).replaceAll('/data', () => `${skalets}/data`));
    (val.ordna ?? ((mapp) => mkdirSync(join(mapp, 'data'))))(rot);
    const { status, stdout, stderr } = sh([`${skalets}/start.sh`, ...(val.kommando ?? KOMMANDOT)], {
      PATH: `${join(rot, 'bin')}${delimiter}${process.env.PATH}`, PROV_LOGG: `${skalets}/logg`, PROV_UID: val.uid ?? '0', PROV_NEKAS: val.nekas ? 'ja' : '',
      DEALERWORKER_MAPP: (val.mapp ?? '@/data/arbete').replaceAll('@', () => skalets),
    });
    const logg = readFileSync(join(rot, 'logg'), 'utf8').replaceAll(skalets, '@').split('\n').filter((rad) => rad !== '');
    const poster = new Map(['data', 'data/arbete', 'data/a/arbete', 'annans/arbete'].map((namn) => [namn, existsSync(join(rot, namn))]));
    return { kod: status, ut: stdout, fel: stderr.replaceAll(skalets, '@'), logg, finns: (namn) => poster.get(namn) ?? assert.fail(namn) };
  } finally {
    rmSync(rot, { recursive: true, force: true, maxRetries: 5 });
  }
}
/** Kommandot kördes en gång, som node och med sina argument orörda. */
function korsSomNode(svar: Startat, fore: string[], text?: string): void {
  assert.deepEqual([svar.kod, svar.ut, svar.logg], [0, '<ett två><><$HOME>', [...fore, SLAPPER]], `${text}\n${svar.fel}`);
}

test('som root skapas arbetsmappen på disken och bara den ges till node, och sedan körs kommandot som node', () => {
  for (const [mapp, blir] of [['@/data/arbete', 'data/arbete'], ['@/data/arbete/', 'data/arbete'], ['@//data/./arbete', 'data/arbete'], ['@/data/a/arbete', 'data/a/arbete']] as const) {
    const svar = starta({ mapp });
    korsSomNode(svar, [`chown -h node:node -- @/${blir}`], mapp);
    assert.ok(svar.finns(blir));
    assert.equal(svar.fel, '');
  }
  // Mappen finns redan, med något i.
  korsSomNode(starta({ ordna: (rot) => mkdirSync(join(rot, 'data/arbete/jobb'), { recursive: true }) }), ['chown -h node:node -- @/data/arbete']);
});

test('det som inte är en egen mapp under /data lämnas orört, och kommandot körs ändå som node', () => {
  const annans = (rot: string): void => ['data', 'annans'].forEach((namn) => mkdirSync(join(rot, namn)));
  for (const mapp of ['', '@/data', '@/data/', '@/data/../annans/arbete', '@/annans/arbete', '@/data2/arbete', 'arbete', '/']) {
    const svar = starta({ mapp, ordna: annans });
    korsSomNode(svar, [], mapp);
    assert.ok(!svar.finns('annans/arbete') && !svar.finns('data/arbete'), mapp);
  }
  // Utan disk skapas den inte: då hade en glömd disk sett ut som en riktig.
  const utan = starta({ ordna: () => {} });
  korsSomNode(utan, []);
  assert.ok(!utan.finns('data'));
});

test('en länk följs aldrig: inte som arbetsmapp, inte i vägen dit och inte när den pekar på något som inte finns', () => {
  const lankar: readonly (readonly [mapp: string, lank: string, mal: string])[] = [
    ['@/data/arbete', 'data/arbete', 'annans'], ['@/data/arbete/', 'data/arbete', 'annans'], ['@/data/a/arbete', 'data/a', 'annans'], ['@/data/arbete', 'data/arbete', 'borta'],
  ];
  for (const [mapp, lank, mal] of lankar) {
    const svar = starta({
      mapp,
      ordna: (rot) => {
        for (const namn of ['data', 'annans']) mkdirSync(join(rot, namn));
        symlinkSync(join(rot, mal), join(rot, lank), 'junction');
      },
    });
    korsSomNode(svar, [], `${mapp} -> ${mal}`);
    assert.ok(!svar.finns('annans/arbete'));
  }
});

test('går mappen inte att skapa säger startfilen det, utan sökväg, och kommandot körs ändå som node', () => {
  const svar = starta({
    mapp: '@/data/fil/arbete',
    ordna: (rot) => {
      mkdirSync(join(rot, 'data'));
      writeFileSync(join(rot, 'data/fil'), '');
    },
  });
  korsSomNode(svar, []);
  assert.equal(svar.fel, 'Startfilen kunde inte ge DEALERWORKER_MAPP till node.\n');
});

test('kommandot körs aldrig som root: nekas bytet av användare, eller går användaren inte att läsa, körs inget', () => {
  for (const val of [{ nekas: true }, { uid: '' }]) {
    const svar = starta(val);
    assert.notEqual(svar.kod, 0);
    assert.equal(svar.ut, '');
  }
});

test('en annan användare än root kör bara kommandot, och slutkoden är kommandots', () => {
  const svar = starta({ uid: '1000' });
  assert.deepEqual([svar.kod, svar.ut, svar.fel, svar.logg, svar.finns('data/arbete')], [0, '<ett två><><$HOME>', '', [], false]);
  for (const uid of ['0', '1000']) assert.equal(starta({ uid, kommando: ['sh', '-c', 'exit 7'] }).kod, 7);
});
