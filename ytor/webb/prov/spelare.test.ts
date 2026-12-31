// Spelarens huvud: vem som tittar, och vilka val menyn får ha.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spelarmeny } from '../delar/spelarmeny.ts';
import { lasSpelaren, sprakHos, type Spelarprov } from '../delar/spelare.ts';
import { KAKNAMN } from '../kakor.ts';
import { finns } from '../sidor.ts';
import { VAGHUVUD } from '../texter/sprak.ts';
import { tomMiljo } from './miljohjalp.ts';

const SPELAREN = { namn: 'Provspelaren', sprak: 'sv', saldo: 125_050, valuta: 'SEK' } as const;
const med = (cookie: string) => new Headers({ cookie });
const inloggad = med(`${KAKNAMN.player}=x`);
const svarar = (svar: Awaited<ReturnType<Spelarprov>>): Spelarprov => async () => svar;

test('utan spelarens kaka är besökaren utloggad, och databasen frågas aldrig', async () => {
  const aldrig: Spelarprov = () => assert.fail('databasen ska inte frågas');
  for (const cookie of ['', `${KAKNAMN.scout}=x; ${KAKNAMN.operator}=x`, `annat=${KAKNAMN.player}`]) {
    assert.deepEqual(await lasSpelaren(med(cookie), aldrig), { lage: 'utloggad' }, cookie);
  }
});

test('en inloggad får namn och saldo, och ett saldo som inte gick att läsa blir aldrig 0', async () => {
  const fragade: Headers[] = [];
  const spelare = await lasSpelaren(inloggad, async (huvuden) => {
    fragade.push(huvuden);
    return { data: SPELAREN };
  });
  assert.deepEqual(spelare, { lage: 'inne', ...SPELAREN });
  assert.deepEqual(fragade, [inloggad]);
  const utan = { ...SPELAREN, saldo: null, valuta: null };
  assert.deepEqual(await lasSpelaren(inloggad, svarar({ data: utan })), { lage: 'inne', ...utan });
});

test('en session som är slut är utloggad, och ett fel fäller aldrig sidan', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  assert.deepEqual(await lasSpelaren(inloggad, svarar({ nej: 'logga_in' })), { lage: 'utloggad' });
  for (const nej of ['nekad', 'fel'] as const) assert.deepEqual(await lasSpelaren(inloggad, svarar({ nej })), { lage: 'fel' }, nej);
  assert.equal(logg.mock.callCount(), 0);

  const kastar: Spelarprov = async () => {
    throw new TypeError('Provspelaren har 1250 kronor');
  };
  assert.deepEqual(await lasSpelaren(inloggad, kastar), { lage: 'fel' });
  assert.deepEqual(logg.mock.calls[0]?.arguments, ['Spelarens huvud kunde inte läsas: TypeError']);

  // Den riktiga läsningen, med en kaka men utan inställningar.
  tomMiljo();
  assert.deepEqual(await lasSpelaren(med(`${KAKNAMN.player}=${'0'.repeat(64)}`)), { lage: 'fel' });
  assert.match(String(logg.mock.calls[1]?.arguments[0]), /WEBB_DATABAS_URL/);
});

test('menyn har bara sidor som finns', () => {
  assert.deepEqual(spelarmeny(() => true), ['/profil', '/historik']);
  assert.deepEqual(spelarmeny((vag) => vag === '/historik'), ['/historik']);
  assert.deepEqual(spelarmeny(() => false), []);
  // Med den riktiga sidlistan: båda sidorna är byggda.
  assert.deepEqual(spelarmeny(finns), ['/profil', '/historik']);
});

test('profilens språk går före webbläsarens, och utan profil gäller webbläsarens', () => {
  const huvuden = (webblasarens: string, vag = '/lobby') => new Headers({ 'accept-language': webblasarens, [VAGHUVUD]: vag });
  const inne = (sprak: 'sv' | 'en') => ({ lage: 'inne', ...SPELAREN, sprak }) as const;
  assert.equal(sprakHos(inne('en'), huvuden('sv-SE')), 'en');
  assert.equal(sprakHos(inne('sv'), huvuden('en-GB')), 'sv');
  for (const lage of ['utloggad', 'fel'] as const) {
    assert.equal(sprakHos({ lage }, huvuden('en-GB')), 'en', lage);
    assert.equal(sprakHos({ lage }, huvuden('sv-SE')), 'sv', lage);
    assert.equal(sprakHos({ lage }, huvuden('')), 'sv', lage);
  }
  // Där bara svenska finns gäller den, också för en spelare med engelska.
  assert.equal(sprakHos(inne('en'), huvuden('en-GB', '/visning')), 'sv');
});
