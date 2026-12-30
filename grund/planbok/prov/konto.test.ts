// Webbens enda väg till play: skapa och spärra en spelare. Allt körs som webb. admin ordnar data och läser facit.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Databaspool, type Las, type Rad, transaktion } from '@scout/grund-databas';
import { ID, INLOGGNING } from '@scout/prov-fixtur';
import {
  type NySpelare,
  skapaSpelare,
  type SkapadSpelare,
  SpelarkontoFel,
  type SpelarkontoKod,
  type Spelarstatus,
  type Statusbyte,
  sattSpelarstatus,
} from '../konto.ts';
import { avraknad, bokslut, rigga, riggaRiktig, scoutkonto } from './hjalp.ts';

const START = 100_000;
const { a1, b1 } = ID.spelare;
const ADMIN = ID.konton.scout;

const ny = (val: Partial<NySpelare> = {}): NySpelare => ({
  spelarId: randomUUID(),
  bolagId: ID.bolag.a,
  namnnyckel: 'ny-spelare',
  epost: null,
  visningsnamn: 'Ny Spelare',
  sprak: 'sv',
  losenord: { salt: 'a1'.repeat(16), hash: 'b2'.repeat(64) },
  aktorId: ADMIN,
  ...val,
});

const skapa = (pool: Databaspool, val?: Partial<NySpelare>): Promise<SkapadSpelare> => transaktion(pool, (tx) => skapaSpelare(tx, ny(val)));
const byt = (pool: Databaspool, spelarId: string, status: Spelarstatus, val: Partial<Statusbyte> = {}): Promise<{ status: Spelarstatus; andrad: boolean }> =>
  transaktion(pool, (tx) => sattSpelarstatus(tx, { spelarId, status, aktorId: ADMIN, skal: 'provets skäl', ...val }));

const HTTP: Readonly<Record<SpelarkontoKod, number>> = { upptaget: 409, finns: 409, saknas: 404, stangt: 409, pagaende_spel: 409, nekad: 403 };
const nekas = (kod: SpelarkontoKod) => (fel: unknown): true => {
  assert.ok(fel instanceof SpelarkontoFel, String(fel));
  // Texten är bara koden: inget namn och ingen SQL når ytan.
  assert.deepEqual([fel.kod, fel.status, fel.message], [kod, HTTP[kod], kod]);
  return true;
};

const rader = async (las: Las, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await las.query(sql, varden)).rows;
const en = async (las: Las, sql: string, varden?: readonly unknown[]): Promise<Rad | undefined> => (await rader(las, sql, varden))[0];

/** Allt som funktionerna kan skriva i. */
const allt = async (admin: Databaspool): Promise<Record<string, Rad[]>> => ({
  ...(await bokslut(admin)),
  accounts: await rader(admin, 'SELECT * FROM identity.accounts ORDER BY id'),
  logins: await rader(admin, 'SELECT * FROM identity.account_logins ORDER BY name_key'),
  journal: await rader(admin, 'SELECT * FROM identity.journal ORDER BY id'),
});

const lagen = async (admin: Databaspool, id: string): Promise<Rad | undefined> =>
  en(
    admin,
    `SELECT p.status AS spelare, a.status AS konto, a.closed_at IS NOT NULL AS stangt, a.epoch AS epok
     FROM play.players p JOIN identity.accounts a USING (id) WHERE id = $1`,
    [id],
  );

