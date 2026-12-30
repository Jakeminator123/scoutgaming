import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dealrar, forstaDealern, personer, saknadVinkel } from '../pahittat.ts';
import { BYGGSTEG, DELAR, lageI, medKarta, nyDealer, type Satt, type Skapahandelse, type Skapalage, type Skarm, stegaSkapa, stegFor, type Stopp, stopp, VAGAR, valdDealer, VINKLAR } from '../skapa.ts';

const steg = (fran: Skapalage, ...handelser: Skapahandelse[]) => handelser.reduce(stegaSkapa, fran);
const pa = (skarm: Skarm, andring: Partial<Skapalage> = {}): Skapalage => ({ ...nyDealer('film', dealrar), skarm, ...andring });
const ALLA_BOCKAR = { ansikte: true, ogon: true, hander: true };

/** Gör det som skärmen ber om, som någon som trycker sig igenom. */
function nasta(lage: Skapalage): Skapalage {
  switch (lage.skarm) {
    case 'kamera':
      return steg(lage, { gor: stopp(lage) ? 'ta-bilden' : 'vidare' });
    case 'underlag':
      return stopp(lage) ? steg(lage, { gor: 'bild', vinkel: saknadVinkel, bild: 1 }) : steg(lage, { gor: 'vidare' });
    case 'kop-bilder':
    case 'kop-figur':
      if (stopp(lage) === 'ja') return steg(lage, { gor: 'ja', ja: true }, { gor: 'bestall' });
      return steg(lage, { gor: stopp(lage) === 'arbetar' ? 'tick' : 'vidare' });
    case 'bygge':
      return steg(lage, { gor: lage.stannade ? 'ta-om-steget' : 'tick' });
    case 'granska':
      return steg(lage, ...DELAR.map((del) => ({ gor: 'bocka', del, ja: true }) as const), { gor: 'vidare' });
    default:
      return steg(lage, { gor: 'vidare' });
  }
}

test('varje sätt går från Ny dealer till en godkänd dealer, i sin ordning', () => {
  for (const satt of Object.keys(VAGAR) as Satt[]) {
    let lage = steg(pa('dealrar'), { gor: 'valj-satt' });
    const sedda: Skarm[] = [lage.skarm];
    lage = steg(lage, { gor: 'ny', satt });
    for (let varv = 0; varv < 300 && sedda.at(-1) !== 'klar'; varv += 1) {
      if (sedda.at(-1) !== lage.skarm) sedda.push(lage.skarm);
      if (lage.skarm !== 'klar') lage = nasta(lage);
    }
    assert.deepEqual(sedda, VAGAR[satt], satt);
    // Den godkända ligger först i listan.
    assert.deepEqual([lage.dealrar[0]?.namn, lage.dealrar[0]?.lage, lage.dealrar.length], ['Dealer E', 'klar', dealrar.length + 1], satt);
    // Man går över till det andra steget en gång, och aldrig tillbaka.
    assert.deepEqual([...new Set(sedda.map(stegFor))], ['1-input', '2-docka'], satt);
  }
});

test('varje stopp håller kvar skärmen, och lossnar när det är åtgärdat', () => {
  const utan = personer.find(({ samtycke }) => !samtycke)?.id;
  const med = personer.find(({ samtycke }) => samtycke)?.id;
  assert.ok(utan && med);
  const { bilder } = nyDealer('bilder', dealrar);
  assert.deepEqual(VINKLAR.filter((vinkel) => bilder[vinkel] === null), [saknadVinkel]);
  const fall: [Stopp, Skapalage, Skapahandelse][] = [
    ['samtycke', pa('fil', { person: utan }), { gor: 'person', verklig: true, person: med }],
    ['samtycke', pa('fil', { person: null }), { gor: 'person', verklig: false, person: null }],
    ['bild', pa('underlag', { bilder }), { gor: 'bild', vinkel: saknadVinkel, bild: 2 }],
    ['bild', pa('kamera', { satt: 'kamera', bilder, vinkel: VINKLAR.indexOf(saknadVinkel) }), { gor: 'ta-bilden' }],
    ['bockar', pa('granska', { bockar: { ...ALLA_BOCKAR, ogon: false } }), { gor: 'bocka', del: 'ogon', ja: true }],
    ['namn', pa('granska', { bockar: ALLA_BOCKAR, namn: ' ' }), { gor: 'namn', namn: 'Dealer X' }],
    ['arbetar', pa('kop-bilder', { ja: true, bestallt: true, andel: 0.95 }), { gor: 'tick' }],
  ];
  for (const [skal, lage, atgard] of fall) {
    assert.equal(stopp(lage), skal);
    assert.equal(steg(lage, { gor: 'vidare' }), lage, skal);
    const lost = steg(lage, atgard);
    assert.equal(stopp(lost), null, skal);
    assert.notEqual(steg(lost, { gor: 'vidare' }).skarm, lage.skarm, skal);
  }
  const bygge = pa('bygge');
  assert.equal(stopp(bygge), 'arbetar');
  assert.equal(steg(bygge, { gor: 'vidare' }), bygge);
});

