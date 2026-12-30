// Händelserna hela vägen genom databasen: bordets steg, raden i utkorgen, mottagaren och presentationen som spelaren får.
// Mottagaren nås som i drift, genom bordskörningen: pumpa levererar och presentation läser. Leveransen skrivs om i steg 8,
// när utkorgen tas bort. Belopp är hela ören.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { type Bordskorning, skapaBordskorning } from '@scout/grund-spelbord';
import type { Klockslag, Utkorgslasning, Utkorgsrad } from '@scout/grund-spelbord/portar';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { reconnectPresentation } from '../kontrakt/ateranslutning.ts';
import { type Handelse, type Presentation, settlementLine } from '../kontrakt/handelser.ts';
import type { Valor } from '../kontrakt/lage.ts';
import { RORELSETIDER } from '../kontrakt/tider.ts';
import { oversattPresentation, skapaKoordinator } from '../spelbord/index.ts';
import type { Bordstillstand, Utkorgsinnehall } from '../spelbord/typer.ts';
import { bordMot, SPELARE } from './bordshjalp.ts';
import { lagret, laggSko, laggUtSpel, pglite, START } from './databashjalp.ts';

/** Plats 1 och plats 4. Korten delas från höger, så plats 4 får sitt kort först och är i tur först. */
const { ett, tva } = SPELARE;
/** Det dolda kortet är det sjätte i båda rundorna. Inget annat kort i rundan har samma valör och färg. */
const FORSTA: readonly Valor[] = ['A', '9', 'A', 'A', '2', '5', '10', 'K', '5', '3'];
const ANDRA: readonly Valor[] = ['10', '6', '6', '9', '5', '10', '10', '8'];

type Slag = readonly [Utkorgsinnehall['presentation']['kind'], string | null, string | null];
const innehallet = (rad: Utkorgsrad): Utkorgsinnehall => rad.payload as Utkorgsinnehall;
const slaget = (rad: Utkorgsrad): Slag => {
  const { kind, op, action } = innehallet(rad).presentation;
  return [kind, op, action];
};
const typer = (handelser: readonly Handelse[]): string[] => handelser.map((h) => h.type);
/** Korten i den ordning de visas, till exempel plats4#2 eller dolt#7. */
const ordning = (handelser: readonly Handelse[]): string[] => handelser.flatMap((h) => {
  if (h.type === 'reveal') return `vands#${h.shoeDraw}`;
  if (h.type !== 'deal') return [];
  return `${h.to === 'player' ? `plats${h.box}` : h.faceDown ? 'dolt' : 'dealern'}#${h.shoeDraw}`;
});
const utfallen = (handelser: readonly Handelse[]): (readonly [number, string])[] =>
  handelser.flatMap((h) => (h.type === 'settle' ? h.hands.map(({ box, outcome }) => [box, outcome] as const) : []));
/** Alla objekt inne i värdet. */
function* objekten(varde: unknown): Generator<Record<string, unknown>> {
  if (typeof varde !== 'object' || varde === null) return;
  if (!Array.isArray(varde)) yield varde as Record<string, unknown>;
  for (const del of Object.values(varde)) yield* objekten(del);
}

type Kvittens = readonly [ver: number, status: 'delivered' | 'superseded'];
type Visning = {
  korning: Bordskorning;
  /** Vad mottagaren svarade, rad för rad. */
  kvittenser: Kvittens[];
  larm: { kod: string; fel: unknown }[];
};

