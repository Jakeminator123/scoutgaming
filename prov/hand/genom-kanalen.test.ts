// Ett kommando i den ena anslutningen syns i den andra, genom alla tre lyssnarna: webbens signering, realtidskanalen och
// spelservern. De sju fallen är de som det gamla provet för bordets väg hade (test/rooms/platform-room-routing.mjs), förda
// till den nya kedjan: där är det spelservern själv som prövar sessionen och håller anslutningen.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { lasIngress, signera } from '@scout/grund-ingress';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import {
  type Anslutning, BORDET, type Kedja, type Loggrad, MOTOR, MOTORNS_VARD, nyKedja, platsen, provaRamarna, type Provsvar, PUBLIK, PUBLIK_VARD,
  type Ram, SALDO, tills,
} from './kedja.ts';

const ANNAN_SAJT = 'https://annan.example.test';
/** Ett bord som ingen har. */
const OKANT_BORD = '00000000-0000-4000-8000-0000000005ff';
const NAMN = /^v1\.[0-9a-f-]{36}\.[0-9a-f-]{36}$/;
const OMSTART = { kod: 1012, skal: 'omstart' };
const NEKAD = { kod: 1008, skal: 'nekad' };
const KANALEN_STANGD = { kod: 1011, skal: 'Transport closed' };

const kod = (svar: Provsvar): unknown => [svar.status, (svar.json() as { kod?: unknown }).kod];
const senaste = ({ ramar }: Anslutning): Ram => ramar.at(-1)!;
const alla = (lyssnare: readonly Anslutning[], villkor: (lage: Bordslage) => boolean): Promise<Ram[]> =>
  Promise.all(lyssnare.map((en) => en.ram(({ snapshot }) => villkor(snapshot))));
const insats = (lage: Bordslage, seat: number, chip: number) => ({ windowId: lage.windowId, seat, field: 'main', chip });
/** Det spelservern har sparat om bordet: antalet kvitton, och om någon har öppnat det. */
async function sparat({ bas }: Kedja, bordId: string = BORDET): Promise<{ kvitton: number; oppnat: boolean }> {
  const { rows: [bord] } = await bas.admin.query<{ state: unknown }>('SELECT state FROM play.tables WHERE id = $1', [bordId]);
  const { rows } = await bas.admin.query('SELECT 1 FROM play.table_receipts WHERE table_id = $1', [bordId]);
  return { kvitton: rows.length, oppnat: bord!.state !== null };
}

