// Läser arbetsflödena som text. Mönstren är stränga: en fil som skrivs i en annan form fälls också.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { LANGSTA_TID as AVBILDENS_LANGSTA_TID } from './avbild.ts';
import { lasImporter } from './granser.ts';
import { hittaProv, langstaTid, valjDel } from './prov.ts';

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

/** Jobbets steg i ordning, var och ett utan sista radbrytningen. */
const stegen = (id: string): string[] =>
  (jobben(CI).find(([namn]) => namn === id)?.[1].split(/^ {4}steps:\n/m)[1] ?? '').trimEnd().split(/\n(?= {6}- )/);

const lasJson = <T>(fil: string): T => JSON.parse(readFileSync(join(import.meta.dirname, '..', fil), 'utf8')) as T;
const PAKET = lasJson<{ scripts: Record<string, string>; allowScripts: Record<string, boolean> }>('package.json');

const HAMTA_VERSIONER = "      - name: Hämta PR:ens filversioner\n        if: github.event_name == 'pull_request'\n        shell: bash\n";
const UTAN_INLOGGNING = '          persist-credentials: false';
/** Början på varje tungt jobb: två commits, så att bara-dokument.ts kan läsa vad PR:en ändrar. */
const TVA_COMMITS = /^ {6}- uses: actions\/checkout@.*\n {8}with:\n {10}fetch-depth: 2\n {10}persist-credentials: false$/;
const NODE = /^ {6}- uses: actions\/setup-node@.*\n {8}with:\n {10}node-version-file: package\.json$/;
/** Genvägen för en PR som bara ändrar dokument. Utan den i precis den här formen räknas steget inte som ett provsteg. */
const GENVAG = 'node verktyg/bara-dokument.ts || ';
/** De tunga jobben och det de kör. Delarna av samma kommando ska tillsammans ta varje fil en gång. */
const DATABASJOBB = ['databas-1', 'databas-2', 'databas-3', 'databas-4'];
const TUNGA: Record<string, string> = {
  ...Object.fromEntries(DATABASJOBB.map((id, i) => [id, `node prov/databas/kor.ts --del ${i + 1}/${DATABASJOBB.length}`])),
  'klick-bordet': 'node verktyg/prov.ts prov/klick/startat/bordet',
  'klick-sidan-1': 'node verktyg/prov.ts prov/klick/startat/sidan --del 1/4',
  'klick-sidan-2': 'node verktyg/prov.ts prov/klick/startat/sidan --del 2/4',
  'klick-sidan-3': 'node verktyg/prov.ts prov/klick/startat/sidan --del 3/4',
  'klick-sidan-4': 'node verktyg/prov.ts prov/klick/startat/sidan --del 4/4',
  'klick-film': 'node verktyg/prov.ts prov/klick/startat/film',
  // Bygger och startar spelserverns avbild. Docker finns på maskinen, så jobbet installerar inget.
  spelserver: 'node verktyg/avbild.ts',
};
/** Program som ett tungt jobb installerar före proven, ordagrant. Versionen är låst, och bara Ubuntus egna källor läses. */
const INSTALLERAR: Record<string, string> = {
  'klick-film': `      - name: Installera FFmpeg
        run: |
          sudo apt-get update -o Dir::Etc::sourcelist=/etc/apt/sources.list.d/ubuntu.sources -o Dir::Etc::sourceparts=- -o Acquire::Retries=3
          sudo apt-get install -y --no-install-recommends -o Acquire::Retries=3 ffmpeg=7:6.1.1-3ubuntu5`,
};

test('de två obligatoriska checknamnen finns på exakt ett jobb var', () => {
  const namn = FLODEN.flatMap(({ text }) => jobben(text)).map(([id, text]) => /^ {4}name: (.+)$/m.exec(text)?.[1] ?? id);
  for (const check of ['CI', 'Foreign branch guard']) assert.equal(namn.filter((n) => n === check).length, 1, check);
  assert.equal(slutjobb.length, 1);
  assert.match(VAKT, /^ {4}name: Foreign branch guard$/m);
});

