// Lagrets kontrakt. Först samma fall mot minneslagret och mot PostgreSQL, sedan behörigheten och låsen i databasen.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Databaspool, Tx } from '@scout/grund-databas';
import { PlanbokFel, WalletDenied } from '@scout/grund-planbok/regler';
import { ID } from '@scout/prov-fixtur';
import { provversion, skapaMinneslager } from '@scout/prov-fixtur/bordslager';
import { LockSetExceeded } from '../fel.ts';
import type { Behorighetsfraga, Bordslager, Bordsskrivning, Klockenhet, Klockrad, Kommandoenhet, Medlem } from '../typer.ts';
import { avgorRunda, BORD, borjaRunda, HASH, lagret, PLAN, rigga, riggaRiktig, rundnyckel, SPELARE, uuid } from './hjalp.ts';

const NU = Date.now();
const ANNAT = ID.bord.bOppet;
const ANNAN = ID.spelare.a2;
const KVITTO = { roomId: BORD, actorId: SPELARE, commandId: uuid(1) };
const FRAGA: Behorighetsfraga = { spelareId: SPELARE, bordId: BORD, commandId: uuid(1), authority: null, lockedPlayers: [SPELARE] };
const RUNDA = { rundaId: uuid(10), skoId: uuid(20), vid: NU };
const tomtBord: Bordsskrivning = {
  tillstand: null, fas: 'open', oppenRundaId: null, version: 0, spelversion: 2, presentationVer: 0, iSpel: [],
};

type Kedjefacit = { seq: number; type: string; roundId: string | null; shoeId: string | null };
type Stall = {
  lager: Bordslager;
  kedja(): Promise<Kedjefacit[]>;
  /** Slag, belopp och saldot efteråt, utan startkrediten. */
  ledger(): Promise<{ slag: string; belopp: number; saldoEfter: number }[]>;
};
type Behorigsvar = (fraga: Behorighetsfraga) => Promise<unknown>;

const LAGREN: readonly { namn: string; nytt(t: TestContext, behorig?: Behorigsvar): Promise<Stall> }[] = [
  {
    namn: 'minnet',
    async nytt(_t, behorig = async () => true) {
      const lager = skapaMinneslager({
        bord: [
          { id: BORD, versioner: [provversion(), provversion({ version: 2 })] },
          { id: ANNAT, versioner: [provversion({ gameId: ID.spel.bOppet, operatorId: ID.bolag.b, valuta: 'EUR' })] },
        ],
        behorig: behorig as (fraga: Behorighetsfraga) => Promise<boolean>,
      });
      return {
        lager,
        kedja: async () => lager.provkontroll.audit().map(({ seq, type, roundId, shoeId }) => ({ seq, type, roundId, shoeId })),
        ledger: async () => lager.provkontroll.ledger().map(({ slag, belopp, saldoEfter }) => ({ slag, belopp, saldoEfter })),
      };
    },
  },
  {
    namn: 'PostgreSQL',
    async nytt(t, behorig = async () => true) {
      const { admin, som } = await rigga(t);
      return {
        lager: lagret(som('spelserver'), { behorig: (_tx, fraga) => behorig(fraga) as Promise<boolean> }),
        kedja: async () =>
          (await admin.query<Kedjefacit>('SELECT seq, type, round_id AS "roundId", shoe_id AS "shoeId" FROM play.table_audit ORDER BY seq')).rows,
        ledger: async () =>
          (
            await admin.query<{ slag: string; belopp: number; saldoEfter: number }>(
              `SELECT kind AS slag, amount_minor AS belopp, balance_after_minor AS "saldoEfter" FROM play.ledger WHERE kind <> 'start_credit' ORDER BY id`,
            )
          ).rows,
      };
    },
  },
];

/** Ett kommando som har fått sitt ja. */
const kommando = <T>(lager: Bordslager, gor: (enhet: Kommandoenhet) => Promise<T>, plan = PLAN): Promise<T> =>
  lager.runLocked(plan, 'kommando', async (enhet) => {
    assert.equal(await enhet.behorighet(FRAGA), true);
    return gor(enhet);
  });
const saldot = async (lager: Bordslager): Promise<number> => (await lager.read.funds(SPELARE)).available;

