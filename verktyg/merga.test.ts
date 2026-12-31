import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { avgor, BEGARAN, bordeBe, GRANSKARE, granskning, type Check, type Kommentar, type Lage } from './merga.ts';

const COMMIT = 'a'.repeat(40);
const ANNAN = 'b'.repeat(40);

/** Granskarens kommentar, i den form den har på en PR. */
function besked(kod: object | null, sakerhet: object | null = null, andrad = '2026-01-01T10:00:00Z', konto = GRANSKARE, bot = true): Kommentar {
  const tomt = { commit_sha: null, has_any_findings: null, has_unresolved_findings: null, status: null };
  const lage = JSON.stringify({ code_review: kod ?? tomt, security_review: sakerhet ?? tomt });
  return { konto, bot, andrad, text: `<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ${lage} -->\n\n<details>…</details>` };
}
const utanFynd = (commit = COMMIT) => ({ commit_sha: commit, has_any_findings: false, has_unresolved_findings: false, status: 'completed' });
const medFynd = (commit = COMMIT) => ({ commit_sha: commit, has_any_findings: true, has_unresolved_findings: true, status: 'completed' });

const GRONA: Check[] = [
  { id: 1, namn: 'CI', klar: true, utfall: 'success' },
  { id: 2, namn: 'Foreign branch guard', klar: true, utfall: 'success' },
  { id: 3, namn: 'kod', klar: true, utfall: 'success' },
];
const KLAR: Lage = {
  commit: COMMIT,
  pr: { oppen: true, mergad: false, utkast: false, head: COMMIT, mergebar: true, lage: 'clean' },
  checkar: GRONA,
  kommentarer: [besked(utanFynd())],
  pushad: '2026-01-01T09:30:00Z',
};
const med = (andrat: Partial<Lage>, pr: Partial<Lage['pr']> = {}): Lage => ({ ...KLAR, ...andrat, pr: { ...KLAR.pr, ...pr } });

test('gröna checkar och en granskning utan olösta fynd av just den commiten ger merge', () => {
  assert.deepEqual(avgor(KLAR), { gor: 'merga' });
  // Fynd som är lösta hindrar inte.
  assert.deepEqual(avgor(med({ kommentarer: [besked({ ...medFynd(), has_unresolved_findings: false })] })), { gor: 'merga' });
});

test('utan granskning mergas ingenting, hur gröna checkarna än är', () => {
  for (const kommentarer of [[], [{ konto: 'agaren', bot: false, andrad: '2026-01-01T10:00:00Z', text: 'ser bra ut' }]]) {
    assert.deepEqual(avgor(med({ kommentarer })), { gor: 'vanta', pa: 'granskningen', saknarGranskning: true });
  }
});

test('en granskning av en äldre commit räknas inte', () => {
  assert.deepEqual(avgor(med({ kommentarer: [besked(utanFynd(ANNAN))] })), { gor: 'vanta', pa: 'granskningen av den här commiten', saknarGranskning: true });
});

test('en granskning som pågår väntas in, utan en ny begäran', () => {
  const pagar = besked({ commit_sha: COMMIT, has_any_findings: null, has_unresolved_findings: null, status: 'in_progress' });
  assert.deepEqual(avgor(med({ kommentarer: [pagar] })), { gor: 'vanta', pa: 'att granskningen blir klar', saknarGranskning: false });
});

test('olösta fynd stoppar med slutkod 2, och ett tomt svar om fynd räknas som fynd', () => {
  assert.deepEqual(avgor(med({ kommentarer: [besked(medFynd())] })), { gor: 'stopp', kod: 2, skal: 'granskningen har olösta fynd.' });
  const tomt = besked({ commit_sha: COMMIT, has_any_findings: null, has_unresolved_findings: null, status: 'completed' });
  assert.equal(avgor(med({ kommentarer: [tomt] })).gor, 'stopp');
});

