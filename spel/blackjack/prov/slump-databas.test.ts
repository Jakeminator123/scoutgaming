// Slumpen kastar mot databasen (N28 och S3): vid starten av en runda, vid ett drag och vid skobytet, i ett kommando och i
// klockan. Varje anrop till slumpen får kasta en gång, också det sista, som kommer efter att insatsen är dragen. Felet når
// anroparen som det är, ingen drar om i tysthet, och varje tabell under play är som före. Samma kommando eller händelse går
// sedan igenom exakt en gång. Belopp är hela ören.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Klockhandelse, Klockslag } from '@scout/grund-spelbord/portar';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Bordskommando } from '../kontrakt/kommandon.ts';
import { bordMot, kommandoId, SPELARE } from './bordshjalp.ts';
import { allt, lagret, laggSko, laggUtSpel, pglite, START } from './databashjalp.ts';

const { ett, tva } = SPELARE;
const DELAR = ['rng', 'nonce', 'uuid'] as const;
type Del = (typeof DELAR)[number];
/** Hur många gånger ett steg ska nå var och en av portens tre funktioner. */
type Anrop = Readonly<Record<Del, number>>;
const INGA: Anrop = { rng: 0, nonce: 0, uuid: 0 };
/** Rundans id före insatsen, och planens id sist, när insatsen är dragen och rundan står i sin tabell. */
const EN_START: Anrop = { ...INGA, uuid: 2 };
/** Korten ligger redan i skon. Ett drag når bara planens id, också det efter att pengarna är dragna. */
const ETT_DRAG: Anrop = { ...INGA, uuid: 1 };
/** Den nya skons ordning, id och engångstal, och sedan som en vanlig start. */
const ETT_SKOBYTE: Anrop = { rng: 1, nonce: 1, uuid: 3 };
/** Den första som sätter sig öppnar bordet: skons ordning, id och engångstal, och fönstrets id. */
const DEN_FORSTA_SKON: Anrop = { rng: 1, nonce: 1, uuid: 2 };

/** En hel slump som räknar sina anrop och kastar vid det som provet väljer. Ett tyst omförsök hade gått igenom, och synts. */
function braklig() {
  const hel = deterministicRandom('bräcklig');
  let anrop: Record<Del, number> = { ...INGA };
  let brott: { del: Del; nr: number; fel: Error } | null = null;
  const na = (del: Del): void => {
    anrop[del]++;
    if (brott?.del === del && brott.nr === anrop[del]) throw brott.fel;
  };
  const port: RandomPort = {
    allowDeterministic: true,
    rng: (val) => (na('rng'), hel.rng(val)),
    nonce: () => (na('nonce'), hel.nonce()),
    uuid: () => (na('uuid'), hel.uuid()),
  };
  return {
    port,
    anrop: (): Anrop => ({ ...anrop }),
    /** Räknar från noll. Utan brott håller slumpen. */
    borja(nytt: typeof brott = null): void {
      anrop = { ...INGA };
      brott = nytt;
    },
  };
}

