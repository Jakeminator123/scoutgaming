import assert from 'node:assert/strict';
import test, { after, type TestContext } from 'node:test';
import { hashaLosenord, Lagringsfel, type Lasbevis, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { utfardaLasbevis } from '@scout/grund-databas/utfarda';
import { nyPglite } from '@scout/prov-databas';
import { ID, INLOGGNING, laggInFixtur, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { egetBevis, lasOmAktor } from '../aktor.ts';
import { hittaInloggning, hittaKonto, kontonamn, lasKontoEnsamt, namnkrock, sokSpelare } from '../konto.ts';
import { skapaInbjudet } from '../lank.ts';
import type { Vy, Yta } from '../roller.ts';
import { lasScoutnamn } from '../scoutkonton.ts';
import { lasAktor, utfardaSession } from '../session.ts';
import type { ScoutAktor } from '../typer.ts';

const nekad = { kod: 'nekad', status: 403 };
const kodfel = { name: 'KontoFel', kod: 'lagring' };
const OKANT = '00000000-0000-4000-8000-000000000999';

const db = await nyPglite({ after } as unknown as TestContext);
await laggInFixtur(db.pool);
const webb = db.som('webb');
// En öppen inbjudan har bara en e-postadress.
const { rows: [inbjuden] } = await db.pool.query<{ id: string }>(
  "INSERT INTO identity.accounts (role, display_name) VALUES ('operator', 'Inbjuden') RETURNING id");
await db.pool.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ('ny.person@bolag.example', $1, 'email')", [inbjuden!.id]);

const iSkrivning = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(webb, arbete);
async function huvuden(kontoId: string, yta: Yta): Promise<Headers> {
  const { kaka } = await iSkrivning((tx) => utfardaSession(tx, { kontoId, yta, nu: NU }));
  return new Headers({ cookie: kaka.slice(0, kaka.indexOf(';')) });
}
const chef = await huvuden(ID.konton.scout, 'scout');
/** Som en sida gör: aktören läses i samma ögonblicksbild som sökningen. */
const somScout = <T>(arbete: (tx: Tx, aktor: ScoutAktor) => Promise<T>, vy: Vy = 'chef'): Promise<T> =>
  transaktion(webb, async (tx) => arbete(tx, await lasAktor<'scout'>(tx, chef, { yta: 'scout', vy, nu: NU })), { lage: 'las' });

test('ett konto hittas på id, namn och e-post, och säger om lösenordet är valt', async () => {
  const klart = { id: ID.konton.aAdmin, roll: 'operator', status: 'active', visningsnamn: 'Administratör A', klart: true };
  assert.deepEqual(await hittaKonto(webb, { id: ID.konton.aAdmin }), klart);
  assert.deepEqual(await hittaKonto(webb, { namn: ` ${INLOGGNING.aAdmin.toUpperCase()} ` }), klart);
  const oppen = { id: inbjuden!.id, roll: 'operator', status: 'active', visningsnamn: 'Inbjuden', klart: false };
  assert.deepEqual(await hittaKonto(webb, { namn: 'Ny.Person@bolag.example' }), oppen);
  // Ett värde som databasen hade nekat ger null, utan att fälla den som frågar.
  await iSkrivning(async (tx) => {
    for (const id of [OKANT, 'inget-id', '', `${ID.konton.aAdmin}x`]) assert.equal(await hittaKonto(tx, { id }), null, id);
    for (const namn of ['finns-inte', '', ' ', 'a admin', 'a\u0000admin', 'x'.repeat(255)]) assert.equal(await hittaKonto(tx, { namn }), null, namn);
    assert.deepEqual(await hittaKonto(tx, { id: ID.konton.aAdmin }), klart);
  });
});

test('inloggningens uppslag bär avtrycket, och null för en öppen inbjudan', async () => {
  const sparat = await hashaLosenord(PROVLOSENORD, 'f1'.repeat(16));
  const spelare = { id: ID.spelare.a1, roll: 'player', status: 'active', sparat };
  assert.deepEqual(await hittaInloggning(webb, INLOGGNING.a1), spelare);
  assert.deepEqual(await hittaInloggning(webb, 'ny.person@bolag.example'), { id: inbjuden!.id, roll: 'operator', status: 'active', sparat: null });
  for (const namn of ['finns-inte', '', 'a\u0000']) assert.equal(await hittaInloggning(webb, namn), null);
  await iSkrivning(async (tx) => {
    assert.deepEqual(await lasKontoEnsamt(tx, ID.spelare.a1), spelare);
    for (const id of [OKANT, 'inget-id']) assert.equal(await lasKontoEnsamt(tx, id), null);
  });
  await assert.rejects(hittaInloggning(db.som('spelserver'), INLOGGNING.a1), { code: '42501' }, 'Bara webben läser lösenord.');
});

test('namnlistan kräver ett bevis med rätt rätt, och en spelares eget bevis räcker inte', async () => {
  const ids = [ID.spelare.a1, ID.konton.aAdmin, inbjuden!.id, OKANT];
  for (const ratt of ['spelare.lasa', 'team.lasa', 'journal.lasa']) {
    await iSkrivning(async (tx) => {
      const namn = await kontonamn(tx, utfardaLasbevis(tx, { slag: 'bolag', bolagId: ID.bolag.a }, ratt), ids);
      assert.deepEqual(Object.fromEntries(namn), {
        [ID.spelare.a1]: { visningsnamn: 'Spelare A1', namn: INLOGGNING.a1 },
        [ID.konton.aAdmin]: { visningsnamn: 'Administratör A', namn: INLOGGNING.aAdmin },
        // E-postadressen visas aldrig.
        [inbjuden!.id]: { visningsnamn: 'Inbjuden', namn: null },
      });
      assert.equal((await kontonamn(tx, utfardaLasbevis(tx, { slag: 'alla' }, ratt), [])).size, 0);
    });
  }
  const eget = await huvuden(ID.spelare.a1, 'player');
  const aktor = await lasAktor<'player'>(webb, eget, { yta: 'player', nu: NU });
  await iSkrivning(async (tx) => {
    await lasOmAktor(tx, aktor);
    await assert.rejects(kontonamn(tx, egetBevis(tx, aktor), ids), nekad, 'spelarens eget');
    await assert.rejects(kontonamn(tx, utfardaLasbevis(tx, { slag: 'spelare', spelarId: ID.spelare.a1 }, 'spelare.lasa'), ids), nekad, 'omfånget spelare');
    await assert.rejects(kontonamn(tx, utfardaLasbevis(tx, { slag: 'alla' }, 'bolag.lasa'), ids), nekad, 'fel rätt');
    for (const inget of [{}, undefined]) await assert.rejects(kontonamn(tx, inget as Lasbevis, ids), nekad, 'inget bevis');
  });
});

test('studion får visningsnamnen på Scouts egna konton, och ett annat id ger samma svar som ett okänt', async () => {
  const scoutkonto = async (roll: string, namn: string, epost: string, status = 'active'): Promise<string> => {
    const { rows } = await db.pool.query<{ id: string }>(
      `INSERT INTO identity.accounts (role, display_name, status, closed_at, password_salt, password_hash)
       VALUES ($1, $2, $3, CASE $3 WHEN 'closed' THEN now() END, $4, $5) RETURNING id`, [roll, namn, status, '0'.repeat(32), '0'.repeat(128)]);
    await db.pool.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, rows[0]!.id]);
    return rows[0]!.id;
  };
  const utvecklare = await scoutkonto('developer', 'Provkonto Ett', 'ett@scout.example');
  const stangt = await scoutkonto('chief', 'Provkonto Två', 'tva@scout.example', 'closed');
  const medAdress = await scoutkonto('admin', 'Kollega@scout.example', 'tre@scout.example');
  // Inbjudna på riktigt. Den ena har valt lösenord, och heter ändå som den andra: inget konto hos Scout kan byta namn.
  const bjudIn = async (epost: string): Promise<string> =>
    (await iSkrivning((tx) => skapaInbjudet(tx, { epost, roll: 'admin', skapadAv: ID.konton.scout, nu: NU }))).konto.id;
  const [vantar, harValt] = [await bjudIn('fyra@scout.example'), await bjudIn('fem@scout.example')];
  await db.pool.query('UPDATE identity.accounts SET password_salt = $2, password_hash = $3 WHERE id = $1', [harValt, '0'.repeat(32), '0'.repeat(128)]);
  const utanfor = [...Object.values(ID.spelare), ...Object.values(ID.konton).filter((id) => id !== ID.konton.scout), inbjuden!.id, OKANT, 'inget-id', ''];
  const { rows: [scout] } = await db.pool.query<{ namn: string }>('SELECT display_name AS namn FROM identity.accounts WHERE id = $1', [ID.konton.scout]);
  const vantat = {
    [ID.konton.scout]: scout!.namn, [utvecklare]: 'Provkonto Ett', [stangt]: 'Provkonto Två',
    [medAdress]: 'K***@scout.example', [vantar]: null, [harValt]: null,
  };

  // Som rollen studio, som inte får läsa inloggningsnamnen. Aktören läses i samma ögonblicksbild, som på en sida.
  const studio = db.som('studio');
  const iStudion = <T>(huvudena: Headers, vy: Vy, arbete: (tx: Tx, aktor: ScoutAktor) => Promise<T>): Promise<T> =>
    transaktion(studio, async (tx) => arbete(tx, await lasAktor<'scout'>(tx, huvudena, { yta: 'scout', vy, nu: NU })), { lage: 'las' });
  for (const huvudena of [chef, await huvuden(utvecklare, 'scout')]) {
    await iStudion(huvudena, 'utvecklare', async (tx, aktor) => {
      assert.deepEqual(Object.fromEntries(await lasScoutnamn(tx, aktor, [...utanfor, ...Object.keys(vantat)])), vantat);
      for (const ids of [utanfor, []]) assert.equal((await lasScoutnamn(tx, aktor, ids)).size, 0);
      await assert.rejects(lasScoutnamn(studio, aktor, [utvecklare]), kodfel, 'poolen');
      await assert.rejects(lasScoutnamn(tx, { ...aktor }, [utvecklare]), kodfel, 'en kopia');
    });
  }
  await assert.rejects(iStudion(chef, 'chef', (tx, aktor) => lasScoutnamn(tx, aktor, [utvecklare])), nekad, 'vyn Chef');
  for (const [kontoId, yta] of [[ID.spelare.a1, 'player'], [ID.konton.aAdmin, 'operator']] as const) {
    const aktor = await lasAktor(webb, await huvuden(kontoId, yta), { yta, nu: NU });
    await iSkrivning(async (tx) => {
      await lasOmAktor(tx, aktor);
      await assert.rejects(lasScoutnamn(tx, aktor as unknown as ScoutAktor, [utvecklare]), nekad, yta);
    });
  }
});

