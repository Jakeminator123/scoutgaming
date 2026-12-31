// Spelade händer mot bolagets rapport och chefens översikt: varje hand går genom webben, kanalen och spelservern, och sedan läses
// det som sidorna läser, som rollen webb. Talen ska vara plånbokens, ur både avräkningarna och spelarnas rörelser.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { transaktion, type Tx } from '@scout/grund-databas';
import type { Aktor } from '@scout/grund-konton';
import type { Ekonomirad, Scoutdel } from '@scout/grund-planbok/rapport';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { type Anslutning, type Falt, type Kedja, nyKedja, platsen, type Webblasare } from './kedja.ts';

// Webben är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till.
type I = { val: { dagar: 7 | 30; valuta: string | null }; nu: Date };
type Rapport = {
  valuta: string;
  valutor: readonly string[];
  summa: Ekonomirad;
  fore: Ekonomirad | null;
  scout: Scoutdel | null;
  perDag: readonly { dag: string; rundor: number; insats: number; netto: number }[];
  spelen: readonly (Ekonomirad & { spelId: string; namn: string })[];
};
type Oversikt = Pick<Rapport, 'valuta' | 'valutor' | 'summa' | 'fore'> & {
  scout: Scoutdel;
  aktiva: number;
  bolagen: readonly (Ekonomirad & { bolagId: string; aktiva: number; namn: string | null })[];
};
type Bolagets = { lasEgenRapport(tx: Tx, aktor: Aktor, slug: string, i: I): Promise<Rapport> };
type Chefens = {
  lasBolaget(tx: Tx, aktor: Aktor, slug: string): Promise<{ bolag: object } | null>;
  lasBolagetsRapport(tx: Tx, aktor: Aktor, bolag: object, i: I): Promise<Rapport>;
};
type Oversikten = { lasOversikten(tx: Tx, aktor: Aktor, i: I): Promise<Oversikt> };
const webbens = async <T>(fil: string): Promise<T> =>
  (await import(pathToFileURL(join(import.meta.dirname, '../../ytor/webb/app', fil)).href)) as T;
const { lasEgenRapport } = await webbens<Bolagets>('spelbolag/[bolag]/rapport/rapporten.ts');
const { lasBolaget, lasBolagetsRapport } = await webbens<Chefens>('chef/bolag/bolaget.ts');
const { lasOversikten } = await webbens<Oversikten>('chef/oversikten.ts');

const PLATS = 2;

// Händerna --------------------------------------------------------------------------------------------------------

/** En spelare vid ett bord, också ett annat än kedjans vanliga. */
type VidBordet = { k: Kedja; bordId: string; vem: Webblasare; lyssnaren: Anslutning; windowId: string };

async function skicka({ vem, bordId }: Pick<VidBordet, 'vem' | 'bordId'>, op: string, falt: Falt): Promise<Kommandosvar> {
  const svar = await vem.fraga(op, falt, { bordId });
  assert.equal(svar.status, 200, `${op}: ${svar.text}`);
  return svar.json() as Kommandosvar;
}

async function sattSig(k: Kedja, vem: Webblasare, bordId: string): Promise<VidBordet> {
  const lyssnaren = vem.anslut({ bordId });
  await lyssnaren.ram(() => true);
  const { snapshot: { windowId } } = await skicka({ vem, bordId }, 'join', platsen(PLATS));
  return { k, bordId, vem, lyssnaren, windowId };
}

/** Som laggSko i kedja.ts, vid vilket bord som helst. */
async function laggSkon({ k, bordId }: VidBordet, kort: readonly string[]): Promise<void> {
  await transaktion(k.bas.admin, async (tx) => {
    const { rows: [bord] } = await tx.query<{ state: { game: { shoe: { cards: object[] } } } }>('SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [bordId]);
    const overst = kort.map((ett, nr) => ({ r: ett.slice(0, -1), s: ett.slice(-1), serial: 900 + nr }));
    bord!.state.game.shoe.cards.splice(-overst.length, overst.length, ...overst.toReversed());
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [bordId, JSON.stringify(bord!.state)]);
  });
}

