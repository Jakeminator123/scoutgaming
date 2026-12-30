import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import { DatabaseError } from 'pg';
import { Lagringsfel, SakertFel, saktDatabasfel } from '../fel.ts';
import type { Lagringskod, Lagringsstatus } from '../typer.ts';

/** Ett fel så som drivrutinen lämnar det, med allt som inte får komma ut. */
function drivrutinsfel(kod: string, sparr?: string): DatabaseError {
  const fel = new DatabaseError('duplicate key value: hemligt-värde', 1, 'error');
  return Object.assign(fel, {
    code: kod,
    detail: 'Key (email)=(hemligt-värde) already exists.',
    where: 'SQL statement "SELECT hemlig_kolumn"',
    internalQuery: 'SELECT hemlig_kolumn',
    ...(sparr === undefined ? {} : { constraint: sparr }),
  });
}

test('varje felkod ur databasen får sin kod och sin status', () => {
  const vantat: readonly (readonly [string, Lagringskod, Lagringsstatus])[] = [
    ['23505', 'konflikt', 409],
    ['23503', 'konflikt', 409],
    ['40001', 'konflikt', 409],
    ['40P01', 'konflikt', 409],
    ['23514', 'ogiltig_data', 422],
    ['22P02', 'ogiltig_data', 422],
    ['55P03', 'upptaget', 423],
    ['42P01', 'saknar_tabell', 503],
    ['57014', 'otillganglig', 503],
    ['42501', 'otillganglig', 503],
    ['ECONNREFUSED', 'otillganglig', 503],
  ];
  for (const [sqlstate, kod, status] of vantat) {
    const fel = saktDatabasfel(drivrutinsfel(sqlstate));
    assert.deepEqual([fel.kod, fel.status], [kod, status], sqlstate);
  }
  const egna: readonly (readonly [Lagringskod, Lagringsstatus])[] = [
    ['saknar_schema', 503],
    ['fel_roll', 503],
    ['ogiltig_transaktion', 503],
    ['laseskalering', 409],
  ];
  for (const [kod, status] of egna) assert.equal(new Lagringsfel(kod).status, status, kod);
});

test('felet bär varken SQL, värden eller adress, inte ens när det skrivs ut i en logg', () => {
  const anslutning = Object.assign(new Error('connect ECONNREFUSED hemlig-värd:5432'), {
    code: 'ECONNREFUSED',
    address: 'hemlig-värd',
  });
  const okand = Object.assign(new Error('hemlig text'), { code: 'hemlig kod' });
  for (const orsak of [drivrutinsfel('23505', 'accounts_email_key'), anslutning, okand, 'hemlig text', null, undefined]) {
    for (const fel of [saktDatabasfel(orsak), new Lagringsfel('konflikt', { orsak }), new SakertFel('nekad', 403, { orsak })]) {
      const allt = [fel.message, String(fel), fel.stack, JSON.stringify(fel), inspect(fel, { showHidden: true, depth: 9 })];
      assert.doesNotMatch(allt.join('\n'), /hemlig/i);
    }
  }
  // Själva felkoden är ofarlig och behövs för att förstå en logg.
  assert.equal(saktDatabasfel(anslutning).cause, 'ECONNREFUSED');
  assert.equal(saktDatabasfel(okand).cause, undefined);
});

test('spärrens namn finns på felet men syns varken i JSON eller i texten', () => {
  const fel = saktDatabasfel(drivrutinsfel('23514', 'wallet_balance_guard'));
  assert.equal(fel.regel, 'wallet_balance_guard');
  assert.doesNotMatch(JSON.stringify(fel) + fel.message, /wallet_balance_guard/);
  assert.deepEqual(JSON.parse(JSON.stringify(fel)), { name: 'Lagringsfel', kod: 'ogiltig_data', status: 422 });
  assert.equal(saktDatabasfel(drivrutinsfel('23514')).regel, undefined);
  assert.equal(saktDatabasfel(drivrutinsfel('23514', "namn' med värde")).regel, undefined);
});

test('ett Lagringsfel går igenom orört', () => {
  const fel = new Lagringsfel('laseskalering', { regel: 'spel' });
  assert.equal(saktDatabasfel(fel), fel);
  assert.equal(new Lagringsfel('otillganglig', { orsak: fel }).cause, fel);
});

/** Så skriver ett annat paket sitt fel. Utan declare hade fältet skrivit över koden med undefined. */
class Provfel extends SakertFel {
  override readonly name = 'Provfel';
  declare readonly kod: 'saknas' | 'upptaget';
  constructor(kod: Provfel['kod']) {
    super(kod, kod === 'saknas' ? 404 : 409);
  }
}

test('varje fel till en användare är ett SakertFel med kod och status, också databasens', () => {
  // En enda regel i ytan och i kanalen räcker för alla paket.
  const svar = (fel: unknown): unknown => (fel instanceof SakertFel ? [fel.kod, fel.status] : null);
  assert.deepEqual(svar(new Provfel('saknas')), ['saknas', 404]);
  assert.deepEqual(svar(new Lagringsfel('upptaget')), ['upptaget', 423]);
  assert.deepEqual(svar(saktDatabasfel(drivrutinsfel('23505'))), ['konflikt', 409]);
  assert.equal(svar(drivrutinsfel('23505')), null);

  const grund = new SakertFel('nekad', 403);
  assert.ok(grund instanceof Error);
  assert.deepEqual([grund.name, grund.message], ['SakertFel', 'nekad']);
  assert.deepEqual(JSON.parse(JSON.stringify(new Provfel('upptaget'))), { name: 'Provfel', kod: 'upptaget', status: 409 });
});

test('ett annat pakets fel är inget databasfel, men följer med som orsak', () => {
  const fel = new Provfel('upptaget');
  const sakt = saktDatabasfel(fel);
  assert.ok(sakt instanceof Lagringsfel);
  assert.deepEqual([sakt.kod, sakt.status], ['otillganglig', 503]);
  assert.equal(sakt.cause, fel);
});
