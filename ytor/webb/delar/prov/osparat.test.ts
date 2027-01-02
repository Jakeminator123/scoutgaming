import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { lamnarSidan, skapaHistorikvakt, skapaVakt, useOsparat } from '../osparat.ts';

/** En vakt med det som hänt: om frågan syns, och hur många gånger man har gått vidare. */
function provvakt() {
  const lage = { andrat: true, fragar: false, gick: 0 };
  const vakt = skapaVakt({ arAndrat: () => lage.andrat, onFraga: (fragar) => void (lage.fragar = fragar) });
  const stoppasStangning = () => {
    const handelse = { stoppad: false, returnValue: 'orörd', preventDefault: () => void (handelse.stoppad = true) };
    vakt.foreStangning(handelse);
    assert.equal(handelse.returnValue, handelse.stoppad ? '' : 'orörd');
    return handelse.stoppad;
  };
  return { lage, vakt, stoppasStangning, prova: () => vakt.provaLamna(() => void lage.gick++) };
}

// De tre första är gamla portalens prov av lämna-vakten, delat efter det som händer.
test('något ändrat: frågan ställs, och fliken stängs inte utan fråga', () => {
  const { lage, stoppasStangning, prova } = provvakt();
  assert.equal(prova(), false);
  assert.deepEqual(lage, { andrat: true, fragar: true, gick: 0 });
  assert.equal(stoppasStangning(), true);
});

test('lämna går vidare en gång, utan en fråga till, tills sidan visas igen', () => {
  const { lage, vakt, stoppasStangning, prova } = provvakt();
  prova();
  vakt.lamna();
  vakt.lamna();
  assert.deepEqual(lage, { andrat: true, fragar: false, gick: 1 });
  assert.equal(prova(), true);
  assert.equal(stoppasStangning(), false);
  vakt.aterstall();
  assert.equal(stoppasStangning(), true);
  assert.equal(prova(), false);
});

test('inget ändrat: ingen fråga', () => {
  const { lage, stoppasStangning, prova } = provvakt();
  lage.andrat = false;
  assert.equal(prova(), true);
  assert.equal(lage.fragar, false);
  assert.equal(stoppasStangning(), false);
});

test('stanna kvar går inte vidare, och nästa försök frågar igen', () => {
  const { lage, vakt, stoppasStangning, prova } = provvakt();
  prova();
  vakt.stanna();
  vakt.lamna();
  assert.deepEqual(lage, { andrat: true, fragar: false, gick: 0 });
  assert.equal(stoppasStangning(), true);
  assert.equal(prova(), false);
});

test('slapp släpper igenom sidans egen växling', () => {
  const { lage, vakt, stoppasStangning, prova } = provvakt();
  vakt.slapp();
  assert.equal(prova(), true);
  assert.equal(lage.fragar, false);
  assert.equal(stoppasStangning(), false);
});

test('en sida som ligger kvar efter lämna kan slå på vakten igen', () => {
  const sidor: ReturnType<typeof useOsparat>[] = [];
  renderToStaticMarkup(createElement(() => (sidor.push(useOsparat(true)), null)));
  const [sida] = sidor;
  assert.ok(sida);
  const loggaUtMisslyckas = () => undefined;
  assert.equal(sida.provaLamna(loggaUtMisslyckas), false);
  sida.lamna();
  assert.equal(sida.provaLamna(loggaUtMisslyckas), true);
  sida.aterstall();
  assert.equal(sida.provaLamna(loggaUtMisslyckas), false);
});

test('bara ett vanligt klick på en länk som byter eller laddar om sidan lämnar sidan', () => {
  const har = 'https://exempel.test/spel?sida=1';
  const klick = { button: 0, defaultPrevented: false, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  const lank = { href: 'https://exempel.test/start', target: '', laddarNer: false };
  assert.equal(lamnarSidan(klick, lank, har), true);
  assert.equal(lamnarSidan(klick, { ...lank, target: '_self' }, har), true);
  assert.equal(lamnarSidan(klick, { ...lank, href: 'https://annan.test/spel' }, har), true);
  // Menyns länk till sidan man står på laddar om den, och då försvinner det osparade.
  for (const href of [har, 'https://exempel.test/spel', 'https://exempel.test/spel?sida=2#gransen']) {
    assert.equal(lamnarSidan(klick, { ...lank, href }, har), true, href);
  }

  const andraKlick = [{ button: 1 }, { defaultPrevented: true }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }];
  for (const annat of andraKlick) assert.equal(lamnarSidan({ ...klick, ...annat }, lank, har), false, JSON.stringify(annat));
  const andraLankar = [
    { target: '_blank' },
    { laddarNer: true },
    { href: 'https://exempel.test/spel?sida=1#gransen' },
    { href: 'https://exempel.test/spel?sida=1#' },
    { href: 'mailto:hjalp@exempel.test' },
  ];
  for (const annat of andraLankar) assert.equal(lamnarSidan(klick, { ...lank, ...annat }, har), false, JSON.stringify(annat));
});

