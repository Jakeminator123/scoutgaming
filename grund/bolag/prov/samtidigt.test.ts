// Kapplöpningarna, mot en riktig PostgreSQL och som rollen webb. Transaktionerna tar aldrig det globala låset.
//
// Två anrop i Promise.all går ofta efter varandra av en slump, och då är provet grönt också utan låset. Därför håller en
// grind den som är klar kvar före COMMIT, tills den andra också är klar eller står på ett lås. Utan låset som provet
// handlar om blir då båda klara utan att ha sett varandra, och provet faller varje gång.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { type App, type BolagsAktor, type Brev, loggaUt, oppen, type ScoutAktor, skapaApp } from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import { andraBolag, bjudIn, bytMedlemsroll, lasBolagEnsam, lasTeam, sattBolagslage, sattMedlemslage, valjLosenord } from '../index.ts';
import { anropa, journalen, skriver, URSPRUNG, utfall, type Varld, vantarPaLas, varld } from './hjalp.ts';

const requestId = '00000000-0000-4000-8000-0000000000be';
const { a: A, b: B } = ID.bolag;
const { aAdmin, aLasare, bAdmin } = ID.konton;

type Grind = {
  pool: Databaspool;
  /** Den första har nått satsen och väntar. */
  forsta: Promise<void>;
  /** Hur många som har nått satsen. */
  framme(): number;
};
function grind(v: Varld, vid = 'COMMIT'): Grind {
  const [forsta, andra] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let framme = 0;
  const vanta = async (): Promise<void> => {
    framme += 1;
    if (framme > 1) return andra.resolve();
    forsta.resolve();
    // Kastar efter fyra sekunder om den andra varken blir klar eller väntar på ett lås.
    await Promise.race([andra.promise, vantarPaLas(v, 1).catch(() => vantarPaLas(v, 1))]);
  };
  const pool: Databaspool = {
    query: (sql, varden) => v.webb.query(sql, varden),
    end: async () => {},
    async connect() {
      const klient = await v.webb.connect();
      return {
        async query(sql, varden) {
          if (sql === vid) await vanta();
          return klient.query(sql, varden);
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  };
  return { pool, forsta: forsta.promise, framme: () => framme };
}

/** Båda på en gång. Vem som vinner spelar ingen roll. */
async function samtidigt(v: Varld, ...arbeten: readonly ((tx: Tx) => Promise<unknown>)[]): Promise<string[]> {
  const { pool } = grind(v);
  return (await Promise.all(arbeten.map((arbete) => utfall(() => transaktion(pool, arbete))))).sort();
}

const chefen = async (v: Varld): Promise<ScoutAktor> => (await v.aktor('scout')).aktor as ScoutAktor;
const medlem = (v: Varld, operatorId: string, kontoId: string, roll: string): Promise<unknown> => v.admin.query(
  `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, $3, 'active')
   ON CONFLICT (operator_id, account_id) DO UPDATE SET role = $3, status = 'active', revision = 1`, [operatorId, kontoId, roll]);
const rad = async (v: Varld, operatorId: string, kontoId: string): Promise<unknown[]> => (await v.admin.query(
  'SELECT role, status, revision FROM identity.operator_memberships WHERE operator_id = $1 AND account_id = $2', [operatorId, kontoId],
)).rows.flatMap((en) => Object.values(en));

const indata = (ra: unknown): Record<string, string> => ra as Record<string, string>;
const appen = (pool: Databaspool): App => skapaApp({
  ursprung: URSPRUNG, pool: async () => pool, mejl: null, lankvag: '/valj-losenord', sidor: [{ vag: '/valj-losenord', sok: ['t'] }],
  klientadress: () => '203.0.113.4', logg: () => {},
});

// partner-team-postgres: den sista administratören
test('två administratörer som sänks eller stängs av samtidigt: en är alltid kvar', async (t) => {
  const v = await varld(t, { riktig: true });
  const chef = await chefen(v);
  const val = (kontoId: string) => ({ operatorId: A, kontoId, expectedRevision: 1, requestId });
  const satt: readonly ((tx: Tx, kontoId: string) => Promise<unknown>)[] = [
    (tx, kontoId) => bytMedlemsroll(tx, chef, { ...val(kontoId), roll: 'member' }),
    (tx, kontoId) => sattMedlemslage(tx, chef, { ...val(kontoId), lage: 'suspended' }),
  ];
  for (const [nr, gor] of satt.entries()) {
    for (const kontoId of [aAdmin, bAdmin]) await medlem(v, A, kontoId, 'admin');
    assert.deepEqual(await samtidigt(v, (tx) => gor(tx, aAdmin), (tx) => gor(tx, bAdmin)), ['ja', 'sista_admin']);
    const { rows } = await v.admin.query(
      "SELECT account_id FROM identity.operator_memberships WHERE operator_id = $1 AND role = 'admin' AND status = 'active'", [A]);
    assert.equal(rows.length, 1);
    assert.equal((await journalen(v)).length, nr + 1);
  }
});

// partner-team-postgres: två med samma revision
test('två ändringar med samma revision: en vinner, den andra är inaktuell, och journalen får en rad', async (t) => {
  const v = await varld(t, { riktig: true });
  const chef = await chefen(v);
  const admin = (await v.aktor('aAdmin')).aktor as BolagsAktor;
  const val = { operatorId: A, expectedRevision: 1, requestId };

  const stang = (aktor: ScoutAktor | BolagsAktor) => (tx: Tx) => sattMedlemslage(tx, aktor, { ...val, kontoId: aLasare, lage: 'suspended' });
  assert.deepEqual(await samtidigt(v, stang(chef), stang(admin)), ['inaktuell', 'ja']);
  assert.deepEqual(await rad(v, A, aLasare), ['member', 'suspended', 2]);
  assert.equal((await journalen(v)).length, 1);

  assert.deepEqual(await samtidigt(v,
    (tx) => andraBolag(tx, chef, { ...val, namn: 'Det ena namnet' }), (tx) => andraBolag(tx, chef, { ...val, namn: 'Det andra namnet' }),
  ), ['inaktuell', 'ja']);
  const { rows } = await v.admin.query('SELECT revision FROM identity.operators WHERE id = $1', [A]);
  assert.deepEqual([rows, (await journalen(v)).length], [[{ revision: 2 }], 2]);
});

// partner-team-postgres: rätten återkallad före låset
test('en rätt som tas tillbaka medan kommandot väntar på bolagets lås räknas', async (t) => {
  const v = await varld(t, { riktig: true });
  const chef = await chefen(v);
  const admin = (await v.aktor('aAdmin')).aktor as BolagsAktor;
  const val = { operatorId: A, expectedRevision: 1, requestId };
  await medlem(v, A, bAdmin, 'admin');
  const fall: readonly (readonly [string, (tx: Tx) => Promise<unknown>])[] = [
    ['nekad', (tx) => bytMedlemsroll(tx, chef, { ...val, kontoId: aAdmin, roll: 'member' })],
    ['saknas', (tx) => sattBolagslage(tx, chef, { ...val, lage: 'suspended' })],
  ];
  for (const [kod, taTillbaka] of fall) {
    const { pool, forsta } = grind(v);
    const scout = transaktion(pool, taTillbaka);
    await forsta;
    const svaret = await utfall(() => transaktion(pool, (tx) => sattMedlemslage(tx, admin, { ...val, kontoId: aLasare, lage: 'suspended' })));
    await scout;
    assert.equal(svaret, kod);
    assert.deepEqual(await rad(v, A, aLasare), ['member', 'active', 1]);
    await medlem(v, A, aAdmin, 'admin');
  }
  assert.deepEqual((await journalen(v)).map(({ action }) => action), ['member.role', 'operator.suspended']);
});

test('en ny inbjudan medan personen väljer lösenord: båda blir klara, och ingen länk är kvar', async (t) => {
  const v = await varld(t, { riktig: true });
  const chef = await chefen(v);
  const epost = 'ny@bolag.example';
  const bjud = (operatorId: string) => (tx: Tx): Promise<Brev | null> => bjudIn(tx, chef, { operatorId, epost, roll: 'member', requestId });
  const { lank } = (await skriver(v, bjud(A)))!;

  // Lösenordet är valt men inte sparat. Den nya inbjudan har sett ett konto utan lösenord och väntar på kontots lås.
  const { pool, forsta } = grind(v);
  const app = appen(pool);
  const valt = anropa(oppen(app, { slag: 'skriv', indata }, ({ indata: i, begaran }) =>
    valjLosenord(app, { nyckel: i.nyckel!, losenord: 'personens eget provord', begaran })), { kropp: { nyckel: lank } });
  await forsta;
  const brev = await skriver(v, bjud(B));
  assert.equal((await valt).status, 200);
  assert.equal(brev, null);
  const { rows: [konto] } = await v.admin.query<{ id: string; lankar: number }>(
    `SELECT account_id AS id, (SELECT count(*)::int FROM identity.account_tokens) AS lankar
     FROM identity.account_logins WHERE name_key = $1`, [epost]);
  assert.deepEqual([await rad(v, A, konto!.id), await rad(v, B, konto!.id), konto!.lankar], [['member', 'active', 2], ['member', 'active', 1], 0]);
  assert.deepEqual((await journalen(v)).map(({ action }) => action), ['member.invited', 'member.activated', 'member.added']);
});

test('två bolag bjuder in samma nya person samtidigt: ett konto, en länk och ett nej', async (t) => {
  const v = await varld(t, { riktig: true });
  const [a, b] = [(await v.aktor('aAdmin')).aktor, (await v.aktor('bAdmin')).aktor];
  const u = { epost: 'ny@bolag.example', roll: 'member', requestId } as const;
  assert.deepEqual(await samtidigt(v,
    (tx) => bjudIn(tx, a, { ...u, operatorId: A }), (tx) => bjudIn(tx, b, { ...u, operatorId: B }),
  ), ['ja', 'upptaget']);
  const { rows } = await v.admin.query(
    `SELECT (SELECT count(*)::int FROM identity.accounts WHERE password_hash IS NULL) AS konton,
            (SELECT count(*)::int FROM identity.account_tokens) AS lankar,
            (SELECT count(*)::int FROM identity.operator_memberships WHERE status = 'invited') AS medlemmar`);
  assert.deepEqual(rows, [{ konton: 1, lankar: 1, medlemmar: 1 }]);
  assert.equal((await journalen(v)).length, 1);
});

test('två administratörer bjuder in varandra till var sitt bolag utan att vänta på varandra', async (t) => {
  const v = await varld(t, { riktig: true });
  const [a, b] = [(await v.aktor('aAdmin')).aktor, (await v.aktor('bAdmin')).aktor];
  for (const [namn, kontoId] of [['a', aAdmin], ['b', bAdmin]] as const) {
    await v.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [`${namn}@bolag.example`, kontoId]);
  }
  // Båda har låst sitt eget konto när de går vidare. Den som då låser den andras konto väntar för alltid.
  const { pool, framme } = grind(v, 'SELECT clock_timestamp() AS nu');
  await Promise.all([
    transaktion(pool, (tx) => bjudIn(tx, a, { operatorId: A, epost: 'b@bolag.example', roll: 'member', requestId })),
    transaktion(pool, (tx) => bjudIn(tx, b, { operatorId: B, epost: 'a@bolag.example', roll: 'member', requestId })),
  ]);
  assert.equal(framme(), 2);
  assert.deepEqual([await rad(v, A, bAdmin), await rad(v, B, aAdmin)], [['member', 'active', 1], ['member', 'active', 1]]);
});

test('en utloggning väntar på det pågående kommandot, som går klart, och nästa kommando nekas', async (t) => {
  const v = await varld(t, { riktig: true });
  const { aktor, huvuden } = await v.aktor('aAdmin');
  const val = { operatorId: A, kontoId: aLasare, requestId };
  const { pool, forsta } = grind(v);
  const kommando = transaktion(pool, (tx) => sattMedlemslage(tx, aktor, { ...val, expectedRevision: 1, lage: 'suspended' }));
  await forsta;
  // Grinden släpper kommandot först när utloggningen står på låset. Gör den aldrig det faller kommandot.
  const ut = anropa(oppen(v.app, { slag: 'skriv' }, ({ begaran }) => loggaUt(v.app, { yta: 'operator', begaran })), { huvuden, metod: 'POST' });
  assert.equal((await kommando).lage, 'suspended');
  assert.equal((await ut).status, 200);
  assert.equal(await utfall(() => skriver(v, (tx) => sattMedlemslage(tx, aktor, { ...val, expectedRevision: 2, lage: 'active' }))), 'ej_inloggad');
  assert.equal(await utfall(() => skriver(v, async (tx) => { await lasBolagEnsam(tx, A); await lasTeam(tx, aktor, A); })), 'ej_inloggad');
  assert.deepEqual(await rad(v, A, aLasare), ['member', 'suspended', 2]);
});
