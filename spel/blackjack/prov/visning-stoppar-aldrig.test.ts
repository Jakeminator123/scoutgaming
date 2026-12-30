// Visningen stoppar aldrig ett utfall. Den gamla koden räknade ut händelserna inne i rundans transaktion, och ett fel
// där rullade tillbaka korten och pengarna. Nu sparar koordinatorn bara vyerna, och händelserna räknas efteråt.
//
// Kroken nedan byter kontrakt/handelser.ts mot en som går att slå sönder. Den gäller hela processen, också
// koordinatorn: anropar den en händelseräkning blir varje prov här rött. Därför hämtas allt som når filen med import().
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Utkorgsrad } from '@scout/grund-spelbord/portar';
import type { Presentation } from '../kontrakt/handelser.ts';
import type { Kort } from '../kontrakt/lage.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import type { Bordsval, Provbord } from './bordshjalp.ts';
import { skapaVisningsgrind } from './visningsgrind.ts';

/** trasig: händelseräkningen kastar. anrop räknar alla anrop, också de som lyckas. */
const visningen = { trasig: false, anrop: 0 };
(globalThis as Record<string, unknown>).provetsVisning = visningen;
const HANDELSER = new URL('../kontrakt/handelser.ts', import.meta.url).href;
const BRUTEN = `import * as riktig from '${HANDELSER}?riktig';
const vakta = (gor) => (...arg) => {
  globalThis.provetsVisning.anrop++;
  if (globalThis.provetsVisning.trasig) throw new Error('visningen är trasig');
  return gor(...arg);
};
export const presentationEvents = vakta(riktig.presentationEvents);
export const settlementLine = vakta(riktig.settlementLine);
`;
registerHooks({
  load: (adress, sammanhang, nasta) =>
    adress === HANDELSER ? { format: 'module', source: BRUTEN, shortCircuit: true } : nasta(adress, sammanhang),
});
const { BORD, nyttBord, SPELARE } = await import('./bordshjalp.ts');
const { oversattPresentation } = await import('../spelbord/oversattare.ts');
const { presentationEvents } = await import('../kontrakt/handelser.ts');
const { reconnectPresentation } = await import('../kontrakt/ateranslutning.ts');

async function medTrasigVisning<T>(gor: () => Promise<T>): Promise<T> {
  const fore = visningen.anrop;
  visningen.trasig = true;
  try {
    const svar = await gor();
    assert.equal(visningen.anrop, fore, 'rundan anropade händelseräkningen');
    return svar;
  } finally {
    visningen.trasig = false;
  }
}

test('kroken når händelseräkningen: utan den hade proven här inte provat något', () => {
  const fore = visningen.anrop;
  assert.deepEqual(presentationEvents(null, null, 'collect'), [{ type: 'idle' }]);
  visningen.trasig = true;
  try {
    assert.throws(() => presentationEvents(null, null, 'collect'), /visningen är trasig/);
  } finally {
    visningen.trasig = false;
  }
  assert.equal(visningen.anrop, fore + 2);
});

// De fyra som är vända --------------------------------------------------------------------------------------------

const antal = (bord: Provbord, slag: string): number => bord.kontroll.ledger().filter((rad) => rad.slag === slag).length;
/** Korten som steget drog, enligt kedjans rad. */
const dragna = (bord: Provbord, typ: string): number => {
  const rad = bord.kontroll.audit().findLast((r) => r.type === typ)!;
  return (JSON.parse(rad.payload) as { draws: unknown[] }).draws.length;
};