for (const { namn, nytt } of LAGREN) {
  test(`${namn}: ett bord som ingen har öppnat är null, och det som skrivs läses likadant`, async (t) => {
    const { lager } = await nytt(t);
    const { iSpel: _, ...tomt } = tomtBord;
    assert.deepEqual(await lager.read.room(BORD), tomt);
    assert.equal(await lager.read.room(uuid(99)), null);
    const [fore] = await lager.read.schedulingRooms();
    assert.equal(fore?.bordId, BORD);
    // Nycklarnas ordning ingår i det som hashas, så den ska vara kvar.
    const tillstand = { z: 1, a: { c: [1, null], b: 'å' } };
    const last = await kommando(lager, async (enhet) => {
      assert.deepEqual(await enhet.rooms.read(BORD), tomt);
      await enhet.rooms.write(BORD, { ...tomtBord, tillstand, version: 3, presentationVer: 7 });
      return enhet.rooms.read(BORD);
    });
    assert.deepEqual(last, { ...tomt, tillstand, version: 3, presentationVer: 7 });
    assert.equal(JSON.stringify((await lager.read.room(BORD))?.tillstand), JSON.stringify(tillstand));
    const efter = (await lager.read.schedulingRooms()).find((rad) => rad.bordId === BORD);
    assert.notEqual(efter?.stamp, fore.stamp);
    assert.equal(efter?.occupied, false);
    await assert.rejects(kommando(lager, (enhet) => enhet.rooms.write(BORD, { ...tomtBord, tillstand: undefined })), TypeError);
    // Ett låst bord som inte finns är null, och en skrivning till det fäller enheten även om felet fångas.
    const saknas = { rooms: [uuid(99)], players: [SPELARE] };
    assert.equal(await kommando(lager, (enhet) => enhet.rooms.read(uuid(99)), saknas), null);
    await assert.rejects(kommando(lager, (enhet) => enhet.rooms.write(uuid(99), tomtBord).catch(() => {}), saknas), /Bordet finns inte/);
  });

  test(`${namn}: en enhet som kastar lämnar ingenting efter sig, och felet når fram som det var`, async (t) => {
    const { lager, kedja, ledger } = await nytt(t);
    const fel = new Error('provets fel');
    await assert.rejects(
      kommando(lager, async (enhet) => {
        await borjaRunda(enhet, RUNDA);
        await enhet.receipts.put(KVITTO, { fingerprint: HASH, result: { ok: true } });
        await enhet.members.put(BORD, { actorId: SPELARE, memberGen: 1, active: true, joinedAt: NU });
        throw fel;
      }),
      (kastat) => kastat === fel,
    );
    assert.equal((await lager.read.room(BORD))?.tillstand, null);
    assert.deepEqual(await lager.read.members(BORD), []);
    assert.equal(await saldot(lager), 100_000);
    assert.deepEqual([await kedja(), await ledger()], [[], []]);
    assert.equal(await kommando(lager, (enhet) => enhet.receipts.get(KVITTO)), null);
  });

  test(`${namn}: en sparpunkt tar tillbaka allt som kom efter den, och går att använda igen`, async (t) => {
    const { lager, kedja } = await nytt(t);
    const reservation = { reservationId: 'r-1', roomId: BORD, kind: 'stake' as const, amount: 700 };
    await kommando(lager, async (enhet) => {
      await enhet.audit.append({ room: BORD, roundId: null, shoeId: null, at: NU, parent: null, type: 'fore', payload: {} });
      const punkt = await enhet.savepoint();
      const senare: unknown[] = [];
      for (const omgang of [1, 2]) {
        await enhet.wallet.reserve(SPELARE, reservation);
        await enhet.rooms.write(BORD, { ...tomtBord, tillstand: { omgang } });
        await enhet.audit.append({ room: BORD, roundId: null, shoeId: null, at: NU, parent: 1, type: 'bort', payload: {} });
        senare.push(await enhet.savepoint());
        assert.equal(await enhet.wallet.available(SPELARE), 99_300);
        await enhet.rollbackTo(punkt);
        assert.equal(await enhet.wallet.available(SPELARE), 100_000);
        assert.equal(await enhet.wallet.reservation('r-1'), null);
      }
      // En punkt som togs efter den första försvann med den.
      await assert.rejects(enhet.rollbackTo(senare[0]), /Sparpunkten finns inte/);
      await assert.rejects(enhet.rollbackTo({ namn: 'påhittad' }), /Sparpunkten finns inte/);
      await enhet.audit.append({ room: BORD, roundId: null, shoeId: null, at: NU, parent: 1, type: 'efter', payload: {} });
    });
    assert.equal((await lager.read.room(BORD))?.tillstand, null);
    assert.deepEqual((await kedja()).map(({ seq, type }) => [seq, type]), [[1, 'fore'], [2, 'efter']]);
    assert.equal((await lager.audit.verifyChain()).ok, true);
  });

  test(`${namn}: ett nej från plånboken lämnar enheten hel`, async (t) => {
    const { lager } = await nytt(t);
    await kommando(lager, async (enhet) => {
      const punkt = await enhet.savepoint();
      await assert.rejects(
        enhet.wallet.reserve(SPELARE, { reservationId: 'r-1', roomId: BORD, kind: 'stake', amount: 100_100 }),
        (fel) => fel instanceof WalletDenied && fel.reason === 'insufficient available' && fel.playerId === SPELARE,
      );
      await enhet.rollbackTo(punkt);
      await enhet.receipts.put(KVITTO, { fingerprint: HASH, result: { kod: 'INSUFFICIENT_FUNDS' } });
    });
    assert.deepEqual(await kommando(lager, (enhet) => enhet.receipts.get(KVITTO)), { fingerprint: HASH, result: { kod: 'INSUFFICIENT_FUNDS' } });
  });

  test(`${namn}: ett kvitto skrivs en gång, och en dubblett fäller enheten även om felet fångas`, async (t) => {
    const { lager } = await nytt(t);
    const kvitto = { fingerprint: HASH, result: { b: 1, a: [null, 'x'] } };
    await kommando(lager, async (enhet) => {
      assert.equal(await enhet.receipts.get(KVITTO), null);
      await enhet.receipts.put(KVITTO, kvitto);
      assert.equal(JSON.stringify(await enhet.receipts.get(KVITTO)), JSON.stringify(kvitto));
    });
    await assert.rejects(
      kommando(lager, async (enhet) => {
        await enhet.rooms.write(BORD, { ...tomtBord, version: 1 });
        await enhet.receipts.put(KVITTO, kvitto).catch(() => {});
      }),
      { code: '23505' },
    );
    assert.equal((await lager.read.room(BORD))?.version, 0);
    await assert.rejects(kommando(lager, (enhet) => enhet.receipts.put({ ...KVITTO, commandId: uuid(2) }, { ...kvitto, fingerprint: 'kort' })), {
      code: '23514',
    });
    // Ett annat kommando, en annan spelare och ett annat bord har sina egna kvitton.
    assert.equal(await kommando(lager, (enhet) => enhet.receipts.get({ ...KVITTO, actorId: ANNAN })), null);
  });

  test(`${namn}: ett bord eller en spelare utanför planen nekas med det som saknas, innan något är skrivet`, async (t) => {
    const { lager } = await nytt(t);
    const medlem: Medlem = { actorId: ANNAN, memberGen: 0, active: true, joinedAt: NU };
    const bordet: ((enhet: Kommandoenhet) => Promise<unknown>)[] = [
      (e) => e.rooms.read(ANNAT),
      (e) => e.rooms.write(ANNAT, tomtBord),
      (e) => e.rundor.oppna({ rundaId: uuid(10), bordId: ANNAT, spelversion: 1, skoId: uuid(20), vid: NU }),
      (e) => e.versioner.fryst(ANNAT, 1),
      (e) => e.versioner.aktuell(ANNAT),
      (e) => e.members.list(ANNAT),
      (e) => e.members.put(ANNAT, { ...medlem, actorId: SPELARE }),
      (e) => e.presence.get(ANNAT, SPELARE),
      (e) => e.receipts.get({ ...KVITTO, roomId: ANNAT }),
      (e) => e.audit.append({ room: ANNAT, roundId: null, shoeId: null, at: NU, parent: null, type: 'x', payload: {} }),
      (e) => e.audit.openShoe({ shoeId: uuid(20), room: ANNAT, commitment: HASH, openedAt: NU }),
      (e) => e.audit.engineDraws(ANNAT, uuid(20)),
      (e) => e.outbox.put({ roomId: ANNAT, auditSeq: 1, talkId: 't', ver: 1, payload: {} }),
      (e) => e.wallet.reserve(SPELARE, { reservationId: 'r', roomId: ANNAT, kind: 'stake', amount: 100 }),
    ];
    const spelaren: typeof bordet = [
      (e) => e.wallet.available(ANNAN),
      (e) => e.members.put(BORD, medlem),
      (e) => e.members.roomsOf(ANNAN),
      (e) => e.pause.get(ANNAN),
      (e) => e.pause.extend(ANNAN, NU),
      (e) => e.receipts.put({ ...KVITTO, actorId: ANNAN }, { fingerprint: HASH, result: 1 }),
      (e) => e.rooms.write(BORD, { ...tomtBord, iSpel: [ANNAN] }),
    ];
    await kommando(lager, async (enhet) => {
      for (const [falten, saknas] of [[bordet, { rooms: [ANNAT] }], [spelaren, { players: [ANNAN] }]] as const) {
        for (const gor of falten) {
          await assert.rejects(gor(enhet), (fel) => {
            assert.ok(fel instanceof LockSetExceeded, `${gor}: ${String(fel)}`);
            assert.deepEqual(fel.need, saknas, String(gor));
            return true;
          });
        }
      }
    });
    await assert.rejects(
      lager.runLocked({ rooms: [BORD], players: [uuid(98)] }, 'klocka', async () => assert.fail('spelaren finns inte')),
      (fel) => fel instanceof PlanbokFel && fel.code === 'PLAYER_UNAVAILABLE',
    );
  });

  test(`${namn}: en enhet som är slut går inte att använda, vare sig den lyckades eller föll`, async (t) => {
    const { lager } = await nytt(t);
    let sparad: Kommandoenhet | undefined;
    await kommando(lager, async (enhet) => void (sparad = enhet));
    let fallen: Kommandoenhet | undefined;
    await kommando(lager, async (enhet) => {
      fallen = enhet;
      throw new LockSetExceeded({ rooms: [ANNAT] });
    }).catch(() => {});
    for (const enhet of [sparad!, fallen!]) {
      await assert.rejects(enhet.rooms.write(BORD, { ...tomtBord, version: 9 }), /Enheten är stängd/);
      await assert.rejects(enhet.rooms.read(BORD), /Enheten är stängd/);
      await assert.rejects(enhet.wallet.available(SPELARE), /Enheten är stängd/);
      await assert.rejects(enhet.behorighet(FRAGA), /Enheten är stängd/);
    }
    assert.equal((await lager.read.room(BORD))?.version, 0);
  });

  test(`${namn}: ett belopp, ett id eller en tid i fel form nekas före databasen, och enheten lever vidare`, async (t) => {
    const { lager } = await nytt(t);
    const STORA = SPELARE.replace('4000', '4ABC');
    const fel: ((enhet: Kommandoenhet) => Promise<unknown>)[] = [
      ...[0.5, -1, Number.NaN, 2 ** 53, '100' as unknown as number].map(
        (amount) => (e: Kommandoenhet) => e.wallet.reserve(SPELARE, { reservationId: 'r', roomId: BORD, kind: 'stake', amount }),
      ),
      (e) => e.rooms.read('bord-1'),
      (e) => e.members.get(BORD, STORA),
      (e) => e.members.put(BORD, { actorId: SPELARE, memberGen: 1.5, active: true, joinedAt: NU }),
      (e) => e.members.put(BORD, { actorId: SPELARE, memberGen: 1, active: true, joinedAt: NU + 0.5 }),
      (e) => e.receipts.get({ ...KVITTO, commandId: 'kommando-1' }),
      (e) => e.pause.extend(SPELARE, -1),
      (e) => e.pause.extend(SPELARE, Number.MAX_SAFE_INTEGER),
      (e) => e.audit.shoe('sko-1'),
      (e) => e.audit.append({ room: BORD, roundId: 'runda-1', shoeId: null, at: NU, parent: null, type: 'x', payload: {} }),
      (e) => e.outbox.put({ roomId: BORD, auditSeq: 1, talkId: 't', ver: 0, payload: {} }),
      (e) => e.rooms.write(BORD, { ...tomtBord, fas: 'running', oppenRundaId: 'runda-1' }),
      (e) => e.rooms.write(BORD, { ...tomtBord, version: -1, iSpel: [SPELARE] }),
    ];
    await kommando(lager, async (enhet) => {
      for (const gor of fel) await assert.rejects(gor(enhet), TypeError, String(gor));
      await enhet.rooms.write(BORD, { ...tomtBord, version: 1 });
    });
    assert.equal((await lager.read.room(BORD))?.version, 1);
    await assert.rejects(lager.read.room('bord-1'), TypeError);
    await assert.rejects(lager.runLocked({ rooms: ['bord-1'], players: [] }, 'klocka', async () => {}), TypeError);
  });

  test(`${namn}: en runda drar insatsen en gång, betalar en gång och lämnar rätt saldo`, async (t) => {
    const { lager, ledger, kedja } = await nytt(t);
    await kommando(lager, (enhet) => borjaRunda(enhet, RUNDA));
    assert.equal(await saldot(lager), 99_000);
    assert.deepEqual((await lager.read.room(BORD))?.oppenRundaId, RUNDA.rundaId);
    await kommando(lager, async (enhet) => {
      // Samma nyckel en gång till ger samma svar och ingen ny rörelse.
      const igen = await enhet.wallet.consume(SPELARE, { reservationId: `insats-${RUNDA.rundaId}`, key: rundnyckel(RUNDA, 'stake'), rundaId: RUNDA.rundaId });
      assert.equal(igen.amount, 1000);
      await avgorRunda(enhet, RUNDA, 2500);
    });
    assert.equal(await saldot(lager), 101_500);
    assert.deepEqual(await ledger(), [
      { slag: 'stake', belopp: -1000, saldoEfter: 99_000 },
      { slag: 'payout', belopp: 2500, saldoEfter: 101_500 },
    ]);
    assert.deepEqual(await kedja(), [{ seq: 1, type: 'engine.start', roundId: RUNDA.rundaId, shoeId: RUNDA.skoId }]);
    await assert.rejects(kommando(lager, (enhet) => enhet.rundor.avgjord({ rundaId: RUNDA.rundaId, vid: NU })), { code: '23514' });
    await assert.rejects(kommando(lager, (enhet) => enhet.rundor.avgjord({ rundaId: uuid(97), vid: NU }).catch(() => {})), /Rundan finns inte/);
  });

  test(`${namn}: det databasen prövar vid slutet och bordets egna regler nekar en trasig runda`, async (t) => {
    const { lager } = await nytt(t);
    const utanRunda = async (enhet: Kommandoenhet): Promise<unknown> => {
      await enhet.wallet.reserve(SPELARE, { reservationId: 'r', roomId: BORD, kind: 'stake', amount: 1000 });
      return enhet.wallet.consume(SPELARE, { reservationId: 'r', key: rundnyckel(RUNDA, 'stake'), rundaId: RUNDA.rundaId });
    };
    const fall: [string, (enhet: Kommandoenhet) => Promise<unknown>][] = [
      ['23503', utanRunda],
      ['23503', (e) => e.rundor.oppna({ rundaId: uuid(10), bordId: BORD, spelversion: 2, skoId: uuid(20), vid: NU })],
      ['23503', (e) => e.rooms.write(BORD, { ...tomtBord, fas: 'running', oppenRundaId: uuid(10) })],
      ['23514', (e) => e.rooms.write(BORD, { ...tomtBord, fas: 'running' })],
      ['23514', (e) => e.rundor.oppna({ rundaId: uuid(10), bordId: BORD, spelversion: 1, skoId: uuid(20), vid: NU })],
      ['23503', (e) => e.rooms.write(BORD, { ...tomtBord, spelversion: 3 })],
      [
        '23514',
        async (e) => {
          await e.wallet.reserve(SPELARE, { reservationId: 'r', roomId: BORD, kind: 'stake', amount: 1000 });
          await e.rooms.write(BORD, { ...tomtBord, spelversion: 1 });
        },
      ],
    ];
    for (const [code, gor] of fall) await assert.rejects(kommando(lager, gor), { code }, String(gor));
    assert.equal(await saldot(lager), 100_000);
    // Händerna släpps före raden, så att bordet kan lämna rundan och byta version i samma skrivning.
    await kommando(lager, (enhet) => enhet.wallet.syncHands(BORD, [SPELARE]));
    await assert.rejects(kommando(lager, (enhet) => enhet.rooms.write(BORD, { ...tomtBord, spelversion: 1, iSpel: [SPELARE] })), { code: '23514' });
    await kommando(lager, (enhet) => enhet.rooms.write(BORD, { ...tomtBord, spelversion: 1 }));
    assert.equal((await lager.read.room(BORD))?.spelversion, 1);
  });

  test(`${namn}: medlemmar, närvaro och paus`, async (t) => {
    const { lager } = await nytt(t);
    const plan = { rooms: [ANNAT, BORD], players: [ANNAN, SPELARE] };
    const rad = (actorId: string, val: Partial<Medlem> = {}): Medlem => ({ actorId, memberGen: 1, active: true, joinedAt: NU, ...val });
    await kommando(
      lager,
      async (enhet) => {
        assert.equal(await enhet.members.get(BORD, SPELARE), null);
        assert.equal(await enhet.pause.get(SPELARE), null);
        await enhet.members.put(BORD, rad(ANNAN));
        await enhet.members.put(BORD, rad(SPELARE));
        await enhet.members.put(ANNAT, rad(SPELARE));
        await enhet.members.put(BORD, rad(ANNAN, { memberGen: 2, active: false }));
        assert.deepEqual(await enhet.members.list(BORD), [rad(SPELARE), rad(ANNAN, { memberGen: 2, active: false })]);
        assert.deepEqual(await enhet.members.list(BORD, { activeOnly: true }), [rad(SPELARE)]);
        assert.deepEqual(await enhet.members.roomsOf(SPELARE), [BORD, ANNAT]);
        assert.deepEqual(await enhet.members.roomsOf(ANNAN), []);
        assert.equal(await enhet.pause.extend(SPELARE, NU + 500), NU + 500);
        // En kortare paus ändrar inget, och svaret är den som gäller.
        assert.equal(await enhet.pause.extend(SPELARE, NU + 100), NU + 500);
        assert.equal(await enhet.pause.get(SPELARE), NU + 500);
      },
      plan,
    );
    assert.deepEqual(await lager.read.members(BORD, { activeOnly: true }), [rad(SPELARE)]);
    assert.deepEqual(await lager.read.memberRooms(SPELARE), [BORD, ANNAT]);
    assert.equal(await lager.read.pausedUntil(SPELARE), NU + 500);
    assert.equal(await lager.read.pausedUntil(ANNAN), null);
    assert.deepEqual((await lager.read.schedulingRooms()).filter((r) => r.occupied).map((r) => r.bordId), [BORD, ANNAT]);

    assert.equal(await lager.read.presence(BORD, SPELARE), null);
    await lager.presence.touch(BORD, SPELARE, NU + 10);
    await lager.presence.touch(BORD, SPELARE, NU);
    assert.equal(await lager.read.presence(BORD, SPELARE), NU + 10);
    assert.equal(await kommando(lager, (enhet) => enhet.presence.get(BORD, SPELARE)), NU + 10);
    await assert.rejects(lager.presence.touch(uuid(99), SPELARE, NU), { code: '23503' });
  });

  test(`${namn}: lägets underlag är raden, medlemmarna och kontot som de läses var för sig`, async (t) => {
    const { lager } = await nytt(t);
    const { room, members, funds, pausedUntil, lagesunderlag } = lager.read;
    const varForSig = async (spelarId: string) => ({
      rad: await room(BORD), medlemmar: await members(BORD), konto: { ...(await funds(spelarId)), pausedUntil: await pausedUntil(spelarId) },
    });
    const { iSpel: _, ...tomt } = tomtBord;
    assert.deepEqual(await lagesunderlag(BORD, SPELARE), { rad: tomt, medlemmar: [], konto: { available: 100_000, currency: 'SEK', pausedUntil: null } });
    assert.deepEqual(await lagesunderlag(BORD, null), { rad: tomt, medlemmar: [], konto: null });
    await kommando(lager, async (enhet) => {
      await enhet.wallet.reserve(SPELARE, { reservationId: 'r-1', roomId: BORD, kind: 'stake', amount: 700 });
      await enhet.members.put(BORD, { actorId: ANNAN, memberGen: 2, active: false, joinedAt: NU });
      await enhet.members.put(BORD, { actorId: SPELARE, memberGen: 1, active: true, joinedAt: NU });
      await enhet.pause.extend(SPELARE, NU + 500);
      await enhet.rooms.write(BORD, { ...tomtBord, tillstand: { satsat: 700 }, version: 1 });
    }, { rooms: [BORD], players: [ANNAN, SPELARE] });
    const underlag = await lagesunderlag(BORD, SPELARE);
    assert.deepEqual(underlag, await varForSig(SPELARE));
    assert.deepEqual([underlag?.medlemmar.length, underlag?.konto], [2, { available: 99_300, currency: 'SEK', pausedUntil: NU + 500 }]);
    assert.deepEqual(await lagesunderlag(BORD, ANNAN), await varForSig(ANNAN));
    assert.deepEqual(await lagesunderlag(BORD, null), { ...underlag, konto: null });

    assert.equal(await lagesunderlag(uuid(99), SPELARE), null);
    await assert.rejects(lagesunderlag(BORD, uuid(98)), { code: 'PLAYER_UNAVAILABLE' });
    await assert.rejects(lagesunderlag('bord-1', SPELARE), TypeError);
    await assert.rejects(lagesunderlag(BORD, 'spelare-1'), TypeError);
  });

  test(`${namn}: en klockhändelse skrivs en gång, och en okänd version kastar`, async (t) => {
    const { lager } = await nytt(t);
    const rad: Klockrad = {
      tickId: `${BORD}:window.close:x:1`, room: BORD, kind: 'window.close', outcome: 'blocked', result: { a: 1 },
      blockedOn: [SPELARE], committedAt: NU,
    };
    const klocka = <T>(gor: (enhet: Klockenhet) => Promise<T>, plan = PLAN): Promise<T> => lager.runLocked(plan, 'klocka', gor);
    await klocka(async (enhet) => {
      assert.equal(await enhet.ticks.get(rad.tickId), null);
      await enhet.ticks.put(rad);
      assert.deepEqual(await enhet.ticks.get(rad.tickId), rad);
    });
    assert.deepEqual(await lager.read.tick(rad.tickId), rad);
    assert.equal(await lager.read.tick('annan'), null);
    await assert.rejects(klocka((enhet) => enhet.ticks.put(rad)), { code: '23505' });
    await assert.rejects(klocka((enhet) => enhet.ticks.put({ ...rad, tickId: 'ny', outcome: 'not_due' as never })), { code: '23514' });
    // Raden hör till sitt bord, också när frågan bara har id:t.
    await assert.rejects(klocka((enhet) => enhet.ticks.get(rad.tickId), { rooms: [ANNAT], players: [] }), LockSetExceeded);

    const svar = await klocka(async (enhet) => ({ fryst: await enhet.versioner.fryst(BORD, 1), aktuell: await enhet.versioner.aktuell(BORD) }));
    assert.deepEqual([svar.fryst.version, svar.aktuell.version.version, svar.aktuell.oppet], [1, 2, true]);
    assert.deepEqual([(await lager.read.version(BORD)).version, (await lager.read.version(BORD, 1)).version, await lager.read.oppet(BORD)], [2, 1, true]);
    await assert.rejects(lager.read.version(BORD, 3), { kod: 'saknas' });
    await assert.rejects(lager.read.version(uuid(99)));
  });

  test(`${namn}: skons id hamnar på kedjans rad, dragningarna läses därifrån, och skon stängs en gång med bevis`, async (t) => {
    const { lager, kedja } = await nytt(t);
    const [sko, andra] = [uuid(20), uuid(21)];
    const oppen = { shoeId: sko, room: BORD, commitment: HASH, openedAt: NU, closedAt: null, proof: null };
    const rad = (shoeId: string | null, type: string, payload: unknown) => ({ room: BORD, roundId: null, shoeId, at: NU, parent: null, type, payload });
    await kommando(lager, async (enhet) => {
      assert.equal(await enhet.audit.shoe(sko), null);
      await enhet.audit.openShoe(oppen);
      await enhet.audit.openShoe({ ...oppen, shoeId: andra });
      assert.deepEqual(await enhet.audit.shoe(sko), oppen);
      const forsta = await enhet.audit.append(rad(sko, 'engine.start', { draws: [3, 4] }));
      assert.equal(forsta.seq, 1);
      assert.match(forsta.hash, /^[0-9a-f]{64}$/);
      await enhet.audit.append(rad(andra, 'engine.start', { draws: [9] }));
      await enhet.audit.append(rad(null, 'command.bet', { draws: [8] }));
      await enhet.audit.append(rad(sko, 'engine.act', { utan: true }));
      await enhet.audit.append(rad(sko, 'engine.act', { draws: [5] }));
      assert.deepEqual(await enhet.audit.engineDraws(BORD, sko), [3, 4, 5]);
    });
    assert.deepEqual((await kedja()).map((r) => r.shoeId), [sko, andra, null, sko, sko]);
    const prov = await lager.audit.verifyChain();
    assert.ok(prov.ok && prov.head?.seq === 5);

    const bevis = { z: [1], a: { c: 1, b: 2 } };
    for (const proof of [null, undefined]) {
      await assert.rejects(kommando(lager, (enhet) => enhet.audit.closeShoe({ shoeId: sko, room: BORD, proof, closedAt: NU })), { code: '23514' });
    }
    await kommando(lager, (enhet) => enhet.audit.closeShoe({ shoeId: sko, room: BORD, proof: bevis, closedAt: NU + 1 }));
    const stangd = await kommando(lager, (enhet) => enhet.audit.shoe(sko));
    assert.deepEqual(stangd, { ...oppen, closedAt: NU + 1, proof: bevis });
    assert.equal(JSON.stringify(stangd?.proof), JSON.stringify(bevis));
    await assert.rejects(kommando(lager, (enhet) => enhet.audit.closeShoe({ shoeId: sko, room: BORD, proof: bevis, closedAt: NU + 2 })), { code: '23514' });
    await assert.rejects(kommando(lager, (enhet) => enhet.audit.closeShoe({ shoeId: uuid(22), room: BORD, proof: bevis, closedAt: NU }).catch(() => {})), /Skon finns inte/);
  });

  test(`${namn}: utkorgen läses i ordning och kvitteras en gång`, async (t) => {
    const { lager } = await nytt(t);
    const rad = (ver: number, roomId = BORD) => ({ roomId, auditSeq: ver, talkId: `t-${ver}`, ver, payload: { fore: null, efter: { ver } } });
    const alla = { rooms: [BORD, ANNAT], players: [SPELARE] };
    await kommando(
      lager,
      async (enhet) => {
        for (const r of [rad(2), rad(1, ANNAT), rad(4), rad(1), rad(3)]) await enhet.outbox.put(r);
      },
      alla,
    );
    assert.deepEqual(await lager.outbox.pending(), [rad(1), rad(2), rad(3), rad(4), rad(1, ANNAT)]);
    await assert.rejects(kommando(lager, (enhet) => enhet.outbox.put(rad(2))), { code: '23505' });
    assert.equal(await lager.outbox.deliveredVer(BORD), 0);
    await lager.outbox.ack(rad(1), 'superseded');
    assert.equal(await lager.outbox.deliveredVer(BORD), 0);
    // En äldre rad som kvitteras sent flyttar aldrig bordets senaste version bakåt.
    for (const [ver, senast] of [[3, 3], [2, 3], [4, 4]] as const) {
      await lager.outbox.ack(rad(ver), 'delivered');
      assert.equal(await lager.outbox.deliveredVer(BORD), senast, `rad ${ver}`);
    }
    await lager.outbox.ack(rad(4), 'superseded');
    await lager.outbox.ack(rad(5), 'delivered');
    assert.equal(await lager.outbox.deliveredVer(BORD), 4);
    assert.deepEqual(await lager.outbox.pending(), [rad(1, ANNAT)]);
    await assert.rejects(lager.outbox.ack(rad(1, ANNAT), 'pending' as never), TypeError);
  });
}