type Hand = { chip: number; kort: readonly string[]; drag: 'stand' | 'double' };
type Mitt = { satsad?: () => Promise<void>; given?: () => Promise<void> };
/** En hel hand, från insatsen till nästa insatsfönster. satsad körs när insatsen är reserverad, given när den är dragen. */
async function spela(har: VidBordet, { chip, kort, drag }: Hand, mitt: Mitt = {}): Promise<{ insats: number; ater: number }> {
  const { k, lyssnaren } = har;
  const { windowId } = har;
  await skicka(har, 'bet', { windowId, seat: PLATS, field: 'main', chip });
  await mitt.satsad?.();
  await laggSkon(har, kort);
  const { result } = await skicka(har, 'ready', { windowId });
  assert.ok(result.op === 'ready' && result.started, 'rundan började inte');
  const { snapshot: { roundId, turnSeq, round, plan } } = await lyssnaren.ram(({ snapshot }) => snapshot.phase === 'round' && snapshot.roundId === result.roundId);
  await mitt.given?.();
  k.klocka.till(plan!.turnAt);
  const spelad = await skicka(har, 'act', { roundId, turnSeq, box: PLATS, handIndex: round!.active, action: drag });
  k.klocka.till(spelad.snapshot.plan!.endAt);
  const { snapshot: slut } = await lyssnaren.ram(({ snapshot }) => snapshot.phase === 'settled' && snapshot.roundId === roundId);
  har.windowId = (await skicka(har, 'next', { roundId })).snapshot.windowId;
  const { insats, ater } = slut.me.lastSettlement!;
  return { insats, ater };
}

// Dealern får 7 och 9 och drar 2: 18.
const VUNNEN: Hand = { chip: 1_000, kort: ['10♠', '7♣', '9♦', '9♥', '2♣'], drag: 'stand' };
/** Dubblar 11, får 13 och förlorar båda insatserna. */
const FORLORAD: Hand = { chip: 2_500, kort: ['6♠', '7♣', '5♦', '9♥', '2♠', '2♣'], drag: 'double' };
const LIKA: Hand = { chip: 500, kort: ['10♠', '7♣', '8♦', '9♥', '2♣'], drag: 'stand' };

// Läsningarna -----------------------------------------------------------------------------------------------------

type Tal = { rundor: number; insats: number; ater: number; netto: number };
type Bokford = Tal & { bolagId: string; valuta: string; aktiva: number };
const tal = ({ rundor, insats, ater, netto }: Ekonomirad): Tal => ({ rundor, insats, ater, netto });

/** Plånbokens egna rader per spelets bolag och valuta: avräkningarna, och spelarnas rörelser i de rundor som är avgjorda. */
async function bokfort({ bas }: Kedja): Promise<{ avrakningar: Bokford[]; rorelser: Bokford[] }> {
  const { rows: avrakningar } = await bas.admin.query<Bokford>(
    `SELECT game_operator_id AS "bolagId", currency AS valuta, count(DISTINCT player_id)::int AS aktiva, count(DISTINCT round_id)::int AS rundor,
       sum(staked_minor)::int AS insats, sum(returned_minor)::int AS ater, sum(staked_minor - returned_minor)::int AS netto
     FROM play.settlements GROUP BY 1, 2 ORDER BY 1`,
  );
  const { rows: rorelser } = await bas.admin.query<Bokford>(
    `SELECT b.operator_id AS "bolagId", l.currency AS valuta, count(DISTINCT l.player_id)::int AS aktiva, count(DISTINCT l.round_id)::int AS rundor,
       coalesce(-sum(l.amount_minor) FILTER (WHERE l.kind <> 'payout'), 0)::int AS insats,
       coalesce(sum(l.amount_minor) FILTER (WHERE l.kind = 'payout'), 0)::int AS ater, -sum(l.amount_minor)::int AS netto
     FROM play.ledger l JOIN play.tables b ON b.id = l.table_id
     WHERE EXISTS (SELECT FROM play.settlements s WHERE s.round_id = l.round_id) GROUP BY 1, 2 ORDER BY 1`,
  );
  return { avrakningar, rorelser };
}

