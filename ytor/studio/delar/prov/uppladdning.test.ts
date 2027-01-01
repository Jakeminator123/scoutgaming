import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { TILLATNA } from '../../filrutter.ts';
import { skapaUppladdning, type Uppladdningssteg, valbara, type Verktyg } from '../uppladdning.ts';

const TYP = 'model/gltf-binary';
const NAMN = 'hemligt-namn.glb';
const INNEHALL = 'en påhittad docka';
const SHA = createHash('sha256').update(INNEHALL).digest('hex');
const FIL = { id: 'fil-1', sha256: SHA, bytes: Buffer.byteLength(INNEHALL), typ: TYP };
const TILLSTAND = { id: 'tillstand-1', adress: '/lokala-filer/lager/x?signatur=y', huvuden: { 'content-type': TYP }, gallerTill: '2027-01-01T00:00:00.000Z' };
const NEUTRAL = { slag: 'dockor', person: null } as const;
const VAG = { tillstand: '/studio/api/filer/tillstand', klar: '/studio/api/filer/tillstand-1/klar' };

const docka = (namn = NAMN, typ = ''): File => new File([INNEHALL], namn, { type: typ });
const nej = (status: number, kod: string) => () => Promise.resolve(Response.json({ kod, begaran: 'b' }, { status }));
const bruten = () => Promise.reject(new TypeError(`nätet bröts för ${NAMN}`));

type Svarare = () => Promise<Response>;
/** En påhittad server. Varje slutanrop tar nästa svar i listan, och sedan ett ja. */
function riggad({ tillstand = () => Promise.resolve(Response.json(TILLSTAND)), klar = [], ...verktyg }: { tillstand?: Svarare; klar?: Svarare[] } & Partial<Verktyg> = {}) {
  const anrop: { vag: string; metod: unknown; kropp: unknown }[] = [];
  const sant: { adress: string; huvuden: unknown; innehall: string }[] = [];
  const steg: Uppladdningssteg[] = [];
  const pauser: number[] = [];
  const uppladdning = skapaUppladdning({
    visa: (nytt) => steg.push(nytt),
    hamta: (vag, val) => {
      anrop.push({ vag: String(vag), metod: val?.method, kropp: JSON.parse(String(val?.body)) });
      if (vag === VAG.tillstand) return tillstand();
      return (klar.shift() ?? (() => Promise.resolve(Response.json({ fil: FIL }))))();
    },
    sand: async ({ adress, huvuden, fil, forlopp }) => {
      sant.push({ adress, huvuden, innehall: await fil.text() });
      forlopp(0.5);
      return 201;
    },
    vanta: (ms) => {
      pauser.push(ms);
      return Promise.resolve();
    },
    ...verktyg,
  });
  return { ...uppladdning, anrop, sant, steg, pauser, slutanrop: () => anrop.filter(({ vag }) => vag === VAG.klar).length };
}

test('avtryck, tillstånd, sändning och slutanrop i den ordningen, och bara slutanropets ja är klart', async () => {
  const { starta, anrop, sant, steg } = riggad();
  assert.deepEqual(await starta(docka(), { slag: 'dockor', person: 'person-1' }), { lage: 'klar', fil: FIL });
  assert.deepEqual(anrop, [
    { vag: VAG.tillstand, metod: 'POST', kropp: { slag: 'dockor', person: 'person-1', sha256: SHA, bytes: FIL.bytes, typ: TYP } },
    { vag: VAG.klar, metod: 'POST', kropp: {} },
  ]);
  assert.deepEqual(sant, [{ adress: TILLSTAND.adress, huvuden: TILLSTAND.huvuden, innehall: INNEHALL }]);
  assert.deepEqual(steg.map(({ steg: namn, andel }) => [namn, andel]), [['laser', 0], ['skickar', 0], ['skickar', 0.5], ['sparar', 1]]);
});

test('ett bevis bär textens version till slutanropet och ingen annanstans, och en ändrad text får sin egen kod', async () => {
  const { starta, anrop } = riggad({ klar: [bruten] });
  const bevis = { slag: 'bevis', person: 'person-1', textversion: 'text-1' } as const;
  const papper = new File([INNEHALL], 'papper.pdf', { type: 'application/pdf' });
  assert.equal((await starta(papper, bevis)).lage, 'klar');
  assert.deepEqual(anrop.map(({ kropp }) => kropp), [
    { slag: 'bevis', person: 'person-1', sha256: SHA, bytes: FIL.bytes, typ: 'application/pdf' },
    ...Array.from({ length: 2 }, () => ({ bevis: { textversion: 'text-1' } })),
  ]);
  assert.deepEqual(await riggad({ klar: [nej(409, 'inaktuell')] }).starta(papper, bevis), { lage: 'fel', fel: 'inaktuell' });
  // Samma kod utan ett bevis handlar inte om texten.
  assert.deepEqual(await riggad({ klar: [nej(409, 'inaktuell')] }).starta(papper, { slag: 'personer', person: 'person-1' }), { lage: 'fel', fel: 'gick_inte' });
});

