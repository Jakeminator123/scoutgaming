// Läser arbetsflödena som text. Mönstren är stränga: en fil som skrivs i en annan form fälls också.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { LANGSTA_TID as AVBILDENS_LANGSTA_TID } from './avbild.ts';
import { ALLTID, JOBB, lasRepot, PYTHONKEDJAN, starten, valjJobb } from './ciplan.ts';
import { lasImporter } from './granser.ts';
import { hittaProv, langstaTid, valjDel } from './prov.ts';

const MAPP = join(import.meta.dirname, '../.github/workflows');
const REPOT = join(import.meta.dirname, '..').replaceAll('\\', '/');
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
const HAMTA = /^ {6}- uses: actions\/checkout@.*\n {8}with:\n {10}persist-credentials: false$/;
/** Bara planen hämtar föräldrarna också: skillnaden mot den första är ändringen. */
const HAMTA_TVA = /^ {6}- uses: actions\/checkout@.*\n {8}with:\n {10}fetch-depth: 2\n {10}persist-credentials: false$/;
const NODE = /^ {6}- uses: actions\/setup-node@.*\n {8}with:\n {10}node-version-file: package\.json$/;
/** Så börjar varje jobb som planen väljer: det väntar på planen och startar bara om det står i svaret. */
const efterPlanen = (id: string, minuter: number): string =>
  `  ${id}:\n    needs: plan\n    if: contains(fromJSON(needs.plan.outputs.jobb), '${id}')\n    runs-on: ubuntu-24.04\n    timeout-minutes: ${minuter}\n    steps:\n`;
/** Steget som kör jobbets prov. Databasjobben får mapparna ur planen, och tomt betyder alla. */
const provsteget = (id: string): string => id.startsWith('databas-')
  ? `      - name: Kör proven som ändringen berör\n        env:\n          MAPPAR: \${{ needs.plan.outputs.databasmappar }}\n        run: ${JOBB[id]} $MAPPAR`
  : `      - run: ${JOBB[id]}`;
/** Program som ett jobb installerar före proven, ordagrant. Versionen är låst, och bara Ubuntus egna källor läses. */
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

// Med edited hade en ändrad PR-text provat samma commit en gång till, och avbrutit körningen som pågår.
test('CI körs på varje commit i en PR, på push till main och för hand, och vakten på varje PR', () => {
  assert.equal(block(CI, 'on'), '  pull_request:\n    types: [opened, synchronize, reopened]\n  push:\n    branches: [main]\n  workflow_dispatch:\n');
  assert.equal(block(VAKT, 'on'), '  pull_request_target:\n');
});

// En delad grupp för main hade strukit den väntande körningen när nästa merge kommer, och den mergen blev aldrig provad.
test('en ny push avbryter bara samma PR:s gamla körning, och varje annan körning har en egen grupp', () => {
  assert.equal(block(CI, 'concurrency'), "  group: ci-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n");
  assert.equal(block(VAKT, 'concurrency'), '\n');
});

test('slutjobbet körs alltid och beror på alla andra jobb', () => {
  const [id, text] = slutjobb[0] ?? assert.fail('Jobbet CI saknas.');
  assert.match(text, /^ {4}if: always\(\)$/m);
  const beror = /^ {4}needs: \[(.+)\]$/m.exec(text)?.[1]?.split(', ') ?? [];
  assert.deepEqual(beror.sort(), jobben(CI).map(([namn]) => namn).filter((namn) => namn !== id).sort());
  assert.match(text, /^ {8}env:\n {10}JOBB: \$\{\{ toJSON\(needs\) \}\}\n {10}BAS: \$\{\{ github\.base_ref \}\}\n {8}shell: node \{0\}$/m);
});

type Utfall = { result: string; outputs: Record<string, string> };
/** Slutjobbets slutkod. behovs är planens svar som text, och utfall är det som inte är success. */
const slutkoden = (behovs: string | undefined, utfall: Record<string, string> = {}, bas = 'main'): number | null => {
  const [id, text] = slutjobb[0] ?? assert.fail('Jobbet CI saknas.');
  const jobb: Record<string, Utfall> = Object.fromEntries(jobben(CI).filter(([namn]) => namn !== id).map(([namn]) => [namn, { result: utfall[namn] ?? 'success', outputs: {} }]));
  if (behovs !== undefined) jobb['plan']!.outputs = { jobb: behovs, databasmappar: '' };
  return spawnSync(process.execPath, ['-e', skripten(text)[0]?.replace(/^\|/, '') ?? ''], { env: { ...process.env, JOBB: JSON.stringify(jobb), BAS: bas } }).status;
};
const ALLA = JSON.stringify([ALLTID, ...Object.keys(JOBB)]);