test('varje köp kräver ett eget ja, också när det tas om', () => {
  const start = pa('kop-bilder');
  assert.equal(stopp(start), 'ja');
  assert.equal(steg(start, { gor: 'bestall' }), start);
  const framme = steg(start, { gor: 'ja', ja: true }, { gor: 'bestall' }, ...Array.from({ length: 20 }, () => ({ gor: 'tick' }) as const));
  assert.equal(framme.andel, 1);
  for (const [gor, skarm] of [['vidare', 'kop-figur'], ['ta-om', 'kop-bilder']] as const) {
    const nu = steg(framme, { gor });
    assert.deepEqual([nu.skarm, stopp(nu), nu.bestallt], [skarm, 'ja', false], gor);
    assert.equal(steg(nu, { gor: 'bestall' }), nu, gor);
  }
  // Det som redan är köpt köps inte igen när man går tillbaka.
  assert.equal(stopp(steg(framme, { gor: 'vidare' }, { gor: 'tillbaka' })), null);
});

test('steg 2 mitt i steg 1 behåller det man har lämnat, och bygger inget', () => {
  for (const skarm of ['ny', 'fil', 'kamera', 'underlag'] as const) {
    const pagar = pa(skarm, { satt: 'bilder', person: null, verklig: false });
    assert.equal(lageI('2-docka', pagar), pagar, skarm);
    assert.equal(steg(lageI('2-docka', pagar), { gor: 'tick' }), pagar, skarm);
  }
});

test('kartan och scenen gäller den nya dealern, tills en annan väljs eller den raderas', () => {
  const start = pa('granska', { bockar: ALLA_BOCKAR });
  assert.deepEqual([valdDealer(start), medKarta(start)], [forstaDealern, [forstaDealern]]);
  const klar = steg(start, { gor: 'vidare' });
  const ny = valdDealer(klar);
  assert.deepEqual([ny.namn, medKarta(klar)], ['Dealer E', [ny, forstaDealern]]);
  // Valet står kvar när nästa dealer påbörjas och när steg 2 öppnas.
  assert.equal(valdDealer(steg(klar, { gor: 'vidare' }, { gor: 'ny', satt: 'film' })), ny);
  assert.equal(valdDealer(lageI('2-docka', steg(klar, { gor: 'vidare' }))), ny);
  assert.equal(valdDealer(steg(klar, { gor: 'valj-dealer', dealer: forstaDealern.id })), forstaDealern);
  assert.equal(valdDealer(steg(klar, { gor: 'radera', dealer: ny.id })), forstaDealern);
});

test('Godkänn inte går till dealrarna utan en ny dealer, och bara från granskningen', () => {
  const nu = steg(pa('granska', { bockar: ALLA_BOCKAR }), { gor: 'godkann-inte' });
  assert.deepEqual([nu.skarm, nu.dealrar, nu.vald], ['dealrar', dealrar, forstaDealern.id]);
  const bygge = pa('bygge');
  assert.equal(steg(bygge, { gor: 'godkann-inte' }), bygge);
});

test('ett byte av handens storlek tömmer bockarna', () => {
  const start = pa('granska', { bockar: ALLA_BOCKAR });
  assert.equal(steg(start, { gor: 'hand', hand: start.hand }), start);
  const nu = steg(start, { gor: 'hand', hand: 'stor' });
  assert.deepEqual([nu.hand, stopp(nu)], ['stor', 'bockar']);
});

