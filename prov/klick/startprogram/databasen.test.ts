import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kravEgenDator, lasBesked } from './databasen.ts';

const HEMLIG = ['bara', 'ett', 'prov'].join('-');
/** Hopsatt av delar, så att den aldrig ser ut som en riktig adress. */
const adress = (roll: string, vard: string): string =>
  `${['postgresql', '//'].join(':')}${[[roll, HEMLIG].join(':'), vard].join('@')}:5432/prov?sslmode=verify-full`;
const besked = (byt: Record<string, unknown> = {}): unknown => ({
  migrator: adress('migrator', '127.0.0.1'), webb: adress('webb', '127.0.0.1'), studio: adress('studio', '127.0.0.1'),
  dealerworker: adress('dealerworker', '127.0.0.1'), spelserver: adress('spelserver', '127.0.0.1'), ca: 'ett certifikat', ...byt,
});

/** Felet får varken bära lösenordet eller värden. */
function nekas(gor: () => unknown, vard: string, text?: RegExp): void {
  assert.throws(gor, (fel: Error) => {
    assert.ok(!fel.message.includes(HEMLIG) && !fel.message.includes(vard), 'felet säger adressen');
    if (text) assert.match(fel.message, text);
    return true;
  }, vard);
}

test('bara den egna datorns adresser går igenom, och felet säger aldrig adressen', () => {
  for (const vard of ['127.0.0.1', '[::1]', 'localhost']) {
    assert.equal(kravEgenDator(adress('webb', vard)), adress('webb', vard));
  }
  const andra = [
    'db.example.test', 'localhost.example.test', '127.0.0.1.example.test', 'localhost.', '0.0.0.0', '127.0.0.2', '192.0.2.4',
    '[::]', '127.0.0.1%2fexample.test', 'localhost,db.example.test',
  ];
  for (const vard of andra) nekas(() => kravEgenDator(adress('webb', vard)), vard);
  nekas(() => kravEgenDator(`${adress('webb', '127.0.0.1')}&host=db.example.test`), 'db.example.test');
});

test('beskedet har en adress per roll, och var och en ligger på den egna datorn', () => {
  assert.deepEqual(lasBesked(besked({ mer: 1 })), besked());
  nekas(() => lasBesked(besked({ webb: adress('migrator', '127.0.0.1') })), '127.0.0.1', /webb har en annan roll/);
  nekas(() => lasBesked(besked({ migrator: adress('webb', '127.0.0.1') })), '127.0.0.1', /migrator har en annan roll/);
  // Webbens adress i studions process hade gett studion mer än den får.
  nekas(() => lasBesked(besked({ studio: adress('webb', '127.0.0.1') })), '127.0.0.1', /studio har en annan roll/);
  nekas(() => lasBesked(besked({ dealerworker: adress('studio', '127.0.0.1') })), '127.0.0.1', /dealerworker har en annan roll/);
  // Bara spelservern får ändra ett saldo.
  nekas(() => lasBesked(besked({ spelserver: adress('webb', '127.0.0.1') })), '127.0.0.1', /spelserver har en annan roll/);
  for (const roll of ['migrator', 'webb', 'studio', 'dealerworker', 'spelserver']) {
    nekas(() => lasBesked(besked({ [roll]: adress(roll, 'db.example.test') })), 'db.example.test', /egna datorn/);
  }
});

test('ett besked med fel form nekas', () => {
  for (const ra of [
    undefined, null, 'klar', [], {}, besked({ migrator: undefined }), besked({ webb: 1 }), besked({ studio: undefined }),
    besked({ dealerworker: '' }), besked({ spelserver: undefined }), besked({ ca: '' }),
  ]) {
    assert.throws(() => lasBesked(ra), /saknar en adress eller certifikatet/);
  }
});
