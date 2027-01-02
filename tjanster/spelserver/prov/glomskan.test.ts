// Glömskan vid ett bord i minnet: kommandot, kön, omförsöken, historiken och rundan som inte märker något.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { FORSTA_VANTAN_MS } from '@scout/grund-spelbord';
import { ID } from '@scout/prov-fixtur';
import { type Bordsbild, KLOCKTOLERANS_MS, provaGlomHosDealer, provaGlomSpelaren } from '@scout/tjanster-sprites/kontrakt';
import { NY_BILD_EFTER_MS } from '../bordsbild/bordsbilder.ts';
import { referensen } from '../bordsbild/spelarna.ts';
import { MINST_MELLAN_MS } from '../glomska/glomskan.ts';
import { SANDARTIDER } from '../glomska/sandaren.ts';
import { type Bildbord, bildbord, type Bildval, DEALERN, klart, SPRITES } from './bildhjalp.ts';
import { spelaren, START, varv } from './hjalp.ts';

const { a1: ETT, a2: TVA } = ID.spelare;
const A_BORDET = ID.bord.oppet;
const B_BORDET = ID.bord.pausat;
const ref = (vem: string): string => referensen(SPRITES.referenshemlighet, vem);
const hosA = { bolag: ID.bolag.a, dealer: DEALERN };
const tagen = { op: 'glom', utfall: 'tagen' };
const aldrig = (): Promise<Response> => new Promise(() => {});
const felen = (b: Bildbord) => b.logg.map((rad) => JSON.parse(rad) as Record<string, unknown>).filter(({ slag }) => slag === 'glomska_fel');

/** Låter tiden gå utan att bordets klocka varvar: bara bilden och glömskan har timrar. */
async function gar(b: Bildbord, ms: number): Promise<void> {
  for (let gatt = 0; gatt < ms; gatt += 500) {
    b.tid.stega(Math.min(500, ms - gatt));
    await varv();
  }
}
/** En hel hand, från insatsen till att den har visats avgjord i en bild. Spelaren vinner med 20 mot 17. */
async function spelaHand(b: Bildbord, vem = ETT, plats = 3, vid: { bordId?: string } = {}): Promise<string> {
  await b.satsa(vem, plats, 10_000, vid);
  b.laggSko(['10♠', '9♦', 'K♥', '8♣'], vid);
  await b.klar(vem, vid);
  await b.till(async () => (await b.lage(vem, vid)).plan!.turnAt <= b.tid.nu());
  await b.gor(vem, 'stand', vid);
  const bordId = vid.bordId ?? A_BORDET;
  await b.till(() => b.bilder.findLast(({ bord }) => bord === bordId)?.fas === 'avgjord', 'den avgjorda bilden');
  return b.bilder.findLast(({ bord }) => bord === bordId)!.runda!;
}
const nastaFonster = (b: Bildbord, vid: { bordId?: string } = {}) => b.till(async () => (await b.lage(ETT, vid)).phase === 'bets');
/** Spelarens historik i bilden, eller null när spelaren inte är med i den. */
const rundor = (bild: Bordsbild | undefined, vem = ETT): string[] | null =>
  bild?.platser.find(({ spelare }) => spelare === ref(vem))?.historik.senaste.map(({ runda }) => runda) ?? null;
const senast = (b: Bildbord, bordId = A_BORDET) => b.bilder.findLast(({ bord }) => bord === bordId);

async function satt(t: TestContext, val: Bildval = {}): Promise<Bildbord> {
  const b = await bildbord(t, val);
  await b.satt(ETT, [3]);
  return b;
}

// Kommandot ----------------------------------------------------------------------------------------------------------------