test('startkrediten är alltid 100 000 ören i bolagets valuta, med ledgerrad, konto, inloggning och journalrad', async (t) => {
  const { admin, som } = await rigga(t);
  for (const [bolagId, valuta, epost] of [[ID.bolag.a, 'SEK', 'ny-a@example.invalid'], [ID.bolag.b, 'EUR', null]] as const) {
    const vald = ny({ bolagId, namnnyckel: `ny-${valuta.toLowerCase()}`, epost });
    const id = vald.spelarId;
    assert.deepEqual(await skapa(som('webb'), vald), { spelarId: id, valuta, skapad: true });
    assert.deepEqual(
      await rader(admin, 'SELECT operator_id, currency, balance_minor, status FROM play.players WHERE id = $1', [id]),
      [{ operator_id: bolagId, currency: valuta, balance_minor: START, status: 'active' }],
    );
    assert.deepEqual(
      await rader(
        admin,
        `SELECT table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint
         FROM play.ledger WHERE player_id = $1`,
        [id],
      ),
      [{
        table_id: null,
        round_id: null,
        kind: 'start_credit',
        amount_minor: START,
        balance_after_minor: START,
        currency: valuta,
        source_key: `start_credit:${id}`,
        source_fingerprint: createHash('sha256').update(`start_credit:${id}:100000`).digest('hex'),
      }],
    );
    assert.deepEqual(
      await rader(admin, 'SELECT role, display_name, locale, status, password_salt, password_hash, epoch FROM identity.accounts WHERE id = $1', [id]),
      [{ role: 'player', display_name: 'Ny Spelare', locale: 'sv', status: 'active', password_salt: vald.losenord.salt, password_hash: vald.losenord.hash, epoch: 1 }],
    );
    assert.deepEqual(await rader(admin, 'SELECT name_key, kind FROM identity.account_logins WHERE account_id = $1 ORDER BY kind DESC', [id]), [
      { name_key: vald.namnnyckel, kind: 'name' },
      ...(epost ? [{ name_key: epost, kind: 'email' }] : []),
    ]);
    // Hela raden: ett namn eller en e-post i detail hade legat kvar för alltid.
    assert.deepEqual(
      await rader(admin, 'SELECT operator_id, actor_id, action, subject_kind, detail FROM identity.journal WHERE subject_id = $1', [id]),
      [{ operator_id: bolagId, actor_id: ADMIN, action: 'player.created', subject_kind: 'player', detail: {} }],
    );
  }
});

test('den som registrerar sig själv står som aktör i journalen', async (t) => {
  const { admin, som } = await rigga(t);
  const { spelarId } = await skapa(som('webb'), { bolagId: ID.bolag.scout, aktorId: null });
  assert.deepEqual(await en(admin, 'SELECT operator_id, actor_id, action, detail FROM identity.journal WHERE subject_id = $1', [spelarId]), {
    operator_id: ID.bolag.scout,
    actor_id: spelarId,
    action: 'player.created',
    detail: {},
  });
});

test('ett omförsök ger samma svar och ingen ny kredit, och id:t går inte att ta över', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  const vald = ny({ epost: 'egen@example.invalid' });
  assert.equal((await skapa(webb, vald)).skapad, true);
  const fore = await allt(admin);
  assert.deepEqual(await skapa(webb, vald), { spelarId: vald.spelarId, valuta: 'SEK', skapad: false });
  // Ett annat bolag, ett annat namn, e-posten i stället för namnet, och ett id som är ett Scoutkonto.
  await assert.rejects(skapa(webb, { ...vald, bolagId: ID.bolag.b }), nekas('finns'));
  await assert.rejects(skapa(webb, { ...vald, namnnyckel: 'annan-spelare' }), nekas('finns'));
  await assert.rejects(skapa(webb, { ...vald, namnnyckel: 'egen@example.invalid' }), nekas('finns'));
  await assert.rejects(skapa(webb, { ...vald, spelarId: b1, bolagId: ID.bolag.b }), nekas('finns'));
  await assert.rejects(skapa(webb, { ...vald, spelarId: ADMIN, namnnyckel: INLOGGNING.scout }), nekas('finns'));
  assert.deepEqual(await allt(admin), fore);
});

test('samtidiga anrop: samma id ger en kredit, samma namn ett konto och samma spärr en journalrad', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const webb = som('webb');
  const vald = ny();
  const svar = await Promise.all(Array.from({ length: 6 }, () => skapa(webb, vald)));
  assert.deepEqual(svar.map(({ skapad }) => skapad).sort(), [false, false, false, false, false, true]);
  assert.ok(svar.every(({ spelarId, valuta }) => spelarId === vald.spelarId && valuta === 'SEK'));
  assert.deepEqual(await rader(admin, 'SELECT amount_minor FROM play.ledger WHERE player_id = $1', [vald.spelarId]), [{ amount_minor: START }]);
  assert.deepEqual(await rader(admin, 'SELECT balance_minor FROM play.players WHERE id = $1', [vald.spelarId]), [{ balance_minor: START }]);
  assert.equal((await rader(admin, 'SELECT id FROM identity.journal WHERE subject_id = $1', [vald.spelarId])).length, 1);

  // Två som vill ha samma namn: ett konto, och den andra lämnar ingenting efter sig.
  const tva = await Promise.allSettled([1, 2].map(() => skapa(webb, { namnnyckel: 'samma-namn' })));
  assert.deepEqual(tva.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
  nekas('upptaget')(tva.find((ett) => ett.status === 'rejected')!.reason);
  assert.equal((await rader(admin, "SELECT id FROM identity.accounts WHERE role = 'player'")).length, Object.keys(ID.spelare).length + 2);

  const byten = await Promise.all(Array.from({ length: 4 }, () => byt(webb, vald.spelarId, 'blocked')));
  assert.deepEqual(byten.map(({ andrad }) => andrad).sort(), [false, false, false, true]);
  assert.equal((await rader(admin, "SELECT id FROM identity.journal WHERE action = 'player.blocked'")).length, 1);
});

