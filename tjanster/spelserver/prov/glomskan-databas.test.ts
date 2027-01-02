// Glömskan från en riktig spelserver: sessionen, raden i databasen, en omstart, två servrar och den riktiga tjänsten Sprites.
// Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { skapaGlomskeko } from '@scout/grund-spelbord';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { type Provperson, provaktor } from '@scout/prov-fixtur/aktor';
import { type Bordsbild, KLOCKTOLERANS_MS } from '@scout/tjanster-sprites/kontrakt';
import { referensen } from '../bordsbild/spelarna.ts';
import { SPRITES } from './bildhjalp.ts';
import { kommandoId } from './hjalp.ts';
import { gaendeKlocka, nyBas, type Provbas, type Provserver, startaSpelserver } from './starta.ts';

const { oppet: BORDET, bOppet: B_BORDET } = ID.bord;
const PLATS = 3;
const ref = (vem: string): string => referensen(SPRITES.referenshemlighet, vem);
const TAGEN = { op: 'glom', utfall: 'tagen' };
type Korad = Record<string, unknown> & { spelare: string; slag: string; klar: boolean; hela: string };

const raderna = async (bas: Provbas): Promise<Korad[]> => (await bas.admin.query<Korad>(
  `SELECT player_ref AS spelare, kind AS slag, next_attempt_at IS NULL AS klar, to_jsonb(f)::text AS hela FROM play.forget_requests f ORDER BY requested_at`)).rows;
async function tills(villkor: () => boolean | Promise<boolean>, vad: string): Promise<void> {
  for (let nr = 0; nr < 1_200; nr++) {
    if (await villkor()) return;
    await vanta(25);
  }
  throw new Error(`${vad} hände aldrig.`);
}

type Mottagen = { vag: string; kropp: Record<string, unknown>; status: number | null };
/** Ledningen till Sprites: minns allt som går genom den. svara är null när Sprites är nere, och vidare är adressen till den riktiga tjänsten. */
async function ledningen(bas: Provbas, vidare?: string) {
  const allt: Mottagen[] = [];
  const val = { uppe: true };
  const server = http.createServer((fraga, svar) => void (async () => {
    const kropp = Buffer.concat(await fraga.toArray()).toString();
    const post: Mottagen = { vag: fraga.url!, kropp: JSON.parse(kropp) as Mottagen['kropp'], status: null };
    allt.push(post);
    if (!val.uppe) return;
    const { authorization = '', 'content-type': typ = '' } = fraga.headers;
    const ratt = vidare ? await fetch(vidare + fraga.url, { method: 'POST', body: kropp, headers: { authorization, 'content-type': typ } }) : Response.json({ klart: true });
    post.status = ratt.status;
    svar.writeHead(ratt.status, { 'content-type': 'application/json' }).end(await ratt.text());
  })().catch(() => svar.destroy()));
  await once(server.listen(0, '127.0.0.1'), 'listening');
  // Bland servrarna, så att den stängs också när något annat faller. Annars lever processen vidare.
  bas.servrar.add(async () => {
    server.closeAllConnections();
    await new Promise((klar) => server.close(klar));
  });
  const glomskor = (): Mottagen[] => allt.filter(({ vag }) => vag.startsWith('/glom/'));
  const bilder = (): Bordsbild[] => allt.filter(({ vag, status }) => vag === '/bordsbild' && status === 200).map(({ kropp }) => kropp as unknown as Bordsbild);
  return { allt, glomskor, bilder, val, sprites: { ...SPRITES, adress: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } };
}

const kakan = async (bas: Provbas, vem: Provperson): Promise<{ cookie: string }> => ({ cookie: (await provaktor(bas, vem)).huvuden.get('cookie')! });
const be = (server: Provserver, huvuden: { cookie?: string }, kropp: Record<string, unknown>, bordId: string = BORDET) =>
  server.fraga(`/api/shared-room/${bordId}/command`, { huvuden, kropp: { op: 'glom', ...kropp } });
async function spela(server: Provserver, huvuden: { cookie: string }, nr: number, op: string, falt: Record<string, unknown> = {}): Promise<Bordslage> {
  const svar = await server.fraga(`/api/shared-room/${BORDET}/command`, { huvuden, kropp: { op, commandId: kommandoId(nr), ...falt } });
  assert.equal(svar.status, 200, `${op}: ${svar.text}`);
  return (svar.json() as Kommandosvar).snapshot;
}
const satt = (server: Provserver, huvuden: { cookie: string }) => spela(server, huvuden, 1, 'join', { memberGen: 0, seats: [PLATS], seatGens: { [PLATS]: 0 } });