async function stall(t: TestContext) {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const { bordId } = spel;
  let lager = lagret(bas);
  let bord = bordMot(lager, { start: START, bordId });
  let korningar = 0;

  const b = {
    bas,
    bordId,
    get bord() {
      return bord;
    },
    /** Alla processer startar om: nya pooler, ett nytt lager och en ny koordinator mot samma databas. */
    startaOm(): void {
      lager = lagret(bas);
      bord = bordMot(lager, { start: bord.tid, bordId, fran: 1000, random: deterministicRandom('efter omstarten') });
    },
    vantar: (): Promise<readonly Utkorgsrad[]> => lager.outbox.pending(),
    /** Raderna som de ligger i databasen, i ordning. */
    async rader(): Promise<(Utkorgsrad & { status: string })[]> {
      const { rows } = await bas.admin.query<{ ver: number; body: string; status: string }>(
        'SELECT ver, body, status FROM play.presentation_outbox WHERE table_id = $1 ORDER BY ver', [bordId],
      );
      return rows.map(({ ver, body, status }) => ({ roomId: bordId, ver, status, ...(JSON.parse(body) as Omit<Utkorgsrad, 'roomId' | 'ver'>) }));
    },
    /** Mottagarens rad. xmin byts varje gång raden skrivs. */
    async mottaget(): Promise<{ xmin: string; ver: number; body: string } | null> {
      const { rows } = await bas.admin.query<{ xmin: string; ver: number; body: string }>(
        'SELECT xmin::text, ver, body FROM play.presentation_receiver WHERE table_id = $1', [bordId],
      );
      return rows[0] ?? null;
    },

    /** En egen process som levererar. utkorg byter ut delar av lagrets utkorg, och pool är den som mottagaren skriver på. */
    async visning({ utkorg = {}, pool = bas.som('spelserver') }: { utkorg?: Partial<Utkorgslasning>; pool?: Databaspool } = {}): Promise<Visning> {
      const kvittenser: Kvittens[] = [];
      const larm: Visning['larm'] = [];
      const outbox = { ...lager.outbox, ...utkorg };
      const korning = skapaBordskorning(
        {
          pool, klocka: { nu: () => bord.tid }, slump: deterministicRandom(`körning ${++korningar}`), behorig: async () => true,
          skapaKoordinator, oversatt: oversattPresentation, harLyssnare: () => false, vidFel: ({ kod, fel }) => void larm.push({ kod, fel }),
        },
        {
          store: {
            ...lager,
            outbox: {
              ...outbox,
              async ack(rad, status) {
                await outbox.ack(rad, status);
                kvittenser.push([rad.ver, status]);
              },
            },
          },
          setTimer: () => 0, clearTimer: () => {},
        },
      );
      t.after(() => korning.stoppa());
      await korning.starta();
      return { korning, kvittenser, larm };
    },
    /** Levererar det som väntar till en ny process. Raderna ska vara just de här, och alla nyare än den senast mottagna. */
    async leverera(...vantat: readonly Slag[]): Promise<{ rader: readonly Utkorgsrad[]; nu: Presentation }> {
      const rader = await b.vantar();
      assert.deepEqual(rader.map(slaget), vantat);
      const senast = (await b.mottaget())?.ver ?? 0;
      assert.ok(rader.every(({ ver }) => ver > senast), 'varje ny rad är nyare än den senast mottagna');
      const { korning, kvittenser, larm } = await b.visning();
      await korning.pumpa();
      assert.deepEqual([larm, kvittenser], [[], rader.map(({ ver }) => [ver, 'delivered'])]);
      assert.deepEqual(await b.vantar(), []);
      const nu = (await korning.presentation(bordId)) as Presentation;
      assert.deepEqual(nu, oversattPresentation(rader.at(-1)!));
      assert.equal((await b.mottaget())!.ver, rader.at(-1)!.ver);
      return { rader, nu };
    },
    /** Kör det som är i tur, och bara det. */
    async klockan(...vantat: readonly Klockslag[]): Promise<void> {
      const iTur = await bord.koordinator.dueTicks(bord.tid, {
        onRoomError: (_, fel) => {
          throw fel;
        },
      });
      assert.deepEqual(iTur.map(({ kind }) => kind), vantat);
      for (const handelse of iTur) assert.equal((await bord.koordinator.tick(handelse)).outcome, 'applied');
    },
    /**
     * Numren på rundans rader som röjer det dolda kortet, lästa som text och som värden ur databasen. Facit är bordets eget
     * tillstånd. En rad med skons ordning, slumpen eller beviset fäller provet alltid.
     */
    async rojerKortet(): Promise<number[]> {
      const { rows } = await bas.admin.query<{ state: Bordstillstand }>('SELECT state FROM play.tables WHERE id = $1', [bordId]);
      const { roundId, round } = rows[0]!.state.game;
      const { r, s, serial, shoeDraw } = round!.holeCard!;
      const rader = (await b.rader()).filter((rad) => innehallet(rad).roundId === roundId);
      assert.ok(rader.length > 0 && serial !== undefined && shoeDraw !== undefined);
      return rader.filter((rad) => {
        for (const del of objekten(rad)) {
          for (const falt of ['holeCard', 'nonce', 'samples', 'proof', 'rng', 'seed']) assert.ok(!(falt in del), `rad ${rad.ver}: ${falt}`);
          if ('commitment' in del) assert.ok(!('cards' in del), `rad ${rad.ver}: skons ordning`);
        }
        const text = JSON.stringify(rad);
        return text.includes(`"serial":${serial}`) || text.includes(`"r":"${r}","s":"${s}"`) || [...objekten(rad)].some(
          (del) => (del.shoeDraw ?? del.position) === shoeDraw && (del.r !== undefined || (del.card ?? 'hidden until settlement') !== 'hidden until settlement'),
        );
      }).map(({ ver }) => ver);
    },

    async anslut(): Promise<void> {
      await bord.anslut(ett, [1]);
      await bord.anslut(tva, [4]);
    },
    /** Svarar om rundan började. */
    klar: async (vem: string): Promise<boolean> => ((await bord.klar(vem)).result as { started: boolean }).started,
    /** Insatserna och skon. Den ena är klar, och rundan väntar på den andra. */
    async satta(kort: readonly Valor[]): Promise<void> {
      await bord.satsa(ett, 1, 1000);
      await bord.satsa(tva, 4, 1000);
      await laggSko(bas, bordId, kort);
      assert.equal(await b.klar(ett), false, 'den andra vid bordet är inte klar');
    },
    /** Första rundan: given, med dealerns ess uppe. */
    async giv(): Promise<void> {
      await b.satta(FORSTA);
      assert.equal(await b.klar(tva), true);
    },
    /** Försäkringen, delningen, ett kort och det sista stopp. */
    async spelaForsta(): Promise<void> {
      await b.anslut();
      await b.giv();
      await bord.forsakra(ett, true);
      await bord.forsakra(tva, false);
      await bord.gor(tva, 'split');
      await bord.gor(ett, 'hit');
      await bord.gor(ett, 'stand');
    },
    /** Avräkningen när allt har visats, och nästa fönster. */
    async nastaFonster(vem: string): Promise<void> {
      bord.tidigast((await bord.lage()).plan!.endAt);
      await b.klockan('round.settle');
      await bord.nasta(vem);
    },
    /** Hela första rundan är visad, och den andra är given när fönstrets tid tog slut: plats 4 blev aldrig klar. */
    async andraRundan(): Promise<void> {
      await b.spelaForsta();
      await b.nastaFonster(ett);
      const forsta = await b.vantar();
      await b.leverera(...forsta.map(slaget));
      await b.satta(ANDRA);
      bord.tidigast((await bord.lage()).deadline);
      await b.klockan('window.close');
    },
  };
  return b;
}