test('ett kommando från den ena spelaren syns hos den andra, åt båda hållen, och kanalen tar inte emot något', async (t) => {
  const k = await nyKedja(t);
  const [ett, tva] = [await k.webblasare('a1'), await k.webblasare('a2')];
  const [forsta, andra] = [await ett.lyssna(), await tva.lyssna()];

  // Kanalens 101 bär spelserverns namn på anslutningen, och inget annat av det spelservern svarade.
  const oppnade = [await forsta.oppnad, await andra.oppnad];
  for (const huvuden of oppnade) {
    assert.deepEqual(Object.keys(huvuden).sort(), ['connection', 'sec-websocket-accept', 'upgrade', 'x-scout-anslutning']);
    assert.match(String(huvuden['x-scout-anslutning']), NAMN);
  }
  assert.notEqual(oppnade[0]!['x-scout-anslutning'], oppnade[1]!['x-scout-anslutning']);
  assert.deepEqual([forsta, andra].map(({ ramar }) => ramar[0]!.snapshot.owners.some((vem) => vem !== null)), [false, false], 'ingen sitter');

  // Ettan sätter sig, genom webben. Tvåan ser det i sin anslutning, som sitt eget läge.
  const satt = await ett.skicka('join', platsen(2));
  const hosTvaan = await andra.ram(({ snapshot }) => snapshot.owners[2] === ett.kontoId);
  assert.deepEqual([hosTvaan.snapshot.version, hosTvaan.snapshot.me.id, hosTvaan.snapshot.me.seats], [satt.snapshot.version, tva.kontoId, []]);
  // Och åt andra hållet.
  const sattTva = await tva.skicka('join', platsen(4));
  const hosEttan = await forsta.ram(({ snapshot }) => snapshot.owners[4] === tva.kontoId);
  assert.deepEqual([hosEttan.snapshot.version, hosEttan.snapshot.me.id, hosEttan.snapshot.me.seats], [sattTva.snapshot.version, ett.kontoId, [2]]);

  // En insats syns hos båda, men saldot som dras är bara den enes.
  const satsat = await ett.skicka('bet', insats(sattTva.snapshot, 2, 1_000));
  const [egen, annans] = await alla([forsta, andra], ({ bets }) => bets[2]!.main === 1_000);
  assert.deepEqual(
    [egen!.snapshot.version, egen!.snapshot.me.available, annans!.snapshot.version, annans!.snapshot.me.available],
    [satsat.snapshot.version, SALDO - 1_000, satsat.snapshot.version, SALDO],
  );

  // Kanalen är bara för läsning: den som skickar något i den stängs, och bara den.
  const kommando = { op: 'bet', ...insats(satsat.snapshot, 2, 1_000), commandId: randomUUID() };
  forsta.ws.send(Buffer.from(JSON.stringify(kommando)), { binary: false }, () => {});
  assert.deepEqual(await forsta.stangd, NEKAD);
  await tva.skicka('bet', insats(satsat.snapshot, 4, 500));
  const efter = await andra.ram(({ snapshot }) => snapshot.bets[4]!.main === 500);
  assert.deepEqual(efter.snapshot.bets[2], { main: 1_000, pp: 0, tp: 0 }, 'meddelandet i kanalen blev ingen insats');
  const igen = await ett.lyssna();
  assert.deepEqual([senaste(igen).snapshot.bets[4]!.main, senaste(igen).snapshot.me.available], [500, SALDO - 1_000]);
  assert.deepEqual(await sparat(k), { kvitton: 4, oppnat: true });

  provaRamarna(forsta, ett.kontoId, 'ettan');
  provaRamarna(igen, ett.kontoId, 'ettan igen');
  provaRamarna(andra, tva.kontoId, 'tvåan');
});

test('det som inte är webbläsarens eget handslag får aldrig 101, och inget kommando utan rätt session och ursprung sparas', async (t) => {
  const k = await nyKedja(t);
  const [ett, chef] = [await k.webblasare('a1'), await k.webblasare('scout')];
  const okandKaka = ett.kaka.replace(/=.*$/, `=${'0'.repeat(64)}`);
  const nekas = async (vad: string, val: Parameters<typeof ett.anslut>[0], status: number): Promise<void> => {
    const anslutning = ett.anslut(val);
    assert.deepEqual([await anslutning.stangd, anslutning.ramar.length], [{ status }, 0], vad);
  };

  // Kanalen nekar själv, utan att fråga spelservern.
  await nekas('en annan väg', { vag: `/shared-room/${BORDET}/command` }, 404);
  await nekas('en fråga i adressen', { vag: `/shared-room/${BORDET}?bord=${ID.bord.bOppet}` }, 404);
  await nekas('spelserverns värd', { huvuden: { host: MOTORNS_VARD } }, 403);
  await nekas('en annan sajt', { huvuden: { origin: ANNAN_SAJT } }, 403);
  await nekas('inget ursprung', { huvuden: { origin: undefined } }, 403);
  await nekas('authorization', { huvuden: { authorization: 'Bearer prov' } }, 403);
  await nekas('x-worker-id', { huvuden: { 'x-worker-id': 'prov' } }, 403);
  await nekas('ett underprotokoll', { huvuden: { 'sec-websocket-protocol': 'prov' } }, 403);
  await nekas('ingen kaka', { huvuden: { cookie: undefined } }, 401);
  // Spelservern nekar, och kanalen lämnar svaret vidare.
  await nekas('en kaka som ingen har fått', { huvuden: { cookie: okandKaka } }, 401);
  assert.deepEqual(await chef.anslut().stangd, { status: 401 }, 'chefens session är ingen spelares');

  // Samma sak för kommandot, genom webben.
  const join = platsen(2);
  const utloggad = [401, 'ej_inloggad'];
  assert.deepEqual(kod(await ett.fraga('join', join, { huvuden: { cookie: undefined } })), utloggad, 'ingen kaka');
  assert.deepEqual(kod(await ett.fraga('join', join, { huvuden: { cookie: okandKaka } })), utloggad, 'en kaka som ingen har fått');
  assert.deepEqual(kod(await chef.fraga('join', join)), utloggad, 'chefens session');
  for (const [vad, huvuden] of Object.entries({
    'en annan sajt': { origin: ANNAN_SAJT, 'sec-fetch-site': 'cross-site' },
    'en annan sajt som säger sig vara samma': { origin: ANNAN_SAJT },
    'inget ursprung': { origin: undefined, 'sec-fetch-site': undefined },
    authorization: { authorization: 'Bearer prov' },
  })) assert.deepEqual(kod(await ett.fraga('join', join, { huvuden })), [403, 'nekad'], vad);

  // Inget av det öppnade bordet, och den som har rätt till det kommer in.
  assert.deepEqual(await sparat(k), { kvitton: 0, oppnat: false });
  const inne = await ett.lyssna();
  assert.deepEqual([inne.ramar[0]!.snapshot.unopened, inne.ramar[0]!.snapshot.owners.every((vem) => vem === null)], [true, true]);
  const satt = await ett.skicka('join', join);
  await inne.ram(({ snapshot }) => snapshot.version >= satt.snapshot.version);
  assert.deepEqual(await sparat(k), { kvitton: 1, oppnat: true });
  provaRamarna(inne, ett.kontoId, 'ettan');
});