test('slutjobbet godkänner när alla jobb lyckades, och när bara de som planen inte har med hoppades över', () => {
  assert.equal(slutkoden(ALLA), 0);
  assert.equal(slutkoden(ALLA, {}, ''), 0);
  assert.equal(slutkoden(JSON.stringify([ALLTID]), Object.fromEntries(Object.keys(JOBB).map((id) => [id, 'skipped']))), 0);
  assert.equal(slutkoden(JSON.stringify([ALLTID, 'bygg']), { 'klick-film': 'skipped', spelserver: 'skipped' }), 0);
});

test('slutjobbet fäller ett jobb som inte lyckades, också ett överhoppat som planen har med', () => {
  for (const id of [ALLTID, ...Object.keys(JOBB)]) {
    for (const utfall of ['failure', 'cancelled', 'skipped', '']) assert.equal(slutkoden(ALLA, { [id]: utfall }), 1, `${id}: ${utfall}`);
  }
  // Ett jobb som inte behövdes men som ändå kördes och föll, eller avbröts, är inte överhoppat.
  for (const utfall of ['failure', 'cancelled', '']) assert.equal(slutkoden(JSON.stringify([ALLTID]), { bygg: utfall }), 1, utfall);
});

test('slutjobbet fäller en plan som föll, som hoppades över eller som inte går att läsa', () => {
  const overhoppade = Object.fromEntries(Object.keys(JOBB).map((id) => [id, 'skipped']));
  for (const utfall of ['failure', 'cancelled', 'skipped', '']) assert.equal(slutkoden(ALLA, { ...overhoppade, plan: utfall }), 1, utfall);
  for (const svar of [undefined, '', 'null', '{}', '"kod"', '[]', '["bygg"]', '["kod","okänt-jobb"]', '["kod"', '["kod",1]']) {
    assert.equal(slutkoden(svar, overhoppade), 1, svar);
    assert.equal(slutkoden(svar), 1, svar);
  }
});

// Checken sitter på committen. Byter PR:en bas till main efteråt står den kvar, fast proven aldrig har körts mot main.
test('slutjobbet blir aldrig grönt för en PR mot en annan gren än main', () => {
  for (const bas of ['jakob/kod', 'Main', 'main2']) assert.equal(slutkoden(ALLA, {}, bas), 1, bas);
});

// Planen avgör vad som inte körs. Stegen och svaren jämförs därför ordagrant.
test('jobbet plan hämtar två commits, kör ciplan.ts utan npm ci och lämnar sina två svar vidare', () => {
  const plan = jobben(CI).find(([id]) => id === 'plan')?.[1] ?? assert.fail('Jobbet plan saknas.');
  assert.equal(plan.split(/^ {6}- /m)[0], "  plan:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    outputs:\n      jobb: ${{ steps.plan.outputs.jobb }}\n      databasmappar: ${{ steps.plan.outputs.databasmappar }}\n    steps:\n");
  const [hamta, node, ...resten] = stegen('plan');
  assert.match(hamta ?? '', HAMTA_TVA);
  assert.match(node ?? '', NODE);
  assert.deepEqual(resten, ['      - id: plan\n        run: node verktyg/ciplan.ts']);
});

test('planen, jobben och deras villkor hör ihop: varje jobb utom plan, kod och slutjobbet väljs av planen', () => {
  const utanPlan = ['plan', ALLTID, slutjobb[0]?.[0]];
  assert.deepEqual(jobben(CI).map(([id]) => id).filter((id) => !utanPlan.includes(id)).sort(), Object.keys(JOBB).sort());
  for (const [id, text] of jobben(CI)) {
    const villkor = [...text.matchAll(/^ {4}(?:needs|if): .*$/gm)].map(([rad]) => rad.trim());
    if (id in JOBB) assert.deepEqual(villkor, ['needs: plan', `if: contains(fromJSON(needs.plan.outputs.jobb), '${id}')`], id);
    // Jobbet kod får aldrig ett villkor: det prövar dokumenten, gränserna och planen själv.
    else if (id !== slutjobb[0]?.[0]) assert.deepEqual(villkor, [], id);
  }
});