type Last = Record<'a' | 'b', { egen: Rapport; chefens: Rapport; oversikten: Oversikt }>;
/** Det de tre sidorna läser, för båda bolagen, i en läsande transaktion som webben. */
async function lasaren(k: Kedja): Promise<() => Promise<Last>> {
  const [pool, chefen] = [k.bas.som('webb'), (await provaktor(k.bas, 'scout')).aktor];
  const bolagen = [
    ['a', 'bolag-a', 'SEK', (await provaktor(k.bas, 'aAdmin')).aktor], ['b', 'bolag-b', 'EUR', (await provaktor(k.bas, 'bLasare')).aktor],
  ] as const;
  return () => transaktion(pool, async (tx) => {
    const nu = new Date(k.klocka.nu());
    const ut: Partial<Last> = {};
    for (const [bolaget, slug, valuta, aktor] of bolagen) {
      const i: I = { val: { dagar: 7, valuta: null }, nu };
      const { bolag } = (await lasBolaget(tx, chefen, slug))!;
      ut[bolaget] = {
        egen: await lasEgenRapport(tx, aktor, slug, i),
        chefens: await lasBolagetsRapport(tx, chefen, bolag, i),
        oversikten: await lasOversikten(tx, chefen, { ...i, val: { dagar: 7, valuta } }),
      };
    }
    return ut as Last;
  }, { lage: 'las' });
}