// Behörigheten ---------------------------------------------------------------------------------------------------

/** Varje port som finns, ur enheten själv. En ny port kommer med av sig själv och måste vara stängd. */
const portarna = (enhet: object, fore = ''): [string, (...arg: unknown[]) => Promise<unknown>][] =>
  Object.entries(enhet).flatMap(([namn, port]) =>
    typeof port === 'function' ? [[`${fore}${namn}`, port as () => Promise<unknown>]] : portarna(port as object, `${namn}.`),
  );
const OPPNA = [
  'audit.engineDraws', 'audit.shoe', 'behorighet', 'members.get', 'members.list', 'members.roomsOf', 'pause.get', 'presence.get', 'rooms.read',
  'ticks.get', 'versioner.aktuell', 'versioner.fryst', 'wallet.available', 'wallet.currency', 'wallet.funds', 'wallet.gen', 'wallet.reservation',
];

test('före behörighetens svar är varje skrivning, kvittot och sparpunkten stängda, och bara läsningarna öppna', async (t) => {
  for (const { namn, nytt } of LAGREN) {
    const { lager, kedja, ledger } = await nytt(t);
    await lager.runLocked(PLAN, 'kommando', async (enhet) => {
      const oppna: string[] = [];
      for (const [port, anropa] of portarna(enhet)) {
        if (port === 'behorighet') continue;
        // Utan argument: en stängd port svarar innan den ens läser dem.
        const fel = await anropa().then(() => null, (kastat: Error) => kastat);
        if (!/Behörigheten har inte svarat|Sparpunkten finns inte/.test(fel?.message ?? '')) oppna.push(port);
      }
      assert.deepEqual([...oppna, 'behorighet'].sort(), OPPNA, namn);
      await assert.rejects(enhet.receipts.get(KVITTO), /Behörigheten har inte svarat/, namn);
      await assert.rejects(enhet.savepoint(), /Behörigheten har inte svarat/, namn);
      await assert.rejects(enhet.rooms.write(BORD, { ...tomtBord, version: 1 }), /Behörigheten har inte svarat/, namn);
      await assert.rejects(enhet.wallet.credit(SPELARE, { amount: 100, kind: 'refill', key: rundnyckel(RUNDA, 'refill') }), /Behörigheten har inte svarat/);
    });
    assert.equal((await lager.read.room(BORD))?.version, 0, namn);
    assert.deepEqual([await kedja(), await ledger()], [[], []], namn);
  }
});