test('hos dealern bär bordets bolag och dealer, helt bär bara referensen, och båda följer kontraktet', async (t) => {
  const b = await satt(t);
  assert.deepEqual(await b.glom(ETT, 'dealern'), tagen);
  assert.deepEqual(await b.glom(ETT, 'helt'), tagen);
  assert.deepEqual(b.glomskor.map(({ vag, kropp }) => ({ vag, kropp })), [
    { vag: '/glom/hos-dealer', kropp: { ...hosA, spelare: ref(ETT) } }, { vag: '/glom/spelaren', kropp: { spelare: ref(ETT) } },
  ]);
  assert.ok(provaGlomHosDealer(b.glomskor[0]!.kropp).ok && provaGlomSpelaren(b.glomskor[1]!.kropp).ok);
  assert.equal(b.kon.vantar(), 0);
  for (const hemligt of [ETT, ref(ETT), 'Provperson', SPRITES.nyckel, SPRITES.referenshemlighet]) assert.ok(!b.logg.join().includes(hemligt), hemligt);
});

test('begäran får inte nämna vem eller var, och inget skrivs när den gör det', async (t) => {
  const b = await satt(t);
  for (const falt of [
    { spelare: ref(TVA) }, { referens: ref(TVA) }, { kontoId: TVA }, { bolag: ID.bolag.b }, { dealer: DEALERN }, { hos: hosA }, { commandId: ref(ETT) }, { vad: 'alla' },
    { vad: undefined }, { vad: ['helt'] },
  ]) await assert.rejects(b.glom(ETT, 'dealern', falt), { kod: 'felformad', status: 400 }, JSON.stringify(falt));
  assert.deepEqual([b.kon.rader(), b.glomskor], [[], []]);
});

test('hos dealern kräver en plats vid just det bordet. Helt gör det inte', async (t) => {
  const b = await satt(t);
  await assert.rejects(b.glom(TVA, 'dealern'), { kod: 'NOT_SEATED', status: 409 });
  await assert.rejects(b.glom(ETT, 'dealern', { bordId: B_BORDET }), { kod: 'NOT_SEATED' });
  assert.deepEqual(b.kon.rader(), []);
  assert.deepEqual(await b.glom(TVA, 'helt'), tagen);
  assert.deepEqual(b.glomskor.map(({ kropp }) => kropp), [{ spelare: ref(TVA) }]);
  assert.deepEqual(felen(b), [], 'ett nej till spelaren loggas inte');
});

test('raden är skriven innan svaret går, och ett fel i databasen är inget ja och ingen spärr', async (t) => {
  const handelser: string[] = [];
  let skriva = Promise.withResolvers<void>();
  const b = await satt(t, {
    medKo: (ko) => ({
      ...ko,
      async lagg(glomska) {
        await skriva.promise;
        const rad = await ko.lagg(glomska);
        handelser.push('raden');
        return rad;
      },
    }),
  });
  const svaret = b.tjanst.glom(spelaren({ kontoId: ETT }), A_BORDET, { op: 'glom', vad: 'dealern' }).then((svar) => {
    handelser.push('svaret');
    return svar;
  });
  await varv(20);
  assert.deepEqual([handelser, b.kon.rader(), b.glomskor], [[], [], []], 'inget svar utan en rad');
  skriva.resolve();
  assert.deepEqual([await svaret, handelser], [tagen, ['raden', 'svaret']]);

  skriva = Promise.withResolvers();
  const faller = assert.rejects(b.glom(ETT, 'helt'), { code: '57014' });
  skriva.reject(Object.assign(new Error('databasen'), { code: '57014' }));
  await faller;
  assert.deepEqual(felen(b).map(({ orsak, kod, form }) => [orsak, kod, form]), [['begaran', '57014', 'helt']]);
  skriva = Promise.withResolvers();
  skriva.resolve();
  assert.deepEqual(await b.glom(ETT, 'helt'), tagen);
});

test('hundra tryck ger en rad och ett anrop, och nästa begäran får komma efter en stund', async (t) => {
  let skrivna = 0;
  const b = await satt(t, { medKo: (ko) => ({ ...ko, lagg: (glomska) => (skrivna++, ko.lagg(glomska)) }) });
  const samtidiga = await Promise.all(Array.from({ length: 100 }, () => b.glom(ETT, 'dealern')));
  assert.ok(samtidiga.every((svar) => svar.utfall === 'tagen'));
  b.tid.stega(1_000);
  for (let nr = 0; nr < 100; nr++) assert.deepEqual(await b.glom(ETT, 'dealern'), { op: 'glom', utfall: 'nyss', igenOmMs: MINST_MELLAN_MS - 1_000 });
  assert.deepEqual([skrivna, b.kon.rader().length, b.glomskor.length], [1, 1, 1]);
  // Ett annat slag och en annan spelare har sin egen tid.
  assert.deepEqual([await b.glom(ETT, 'helt'), await b.glom(TVA, 'helt')], [tagen, tagen]);
  await gar(b, MINST_MELLAN_MS - 1_000);
  assert.deepEqual(await b.glom(ETT, 'dealern'), tagen);
  assert.deepEqual([skrivna, b.kon.rader().length], [4, 3]);
});