test('ett upptaget namn, en upptagen e-post och ett bolag som inte är aktivt skriver ingenting', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  await skapa(webb, { namnnyckel: 'med-epost', epost: 'tagen@example.invalid' });
  const fore = await allt(admin);
  await assert.rejects(skapa(webb, { namnnyckel: INLOGGNING.a1 }), nekas('upptaget'));
  // Namnet är upptaget också när det hör till ett annat bolags spelare eller till ett Scoutkonto.
  await assert.rejects(skapa(webb, { namnnyckel: INLOGGNING.b1 }), nekas('upptaget'));
  await assert.rejects(skapa(webb, { namnnyckel: INLOGGNING.scout }), nekas('upptaget'));
  await assert.rejects(skapa(webb, { epost: 'tagen@example.invalid' }), nekas('upptaget'));
  await assert.rejects(skapa(webb, { bolagId: ID.bolag.avstangt }), nekas('saknas'));
  await assert.rejects(skapa(webb, { bolagId: randomUUID() }), nekas('saknas'));
  assert.deepEqual(await allt(admin), fore);
});

test('ett fel som inte är ett svar till ytan kastas vidare orört', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  const fore = await allt(admin);
  const utan = { salt: 'a1'.repeat(16), hash: null as unknown as string };
  await assert.rejects(skapa(webb, { losenord: utan }), { code: '23514', constraint: 'player_password_required' });
  await assert.rejects(skapa(webb, { visningsnamn: ' ' }), { code: '23514', constraint: 'accounts_display_name_check' });
  await assert.rejects(byt(webb, a1, 'pausad' as Spelarstatus), { code: '23514', constraint: 'players_status_check' });
  assert.deepEqual(await allt(admin), fore);
});

test('ett fel senare i transaktionen rullar tillbaka allt, och omförsöket ger hela krediten en gång', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  const fore = await allt(admin);
  const vald = ny({ epost: 'avbruten@example.invalid' });
  const avbrott = new Error('avbrott');
  await assert.rejects(
    transaktion(webb, async (tx) => {
      assert.equal((await skapaSpelare(tx, vald)).skapad, true);
      throw avbrott;
    }),
    avbrott,
  );
  await assert.rejects(
    transaktion(webb, async (tx) => {
      assert.equal((await sattSpelarstatus(tx, { spelarId: a1, status: 'closed', aktorId: ADMIN, skal: null })).andrad, true);
      throw avbrott;
    }),
    avbrott,
  );
  assert.deepEqual(await allt(admin), fore, 'varken spelare, läge eller journalrad blev kvar');
  assert.equal((await skapa(webb, vald)).skapad, true);
  assert.deepEqual(await rader(admin, 'SELECT amount_minor FROM play.ledger WHERE player_id = $1', [vald.spelarId]), [{ amount_minor: START }]);
});