test('ett bord hos ett annat bolag svarar som ett bord som inte finns, och ingen ser ett annat bords ramar', async (t) => {
  const k = await nyKedja(t);
  const [ett, b1] = [await k.webblasare('a1'), await k.webblasare('b1')];
  // Handslaget går igenom, för spelaren är inloggad. Sedan stängs anslutningen med skälet, utan en enda ram.
  for (const [vad, vem, bordId, skal] of [
    ['ett annat bolags bord', ett, ID.bord.bOppet, 'nekad'], ['ett bord som inte finns', ett, OKANT_BORD, 'nekad'],
    ['det andra bolagets spelare', b1, BORDET, 'nekad'],
    ['ett pausat spel', ett, ID.bord.pausat, 'spelet_stangt'], ['ett borttaget spel', ett, ID.bord.borttaget, 'spelet_stangt'],
  ] as const) {
    const anslutning = vem.anslut({ bordId });
    assert.deepEqual([await anslutning.stangd, anslutning.ramar.length], [{ kod: 1008, skal }, 0], vad);
    assert.deepEqual(kod(await vem.fraga('join', platsen(2), { bordId })), [403, skal], vad);
  }
  assert.deepEqual([await sparat(k), await sparat(k, ID.bord.bOppet)], [{ kvitton: 0, oppnat: false }, { kvitton: 0, oppnat: false }]);

  // Var och en vid sitt bord: ingen ram bär det andra bordet eller den andra spelaren.
  const [hosA, hosB] = [await ett.lyssna(), b1.anslut({ bordId: ID.bord.bOppet })];
  await hosB.ram(() => true);
  const sattB = await b1.fraga('join', platsen(2), { bordId: ID.bord.bOppet });
  assert.equal(sattB.status, 200, sattB.text);
  await hosB.ram(({ snapshot }) => snapshot.owners[2] === b1.kontoId);
  const sattA = await ett.skicka('join', platsen(3));
  await hosA.ram(({ snapshot }) => snapshot.version >= sattA.snapshot.version);
  for (const [anslutning, bordId, andre] of [[hosA, BORDET, b1], [hosB, ID.bord.bOppet, ett]] as const) {
    assert.ok(anslutning.ramar.length >= 2);
    for (const ram of anslutning.ramar) {
      assert.deepEqual([ram.roomId, ram.snapshot.roomId, JSON.stringify(ram).includes(andre.kontoId)], [bordId, bordId, false]);
    }
  }
});