/** Startar rundan med ready eller med klockans window.close, och ser att allt som hör till den är sparat. */
async function startaOchGranska(bord: Provbord, satt: 'ready' | 'klocka', tider = { ledMs: 700, kortMs: 500 }): Promise<void> {
  const fore = await bord.lage();
  const saldo = bord.kontroll.balance(SPELARE.ett);
  if (satt === 'klocka') bord.tidigast(fore.deadline);
  const kvitton = bord.kontroll.receipts().length, insatser = antal(bord, 'stake');
  await medTrasigVisning(async () => {
    if (satt === 'ready') return void (await bord.klar(SPELARE.ett));
    const utfall = await bord.tomKlockan();
    assert.deepEqual(utfall.map((u) => u.outcome), ['applied']);
    assert.match(utfall[0]!.tickId, /window\.close/);
  });
  const efter = await bord.lage();
  assert.equal(efter.phase, 'round');
  assert.equal(bord.kontroll.balance(SPELARE.ett), saldo - 1000);
  assert.equal(antal(bord, 'stake'), insatser + 1);
  assert.equal(bord.kontroll.rundor().at(-1)!.rundaId, efter.roundId);
  for (const typ of ['engine.start', 'presentation.plan']) {
    assert.ok(bord.kontroll.audit().some((rad) => rad.type === typ && rad.roundId === efter.roundId), typ);
  }
  assert.equal((await bord.lager.audit.verifyChain()).ok, true);
  assert.equal(bord.kontroll.receipts().length, kvitton + (satt === 'ready' ? 1 : 0));
  assert.equal(bord.kontroll.ticks().filter((rad) => rad.kind === 'window.close' && rad.outcome === 'applied').length, satt === 'klocka' ? 1 : 0);
  const rad = bord.kontroll.outbox().at(-1)!;
  assert.deepEqual([rad.ver, rad.talkId], [efter.presentationVer, efter.plan!.id]);
  assert.equal(efter.plan!.endAt - efter.plan!.startAt, tider.ledMs + dragna(bord, 'engine.start') * tider.kortMs);
}
async function lagdInsats(val: Bordsval = {}): Promise<Provbord> {
  const bord = nyttBord(val);
  await bord.anslut(SPELARE.ett, [0]);
  await bord.satsa(SPELARE.ett, 0, 1000);
  bord.laggSko(['8', '6', '9', '10', '5']);
  return bord;
}

test('en trasig visning stoppar varken ready eller klockans start, och tiden är versionens egna tal', async () => {
  for (const satt of ['ready', 'klocka'] as const) {
    const tider = { insatsMs: 20_000, beslutMs: 15_000, ledMs: 650, kortMs: 430 };
    const bord = nyttBord();
    bord.kontroll.publish(BORD, { tider });
    await bord.anslut(SPELARE.ett, [0]);
    await bord.satsa(SPELARE.ett, 0, 1000);
    bord.laggSko(['8', '6', '9', '10', '5']);
    await startaOchGranska(bord, satt, tider);
    const { plan } = await bord.lage();
    assert.equal(plan!.endAt - plan!.startAt, 650 + 4 * 430);
  }
});

test('en avvikelse mellan kärnans dragningar och vyn stoppar inte rundan', async () => {
  const bord = await lagdInsats();
  // Loggen säger att ett kort till är draget. Vyn kan aldrig visa det.
  bord.kontroll.mutateRoom(BORD, (rad) => {
    const card: Kort = { r: '2', s: '♥', serial: 100_000 };
    (rad as unknown as Bordstillstand).game.shoe!.proof.draws.push({ position: 100_000, kind: 'deal', card });
  });
  await startaOchGranska(bord, 'ready');
  assert.equal(dragna(bord, 'engine.start'), 5, 'provet har ingen avvikelse');
  const visade = oversattPresentation(bord.kontroll.outbox().at(-1)!)!.events.filter((h) => h.type === 'deal');
  assert.equal(visade.length, 4, 'visningen håller sig till vyn');
});

test('en trasig visning stoppar inte nästa fönster, som binder den nya versionen', async () => {
  const bord = nyttBord();
  await bord.anslut(SPELARE.ett, [0]);
  await bord.satsa(SPELARE.ett, 0, 1000);
  bord.laggSko(['A', '9', 'K', '7']);
  await bord.klar(SPELARE.ett);
  bord.tidigast((await bord.lage()).plan!.endAt);
  await bord.tomKlockan();
  const avraknad = await bord.lage();
  assert.equal(avraknad.phase, 'settled');
  const { version } = bord.kontroll.publish(BORD, { tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs: 699, kortMs: 500 } });
  const saldo = bord.kontroll.balance(SPELARE.ett), kvitton = bord.kontroll.receipts().length, ledger = bord.kontroll.ledger();
  await medTrasigVisning(() => bord.nasta(SPELARE.ett));
  const oppnat = await bord.lage();
  assert.deepEqual([oppnat.phase, oppnat.configVersion], ['bets', version]);
  assert.notEqual(oppnat.windowId, avraknad.windowId);
  assert.deepEqual([bord.kontroll.balance(SPELARE.ett), bord.kontroll.ledger()], [saldo, ledger], 'fönstret rör inga pengar');
  assert.equal(saldo, 101_500, 'blackjacken är betald');
  assert.equal(bord.kontroll.receipts().length, kvitton + 1);
  assert.equal(bord.kedjetyper().at(-1), 'presentation.window');
  assert.equal(bord.kontroll.outbox().at(-1)!.talkId, `${oppnat.windowId}:window`);
  assert.equal((await bord.lager.audit.verifyChain()).ok, true);
});