test('bara exakt true är ett ja, och ett senare nej stänger igen', async (t) => {
  let svar: unknown = true;
  for (const { namn, nytt } of LAGREN) {
    const { lager } = await nytt(t, async () => svar);
    for (const nej of ['true', 1, {}, [true], null, undefined, false]) {
      await lager.runLocked(PLAN, 'kommando', async (enhet) => {
        svar = nej;
        assert.equal(await enhet.behorighet(FRAGA), false, `${namn}: ${String(nej)}`);
        await assert.rejects(enhet.receipts.get(KVITTO), /Behörigheten har inte svarat/);
        svar = true;
        assert.equal(await enhet.behorighet(FRAGA), true);
        assert.equal(await enhet.receipts.get(KVITTO), null);
        svar = nej;
        assert.equal(await enhet.behorighet(FRAGA), false);
        await assert.rejects(enhet.receipts.get(KVITTO), /Behörigheten har inte svarat/);
      });
    }
  }
});

test('behörigheten som kastar fäller enheten med sitt eget fel, och efter en sparpunkt prövas den inte', async (t) => {
  const fel = new Error('kontot är avstängt');
  let kastar = true;
  for (const { namn, nytt } of LAGREN) {
    kastar = true;
    const { lager } = await nytt(t, async () => {
      if (kastar) throw fel;
      return true;
    });
    await assert.rejects(kommando(lager, async () => assert.fail('ska inte nås')), (kastat) => kastat === fel, namn);
    kastar = false;
    await kommando(lager, async (enhet) => {
      await enhet.savepoint();
      await assert.rejects(enhet.behorighet(FRAGA), /före den första sparpunkten/, namn);
    });
  }
});

