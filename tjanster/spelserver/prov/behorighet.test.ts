// Vem som når vad, genom hela servern och mot riktig PostgreSQL. Körs av node prov/databas/kor.ts.
// Raden inom parentes är det gamla provets: game-entry-auth-http.mjs 11 och vercel-frontend-origin.mjs 37 och 82.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { signeradVag } from '@scout/grund-ingress';
import { ID } from '@scout/prov-fixtur';
import { type Provperson, provaktor } from '@scout/prov-fixtur/aktor';
import { rutter } from '../rutter.ts';
import { type Fragval, latsadKanaltjanst, MOTOR, PUBLIK, SKO } from './hjalp.ts';
import { nyBas, type Provbas, type Provsvar, startaSpelserver } from './starta.ts';

const { oppet: BORDET, bOppet: B_BORDET, pausat: PAUSAT, borttaget: BORTTAGET } = ID.bord;
const BOKVAG = '/api/drift/bocker';
const SAKNAS = '00000000-0000-4000-8000-0000000000ff';
const COMMIT = 'a'.repeat(40);
const kommandovag = (bordId: string = BORDET): string => `/api/shared-room/${bordId}/command`;
const skovag = (skoId: string = SKO): string => `/api/shared-room/${BORDET}/skobevis?sko=${skoId}`;
/** Utan sko är svaret bara listan. */
const bolagsvag = (bordId: string = BORDET, skoId?: string): string => `/api/shared-room/${bordId}/bolagsbevis${skoId === undefined ? '' : `?sko=${skoId}`}`;
const commandId = (nr: number): string => `00000000-0000-4000-9000-${nr.toString(16).padStart(12, '0')}`;
/** Ett kommando som rätt spelare får göra. Tar en plats och pengar till påfyllningen. */
const SATT = (nr: number) => ({ op: 'join', commandId: commandId(nr), memberGen: 0, seats: [3], seatGens: { 3: 0 } });

const kod = (svar: Provsvar): unknown => (svar.json() as { kod?: unknown }).kod;

async function uppsattning(t: TestContext, fler: readonly Provperson[] = []) {
  const bas = await nyBas(t);
  const kakor = new Map<Provperson, string>();
  for (const vem of ['a1', 'b1', 'scout1', 'aAdmin', 'scout', ...fler] as const) {
    kakor.set(vem, (await provaktor(bas, vem)).huvuden.get('cookie')!);
  }
  const server = await startaSpelserver(t, bas, { commit: COMMIT });
  return { bas, server, kaka: (vem: Provperson): string => kakor.get(vem)! };
}

/** Allt som en obehörig hade kunnat ändra. */
async function sparat({ admin }: Provbas): Promise<unknown[]> {
  const fragor = [
    'SELECT digest, account_id, surface, expires_at FROM identity.sessions ORDER BY digest',
    'SELECT id, balance_minor, wallet_gen FROM play.players ORDER BY id',
    'SELECT id, version, phase FROM play.tables ORDER BY id',
    'SELECT table_id, player_id, command_id FROM play.table_receipts ORDER BY table_id, player_id, command_id',
    'SELECT table_id, player_id, active FROM play.table_members ORDER BY table_id, player_id',
    'SELECT table_id, player_id FROM play.table_presence ORDER BY table_id, player_id',
  ];
  return Promise.all(fragor.map(async (sql) => (await admin.query(sql)).rows));
}

/** Ett nej ger aldrig en session och skickar aldrig någon vidare. */
function provaNejet(svar: Provsvar, status: number, vad: string): void {
  assert.equal(svar.status, status, vad);
  assert.deepEqual([svar.huvuden['set-cookie'], svar.huvuden.location], [undefined, undefined], vad);
  assert.match(svar.huvuden['cache-control'] ?? '', /no-store/, vad);
}

