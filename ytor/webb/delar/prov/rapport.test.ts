// Rapportens räkning ur planbokens rader. Läsningen och behörigheten prövas mot en databas i prov/klick och prov/hand.
// Tre av fallen är partner-workspace-visual rad 137, 164 och 191.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolagsrad } from '@scout/grund-planbok/rapport';
import { belopp } from '@scout/visning-utseende/belopp';
import { rapportord } from '../../texter/rapport.ts';
import { byggRapport, forandringen, lasVal, staplar, valvag } from '../rapport.ts';

const NU = new Date('2030-01-08T12:34:56.789Z');
const rad = (dag: string, spelId: string, insats: number, ater: number, val: Partial<Bolagsrad> = {}): Bolagsrad => ({
  dag, spelId, valuta: 'SEK', rundor: 1, insats, ater, netto: insats - ater, varavScout: { rundor: 0, insats: 0, ater: 0 }, ...val,
});
const bygg = (rader: readonly Bolagsrad[], val: Partial<Parameters<typeof byggRapport>[0]> = {}) =>
  byggRapport({ rader, fore: [], namn: new Map([['a', 'Spel A'], ['b', 'Spel B']]), val: { dagar: 7, valuta: null }, hemvaluta: 'SEK', nu: NU, medScout: false, ...val });

// Rad 137.
test('utan rundor är talen 0 i bolagets valuta, varje dag finns, och inget jämförs', () => {
  const rapport = bygg([], { hemvaluta: 'EUR', medScout: true });
  assert.deepEqual(rapport.summa, { valuta: 'EUR', rundor: 0, insats: 0, ater: 0, netto: 0 });
  assert.deepEqual([rapport.valuta, rapport.valutor, rapport.fore, rapport.spelen], ['EUR', [], null, []]);
  assert.deepEqual(rapport.scout, { rundor: 0, insats: 0, ater: 0 });
  assert.equal(rapport.perDag.length, 7);
  assert.ok(staplar(rapport).staplar.every(({ hojd, text }) => hojd === 0 && text === rapportord.perDag.tom));
});

test('7 och 30 dagar är hela dygn till och med i dag, och varje rad hamnar på sin dag', () => {
  const rader = [rad('2030-01-08', 'a', 12_345, 0), rad('2030-01-08', 'b', 55, 100), rad('2030-01-02', 'a', 6_200, 200, { rundor: 3 })];
  const { perDag, summa } = bygg(rader);
  assert.deepEqual(perDag.map(({ dag }) => dag), ['02', '03', '04', '05', '06', '07', '08'].map((dag) => `2030-01-${dag}`));
  assert.deepEqual([perDag[0], perDag[1], perDag[6]], [
    { dag: '2030-01-02', rundor: 3, insats: 6_200, netto: 6_000 },
    { dag: '2030-01-03', rundor: 0, insats: 0, netto: 0 },
    { dag: '2030-01-08', rundor: 2, insats: 12_400, netto: 12_300 },
  ]);
  assert.deepEqual(summa, { valuta: 'SEK', rundor: 5, insats: 18_600, ater: 300, netto: 18_300 });
  assert.deepEqual(staplar({ perDag, valuta: 'SEK' }).staplar.map(({ hojd }) => hojd), [50, 0, 0, 0, 0, 0, 100]);

  const manaden = bygg(rader, { val: { dagar: 30, valuta: null } }).perDag;
  assert.deepEqual([manaden.length, manaden[0]?.dag, manaden[29]?.dag], [30, '2029-12-10', '2030-01-08']);
});

