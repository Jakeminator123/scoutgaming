// Bordssidans steg på servern: vem som kommer in, vad varje nej visar, och att ett fel aldrig ser ut som ett bord som inte finns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@scout/grund-databas';
import type { SpelarAktor } from '@scout/grund-konton';
import { PubliceringsFel } from '@scout/grund-publicering';
import { type Bordskalla, lasBordsstart, provaAdressen } from '../app/[bolag]/[spel]/[spelbord]/bordsstart.ts';
import { bordet } from '../texter/spelare/bordet.ts';

const VAG = '/provbolaget/blackjack/kvallsbordet';
const [HUSET, BOLAGET, ANNAT, SPELET, BORDET, SPELAREN, SCENEN, RUMMET, FILTEN] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((nr) => `00000000-0000-4000-8000-00000000000${nr}`) as [
  string, string, string, string, string, string, string, string, string,
];
const tx = {} as Tx;
const aktor = { slag: 'player', kontoId: SPELAREN } as SpelarAktor;

type Bolagslage = 'active' | 'suspended' | 'removed';
type Lage = {
  spel: 'draft' | 'live' | 'paused' | 'removed';
  konto: { bolagId: string; valuta: string; status: string } | null;
  bolag: Readonly<Record<string, Bolagslage>>;
  bord: boolean;
};
const OPPET: Lage = {
  spel: 'live',
  konto: { bolagId: BOLAGET, valuta: 'SEK', status: 'active' },
  bolag: { [HUSET]: 'active', [BOLAGET]: 'active', [ANNAT]: 'active' },
  bord: true,
};

/** Källorna med påhittade svar. frågor är det som lästes, i ordning. */
function kallan(andrat: Partial<Lage> = {}, byt: Partial<Bordskalla> = {}, val: object = {}): { kalla: Bordskalla; fragor: string[] } {
  const lage = { ...OPPET, ...andrat };
  const fragor: string[] = [];
  const version = {
    gameId: SPELET, operatorId: BOLAGET, spel: 'blackjack', valuta: 'SEK', version: 3, sprak: 'en',
    sceneId: SCENEN, sceneVersion: 7, backgroundId: RUMMET, tableDesignId: null, ownTableDesignId: FILTEN, ...val,
  };
  const svar = {
    slaUppAdress: async () => ({ traff: 'spel', gameId: SPELET }),
    lasSpelstart: async () => version,
    lasAktuellVersion: async () => ({ version, lage: lage.spel, oppet: lage.spel === 'live' }),
    lasKonto: async () => lage.konto && { id: SPELAREN, saldo: 0, ...lage.konto },
    lasBolag: async (_tx: Tx, ids: readonly string[]) =>
      new Map(ids.flatMap((id) => (lage.bolag[id] ? [[id, { id, lage: lage.bolag[id], hus: id === HUSET }]] : []))),
    lasBordForSpel: async () => (lage.bord ? { bordId: BORDET } : null),
    ...byt,
  } as unknown as Bordskalla;
  const kalla = Object.fromEntries(Object.entries(svar).map(([namn, las]) => [namn, (...arg: unknown[]) => {
    fragor.push(namn);
    return (las as (...arg: unknown[]) => unknown)(...arg);
  }])) as unknown as Bordskalla;
  return { kalla, fragor };
}
const start = (andrat?: Partial<Lage>, byt?: Partial<Bordskalla>) => lasBordsstart(tx, aktor, VAG, kallan(andrat, byt).kalla);
const spelare = (byt: Partial<NonNullable<Lage['konto']>>): Partial<Lage> => ({ konto: { ...OPPET.konto!, ...byt } });
const kastar = (fel: Error) => async (): Promise<never> => {
  throw fel;
};

test('bolagets spelare och Scouts får bordet, med spelets språk, sitt eget id och scenen som bolaget valde', async () => {
  // Scenens version är inte spelets, och bolagets eget bord är inte valt: då gäller scenens. Bolaget är spelets, också för
  // Scouts spelare, så att listan över bakgrunder och bord aldrig blir ett annat bolags.
  const scen = { bolagId: BOLAGET, sceneId: SCENEN, version: 7, val: { bakgrund: RUMMET, bord: null } };
  const oppen = { lage: 'oppen', bordId: BORDET, spelareId: SPELAREN, spel: 'blackjack', sprak: 'en', scen };
  assert.deepEqual(await start(), oppen);
  assert.deepEqual(await start(spelare({ bolagId: HUSET })), oppen);
  const { kalla } = kallan({}, {}, { backgroundId: null, tableDesignId: FILTEN, ownTableDesignId: null });
  assert.deepEqual(await lasBordsstart(tx, aktor, VAG, kalla), { ...oppen, scen: { ...scen, val: { bakgrund: null, bord: FILTEN } } });
});