test('varje väg utom hälsan och versionen kräver en session, och en session gäller bara på sin egen yta (11)', async (t) => {
  const { bas, server, kaka } = await uppsattning(t);
  const nyckeln = (vem: Provperson): string => kaka(vem).split('=')[1]!;
  const vagar = {
    kommando: (cookie?: string) => server.fraga(kommandovag(), { huvuden: { cookie }, kropp: SATT(1) }),
    skobevis: (cookie?: string) => server.fraga(skovag(), { huvuden: { cookie } }),
    bolagsbevis: (cookie?: string) => server.fraga(bolagsvag(), { huvuden: { cookie } }),
    bocker: (cookie?: string) => server.fraga(BOKVAG, { huvuden: { cookie } }),
  };
  const anslutning = (cookie?: string) => server.anslut(BORDET, { cookie }).stangd;
  // En väg som läggs till utan att prövas här fäller provet.
  assert.deepEqual(rutter(latsadKanaltjanst()).map(({ slag }) => slag), ['halsa', 'version', ...Object.keys(vagar)]);
  const fore = await sparat(bas);

  const ingen: Record<string, string | undefined> = {
    'ingen kaka': undefined, 'en tom kaka': '__Host-spelare=', 'en påhittad session': `__Host-spelare=${'0'.repeat(64)}; __Host-scout=${'0'.repeat(64)}`,
    'den gamla kakan': `player_session=${nyckeln('a1')}; bo_jwt=${nyckeln('scout')}`,
  };
  for (const [vad, cookie] of Object.entries(ingen)) {
    for (const [vag, skicka] of Object.entries(vagar)) {
      const svar = await skicka(cookie);
      provaNejet(svar, 401, `${vag}: ${vad}`);
      assert.equal(kod(svar), 'ej_inloggad', `${vag}: ${vad}`);
    }
    // Utan kaka stannar handslaget redan i ingressen.
    assert.deepEqual(await anslutning(cookie), { status: cookie === undefined ? 421 : 401 }, `anslutning: ${vad}`);
  }

  // Scout och bolaget är aldrig en spelare, inte ens med sin nyckel under spelarens namn. Och tvärtom.
  for (const vem of ['scout', 'aAdmin'] as const) {
    for (const cookie of [kaka(vem), `__Host-spelare=${nyckeln(vem)}`]) {
      provaNejet(await vagar.kommando(cookie), 401, `kommando: ${vem}`);
      assert.deepEqual(await anslutning(cookie), { status: 401 }, `anslutning: ${vem}`);
    }
  }
  for (const vem of ['a1', 'aAdmin'] as const) {
    for (const cookie of [kaka(vem), `__Host-scout=${nyckeln(vem)}`]) {
      for (const vag of ['skobevis', 'bocker'] as const) provaNejet(await vagar[vag](cookie), 401, `${vag}: ${vem}`);
    }
  }
  for (const vem of ['a1', 'scout'] as const) {
    for (const cookie of [kaka(vem), `__Host-bolag=${nyckeln(vem)}`]) provaNejet(await vagar.bolagsbevis(cookie), 401, `bolagsbevis: ${vem}`);
  }
  assert.deepEqual(await sparat(bas), fore, 'inget nej skapar en session eller rör bordet');

  // Hälsan och versionen är öppna, och svarar lika med och utan kaka.
  for (const vag of ['/halsa', '/version']) {
    const utan = await server.fraga(vag);
    const med = await server.fraga(vag, { huvuden: { cookie: kaka('scout') } });
    assert.deepEqual([utan.status, med.status, med.text], [200, 200, utan.text], vag);
  }

  // Rätt session på rätt yta släpps in, så nejen ovan beror på sessionen.
  assert.equal((await vagar.kommando(kaka('a1'))).status, 200);
  const anslutningen = server.anslut(BORDET, { cookie: kaka('a1') });
  await anslutningen.ram(() => true);
  anslutningen.ws.close();
  assert.equal(kod(await vagar.skobevis(kaka('scout'))), 'saknas', 'chefen får svar om skon, och den finns inte');
  assert.equal((await vagar.bolagsbevis(kaka('aAdmin'))).status, 200);
  const bokforingen = await vagar.bocker(kaka('scout'));
  assert.deepEqual([bokforingen.status, bokforingen.json()], [200, { senast: null, misslyckad: null }]);
});