test('spelade händer hos två bolag syns i bolagets rapport och chefens översikt som i plånboken', async (t) => {
  const k = await nyKedja(t);
  const las = await lasaren(k);
  const hosB = await sattSig(k, await k.webblasare('b1'), ID.bord.bOppet);
  assert.deepEqual(await spela(hosB, { ...VUNNEN, chip: 2_500 }), { insats: 2_500, ater: 5_000 });
  const hosA = await sattSig(k, await k.webblasare('a1'), ID.bord.oppet);
  const spelade = [await spela(hosA, VUNNEN), await spela(hosA, FORLORAD), await spela(hosA, LIKA)];
  assert.deepEqual(spelade, [{ insats: 1_000, ater: 2_000 }, { insats: 5_000, ater: 0 }, { insats: 500, ater: 500 }]);

  // Egen uträkning. Resultatet är bolagets: det spelaren förlorade.
  const A = { rundor: 3, insats: 6_500, ater: 2_500, netto: 4_000 };
  const B = { rundor: 1, insats: 2_500, ater: 5_000, netto: -2_500 };

  await t.test('insats, utbetalning, resultat, rundor och aktiva spelare är plånbokens', async () => {
    const vantat = [{ bolagId: ID.bolag.a, valuta: 'SEK', aktiva: 1, ...A }, { bolagId: ID.bolag.b, valuta: 'EUR', aktiva: 1, ...B }];
    const bocker = await bokfort(k);
    assert.deepEqual(bocker.avrakningar, vantat);
    assert.deepEqual(bocker.rorelser, vantat);

    const { a, b } = await las();
    const rader = [a, b].flatMap(({ oversikten }) => oversikten.bolagen.map(({ bolagId, valuta, aktiva, ...rad }) => ({ bolagId, valuta, aktiva, ...tal({ valuta, ...rad }) })));
    assert.deepEqual(rader, vantat, 'översikten har ett bolag per valuta');
    for (const [{ egen, oversikten }, vantad] of [[a, vantat[0]!], [b, vantat[1]!]] as const) {
      const { bolagId: _, aktiva, ...summan } = vantad;
      assert.deepEqual(egen.summa, summan);
      assert.deepEqual([oversikten.summa, oversikten.aktiva], [summan, aktiva]);
    }
  });

  await t.test('bolagets rapport, chefens rapport för bolaget och översiktens rad säger samma sak, och A:s har inget av B', async () => {
    const { a, b } = await las();
    for (const [{ egen, chefens, oversikten }, bolagId, namn, spelet, vantat] of [
      [a, ID.bolag.a, 'Bolag A', { spelId: ID.spel.oppet, namn: 'Spel A1' }, { valuta: 'SEK', ...A }],
      [b, ID.bolag.b, 'Bolag B', { spelId: ID.spel.bOppet, namn: 'Spel B1' }, { valuta: 'EUR', ...B }],
    ] as const) {
      const { valuta } = vantat;
      // Scouts del står bara hos chefen.
      assert.deepEqual([egen.scout, chefens.scout], [null, { rundor: 0, insats: 0, ater: 0 }], namn);
      assert.deepEqual({ ...egen, scout: null }, { ...chefens, scout: null }, namn);
      const rad = oversikten.bolagen.find((ett) => ett.bolagId === bolagId);
      assert.ok(rad, `${namn} saknas i översikten`);
      assert.deepEqual([rad.namn, tal(rad)], [namn, tal(egen.summa)]);
      assert.deepEqual([egen.valuta, egen.valutor, egen.fore], [valuta, [valuta], null], namn);
      assert.deepEqual(egen.spelen.map(({ spelId, namn: spelets, ...ett }) => [{ spelId, namn: spelets }, ett.valuta, tal(ett)]), [[spelet, valuta, tal(vantat)]]);
      // Alla händer spelades samma dag. De andra dagarna står kvar som tomma.
      const spelad = egen.perDag.filter(({ rundor }) => rundor > 0);
      assert.deepEqual(spelad, [{ dag: '2030-01-01', rundor: vantat.rundor, insats: vantat.insats, netto: vantat.netto }]);
      assert.equal(egen.perDag.length, 7);
    }
    assert.deepEqual(a.oversikten.valutor.toSorted(), ['EUR', 'SEK']);
    const text = JSON.stringify([a.egen, a.chefens]);
    for (const ord of ['EUR', 'Bolag B', 'Spel B1', ID.bolag.b, ID.spel.bOppet]) assert.ok(!text.includes(ord), `${ord} står i A:s rapport`);
  });

  await t.test('en hand som pågår ändrar inget tal, och är med en gång när den är avgjord', async () => {
    const [fore, bocker] = [await las(), await bokfort(k)];
    const oandrat = async (nar: string): Promise<void> => {
      assert.deepEqual(await las(), fore, nar);
      assert.deepEqual(await bokfort(k), bocker, nar);
    };
    /** Det som är reserverat, och det som är draget i en runda utan avräkning. */
    const ute = async (): Promise<[reserverat: number, draget: number]> => {
      const { rows: [rad] } = await k.bas.admin.query<{ reserverat: number; draget: number }>(
        `SELECT (SELECT coalesce(sum(amount_minor), 0)::int FROM play.wallet_reservations) AS reserverat,
           (SELECT coalesce(-sum(amount_minor), 0)::int FROM play.ledger l WHERE round_id IS NOT NULL
            AND NOT EXISTS (SELECT FROM play.settlements s WHERE s.round_id = l.round_id)) AS draget`,
      );
      return [rad!.reserverat, rad!.draget];
    };
    const hand = await spela(hosA, { ...VUNNEN, chip: 10_000, kort: ['10♠', '7♣', '7♦', '9♥', '2♣'] }, {
      async satsad() {
        assert.deepEqual(await ute(), [10_000, 0]);
        await oandrat('insatsen är reserverad');
      },
      async given() {
        assert.deepEqual(await ute(), [0, 10_000]);
        await oandrat('insatsen är dragen och korten givna');
      },
    });
    assert.deepEqual([hand, await ute()], [{ insats: 10_000, ater: 0 }, [0, 0]]);

    const { a, b } = await las();
    const vantat = { rundor: 4, insats: 16_500, ater: 2_500, netto: 14_000 };
    for (const [{ summa }, vad] of [[a.egen, 'bolagets'], [a.chefens, 'chefens'], [a.oversikten, 'översikten']] as const) assert.deepEqual(tal(summa), vantat, vad);
    assert.deepEqual(a.oversikten.bolagen.map(({ aktiva, ...rad }) => [aktiva, tal(rad)]), [[1, vantat]]);
    assert.deepEqual(b.egen, fore.b.egen, 'B:s rapport rörs inte av en hand hos A');
    const { avrakningar, rorelser } = await bokfort(k);
    assert.deepEqual([avrakningar[0], rorelser[0]].map((rad) => tal(rad!)), [vantat, vantat]);
  });
});
