// Bordssidans steg på servern: vem som kommer in, vad varje nej visar, och att ett fel aldrig ser ut som ett bord som inte finns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PubliceringsFel } from '@scout/grund-publicering';
import { type Bordskalla, lasBordsstart, provaAdressen } from '../app/[bolag]/[spel]/[spelbord]/bordsstart.ts';
import { bordet } from '../texter/spelare/bordet.ts';
import { aktor, BOLAGET, BORDET, FILTEN, HUSET, kallan, type Lage, NEJ, RUMMET, SCENEN, SPELAREN, SPELET, spelare, tx, VAG } from './bordskallan.ts';

const start = (andrat?: Partial<Lage>, byt?: Partial<Bordskalla>) => lasBordsstart(tx, aktor, VAG, kallan(andrat, byt).kalla);
const kastar = (fel: Error) => async (): Promise<never> => {
  throw fel;
};

test('bolagets spelare och Scouts får bordet, med spelets språk, sitt eget id och scenen som bolaget valde', async () => {
  // Scenens version är inte spelets, och bolagets eget bord är inte valt: då gäller scenens. Bolaget är spelets, också för
  // Scouts spelare, så att listan över bakgrunder och bord aldrig blir ett annat bolags.
  const scen = { bolagId: BOLAGET, spelversion: 3, sceneId: SCENEN, version: 7, val: { bakgrund: RUMMET, bord: null } };
  const oppen = { lage: 'oppen', bordId: BORDET, spelareId: SPELAREN, spel: 'blackjack', sprak: 'en', scen };
  assert.deepEqual(await start(), oppen);
  assert.deepEqual(await start(spelare({ bolagId: HUSET })), oppen);
  const { kalla } = kallan({}, {}, { backgroundId: null, tableDesignId: FILTEN, ownTableDesignId: null });
  assert.deepEqual(await lasBordsstart(tx, aktor, VAG, kalla), { ...oppen, scen: { ...scen, val: { bakgrund: null, bord: FILTEN } } });
});

test('varje nej ur tillträdet visar rätt sida, och inget av dem bär ett id, en scen eller frågar efter bordet', async () => {
  for (const [namn, lage, vantat] of NEJ) {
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