test('skobeviset och bokföringen är chefens: en utvecklare nekas, och en återkallad session gäller inte längre', async (t) => {
  const { bas, server, kaka } = await uppsattning(t);
  const satt = await server.fraga(kommandovag(), { huvuden: { cookie: kaka('a1') }, kropp: SATT(1) });
  const { windowId } = (satt.json() as { snapshot: { windowId: string } }).snapshot;
  const insats = { op: 'bet', commandId: commandId(2), windowId, seat: 3, field: 'main', chip: 500 };
  assert.equal((await server.fraga(kommandovag(), { huvuden: { cookie: kaka('a1') }, kropp: insats })).status, 200);
  const { rows: [sko] } = await bas.admin.query<{ id: string }>('SELECT id FROM play.shoes WHERE table_id = $1', [BORDET]);
  let chefen = kaka('scout');
  const fraga = (cookie: string): Promise<Provsvar> => server.fraga(skovag(sko!.id), { huvuden: { cookie } });

  const chefens = await fraga(chefen);
  assert.equal(chefens.status, 200);
  const bevis = chefens.json() as { skor: { skoId: string }[]; vald: unknown };
  assert.deepEqual(bevis.skor.map(({ skoId }) => skoId), [sko!.id]);
  assert.doesNotMatch(chefens.text, new RegExp(`${ID.spelare.a1}|"(?:payload|hash|cards|seed)"`), 'varken spelare, kedja eller kort');

  const bokforingen = async (cookie: string): Promise<number> => (await server.fraga(BOKVAG, { huvuden: { cookie } })).status;

  // En ändrad roll avslutar sessionen. Den nya bär den nya rollen.
  const bytRoll = async (roll: 'developer' | 'chief', vy: 'utvecklare' | 'chef'): Promise<string> => {
    const fore = chefen;
    await bas.admin.query('UPDATE identity.accounts SET role = $2 WHERE id = $1', [ID.konton.scout, roll]);
    provaNejet(await fraga(fore), 401, `sessionen från före ${roll}`);
    return (await provaktor(bas, 'scout', { vy })).huvuden.get('cookie')!;
  };
  chefen = await bytRoll('developer', 'utvecklare');
  provaNejet(await fraga(chefen), 403, 'en utvecklare');
  assert.equal(await bokforingen(chefen), 403, 'en utvecklare');
  chefen = await bytRoll('chief', 'chef');
  assert.equal((await fraga(chefen)).status, 200, 'en chef');
  assert.equal(await bokforingen(chefen), 200, 'en chef');
  await bas.admin.query('DELETE FROM identity.sessions WHERE account_id = $1', [ID.konton.scout]);
  provaNejet(await fraga(chefen), 401, 'återkallad');
  assert.equal(await bokforingen(chefen), 401, 'återkallad');
});

/** Spelaren sätter sig och satsar, så att bordet får en öppen sko. Svaret är skons id. */
async function oppnaSko({ bas, server, kaka }: Awaited<ReturnType<typeof uppsattning>>, vem: 'a1' | 'b1', bordId: string): Promise<string> {
  const skicka = async (kropp: object): Promise<Provsvar> => {
    const svar = await server.fraga(kommandovag(bordId), { huvuden: { cookie: kaka(vem) }, kropp });
    assert.equal(svar.status, 200, svar.text);
    return svar;
  };
  const { windowId } = ((await skicka(SATT(1))).json() as { snapshot: { windowId: string } }).snapshot;
  await skicka({ op: 'bet', commandId: commandId(2), windowId, seat: 3, field: 'main', chip: 500 });
  const { rows } = await bas.admin.query<{ id: string }>('SELECT id FROM play.shoes WHERE table_id = $1', [bordId]);
  assert.equal(rows.length, 1);
  return rows[0]!.id;
}

