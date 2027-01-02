import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group } from 'three';
import { skapaVaxel } from '../dealer/vaxel.ts';
import { skapaRorelser } from '../rum/rorelse.ts';
import type { Dealer, Dealerstil } from '../typer.ts';

const stil = (id: string): Dealerstil => ({ id, namn: id, hud: '#fff', har: '#000', skjorta: '#fff', vast: '#000', accent: '#0f0' });
const [A, B] = [stil('a'), stil('b')];

type Figur = Dealer & { readonly id: string; gjort: string[] };
function figur(id: string): Figur {
  const rorelser = skapaRorelser();
  const gjort: string[] = [];
  return {
    id, gjort, grupp: new Group(), huvud: [0, id === 'a' ? 0.6 : 0.7, 0],
    sken: { riv: -9, kant: 1, holo: 0, jamn: 0, tid: 0 },
    stil: () => void gjort.push('stil'),
    hand: (sida, _mal, sekunder) => rorelser.kor(sida, sekunder, () => undefined),
    vila: () => Promise.resolve(),
    grepp: () => undefined,
    se: (mot) => void gjort.push(mot ? 'ser dit' : 'ser fram'),
    gest: () => Promise.resolve(),
    punkter: () => ({ lagen: new Float32Array(), normaler: new Float32Array(), farger: new Float32Array() }),
    tick: (dt) => rorelser.tick(dt),
    slapp: () => void gjort.push('släppt'),
  };
}

/** En byggare som väntar tills provet säger till, och som minns vad den har byggt. */
function byggare() {
  const byggda: Figur[] = [];
  const vantar: { id: string; klar: () => void; fel: () => void }[] = [];
  let genast = true;
  return {
    byggda,
    vantar,
    vanta: () => void (genast = false),
    bygg: (ny: Dealerstil) =>
      new Promise<Dealer>((klar, fel) => {
        const svara = (): void => {
          const en = figur(ny.id);
          byggda.push(en);
          klar(en);
        };
        if (genast) svara();
        else vantar.push({ id: ny.id, klar: svara, fel: () => fel(new Error('filen kom inte')) });
      }),
  };
}

test('bara figuren som behövs byggs, och bytet tar med sken och blick', async () => {
  const { bygg, byggda } = byggare();
  const dealer = await skapaVaxel(A, bygg);
  assert.deepEqual(byggda.map(({ id }) => id), ['a']);
  assert.equal(dealer.huvud[1], 0.6);
  Object.assign(dealer.sken, { holo: 1, riv: 0.3 });
  dealer.se([0, 0, 0]);

  await dealer.stil(B);
  assert.deepEqual(byggda.map(({ id }) => id), ['a', 'b']);
  assert.deepEqual(dealer.grupp.children, [byggda[1]!.grupp], 'bara en figur står i rummet');
  assert.deepEqual([byggda[1]!.sken.holo, byggda[1]!.sken.riv, dealer.huvud[1]], [1, 0.3, 0.7]);
  assert.deepEqual(byggda[1]!.gjort, ['stil', 'ser dit']);
  dealer.sken.holo = 0;
  assert.deepEqual([byggda[0]!.sken.holo, byggda[1]!.sken.holo], [1, 0], 'skenet går till den som syns');

  await dealer.stil(A);
  assert.equal(byggda.length, 2, 'den första finns kvar och byggs inte om');
  assert.deepEqual(dealer.grupp.children, [byggda[0]!.grupp]);
});

test('den som ångrar sig medan en figur byggs får den sista', async () => {
  const { bygg, byggda, vanta, vantar } = byggare();
  const dealer = await skapaVaxel(A, bygg);
  vanta();
  const forst = dealer.stil(B);
  const sedan = dealer.stil(A);
  await sedan;
  vantar[0]!.klar();
  await forst;
  assert.deepEqual(dealer.grupp.children, [byggda[0]!.grupp]);
});

test('en hand på väg blir klar när figuren byts, så att given inte fastnar', async () => {
  const { bygg } = byggare();
  const dealer = await skapaVaxel(A, bygg);
  const handen = dealer.hand('vanster', { punkt: [0, 0, 0] }, 2);
  await dealer.stil(B);
  await handen;
});

test('en figur som inte går att hämta lämnar den förra kvar, och går att be om igen', async () => {
  const { bygg, byggda, vanta, vantar } = byggare();
  const dealer = await skapaVaxel(A, bygg);
  vanta();
  const forsok = dealer.stil(B);
  vantar[0]!.fel();
  await assert.rejects(Promise.resolve(forsok));
  assert.deepEqual(dealer.grupp.children, [byggda[0]!.grupp]);
  const igen = dealer.stil(B);
  vantar[1]!.klar();
  await igen;
  assert.deepEqual(dealer.grupp.children, [byggda[1]!.grupp]);
});

test('en figur som är förberedd finns redan när den ska visas', async () => {
  const { bygg, byggda, vanta, vantar } = byggare();
  const dealer = await skapaVaxel(A, bygg);
  await dealer.forbered(B);
  assert.deepEqual(byggda.map(({ id }) => id), ['a', 'b']);
  assert.deepEqual(dealer.grupp.children, [byggda[0]!.grupp], 'den syns inte än');
  await dealer.stil(B);
  assert.equal(byggda.length, 2);
  // Ett bygge i förväg som inte går stör ingen.
  vanta();
  const forsok = dealer.forbered(stil('c'));
  vantar[0]!.fel();
  await forsok;
  assert.deepEqual(dealer.grupp.children, [byggda[1]!.grupp]);
});

test('alla figurer släpps, också en som blir klar efteråt', async () => {
  const { bygg, byggda, vanta, vantar } = byggare();
  const dealer = await skapaVaxel(A, bygg);
  vanta();
  const sent = dealer.stil(B);
  dealer.slapp();
  vantar[0]!.klar();
  await sent;
  await Promise.resolve();
  assert.deepEqual(byggda.map(({ gjort }) => gjort.at(-1)), ['släppt', 'släppt']);
});