test('en hel runda spelas och betalas utan att något går att visa', async () => {
  for (const satt of ['ready', 'klocka'] as const) {
    const bord = await lagdInsats();
    await startaOchGranska(bord, satt);
    await medTrasigVisning(async () => {
      await bord.gor(SPELARE.ett, 'stand');
      const { plan } = await bord.lage();
      assert.equal(plan!.endAt - plan!.startAt, 700 + dragna(bord, 'engine.act') * 500);
      bord.tidigast(plan!.endAt);
      await bord.tomKlockan();
    });
    // 17 mot 21.
    assert.equal((await bord.lage()).phase, 'settled');
    assert.deepEqual(bord.kontroll.settlements().map((a) => [a.insats, a.ater]), [[1000, 0]]);
    assert.equal(antal(bord, 'stake'), 1);
    assert.equal(bord.kontroll.balance(SPELARE.ett), 99_000);
    assert.ok(bord.kontroll.outbox().every((rad) => rad.status === 'pending'));
    assert.equal((await bord.lager.audit.verifyChain()).ok, true);
  }
});

// Leveransen ------------------------------------------------------------------------------------------------------

type Mottagning = (rad: Utkorgsrad) => Promise<'applied' | 'stale'>;
function friskMottagare(): { sedda: (Presentation | null)[]; ta: Mottagning } {
  const grind = skapaVisningsgrind(), sedda: (Presentation | null)[] = [];
  return {
    sedda,
    async ta(rad) {
      // Översättningen först: kastar den är raden inte mottagen.
      const presentation = oversattPresentation(rad);
      const svar = grind.ta(rad);
      if (svar === 'ny') sedda.push(presentation);
      return svar === 'gammal' ? 'stale' : 'applied';
    },
  };
}

type Moment = 'insats' | 'beslut' | 'avrakning';
type Fel = { moment: Moment; slag: 'oversattaren' | 'mottagaren' | 'handelserna' };
/** Två spelare med 1 000 ören var spelar mot en dealer som spricker. Efter varje steg töms utkorgen. */
async function spela(lamna: (bord: Provbord, moment: Moment) => Promise<void>, fel?: Fel) {
  const { ett, tva } = SPELARE;
  const bord = nyttBord({ random: deterministicRandom('samma bord') });
  const steg: readonly [Moment, () => Promise<unknown>][] = [
    ['insats', () => bord.anslut(ett, [3])],
    ['insats', () => bord.anslut(tva, [5])],
    ['insats', () => bord.satsa(ett, 3, 1000)],
    ['insats', () => bord.satsa(tva, 5, 1000)],
    // Plats 5 får kort först: tva, ett, dealern, tva, ett, dolt, sedan ett:s kort och dealerns extrakort.
    ['insats', async () => bord.laggSko(['10', '5', '10', '9', '6', '6', '4', '10'])],
    ['insats', () => bord.klar(ett)],
    ['insats', () => bord.klar(tva)],
    ['beslut', () => bord.gor(tva, 'stand')],
    ['beslut', () => bord.gor(ett, 'hit')],
    ['beslut', () => bord.gor(ett, 'stand')],
    ['avrakning', async () => {
      bord.tidigast((await bord.lage()).plan!.endAt);
      return bord.tomKlockan();
    }],
    ['avrakning', () => bord.nasta(ett)],
  ];
  const svar: unknown[] = [];
  let resultat: (number | null)[] = [];
  for (const [moment, gor] of steg) {
    svar.push(await (fel?.slag === 'handelserna' && fel.moment === moment ? medTrasigVisning(gor) : gor()));
    const { round } = await bord.lage();
    if (round?.phase === 'settled') resultat = round.hands.map((h) => h.result);
    await lamna(bord, moment);
  }
  const { utkorg, ...sparat } = await bord.helaLagret();
  return { bord, svar, resultat, utkorg, sparat, lagen: [await bord.lage(ett), await bord.lage(tva)] };
}
/** Samma steg med en frisk mottagare. Räknas en gång, i det första provet som behöver det. */
let facit: ReturnType<typeof spelaFriskt> | undefined;
const friskt = () => (facit ??= spelaFriskt());
async function spelaFriskt() {
  const mottagare = friskMottagare();
  const spelad = await spela(async (bord) => {
    assert.equal((await bord.koordinator.deliverOutbox(mottagare.ta)).failed, 0);
  });
  return { ...spelad, sedda: mottagare.sedda };
}