test('två spelare får en given: raden bär inget dolt kort, och mottagaren tar emot den', async (t) => {
  const b = await stall(t);
  const { bord, bordId } = b;
  const { korning } = await b.visning();
  await b.anslut();
  assert.deepEqual(await b.rader(), [], 'att sätta sig ger ingen rad');
  assert.equal(await korning.presentation(bordId), null);
  assert.deepEqual(reconnectPresentation(await bord.lage(), null), { apply: false, reason: 'none' });

  await b.giv();
  const lage = await bord.lage();
  assert.equal(lage.round!.phase, 'insurance');
  assert.equal(lage.plan!.endAt - lage.plan!.startAt, RORELSETIDER.leadMs + 6 * RORELSETIDER.cardMs, 'versionens ledtid och sex kort');

  const [rad, ...fler] = await b.vantar();
  assert.deepEqual([slaget(rad!), fler], [['plan', 'start', null], []]);
  const { before, after } = innehallet(rad!).presentation;
  assert.deepEqual([before!.round, after!.round!.dealer.map(({ r }) => r)], [null, ['A']], 'det dolda kortet står inte i vyn');
  assert.deepEqual(await b.rojerKortet(), []);
  // Raden är sparad men inte levererad: den som återansluter får vänta på den.
  assert.deepEqual(reconnectPresentation(lage, null), { apply: false, reason: 'stale_presentation' });

  const { nu } = await b.leverera(['plan', 'start', null]);
  assert.ok(!(await b.mottaget())!.body.includes('"r":"5","s":"♦"'), 'inte heller mottagarens rad bär kortet');
  assert.deepEqual(typer(nu.events), [...Array<string>(6).fill('deal'), 'insurance']);
  assert.deepEqual(ordning(nu.events), ['plats4#2', 'plats1#3', 'dealern#4', 'plats4#5', 'plats1#6', 'dolt#7']);
  const svar = reconnectPresentation(await bord.lage(), nu);
  assert.ok(svar.apply);
  assert.deepEqual([svar.presentation.ver, svar.presentation.endAt], [lage.presentationVer, lage.plan!.endAt]);
});