test('två tryck ger en uppladdning, och efteråt går det att ladda upp igen', async () => {
  const { starta, anrop, sant } = riggad();
  const [forsta, andra] = await Promise.all([starta(docka(), NEUTRAL), starta(docka(), NEUTRAL)]);
  assert.deepEqual([forsta.lage, andra.lage], ['klar', 'pagar']);
  assert.equal(anrop.length, 2);
  assert.equal(sant.length, 1);
  assert.equal((await starta(docka(), NEUTRAL)).lage, 'klar');
});

test('avbryt stoppar i varje steg: inget nytt slutanrop, inget nytt steg på skärmen och ett svar direkt', async () => {
  // Varje led hänger tills provet släpper det, efter avbrottet. Ett verktyg som struntar i signalen får inte föra kedjan vidare.
  const hanger = <T>(varde: T) => {
    let slapp = () => {};
    let framme = () => {};
    const natt = new Promise<void>((klar) => (framme = klar));
    const vantar = new Promise<T>((klar) => (slapp = () => klar(varde)));
    return { gor: () => (framme(), vantar), natt, slapp: () => slapp() };
  };
  const avtryck = hanger(SHA);
  const tillstand = hanger(Response.json(TILLSTAND));
  const sand = hanger(201);
  const klar = hanger(Response.json({ kod: 'lagring' }, { status: 503 }));
  const paus = hanger(undefined);
  const fallen = [
    { namn: 'avtrycket', led: avtryck, rigg: riggad({ avtryck: avtryck.gor }), slutanrop: 0 },
    { namn: 'tillståndet', led: tillstand, rigg: riggad({ tillstand: tillstand.gor }), slutanrop: 0 },
    { namn: 'sändningen', led: sand, rigg: riggad({ sand: sand.gor }), slutanrop: 0 },
    // Slutanropet är redan skickat. Efter avbrottet frågas det aldrig om.
    { namn: 'slutanropet', led: klar, rigg: riggad({ klar: [klar.gor] }), slutanrop: 1 },
    { namn: 'pausen', led: paus, rigg: riggad({ klar: [bruten], vanta: paus.gor }), slutanrop: 1 },
  ];
  for (const { namn, led, rigg, slutanrop } of fallen) {
    const utfall = rigg.starta(docka(), NEUTRAL);
    // Blir uppladdningen klar utan att nå ledet faller provet, i stället för att hänga.
    await Promise.race([led.natt, utfall.then(({ lage }) => assert.fail(`${namn}: ${lage} före avbrottet`))]);
    rigg.avbryt();
    assert.deepEqual(await utfall, { lage: 'avbruten' }, namn);
    const stegen = rigg.steg.length;
    led.slapp();
    await new Promise((nasta) => setImmediate(nasta));
    assert.equal(rigg.slutanrop(), slutanrop, namn);
    assert.equal(rigg.steg.length, stegen, namn);
  }
});

test('ett tappat svar på slutanropet frågas om med samma tillstånd, men aldrig ett säkert nej', async () => {
  const annanFil = () => Promise.resolve(Response.json({ fil: { ...FIL, sha256: 'f'.repeat(64) } }));
  const oklart = () => Promise.resolve(new Response('<!doctype html>'));
  for (const tappat of [bruten, nej(503, 'lagring'), oklart, annanFil]) {
    const rigg = riggad({ klar: [tappat] });
    assert.deepEqual(await rigg.starta(docka(), NEUTRAL), { lage: 'klar', fil: FIL });
    assert.deepEqual([rigg.slutanrop(), rigg.sant.length, rigg.pauser.length], [2, 1, 1], 'samma tillstånd, och filen skickas en gång');
  }
  const uppgivet = riggad({ klar: [bruten, bruten, bruten] });
  assert.deepEqual(await uppgivet.starta(docka(), NEUTRAL), { lage: 'fel', fel: 'natet' });
  assert.equal(uppgivet.slutanrop(), 3);
  const nekat = riggad({ klar: [nej(403, 'nekad')] });
  assert.deepEqual(await nekat.starta(docka(), NEUTRAL), { lage: 'fel', fel: 'nekad' });
  assert.equal(nekat.slutanrop(), 1);
});

