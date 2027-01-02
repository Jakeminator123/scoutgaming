// Spelarens summor och rundor som text, och vägen hem. Läsningarna mot en databas prövas i prov/klick/startat/sidan.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { type Historiken, visaHistoriken } from '../app/historik/historiken.ts';
import { hemmet, oppetBolag } from '../app/profil/spelaruppgifter.ts';

type Runda = Historiken['rundor'][number];
const SPEL = '00000000-0000-4000-8000-0000000000a1';
const runda = (nr: number, u: Partial<Runda> = {}): Runda => ({
  rundaId: `runda-${nr}`, spelId: SPEL, insats: 5_000, ater: 10_000, netto: 5_000, valuta: 'SEK', vid: new Date('2026-12-30T19:05:00Z'), ...u,
});
const SUMMOR = { valuta: 'SEK', rundor: 2, vunna: 1, forlorade: 1, insats: 123_400, ater: 100_000, netto: -23_400, senaste: null };
const historiken = (u: Partial<Historiken> = {}): Historiken => ({
  spelare: { namn: 'Provspelaren', sprak: 'sv', saldo: 125_050, valuta: 'SEK' },
  bolag: null, summor: SUMMOR, rundor: [], namn: new Map([[SPEL, 'Kvällsbordet']]), ...u,
});

/** Intl har hårda mellanrum och ett eget minustecken. */
const enkel = (text: string) => text.replace(/\s/g, ' ').replace(/\u2212/g, '-');
const summorna = (h: Historiken, sprak: 'sv' | 'en' = 'sv') =>
  Object.fromEntries((visaHistoriken(h, sprak).summor ?? assert.fail('inga summor')).map(({ namn, varde }) => [namn, enkel(varde)]));
const raderna = (rundor: readonly Runda[], sprak: 'sv' | 'en' = 'sv') =>
  visaHistoriken(historiken({ rundor }), sprak).rader.map((rad) => ({
    ...rad, nar: enkel(rad.nar), insats: enkel(rad.insats), ater: enkel(rad.ater), netto: enkel(rad.netto),
  }));

test('summorna är plånbokens tal, på spelarens språk, och saldot står bara i huvudet', () => {
  assert.deepEqual(summorna(historiken()), {
    'Spelade rundor': '2', Vunna: '1', Förlorade: '1', Insats: '1 234,00 kr', Tillbaka: '1 000,00 kr', Resultat: '-234,00 kr',
  });
  assert.deepEqual(summorna(historiken(), 'en'), {
    'Rounds played': '2', Won: '1', Lost: '1', Bet: 'SEK 1,234.00', Returned: 'SEK 1,000.00', Result: '-SEK 234.00',
  });
  // Talen står som de kom. Hade webben räknat om dem hade ett tal som inte går ihop rättats här.
  assert.equal(summorna(historiken({ summor: { ...SUMMOR, netto: 100 } })).Resultat, '1,00 kr');
});

test('på en telefon står bara antalet rundor och resultatet före listan', () => {
  const { summor } = visaHistoriken(historiken(), 'sv');
  assert.deepEqual(summor?.filter(({ forst }) => forst).map(({ namn }) => namn), ['Spelade rundor', 'Resultat']);
});

test('en runda har spelets namn, svensk tid och utfallet efter tecknet på netto', () => {
  const rader = raderna([
    runda(1),
    runda(2, { ater: 0, netto: -5_000, vid: new Date('2026-07-01T22:30:00Z') }),
    runda(3, { ater: 5_000, netto: 0 }),
  ]);
  assert.deepEqual(rader, [
    { nyckel: 'runda-1', spel: 'Kvällsbordet', nar: '30 dec. 2026 20:05', insats: '50,00 kr', ater: '100,00 kr', netto: '50,00 kr', utfall: 'vinst' },
    // Efter midnatt i Sverige, fast servern går i en annan tid.
    { nyckel: 'runda-2', spel: 'Kvällsbordet', nar: '2 juli 2026 00:30', insats: '50,00 kr', ater: '0,00 kr', netto: '-50,00 kr', utfall: 'forlust' },
    { nyckel: 'runda-3', spel: 'Kvällsbordet', nar: '30 dec. 2026 20:05', insats: '50,00 kr', ater: '50,00 kr', netto: '0,00 kr', utfall: 'lika' },
  ]);
  assert.equal(raderna([runda(1)], 'en')[0]?.nar, '30 Dec 2026, 20:05');
});