async function stall(t: TestContext) {
  const bas = await pglite(t);
  const { bordId } = await laggUtSpel(bas);
  const slump = braklig();
  const bord = bordMot(lagret(bas), { start: START, bordId, random: slump.port });
  let nummer = 90_000;

  /** Låter vart och ett av de väntade anropen kasta, ett i taget, och kör sedan samma sak med en hel slump. */
  async function medBrott<T>(vantat: Anrop, kor: () => Promise<T>): Promise<T> {
    const fore = await allt(bas);
    for (const del of DELAR) {
      for (let nr = 1; nr <= vantat[del]; nr++) {
        const fel = new Error(`${del} ${nr} kastar`);
        slump.borja({ del, nr, fel });
        await assert.rejects(kor(), (kastat) => {
          assert.equal(kastat, fel);
          return true;
        });
        assert.equal(slump.anrop()[del], nr, `${fel.message}: ingen drar om`);
        assert.deepEqual(await allt(bas), fore, `${fel.message}: inget är sparat`);
      }
    }
    slump.borja();
    const svar = await kor();
    assert.deepEqual(slump.anrop(), vantat, 'varje anrop till slumpen har fått kasta');
    return svar;
  }
  /** Samma sak en gång till, när den är gjord: svaret finns, inget dras ur slumpen och inget skrivs. */
  async function enGang<T>(kor: () => Promise<T>): Promise<T> {
    const efter = await allt(bas);
    slump.borja();
    const igen = await kor();
    assert.deepEqual(slump.anrop(), INGA);
    assert.deepEqual(await allt(bas), efter, 'andra gången skriver inget');
    return igen;
  }

  const h = {
    bas,
    bord,
    bordId,
    async kommandot(vantat: Anrop, vem: string, op: Bordskommando['op'], falt: Record<string, unknown>): Promise<void> {
      const commandId = kommandoId(++nummer);
      const kor = () => bord.skicka(vem, op, falt, { commandId });
      const forsta = await medBrott(vantat, kor);
      assert.equal(forsta.replay, false);
      const igen = await enGang(kor);
      assert.deepEqual([igen.replay, igen.result], [true, forsta.result]);
    },
    async handelsen(vantat: Anrop, kind: Klockslag): Promise<void> {
      const iTur = async (): Promise<Klockhandelse> => {
        const lista = await bord.koordinator.dueTicks(bord.tid, {});
        assert.deepEqual(lista.map((en) => en.kind), [kind]);
        return lista[0]!;
      };
      const handelse = await iTur();
      const forsta = await medBrott(vantat, async () => {
        assert.deepEqual(await iTur(), handelse, 'samma händelse är i tur igen');
        return bord.koordinator.tick(handelse);
      });
      assert.equal(forsta.outcome, 'applied');
      assert.deepEqual(await enGang(() => bord.koordinator.tick(handelse)), { ...forsta, replay: true });
      assert.ok((await bord.koordinator.dueTicks(bord.tid, {})).every(({ tickId }) => tickId !== handelse.tickId));
    },

    /** Båda har satsat: 1 000 och 2 500 ören. Ingen är klar. */
    async satsat(): Promise<void> {
      await bord.anslut(ett, [0]);
      await bord.anslut(tva, [1]);
      await bord.satsa(ett, 0, 1000);
      await bord.satsa(tva, 1, 2500);
    },
    /** Rundans rörelser i ledgern, i den ordning de skrevs. */
    async rorelser(): Promise<readonly unknown[]> {
      const { rows } = await bas.admin.query('SELECT player_id, kind, amount_minor FROM play.ledger WHERE round_id IS NOT NULL ORDER BY id');
      return rows.map(({ player_id, kind, amount_minor }) => [player_id, kind, amount_minor]);
    },
    /** Hur många rader av varje slag som kedjan har, och korten i det senaste steget. */
    async kedjan(): Promise<{ antal: Record<string, number>; dragna: number }> {
      const { rows } = await bas.admin.query<{ type: string; payload: string }>('SELECT type, payload FROM play.table_audit ORDER BY seq');
      const antal: Record<string, number> = {};
      for (const { type } of rows) antal[type] = (antal[type] ?? 0) + 1;
      const steg = rows.findLast(({ type }) => type.startsWith('engine.'));
      return { antal, dragna: steg ? (JSON.parse(steg.payload) as { draws: unknown[] }).draws.length : 0 };
    },
    /** Rundan spelas klart, och båda får sin enda avräkning. */
    async tillSlutet(vilka: readonly string[]): Promise<void> {
      assert.equal((await bord.spelaKlart()).phase, 'settled');
      const { rows } = await bas.admin.query<{ player_id: string }>('SELECT player_id FROM play.settlements ORDER BY player_id');
      assert.deepEqual(rows.map(({ player_id }) => player_id), vilka);
    },
  };
  return h;
}
type Stall = Awaited<ReturnType<typeof stall>>;

/** Rundan startar när den sista blir klar, eller när fönstrets tid är slut. */
const STARTER: Readonly<Record<string, (h: Stall, vantat: Anrop) => Promise<void>>> = {
  async kommandot({ bord, kommandot }, vantat) {
    await bord.klar(ett);
    await kommandot(vantat, tva, 'ready', { windowId: (await bord.lage()).windowId });
  },
  async klockan({ bord, handelsen }, vantat) {
    bord.tidigast((await bord.lage()).deadline);
    await handelsen(vantat, 'window.close');
  },
};
const INSATSERNA = [[ett, 'stake', -1000], [tva, 'stake', -2500]];

