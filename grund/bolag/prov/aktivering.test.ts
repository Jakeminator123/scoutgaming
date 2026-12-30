// Valet av lösenord med länk aktiverar medlemskapen, i samma transaktion. Genom en riktig öppen rutt, som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import {
  type App, begarNyttLosenord, loggaIn, oppen, type Rutt, type ScoutAktor, skapaApp, skapaInbjudet, skyddad, svar,
} from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import { bjudIn, bolagBakom, lasTeam, sattBolagslage, sattMedlemslage, skapaBolag, valjLosenord } from '../index.ts';
import { anropa, avtryck, journalen, skriver, URSPRUNG, type Varld, varld } from './hjalp.ts';

const EPOST = 'ny.person@bolag.example';
const VALT = 'personens eget provord';
const { a: A, b: B, avstangt: C } = ID.bolag;

const indata = (ra: unknown): Record<string, string> => ra as Record<string, string>;
const valj = (app: App, nyckel: string, losenord = VALT): ReturnType<typeof anropa> => anropa(
  oppen(app, { slag: 'skriv', indata }, ({ indata: i, begaran }) =>
    valjLosenord(app, { nyckel: i.nyckel!, losenord: i.losenord!, begaran })),
  { kropp: { nyckel, losenord } });

/** Loggar in på bolagets yta och ger kakan, som webbläsaren skickar den. */
async function logga(app: App, namn: string, losenord = VALT): Promise<{ status: number; huvuden: Headers }> {
  let kakor: string[] = [];
  const rutt = oppen(app, { slag: 'skriv', indata }, ({ indata: i, begaran }) =>
    loggaIn(app, { namn: i.namn!, losenord: i.losenord!, ytor: ['operator'], begaran }));
  const fangad: Rutt = async (begaran, sammanhang) => {
    const ut = await rutt(begaran, sammanhang);
    kakor = ut.headers.getSetCookie();
    return ut;
  };
  const { status } = await anropa(fangad, { kropp: { namn, losenord } });
  return { status, huvuden: new Headers({ cookie: kakor[0]?.split(';')[0] ?? '' }) };
}

/** En inbjuden person utan lösenord, med de medlemsrader som provet säger. */
async function inbjuden(v: Varld, rader: readonly (readonly [string, string, string, number])[]): Promise<{ id: string; nyckel: string }> {
  const { konto, lank } = await skriver(v, (tx) => skapaInbjudet(tx, {
    epost: EPOST, roll: 'operator', skapadAv: ID.konton.scout, nu: new Date(),
  }));
  for (const rad of rader) {
    await v.admin.query(
      'INSERT INTO identity.operator_memberships (operator_id, role, status, revision, account_id) VALUES ($1, $2, $3, $4, $5)', [...rad, konto.id]);
  }
  return { id: konto.id, nyckel: lank };
}
const medlemskap = async (v: Varld, kontoId: string): Promise<unknown[]> => (await v.admin.query(
  'SELECT operator_id, role, status, revision FROM identity.operator_memberships WHERE account_id = $1 ORDER BY operator_id', [kontoId],
)).rows.map((rad) => Object.values(rad));

// partner-set-password:163
test('länken väljer lösenordet och aktiverar varje öppen inbjudan, och bara kontots egna', async (t) => {
  const v = await varld(t);
  const { id, nyckel } = await inbjuden(v, [[A, 'member', 'invited', 1], [B, 'admin', 'invited', 3], [C, 'member', 'suspended', 2]]);
  await v.admin.query("UPDATE identity.operator_memberships SET status = 'invited' WHERE account_id = $1", [ID.konton.bLasare]);
  const andras = await medlemskap(v, ID.konton.bLasare);
  const konto = async (): Promise<Rad> => (await v.admin.query(
    `SELECT epoch, password_hash IS NOT NULL AS klart, (SELECT count(*)::int FROM identity.account_tokens WHERE account_id = a.id) AS lankar
     FROM identity.accounts a WHERE id = $1`, [id])).rows[0]!;
  assert.deepEqual(await konto(), { epoch: 1, klart: false, lankar: 1 });
  assert.equal((await logga(v.app, EPOST)).status, 401);

  assert.deepEqual(await valj(v.app, nyckel), { status: 200, kod: undefined, kropp: { ok: true } });
  assert.deepEqual(await konto(), { epoch: 2, klart: true, lankar: 0 });
  assert.deepEqual(await medlemskap(v, id), [[A, 'member', 'active', 2], [B, 'admin', 'active', 4], [C, 'member', 'suspended', 2]]);
  assert.deepEqual(await medlemskap(v, ID.konton.bLasare), andras);
  const rader = await journalen(v);
  assert.deepEqual(rader.map((rad) => [
    rad.operator_id, rad.actor_id, rad.action, rad.subject_kind, rad.subject_id, rad.revision_before, rad.revision_after, rad.detail,
  ]), [
    [A, id, 'member.activated', 'member', id, 1, 2, { av: { slag: 'lank' } }],
    [B, id, 'member.activated', 'member', id, 3, 4, { av: { slag: 'lank' } }],
  ]);
  assert.match(String(rader[0]!.request_id), /^[0-9a-f-]{36}$/);
  assert.equal(rader[0]!.request_id, rader[1]!.request_id);

  assert.equal((await valj(v.app, nyckel)).kod, 'saknas');
  assert.equal((await journalen(v)).length, 2);
  assert.equal((await logga(v.app, EPOST)).status, 200);
});