// Rad 164.
test('förändringen visas bara mot en period med rundor i samma valuta, som ord och det förra talet', () => {
  const nu = [rad('2030-01-08', 'a', 2_000, 0)];
  assert.equal(bygg(nu).fore, null);
  assert.equal(bygg(nu, { fore: [rad('2030-01-01', 'a', 900, 0, { valuta: 'EUR' })] }).fore, null);
  const { summa, fore } = bygg(nu, { fore: [rad('2029-12-30', 'a', 700, 1_000), rad('2030-01-01', 'b', 300, 0)] });
  assert.deepEqual(fore, { valuta: 'SEK', rundor: 2, insats: 1_000, ater: 1_000, netto: 0 });

  assert.deepEqual(forandringen(summa.insats, fore!.insats, 'SEK'), { riktning: 'upp', text: `Upp från ${belopp(1_000, 'SEK')}` });
  assert.deepEqual(forandringen(summa.rundor, fore!.rundor, null), { riktning: 'ner', text: 'Ner från 2' });
  assert.deepEqual(forandringen(-5, -5, 'SEK'), { riktning: 'lika', text: `Lika, ${belopp(-5, 'SEK')} förut` });
  // Ett tal som saknas eller inte går att läsa är inget att jämföra med.
  for (const [a, b] of [[5, null], [Number.NaN, 5], [5, 0.5]] as const) assert.equal(forandringen(a, b, 'SEK'), null);
});

// Rad 191.
test('en valuta i taget: störst insats är förvald, ett okänt val ger förvalet, och inget läggs ihop', () => {
  const rader = [
    rad('2030-01-08', 'a', 500, 0, { varavScout: { rundor: 1, insats: 500, ater: 0 } }),
    rad('2030-01-08', 'a', 900, 100, { valuta: 'EUR', varavScout: { rundor: 1, insats: 70, ater: 10 } }),
    rad('2030-01-07', 'b', 300, 0, { valuta: 'EUR' }),
  ];
  const vald = (fraga: string) => bygg(rader, { val: lasVal(new URLSearchParams(fraga)), medScout: true });
  for (const fraga of ['', 'valuta=USD', 'valuta=eur', 'valuta=', 'dagar=8&valuta=SEK%20', 'dagar=30x']) {
    const { valuta, valutor, dagar, summa } = vald(fraga);
    assert.deepEqual([valuta, valutor, dagar, summa.insats], ['EUR', ['EUR', 'SEK'], 7, 1_200], fraga);
  }
  const kronor = vald('dagar=30&valuta=SEK');
  assert.deepEqual([kronor.dagar, kronor.valuta, kronor.summa.insats, kronor.spelen.length], [30, 'SEK', 500, 1]);
  assert.deepEqual([kronor.scout, vald('').scout], [{ rundor: 1, insats: 500, ater: 0 }, { rundor: 1, insats: 70, ater: 10 }]);
  // Bolagets egen sida får aldrig Scouts del.
  assert.equal(bygg(rader).scout, null);

  assert.equal(valvag('/spelbolag/nord/rapport', 30, null), '/spelbolag/nord/rapport?dagar=30');
  assert.equal(valvag('/chef/bolag/nord#rapport', 7, 'EUR'), '/chef/bolag/nord?dagar=7&valuta=EUR#rapport');
});

test('spelen står med störst insats först, och ett borttaget spel står kvar med sina pengar', () => {
  const rader = [rad('2030-01-07', 'a', 100, 0), rad('2030-01-08', 'borta', 700, 900), rad('2030-01-08', 'a', 200, 50), rad('2030-01-08', 'b', 300, 0)];
  const { spelen, summa } = bygg(rader);
  assert.deepEqual(spelen.map(({ namn, rundor, insats, ater, netto }) => [namn, rundor, insats, ater, netto]), [
    [rapportord.borttaget, 1, 700, 900, -200], ['Spel A', 2, 300, 50, 250], ['Spel B', 1, 300, 0, 300],
  ]);
  assert.equal(spelen.reduce((hittills, { netto }) => hittills + netto, 0), summa.netto);
});

test('ett tal som inte är hela ören stoppar rapporten, och blir aldrig 0', () => {
  for (const trasigt of [0.5, Number.NaN, Number.MAX_SAFE_INTEGER, null as unknown as number, '100' as unknown as number]) {
    const rader = [rad('2030-01-08', 'a', 1, 0), rad('2030-01-07', 'a', trasigt, 0)];
    assert.throws(() => bygg(rader), RangeError, String(trasigt));
    assert.throws(() => bygg([], { fore: rader }), RangeError, String(trasigt));
  }
  const scouts = rad('2030-01-08', 'a', 1, 0, { varavScout: { rundor: 1, insats: Number.NaN, ater: 0 } });
  assert.throws(() => bygg([scouts], { medScout: true }), RangeError);
});