test('en färdig figur stannar en gång, och Ta om steget börjar om samma steg', () => {
  let lage = lageI('2-docka', pa('dealrar'));
  assert.deepEqual([lage.skarm, lage.satt], ['bygge', 'figur']);
  for (let varv = 0; varv < 100 && !lage.stannade; varv += 1) lage = steg(lage, { gor: 'tick' });
  assert.ok(lage.stannade && lage.steg > 0 && lage.steg < BYGGSTEG - 1, `stannade i steg ${lage.steg}`);
  assert.equal(steg(lage, { gor: 'tick' }), lage, 'ett stannat bygge går inte vidare av sig självt');
  const igen = steg(lage, { gor: 'ta-om-steget' });
  assert.deepEqual([igen.skarm, igen.steg, igen.andel, igen.stannade], ['bygge', lage.steg, 0, false]);
  let klart = igen;
  for (let varv = 0; varv < 100 && klart.skarm === 'bygge'; varv += 1) {
    klart = steg(klart, { gor: 'tick' });
    assert.ok(!klart.stannade, 'det stannar bara en gång');
  }
  assert.equal(klart.skarm, 'granska');
});

test('Avbryt och Tillbaka går ett steg bakåt, och Bygg om granskas på nytt', () => {
  assert.equal(steg(nyDealer('figur', dealrar), { gor: 'vidare' }, { gor: 'tick' }, { gor: 'avbryt' }).skarm, 'fil');
  const kopt = steg(pa('bygge'), { gor: 'avbryt' });
  assert.deepEqual([kopt.skarm, kopt.bestallt, stopp(kopt)], ['kop-figur', true, null]);
  const pagar = pa('kop-figur', { ja: true, bestallt: true, andel: 0.5 });
  assert.equal(steg(pagar, { gor: 'tillbaka' }), pagar, 'ett köp på väg avbryts med Avbryt');
  assert.deepEqual([steg(pagar, { gor: 'avbryt' }).skarm, stopp(steg(pagar, { gor: 'avbryt' }))], ['kop-figur', 'ja']);
  const om = steg(pa('granska', { bockar: ALLA_BOCKAR }), { gor: 'bygg-om' });
  assert.deepEqual([om.skarm, om.steg, om.bockar.ansikte], ['bygge', 0, false]);
  // I kameran tas den senaste bilden om.
  const tva = steg(nyDealer('kamera', dealrar), { gor: 'vidare' }, { gor: 'ta-bilden' }, { gor: 'ta-bilden' }, { gor: 'ta-om' });
  assert.deepEqual([tva.vinkel, tva.bilder.fram !== null, tva.bilder.hoger], [1, true, null]);
});

test('en dealer som ett spel använder går inte att radera, men att ta ur listan', () => {
  const anvand = dealrar.find(({ lage, spel }) => lage === 'klar' && spel.length > 0);
  const ledig = dealrar.find(({ spel }) => spel.length === 0);
  assert.ok(anvand && ledig);
  const start = pa('dealrar');
  assert.deepEqual(steg(start, { gor: 'radera', dealer: anvand.id }).dealrar, dealrar);
  assert.deepEqual(steg(start, { gor: 'radera', dealer: ledig.id }).dealrar, dealrar.filter((dealer) => dealer !== ledig));
  const ur = steg(start, { gor: 'ur-listan', dealer: anvand.id });
  assert.equal(ur.dealrar.find(({ id }) => id === anvand.id)?.lage, 'ur-listan');
  assert.deepEqual(steg(ur, { gor: 'ta-tillbaka', dealer: anvand.id }).dealrar, dealrar);
});

test('en raderad dealers nummer används aldrig av en ny, som annars får den raderades utseende', () => {
  const sista = dealrar.at(-1);
  assert.ok(sista && sista.spel.length === 0);
  const nu = steg(pa('dealrar'), { gor: 'radera', dealer: sista.id }, { gor: 'ny', satt: 'docka' }, { gor: 'vidare' });
  const klar = nasta(nu);
  assert.deepEqual([klar.skarm, klar.dealrar.length], ['klar', dealrar.length]);
  assert.ok(!dealrar.some(({ id }) => id === klar.dealrar[0]?.id), klar.dealrar[0]?.id);
});