test('bolaget läser beviset för sina egna bord, och alla andra bord ser ut att inte finnas', async (t) => {
  const allt = await uppsattning(t, ['aLasare', 'bAdmin', 'avstangtMedlemskap']);
  const { bas, server, kaka } = allt;
  const [aSko, bSko] = [await oppnaSko(allt, 'a1', BORDET), await oppnaSko(allt, 'b1', B_BORDET)];
  const fraga = (vem: Provperson | null, vag: string): Promise<Provsvar> =>
    server.fraga(vag, { huvuden: { cookie: vem === null ? undefined : kaka(vem) } });
  const skorna = (svar: Provsvar): string[] => (svar.json() as { skor: { skoId: string }[] }).skor.map(({ skoId }) => skoId);

  // Administratören och läsaren når bolagets bord, också när spelet är pausat eller borttaget.
  for (const vem of ['aAdmin', 'aLasare'] as const) {
    for (const [vag, skor] of [
      [bolagsvag(), [aSko]], [bolagsvag(BORDET, aSko), [aSko]], [bolagsvag(PAUSAT), []], [bolagsvag(BORTTAGET), []],
    ] as const) {
      const svar = await fraga(vem, vag);
      assert.equal(svar.status, 200, `${vem}: ${vag}`);
      assert.deepEqual(skorna(svar), skor, `${vem}: ${vag}`);
    }
  }
  assert.deepEqual(skorna(await fraga('bAdmin', bolagsvag(B_BORDET, bSko))), [bSko]);

  // Ett enda nej: status, kod, fält och huvuden är desamma som för ett bord som inte finns.
  const nejet = async (vem: Provperson, vag: string): Promise<unknown[]> => {
    const svar = await fraga(vem, vag);
    provaNejet(svar, 404, `${vem}: ${vag}`);
    const { date: _, ...huvuden } = svar.huvuden;
    return [svar.status, kod(svar), Object.keys(svar.json() as object), huvuden];
  };
  const okant = await nejet('bAdmin', bolagsvag(SAKNAS));
  assert.deepEqual(okant.slice(1, 3), ['saknas', ['kod', 'begaran']]);
  for (const [vem, vag] of [
    ['bAdmin', bolagsvag()], ['bAdmin', bolagsvag(BORDET, aSko)], ['bAdmin', bolagsvag(BORDET, bSko)], ['bAdmin', bolagsvag(PAUSAT)],
    ['bAdmin', bolagsvag(SAKNAS, bSko)], ['aAdmin', bolagsvag(B_BORDET)], ['aLasare', bolagsvag(B_BORDET, bSko)],
    // Det egna bordet med en annans sko, med en som inte finns, och med skon från ett annat av de egna borden.
    ['bAdmin', bolagsvag(B_BORDET, aSko)], ['aAdmin', bolagsvag(BORDET, SKO)], ['aAdmin', bolagsvag(PAUSAT, aSko)],
    ['avstangtMedlemskap', bolagsvag()], ['avstangtMedlemskap', bolagsvag(BORDET, aSko)], ['avstangtMedlemskap', bolagsvag(SAKNAS)],
  ] as const) assert.deepEqual(await nejet(vem, vag), okant, `${vem}: ${vag}`);

  // Medlemskapet och bolagets läge läses varje gång, aldrig ur sessionen.
  const andra = (sql: string, varden: readonly unknown[]) => bas.admin.query(sql, varden);
  const MEDLEM = 'UPDATE identity.operator_memberships SET status = $3 WHERE operator_id = $1 AND account_id = $2';
  await andra(MEDLEM, [ID.bolag.a, ID.konton.aLasare, 'suspended']);
  assert.deepEqual(await nejet('aLasare', bolagsvag()), okant, 'avstängd medan sessionen gäller');
  await andra('UPDATE identity.operators SET status = $2 WHERE id = $1', [ID.bolag.a, 'suspended']);
  for (const vag of [bolagsvag(), bolagsvag(BORDET, aSko)]) assert.deepEqual(await nejet('aAdmin', vag), okant, 'bolaget är avstängt');
  assert.equal((await fraga('scout', skovag(aSko))).status, 200, 'chefen når bordet ändå');
  await andra('UPDATE identity.operators SET status = $2 WHERE id = $1', [ID.bolag.a, 'active']);
  assert.equal((await fraga('aAdmin', bolagsvag())).status, 200);

  // Den andras väg, ingen session och en återkallad session.
  const chefensLista = `/api/shared-room/${BORDET}/skobevis`;
  for (const vag of [chefensLista, skovag(aSko)]) provaNejet(await fraga('aAdmin', vag), 401, `bolaget: ${vag}`);
  for (const vem of [null, 'a1', 'scout'] as const) provaNejet(await fraga(vem, bolagsvag()), 401, `bolagsbevis: ${vem}`);
  await andra('DELETE FROM identity.sessions WHERE account_id = $1', [ID.konton.aAdmin]);
  for (const vag of [bolagsvag(), bolagsvag(BORDET, aSko), bolagsvag(SAKNAS)]) {
    const svar = await fraga('aAdmin', vag);
    provaNejet(svar, 401, `återkallad: ${vag}`);
    assert.equal(kod(svar), 'ej_inloggad');
  }
});