test('fel typ, en tom fil och en för stor stoppas innan något har lästs eller skickats', async () => {
  const forStor = Object.defineProperty(docka(), 'size', { value: TILLATNA.dockor.hogst + 1 });
  const precis = Object.defineProperty(docka(), 'size', { value: TILLATNA.dockor.hogst });
  const olasta = { avtryck: () => assert.fail('filen lästes') };
  for (const [fil, fel] of [[docka('bild.png', 'image/png'), 'fel_typ'], [docka('utan-slut'), 'fel_typ'], [new File([], NAMN), 'tom'], [forStor, 'for_stor']] as const) {
    const { starta, anrop, sant, steg } = riggad(olasta);
    assert.deepEqual(await starta(fil, NEUTRAL), { lage: 'fel', fel });
    assert.deepEqual([anrop.length, sant.length, steg.length], [0, 0, 0], fel);
  }
  assert.equal((await riggad().starta(precis, NEUTRAL)).lage, 'klar', 'precis på gränsen går');
});

test('en 3D-fil utan typ får den ur filslutet, och en typ som inte hör till slaget hjälper aldrig', async () => {
  for (const [fil, slag, typ] of [
    [docka('DOCKA.GLB'), 'dockor', TYP],
    [docka('docka.v2.glb', 'application/octet-stream'), 'rorelser', TYP],
    [docka('klipp.mov'), 'filmklipp', 'video/quicktime'],
  ] as const) {
    const { starta, anrop } = riggad();
    await starta(fil, { slag, person: null });
    assert.equal((anrop[0]!.kropp as { typ: string }).typ, typ);
  }
  assert.deepEqual(await riggad().starta(docka(), { slag: 'filmklipp', person: null }), { lage: 'fel', fel: 'fel_typ' });
  assert.equal(valbara('dockor'), `.glb,${TYP}`);
});

test('varje nej blir sin egen kod, och en sändning som inte gick fram ger aldrig ett slutanrop', async () => {
  const koder = { ej_inloggad: 'utloggad', nekad: 'nekad', samtycke_saknas: 'samtycke', person_raderas: 'samtycke', raderad: 'samtycke', for_stor: 'for_stor', fel_typ: 'fel_typ', felformad: 'gick_inte', constructor: 'gick_inte' };
  for (const [kod, fel] of Object.entries(koder)) {
    const { starta, sant } = riggad({ tillstand: nej(400, kod) });
    assert.deepEqual(await starta(docka(), NEUTRAL), { lage: 'fel', fel }, kod);
    assert.equal(sant.length, 0, kod);
  }
  // Raderas personen medan filen skickas säger slutanropet ogiltig_data. Utan person betyder koden något annat.
  for (const [person, fel] of [['person-1', 'samtycke'], [null, 'gick_inte']] as const) {
    const { starta } = riggad({ klar: [nej(422, 'ogiltig_data')] });
    assert.deepEqual(await starta(docka(), { slag: 'dockor', person }), { lage: 'fel', fel });
  }
  for (const [sand, fel] of [[() => Promise.resolve(403), 'gick_inte'], [() => Promise.resolve(413), 'for_stor'], [bruten, 'natet']] as const) {
    const { starta, slutanrop } = riggad({ sand });
    assert.deepEqual(await starta(docka(), NEUTRAL), { lage: 'fel', fel });
    assert.equal(slutanrop(), 0, 'en halv fil blir aldrig klar');
  }
});

test('filnamnet når varken servern, ett fel eller loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const kastar = () => Promise.reject(new Error(`kunde inte läsa ${NAMN}`));
  for (const verktyg of [{}, { avtryck: kastar }, { tillstand: bruten }, { sand: kastar }, { klar: [bruten, bruten, bruten] }]) {
    const { starta, anrop, sant, steg } = riggad(verktyg);
    const utfall = await starta(docka(), NEUTRAL);
    assert.equal(utfall.lage, Object.keys(verktyg).length === 0 ? 'klar' : 'fel');
    assert.doesNotMatch(JSON.stringify([utfall, anrop, sant, steg]), /hemligt/);
  }
  assert.deepEqual(loggar.map((logg) => logg.mock.callCount()), [0, 0, 0, 0, 0]);
});