test('CI körs på varje PR, på push till main och för hand, och vakten på varje PR', () => {
  assert.equal(block(CI, 'on'), '  pull_request:\n    types: [opened, synchronize, reopened, edited]\n  push:\n    branches: [main]\n  workflow_dispatch:\n');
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

// Stegen jämförs ordagrant. Ett if, ett eget skal eller en miljövariabel på ett steg skulle annars kunna stänga av det.
test('jobbet kod har hela historiken och kör alla kontroller', () => {
  const [hamta, versioner, node, ...kontroller] = stegen('kod');
  assert.match(hamta ?? '', /^ {6}- uses: actions\/checkout@.*\n {8}with:\n {10}fetch-depth: 0\n {10}filter: blob:none\n {10}persist-credentials: false$/);
  assert.ok(versioner?.startsWith(`${HAMTA_VERSIONER}        run: |\n`));
  assert.match(node ?? '', /^ {6}- uses: actions\/setup-node@.*\n {8}with:\n {10}node-version-file: package\.json$/);
  assert.deepEqual(kontroller, ['npm ci', 'npm run typer', 'npm run lint', 'npm run granser', 'npm run form', 'npm run prov'].map((k) => `      - run: ${k}`));
});

test('jobbet bygg bygger allt och frågar den buntade realtidskanalen', () => {
  const [hamta, node, ...resten] = stegen('bygg');
  assert.match(hamta ?? '', /^ {6}- uses: actions\/checkout@.*\n {8}with:\n {10}persist-credentials: false$/);
  assert.match(node ?? '', /^ {6}- uses: actions\/setup-node@.*\n {8}with:\n {10}node-version-file: package\.json$/);
  assert.deepEqual(resten.slice(0, 2), ['      - run: npm ci', '      - run: npm run bygg']);
  assert.equal(resten.length, 3);
  assert.match(resten[2] ?? '', /^ {6}- name: [^\n]+\n {8}env:\n {10}PORT: '3210'\n {8}run: \|\n {10}node tjanster\/realtidskanal\/dist\/start\.js &\n {10}curl --fail [^&|;]*"http:\/\/127\.0\.0\.1:\$PORT\/shared-room\/halsa" \| grep -F '"lever":true'$/);
});

// Stegen jämförs ordagrant också här. Ett jobb som saknas i listan fäller provet av slutjobbet längre ned.
for (const [id, kommando] of Object.entries(TUNGA)) {
  test(`jobbet ${id} kör sina prov bakom genvägen för dokument, och inget annat`, () => {
    const jobb = jobben(CI).find(([namn]) => namn === id)?.[1] ?? assert.fail(`Jobbet ${id} saknas.`);
    const minuter = id.startsWith('klick-') ? 5 : 10;
    assert.equal(jobb.split(/^ {6}/m)[0], `  ${id}:\n    runs-on: ubuntu-24.04\n    timeout-minutes: ${minuter}\n    steps:\n`);
    const [hamta, node, ...resten] = stegen(id);
    assert.match(hamta ?? '', TVA_COMMITS);
    assert.match(node ?? '', NODE);
    assert.deepEqual(resten, ['      - run: npm ci', ...(INSTALLERAR[id] ? [INSTALLERAR[id]] : []), `      - run: ${GENVAG}${kommando}`]);
  });
}

test('de tunga jobben är precis de som står i listan, och bara de har genvägen', () => {
  const medGenvag = jobben(CI).filter(([, text]) => text.includes('bara-dokument')).map(([id]) => id);
  assert.deepEqual(medGenvag.sort(), Object.keys(TUNGA).sort());
  assert.equal(CI.match(/bara-dokument/g)?.length, medGenvag.length);
  // Jobbet kod prövar dokumenten själva (form, repo och commitprovet), så det har aldrig genvägen.
  assert.ok(!medGenvag.includes('kod') && !medGenvag.includes('bygg'));
});

// Delarna väljs med plats modulo antal i en sorterad lista. Finns varje del 1 till n precis en gång körs varje fil en gång.
test('delarna av samma kommando är hela: 1 till n, var och en i ett jobb', () => {
  const perKommando = new Map<string, string[]>();
  for (const kommando of Object.values(TUNGA)) {
    const [, grund, del] = /^(.+?)(?: --del (\d+\/\d+))?$/.exec(kommando) ?? [];
    perKommando.set(grund ?? '', [...(perKommando.get(grund ?? '') ?? []), del ?? 'hel']);
  }
  for (const [grund, delar] of perKommando) {
    if (delar.includes('hel')) assert.deepEqual(delar, ['hel'], grund);
    else assert.deepEqual(delar.toSorted(), delar.map((_, i) => `${i + 1}/${delar.length}`), grund);
  }
  assert.deepEqual([...perKommando.keys()].sort(), ['node prov/databas/kor.ts', 'node verktyg/avbild.ts', 'node verktyg/prov.ts prov/klick/startat/bordet', 'node verktyg/prov.ts prov/klick/startat/film', 'node verktyg/prov.ts prov/klick/startat/sidan']);
});

// Avbryter GitHub jobbet skrivs varken filen som hängde eller de röda proven efter den ut. Köraren ska hinna först.
test('körarens längsta tid är kortare än taket för jobbet som kör den, med en minut åt hämtningen och npm ci', () => {
  let antal = 0;
  for (const [id, jobb] of jobben(CI)) {
    const medMapp = /^ {6}- run: node verktyg\/bara-dokument\.ts \|\| node verktyg\/prov\.ts \S+(?: --del \d\/\d)?$/m.test(jobb);
    if (!medMapp && !/^ {6}- run: npm run prov$/m.test(jobb)) continue;
    antal += 1;
    const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
    assert.ok(langstaTid(true, medMapp) <= (minuter - 1) * 60_000, id);
  }
  // Varje ställe där proven körs ska vara ett av de två stegen ovan. Ett steg i en annan form räknas annars inte alls.
  assert.equal(CI.match(/verktyg\/prov\.ts|npm run prov\b/g)?.length, antal);
  assert.ok(antal > 0);
  assert.ok(langstaTid(false, false) > langstaTid(true, false));
  assert.equal(langstaTid(false, true), langstaTid(false, false));
});

// Skriptet säger självt vilket steg som hängde. Avbryter GitHub jobbet först står det ingenstans.
test('jobbet spelserver kör skriptet för avbilden, och skriptets längsta tid är kortare än jobbets tak', () => {
  const jobb = jobben(CI).find(([namn]) => namn === 'spelserver')?.[1] ?? assert.fail('Jobbet spelserver saknas.');
  assert.equal(TUNGA['spelserver'], 'node verktyg/avbild.ts');
  assert.equal(jobb.match(/avbild\.ts/g)?.length, 1);
  // Docker finns på maskinen. Ett steg som installerar eller loggar in hade stått här.
  assert.doesNotMatch(jobb, /\b(?:docker|apt-get|login|registry)\b/);
  const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
  assert.ok(AVBILDENS_LANGSTA_TID <= (minuter - 1) * 60_000);
});

// npm run kontroll kör inte proven i Chrome. Stryks klickjobben finns ingen annan som märker det.
const KLICK = ['prov/klick/startat/bordet', 'prov/klick/startat/sidan', 'prov/klick/startat/film'];

// Jobbet kod hoppar över hela startat/, så en fil utanför jobbens mappar hade aldrig körts i CI.
test('varje provfil i prov/klick/startat körs av precis ett av jobben', () => {
  const { filer } = hittaProv(join(import.meta.dirname, '..').replaceAll('\\', '/'), 'prov/klick/startat');
  assert.ok(filer.length > 0);
  for (const mapp of KLICK) assert.ok(Object.values(TUNGA).some((kommando) => kommando.startsWith(`node verktyg/prov.ts ${mapp}`)), mapp);
  for (const fil of filer) {
    const kors = KLICK.filter((mapp) => fil.startsWith(`${mapp}/`));
    assert.equal(kors.length, 1, `${fil} körs av ${kors.length} jobb. Lägg den i ${KLICK.join(' eller ')}.`);
  }
});

/** Sant när filen, själv eller genom sina hjälpfiler, hämtar programmet som bygger webben och studion och startar allt. */
function startarAllt(fil: string, sedda = new Set<string>()): boolean {
  if (fil === 'prov/klick/start.ts') return true;
  if (sedda.has(fil)) return false;
  sedda.add(fil);
  return lasImporter(readFileSync(join(import.meta.dirname, '..', fil), 'utf8')).importer
    .some(({ mal, typ }) => !typ && mal?.startsWith('.') && mal.endsWith('.ts') && startarAllt(posix.join(posix.dirname(fil), mal), sedda));
}

// En sådan fil tar omkring halva jobbets tid. En ny fil i mappen flyttar de andra till nya delar, och då syns en krock bara här.
test('två provfiler som startar allt hamnar aldrig i samma klickjobb', () => {
  const hittade: string[] = [];
  for (const [id, kommando] of Object.entries(TUNGA)) {
    const [, mapp, del] = /^node verktyg\/prov\.ts (\S+)(?: --del (\S+))?$/.exec(kommando) ?? [];
    if (mapp === undefined) continue;
    const { filer } = hittaProv(join(import.meta.dirname, '..').replaceAll('\\', '/'), mapp);
    const startar = (del === undefined ? filer : (valjDel(filer, del) ?? [])).filter((fil) => startarAllt(fil));
    assert.ok(startar.length <= 1, `${id} kör ${startar.join(' och ')}. Byt namn på en av dem, så att de står bredvid varandra i bokstavsordning.`);
    hittade.push(...startar);
  }
  // Hittas inte de två som finns i dag prövar provet ingenting.
  assert.ok(hittade.length >= 2, hittade.join());
});

test('npm run kontroll kör samma kontroller som jobbet kod och databasjobben, i samma ordning och utan delning', () => {
  const kommandon = stegen('kod').flatMap((steg) => /^ {6}- run: (.+)$/.exec(steg)?.[1] ?? []).filter((kommando) => kommando !== 'npm ci');
  assert.equal(PAKET.scripts['kontroll'], [...kommandon, 'node prov/databas/kor.ts'].join(' && '));
});

// Utan en rad varnar npm. Med true hade kod ur ett paket fått köra vid varje npm ci, också i CI.
test('inget paket får köra sitt installationsskript på Linux eller Windows', () => {
  type Paket = { hasInstallScript?: boolean; os?: string[]; cpu?: string[] };
  const medSkript = Object.entries(lasJson<{ packages: Record<string, Paket> }>('package-lock.json').packages).filter(
    ([, { hasInstallScript, os = ['linux'], cpu = ['x64'] }]) =>
      hasInstallScript && cpu.includes('x64') && (os.includes('linux') || os.includes('win32')),
  );
  assert.deepEqual(PAKET.allowScripts, Object.fromEntries(medSkript.map(([plats]) => [plats.split('node_modules/').at(-1), false])));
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

  test(`${fil}: inget går att stänga av och ingen nyckel går att gömma`, () => {
    const utanSkript = text.replace(/^( *)- /gm, '$1  ').replace(/^( *)run: *\|\n(?:\1 .*\n|\n)*/gm, '');
    for (const rad of utanSkript.split('\n').filter((r) => r.trim() !== '')) {
      // Bara enkla nycklar, så att "if", { if: false } och liknande skrivsätt inte går förbi raderna nedan.
      assert.match(rad, /^ *[\w-]+:(?: [^{&*!|>].*)?$|^permissions: \{\}$/, rad);
    }
    const varden = (nyckel: string) => [...utanSkript.matchAll(new RegExp(`^ *${nyckel}: *(.*)$`, 'gm'))].map((traff) => traff[1]);
    assert.deepEqual(varden('if'), fil === 'ci.yml' ? ["github.event_name == 'pull_request'", 'always()'] : []);
    for (const skal of varden('shell')) assert.ok(skal === 'bash' || skal === 'node {0}', skal);
    for (const nyckel of ['defaults', 'container', 'strategy', 'working-directory']) assert.deepEqual(varden(nyckel), [], nyckel);
    for (const namn of [...utanSkript.matchAll(/^( *)env:\n((?:\1 {2}.*\n)*)/gm)].flatMap(([, , rader = '']) => [...rader.matchAll(/^ *(\w+):/gm)].map((t) => t[1] ?? ''))) {
      assert.match(namn, /^(?:PORT|JOBB|REPO|AGARE|FRAN_REPO|KONTO|GREN|PUSHARE)$/);
    }
    // Ett namn inom citattecken eller med en kommentar efter är samma namn hos GitHub men ser olika ut här.
    for (const [id, jobb] of jobben(text)) assert.match(/^ {4}name: (.+)$/m.exec(jobb)?.[1] ?? id, /^[\p{L}\d]+(?:[ -][\p{L}\d]+)*$/u);
    // Utan raden ligger jobbets inloggning kvar för kod ur PR:en.
    for (const steg of text.split(/^(?= *- )/m).filter((s) => s.includes('actions/checkout@'))) assert.ok(steg.includes(UTAN_INLOGGNING), steg);
  });

  test(`${fil}: varje jobb har en tidsgräns på högst tio minuter, och inget fel går att svälja`, () => {
    for (const [id, jobb] of jobben(text)) {
      const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
      assert.ok(minuter > 0 && minuter <= 10, id);
    }
    assert.doesNotMatch(text, /continue-on-error/);
  });
}