test('försäkring, delning, kort och stopp: det dolda kortet vänds efter det sista draget och före dealerns extrakort', async (t) => {
  const b = await stall(t);
  const { bord } = b;
  await b.anslut();
  await b.giv();
  await b.leverera(['plan', 'start', null]);
  await bord.forsakra(ett, true);
  assert.deepEqual(await b.vantar(), [], 'det första svaret på försäkringen visar inget');
  await bord.forsakra(tva, false);
  const forsakrat = (await b.leverera(['plan', 'insurance', null])).nu.events;
  assert.deepEqual(forsakrat.map((h) => (h.type === 'insurance' ? [h.steg, h.box, h.insats, h.ater] : h.type === 'turn' ? ['tur', h.box] : [h.type])), [
    ['svar', 1, 500, null], ['svar', 4, null, null], ['peek'], ['avgjord', 1, 500, 0], ['tur', 4],
  ]);

  await bord.gor(tva, 'split'); // två ess får en tia och en kung: 21 på båda, och turen går till plats 1
  await bord.gor(ett, 'hit'); // 9 och 2 får en femma: 16
  assert.deepEqual(await b.rojerKortet(), [], 'ingen rad före vändningen bär kortet');
  await bord.gor(ett, 'stand'); // dealern vänder femman och drar en trea: 19
  const { rader, nu } = await b.leverera(['plan', 'act', 'split'], ['plan', 'act', 'hit'], ['plan', 'act', 'stand']);
  const [delning, kort, stopp] = rader.map((rad) => innehallet(rad).presentation);
  assert.deepEqual(await b.rojerKortet(), [rader[2]!.ver], 'först raden med vändningen visar kortet');
  assert.deepEqual([stopp!.before!.round!.dealer.length, stopp!.after!.round!.dealer.length], [1, 3]);
  assert.deepEqual(delning!.after!.round!.hands.filter(({ box }) => box === 4).map((h) => [h.cards.length, h.splitFrom]), [[2, 4], [2, 4]]);
  assert.equal(kort!.after!.round!.phase, 'decisions');
  assert.deepEqual(ordning(nu.events), ['vands#7', 'dealern#11']);
  assert.deepEqual(utfallen(nu.events), [[1, 'lose'], [4, 'win'], [4, 'win']], '21 efter en delning är en vinst, aldrig blackjack');
  assert.equal(settlementLine(stopp!.after!.round), 'win');
});