test('säkerhetsgranskningen räknas när den är påslagen, och bara då', () => {
  assert.deepEqual(avgor(med({ kommentarer: [besked(utanFynd(), utanFynd())] })), { gor: 'merga' });
  assert.deepEqual(avgor(med({ kommentarer: [besked(utanFynd(), medFynd())] })), { gor: 'stopp', kod: 2, skal: 'säkerhetsgranskningen har olösta fynd.' });
  assert.equal(avgor(med({ kommentarer: [besked(utanFynd(), utanFynd(ANNAN))] })).gor, 'vanta');
  assert.equal(avgor(med({ kommentarer: [besked(utanFynd(), { ...utanFynd(), status: 'in_progress' })] })).gor, 'vanta');
});

test('bara granskarens eget konto räknas, och granskarens senaste besked gäller', () => {
  const falska = [
    besked(utanFynd(), null, '2026-01-01T12:00:00Z', 'agaren', false),
    besked(utanFynd(), null, '2026-01-01T12:00:00Z', GRANSKARE, false),
    besked(utanFynd(), null, '2026-01-01T12:00:00Z', 'nagon-annan[bot]', true),
  ];
  assert.equal(granskning(falska), null);
  assert.equal(avgor(med({ kommentarer: falska })).gor, 'vanta');
  // Ett äldre besked utan fynd gäller inte när ett nyare har fynd, i vilken ordning de än kommer.
  const gammalt = besked(utanFynd(), null, '2026-01-01T10:00:00Z');
  const nytt = besked(medFynd(), null, '2026-01-01T11:00:00Z');
  for (const kommentarer of [[gammalt, nytt], [nytt, gammalt]]) assert.equal(avgor(med({ kommentarer })).gor, 'stopp');
});

test('ett besked som inte går att läsa räknas som ingen granskning', () => {
  const trasiga = [
    '<!-- codex-review-state:v1 {inte json} -->',
    '<!-- codex-review-state:v1 {"code_review":"ja"} -->',
    '<!-- codex-review-state:v1 {"code_review":{"commit_sha":1,"status":"completed","has_unresolved_findings":false}} -->',
    '<!-- codex-review-state:v2 {"code_review":{"commit_sha":"x","status":"completed","has_unresolved_findings":false}} -->',
    'Codex Review Summary: ✅ Completed',
  ];
  for (const text of trasiga) assert.equal(granskning([{ konto: GRANSKARE, bot: true, andrad: '2026-01-01T10:00:00Z', text }]), null, text);
});

test('en check som saknas eller pågår väntas in, och en röd stoppar', () => {
  assert.deepEqual(avgor(med({ checkar: GRONA.slice(1) })), { gor: 'vanta', pa: 'checken CI', saknarGranskning: false });
  assert.deepEqual(avgor(med({ checkar: [{ id: 1, namn: 'CI', klar: false, utfall: null }, ...GRONA.slice(1)] })), { gor: 'vanta', pa: 'checken CI', saknarGranskning: false });
  for (const utfall of ['failure', 'cancelled', 'skipped', 'neutral', 'timed_out', null]) {
    for (const namn of ['CI', 'Foreign branch guard']) {
      const checkar = GRONA.map((c) => (c.namn === namn ? { ...c, utfall } : c));
      const beslut = avgor(med({ checkar }));
      assert.equal(beslut.gor, 'stopp', `${namn} ${utfall}`);
    }
  }
  // Ett rött jobb som inte är obligatoriskt syns genom slutjobbet CI, inte här.
  assert.equal(avgor(med({ checkar: [...GRONA.slice(0, 2), { id: 3, namn: 'kod', klar: true, utfall: 'failure' }] })).gor, 'merga');
});

test('körs en check om gäller den senaste körningen', () => {
  const gammalGron: Check = { id: 1, namn: 'CI', klar: true, utfall: 'success' };
  assert.equal(avgor(med({ checkar: [gammalGron, { id: 9, namn: 'CI', klar: false, utfall: null }, GRONA[1]!] })).gor, 'vanta');
  assert.equal(avgor(med({ checkar: [{ id: 9, namn: 'CI', klar: true, utfall: 'failure' }, gammalGron, GRONA[1]!] })).gor, 'stopp');
  assert.equal(avgor(med({ checkar: [{ id: 1, namn: 'CI', klar: true, utfall: 'cancelled' }, { id: 9, namn: 'CI', klar: true, utfall: 'success' }, GRONA[1]!] })).gor, 'merga');
});