test('utan Sprites svarar kommandot avstängt: ingen kö skapas, inget läses och inget skickas', async (t) => {
  const b = await satt(t, { sprites: null, medKo: () => assert.fail('kön rördes') });
  for (const vad of ['dealern', 'helt']) assert.deepEqual(await b.glom(ETT, vad), { op: 'glom', utfall: 'avstangd' });
  await assert.rejects(b.glom(ETT, 'alla'), { kod: 'felformad' });
  assert.deepEqual([b.glomskor, b.bilder], [[], []]);
});

test('vid ett bord vars scen saknar dealer finns inget att glömma hos dealern', async (t) => {
  const b = await satt(t, { lasVersionensDealer: async () => null });
  assert.deepEqual(await b.glom(ETT, 'dealern'), { op: 'glom', utfall: 'avstangd' });
  assert.deepEqual([b.glomskor, b.kon.rader()], [[], []]);
});

// Sändaren --------------------------------------------------------------------------------------------------------------------

test('fel status, tystnad, skräp, ett brutet svar och ett sent svar ger samma glömska igen, allt glesare, tills den är gjord', async (t) => {
  const svaren: (() => Response | Promise<Response>)[] = [
    () => new Response('fel', { status: 500 }), aldrig, () => new Response('\u0000{'), () => Response.json({ klart: false }),
    () => Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error('reset'), { code: 'ECONNRESET' }) })),
    () => new Promise((klar) => setTimeout(() => klar(klart()), SANDARTIDER.anropMs - 500)),
  ];
  const b = await satt(t, { glom: () => svaren[b.glomskor.length - 1]!() });
  await b.glom(ETT, 'dealern');
  for (let nr = 0; nr < 1_000 && b.kon.vantar() > 0; nr++) await gar(b, 500);
  assert.deepEqual([b.kon.vantar(), b.glomskor.length], [0, svaren.length]);
  assert.ok(b.glomskor.every(({ vag, kropp }) => vag === '/glom/hos-dealer' && (kropp as { spelare: string }).spelare === ref(ETT)));
  const mellan = b.glomskor.slice(1).map(({ vid }, nr) => vid - b.glomskor[nr]!.vid);
  for (const [nr, ms] of mellan.entries()) {
    const vantan = FORSTA_VANTAN_MS * 2 ** nr;
    assert.ok(ms >= vantan && ms <= vantan + SANDARTIDER.varvMs + 1_000, `försök ${nr + 2} kom efter ${ms} ms, väntat ${vantan}`);
  }
  assert.deepEqual(new Set(felen(b).map(({ orsak }) => orsak)), new Set(['status', 'tidsgrans', 'trasigt_svar', 'nas_inte']));
  const [klar] = b.logg.map((rad) => JSON.parse(rad) as Record<string, unknown>).filter(({ slag }) => slag === 'glomska');
  assert.deepEqual([klar!.form, klar!.bolagId, klar!.dealerId, klar!.forsok], ['hos_dealern', ID.bolag.a, DEALERN, svaren.length]);
  await gar(b, 60_000);
  assert.equal(b.glomskor.length, svaren.length, 'en gjord glömska skickas inte igen');
});

test('ett anrop tar slut innan någon annan server får ta samma rad', () => {
  assert.ok(SANDARTIDER.anropMs < FORSTA_VANTAN_MS);
});

