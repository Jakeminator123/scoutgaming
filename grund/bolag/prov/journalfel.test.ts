// Journalen hör till ändringen: går raden inte att skriva händer ingenting. Tabellen har varje skrivande funktion i båda
// paketens dörrar, med den riktiga skrivJournal, och en ny funktion utan rad fäller provet.
//
// Felet görs av en spärr i databasen. Med spärren faller anropet och inget är skrivet. Utan den går samma anrop igenom.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import * as borttagning from '@scout/grund-bolag/borttagning';
import { saktDatabasfel, type Tx } from '@scout/grund-databas';
import * as konton from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import * as bolag from '../index.ts';
import { avtryck, journalen, skriver, URSPRUNG, varld } from './hjalp.ts';

const { andraBolag, bjudIn, bytMedlemsroll, sattBolagslage, sattMedlemslage, skapaBolag, skrivJournal, valjLosenord } = bolag;
const { bjudInScout, bytRoll, sattSpelarlosenord, skickaOm, taBortScout } = konton;
const requestId = '00000000-0000-4000-8000-0000000000be';
const { a: A, b: B } = ID.bolag;
const { aLasare, bLasare, bAdmin } = ID.konton;

const v = await varld({ after } as unknown as TestContext);
const chef = (await v.aktor('scout')).aktor as konton.ScoutAktor;

async function scoutkonto(epost: string, roll = 'admin'): Promise<string> {
  const { rows } = await v.admin.query<{ id: string }>(
    "INSERT INTO identity.accounts (role, display_name, status) VALUES ($1, 'Konto till', 'active') RETURNING id", [roll]);
  await v.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, rows[0]!.id]);
  return rows[0]!.id;
}
const [attTaBort, attSkicka, attByta] = [
  await scoutkonto('bort@scout.example'), await scoutkonto('om@scout.example'), await scoutkonto('roll@scout.example', 'chief'),
];
await v.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ('klar@bolag.example', $1, 'email')", [bAdmin]);
const { lank } = (await skriver(v, (tx) => bjudIn(tx, chef, { operatorId: B, epost: 'vald@bolag.example', roll: 'member', requestId })))!;

const gor = (arbete: (tx: Tx) => Promise<unknown>) => (): Promise<unknown> => skriver(v, arbete);
/** Raderna går i ordning och bygger på varandra: bolagets revision följer raderna före. operator-audit:33 är hela tabellen. */
const SKRIVER: readonly (readonly [string, string, () => Promise<unknown>])[] = [
  ['skapaBolag', 'operator.created', gor((tx) => skapaBolag(tx, chef, { slug: 'nytt', namn: 'Nytt', valuta: 'EUR', requestId }))],
  ['andraBolag', 'operator.updated', gor((tx) => andraBolag(tx, chef, { operatorId: B, namn: 'Nytt namn', expectedRevision: 1, requestId }))],
  ['bjudIn', 'member.invited', gor((tx) => bjudIn(tx, chef, { operatorId: A, epost: 'ny@bolag.example', roll: 'member', requestId }))],
  ['bjudIn', 'member.added', gor((tx) => bjudIn(tx, chef, { operatorId: A, epost: 'klar@bolag.example', roll: 'member', requestId }))],
  // partner-team-postgres: rollbytet
  ['bytMedlemsroll', 'member.role', gor((tx) => bytMedlemsroll(tx, chef, { operatorId: A, kontoId: aLasare, roll: 'admin', expectedRevision: 1, requestId }))],
  // partner-team-api:392
  ['sattMedlemslage', 'member.suspended', gor((tx) => sattMedlemslage(tx, chef, { operatorId: B, kontoId: bLasare, lage: 'suspended', expectedRevision: 1, requestId }))],
  // partner-team-postgres: aktiveringen
  ['valjLosenord', 'member.activated', () => valjLosenord(v.app, { nyckel: lank, losenord: 'personens eget provord', begaran: new Request(URSPRUNG) })],
  ['sattBolagslage', 'operator.suspended', gor((tx) => sattBolagslage(tx, chef, { operatorId: B, lage: 'suspended', expectedRevision: 2, requestId }))],
  ['taBortBolag', 'operator.removed', gor((tx) => borttagning.taBortBolag(tx, chef, { operatorId: B, namn: 'Nytt namn', expectedRevision: 3, requestId }))],
  ['bjudInScout', 'account.invited', gor((tx) => bjudInScout(tx, chef, { epost: 'ny@scout.example', roll: 'admin' }, skrivJournal))],
  ['skickaOm', 'account.link_sent', gor((tx) => skickaOm(tx, chef, { kontoId: attSkicka }, skrivJournal))],
  ['bytRoll', 'account.role', gor((tx) => bytRoll(tx, chef, { kontoId: attByta, roll: 'admin' }, skrivJournal))],
  ['taBortScout', 'account.removed', gor((tx) => taBortScout(tx, chef, { kontoId: attTaBort }, skrivJournal))],
  ['sattSpelarlosenord', 'player.password', gor((tx) =>
    sattSpelarlosenord(tx, chef, { kontoId: ID.spelare.a1, losenord: 'spelarens nya provord', skal: 'Glömt' }, skrivJournal))],
];