test('ett belopp som inte går att läsa blir ett streck och inget utfall, aldrig 0', () => {
  for (const trasigt of [null, undefined, Number.NaN, 0.5, 2 ** 53, '5000'] as unknown as number[]) {
    const [rad] = raderna([runda(1, { insats: trasigt, ater: trasigt, netto: trasigt })]);
    assert.deepEqual([rad?.insats, rad?.ater, rad?.netto, rad?.utfall], ['—', '—', '—', null], String(trasigt));
    const summor = summorna(historiken({ summor: { ...SUMMOR, rundor: trasigt, insats: trasigt, netto: trasigt } }));
    assert.deepEqual([summor['Spelade rundor'], summor.Insats, summor.Resultat], ['—', '—', '—'], String(trasigt));
  }
  assert.equal(raderna([runda(1, { valuta: '' })])[0]?.insats, '—');
  assert.equal(raderna([runda(1, { vid: new Date(Number.NaN) })])[0]?.nar, '—');
});

test('summor som inte gick att läsa blir aldrig nollor, och sidan säger inte att historiken är tom', () => {
  assert.deepEqual(visaHistoriken(historiken({ summor: null }), 'sv'), { summor: null, rader: [], fler: false });
  // Med rundor kvar: raderna står, summorna gör det inte.
  const bild = visaHistoriken(historiken({ summor: null, rundor: [runda(1)] }), 'sv');
  assert.deepEqual([bild.summor, bild.rader.length], [null, 1]);
  // Sidan är .tsx och går inte att köra här, så villkoren läses ur koden.
  const sidan = readFileSync(join(import.meta.dirname, '../app/historik/page.tsx'), 'utf8');
  assert.match(sidan, /\{summor \? \([\s\S]*\{ord\.summor\.rubrik\}[\s\S]*\) : \(\s*<div role="alert"[\s\S]*\{ord\.olast\.rubrik\}/);
  assert.match(sidan, /\{rader\.length === 0 && summor \? \(\s*<section [^>]*>\s*<h2 [^>]*>\{ord\.tomt\.rubrik\}/);
});

test('en ny spelare har noll rundor i sin egen valuta och ingen rad', () => {
  const summor = { valuta: 'EUR', rundor: 0, vunna: 0, forlorade: 0, insats: 0, ater: 0, netto: 0, senaste: null };
  const ny = historiken({ spelare: { namn: 'Ny', sprak: 'sv', saldo: 0, valuta: 'EUR' }, summor, namn: new Map() });
  assert.deepEqual(summorna(ny), {
    'Spelade rundor': '0', Vunna: '0', Förlorade: '0', Insats: '0,00 €', Tillbaka: '0,00 €', Resultat: '0,00 €',
  });
  const { rader, fler } = visaHistoriken(ny, 'sv');
  assert.deepEqual([rader, fler], [[], false]);
});

test('två valutor står var för sig, i ordningen från plånboken', () => {
  const rundor = [runda(1, { valuta: 'EUR', ater: 0, netto: -5_000 }), runda(2)];
  assert.deepEqual(raderna(rundor).map(({ insats, netto, utfall }) => [insats, netto, utfall]), [
    ['50,00 €', '-50,00 €', 'forlust'],
    ['50,00 kr', '50,00 kr', 'vinst'],
  ]);
  // Summorna är plånbokens och ändras inte av rundorna.
  assert.equal(summorna(historiken({ rundor })).Insats, '1 234,00 kr');
});

test('ett spel utan namn heter Borttaget spel, med samma belopp', () => {
  const [med] = raderna([runda(1)]);
  const [utan] = raderna([runda(1, { spelId: '00000000-0000-4000-8000-0000000000a2' })]);
  assert.deepEqual(utan, { ...med, spel: 'Borttaget spel' });
  assert.equal(raderna([runda(1, { spelId: 'okant' })], 'en')[0]?.spel, 'Removed game');
});

test('sidan säger att det finns äldre rundor bara när det gör det', () => {
  const rundor = Array.from({ length: 50 }, (_, nr) => runda(nr));
  for (const [antal, fler] of [[50, false], [51, true]] as const) {
    const bild = visaHistoriken(historiken({ rundor, summor: { ...SUMMOR, rundor: antal } }), 'sv');
    assert.deepEqual([bild.rader.length, bild.fler], [50, fler], String(antal));
  }
});

test('hemmet är bolagets lobby för ett öppet bolags spelare, annars Scouts', () => {
  const bolag = { slug: 'provbolaget', namn: 'Provbolaget', lage: 'active', hus: false } as const;
  const scouts = { lobby: '/lobby', efterUtloggning: '/' };
  assert.deepEqual(oppetBolag(bolag), { slug: 'provbolaget', namn: 'Provbolaget' });
  assert.deepEqual(hemmet(oppetBolag(bolag)), { lobby: '/provbolaget', efterUtloggning: '/provbolaget' });
  for (const annat of [{ ...bolag, hus: true }, { ...bolag, lage: 'suspended' }, { ...bolag, lage: 'removed' }, undefined] as const) {
    assert.equal(oppetBolag(annat), null);
    assert.deepEqual(hemmet(oppetBolag(annat)), scouts);
  }
});