test('mottagaren tar en högre version, skriver inte om samma och går aldrig till en lägre', async (t) => {
  const b = await stall(t);
  await b.spelaForsta();
  const rader = await b.vantar();
  assert.deepEqual(rader.map(({ ver }) => ver), [1, 2, 3, 4, 5]);
  const skicka = async (...skickade: readonly Utkorgsrad[]): Promise<Visning> => {
    // Svarar deliveredVer noll når också en gammal rad fram till mottagaren.
    const visning = await b.visning({ utkorg: { pending: async () => skickade, deliveredVer: async () => 0 } });
    await visning.korning.pumpa();
    return visning;
  };
  // Raderna i fel ordning, som när två processer levererar om varandra.
  const { korning, kvittenser, larm } = await skicka(...[2, 1, 5, 3, 4].map((ver) => rader[ver - 1]!));
  assert.deepEqual(kvittenser, [[2, 'delivered'], [1, 'superseded'], [5, 'delivered'], [3, 'superseded'], [4, 'superseded']]);
  assert.deepEqual(larm, []);
  assert.deepEqual((await b.rader()).map(({ status }) => status), ['superseded', 'delivered', 'superseded', 'superseded', 'delivered']);
  assert.deepEqual(await korning.presentation(b.bordId), oversattPresentation(rader[4]!));

  const fore = await b.mottaget();
  assert.equal(fore!.ver, 5);
  assert.deepEqual((await skicka(rader[4]!)).kvittenser, [[5, 'delivered']], 'samma rad en gång till är mottagen');
  assert.deepEqual((await skicka(...rader.slice(0, 4))).kvittenser, [1, 2, 3, 4].map((ver) => [ver, 'superseded']));
  // Samma version med ett annat innehåll är ett fel och kvitteras aldrig.
  const forfalskad = await skicka({ ...rader[4]!, talkId: 'förfalskad' });
  assert.deepEqual([forfalskad.kvittenser, forfalskad.larm.map(({ kod }) => kod)], [[], ['shared_table_outbox_failed']]);
  assert.match(String(forfalskad.larm[0]!.fel), /presentation_version_conflict/);
  assert.deepEqual(await b.mottaget(), fore, 'raden är aldrig skriven igen');
});

test('avräkningen har sin rad före nästa fönster, och ett äldre läge visas aldrig över ett nyare', async (t) => {
  const b = await stall(t);
  const { bord, bordId } = b;
  await b.spelaForsta();
  const spelad = await bord.lage();
  const gammal = (await b.leverera(...(await b.vantar()).map(slaget))).nu;
  bord.tidigast(spelad.plan!.endAt);
  await b.klockan('round.settle');
  const avraknad = await bord.lage();
  assert.deepEqual([avraknad.phase, avraknad.plan, avraknad.actionDeadline], ['settled', spelad.plan, spelad.actionDeadline]);
  // 1 000 och försäkringen på 500 är borta. Två delade händer på 1 000 var är vunna.
  assert.deepEqual([avraknad.me.available, (await bord.lage(tva)).me.available], [98_500, 102_000]);

  await bord.nasta(ett);
  const oppnat = await bord.lage();
  const [collect, fonster] = await b.vantar();
  assert.deepEqual([collect!.talkId, fonster!.talkId], [`${spelad.roundId}:collect`, `${oppnat.windowId}:window`]);
  assert.equal(innehallet(collect!).presentation.after!.round, null);
  assert.deepEqual(oversattPresentation(collect!)!.events, []);
  assert.deepEqual(reconnectPresentation(oppnat, gammal), { apply: false, reason: 'stale_presentation' });

  const { nu } = await b.leverera(['collect', 'collect', null], ['window', null, null]);
  assert.deepEqual([nu.kind, nu.windowId, nu.events], ['window', oppnat.windowId, [{ type: 'idle' }]]);
  const { presentationVer } = oppnat;
  assert.deepEqual(reconnectPresentation(oppnat, nu), { apply: true, presentation: nu });
  assert.equal(nu.ver, presentationVer);
  assert.deepEqual(reconnectPresentation(oppnat, nu, { appliedVer: presentationVer }), { apply: false, reason: 'already_applied' });
  assert.deepEqual(reconnectPresentation({ roomId: bordId, presentationVer: presentationVer + 1 }, nu), { apply: false, reason: 'stale_presentation' });
});