test('behörigheten får transaktionen med låsen tagna och frågan som den ställdes', async (t) => {
  const { som } = await rigga(t);
  const sedda: { fraga: Behorighetsfraga; las: number; pagar: boolean }[] = [];
  const behorig = async (tx: Tx, fraga: Behorighetsfraga): Promise<boolean> => {
    const { rows } = await tx.query<{ antal: number }>(`SELECT count(*) AS antal FROM pg_locks WHERE locktype = 'advisory' AND granted`);
    const [xakt] = (await tx.query<{ pagar: boolean }>('SELECT pg_current_xact_id_if_assigned() IS NOT NULL AS pagar')).rows;
    sedda.push({ fraga, las: rows[0]!.antal, pagar: xakt!.pagar });
    return true;
  };
  await kommando(lagret(som('spelserver'), { behorig }), async () => {});
  // Det globala låset och kedjans. Radlåsen har redan gett transaktionen ett nummer.
  assert.deepEqual(sedda, [{ fraga: FRAGA, las: 2, pagar: true }]);
});

test('klockans enhet har varken kvitton eller behörighet, och en nyckel av slaget command nekas där', async (t) => {
  for (const { namn, nytt } of LAGREN) {
    const { lager } = await nytt(t);
    await lager.runLocked(PLAN, 'klocka', async (enhet) => {
      assert.equal('receipts' in enhet || 'behorighet' in enhet, false, namn);
      const pafyllning = (namnrymd: 'command' | 'tick') =>
        enhet.wallet.credit(SPELARE, { amount: 100, kind: 'refill', key: rundnyckel({ ...RUNDA, namnrymd }, 'refill') });
      await assert.rejects(pafyllning('command'), TypeError, namn);
      await pafyllning('tick');
    });
    await kommando(lager, (enhet) =>
      assert.rejects(enhet.wallet.credit(SPELARE, { amount: 100, kind: 'refill', key: rundnyckel({ ...RUNDA, namnrymd: 'tick' }, 'x') }), TypeError),
    );
    assert.equal(await saldot(lager), 100_100, namn);
  }
});