test('en nekad form loggas, skjuts upp länge och stoppar inte de andra i kön', async (t) => {
  const b = await satt(t, { glom: (vag) => (vag === '/glom/hos-dealer' ? Response.json({ fel: 'form' }, { status: 400 }) : klart()) });
  await b.glom(ETT, 'dealern');
  await b.glom(ETT, 'helt');
  await gar(b, 60_000);
  assert.deepEqual(b.glomskor.map(({ vag }) => vag), ['/glom/hos-dealer', '/glom/spelaren']);
  assert.deepEqual(felen(b).map(({ orsak, status }) => [orsak, status]), [['felbyggd', 400]]);
  assert.equal(b.kon.rader().find(({ hos }) => hos)!.nasta, START + SANDARTIDER.felbyggdMs, 'raden är kvar');
});

test('en nyckel som nekas loggas högst en gång i minuten, och raden står kvar tills nyckeln är rätt', async (t) => {
  let nekas = true;
  const b = await satt(t, { glom: () => (nekas ? Response.json({}, { status: 401 }) : klart()) });
  for (const vem of [ETT, TVA]) await b.glom(vem, 'helt');
  await gar(b, 59_000);
  assert.ok(b.glomskor.length >= 4);
  assert.deepEqual(felen(b).map(({ orsak, status, antal }) => [orsak, status, antal]), [['nyckeln_nekas', 401, 1]]);
  nekas = false;
  await gar(b, 60_000);
  assert.deepEqual([b.kon.vantar(), b.kon.rader().length], [0, 2]);
});

test('stängningen väntar inte på Sprites, och raden ligger kvar', async (t) => {
  let slapp: (svar: Response) => void = () => {};
  const b = await satt(t, { glom: () => new Promise((svara) => (slapp = svara)) });
  await b.glom(ETT, 'helt');
  assert.equal(b.glomskor.length, 1);
  let stangd = false;
  const stopp = b.tjanst.stang().then(() => (stangd = true));
  for (let nr = 0; nr < 50 && !stangd; nr++) await varv();
  const utanSvar = stangd;
  slapp(klart());
  await stopp;
  assert.ok(utanSvar, 'tjänsten stängdes medan anropet hängde');
  assert.deepEqual([b.kon.vantar(), felen(b)], [1, []]);
  await assert.rejects(b.glom(ETT, 'dealern'), { kod: 'inte_igang' });
});

// Historiken ------------------------------------------------------------------------------------------------------------------

test('efter glömskan börjar historiken om hos den dealern i det bolaget, och bara nya händer kommer med', async (t) => {
  const b = await satt(t);
  await b.satt(TVA, [5]);
  await b.satt(ETT, [3], { bordId: B_BORDET });
  const [gammal, hosB] = [await spelaHand(b), await spelaHand(b, ETT, 3, { bordId: B_BORDET })];
  assert.deepEqual([rundor(senast(b)), rundor(senast(b, B_BORDET))], [[gammal], [hosB]]);
  const fore = b.bilder.length;
  await b.glom(ETT, 'dealern');
  await b.till(() => b.bilder.slice(fore).some(({ bord }) => bord === A_BORDET), 'en ny bild');
  assert.deepEqual(senast(b)!.platser.find(({ spelare }) => spelare === ref(ETT))!.historik, { senaste: [], sittning: { hander: 0, netto: 0 } });
  await nastaFonster(b);
  const ny = await spelaHand(b);
  assert.deepEqual(rundor(senast(b)), [ny]);
  await nastaFonster(b, { bordId: B_BORDET });
  await spelaHand(b, ETT, 3, { bordId: B_BORDET });
  assert.ok(rundor(senast(b, B_BORDET))?.includes(hosB), 'det andra bolaget är orört');
  assert.ok(b.bilder.slice(fore).every((bild) => bild.bord !== A_BORDET || !rundor(bild)?.includes(gammal)));

  // Den andra glömskan gäller överallt.
  const innan = b.bilder.length;
  await b.glom(ETT, 'helt');
  await b.till(() => [A_BORDET, B_BORDET].every((bordId) => b.bilder.slice(innan).some(({ bord }) => bord === bordId)), 'nya bilder av båda borden');
  assert.deepEqual([rundor(senast(b)), rundor(senast(b, B_BORDET))], [[], []]);
});