for (const [vad, starta] of Object.entries(STARTER)) {
  test(`${vad} startar rundan: kastar slumpen dras inga insatser, och sedan dras de en gång`, async (t) => {
    const h = await stall(t);
    const { bas, bord } = h;
    // Bordets första sko är också slump, och den öppnas av den som sätter sig först.
    await h.kommandot(DEN_FORSTA_SKON, ett, 'join', { memberGen: 0, seats: [0], seatGens: { 0: 0 } });
    await h.satsat();
    await starta(h, EN_START);

    assert.deepEqual(await h.rorelser(), INSATSERNA);
    const { rounds, shoes, wallet_reservations: reservationer } = await allt(bas);
    assert.deepEqual([rounds?.length, shoes?.length, reservationer?.length], [1, 1, 0]);
    const { antal } = await h.kedjan();
    assert.deepEqual([antal['shoe.opened'], antal['round.started'], antal['engine.start']], [1, 1, 1]);
    assert.deepEqual([(await bord.lage()).me.available, (await bord.lage(tva)).me.available], [99_000, 97_500]);
    await h.tillSlutet([ett, tva]);
  });

  test(`${vad} byter sko: kastar slumpen är den gamla skon orörd, och sedan byts den en gång`, async (t) => {
    const h = await stall(t);
    const { bas, bordId } = h;
    await h.satsat();
    const skor = async () =>
      (await bas.admin.query<{ id: string; oppen: boolean }>('SELECT id, closed_at IS NULL AS oppen FROM play.shoes ORDER BY closed_at NULLS LAST')).rows;
    const [gammal] = await skor();
    // Som om skärkortet redan har nåtts. Skobeviset för den skon faller, och det provas i bord-databas och skobevis-databas.
    const { rowCount } = await bas.admin.query(
      `UPDATE play.tables SET state = replace(state::text, '"cutReached":false', '"cutReached":true')::json WHERE id = $1`, [bordId],
    );
    assert.equal(rowCount, 1);
    await starta(h, ETT_SKOBYTE);

    const efter = await skor();
    assert.deepEqual(efter.map(({ oppen }) => oppen), [false, true]);
    assert.equal(efter[0]!.id, gammal!.id);
    const { rows: rundor } = await bas.admin.query('SELECT shoe_id FROM play.rounds');
    assert.deepEqual(rundor, [{ shoe_id: efter[1]!.id }], 'den enda rundan spelas ur den nya skon');
    const { antal } = await h.kedjan();
    assert.deepEqual([antal['shoe.opened'], antal['shoe.closed'], antal['round.started']], [2, 1, 1]);
    assert.deepEqual(await h.rorelser(), INSATSERNA);
    await h.tillSlutet([ett, tva]);
  });
}

test('kommandot drar ett kort: kastar slumpen är dubblingen inte dragen, och sedan dras den en gång', async (t) => {
  const h = await stall(t);
  const { bas, bord, bordId } = h;
  await bord.anslut(ett, [0]);
  await bord.satsa(ett, 0, 1000);
  // 11 mot dealerns 17, och en tia på dubblingen.
  await laggSko(bas, bordId, ['5', '10', '6', '7', '10']);
  await bord.klar(ett);
  const { plan, roundId, turnSeq } = await bord.lage();
  bord.tidigast(plan!.turnAt);
  await h.kommandot(ETT_DRAG, ett, 'act', { roundId, turnSeq, box: 0, handIndex: 0, action: 'double' });

  assert.equal((await h.kedjan()).dragna, 1);
  assert.deepEqual(await h.rorelser(), [[ett, 'stake', -1000], [ett, 'double', -1000]]);
  await h.tillSlutet([ett]);
  assert.equal((await bord.lage()).me.available, 102_000);
});

test('klockan drar korten: kastar slumpen är försäkringen inte dragen och handen kvar i tur, och sedan går allt en gång', async (t) => {
  const h = await stall(t);
  const { bas, bord, bordId } = h;
  await h.satsat();
  // 19 och 18 mot dealerns ess och femma. Dealern drar en tia och en trea till 19.
  await laggSko(bas, bordId, ['10', '10', 'A', '9', '8', '5', '10', '3']);
  await bord.klar(ett);
  await bord.klar(tva);
  await bord.forsakra(ett, true);
  // Den andra svarar inte. Klockan drar den första spelarens försäkring.
  bord.tidigast((await bord.lage()).actionDeadline);
  await h.handelsen(ETT_DRAG, 'insurance.timeout');
  assert.deepEqual(await h.rorelser(), [...INSATSERNA, [ett, 'insurance', -500]]);
  // Ingen spelar sin hand. Efter den sista drar dealern.
  for (const dragna of [0, 2]) {
    bord.tidigast((await bord.lage()).actionDeadline);
    await h.handelsen(ETT_DRAG, 'turn.autostand');
    assert.equal((await h.kedjan()).dragna, dragna);
  }
  await h.tillSlutet([ett, tva]);
  // Den första förlorar insatsen och försäkringen, den andra får tillbaka sin.
  assert.deepEqual([(await bord.lage()).me.available, (await bord.lage(tva)).me.available], [98_500, 100_000]);
});