test('en krasch före commit och en förlorad kvittens lämnar raden i utkorgen, och den tas emot en enda gång', async (t) => {
  const b = await stall(t);
  await b.andraRundan();
  const [rad, ...fler] = await b.vantar();
  assert.deepEqual([slaget(rad!), fler], [['plan', 'start', null], []]);
  assert.deepEqual(await b.rojerKortet(), []);
  const fore = await b.mottaget();
  assert.ok(fore!.ver < rad!.ver);

  // Mottagarens transaktion når aldrig commit: databasen rullar tillbaka den.
  const pool = b.bas.som('spelserver');
  let avbrutna = 0;
  const krasch = await b.visning({ pool: {
    ...pool,
    async connect() {
      const klient = await pool.connect();
      return {
        query: (sql, varden) => {
          if (sql !== 'COMMIT') return klient.query(sql, varden);
          avbrutna++;
          return klient.query('ROLLBACK');
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  } });
  await krasch.korning.pumpa();
  assert.deepEqual([avbrutna, krasch.kvittenser, krasch.larm.map(({ kod }) => kod)], [1, [], ['shared_table_outbox_failed']]);
  assert.deepEqual(await b.mottaget(), fore);
  assert.deepEqual(await b.vantar(), [rad]);

  // Mottagaren har sparat, men processen dör innan utkorgen får veta det.
  const dod = await b.visning({ utkorg: { ack: async () => {
    throw new Error('processen dog före kvittensen');
  } } });
  await dod.korning.pumpa();
  assert.deepEqual([dod.kvittenser, dod.larm.map(({ fel }) => String(fel))], [[], ['Error: processen dog före kvittensen']]);
  const mottaget = await b.mottaget();
  assert.equal(mottaget!.ver, rad!.ver);

  b.startaOm();
  assert.deepEqual(await b.vantar(), [rad], 'samma rad väntar efter omstarten');
  const { korning, kvittenser, larm } = await b.visning();
  await korning.pumpa();
  assert.deepEqual([kvittenser, larm], [[[rad!.ver, 'delivered']], []]);
  assert.deepEqual(await b.mottaget(), mottaget, 'mottagaren skrev inte raden en gång till');
  await korning.pumpa();
  assert.equal(kvittenser.length, 1);
  assert.deepEqual(await b.vantar(), []);
  const nu = (await korning.presentation(b.bordId)) as Presentation;
  assert.deepEqual(nu, oversattPresentation(rad!));
  assert.deepEqual(ordning(nu.events), ['plats4#12', 'plats1#13', 'dealern#14', 'plats4#15', 'plats1#16', 'dolt#17']);
});

test('en hand som når 21 visas före vändningen och dealerns drag, och varje rad har sin egen version', async (t) => {
  const b = await stall(t);
  const { bord } = b;
  await b.andraRundan();
  await b.leverera(['plan', 'start', null]);
  await bord.gor(tva, 'stand'); // 19
  assert.deepEqual(await b.rojerKortet(), []);
  await bord.gor(ett, 'hit'); // 11 får en tia: 21. Dealern vänder en tia och drar en åtta: 24
  const { rader, nu } = await b.leverera(['plan', 'act', 'stand'], ['plan', 'act', 'hit']);
  assert.deepEqual(await b.rojerKortet(), [rader[1]!.ver]);
  assert.deepEqual(ordning(nu.events), ['plats1#18', 'vands#17', 'dealern#19']);
  assert.deepEqual(utfallen(nu.events), [[1, 'win'], [4, 'win']]);
  assert.equal(settlementLine(innehallet(rader[1]!).presentation.after!.round), 'dealerbust');

  await b.nastaFonster(tva);
  await b.leverera(['collect', 'collect', null], ['window', null, null]);
  const alla = await b.rader();
  assert.deepEqual(alla.map(({ ver, status }) => [ver, status]), alla.map((_, nr) => [nr + 1, 'delivered']));
  assert.equal((await b.mottaget())!.ver, alla.length);
  assert.deepEqual([(await bord.lage(ett)).me.available, (await bord.lage(tva)).me.available], [99_500, 103_000]);
});