test('bara den inloggade glöms, raden finns när svaret kommer, och den skickas efter en omstart', async (t) => {
  const bas = await nyBas(t);
  const ledning = await ledningen(bas);
  ledning.val.uppe = false;
  const val = { klocka: gaendeKlocka(), sprites: ledning.sprites };
  let server = await startaSpelserver(t, bas, val);
  const [ett, annat] = [await kakan(bas, 'a1'), await kakan(bas, 'b1')];
  const kod = (svar: Awaited<ReturnType<typeof be>>): unknown[] => [svar.status, (svar.json() as { kod?: string }).kod];

  for (const vad of ['dealern', 'helt']) {
    assert.deepEqual(kod(await be(server, {}, { vad })), [401, 'ej_inloggad']);
    assert.deepEqual(kod(await be(server, { cookie: `__Host-spelare=${'0'.repeat(64)}` }, { vad })), [401, 'ej_inloggad']);
  }
  for (const falt of [{ bolag: ID.bolag.b }, { dealer: randomUUID() }, { spelare: ref(ID.spelare.b1) }, { kontoId: ID.spelare.b1 }]) {
    assert.deepEqual(kod(await be(server, ett, { vad: 'dealern', ...falt })), [400, 'felformad'], JSON.stringify(falt));
  }
  assert.deepEqual(kod(await be(server, ett, { vad: 'dealern' })), [409, 'NOT_SEATED']);
  // Ett bord hos ett annat bolag och ett påhittat bord ger samma nej.
  for (const bordId of [B_BORDET, randomUUID()]) assert.deepEqual(kod(await be(server, ett, { vad: 'dealern' }, bordId)), [403, 'nekad']);
  assert.deepEqual(await raderna(bas), []);

  await satt(server, ett);
  const svar = await be(server, ett, { vad: 'dealern' });
  const [rad] = await raderna(bas);
  assert.deepEqual([svar.status, svar.json(), rad!.spelare, rad!.slag, rad!.klar], [200, TAGEN, ref(ID.spelare.a1), 'dealer', false]);
  // Den andra sessionen glömmer bara sig själv, vid vilket bord den än står.
  assert.deepEqual((await be(server, annat, { vad: 'helt' })).json(), TAGEN);
  const tryck = await Promise.all(Array.from({ length: 100 }, () => be(server, ett, { vad: 'helt' })));
  assert.ok(tryck.every(({ status }) => status === 200));
  const fore = await raderna(bas);
  assert.deepEqual(fore.map(({ spelare, slag }) => [spelare, slag]), [[ref(ID.spelare.a1), 'dealer'], [ref(ID.spelare.b1), 'player'], [ref(ID.spelare.a1), 'player']]);
  for (const { hela } of fore) for (const konto of [ID.spelare.a1, ID.spelare.b1, 'Provperson']) assert.ok(!hela.includes(konto));

  // Sprites har inte svarat på något. Servern stannar, och den nya skickar det som ligger kvar.
  await server.stang();
  assert.ok((await raderna(bas)).every(({ klar }) => !klar));
  const innan = ledning.glomskor().length;
  ledning.val.uppe = true;
  await bas.admin.query('UPDATE play.forget_requests SET next_attempt_at = now()');
  server = await startaSpelserver(t, bas, val);
  await tills(async () => (await raderna(bas)).every(({ klar }) => klar), 'glömskan efter omstarten');
  const { rows: [bord] } = await bas.admin.query<{ bolag: string; dealer: string }>(
    `SELECT t.operator_id AS bolag, coalesce(s.dealer_id, s.film_dealer_id) AS dealer FROM play.tables t
       JOIN publish.game_versions v ON v.game_id = t.game_id AND v.version = t.game_version
       JOIN studio.scene_versions s ON s.scene_id = v.scene_id AND s.version = v.scene_version WHERE t.id = $1`, [BORDET]);
  assert.deepEqual(ledning.glomskor().slice(innan).map(({ vag, kropp }) => [vag, kropp]), [
    ['/glom/hos-dealer', { ...bord, spelare: ref(ID.spelare.a1) }], ['/glom/spelaren', { spelare: ref(ID.spelare.b1) }], ['/glom/spelaren', { spelare: ref(ID.spelare.a1) }],
  ]);

  // Utan adress svarar servern att tjänsten är avstängd, och rör inte kön.
  await server.stang();
  server = await startaSpelserver(t, bas, { klocka: val.klocka });
  const orord = await raderna(bas);
  for (const vad of ['dealern', 'helt']) assert.deepEqual((await be(server, ett, { vad })).json(), { op: 'glom', utfall: 'avstangd' });
  assert.deepEqual(await raderna(bas), orord);
});

