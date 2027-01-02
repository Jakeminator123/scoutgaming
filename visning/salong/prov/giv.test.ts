import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Object3D } from 'three';
import { Avbruten, skapaGiv, tyst } from '../giv/giv.ts';
import type { Dealer, Kortdel, Kortlage, Markdel, Punkt } from '../typer.ts';

const LAGE: Kortlage = { mitt: [0, 0, -1.02], vridning: 0 };

/** Ett bord utan bilder. Handen går fram till målet när någon säger till, och allt som händer skrivs upp. */
function litetBord() {
  const gjort: string[] = [];
  const hand = new Object3D();
  let framme: (() => void) | null = null;
  const dealer = {
    se: () => {},
    hand: (sida: string, { punkt, grepp }: { punkt: Punkt; grepp?: string }) => {
      gjort.push(`${sida} ${grepp}`);
      framme?.();
      return new Promise<void>((klar) => {
        framme = () => {
          hand.position.set(...punkt);
          framme = null;
          klar();
        };
      });
    },
    vila: async () => void gjort.push('vila'),
    grepp: (_sida: string, ut: Object3D) => void ut.position.copy(hand.position),
  } as unknown as Dealer;
  const korten: Object3D[] = [];
  const kort = {
    nytt: () => {
      const objekt = new Object3D();
      objekt.visible = false;
      korten.push(objekt);
      return {
        objekt,
        motiv: (ett: { r: string } | null) => void gjort.push(`motiv ${ett?.r}`),
        till: async (_lage: Kortlage, { upp }: { upp: string }) => void gjort.push(`lägger med ${upp}sidan upp`),
        vand: async () => void gjort.push('vänder'),
        bort: () => {},
      };
    },
    samla: async () => void gjort.push('samlar'),
    tom: () => void gjort.push('tomt'),
  } as unknown as Kortdel;
  const marker = {
    lagg: async (stapel: string, belopp: number) => void gjort.push(`${stapel} ${belopp}`),
    flytta: async (stapel: string) => void gjort.push(`${stapel} bort`),
    tom: () => {},
  } as unknown as Markdel;
  /** Låter löftena hinna ikapp, för handen ett steg fram och låter dem hinna igen. */
  const steg = async (antal = 1): Promise<void> => {
    for (let nr = 0; nr < antal; nr++) {
      await new Promise((klar) => void setImmediate(klar));
      framme?.();
      await new Promise((klar) => void setImmediate(klar));
    }
  };
  return { giv: skapaGiv({ dealer, kort, marker }), gjort, korten, hand, steg };
}

test('ett kort tas ur skon, förs över filten och läggs, och nästa kommer efter det', async () => {
  const { giv, gjort, korten, steg } = litetBord();
  const forsta = giv.dela(LAGE, { r: 'A', s: '♠' });
  const andra = giv.dela(LAGE, null);
  assert.ok(giv.upptagen);
  await steg();
  assert.deepEqual([korten.length, korten[0]!.visible], [1, true]);
  await steg(3);
  await Promise.all([forsta, andra]);
  assert.deepEqual(gjort, [
    'vanster nyp', 'vanster nyp', 'lägger med framsidan upp',
    'vanster nyp', 'vanster nyp', 'lägger med baksidan upp',
  ]);
  await steg();
  assert.equal(giv.upptagen, false);
});

test('kortet glider rakt ut ur skon innan det följer handen', async () => {
  const { giv, korten, hand, steg } = litetBord();
  giv.dela(LAGE, null).catch(tyst);
  await steg();
  const [kortet] = korten;
  const tog = hand.position.clone();
  hand.position.set(tog.x - 0.03, tog.y, tog.z);
  giv.tick(0.016);
  // Tre centimeter ut ur skon: kortet har gått lika långt, åt vänster och uppåt längs skon, och inte dit handen är.
  const gatt = kortet!.position.clone();
  assert.ok(Math.abs(gatt.length() - 0.03) < 1e-6);
  assert.ok(gatt.x < 0 && gatt.y > 0);
  hand.position.set(0, 0.03, -1.02);
  giv.tick(0.016);
  assert.ok(kortet!.position.distanceTo(hand.position) < 1e-6);
  giv.avbryt();
});

test('ett avbrott stoppar det som pågår och det som väntar', async () => {
  const { giv, gjort, steg } = litetBord();
  const svaren = [giv.dela(LAGE, null), giv.dela(LAGE, null), giv.vanta(5)].map((ett) => ett.then(() => 'klar', (fel: unknown) => fel));
  await steg();
  giv.avbryt(true);
  await steg(2);
  for (const svar of await Promise.all(svaren)) assert.ok(svar instanceof Avbruten);
  assert.ok(!gjort.some((rad) => rad.startsWith('lägger')));
  // Efteråt går det att dela igen.
  const nytt = giv.dela(LAGE, null);
  await steg(3);
  await nytt;
  assert.equal(gjort.at(-1), 'lägger med baksidan upp');
});

test('väntan går i scenens tid', async () => {
  const { giv } = litetBord();
  let klart = false;
  const vantan = giv.vanta(1).then(() => void (klart = true));
  const lugnt = (): Promise<void> => new Promise((klar) => void setImmediate(klar));
  await lugnt();
  giv.tick(0.6);
  await lugnt();
  assert.equal(klart, false);
  giv.tick(0.6);
  await vantan;
  assert.ok(klart);
});

test('det dolda kortet får sitt motiv innan det vänds', async () => {
  const { giv, gjort, korten, steg } = litetBord();
  const dolt = giv.dela(LAGE, null);
  await steg(3);
  const kortet = await dolt;
  korten[0]!.position.set(-0.1, 0, -1.36);
  const vant = giv.vand(kortet, { r: '9', s: '♥' });
  await steg(2);
  await vant;
  // Kortet ligger till vänster i bilden, så det är dealerns högra hand som vänder det.
  assert.deepEqual(gjort.slice(-4), ['hoger nyp', 'motiv 9', 'hoger nyp', 'vänder']);
});

test('ett annat fel än ett avbrott sväljs inte', () => {
  assert.equal(tyst(new Avbruten()), undefined);
  assert.throws(() => tyst(new TypeError('något annat')), TypeError);
});