// Stegen jämförs ordagrant. Ett if, ett eget skal eller en miljövariabel på ett steg skulle annars kunna stänga av det.
test('jobbet kod har hela historiken och kör alla kontroller', () => {
  const [hamta, versioner, node, ...kontroller] = stegen('kod');
  assert.match(hamta ?? '', /^ {6}- uses: actions\/checkout@.*\n {8}with:\n {10}fetch-depth: 0\n {10}filter: blob:none\n {10}persist-credentials: false$/);
  assert.ok(versioner?.startsWith(`${HAMTA_VERSIONER}        run: |\n`));
  assert.match(node ?? '', NODE);
  assert.deepEqual(kontroller, ['npm ci', 'npm run typer', 'npm run lint', 'npm run granser', 'npm run form', 'npm run prov'].map((k) => `      - run: ${k}`));
});

test('jobbet bygg bygger allt och frågar den buntade realtidskanalen', () => {
  assert.equal(jobben(CI).find(([id]) => id === 'bygg')?.[1].split(/^ {6}/m)[0], efterPlanen('bygg', 10));
  const [hamta, node, ...resten] = stegen('bygg');
  assert.match(hamta ?? '', HAMTA);
  assert.match(node ?? '', NODE);
  assert.deepEqual(resten.slice(0, 2), ['      - run: npm ci', provsteget('bygg')]);
  assert.equal(resten.length, 3);
  assert.match(resten[2] ?? '', /^ {6}- name: [^\n]+\n {8}env:\n {10}PORT: '3210'\n {8}run: \|\n {10}node tjanster\/realtidskanal\/dist\/start\.js &\n {10}curl --fail [^&|;]*"http:\/\/127\.0\.0\.1:\$PORT\/shared-room\/halsa" \| grep -F '"lever":true'$/);
});

// Stegen jämförs ordagrant också här. Jobbet bygg har ett steg till, och prövas ovan.
for (const id of Object.keys(JOBB).filter((namn) => namn !== 'bygg')) {
  test(`jobbet ${id} kör sina prov när planen säger det, och inget annat`, () => {
    const jobb = jobben(CI).find(([namn]) => namn === id)?.[1] ?? assert.fail(`Jobbet ${id} saknas.`);
    assert.equal(jobb.split(/^ {6}/m)[0], efterPlanen(id, id.startsWith('klick-') ? 5 : 10));
    const [hamta, node, ...resten] = stegen(id);
    assert.match(hamta ?? '', HAMTA);
    assert.match(node ?? '', NODE);
    assert.deepEqual(resten, ['      - run: npm ci', ...(INSTALLERAR[id] ? [INSTALLERAR[id]] : []), provsteget(id)]);
  });
}

// Delarna väljs med plats modulo antal i en sorterad lista. Finns varje del 1 till n precis en gång körs varje fil en gång.
test('delarna av samma kommando är hela: 1 till n, var och en i ett jobb', () => {
  const perKommando = new Map<string, string[]>();
  for (const kommando of Object.values(JOBB)) {
    const [, grund, del] = /^(.+?)(?: --del (\d+\/\d+))?$/.exec(kommando) ?? [];
    perKommando.set(grund ?? '', [...(perKommando.get(grund ?? '') ?? []), del ?? 'hel']);
  }
  for (const [grund, delar] of perKommando) {
    if (delar.includes('hel')) assert.deepEqual(delar, ['hel'], grund);
    else assert.deepEqual(delar.toSorted(), delar.map((_, i) => `${i + 1}/${delar.length}`), grund);
  }
  // Studions jobb räknar upp sina filer. Att varje fil har ett jobb prövas för sig, nedan.
  const utanStudion = [...perKommando.keys()].filter((grund) => !grund.includes(' prov/klick/startat/studion/'));
  assert.equal(perKommando.size - utanStudion.length, 4);
  assert.deepEqual(utanStudion.sort(), ['node prov/databas/kor.ts', 'node tjanster/dealerworker/prov/avbild.ts', 'node tjanster/dealerworker/python/prov/kedjan.ts', 'node verktyg/avbild.ts', 'node verktyg/prov.ts prov/klick/startat/bordet', 'node verktyg/prov.ts prov/klick/startat/film', 'node verktyg/prov.ts prov/klick/startat/sidan', 'npm run bygg']);
});