test('förbi kedjan svarar spelservern bara på hälsan, och huvuden som webbläsaren hittar på tvättas bort', async (t) => {
  const k = await nyKedja(t);
  const ett = await k.webblasare('a1');
  const vag = `/api/shared-room/${BORDET}/command`;
  const kropp = JSON.stringify({ op: 'join', ...platsen(2), commandId: randomUUID() });
  const egna = { host: MOTORNS_VARD, origin: PUBLIK, cookie: ett.kaka, 'content-type': 'application/json' };
  const handslag = {
    ...egna, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': Buffer.alloc(16, 7).toString('base64'),
  };
  // Signerat av någon som inte har hemligheten.
  const annan = lasIngress({ PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: MOTOR, INGRESS_HEMLIGHET: 'en-annan-hemlighet-'.repeat(3) })!;
  const falsk = Object.fromEntries(signera(new Headers(), annan));

  // Rakt till spelserverns port: kakan räcker inte.
  for (const [vad, signatur] of [['osignerat', {}], ['falsk signatur', falsk]] as const) {
    assert.equal((await k.tillSpelservern(vag, { huvuden: { ...egna, ...signatur }, kropp })).status, 421, `${vad}: kommandot`);
    assert.equal((await k.tillSpelservern(`/shared-room/${BORDET}`, { huvuden: { ...handslag, ...signatur } })).status, 421, `${vad}: anslutningen`);
  }
  // Hälsan är öppen, men bara på spelserverns egen värd.
  const halsa = await k.tillSpelservern('/halsa', { huvuden: { host: MOTORNS_VARD } });
  assert.deepEqual([halsa.status, halsa.json()], [200, { lever: true, klar: true, commit: null, coreSha: null }]);
  assert.equal((await k.tillSpelservern('/halsa', { huvuden: { host: PUBLIK_VARD } })).status, 421);
  assert.deepEqual(await sparat(k), { kvitton: 0, oppnat: false });

  // Genom kedjan: en påhittad signatur från webbläsaren byts mot den riktiga, och kanalen skickar bara kakan och ursprunget.
  const pahittat = { ...falsk, 'x-forwarded-for': '203.0.113.7', forwarded: 'host=annan.example.test', 'x-scout-anslutning': 'v1.prov.prov' };
  const anslutning = ett.anslut({ huvuden: pahittat });
  await anslutning.ram(() => true);
  assert.match(String((await anslutning.oppnad)['x-scout-anslutning']), NAMN);
  const svar = await ett.fraga('join', platsen(2), { huvuden: pahittat });
  assert.equal(svar.status, 200, svar.text);
  await anslutning.ram(({ snapshot }) => snapshot.owners[2] === ett.kontoId);
  provaRamarna(anslutning, ett.kontoId, 'ettan');
});

test('spelservern stannar: de anslutna får veta det, inget nytt tas emot, och efter omstarten gäller samma bord och kvitto', async (t) => {
  const k = await nyKedja(t);
  const [ett, tva] = [await k.webblasare('a1'), await k.webblasare('a2')];
  const lyssnare = [await ett.lyssna(), await tva.lyssna()];
  const joinId = randomUUID();
  const satt = await ett.skicka('join', platsen(2), joinId);
  await alla(lyssnare, ({ version }) => version >= satt.snapshot.version);

  // Tjänsten stannar, som när processen blir ombedd att sluta. Porten svarar fortfarande.
  await k.stoppaTjansten();
  assert.deepEqual(await Promise.all(lyssnare.map((en) => en.stangd)), [OMSTART, OMSTART]);
  assert.deepEqual(await ett.anslut().stangd, { status: 503 });
  assert.deepEqual(kod(await ett.fraga('join', platsen(2), { commandId: joinId })), [503, 'inte_igang']);
  assert.deepEqual(kod(await tva.fraga('join', platsen(4))), [503, 'inte_igang']);
  assert.equal(await k.stoppaSpelservern(), 0, 'spelservern stängde sina förbindelser själv');

  // En ny spelserver mot samma databas. Det som inte togs emot finns inte, och det som sparades svarar som förut.
  await k.startaSpelservern();
  const ny = await tva.lyssna();
  const { owners, version } = senaste(ny).snapshot;
  assert.deepEqual([owners[2], owners[4], version], [ett.kontoId, null, satt.snapshot.version]);
  const igen = await ett.skicka('join', platsen(2), joinId);
  assert.deepEqual([igen.replay, igen.result], [true, satt.result]);
  assert.deepEqual(await sparat(k), { kvitton: 1, oppnat: true });
  for (const [nr, en] of [...lyssnare, ny].entries()) provaRamarna(en, nr === 0 ? ett.kontoId : tva.kontoId, `anslutning ${nr}`);
});

