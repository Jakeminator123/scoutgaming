import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Ruta } from '@scout/innehall-rorelser/format';
import type { Rad } from '@scout/innehall-rorelser/paket/format';
import { oppnaGammalt } from './gammalt.ts';
import { type Jamforelse, skapaJamforelse } from './given.ts';

const avtryck = (text: string): string => createHash('sha256').update(text).digest('hex');
const SKON: Punkt = [0.45, 0.03, -1.44];

/** En ruta där handens punkt 8 ligger `hand` meter över filten, så att varje ruta går att känna igen. */
function ruta(kort: Punkt, hand: number): Ruta {
  const arm = { s: [0, 0, 0], e: [0, 0, 0], w: [0, 0, 0], p: Array.from({ length: 21 }, (_, i) => [0, i === 8 ? hand : 0, -1]) };
  return { R: arm, L: arm, h: [0, 0, 0], g: [0, 0, 0], card: { c: [...kort], l: [0, 0, 1], n: [0, 1, 0] } };
}
/** Från skon till kortplatsen. Kortet ligger 0,5 mm fel, som är nära nog, i de två sista rutorna. */
function till(kort: KortId, hand: number): Ruta[] {
  const [x, y, z] = kortplats(kort).mitt;
  return [ruta(SKON, hand), ruta([x, 0.002, z], hand + 1), ruta([x + 0.0005, y, z], hand + 2), ruta([x + 0.0005, y, z], hand + 3)];
}
const DRAG = [ruta([0.5, 0.03, -1.44], 1), ruta(SKON, 2)];

const POSER = { sko: { ankare: 'S1' }, ute: { ankare: 'S2' }, hem: { ankare: 'S3' }, vila: { ankare: 'S4' } };
const rad = (namn: string, handling: string, fran: string, slut: string, lagger?: KortId): Rad => ({
  avtryck: avtryck(`ny ${namn}`), kategori: 'x', mapp: 'x', fran, till: slut, rutor: 4, segment: [], handling,
  ...(lagger && { kort: [{ rutor: [0, 2] as const, lagger }] }),
});

const PROJEKTION = { focalPx: 3000, pitch: Math.PI / 10, roll: -Math.PI / 180, height: 0.6, centre: { x: 800, y: 500 }, film: { width: 1728, height: 972 }, bakatM: 3 };

type Gammalt = { fran: string; till: string; rutor: readonly Ruta[]; niva?: number };

/** En gammal mapp med klippen i ordning, och ett nytt paket med raderna. `lasningar` räknar hur ofta det nya spåret läses. */
async function kallor(t: TestContext, klippen: readonly Gammalt[], rader: readonly Rad[]): Promise<Jamforelse & { lasningar(): number }> {
  const mapp = mkdtempSync(join(tmpdir(), 'given-'));
  t.after(() => rmSync(mapp, { recursive: true }));
  const material = join(mapp, 'material');
  mkdirSync(join(material, 'bas'), { recursive: true });
  const klipp = klippen.map(({ fran, till: slut, rutor, niva = 1 }, i) => {
    const spar = JSON.stringify({ frames: rutor });
    writeFileSync(join(material, `spar-${i}.json`), spar);
    writeFileSync(join(material, `film-${i}.mp4`), `film ${i}`);
    return { niva, film: `film-${i}.mp4`, sha256: avtryck(`film ${i}`), spar: `spar-${i}.json`, sparSha256: avtryck(spar), fps: 30, fran, till: slut };
  });
  const filmer = [1, 2].map((niva) => ({ niva, film: `niva-${niva}.mp4` }));
  for (const niva of [1, 2]) {
    writeFileSync(join(material, `niva-${niva}.json`), JSON.stringify({ projektion: { ...PROJEKTION, bakatM: niva === 1 ? 3 : 4 } }));
  }
  writeFileSync(join(material, 'bas', 'grunddocka.json'), JSON.stringify({ filmer, klipp }));

  let lasta = 0;
  const lasNya = async () => {
    lasta += 1;
    return {
      klipp: (tecken: string) => {
        const { handling, kort } = rader.find((en) => en.avtryck === tecken)!;
        return { hip: [], frames: handling === 'dra-kort' ? DRAG : till(kort![0]!.lagger!, 10) };
      },
    };
  };
  const jamforelse = skapaJamforelse(lasNya, await oppnaGammalt(mapp, POSER), { rader, bilderPerSekund: 25 });
  return { ...jamforelse, lasningar: () => lasta };
}

const NYA = [
  rad('drag', 'dra-kort', 'sko', 'ute'),
  // Samma kort på en väg som den gamla mappen inte har, och samma kort utan draget före.
  rad('utan motsvarighet', 'ge-kort', 'ute', 'vila', 'P2H1C1'),
  rad('utan drag', 'ge-kort', 'sko', 'hem', 'P2H1C1'),
  rad('dealern', 'ge-kort', 'ute', 'hem', 'DC3'),
  rad('rätt', 'ge-kort', 'ute', 'hem', 'P2H1C1'),
];
const DRAGET: Gammalt = { fran: 'S1', till: 'S2', rutor: DRAG };