test('en öppen sko visar bara sitt åtagande, i listan och som vald, för chefen och för bolaget', async (t) => {
  const allt = await uppsattning(t);
  const sko = await oppnaSko(allt, 'a1', BORDET);
  const svaren: string[] = [];
  for (const [vem, slag] of [['scout', 'skobevis'], ['aAdmin', 'bolagsbevis']] as const) {
    for (const sok of ['', `?sko=${sko}`]) {
      const svar = await allt.server.fraga(`/api/shared-room/${BORDET}/${slag}${sok}`, { huvuden: { cookie: allt.kaka(vem) } });
      assert.equal(svar.status, 200, slag + sok);
      const { skor, vald, ...mer } = svar.json() as { skor: Record<string, unknown>[]; vald: Record<string, unknown> | null };
      assert.deepEqual([skor.length, mer], [1, {}]);
      const { oppnad, commitment } = skor[0]!;
      assert.match(String(commitment), /^[a-f0-9]{64}$/);
      assert.ok(Number.isInteger(oppnad));
      assert.deepEqual(skor, [{ skoId: sko, commitment, oppnad, stangd: null }], 'exakt fyra fält');
      if (sok === '') assert.equal(vald, null);
      else assert.deepEqual(vald, { status: 'open', skoId: sko, commitment, oppnad, stangd: null, sparning: { status: 'unavailable', reason: 'shoe_open' } });
      assert.doesNotMatch(svar.text, new RegExp(`${ID.spelare.a1}|nonce|samples|draws|cards|seed|payload|hash|proof`, 'i'), slag + sok);
      svaren.push(svar.text);
    }
  }
  assert.deepEqual(svaren.slice(2), svaren.slice(0, 2), 'bolaget och chefen får samma svar');
});

test('ett bolags spelare når aldrig ett annat bolags bord, och ser inte om det finns', async (t) => {
  const { bas, server, kaka } = await uppsattning(t);
  const fore = await sparat(bas);
  const skicka = async (vem: Provperson, bordId: string): Promise<unknown[]> => {
    const svar = await server.fraga(kommandovag(bordId), { huvuden: { cookie: kaka(vem) }, kropp: SATT(1) });
    return [svar.status, kod(svar), Object.keys(svar.json() as object).sort()];
  };
  for (const [vem, annans] of [['b1', BORDET], ['a1', B_BORDET]] as const) {
    const nej = await skicka(vem, annans);
    assert.deepEqual(nej.slice(0, 2), [403, 'nekad'], vem);
    assert.deepEqual(nej, await skicka(vem, SAKNAS), vem);
    // Handslaget släpps in i kanalen och stängs med skälet, för webbläsaren kan inte läsa ett nekat handslag.
    const stangningar = await Promise.all([annans, SAKNAS].map((bordId) => server.anslut(bordId, { cookie: kaka(vem) }).stangd));
    assert.deepEqual(stangningar[0], { kod: 1008, skal: 'nekad' }, vem);
    assert.deepEqual(stangningar[1], stangningar[0], vem);
  }
  assert.deepEqual(await sparat(bas), fore);
  // Samma spelare vid sitt eget bolags bord, och Scouts spelare i spelets valuta.
  assert.equal((await skicka('b1', B_BORDET))[0], 200);
  assert.equal((await skicka('scout1', BORDET))[0], 200);
});