test('en bild som väntar när glömskan kommer skickas aldrig, och den som är på väg är äldre än glömskan', async (t) => {
  const svaren: (() => void)[] = [];
  let hall = false;
  const b = await satt(t, { svara: () => (hall ? new Promise((klar) => svaren.push(() => klar(klart()))) : klart()) });
  const gammal = await spelaHand(b);
  await nastaFonster(b);
  await b.ga(1_000);
  hall = true;
  await b.satsa(ETT, 3, 1_000);
  b.tid.stega(5);
  await b.satsa(ETT, 3, 1_000);
  assert.equal(svaren.length, 1, 'en bild är på väg, och nästa väntar');
  b.tid.stega(5);
  await b.glom(ETT, 'dealern');
  const { skriven } = b.kon.rader()[0]!;
  hall = false;
  svaren[0]!();
  await b.ga(5_000);
  const medGammal = b.bilder.filter((bild) => rundor(bild)?.includes(gammal));
  assert.ok(medGammal.length > 0 && medGammal.every(({ skickad }) => skickad < skriven), 'Sprites kastar en bild som inte är nyare');
  assert.equal(senast(b)!.platser[0]!.insats, 2_000, 'den nya bilden visar den senaste insatsen');
  assert.deepEqual(rundor(senast(b)), []);
});

test('svarar kön sent medan en annan server glömmer spelaren bär bilden tiden då bordet lästes, inte då den gick', async (t) => {
  const slappt = Promise.withResolvers<void>();
  let hallNasta = false;
  let sandarvarv = 0;
  const b = await satt(t, {
    medKo: (ko) => ({
      ...ko,
      // Kön är läst innan svaret hålls, så bilden vet inget om det som skrivs under tiden.
      async nya() {
        const rader = await ko.nya();
        if (hallNasta) {
          hallNasta = false;
          await slappt.promise;
        }
        return rader;
      },
      // Bara sändaren städar.
      stada: () => (sandarvarv++, ko.stada()),
    }),
  });
  const gammal = await spelaHand(b);
  await nastaFonster(b);
  // Börja precis efter ett av sändarens varv: nästa läser kön och börjar om historiken först när den här bilden har gått.
  const forra = sandarvarv;
  await b.till(() => sandarvarv > forra, 'sändarens varv');
  hallNasta = true;
  await b.satsa(ETT, 3, 1_000);
  assert.equal(hallNasta, false, 'bilden väntar på kön');
  const fore = b.bilder.length;
  await gar(b, 50);
  const { skriven } = await b.kon.ko.lagg({ spelare: ref(ETT), hos: hosA });
  await gar(b, 2 * KLOCKTOLERANS_MS);
  assert.equal(b.bilder.length, fore);
  slappt.resolve();
  await varv();
  const medGammal = b.bilder.slice(fore).filter((bild) => rundor(bild)?.includes(gammal));
  assert.equal(medGammal.length, 1, 'bilden visste inget om glömskan');
  assert.ok(medGammal[0]!.skickad <= skriven + KLOCKTOLERANS_MS, `Sprites sparar en bild som säger sig vara ${medGammal[0]!.skickad - skriven} ms nyare än glömskan`);
  await gar(b, SANDARTIDER.varvMs);
  assert.deepEqual(rundor(senast(b)), []);
});

test('en hand som blev klar medan bordet lästes räknas inte in efter glömskan', async (t) => {
  let hall: Promise<void> | null = null;
  const b = await satt(t, { medKo: (ko) => ({ ...ko, nya: async () => (await hall, ko.nya()) }) });
  await b.satsa(ETT, 3);
  b.laggSko(['10♠', '9♦', 'K♥', '8♣']);
  await b.klar(ETT);
  const slappt = Promise.withResolvers<void>();
  await b.till(async () => (await b.lage(ETT)).plan!.endAt <= b.tid.nu() + 250);
  // Bilden av spelarens tur har läst bordet, där handen inte är klar än, och väntar på kön.
  hall = slappt.promise;
  await b.ga(500);
  const fore = b.bilder.length;
  await b.gor(ETT, 'stand');
  await b.till(async () => (await b.lage(ETT)).me.lastSettlement !== null && (await b.lage(ETT)).plan!.endAt <= b.tid.nu());
  assert.equal(b.bilder.length, fore);
  await b.glom(ETT, 'dealern');
  hall = null;
  slappt.resolve();
  await b.ga(2_000);
  assert.ok(b.bilder.length > fore);
  for (const bild of b.bilder.slice(fore)) assert.deepEqual(rundor(bild), []);
});