test('en annan senaste commit, ett utkast och en stängd PR stoppar, och en mergad PR är klar', () => {
  assert.equal(avgor(med({}, { head: ANNAN })).gor, 'stopp');
  assert.equal(avgor(med({}, { utkast: true })).gor, 'stopp');
  assert.equal(avgor(med({}, { oppen: false })).gor, 'stopp');
  assert.deepEqual(avgor(med({}, { oppen: false, mergad: true })), { gor: 'klar', skal: 'PR:en är redan mergad.' });
});

test('en krock stoppar, och ett okänt läge hos GitHub väntas in', () => {
  assert.equal(avgor(med({}, { mergebar: false, lage: 'dirty' })).gor, 'stopp');
  for (const [mergebar, lage] of [[null, 'unknown'], [true, 'blocked'], [true, 'unstable'], [true, 'behind']] as const) {
    assert.equal(avgor(med({}, { mergebar, lage })).gor, 'vanta', lage);
  }
});

const fraga = (andrad: string): Kommentar => ({ konto: 'agaren', bot: false, andrad, text: ` ${BEGARAN}\n` });
const PUSHAD = '2026-01-01T10:00:00Z';

test('en obesvarad begäran på en äldre commit hindrar inte en ny, och den görs en gång', () => {
  for (const tidigare of [[], [besked(utanFynd(ANNAN), null, '2026-01-01T08:00:00Z')]]) {
    const lage = med({ pushad: PUSHAD, kommentarer: [...tidigare, fraga('2026-01-01T09:00:00Z')] });
    const beslut = avgor(lage);
    assert.equal(beslut.gor === 'vanta' && beslut.saknarGranskning, true);
    assert.equal(bordeBe(lage, false), true);
    // Samma körning ber inte igen, även om GitHub ännu inte visar kommentaren.
    assert.equal(bordeBe(lage, true), false);
    // Nästa körning ser kommentaren och ber inte heller.
    assert.equal(bordeBe({ ...lage, kommentarer: [...lage.kommentarer, fraga('2026-01-01T10:01:00Z')] }, false), false);
  }
});

test('en begäran som är gjord för den aktuella commiten räcker', () => {
  const gjord = fraga('2026-01-01T10:01:00Z');
  assert.equal(bordeBe({ pushad: PUSHAD, kommentarer: [gjord] }, false), false);
  // Ett sent besked om den äldre commiten är inget svar på den nya begäran.
  assert.equal(bordeBe({ pushad: PUSHAD, kommentarer: [gjord, besked(utanFynd(ANNAN), null, '2026-01-01T10:02:00Z')] }, false), false);
});

test('programmet ber om en granskning när ingen har bett, men inte innan det vet när commiten pushades', () => {
  assert.equal(bordeBe({ pushad: PUSHAD, kommentarer: [] }, false), true);
  assert.equal(bordeBe({ pushad: null, kommentarer: [] }, false), false);
  // Granskarens egen text om hur man ber räknas inte som en fråga.
  assert.equal(bordeBe({ pushad: PUSHAD, kommentarer: [{ ...fraga('2026-01-01T11:00:00Z'), konto: GRANSKARE, bot: true }] }, false), true);
});

test('fel argument ger slutkod 1 utan att något anropas', () => {
  const program = join(import.meta.dirname, 'merga.ts');
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  for (const argument of [[], ['12'], ['12', 'abc123'], ['0', COMMIT], ['12', COMMIT.toUpperCase()], ['12', COMMIT, '--admin'], ['x', COMMIT]]) {
    // En tom PATH gör att gh inte finns: når programmet dit ändå blir felet ett annat än hjälptexten.
    const svar = spawnSync(process.execPath, [program, ...argument], { env: { ...env, PATH: '', Path: '' }, encoding: 'utf8' });
    assert.equal(svar.status, 1, argument.join(' '));
    assert.match(svar.stderr, /^Skriv: node verktyg\/merga\.ts/, argument.join(' '));
  }
});