test('alla nio byten mellan de tre lägena: stängd öppnas aldrig, och samma läge ändrar inget', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  const byten: [Spelarstatus, Spelarstatus, string | false | SpelarkontoKod][] = [
    ['active', 'active', false],
    ['active', 'blocked', 'player.blocked'],
    ['active', 'closed', 'player.closed'],
    ['blocked', 'active', 'player.unblocked'],
    ['blocked', 'blocked', false],
    ['blocked', 'closed', 'player.closed'],
    ['closed', 'active', 'stangt'],
    ['closed', 'blocked', 'stangt'],
    ['closed', 'closed', false],
  ];
  for (const [nr, [fran, till, vantat]] of byten.entries()) {
    const text = `${fran} till ${till}`;
    const { spelarId } = await skapa(webb, { namnnyckel: `byte-${nr}` });
    if (fran !== 'active') await byt(webb, spelarId, fran);
    const fore = await allt(admin);
    const innan = await lagen(admin, spelarId);
    if (vantat === 'stangt') {
      await assert.rejects(byt(webb, spelarId, till), nekas('stangt'), text);
      assert.deepEqual(await allt(admin), fore, text);
      continue;
    }
    assert.deepEqual(await byt(webb, spelarId, till), { status: till, andrad: vantat !== false }, text);
    if (vantat === false) {
      assert.deepEqual(await allt(admin), fore, text);
      continue;
    }
    assert.deepEqual(await lagen(admin, spelarId), { spelare: till, konto: till, stangt: till === 'closed', epok: Number(innan!.epok) + 1 }, text);
    assert.deepEqual(
      await en(admin, 'SELECT operator_id, actor_id, action, subject_kind, subject_id, detail FROM identity.journal ORDER BY id DESC LIMIT 1'),
      { operator_id: ID.bolag.a, actor_id: ADMIN, action: vantat, subject_kind: 'player', subject_id: spelarId, detail: { reason: 'provets skäl' } },
      text,
    );
  }
});

test('en stängd spelare går inte att öppna med direkt SQL', async (t) => {
  const { admin, som } = await rigga(t);
  await byt(som('webb'), a1, 'closed');
  const fore = await allt(admin);
  const oppna = "UPDATE play.players SET status = 'active' WHERE id = $1";
  const konto = "UPDATE identity.accounts SET status = 'active', closed_at = NULL WHERE id = $1";
  for (const roll of ['spelserver', 'webb'] as const) await assert.rejects(som(roll).query(oppna, [a1]), { code: '42501' }, roll);
  await assert.rejects(som('spelserver').query(konto, [a1]), { code: '42501' });
  // Här stoppar spärren i databasen, inte rättigheten.
  await assert.rejects(som('webb').query(konto, [a1]), { code: '23514', constraint: 'account_closed_is_final' });
  await assert.rejects(admin.query(oppna, [a1]), { code: '23514', constraint: 'account_closed_is_final' });
  assert.deepEqual(await allt(admin), fore);
});

test('stängning väntar på pågående spel, och saldo, ledger och avräkning är kvar efteråt', async (t) => {
  const { admin, som } = await rigga(t);
  const [webb, spelserver] = [som('webb'), som('spelserver')];
  await avraknad(admin, { bord: ID.bord.oppet, spelare: a1, insats: 500, ater: 0, vid: new Date('2026-01-02T03:04:05Z') });
  const pagaende: [string, string, unknown[], string][] = [
    [
      'reservation',
      "INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ('r1', $1, $2, 'stake', 500)",
      [a1, ID.bord.oppet],
      'DELETE FROM play.wallet_reservations WHERE player_id = $1',
    ],
    [
      'öppen hand',
      'INSERT INTO play.wallet_hands (player_id, table_id) VALUES ($1, $2)',
      [a1, ID.bord.oppet],
      'DELETE FROM play.wallet_hands WHERE player_id = $1',
    ],
  ];
  for (const [vad, borja, varden, sluta] of pagaende) {
    await spelserver.query(borja, varden);
    const fore = await allt(admin);
    await assert.rejects(byt(webb, a1, 'closed'), nekas('pagaende_spel'), vad);
    assert.deepEqual(await allt(admin), fore, vad);
    // En blockering går också under spel. Den stoppar nästa insats, inte den som är lagd.
    assert.equal((await byt(webb, a1, 'blocked')).andrad, true, vad);
    await assert.rejects(byt(webb, a1, 'closed'), nekas('pagaende_spel'), `${vad}, blockerad`);
    await byt(webb, a1, 'active');
    await spelserver.query(sluta, [a1]);
  }
  const saldo = (): Promise<Rad | undefined> => en(admin, 'SELECT balance_minor, operator_id, currency FROM play.players WHERE id = $1', [a1]);
  const [fore, forut] = [await bokslut(admin), await saldo()];
  assert.equal((await byt(webb, a1, 'closed')).andrad, true);
  const efter = await bokslut(admin);
  assert.deepEqual([efter.ledger, efter.settlements, await saldo()], [fore.ledger, fore.settlements, forut]);
  assert.equal(fore.settlements!.length, 1);
});