test('ett anrop som ingen väntade på fäller enheten, i stället för att sparas till hälften', async (t) => {
  // Bara databasen: i minnet hinner anropet bli klart.
  const lager = lagret((await rigga(t)).som('spelserver'));
  await assert.rejects(
    kommando(lager, async (enhet) => void enhet.rooms.write(BORD, { ...tomtBord, version: 9 }).catch(() => {})),
    /inte klart när enheten slutade/,
  );
  assert.equal((await lager.read.room(BORD))?.version, 0);
});

// Låsen i databasen, med riktiga anslutningar ----------------------------------------------------------------------

const GLOBALT = 1_129_467_984;
/** De globala låsen och kedjans som någon håller just nu. */
async function hallna(admin: Databaspool): Promise<{ globalt: boolean; kedjan: boolean }> {
  const { rows } = await admin.query<{ globalt: boolean; kedjan: boolean }>(
    `SELECT coalesce(bool_or(classid = 0 AND objid = ${GLOBALT} AND objsubid = 1), false) AS globalt,
       coalesce(bool_or(classid = 3 AND objid = 0 AND objsubid = 2), false) AS kedjan
     FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
  );
  return rows[0]!;
}
/** Kan en annan anslutning låsa raden just nu? */
async function lasbar(pool: Databaspool, tabell: 'tables' | 'players', id: string, styrka: string): Promise<boolean> {
  try {
    await pool.query(`SELECT id FROM play.${tabell} WHERE id = '${id}' FOR ${styrka} NOWAIT`);
    return true;
  } catch (fel) {
    assert.equal((fel as { code?: string }).code, '55P03');
    return false;
  }
}

test('det globala låset syns i databasen under kommando och klocka, och är borta efteråt', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  for (const globaltLas of [true, false]) {
    const lager = lagret(som('spelserver'), { globaltLas });
    for (const slag of ['kommando', 'klocka'] as const) {
      await lager.runLocked(PLAN, slag as 'klocka', async () => assert.deepEqual(await hallna(admin), { globalt: globaltLas, kedjan: true }, slag));
      assert.deepEqual(await hallna(admin), { globalt: false, kedjan: false }, slag);
    }
  }
  // Utan argument tar lagret låset.
  await lagret(som('spelserver')).runLocked(PLAN, 'klocka', async () => assert.equal((await hallna(admin)).globalt, true));
});

test('bordets och spelarens rad är låsta för en annan skrivare, med och utan det globala låset', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  for (const globaltLas of [true, false]) {
    const lager = lagret(som('spelserver'), { globaltLas });
    await lager.runLocked(PLAN, 'klocka', async () => {
      for (const [tabell, last, fri] of [['tables', BORD, ANNAT], ['players', SPELARE, ANNAN]] as const) {
        assert.equal(await lasbar(admin, tabell, last, 'NO KEY UPDATE'), false, `${tabell} ${globaltLas}`);
        assert.equal(await lasbar(admin, tabell, fri, 'NO KEY UPDATE'), true, `${tabell} ${globaltLas}`);
        // En ny rad som pekar hit behöver inte vänta på rundan.
        assert.equal(await lasbar(admin, tabell, last, 'KEY SHARE'), true, `${tabell} ${globaltLas}`);
      }
      await lager.presence.touch(BORD, SPELARE, NU);
    });
    assert.equal(await lasbar(admin, 'tables', BORD, 'NO KEY UPDATE'), true);
  }
});

test('två enheter på samma bord går efter varandra, en som väntar för länge ger 55P03, och omvända planer låser sig aldrig', async (t) => {
  const { som } = await riggaRiktig(t);
  for (const globaltLas of [true, false]) {
    const [ena, andra, otalig] = [
      lagret(som('spelserver'), { globaltLas }), lagret(som('spelserver'), { globaltLas }), lagret(som('spelserver'), { globaltLas, lockTimeoutMs: 100 }),
    ];
    const steg: string[] = [];
    const inne = Promise.withResolvers<void>();
    const slapp = Promise.withResolvers<void>();
    const oka = async (enhet: Klockenhet): Promise<void> => {
      const nu = await enhet.rooms.read(BORD);
      await enhet.rooms.write(BORD, { ...tomtBord, version: nu!.version + 1 });
    };
    const forsta = ena.runLocked(PLAN, 'klocka', async (enhet) => {
      steg.push('ena in');
      inne.resolve();
      await slapp.promise;
      await oka(enhet);
      steg.push('ena ut');
    });
    await inne.promise;
    const fore = (await ena.read.room(BORD))!.version;
    const tvaan = andra.runLocked(PLAN, 'klocka', async (enhet) => {
      steg.push('andra in');
      await oka(enhet);
    });
    await assert.rejects(otalig.runLocked(PLAN, 'klocka', async () => assert.fail('bordet är låst')), { code: '55P03' });
    await vanta(50);
    assert.deepEqual(steg, ['ena in']);
    slapp.resolve();
    await Promise.all([forsta, tvaan]);
    assert.deepEqual(steg, ['ena in', 'ena ut', 'andra in']);
    assert.equal((await ena.read.room(BORD))!.version, fore + 2);

    const framat = { rooms: [BORD, ANNAT], players: [SPELARE, ANNAN] };
    const bakat = { rooms: [ANNAT, BORD, BORD], players: [ANNAN, SPELARE] };
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => (i % 2 ? ena : andra).runLocked(i % 2 ? framat : bakat, 'klocka', async (enhet) => oka(enhet))),
    );
    assert.equal((await ena.read.room(BORD))!.version, fore + 14);
  }
});
