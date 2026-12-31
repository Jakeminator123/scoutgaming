// Bordets adress: exakt form, gammalt namn, samma svar för allt som saknas, och vägen tillbaka till lobbyn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Las } from '@scout/grund-databas';
import { slaUppAdress } from '@scout/grund-publicering';
import { bordsvag, provaAdressen } from '../app/[bolag]/[spel]/[spelbord]/bordsstart.ts';
import { lobbynUr } from '../app/lobby/lobbyval.ts';

const NU = '/provbolaget/blackjack/kvallsbordet';
const FORR = '/provbolaget/blackjack/gamla-bordet';

/** Den riktiga uppslagningen mot en påhittad databas. Bara provbolagets bord finns, med sitt nuvarande och sitt förra namn. */
function databasen(): { db: Las; fragor: unknown[] } {
  const fragor: unknown[] = [];
  const query = async (_sql: string, varden: readonly unknown[]) => {
    fragor.push(varden);
    const finns = varden[0] === 'provbolaget' && ['kvallsbordet', 'gamla-bordet'].includes(String(varden[1]));
    return { rows: finns ? [{ gameId: 'spelet', spel: 'blackjack', bord: 'kvallsbordet' }] : [] };
  };
  return { db: { query } as unknown as Las, fragor };
}
const med = (db: Las) => (vag: string) => slaUppAdress(db, vag);
const vagen = (adress: string) => bordsvag(new Headers({ 'x-scout-vag': adress }));

test('det nuvarande namnet öppnar bordet, och ett gammalt leder till det nya', async () => {
  const { db } = databasen();
  assert.equal(await provaAdressen(NU, med(db)), 'finns');
  assert.deepEqual(await provaAdressen(FORR, med(db)), { flyttad: NU });
});

test('ett okänt bolag och ett okänt bord ger samma svar', async () => {
  const { db, fragor } = databasen();
  for (const vag of ['/okant-bolag/blackjack/kvallsbordet', '/provbolaget/blackjack/okant-bord']) assert.equal(await provaAdressen(vag, med(db)), 'finns_inte', vag);
  assert.equal(fragor.length, 2);
});

test('fel form ger samma svar, och databasen frågas aldrig', async () => {
  const { db, fragor } = databasen();
  for (const adress of [
    '', '/', '/provbolaget', '/provbolaget/blackjack', `${NU}/`, `${NU}/mer`, '/provbolaget/okant/kvallsbordet', '/Provbolaget/blackjack/kvallsbordet',
    '/provbolaget/Blackjack/kvallsbordet', '/provbolaget/blackjack/Kvallsbordet', '/provbolaget/blackjack/kv%61llsbordet', '/prov%62olaget/blackjack/kvallsbordet',
    `/${NU}`, NU.slice(1), '/provbolaget//kvallsbordet', '/provbolaget/blackjack/k', '/chef/blackjack/kvallsbordet', `/${'a'.repeat(64)}/blackjack/kvallsbordet`,
  ]) {
    assert.equal(await provaAdressen(vagen(adress), med(db)), 'finns_inte', adress);
  }
  assert.deepEqual(fragor, []);
});

test('en fråga i adressen ändrar inget: varken bordet, bolaget eller målet', async () => {
  const { db, fragor } = databasen();
  const fraga = '?bolag=annat-bolag&bord=annat&till=https://ond.example&version=1';
  assert.equal(await provaAdressen(vagen(NU + fraga), med(db)), 'finns');
  assert.deepEqual(await provaAdressen(vagen(FORR + fraga), med(db)), { flyttad: NU });
  assert.deepEqual(fragor, [['provbolaget', 'kvallsbordet'], ['provbolaget', 'gamla-bordet']]);
  assert.equal(bordsvag(new Headers()), '');
});

test('Till lobbyn går till bolagets lobby, och till Scouts när bolagets namn har fel form', () => {
  for (const adress of [NU, `${NU}?bolag=annat`, '/provbolaget/okant/x', '/provbolaget']) assert.equal(lobbynUr(adress), '/provbolaget', adress);
  for (const adress of ['', '/', '/Provbolaget/blackjack/x', '//ond.example/blackjack/x', '/chef/blackjack/x', '/prov%62olaget/blackjack/x']) assert.equal(lobbynUr(adress), '/lobby', adress);
});