// Avbryter GitHub jobbet skrivs varken filen som hängde eller de röda proven efter den ut. Köraren ska hinna först.
test('körarens längsta tid är kortare än taket för jobbet som kör den, med en minut åt hämtningen och npm ci', () => {
  let antal = 0;
  for (const [id, jobb] of jobben(CI)) {
    const medMapp = /^ {6}- run: node verktyg\/prov\.ts(?: (?!--)\S+)+(?: --del \d\/\d)?$/m.test(jobb);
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
  assert.equal(JOBB['spelserver'], 'node verktyg/avbild.ts');
  assert.equal(jobb.match(/avbild\.ts/g)?.length, 1);
  // Docker finns på maskinen. Ett steg som installerar eller loggar in hade stått här.
  assert.doesNotMatch(jobb, /\b(?:docker|apt-get|login|registry)\b/);
  const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
  assert.ok(AVBILDENS_LANGSTA_TID <= (minuter - 1) * 60_000);
});

test('jobbet dealerworker kör skriptet för avbilden, och skriptets längsta tid är kortare än jobbets tak', () => {
  const jobb = jobben(CI).find(([namn]) => namn === 'dealerworker')?.[1] ?? assert.fail('Jobbet dealerworker saknas.');
  const skriptet = 'tjanster/dealerworker/prov/avbild.ts';
  assert.equal(JOBB['dealerworker'], `node ${skriptet}`);
  assert.equal(jobb.match(/avbild\.ts/g)?.length, 1);
  assert.doesNotMatch(jobb, /\b(?:docker|apt-get|login|registry|env)\b/);
  // Skriptet hör till ett annat paket, så tiden läses ur texten.
  const tid = Number(/^export const LANGSTA_TID = ([\d_]+);$/m.exec(readFileSync(join(REPOT, skriptet), 'utf8'))?.[1]?.replaceAll('_', ''));
  const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
  assert.ok(tid > 0 && tid <= (minuter - 1) * 60_000);
});

test('jobbet pythonkedjan kör byggkedjan i avbilden, och skriptets längsta tid är kortare än jobbets tak', () => {
  const jobb = jobben(CI).find(([namn]) => namn === 'pythonkedjan')?.[1] ?? assert.fail('Jobbet pythonkedjan saknas.');
  const skriptet = 'tjanster/dealerworker/python/prov/kedjan.ts';
  assert.equal(JOBB['pythonkedjan'], `node ${skriptet}`);
  assert.doesNotMatch(jobb, /\b(?:docker|apt-get|pip|login|registry|env)\b/);
  const tid = Number(/^export const LANGSTA_TID = ([\d_]+);$/m.exec(readFileSync(join(REPOT, skriptet), 'utf8'))?.[1]?.replaceAll('_', ''));
  const minuter = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobb)?.[1]);
  assert.ok(tid > 0 && tid <= (minuter - 1) * 60_000);
});

const repot = lasRepot(REPOT);
/** Jobben som kör prov.ts, och provfilerna som vart och ett kör. */
const PROVJOBB = Object.entries(JOBB).filter(([, kommando]) => kommando.startsWith('node verktyg/prov.ts ')).map(([id, kommando]) => ({ id, filer: starten(repot, kommando).filer }));

// npm run kontroll kör inte proven i Chrome. Stryks klickjobben finns ingen annan som märker det.
const KLICK = ['prov/klick/startat/bordet', 'prov/klick/startat/sidan', 'prov/klick/startat/studion', 'prov/klick/startat/film'];

// Jobbet kod hoppar över hela startat/, så en fil utanför jobbens mappar hade aldrig körts i CI.
test('varje provfil i prov/klick/startat körs av precis ett av jobben', () => {
  const { filer } = hittaProv(REPOT, 'prov/klick/startat');
  assert.ok(filer.length > 0);
  for (const fil of filer) {
    const kors = PROVJOBB.filter((jobb) => jobb.filer.includes(fil)).map(({ id }) => id);
    assert.equal(kors.length, 1, `${fil} körs av ${kors.length} jobb. Lägg den i ${KLICK.join(' eller ')}. I studion skrivs den också in i ett av jobben, i verktyg/ciplan.ts och ci.yml.`);
  }
});