test('när Sprites har glömt går en bild till, så sent att spelaren får vara med i den', async (t) => {
  const b = await satt(t);
  await gar(b, 1_000);
  await b.glom(ETT, 'helt');
  const gjord = b.glomskor[0]!.vid;
  await gar(b, NY_BILD_EFTER_MS - 500);
  assert.ok(b.bilder.every(({ skickad }) => skickad <= gjord + KLOCKTOLERANS_MS));
  const fore = b.bilder.length;
  await gar(b, 1_000);
  assert.deepEqual([b.bilder.length, senast(b)!.skickad > gjord + 2 * KLOCKTOLERANS_MS], [fore + 1, true]);
  assert.equal(senast(b)!.platser[0]!.spelare, ref(ETT));
});

test('stannar servern direkt efter kvittensen skickar den nya servern bilden som spelaren är med i, utan något nytt kommando', async (t) => {
  const forra = await satt(t);
  await gar(forra, 1_000);
  await forra.glom(ETT, 'helt');
  const gjord = forra.glomskor[0]!.vid;
  await forra.tjanst.stang();
  assert.deepEqual([forra.kon.vantar(), forra.kon.rader().length], [0, 1], 'kvittensen är skriven');
  await gar(forra, 500);

  const b = await bildbord(t, { bredvid: forra });
  assert.ok(b.bilder.length > 0 && b.bilder.every(({ skickad }) => skickad <= gjord + KLOCKTOLERANS_MS), 'Sprites tar bort spelaren ur de första bilderna');
  const fore = b.bilder.length;
  await gar(b, NY_BILD_EFTER_MS);
  assert.deepEqual([b.bilder.length, senast(b)!.skickad > gjord + 2 * KLOCKTOLERANS_MS, rundor(senast(b))], [fore + 1, true, []]);
  assert.deepEqual(b.glomskor, [], 'glömskan skickas inte en gång till');
  await gar(b, 60_000);
  assert.equal(b.bilder.length, fore + 1, 'en bild räcker');
});

test('stannar servern efter kvittensen skickar en annan server, som redan var igång, bilden i stället', async (t) => {
  const ena = await satt(t);
  const andra = await bildbord(t, { bredvid: ena });
  // Den andra serverns nästa varv kommer en sekund efter glömskan.
  await gar(andra, SANDARTIDER.varvMs - 1_000);
  await ena.glom(ETT, 'helt');
  const gjord = ena.glomskor[0]!.vid;
  await ena.tjanst.stang();
  const fore = andra.bilder.length;
  await gar(andra, 1_000);
  assert.deepEqual(andra.bilder.slice(fore).map(({ skickad }) => skickad <= gjord + KLOCKTOLERANS_MS), [true], 'bilden när historiken börjar om är för tidig');
  await gar(andra, SANDARTIDER.varvMs + NY_BILD_EFTER_MS);
  assert.deepEqual([andra.bilder.length, senast(andra)!.skickad > gjord + 2 * KLOCKTOLERANS_MS, rundor(senast(andra))], [fore + 2, true, []]);
  assert.deepEqual(andra.glomskor, []);
});

/** Det Sprites har kvar av spelaren: den senaste bilden från alla servrar, om den inte är så tidig att Sprites tog bort spelaren ur den. */
function tillbaka(gjord: number, ...servrar: readonly Bildbord[]): boolean {
  const sist = servrar.flatMap(({ bilder }) => bilder).filter(({ bord }) => bord === A_BORDET).reduce((a, b) => (b.version >= a.version ? b : a));
  return sist.skickad > gjord + KLOCKTOLERANS_MS && rundor(sist) !== null;
}
/** Inget händer vid bordet. Spelaren är i bilden, och ingen server skickar den om och om igen. */
async function stillaMedSpelaren(gjord: number, ...servrar: readonly Bildbord[]): Promise<void> {
  assert.ok(tillbaka(gjord, ...servrar), 'spelaren är tillbaka i bilden');
  const antal = servrar.map(({ bilder }) => bilder.length);
  await gar(servrar[0]!, 60_000);
  assert.deepEqual(servrar.map(({ bilder }) => bilder.length), antal, 'sedan är det tyst');
}