/** Ett fönster med en historik. Varje steg ger händelsen, som i webbläsaren, och Nexts lyssnare får den bara när vakten släpper den. */
function provfonster(andrat: boolean) {
  const historik = ['https://scout.test/chef', 'https://scout.test/chef/bolag', 'https://scout.test/chef/bolag/nytt', 'https://scout.test/chef/bolag/nytt#innehall'];
  const lage = { plats: 2, next: 2, fragar: false };
  let nyss = { fran: historik[2]!, steg: -1 };
  const vakt = skapaVakt({ arAndrat: () => andrat, onFraga: (fragar) => void (lage.fragar = fragar) });
  const ga = (steg: number): void => {
    nyss = { fran: historik[lage.plats]!, steg };
    lage.plats += steg;
    let stoppad = false;
    lyssna({ stopImmediatePropagation: () => void (stoppad = true) });
    if (!stoppad) lage.next = lage.plats;
  };
  const laggOverst = (): void => assert.fail('webbläsaren säger hur långt det gick');
  const lyssna = skapaHistorikvakt(vakt.provaLamna, { har: () => historik[lage.plats]!, hopp: () => nyss, ga, laggOverst });
  return { lage, vakt, ga };
}

/** Ett fönster som inte säger hur långt det gick. Formuläret ligger mitt i historiken, så att det går att gå åt båda hållen. */
function tystFonster() {
  const FORMULARET = 'https://scout.test/chef/bolag/nytt';
  const lage = { historik: ['https://scout.test/chef', 'https://scout.test/chef/bolag', FORMULARET, 'https://scout.test/chef/konton'], plats: 2, visas: FORMULARET, fragar: false };
  const vakt = skapaVakt({ arAndrat: () => true, onFraga: (fragar) => void (lage.fragar = fragar) });
  const har = (): string => lage.historik[lage.plats]!;
  const ga = (steg: number): void => {
    lage.plats += steg;
    let stoppad = false;
    lyssna({ stopImmediatePropagation: () => void (stoppad = true) });
    if (!stoppad) lage.visas = har();
  };
  const laggOverst = (): void => void (lage.historik = [...lage.historik.slice(0, ++lage.plats), FORMULARET]);
  const lyssna = skapaHistorikvakt(vakt.provaLamna, { har, hopp: () => ({ fran: FORMULARET, steg: null }), ga, laggOverst });
  return { FORMULARET, lage, vakt, ga, har };
}

test('bakåt med något skrivet: adressen går tillbaka, sidan ligger kvar och frågan ställs varje gång', () => {
  const { lage, vakt, ga } = provfonster(true);
  for (const steg of [-1, -2]) {
    ga(steg);
    assert.deepEqual(lage, { plats: 2, next: 2, fragar: true }, `${steg}`);
    vakt.stanna();
    assert.deepEqual(lage, { plats: 2, next: 2, fragar: false }, `${steg}`);
  }
});

test('lämna efter bakåt går lika långt som första gången, utan en fråga till', () => {
  const { lage, vakt, ga } = provfonster(true);
  ga(-2);
  vakt.lamna();
  assert.deepEqual(lage, { plats: 0, next: 0, fragar: false });
});

test('bakåt utan något skrivet, och ett hopp på samma sida, går förbi vakten', () => {
  const tomt = provfonster(false);
  tomt.ga(-1);
  assert.deepEqual(tomt.lage, { plats: 1, next: 1, fragar: false });
  const skrivet = provfonster(true);
  skrivet.ga(1);
  assert.deepEqual(skrivet.lage, { plats: 3, next: 3, fragar: false });
});

test('en webbläsare som inte säger hur långt det gick: stanna visar formuläret på sin egen adress, och lämna når målet, åt båda hållen', () => {
  for (const [steg, mal] of [[-1, 'https://scout.test/chef/bolag'], [-2, 'https://scout.test/chef'], [1, 'https://scout.test/chef/konton']] as const) {
    const { FORMULARET, lage, vakt, ga, har } = tystFonster();
    // Två gånger: den andra frågan får inte vänta på något från den första.
    for (const varv of [1, 2]) {
      ga(varv === 1 ? steg : -1);
      assert.deepEqual([har(), lage.visas, lage.fragar], [FORMULARET, FORMULARET, true], `${steg}, varv ${varv}`);
      vakt.stanna();
    }
    ga(-1);
    vakt.lamna();
    assert.deepEqual([har(), lage.visas, lage.fragar], [mal, mal, false], `${steg}`);
  }
});