// Node kör en fil mindre åt gången än maskinen har trådar, och GitHubs maskin har fyra. Varje fil i mappen tar upp till 175 s på
// en långsam maskin, så en fil som väntar på en annan når körarens tak på 240 s fast inget prov är rött.
test('ingen provfil av bordet väntar på en annan i sitt jobb', () => {
  const mapp = 'prov/klick/startat/bordet';
  const { filer } = hittaProv(REPOT, mapp);
  const delar = Object.entries(JOBB).filter(([, kommando]) => kommando.startsWith(`node verktyg/prov.ts ${mapp}`));
  assert.ok(delar.length > 0);
  for (const [id, kommando] of delar) {
    const del = / --del (\S+)$/.exec(kommando)?.[1];
    const kors = del === undefined ? filer : (valjDel(filer, del) ?? []);
    assert.ok(kors.length > 0 && kors.length <= 3, `${id} kör ${kors.length} filer, och högst tre går samtidigt. Dela mappen på fler jobb.`);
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

/** Provfilerna som startar allt, per klickjobb. */
const STARTAR_ALLT = PROVJOBB.map(({ id, filer }) => ({ id, startar: filer.filter((fil) => startarAllt(fil)) })).filter(({ startar }) => startar.length > 0);

// En sådan fil tar omkring halva jobbets tid. En ny fil i mappen flyttar de andra till nya delar, och då syns en krock bara här.
test('två provfiler som startar allt hamnar aldrig i samma klickjobb', () => {
  for (const { id, startar } of STARTAR_ALLT) {
    assert.equal(startar.length, 1, `${id} kör ${startar.join(' och ')}. Byt namn på en av dem, så att de står bredvid varandra i bokstavsordning.`);
  }
});

// Filerna letas upp i mappen, inte i jobben: en startfil som inget jobb kör finns annars inte med i provet ovan. Talet fäller en
// startfil som tas bort eller slås ihop med en annan, och ett prov som inte längre hittar dem.
test('varje provfil som startar allt har ett eget klickjobb, och de är sju', () => {
  const alla = hittaProv(REPOT, 'prov/klick/startat').filer.filter((fil) => startarAllt(fil));
  assert.deepEqual(STARTAR_ALLT.flatMap(({ startar }) => startar).sort(), alla, 'Varje startfil ska köras av ett jobb i verktyg/ciplan.ts.');
  assert.equal(alla.length, 7, `${alla.join(', ')}. En ny startfil kostar omkring en minut till i CI: ändra talet här och skriv in filen i prov/klick/LAS-MIG.md.`);
});

// Budgeten ur nystart/etapp-6/plan-6-1.md, avsnitt 6. Den prövas mot tiderna som är mätta i CI, aldrig mot klockan: en långsam maskin
// fäller alltså ingenting här. Ett nytt fall i studion mäts och får en rad hos sitt jobb. Ryms det inte delas filen och jobbet.
test('studions klickprov ryms i sin budget: varje flöde är mätt, högst 30 sekunder, och varje jobb högst 200', () => {
  const FLODE = 30;
  const JOBBET = 200;
  const avsnitt = /^### Uppmätt tid för studion\n([^]*?)(?=^#{1,3} )/m.exec(readFileSync(join(REPOT, 'prov/klick/LAS-MIG.md'), 'utf8').replaceAll('\r\n', '\n'))?.[1] ?? '';
  /** En tabell per jobb, under jobbets namn. */
  const delar = avsnitt.split(/^#### /m).slice(1);
  const jobb = STARTAR_ALLT.map(({ id, startar }) => ({ id, filer: startar.filter((fil) => fil.startsWith('prov/klick/startat/studion/')) })).filter(({ filer }) => filer.length > 0);
  assert.ok(jobb.length > 0);
  assert.deepEqual(delar.map((del) => del.slice(0, del.indexOf('\n'))).sort(), jobb.map(({ id }) => `\`${id}\``).sort(), 'Uppmätt tid för studion ska ha en tabell för varje jobb.');
  for (const { id, filer } of jobb) {
    const rader = [...delar.find((del) => del.startsWith(`\`${id}\`\n`))!.matchAll(/^\| (.+) \| (\d+(?:,\d+)?) \|$/gm)].map(([, namn = '', tid = '']) => [namn, Number(tid.replace(',', '.'))] as const);
    const tider = new Map(rader);
    assert.equal(tider.size, rader.length, `${id}: två rader har samma namn.`);
    const ta = (namn: string): number => {
      const tid = tider.get(namn);
      tider.delete(namn);
      return tid ?? assert.fail(`"${namn}" har ingen rad för ${id} i Uppmätt tid för studion i prov/klick/LAS-MIG.md. Skriv in sekunderna ur loggen.`);
    };
    // Varje jobb hämtar och startar allt för sig.
    let summa = ta('Hämtningen och `npm ci`') + ta('Starten med bygget, och stängningen');
    for (const fil of filer) {
      const kod = readFileSync(join(REPOT, fil), 'utf8');
      const namnen = [...kod.matchAll(/^test\('([^'\n]+)'/gm)].map(([, namn = '']) => namn);
      assert.equal(namnen.length, kod.match(/\btest\(/g)?.length, `${fil}: skriv varje prov som test('namnet' längst till vänster, så att det går att räkna.`);
      for (const namn of namnen) {
        const tid = ta(namn);
        assert.ok(tid > 0 && tid <= FLODE, `"${namn}" tar ${tid} sekunder, och högst ${FLODE} får plats. Dela flödet.`);
        summa += tid;
      }
    }
    assert.ok(summa <= JOBBET, `${id} tar ${summa.toFixed(1)} sekunder, och högst ${JOBBET} får plats. Dela filen och jobbet.`);
    assert.deepEqual([...tider.keys()], [], `${id}: raderna hör inte till något prov i jobbet.`);
  }
});

// Skydden: varje fil för sig, i det riktiga repot. Jobben som startar allt letas upp utan planens hjälp.
const SKYDDAT: { mapp: string; varfor: string; spelservern: boolean }[] = [
  { mapp: 'grund/planbok', varfor: 'pengar', spelservern: true },
  { mapp: 'grund/spelbord', varfor: 'pengar och utfall', spelservern: true },
  { mapp: 'grund/slump', varfor: 'utfall', spelservern: true },
  { mapp: 'spel/blackjack', varfor: 'utfall', spelservern: true },
  { mapp: 'tjanster/spelserver', varfor: 'pengar och utfall', spelservern: true },
  { mapp: 'grund/konton', varfor: 'behörighet', spelservern: true },
  { mapp: 'grund/bolag', varfor: 'behörighet', spelservern: true },
  { mapp: 'grund/ingress', varfor: 'behörighet', spelservern: true },
  { mapp: 'grund/databas', varfor: 'databasens filer, roller och rättigheter', spelservern: true },
  { mapp: 'grund/publicering', varfor: 'utlagda versioner', spelservern: true },
  { mapp: 'spel/blackjack/klient', varfor: 'det spelaren ser av utfallet', spelservern: false },
];
const DATABASJOBB = Object.keys(JOBB).filter((id) => id.startsWith('databas-'));

for (const { mapp, varfor, spelservern } of SKYDDAT) {
  test(`en ändring i ${mapp} (${varfor}) ger alltid databasjobben och proven som startar allt`, () => {
    const filer = (repot.filerI.get(mapp) ?? []).filter((fil) => !/\.test\.ts$|\/prov\//.test(fil));
    assert.ok(filer.length > 0);
    // En ny fil finns inte i koden än, och en borttagen finns inte längre.
    for (const fil of [...filer, `${mapp}/ny.ts`]) {
      const { jobb } = valjJobb(repot, [fil]);
      for (const id of [ALLTID, ...DATABASJOBB, ...STARTAR_ALLT.map((del) => del.id), ...(spelservern ? ['spelserver'] : [])]) assert.ok(jobb.includes(id), `${fil}: ${id}`);
    }
  });
}

test('en ändring i planboken, kontona eller databasen kör proven av alla som räknar pengar eller prövar behörighet', () => {
  for (const fil of ['grund/planbok/index.ts', 'grund/konton/index.ts', 'grund/databas/index.ts']) {
    assert.ok(repot.finns.has(fil), fil);
    const { databasmappar } = valjJobb(repot, [fil]);
    for (const prov of repot.databasproven().filter((namn) => /^(?:grund\/(?:planbok|konton|spelbord|bolag)|tjanster\/spelserver|spel\/blackjack)\/prov\//.test(namn))) {
      assert.ok(databasmappar.length === 0 || databasmappar.some((mapp) => prov.startsWith(`${mapp}/`)), `${fil}: ${prov}`);
    }
  }
});

test('allt som styr proven själva ger alla jobb, och det gör också ett nytt paket som ingen har skrivit in', () => {
  const alla = [ALLTID, ...Object.keys(JOBB)];
  for (const fil of repot.finns) {
    if (/^(?:\.github|\.githooks|verktyg)\/.*\.(?:yml|ts)$|^[^/]+\.(?:ts|json)$|^\.dockerignore$/.test(fil) && fil !== 'granser.json') assert.deepEqual(valjJobb(repot, [fil]).jobb, alla, fil);
  }
  for (const fil of ['nytt/paket/index.ts', 'grund/nytt/index.ts', '.github/actions/ny/action.yml']) assert.deepEqual(valjJobb(repot, [fil]).jobb, alla, fil);
});

test('varje fil i studion startar studions alla klickjobb, varje steg i proven startar minst ett, och spelarens steg inget av dem', () => {
  const studions = Object.keys(JOBB).filter((id) => id.startsWith('klick-studion-'));
  assert.equal(studions.length, 4);
  const filer = (repot.filerI.get('ytor/studio') ?? []).filter((fil) => !/\.test\.ts$|\/prov\//.test(fil));
  assert.ok(filer.length > 0);
  for (const fil of [...filer, 'ytor/studio/ny.ts']) {
    const { jobb } = valjJobb(repot, [fil]);
    for (const id of studions) assert.ok(jobb.includes(id), `${fil}: ${id}`);
  }
  const stegen = [...repot.finns].filter((fil) => fil.startsWith('prov/klick/startat/studion/'));
  assert.ok(stegen.length > 0);
  for (const fil of stegen) assert.ok(valjJobb(repot, [fil]).jobb.some((id) => studions.includes(id)), fil);
  const handen = 'prov/klick/startat/sidan/handen.ts';
  assert.ok(repot.finns.has(handen));
  const { jobb } = valjJobb(repot, [handen]);
  assert.ok(jobb.some((id) => id.startsWith('klick-sidan-')) && !jobb.some((id) => studions.includes(id)), jobb.join());
});

// Ingen på den egna datorn kör containern. Väljer planen bort jobbet märks en trasig avbild först vid utrullningen.
test('varje paket i dealerworkerns containerfil ger jobbet som bygger den, och webben gör det inte', () => {
  const mapp = 'tjanster/dealerworker';
  const paketen = [...readFileSync(join(REPOT, mapp, 'Dockerfile'), 'utf8').matchAll(/^COPY (\S+) \1$/gm)].map(([, paket = '']) => paket);
  assert.ok(paketen.length > 10 && paketen.includes(mapp));
  for (const paket of paketen) {
    const filer = (repot.filerI.get(paket) ?? []).filter((fil) => !/\.test\.ts$|\/prov\//.test(fil));
    assert.ok(filer.length > 0, paket);
    for (const fil of [...filer, `${paket}/ny.ts`]) assert.ok(valjJobb(repot, [fil]).jobb.includes('dealerworker'), fil);
  }
  // Skriptet, det som det kör och det som bygget läser.
  for (const fil of ['Dockerfile', 'Dockerfile.dockerignore', 'prov/avbild.ts', 'prov/filmprov.ts', 'prov/minne.ts', 'prov/tung-docka.ts']) {
    assert.ok(valjJobb(repot, [`${mapp}/${fil}`]).jobb.includes('dealerworker'), fil);
  }
  for (const fil of ['ytor/webb/package.json', 'ytor/studio/package.json', 'visning/scen3d/index.ts', 'grund/planbok/index.ts']) {
    assert.ok(repot.finns.has(fil), fil);
    assert.ok(!valjJobb(repot, [fil]).jobb.includes('dealerworker'), fil);
  }
});

// Listan i ciplan.ts är skriven för hand. Börjar kedjan läsa en fil till skulle en ändring i den annars inte köra jobbet.
test('allt som byggkedjan i Python läser i repot ger jobbet pythonkedjan, och resten av dealerworkern gör det inte', () => {
  const kedjan = 'tjanster/dealerworker/python';
  for (const del of PYTHONKEDJAN) assert.ok(repot.finns.has(del) || [...repot.finns].some((fil) => fil.startsWith(`${del}/`)), `${del} finns inte.`);
  const koden = [...repot.finns].filter((fil) => fil.startsWith(`${kedjan}/`) && /\.(?:py|ts)$/.test(fil));
  assert.ok(koden.some((fil) => fil.endsWith('.py')));
  // Provfilerna körs av jobbet kod.
  const laser = koden.filter((fil) => !fil.endsWith('.test.ts')).flatMap((fil) => {
    const text = readFileSync(join(REPOT, fil), 'utf8');
    // Python namnger filen från repots rot, TypeScript med ../ från sin egen mapp.
    const filerna = [...text.matchAll(/["'](?:\.\.\/)*((?:innehall|grund|visning|tjanster|ytor|spel)\/[\w/-]+\.\w+)["']/g)].map(([, mal = '']) => mal);
    const importer = fil.endsWith('.ts') ? [...text.matchAll(/^import (?!type ).*'(\.\.?\/.+)';$/gm)].map(([, mal = '']) => posix.join(posix.dirname(fil), mal)) : [];
    return [...filerna, ...importer].filter((mal) => repot.finns.has(mal) && !mal.startsWith(`${kedjan}/`));
  });
  assert.ok(laser.includes('innehall/rigg/leder.json') && laser.includes('tjanster/dealerworker/steg.ts'), laser.join());
  for (const fil of [...laser, ...koden]) assert.ok(valjJobb(repot, [fil]).jobb.includes('pythonkedjan'), fil);
  for (const fil of ['tjanster/dealerworker/program.ts', 'tjanster/dealerworker/LAS-MIG.md', 'innehall/rigg/baka.ts', 'grund/jobb/package.json', 'ytor/webb/package.json']) {
    assert.ok(repot.finns.has(fil), fil);
    assert.ok(!valjJobb(repot, [fil]).jobb.includes('pythonkedjan'), fil);
  }
});

// Webben står inte här: prov/hand/historiken.test.ts läser dess historik mot en databas, så webben ger databasjobb.
test('det som bara syns ger inga databasjobb, och planer och kvitton ger bara kod', () => {
  const studion = 'ytor/studio/package.json', scenen = 'visning/scen3d/index.ts';
  assert.ok(repot.finns.has(studion) && repot.finns.has(scenen));
  const { jobb } = valjJobb(repot, ['nystart/PLAN.md', studion]);
  assert.ok(jobb.length > 1 && !jobb.some((id) => id.startsWith('databas-')), `${studion}: ${jobb.join()}`);
  // Spelarens bord ritar scenen, och prov/hand spelar en hand genom klienten mot en databas och prövar att den aldrig rör pengar.
  const scenens = valjJobb(repot, [scenen]);
  assert.ok(scenens.jobb.some((id) => id.startsWith('databas-')), `${scenen}: ${scenens.jobb.join()}`);
  assert.ok(scenens.databasmappar.length === 0 || scenens.databasmappar.includes('prov/hand'), scenens.databasmappar.join());
  assert.deepEqual(valjJobb(repot, ['nystart/PLAN.md', 'AGENTS.md', 'verktyg/LAS-MIG.md']).jobb, [ALLTID]);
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
    // Raderna i concurrency och planens svar når aldrig ett skal. De prövas ordagrant ovan.
    const utanfor = `${block(text, 'concurrency')}${/^ {4}outputs:\n(?: {6}.*\n)*/m.exec(text)?.[0] ?? ''}`.split('\n');
    for (const rad of text.split('\n').filter((r) => r.includes('${{') && !utanfor.includes(r))) assert.match(rad, /^ {10}[A-Z_]+: \$\{\{ [\w.()]+ \}\}$/);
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
    assert.deepEqual(varden('if'), fil === 'ci.yml' ? ["github.event_name == 'pull_request'", ...Object.keys(JOBB).map((id) => `contains(fromJSON(needs.plan.outputs.jobb), '${id}')`), 'always()'] : []);
    for (const skal of varden('shell')) assert.ok(skal === 'bash' || skal === 'node {0}', skal);
    for (const nyckel of ['defaults', 'container', 'strategy', 'working-directory']) assert.deepEqual(varden(nyckel), [], nyckel);
    for (const namn of [...utanSkript.matchAll(/^( *)env:\n((?:\1 {2}.*\n)*)/gm)].flatMap(([, , rader = '']) => [...rader.matchAll(/^ *(\w+):/gm)].map((t) => t[1] ?? ''))) {
      assert.match(namn, /^(?:PORT|JOBB|BAS|MAPPAR|REPO|AGARE|FRAN_REPO|KONTO|GREN|PUSHARE)$/);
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