test('ett stopp medan ett handslag väntar ger aldrig ett sent 101', async (t) => {
  const k = await nyKedja(t);
  const ett = await k.webblasare('a1');
  const vantar = async (): Promise<boolean> =>
    (await k.bas.admin.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rows.length > 0;
  const fri = async (): Promise<boolean> => !(await vantar());

  // Sessionerna går inte att läsa, så spelservern kan inte svara på handslaget.
  const las = await k.bas.admin.connect();
  let anslutning: Anslutning;
  let stopp: Promise<void>;
  try {
    await las.query('BEGIN');
    await las.query('LOCK TABLE identity.sessions IN ACCESS EXCLUSIVE MODE');
    anslutning = ett.anslut();
    await tills(vantar, 'Handslaget som väntar på sessionen');
    stopp = k.stoppaTjansten();
    // Spelservern bryter handslaget, och kanalen svarar 502. Hinner spelserverns egen gräns på två sekunder före blir det 504.
    const utfall = await anslutning.stangd;
    assert.ok('status' in utfall && [502, 504].includes(utfall.status), JSON.stringify(utfall));
  } finally {
    await las.query('ROLLBACK');
    las.release();
  }
  await stopp;
  // Nu går sessionen att läsa, men det är för sent: ingen ram och inget 101 kommer.
  await tills(fri, 'Läsningen av sessionen');
  assert.equal(anslutning.ramar.length, 0);
  assert.deepEqual(k.logg.filter(({ slag }) => slag === 'bord_ansluten'), []);

  // Sessionen var giltig hela tiden: mot en ny spelserver kommer samma webbläsare in.
  await k.startaSpelservern();
  const inne = await ett.lyssna();
  provaRamarna(inne, ett.kontoId, 'ettan');
});

test('kanalen stänger: webbläsarna får veta det, kommandona går ändå, och en ny kanal visar det som hände under tiden', async (t) => {
  const k = await nyKedja(t);
  const [ett, tva] = [await k.webblasare('a1'), await k.webblasare('a2')];
  const lyssnare = [await ett.lyssna(), await tva.lyssna()];
  const satt = await ett.skicka('join', platsen(2));
  await alla(lyssnare, ({ version }) => version >= satt.snapshot.version);
  const namn = await Promise.all(lyssnare.map(async (en) => (await en.oppnad)['x-scout-anslutning']));

  // Kanalen stänger båda sidorna av varje brygga själv: webbläsarens, och den mot spelservern.
  assert.equal(await k.stangKanalen(), 0, 'kanalen stängde sina förbindelser själv');
  assert.deepEqual(await Promise.all(lyssnare.map((en) => en.stangd)), [KANALEN_STANGD, KANALEN_STANGD]);
  const stangda = (): Loggrad[] => k.logg.filter(({ slag }) => slag === 'bord_stangd');
  await tills(() => stangda().length >= 2, 'Spelserverns två stängda anslutningar');
  assert.deepEqual(stangda().map(({ anslutning, av }) => [anslutning, av]).sort(), namn.map((en) => [en, 'motpart']).sort());

  // Kommandona går genom webben, inte genom kanalen.
  const satsat = await ett.skicka('bet', insats(satt.snapshot, 2, 1_000));
  await k.startaKanalen();
  const ny = await tva.lyssna();
  assert.deepEqual([senaste(ny).snapshot.bets[2]!.main, senaste(ny).snapshot.version], [1_000, satsat.snapshot.version]);
  for (const [nr, en] of [...lyssnare, ny].entries()) provaRamarna(en, nr === 0 ? ett.kontoId : tva.kontoId, `anslutning ${nr}`);
});