/** Resten av namnen i dörrarna, och varför de inte har en rad i tabellen. */
const UTAN_RAD: Readonly<Record<string, readonly string[]>> = {
  'läser, låser eller prövar bara': [
    'bolagBakom', 'hittaBolag', 'kravBehorighet', 'lasBolag', 'lasBolagDelat', 'lasBolagEnsam', 'lasBolagen', 'lasJournal', 'lasTeam',
    'minaBolag', 'egetBevis', 'hittaKonto', 'kontonamn', 'kravOmlast', 'lasEgenProfil', 'lasOmAktor', 'lasScoutkonton', 'lasScoutnamn',
    'provaSpelartilltrade', 'sokSpelare',
  ],
  'är journalen, en lista eller en felklass': ['BORTTAGNING_BEHALLER', 'BolagsFel', 'JOURNALHANDLINGAR', 'KontoFel', 'skrivJournal'],
  'är skyddet, appen eller svaret': ['filsvar', 'oppen', 'provaSida', 'skapaApp', 'skapaMejl', 'skyddad', 'svar'],
  'är personens egen inloggning och profil, som inte journalförs': [
    'begarNyttLosenord', 'loggaIn', 'loggaUt', 'registreraSpelare', 'sparaProfil',
  ],
  'är en del av bjudIn och valjLosenord, som skriver raden': ['fornyaInbjudan', 'skapaInbjudet', 'valjMedLank'],
};

test('varje namn i båda dörrarna har en rad i tabellen eller ett skäl', () => {
  const iTabellen = new Set(SKRIVER.map(([namn]) => namn));
  const utan = Object.values(UTAN_RAD).flat();
  const dorrarna = new Set([bolag, borttagning, konton].flatMap((dorr) => Object.keys(dorr)));
  assert.deepEqual([...dorrarna].filter((namn) => !iTabellen.has(namn) && !utan.includes(namn)), []);
  assert.deepEqual([...iTabellen].filter((namn) => !dorrarna.has(namn) || utan.includes(namn)), []);
});

for (const [namn, handling, anropet] of SKRIVER) {
  test(`${namn}: utan raden ${handling} i journalen är inget skrivet`, async () => {
    const fore = await avtryck(v);
    const antal = (await journalen(v)).length;
    await v.admin.query('ALTER TABLE identity.journal ADD CONSTRAINT prov_sparr CHECK (false) NOT VALID');
    try {
      await assert.rejects(anropet(), (fel) => {
        assert.equal(saktDatabasfel(fel).regel, 'prov_sparr');
        return true;
      });
    } finally {
      await v.admin.query('ALTER TABLE identity.journal DROP CONSTRAINT prov_sparr');
    }
    assert.deepEqual(await avtryck(v), fore);

    await anropet();
    assert.deepEqual((await journalen(v)).slice(antal).map(({ action }) => action), [handling]);
  });
}