test('svarar Sprites på en för tidig bild först när den nya ska gå, går den nya ändå', async (t) => {
  let hall: Promise<void> | null = null;
  const b = await satt(t, { svara: async () => (await hall, klart()) });
  await b.glom(ETT, 'helt');
  const gjord = b.glomskor[0]!.vid;
  await gar(b, KLOCKTOLERANS_MS - 100);
  const slappt = Promise.withResolvers<void>();
  hall = slappt.promise;
  await b.satsa(ETT, 3, 1_000);
  const fore = b.bilder.length;
  assert.ok(senast(b)!.skickad <= gjord + KLOCKTOLERANS_MS, 'Sprites tar bort spelaren ur bilden som är på väg');
  await gar(b, NY_BILD_EFTER_MS - KLOCKTOLERANS_MS + 200);
  assert.equal(b.bilder.length, fore, 'den nya bilden väntar på svaret');
  hall = null;
  slappt.resolve();
  await varv();
  assert.equal(b.bilder.length, fore + 1);
  await stillaMedSpelaren(gjord, b);
});

test('hänger databasen mitt i en läsning tills den nya bilden ska gå, läses bordet om', async (t) => {
  let hall: Promise<void> | null = null;
  const b = await satt(t, {
    medKo: (ko) => ({
      ...ko,
      async nya() {
        const vanta = hall;
        hall = null;
        await vanta;
        return ko.nya();
      },
    }),
  });
  await b.glom(ETT, 'helt');
  const gjord = b.glomskor[0]!.vid;
  await gar(b, 1_000);
  const slappt = Promise.withResolvers<void>();
  hall = slappt.promise;
  await b.satsa(ETT, 3, 1_000);
  const fore = b.bilder.length;
  assert.equal(hall, null, 'bilden har läst bordet och väntar på kön');
  await gar(b, NY_BILD_EFTER_MS - 900);
  assert.equal(b.bilder.length, fore);
  slappt.resolve();
  await varv(20);
  await stillaMedSpelaren(gjord, b);
});

test('hänger den första läsningen efter en omstart tills den nya bilden ska gå, läses bordet om', async (t) => {
  const forra = await satt(t);
  await forra.glom(ETT, 'helt');
  const gjord = forra.glomskor[0]!.vid;
  await forra.tjanst.stang();
  await gar(forra, 500);
  // Dealern läses efter bordet. Innan den första bilden har gått vet servern inte vilka som sitter där.
  const slappt = Promise.withResolvers<void>();
  const b = await bildbord(t, { bredvid: forra, lasVersionensDealer: async () => (await slappt.promise, DEALERN) });
  await gar(b, NY_BILD_EFTER_MS + 100);
  assert.deepEqual(b.bilder, []);
  slappt.resolve();
  await varv(20);
  await stillaMedSpelaren(gjord, b);
});

test('två servrar mot samma bord: den sista bilden har spelaren, också när den andra servern får sena svar', async (t) => {
  const svaren: (() => void)[] = [];
  let hall = false;
  const andra = await satt(t, { svara: () => (hall ? new Promise((klar) => svaren.push(() => klar(klart()))) : klart()) });
  const ena = await bildbord(t, { bredvid: andra });
  // Den andra serverns nästa varv kommer 1,7 sekunder efter glömskan, och då beställer den sin egen nya bild.
  await gar(ena, SANDARTIDER.varvMs - 1_700);
  await ena.glom(ETT, 'helt');
  const gjord = ena.glomskor[0]!.vid;
  hall = true;
  await gar(ena, 1_700);
  await andra.satsa(ETT, 3, 1_000);
  assert.equal(svaren.length, 1, 'en bild är på väg, och nästa väntar');
  await gar(ena, 2_900);
  assert.ok(tillbaka(gjord, ena), 'den första serverns nya bild har gått');
  svaren[0]!();
  await varv();
  assert.ok(!tillbaka(gjord, ena, andra), 'den andra serverns bild är senare men läst för tidigt');
  await gar(ena, 2_000);
  assert.equal(svaren.length, 2, 'dess nya bild väntar på svaret');
  hall = false;
  svaren[1]!();
  await varv();
  await stillaMedSpelaren(gjord, ena, andra);
});