test('ett fel i länken, lösenordet, medlemskapet, journalen eller sparandet lämnar allt som det var', async (t) => {
  const v = await varld(t);
  const { id, nyckel } = await inbjuden(v, [[A, 'member', 'invited', 1]]);
  const fore = await avtryck(v);
  let trasig = '';
  const pool: Databaspool = {
    ...v.webb,
    async connect() {
      const klient = await v.webb.connect();
      return {
        async query(sql, varden) {
          if (sql.includes(trasig)) throw new Error('hemlig text');
          return klient.query(sql, varden);
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  };
  const app = skapaApp({
    ursprung: URSPRUNG, pool: async () => pool, mejl: null, lankvag: '/valj-losenord', sidor: [{ vag: '/valj-losenord', sok: ['t'] }],
    klientadress: () => '203.0.113.2', logg: () => {},
  });
  for (trasig of [
    'DELETE FROM identity.account_tokens', 'UPDATE identity.accounts', 'UPDATE identity.operator_memberships',
    'INSERT INTO identity.journal', 'COMMIT',
  ]) {
    const { status, kod, kropp } = await valj(app, nyckel);
    assert.deepEqual([status, kod], [503, 'lagring'], trasig);
    assert.equal(JSON.stringify(kropp).includes('hemlig'), false);
    assert.deepEqual(await avtryck(v), fore, trasig);
  }
  // Länken är oanvänd och går att försöka med igen.
  assert.equal((await valj(v.app, nyckel)).status, 200);
  assert.deepEqual(await medlemskap(v, id), [[A, 'member', 'active', 2]]);
});

test('en återställning aktiverar inget och skriver ingen rad i journalen', async (t) => {
  const v = await varld(t);
  const begar = oppen(v.app, { slag: 'skriv', indata }, ({ indata: i, begaran }) => begarNyttLosenord(v.app, { namn: i.namn!, begaran }));
  for (const [nr, vem] of (['scout', 'avstangtMedlemskap', 'aAdmin'] as const).entries()) {
    const epost = `konto.${nr}@bolag.example`;
    await v.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, ID.konton[vem]]);
    const fore = await medlemskap(v, ID.konton[vem]);
    assert.equal((await anropa(begar, { kropp: { namn: epost } })).status, 200);
    const brev = v.brev.at(-1)!;
    assert.deepEqual([brev.till, brev.slag], [epost, 'reset']);
    assert.equal((await valj(v.app, brev.lank)).status, 200, vem);
    assert.deepEqual(await medlemskap(v, ID.konton[vem]), fore, vem);
  }
  assert.deepEqual(await journalen(v), []);
});

// partner-team-postgres: aktiveringen sker en gång
test('hela vägen: ett nytt bolag, en administratör, en läsare och ett avstängt bolag', async (t) => {
  const v = await varld(t);
  const scout = await v.aktor('scout');
  const chef = scout.aktor as ScoutAktor;
  const requestId = chef.begaran;
  const bolag = await skriver(v, (tx) => skapaBolag(tx, chef, { slug: 'bolag-ny', namn: 'Bolag Ny', valuta: 'SEK', requestId }));

  const forsta = await skriver(v, (tx) => bjudIn(tx, chef, { operatorId: bolag.id, epost: EPOST, roll: 'admin', requestId }));
  assert.deepEqual({ ...forsta, lank: '' }, { till: EPOST, slag: 'invite', lank: '', mottagare: 'operator', bolag: 'Bolag Ny', roll: 'admin' });
  assert.equal((await valj(v.app, forsta!.lank)).status, 200);
  const admin = await logga(v.app, EPOST);
  assert.equal(admin.status, 200);

  const LASARE = 'lasare@bolag.example';
  const bjud = skyddad(v.app, { slag: 'skriv', yta: 'operator', tak: 'inbjudan', indata }, async ({ tx, aktor, indata: i, delar, begaran }) => {
    const mal = await bolagBakom(tx, aktor, delar.bolag!, 'team.bjud_in');
    const brev = await bjudIn(tx, aktor, { operatorId: mal.bolag.id, epost: i.epost!, roll: 'member', requestId: begaran });
    return async () => {
      if (brev) v.brev.push(brev);
      return svar(200, { ok: true });
    };
  });
  const team = skyddad(v.app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
    const mal = await bolagBakom(tx, aktor, delar.bolag!, 'team.lasa');
    return svar(200, await lasTeam(tx, aktor, mal.bolag.id));
  });
  const stang = skyddad(v.app, { slag: 'skriv', yta: 'operator' }, async ({ tx, aktor, delar, begaran }) => {
    const mal = await bolagBakom(tx, aktor, delar.bolag!, 'team.lasa');
    const [annan] = (await lasTeam(tx, aktor, mal.bolag.id)).filter(({ kontoId }) => kontoId !== aktor.kontoId);
    return svar(200, await sattMedlemslage(tx, aktor, {
      operatorId: mal.bolag.id, kontoId: annan!.kontoId, expectedRevision: annan!.revision, lage: 'suspended', requestId: begaran,
    }));
  });
  const hos = (slug: string, huvuden: Headers) => ({ huvuden, delar: { bolag: slug } });
  assert.equal((await anropa(bjud, { ...hos('bolag-ny', admin.huvuden), kropp: { epost: LASARE } })).status, 200);
  const andra = v.brev.at(-1)!;
  assert.deepEqual([andra.till, andra.bolag, andra.roll], [LASARE, 'Bolag Ny', 'member']);
  assert.equal((await valj(v.app, andra.lank)).status, 200);
  const lasare = await logga(v.app, LASARE);

  const sedd = await anropa(team, hos('bolag-ny', lasare.huvuden));
  assert.deepEqual((sedd.kropp as { roll: string; lage: string; far: string[] }[]).map(({ roll, lage, far }) => [roll, lage, far]),
    [['admin', 'active', []], ['member', 'active', []]]);
  assert.equal((await anropa(stang, { ...hos('bolag-ny', lasare.huvuden), metod: 'POST' })).kod, 'nekad');
  assert.equal((await anropa(team, hos('bolag-a', lasare.huvuden))).kod, 'saknas');

  const nu = await skriver(v, (tx) => sattBolagslage(tx, chef, { operatorId: bolag.id, lage: 'suspended', expectedRevision: 1, requestId }));
  assert.equal(nu.lage, 'suspended');
  for (const { huvuden } of [admin, lasare]) {
    const [stangt, okant] = [await anropa(team, hos('bolag-ny', huvuden)), await anropa(team, hos('okant-bolag', huvuden))];
    assert.deepEqual([stangt.status, stangt.kod, okant.status, okant.kod], [404, 'saknas', 404, 'saknas']);
  }
  const kontoId = (epost: string): Promise<unknown> => v.admin.query('SELECT account_id FROM identity.account_logins WHERE name_key = $1', [epost])
    .then(({ rows }) => rows[0]!.account_id);
  const [adminId, lasarId] = [await kontoId(EPOST), await kontoId(LASARE)];
  const rader = await journalen(v);
  assert.deepEqual(rader.map((rad) => [rad.action, rad.actor_id, rad.subject_id]), [
    ['operator.created', chef.kontoId, bolag.id],
    ['member.invited', chef.kontoId, adminId],
    ['member.activated', adminId, adminId],
    ['member.invited', adminId, lasarId],
    ['member.activated', lasarId, lasarId],
    ['operator.suspended', chef.kontoId, bolag.id],
  ]);
  assert.equal(rader.every((rad) => rad.operator_id === bolag.id), true);
  assert.equal(JSON.stringify(rader).includes(EPOST), false);
});