test('en session från före spärren gäller inte, inte heller när spelaren öppnas igen', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  await webb.query(
    `INSERT INTO identity.sessions (digest, account_id, surface, epoch, expires_at)
     SELECT $1, id, 'player', epoch, now() + interval '1 hour' FROM identity.accounts WHERE id = $2`,
    ['cd'.repeat(32), a1],
  );
  const galler = async (): Promise<unknown> =>
    (await en(admin, `SELECT a.status = 'active' AND s.epoch = a.epoch AS galler FROM identity.sessions s JOIN identity.accounts a ON a.id = s.account_id
      WHERE s.account_id = $1`, [a1]))?.galler;
  assert.equal(await galler(), true);
  await byt(webb, a1, 'blocked');
  assert.equal(await galler(), false);
  await byt(webb, a1, 'active');
  assert.equal(await galler(), false);
});

test('bara ett aktivt Scoutkonto med rollen admin eller chief får skapa och spärra', async (t) => {
  const { admin, som } = await rigga(t);
  const webb = som('webb');
  const obehoriga: Record<string, string> = {
    developer: await scoutkonto(admin, 'developer'),
    'spärrad admin': await scoutkonto(admin, 'admin', 'blocked'),
    'spärrad chief': await scoutkonto(admin, 'chief', 'blocked'),
    'bolagets administratör': ID.konton.aAdmin,
    'spelaren själv': a1,
    'okänt konto': randomUUID(),
  };
  const fore = await allt(admin);
  for (const [vem, aktorId] of Object.entries(obehoriga)) {
    await assert.rejects(skapa(webb, { aktorId }), nekas('nekad'), vem);
    await assert.rejects(byt(webb, a1, 'blocked', { aktorId }), nekas('nekad'), vem);
    // Samma svar när spelaren saknas, så att en obehörig inte kan leta efter spelare.
    await assert.rejects(byt(webb, randomUUID(), 'blocked', { aktorId }), nekas('nekad'), vem);
  }
  await assert.rejects(byt(webb, a1, 'blocked', { aktorId: null as unknown as string }), nekas('nekad'), 'utan aktör');
  // Ett Scoutkonto är ingen spelare.
  for (const saknad of [randomUUID(), obehoriga.developer!]) await assert.rejects(byt(webb, saknad, 'blocked'), nekas('saknas'));
  assert.deepEqual(await allt(admin), fore);

  const chef = await scoutkonto(admin, 'chief');
  const { spelarId } = await skapa(webb, { aktorId: chef });
  assert.deepEqual(await byt(webb, spelarId, 'blocked', { aktorId: chef, skal: null }), { status: 'blocked', andrad: true });
  assert.deepEqual(await rader(admin, 'SELECT action, actor_id, detail FROM identity.journal WHERE subject_id = $1 ORDER BY id', [spelarId]), [
    { action: 'player.created', actor_id: chef, detail: {} },
    { action: 'player.blocked', actor_id: chef, detail: { reason: null } },
  ]);
});

test('en roll som dras in och ett bolag som stängs av under tiden hinner före', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const [webb, andrar] = [som('webb'), await admin.connect()];
  try {
    const [jag] = (await andrar.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows;
    const vantar = async (antal: number): Promise<void> => {
      for (let forsok = 0; ; forsok++) {
        const koar = await rader(admin, 'SELECT pid FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))', [jag!.pid]);
        if (koar.length === antal) return;
        assert.ok(forsok < 200, `${koar.length} av ${antal} väntar på låset.`);
        await new Promise((klar) => setTimeout(klar, 25));
      }
    };
    const chef = await scoutkonto(admin, 'chief');
    const fore = await bokslut(admin);

    await andrar.query('BEGIN');
    await andrar.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [chef]);
    const [skapar, sparrar] = [assert.rejects(skapa(webb, { aktorId: chef }), nekas('nekad')), assert.rejects(byt(webb, a1, 'blocked', { aktorId: chef }), nekas('nekad'))];
    await vantar(2);
    await andrar.query('COMMIT');
    await Promise.all([skapar, sparrar]);

    await andrar.query('BEGIN');
    await andrar.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [ID.bolag.a]);
    const registrerar = assert.rejects(skapa(webb, { aktorId: null }), nekas('saknas'));
    await vantar(1);
    await andrar.query('COMMIT');
    await registrerar;
    assert.deepEqual(await bokslut(admin), fore);
  } finally {
    andrar.release(true);
  }
});
