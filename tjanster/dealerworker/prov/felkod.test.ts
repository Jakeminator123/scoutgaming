// Ett fel blir en kod ur listan och ett ja eller nej till omtag, aldrig en text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, Lagringsfel, transaktion } from '@scout/grund-databas';
import { FilFel } from '@scout/grund-filer';
import { type Felkod, JobbFel } from '@scout/grund-jobb';
import { felkodFor, loggkodFor, markDatabasen } from '../felkod.ts';
import { Jobbstopp } from '../typer.ts';

const TEXT = 'Person A bor på en gata';

test('varje sorts fel får sin kod, och bara databasen, fillagret och ett Jobbstopp med omtag får ett försök till', () => {
  const fall: readonly [unknown, Felkod, boolean][] = [
    [new Jobbstopp('underlag'), 'underlag', false],
    [new Jobbstopp('lagring', { omtag: true }), 'lagring', true],
    [new Jobbstopp(TEXT as Felkod, { omtag: true }), 'okant', false],
    [new Lagringsfel('upptaget'), 'databas', true],
    [new FilFel('lagring'), 'lagring', true],
    [new FilFel('saknas'), 'lagring', true],
    [new JobbFel('felformad'), 'okant', false],
    [Object.assign(new Error(TEXT), { kod: 'databas', code: '23505' }), 'okant', false],
    [TEXT, 'okant', false],
    [undefined, 'okant', false],
  ];
  for (const [fel, kod, omtag] of fall) assert.deepEqual(felkodFor(fel), { kod, omtag });
});

test('ett fel ur poolen känns igen också utan kod: ur en fråga, en anslutning och en transaktion', async () => {
  const brutet = (): Promise<never> => Promise.reject(new Error('Connection terminated unexpectedly'));
  const fangat = async (arbete: Promise<unknown>): Promise<unknown> => arbete.then(() => assert.fail('inget fel'), (fel: unknown) => fel);
  const utan = markDatabasen({ query: brutet, connect: brutet, end: async () => {} });
  const mitt: Databaspool = {
    query: brutet,
    connect: async () => ({ query: async (sql: string) => (sql === 'SELECT 1' ? brutet() : { rows: [], rowCount: 0, command: sql }), release() {} }),
    end: async () => {},
  };
  for (const arbete of [
    utan.query('SELECT 1'), transaktion(utan, async () => {}), transaktion(markDatabasen(mitt), (tx) => tx.query('SELECT 1')),
  ]) {
    const fel = await fangat(arbete);
    assert.deepEqual(felkodFor(fel), { kod: 'databas', omtag: true });
    assert.equal(loggkodFor(fel), 'otillganglig');
  }
  assert.equal(felkodFor(await fangat(transaktion(markDatabasen(mitt), brutet))).kod, 'okant', 'felet kom ur koden, inte ur databasen');
});

test('klienten behåller det som transaktionen behöver: svaret om läget, och att en trasig anslutning kastas', async () => {
  const slappta: unknown[] = [];
  // Som drivrutinens klient: svaret läses ur klienten själv.
  const klient = {
    lage: 'I',
    getTransactionStatus(): string {
      return this.lage;
    },
    query: async (sql: string) => {
      if (sql === 'ROLLBACK') throw new Error('bruten');
      return { rows: [], rowCount: 0, command: sql };
    },
    release: (kasta?: boolean) => void slappta.push(kasta),
  };
  const pool = markDatabasen({ query: () => assert.fail('används inte'), connect: async () => klient, end: async () => {} });
  await assert.rejects(transaktion(pool, (tx) => tx.query('SELECT 1')), (fel) => fel instanceof Lagringsfel && fel.kod === 'ogiltig_transaktion');
  assert.deepEqual(slappta, [true]);
});