test('två servrar tömmer samma kö, och varje glömska skickas en gång', async (t) => {
  const bas = await nyBas(t);
  const ledning = await ledningen(bas);
  const ko = skapaGlomskeko(bas.som('spelserver'));
  const alla = Array.from({ length: 30 }, (_, nr) => ref(`provkonto-${nr}`));
  for (const spelare of alla) await ko.lagg({ spelare, hos: null });
  const val = { klocka: gaendeKlocka(), sprites: ledning.sprites };
  await Promise.all([startaSpelserver(t, bas, val), startaSpelserver(t, bas, val)]);
  await tills(async () => (await raderna(bas)).every(({ klar }) => klar), 'den tomma kön');
  assert.deepEqual(ledning.glomskor().map(({ kropp }) => kropp['spelare'] as string).toSorted(), alla.toSorted());
});

// Den riktiga tjänsten -------------------------------------------------------------------------------------------------------

/** Sprites som en egen process, så som den startas i drift. Bara klockan är flyttad till fixturens dag. */
async function startaSprites(t: TestContext, bas: Provbas, nu: () => number) {
  const disk = mkdtempSync(join(tmpdir(), 'glomskan-prov-'));
  t.after(() => rmSync(disk, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const klockan = `data:text/javascript,${encodeURIComponent(`const nu = Date.now; Date.now = () => nu() + ${nu() - Date.now()};`)}`;
  const start = fileURLToPath(new URL('./start.ts', import.meta.resolve('@scout/tjanster-sprites/kontrakt')));
  const barn = spawn(process.execPath, ['--import', klockan, start], {
    env: { SYSTEMROOT: process.env['SYSTEMROOT'], PORT: '0', SPRITES_NYCKEL: SPRITES.nyckel, SPRITES_DISK: disk }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
  });
  const slut = once(barn, 'exit');
  bas.servrar.add(async () => {
    barn.kill();
    await slut;
  });
  let port: string | undefined;
  const logg: string[] = [];
  createInterface({ input: barn.stdout }).on('line', (rad) => {
    logg.push(rad);
    port ??= /port (\d+)/.exec(rad)?.[1];
  });
  await tills(() => port !== undefined, 'starten av Sprites');
  const spelarna = join(disk, 'minne', 'spelare');
  return {
    adress: `http://127.0.0.1:${port}`, logg,
    /** Allt som ligger på disken om spelaren, som text. */
    minnet: (spelare: string): string => {
      const mapp = join(spelarna, spelare);
      return existsSync(mapp) ? readdirSync(mapp).map((fil) => readFileSync(join(mapp, fil), 'utf8')).join('\n') : '';
    },
  };
}

test('den riktiga tjänsten: ett minne på disken är borta efter glömskan, och inget gammalt kommer tillbaka', { timeout: 180_000 }, async (t) => {
  const bas = await nyBas(t);
  const klocka = gaendeKlocka();
  const tjanst = await startaSprites(t, bas, klocka.nu);
  const ledning = await ledningen(bas, tjanst.adress);
  // En bild blir ett minne först när den är skickad mer än två sekunder efter tjänstens start.
  await vanta(2_500);
  const val = { klocka, sprites: ledning.sprites };
  let server = await startaSpelserver(t, bas, val);
  const ett = await kakan(bas, 'a1');
  const mig = ref(ID.spelare.a1);
  const iBilden = (bild: Bordsbild | undefined) => bild?.platser.find(({ spelare }) => spelare === mig);

  const { windowId, configVersion: spelversion } = await satt(server, ett);
  await spela(server, ett, 2, 'bet', { windowId, seat: PLATS, field: 'main', chip: 10_000 });
  const { rows: [bord] } = await bas.admin.query<{ state: { game: { shoe: { cards: unknown[] } } } }>('SELECT state FROM play.tables WHERE id = $1', [BORDET]);
  const kort = ['10', '9', 'K', '8'].map((r, nr) => ({ r, s: '♠♦♥♣'[nr], serial: 900 + nr }));
  bord!.state.game.shoe.cards.splice(-4, 4, ...kort.toReversed());
  await bas.admin.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
  const given = await spela(server, ett, 3, 'ready', { windowId });
  await vanta(Math.max(0, given.plan!.turnAt - klocka.nu()));
  await spela(server, ett, 4, 'act', { roundId: given.roundId, turnSeq: given.turnSeq, box: PLATS, handIndex: given.round!.active, action: 'stand' });
  await tills(() => (iBilden(ledning.bilder().at(-1))?.historik.senaste.length ?? 0) > 0, 'bilden med den avgjorda handen');
  const gammal = given.roundId!;

  /** Som spelservern kommer att fråga, om det som syns i den senaste bilden. */
  async function fraga(text: string): Promise<string> {
    const { bolag, dealer, version } = ledning.bilder().at(-1)!;
    const svar = await fetch(`${tjanst.adress}/samtal`, {
      method: 'POST', headers: { authorization: `Bearer ${SPRITES.nyckel}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id: randomUUID(), bolag, bord: BORDET, dealer, spelare: mig, version, spelversion, talaInomMs: 8_000, text }),
    });
    const { text: orden = '' } = (await svar.json()) as { text?: string };
    assert.ok(svar.status === 200 && orden !== '', `dealern var tyst på «${text}»`);
    return orden;
  }
  for (const [nr, vad] of ['dealern', 'helt'].entries()) {
    const sak = ['gröna hattar', 'blåa skor'][nr]!;
    await fraga(`kom ihåg att jag gillar ${sak}`);
    assert.ok((await fraga('minns du mig?')).includes(sak));
    assert.ok(tjanst.minnet(mig).includes(sak));
    assert.equal(tjanst.minnet(mig).includes(gammal), nr === 0, 'handen är ett minne tills den första glömskan');
    const hurDetGick = await fraga('hur har det gått för mig?');

    const fore = ledning.bilder().length;
    assert.deepEqual((await be(server, ett, { vad })).json(), TAGEN);
    await tills(async () => (await raderna(bas)).every(({ klar }) => klar), 'glömskan');
    assert.deepEqual([ledning.glomskor().length, ledning.glomskor().at(-1)!.status], [nr + 1, 200]);
    const gjord = klocka.nu();
    for (const ord of [sak, gammal]) assert.ok(!tjanst.minnet(mig).includes(ord), `${vad}: ${ord}`);
    // Nästa bild är ny nog för att bli ett minne. Den och bilderna före den bär inget från före glömskan.
    await tills(() => ledning.bilder().slice(fore).some((bild) => bild.skickad > gjord + KLOCKTOLERANS_MS && iBilden(bild)), 'bilden efter glömskan');
    for (const bild of ledning.bilder().slice(fore)) assert.ok(!JSON.stringify(iBilden(bild) ?? null).includes(gammal));
    await tills(() => tjanst.minnet(mig) !== '', 'det nya minnet');
    for (const ord of [sak, gammal]) assert.ok(!tjanst.minnet(mig).includes(ord), `${vad}: ${ord} kom tillbaka`);
    assert.ok(!(await fraga('minns du mig?')).includes(sak));
    if (nr === 0) assert.notEqual(await fraga('hur har det gått för mig?'), hurDetGick);
  }

  // Servern stannar direkt efter kvittensen, och den nya är igång medan Sprites fortfarande tar bort spelaren ur varje bild.
  const startaOm = async (): Promise<void> => {
    await server.stang();
    server = await startaSpelserver(t, bas, val);
  };
  await startaOm();
  assert.deepEqual((await be(server, ett, { vad: 'helt' })).json(), TAGEN);
  await tills(async () => (await raderna(bas)).every(({ klar }) => klar), 'glömskan före omstarten');
  const gjord = klocka.nu();
  await startaOm();
  await tills(() => ledning.bilder().some((bild) => bild.skickad > gjord + KLOCKTOLERANS_MS && iBilden(bild)), 'bilden efter omstarten');
  await fraga('minns du mig?');
  assert.ok(!tjanst.logg.join().includes(mig));
});