test('varje nej ur tillträdet visar rätt sida, och inget av dem bär ett id, en scen eller frågar efter bordet', async () => {
  const konto = { lage: 'nekad', skal: 'konto' };
  const nej: readonly (readonly [string, Partial<Lage>, object])[] = [
    ['ett annat bolags spelare', spelare({ bolagId: ANNAT }), konto],
    ['ett annat bolags spelare vid ett stängt spel', { ...spelare({ bolagId: ANNAT }), spel: 'paused' }, konto],
    ['spelets bolag är avstängt', { bolag: { ...OPPET.bolag, [BOLAGET]: 'suspended' } }, konto],
    ['spelarens bolag är avstängt', { ...spelare({ bolagId: HUSET }), bolag: { ...OPPET.bolag, [HUSET]: 'suspended' } }, konto],
    ['fel valuta', spelare({ valuta: 'EUR' }), konto],
    ['bolaget saknas', { ...spelare({ bolagId: ANNAT }), bolag: { [BOLAGET]: 'active' } }, konto],
    ['kontot saknas', { konto: null }, konto],
    ['spelet är pausat', { spel: 'paused' }, { lage: 'finns_inte' }],
    ['spelet är borttaget', { spel: 'removed' }, { lage: 'finns_inte' }],
    ['spelarens konto är stängt', spelare({ status: 'suspended' }), { lage: 'nekad', skal: 'spelare_stangd' }],
  ];
  for (const [namn, lage, vantat] of nej) {
    const { kalla, fragor } = kallan(lage);
    const svar = await lasBordsstart(tx, aktor, VAG, kalla);
    assert.deepEqual(svar, vantat, namn);
    assert.doesNotMatch(JSON.stringify(svar), /0000-/, namn);
    assert.ok(!fragor.includes('lasBordForSpel'), namn);
  }
});

test('stängs spelet mellan adressen och läsningen ser sidan ut som för ett okänt bord', async () => {
  const saknas = kastar(new PubliceringsFel('saknas'));
  assert.equal(await provaAdressen(VAG, async () => ({ traff: 'spel', gameId: SPELET })), 'finns');
  for (const byt of [
    { slaUppAdress: saknas },
    { slaUppAdress: async () => ({ traff: 'flyttad' as const, adress: '/provbolaget/blackjack/nattbordet' }) },
    { lasSpelstart: saknas },
    { lasAktuellVersion: async () => null },
  ]) {
    const { kalla, fragor } = kallan({}, byt);
    assert.deepEqual(await lasBordsstart(tx, aktor, VAG, kalla), { lage: 'finns_inte' });
    // Kontot läses aldrig för ett bord som inte finns, så svaret kan inte skilja sig mellan två konton.
    assert.ok(!fragor.includes('lasKonto'), Object.keys(byt)[0]);
  }
  assert.deepEqual(await start({ bord: false }), { lage: 'finns_inte' });
});

test('ett lagringsfel blir aldrig ett bord som inte finns, i något steg', async () => {
  const lagring = new PubliceringsFel('lagring');
  // Så ser slaUppAdress ut när databasen inte svarar: saknas, med felet som orsak.
  const dolt = new PubliceringsFel('saknas', { orsak: lagring });
  await assert.rejects(provaAdressen(VAG, kastar(dolt)), lagring);
  await assert.rejects(start({}, { slaUppAdress: kastar(dolt) }), lagring);
  for (const namn of ['slaUppAdress', 'lasSpelstart', 'lasAktuellVersion', 'lasKonto', 'lasBolag', 'lasBordForSpel'] as const) {
    await assert.rejects(start({}, { [namn]: kastar(lagring) }), lagring, namn);
  }
  // Ett annat nej ur publiceringen är inte heller ett saknat bord.
  await assert.rejects(start({}, { lasSpelstart: kastar(new PubliceringsFel('nekad')) }), { kod: 'nekad' });
});

test('beskeden finns på båda språken, och upplysningen säger demo, 18+ och att dealern inte är en människa', () => {
  for (const [sprak, demo, dealern] of [['sv', /Demo utan riktiga pengar/, /Dealern är ingen människa/], ['en', /Demo without real money/, /dealer is not a real person/]] as const) {
    const { upplysning, saknas, konto, spelare_stangd: stangd } = bordet[sprak];
    for (const monster of [/18\+/, demo, dealern]) assert.match(upplysning, monster, sprak);
    assert.equal(new Set([saknas, konto, stangd].map(({ rubrik }) => rubrik.join(' '))).size, 3, sprak);
  }
  assert.equal(bordet.sv.saknas.rubrik.join(' '), 'Spelbordet finns inte eller är stängt just nu');
});