test('fel i leveransen och en sen omsändning ändrar aldrig saldo, sko, ledger, kedja eller utfall', async () => {
  const a = await friskt();
  assert.deepEqual(a.resultat, [2000, 2000], 'båda vinner mot en dealer som spricker');
  assert.deepEqual([SPELARE.ett, SPELARE.tva].map((vem) => a.bord.kontroll.balance(vem)), [101_000, 101_000]);
  const felen: readonly Mottagning[] = [
    async () => { throw new Error('mottagaren svarar inte'); },
    async () => 'laddar' as never,
    async () => undefined as never,
  ];
  let misslyckade = 0;
  const b = await spela(async (bord) => {
    const svar = await bord.koordinator.deliverOutbox((rad) => felen[rad.ver % felen.length]!(rad));
    assert.equal(svar.delivered, 0);
    misslyckade += svar.failed;
  });
  const rader = b.bord.kontroll.outbox();
  assert.ok(misslyckade >= rader.length && rader.length >= 5, `${misslyckade} fel, ${rader.length} rader`);
  assert.ok(rader.every((rad) => rad.status === 'pending'), 'raden ligger kvar, och inget annat har hänt');
  assert.deepEqual([b.svar, b.resultat, b.sparat, b.lagen], [a.svar, a.resultat, a.sparat, a.lagen]);

  // Allt levereras sent, och sedan en gång till baklänges.
  const sen = friskMottagare();
  assert.deepEqual(await b.bord.koordinator.deliverOutbox(sen.ta), { delivered: rader.length, superseded: 0, failed: 0 });
  for (const rad of rader.toReversed()) assert.equal(await sen.ta(rad), rad.ver === rader.length ? 'applied' : 'stale');
  assert.deepEqual(sen.sedda, a.sedda, 'den sena leveransen visar exakt samma sak');
  const { utkorg, ...sparat } = await b.bord.helaLagret();
  assert.deepEqual([sparat, utkorg], [a.sparat, a.utkorg]);
  assert.equal(reconnectPresentation(await b.bord.lage(), sen.sedda.at(-1)!).apply, true);
});

for (const [moment, var_] of [['insats', 'vid insatsen'], ['beslut', 'vid beslutet'], ['avrakning', 'vid avräkningen']] as const) {
  for (const [slag, vem] of [['oversattaren', 'översättaren'], ['mottagaren', 'mottagaren'], ['handelserna', 'händelseräkningen']] as const) {
    test(`${vem} kastar ${var_}: kort, saldo, ledger, kedja, kvitton och avräkning är som utan fel`, async () => {
      const a = await friskt();
      const mottagare = friskMottagare();
      let misslyckade = 0;
      const b = await spela(async (bord, nu) => {
        const trasig = nu === moment;
        visningen.trasig = trasig && slag === 'handelserna';
        // Avräkningens egen rad har inga händelser att räkna, så den kommer fram ändå.
        let utanHandelser = 0;
        try {
          const svar = await bord.koordinator.deliverOutbox(async (rad) => {
            // Ett okänt slag är det som får översättaren själv att kasta.
            if (trasig && slag === 'oversattaren') oversattPresentation({ ...rad, payload: medOkantSlag(rad.payload) });
            if (trasig && slag === 'mottagaren') throw new Error('mottagaren svarar inte');
            if (visningen.trasig && rad.talkId.endsWith(':collect')) utanHandelser++;
            return mottagare.ta(rad);
          });
          if (trasig) assert.equal(svar.delivered, utanHandelser);
          else assert.equal(svar.failed, 0);
          misslyckade += svar.failed;
        } finally {
          visningen.trasig = false;
        }
      }, { moment, slag });
      assert.ok(misslyckade > 0, 'felet inträffade aldrig');
      assert.deepEqual([b.svar, b.resultat, b.sparat, b.lagen], [a.svar, a.resultat, a.sparat, a.lagen]);
      // När visningen är hel igen kommer allt fram, i ordning.
      await b.bord.koordinator.deliverOutbox(mottagare.ta);
      assert.deepEqual(mottagare.sedda, a.sedda);
      assert.deepEqual(b.bord.kontroll.outbox(), a.utkorg);
    });
  }
}
function medOkantSlag(payload: unknown): unknown {
  const rad = payload as { presentation: object };
  return { ...rad, presentation: { ...rad.presentation, kind: 'okänt' } };
}