test('spelarsökningen kräver spelare.lasa och en aktör läst i samma transaktion', async () => {
  const u = { text: 'spelare', antal: 10 };
  await somScout(async (tx, aktor) => {
    assert.equal((await sokSpelare(tx, aktor, u)).length, 8);
    await assert.rejects(sokSpelare(webb, aktor, u), kodfel, 'poolen');
    await assert.rejects(sokSpelare(tx, { ...aktor }, u), kodfel, 'en kopia');
  });
  await assert.rejects(somScout((tx, aktor) => sokSpelare(tx, aktor, u), 'utvecklare'), nekad);
});

test('sökningen gäller bara spelare, och % och _ är vanliga tecken', async () => {
  const sok = (text: string, antal = 10): Promise<readonly string[]> => somScout((tx, aktor) => sokSpelare(tx, aktor, { text, antal }));
  assert.deepEqual(await sok('SPELARE A'), [ID.spelare.a1, ID.spelare.a2], 'visningsnamnet');
  assert.deepEqual(await sok('spelare-b1'), [ID.spelare.b1], 'inloggningsnamnet');
  assert.deepEqual(await sok('administratör'), [], 'personalen är inga spelare');
  assert.deepEqual(await sok(' ', 3), [ID.spelare.a1, ID.spelare.a2, ID.spelare.b1]);
  for (const text of ['%', '_', 'spelare_a1', 'spelare%1', '\\']) assert.deepEqual(await sok(text), [], text);
  await db.pool.query("UPDATE identity.accounts SET display_name = '100%_\\' WHERE id = $1", [ID.spelare.b2]);
  for (const text of ['%', '_', '0%_\\', '\\']) assert.deepEqual(await sok(text), [ID.spelare.b2], text);
  for (const [text, antal] of [['x'.repeat(255), 1], ['a\u0000', 1], ['a', 0], ['a', 1.5]] as const) {
    await assert.rejects(sok(text, antal), { name: 'KontoFel', kod: 'ogiltigt' });
  }
});

test('ett upptaget inloggningsnamn blir upptaget, och alla andra fel lämnas som de är', async () => {
  const krock = await db.pool.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'name')", [INLOGGNING.a1, ID.konton.scout])
    .then(() => assert.fail('Namnet är upptaget.'), (fel: unknown) => fel);
  const sagt = namnkrock(krock) as SakertFel;
  assert.deepEqual([sagt.name, sagt.kod, sagt.status], ['KontoFel', 'upptaget', 409]);
  assert.doesNotMatch(`${sagt.message} ${String(sagt.cause)}`, /account_logins|spelare/);
  assert.equal((namnkrock(new Lagringsfel('konflikt', { regel: 'account_logins_pkey' })) as SakertFel).kod, 'upptaget');
  for (const annat of [new Lagringsfel('konflikt', { regel: 'accounts_pkey' }), new SakertFel('saknas', 404), new Error('annat'), undefined]) {
    assert.equal(namnkrock(annat), annat);
  }
});