test('bara den publika adressen får använda kakan: en annan sajt nekas före sessionen, också som gäst (37)', async (t) => {
  const { bas, server, kaka } = await uppsattning(t);
  const fore = await sparat(bas);
  const huvudena: Record<string, Fragval['huvuden']> = {
    'en annan sajt': { origin: 'https://ond.example.test' }, 'en förhandsvisning': { origin: 'https://forhand.example.test' },
    'ursprung med väg': { origin: `${PUBLIK}/vag` }, 'http': { origin: PUBLIK.replace('https:', 'http:') }, 'ursprunget null': { origin: 'null' },
    'inget ursprung': { origin: undefined }, 'motorns eget ursprung': { origin: MOTOR },
    'från en annan sajt': { 'sec-fetch-site': 'cross-site' }, 'från en annan värd på samma sajt': { 'sec-fetch-site': 'same-site' },
  };
  for (const [vad, huvuden] of Object.entries(huvudena)) {
    // Med och utan kaka är svaret detsamma, så det berättar inte om sessionen gäller.
    for (const cookie of [kaka('a1'), undefined]) {
      const svar = await server.fraga(kommandovag(), { huvuden: { cookie, ...huvuden }, kropp: SATT(1) });
      provaNejet(svar, 403, vad);
      assert.equal(kod(svar), 'nekad', vad);
    }
    const utfall = await server.anslut(BORDET, { cookie: kaka('a1'), ...huvuden }).stangd;
    assert.ok('status' in utfall && [403, 421].includes(utfall.status), `anslutning: ${vad}: ${JSON.stringify(utfall)}`);
  }
  assert.deepEqual(await sparat(bas), fore);
  assert.equal((await server.fraga(kommandovag(), { huvuden: { cookie: kaka('a1'), 'sec-fetch-site': 'same-origin' }, kropp: SATT(1) })).status, 200);
});

test('allt annat nekas, också signerat och med en giltig session: inga gamla vägar finns kvar (82)', async (t) => {
  const { bas, server, kaka } = await uppsattning(t);
  const fore = await sparat(bas);
  const alla = ['a1', 'aAdmin', 'scout'].map((vem) => kaka(vem as Provperson)).join('; ');
  const vagar = [
    '/', '/blackjack', '/player-login', '/bo', '/bo/index.html', '/api/auth/login', '/api/auth/session', '/api/player', '/api/table', '/api/history',
    '/api/bo/login', '/api/bo/config', '/api/bo/speech-qa', '/api/auth/bo/start?next=%2F', '/api/shared-room', `/shared-room/${BORDET}/`,
    `${kommandovag()}/`, `${kommandovag()}?bord=1`, kommandovag().toUpperCase(), kommandovag('bordet'), `/api/shared-room/${BORDET}/skobevis?`,
    `${skovag()}&mer=1`, `${bolagsvag()}?`, `${bolagsvag()}/`, bolagsvag(BORDET, ''), `${bolagsvag(BORDET, SKO)}&mer=1`, `${bolagsvag()}?bolag=${ID.bolag.a}`,
    bolagsvag('bordet'), `/api/shared-room/${BORDET}/state`, `//${kommandovag()}`, kommandovag().replace('/command', '/%63ommand'), '/halsa/', '/version/',
  ];
  for (const vag of vagar) {
    for (const metod of ['GET', 'POST', 'DELETE']) {
      const svar = await server.fraga(vag, { metod, huvuden: { cookie: alla }, ...(metod === 'POST' ? { kropp: SATT(1) } : {}) });
      provaNejet(svar, 421, `${metod} ${vag}`);
      assert.equal(svar.text, '', `${metod} ${vag}`);
    }
  }
  // Rätt väg med fel metod når inte heller rutten.
  for (const [vag, metoder] of [[kommandovag(), ['GET', 'PUT', 'DELETE']], [skovag(), ['POST', 'DELETE']], [bolagsvag(), ['POST', 'DELETE']], ['/halsa', ['POST']]] as const) {
    for (const metod of metoder) {
      assert.equal(signeradVag(metod, vag), null);
      provaNejet(await server.fraga(vag, { metod, huvuden: { cookie: alla } }), 405, `${metod} ${vag}`);
    }
  }
  assert.deepEqual(await sparat(bas), fore);
});