test('rätt giv hittas på ställningarna och kortplatsen, fast andra klipp ligger före', async (t) => {
  const { giv, lasningar } = await kallor(
    t,
    [
      { fran: 'S2', till: 'S3', rutor: till('P2H1C2', 20) },
      { fran: 'S1', till: 'S3', rutor: till('P2H1C1', 30) },
      { fran: 'S2', till: 'S3', rutor: till('DC3', 40) },
      { fran: 'S2', till: 'S3', rutor: till('P2H1C1', 50) },
      DRAGET,
    ],
    NYA,
  );
  const par = (await giv('P2H1C1'))!;
  assert.deepEqual(par.gammal.led, [4, 3].map((nr) => ({ avtryck: avtryck(`film ${nr}`).slice(0, 12), rutor: nr === 4 ? 2 : 4 })));
  assert.deepEqual(par.ny.led.map((led) => led.avtryck), [NYA[0], NYA[4]].map((en) => en!.avtryck.slice(0, 12)));
  assert.deepEqual((await giv('DC3'))!.gammal.led[1]!.avtryck, avtryck('film 2').slice(0, 12));
  assert.equal(await giv('P2H1C2'), null, 'ett kort som sidan inte har som val');
  assert.equal(await giv('P2H1C1'), par, 'samma giv räknas en gång');
  assert.equal(lasningar(), 1);

  // Kamerorna: måttens egen för den nya, och den gamla i grader.
  assert.deepEqual(par.ny.kamera, { ...MATT.kamera, bakat: 0 });
  const { lutning, roll, ...resten } = par.gammal.kamera;
  assert.ok(Math.abs(lutning - 18) < 1e-9 && Math.abs(roll + 1) < 1e-9, `${lutning} och ${roll} grader`);
  assert.deepEqual(resten, { brannvidd: 3000, hojd: 0.6, mitt: { x: 800, y: 500 }, bild: { bredd: 1728, hojd: 972 }, bakat: 3 });
  assert.deepEqual([par.gammal.bilderPerSekund, par.ny.bilderPerSekund], [30, 25]);
});

test('rutan där draget och given möts räknas en gång, och kortet landar i första rutan på sin plats', async (t) => {
  const { giv } = await kallor(t, [DRAGET, { fran: 'S2', till: 'S3', rutor: till('P2H1C1', 50) }], NYA);
  const { gammal, ny } = (await giv('P2H1C1'))!;
  // Handens punkt 8 säger vilken ruta det är: dragets två, och given utan sin första.
  assert.deepEqual(gammal.rutor.map(({ hoger }) => hoger[8]![1]), [1, 2, 51, 52, 53]);
  assert.deepEqual(ny.rutor.map(({ vanster }) => vanster[8]![1]), [1, 2, 11, 12, 13]);
  // En ruta tidigare är kortet 2 mm över filten, och det räcker inte.
  assert.deepEqual([gammal.landning, ny.landning], [3, 3]);
  assert.deepEqual(gammal.rutor[0]!.kort, { mitt: [0.5, 0.03, -1.44], lang: [0, 0, 1], fram: [0, 1, 0] });
  assert.equal(gammal.rutor[0]!.hoger.length, 21);
});

test('utan motsvarighet, utan draget eller med två kameror blir det ett fel som säger vilket kort det gäller', async (t) => {
  const ratt: Gammalt = { fran: 'S2', till: 'S3', rutor: till('P2H1C1', 50) };
  const nastan = till('P2H1C1', 50).map((en) => ({ ...en, card: { ...en.card!, c: en.card!.c.map((x, i) => (i === 0 ? x + 0.001 : x)) } }));
  for (const [klippen, mening] of [
    [[DRAGET, { ...ratt, rutor: nastan }], /^Den gamla mappen har ingen giv som motsvarar P2H1C1\.$/],
    [[ratt], /^Den gamla mappen har ingen giv som motsvarar P2H1C1\.$/],
    [[DRAGET, { ...ratt, niva: 2 }], /^De gamla filmerna av given till P2H1C1 har olika kamera eller takt\.$/],
    [[DRAGET, { ...ratt, niva: 3 }], /^Kameran till de gamla filmerna går inte att läsa\.$/],
  ] as const) {
    await assert.rejects((await kallor(t, klippen, NYA)).giv('P2H1C1'), { message: mening });
  }
  await assert.rejects((await kallor(t, [DRAGET, ratt], NYA.slice(1))).giv('P2H1C1'), /^Error: Listan har ingen giv från skon till P2H1C1\.$/);
});