test('en glömska som en annan server har skrivit börjar om historiken också här, utan att något händer vid bordet', async (t) => {
  const b = await satt(t);
  const gammal = await spelaHand(b);
  assert.deepEqual(rundor(senast(b)), [gammal]);
  await b.kon.ko.lagg({ spelare: ref(ETT), hos: hosA });
  await gar(b, SANDARTIDER.varvMs);
  assert.deepEqual(rundor(senast(b)), []);
});

test('går kön inte att läsa skickas ingen bild, och efter en lång lucka börjar alla historiker om', async (t) => {
  let trasig = false;
  const b = await satt(t, {
    medKo: (ko) => ({ ...ko, nya: () => (trasig ? Promise.reject(Object.assign(new Error('databasen'), { code: '57P01' })) : ko.nya()) }),
  });
  const gammal = await spelaHand(b);
  await nastaFonster(b);
  trasig = true;
  const fore = b.bilder.length;
  await b.satt(TVA, [5]);
  await gar(b, 20_000);
  assert.equal(b.bilder.length, fore);
  assert.ok(felen(b).some(({ orsak, kod }) => orsak === 'kon' && kod === '57P01'));
  trasig = false;
  await b.ga(6_000);
  assert.deepEqual([senast(b)!.platser.length, rundor(senast(b))], [2, [gammal]], 'en kort lucka tar inget');
  trasig = true;
  // Spelaren hörs av hela tiden, annars släpper bordet platsen.
  for (let gatt = 0; gatt < 310_000; gatt += 10_000) {
    await gar(b, 10_000);
    await b.skicka(ETT, 'refill');
  }
  trasig = false;
  await b.ga(6_000);
  assert.deepEqual(rundor(senast(b)), []);
});

// Rundan ------------------------------------------------------------------------------------------------------------------------

test('en pågående runda har samma tider, utfall och saldo när spelaren glöms mitt i den, vad Sprites än svarar', async (t) => {
  async function spela(t2: TestContext, glom: Bildval['glom'] | null): Promise<unknown> {
    const b = await satt(t2, glom ? { glom } : {});
    await b.satsa(ETT, 3);
    b.laggSko(['6♠', '10♦', '5♥', '7♣', '10♠']);
    await b.klar(ETT);
    if (glom) await b.glom(ETT, 'helt');
    await b.till(async () => (await b.lage(ETT)).plan!.turnAt <= b.tid.nu());
    if (glom) await b.glom(ETT, 'dealern');
    await b.gor(ETT, 'double');
    const tider = [b.tid.nu() - START];
    for (const fas of ['settled', 'bets']) {
      await b.till(async () => (await b.lage(ETT)).phase === fas);
      tider.push(b.tid.nu() - START);
    }
    assert.equal(b.kon.rader().length, glom ? 2 : 0);
    const { ledger, settlements, rundor: rader, audit, balance } = b.kontroll;
    return { tider, kvitto: (await b.lage(ETT)).me.lastSettlement, saldo: balance(ETT), ledger: ledger(), avrakningar: settlements(), rundor: rader(), kedja: audit().length };
  }
  let facit: unknown;
  await t.test('utan glömska', async (t2) => {
    facit = await spela(t2, null);
    assert.equal((facit as { saldo: number }).saldo, 120_000);
  });
  for (const [namn, glom] of Object.entries({ 'gjord': klart, 'ett fel': () => new Response('', { status: 500 }), 'inget svar': aldrig })) {
    await t.test(namn, { timeout: 30_000 }, async (t2) => assert.deepEqual(await spela(t2, glom), facit));
  }
});
