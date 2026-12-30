// Samma rundor som den gamla koden: bordsfacit.json är 200 inspelade rundor vid sju bord, och här spelas de om.
//
// Varje rad i steg är "<ms sedan förra> <spelare> <kommando> <värden>", med "=KOD" sist när bordet sade nej. Spelaren "-"
// är körningen: sedd (spelarna är uppkopplade) eller klocka (allt som är i tur körs). Efter stegen jämförs allt som är nytt:
//   utkorg  version, slag, start, längd och händelser    klocka  slag, utfall, när den var i tur och när den kördes
//   ledger  spelare, slag och belopp                     kedja   radernas slag, en bokstav var enligt slag i filen
//   insats, beslut  varje ny gräns för tiden              efter   version, ägare, generation, och saldo och kvitto per spelare
// Tiderna räknas från rundans början. Kort är valör och färg (s, h, d, c), och talet efter är platsen i skon.
//
// Filen har den gamla kodens hela marker. Bordet räknar i ören, så varje belopp ska vara gånger hundra.
// Det här räknas inte med, för den gamla koden hade det inte eller skrev det på ett annat sätt: split, double, insurance och
// peek, handNr, repliker, versionens namn och kedjans hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TableError } from '@scout/grund-spelbord/portar';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Handelse } from '../kontrakt/handelser.ts';
import type { Atgard, Kort } from '../kontrakt/lage.ts';
import { oversattPresentation } from '../spelbord/oversattare.ts';
import { BORD, kommandoId, nyttBord, SPELARE } from './bordshjalp.ts';

type Rundfacit = {
  steg: string[]; runda: string; utkorg: string[]; klocka: string[]; ledger: string[]; kedja: string;
  insats: (number | null)[]; beslut: number[]; efter: (string | number)[];
};
type Bordsfacit = { fro: string; saldo: number[]; skor: string[]; rundor: Rundfacit[] };
const FACIT = JSON.parse(readFileSync(new URL('./bordsfacit.json', import.meta.url), 'utf8')) as {
  slag: Record<string, string>; bord: Bordsfacit[];
};

const START = 100_000;
const VID_BORDET = [SPELARE.ett, SPELARE.tva, SPELARE.tre] as const;
const vilken = (id: string): number => VID_BORDET.indexOf(id as (typeof VID_BORDET)[number]);
const oren = (marker: number): number => marker * 100;
/** Ett belopp i ören som den gamla koden skrev det. */
const marker = (belopp: number): string => String(belopp / 100);

const BOKSTAV = new Map(Object.entries(FACIT.slag).map(([bokstav, slag]) => [slag, bokstav]));
const FARG = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' } as const;
const HANDLING: Record<Atgard, string> = { hit: 'h', stand: 's', double: 'd', split: 'p' };
const kortet = ({ r, s }: Kort): string => r + FARG[s];

/** null: slaget är nytt och finns inte i filen. */
function handelsen(h: Handelse): string | null {
  switch (h.type) {
    case 'deal':
      return `${h.to === 'dealer' ? 'd' : `${h.box}.${h.handIndex}`}:${h.faceDown ? '??' : kortet(h.card!)}${h.shoeDraw}`;
    case 'reveal':
      return `r:${kortet(h.card)}${h.shoeDraw}`;
    case 'turn':
      return `t${h.box}.${h.handIndex}:${h.legalActions.map((a) => HANDLING[a]).join('')}`;
    case 'settle': {
      const hander = h.hands.map((hand) => `${hand.box}/${marker(hand.stake)}/${marker(hand.returned)}/${hand.outcome}`);
      return `a${h.dealerTotal}${h.dealerBlackjack ? 'bj' : ''}:${hander.join(',')}`;
    }
    case 'idle':
      return 'i';
    default:
      return null;
  }
}

/** Spelar om ett bord, en runda i taget, och skriver ner den som filen gör. */
function spelaOm(facit: Bordsfacit) {
  const bord = nyttBord({
    random: deterministicRandom(facit.fro), start: START, spelare: VID_BORDET.map((id, i) => ({ id, saldo: oren(facit.saldo[i]!) })),
  });
  const k = bord.kontroll;
  let nummer = 0;
  let grans: { insats: number | null; beslut: number | null } = { insats: null, beslut: null };
  const sparat = { utkorg: 0, klocka: 0, ledger: 0, kedja: 0 };
  /** Raderna som har kommit sedan förra rundan. */
  const nya = <T>(vad: keyof typeof sparat, rader: readonly T[]): T[] => {
    const fran = sparat[vad];
    sparat[vad] = rader.length;
    return rader.slice(fran);
  };

  async function steget(rad: string): Promise<string> {
    const [ms, vem, op, ...resten] = rad.split(' ') as [string, string, string, ...string[]];
    bord.tid += Number(ms);
    if (op === 'klocka') {
      assert.ok((await bord.tomKlockan()).length > 0, `${rad}: inget var i tur`);
      return rad;
    }
    if (op === 'sedd') {
      for (const p of resten[0]!.split(',')) await bord.koordinator.seen(BORD, VID_BORDET[Number(p)]!);
      return rad;
    }
    const varden = resten.filter((del) => !del.startsWith('='));
    const spelare = VID_BORDET[Number(vem)]!;
    const { me, seatGen, windowId, roundId, turnSeq, round } = await bord.lage(spelare);
    const falt = (): Record<string, unknown> => {
      switch (op) {
        case 'join': {
          const seats = varden[0]!.split(',').map(Number);
          return { memberGen: me.memberGen, seats, seatGens: Object.fromEntries(seats.map((i) => [i, seatGen[i]])) };
        }
        case 'leave':
          return { memberGen: me.memberGen };
        case 'bet':
          return { windowId, seat: Number(varden[0]), field: varden[1], chip: oren(Number(varden[2])) };
        case 'allSeats':
          return { windowId, chip: oren(Number(varden[0])) };
        case 'act':
          return { roundId, turnSeq, box: round?.hands[round.active]?.box ?? 0, handIndex: round?.active ?? 0, action: varden[0] };
        case 'insurance':
          return { roundId, phase: 'insurance', take: varden[0] === 'ja' };
        case 'next':
          return { roundId };
        case 'pause': case 'refill': case 'wait':
          return {};
        default:
          return { windowId };
      }
    };
    let nej = '';
    try {
      await bord.skicka(spelare, op as never, falt(), { commandId: kommandoId(++nummer) });
    } catch (fel) {
      if (!(fel instanceof TableError)) throw fel;
      nej = `=${fel.code}`;
    }
    return [ms, vem, op, ...varden, ...(nej ? [nej] : [])].join(' ');
  }

  return {
    bord,
    async runda({ steg: inspelade }: Rundfacit): Promise<Rundfacit> {
      const fran = bord.tid;
      const steg: string[] = [];
      const insats: (number | null)[] = [];
      const beslut: number[] = [];
      grans = { insats: null, beslut: null };
      for (const rad of inspelade) {
        steg.push(await steget(rad));
        if (rad.split(' ')[2] === 'sedd') continue;
        const { deadline, actionDeadline } = await bord.lage();
        if (deadline !== grans.insats) insats.push(deadline === null ? null : deadline - fran);
        if (actionDeadline !== grans.beslut && actionDeadline !== null) beslut.push(actionDeadline - fran);
        grans = { insats: deadline, beslut: actionDeadline };
      }
      const utkorg = nya('utkorg', k.outbox());
      const rundaId = utkorg.map(({ payload }) => (payload as { roundId: string | null }).roundId).find((id) => id !== null);
      const { version, owners, seatGen } = await bord.lage();
      const spelare = await Promise.all(VID_BORDET.map(async (p) => {
        const { available, memberGen, active, lastSettlement: kvitto } = (await bord.lage(p)).me;
        const senast = kvitto ? `${kvitto.roundId.slice(0, 8)} ${marker(kvitto.insats)}/${marker(kvitto.ater)}` : '-';
        return `${marker(available)} ${memberGen}${active ? '+' : '-'} ${senast}`;
      }));
      return {
        steg, runda: rundaId?.slice(0, 8) ?? '',
        utkorg: utkorg.map((rad) => {
          const p = oversattPresentation(rad);
          assert.ok(p, 'raden i utkorgen går att visa');
          return [p.ver, p.kind, p.startAt - fran, p.endAt - p.startAt, ...p.events.map(handelsen).filter((h) => h !== null)].join(' ');
        }),
        klocka: nya('klocka', k.ticks()).map(({ kind, outcome, tickId, committedAt }) =>
          `${kind} ${outcome} ${Number(tickId.split(':')[3]) - fran} ${committedAt - fran}`),
        ledger: nya('ledger', k.ledger()).map(({ spelarId, slag, belopp }) => `${vilken(spelarId)} ${slag} ${marker(belopp)}`),
        kedja: nya('kedja', k.audit()).map(({ type }) => BOKSTAV.get(type) ?? `?${type}?`).join(''),
        insats, beslut,
        efter: [version, owners.map((p) => (p === null ? '-' : vilken(p))).join(''), seatGen.join(','), ...spelare],
      };
    },
    /** Skorna: id, åtagande, öppnad, och för den som är stängd när, varför och vad prövningen svarade. */
    skor(): string[] {
      const svar = new Map(
        k.audit().filter(({ type }) => type === 'shoe.closed').map(({ payload }) => JSON.parse(payload) as { shoeId: string; verification: { status: string } })
          .map(({ shoeId, verification }) => [shoeId, verification.status]),
      );
      return k.skor().map(({ shoeId, commitment, openedAt, closedAt, proof }) => {
        const stangd = closedAt === null ? [] : [closedAt - START, (proof as { reason: string }).reason, svar.get(shoeId)];
        return [shoeId.slice(0, 8), commitment.slice(0, 16), openedAt - START, ...stangd].join(' ');
      });
    },
  };
}

test('filen har 200 rundor med allt som ska provas', () => {
  const rundor = FACIT.bord.flatMap((bord) => bord.rundor);
  assert.equal(rundor.length, 200);
  assert.equal(new Set(rundor.map(({ runda }) => runda)).size, 200, 'varje rad är en egen runda');
  const rader = (vad: 'steg' | 'utkorg' | 'klocka' | 'ledger') => rundor.flatMap((runda) => runda[vad]).join('\n');
  for (const op of ['pause', 'leave', 'wait', 'refill', 'repeat', 'doubleBets', 'undo', 'clear', 'next']) assert.match(rader('steg'), new RegExp(` ${op}$`, 'm'));
  for (const [vad, monster] of [
    ['steg', / bet \d pp \d/], ['steg', / bet \d tp \d/], ['steg', / allSeats \d+$/m], ['steg', / =PAUSED$/m],
    ['steg', / =INSUFFICIENT_BALANCE$/m], ['ledger', / split -/], ['ledger', / double -/], ['ledger', / insurance -/], ['ledger', / payout \d+\.5$/m],
    ['utkorg', / a21bj:/], ['utkorg', /\/blackjack/], ['utkorg', /\/push/], ['klocka', /^seat\.absent applied/m], ['klocka', /^seat\.idle applied/m],
    ['klocka', /^insurance\.timeout applied/m], ['klocka', /^turn\.autostand applied/m], ['klocka', /^window\.close applied/m], ['klocka', /^round\.next applied/m],
  ] as const) assert.match(rader(vad), monster);
  const skor = FACIT.bord.flatMap((bord) => bord.skor).join('\n');
  assert.match(skor, / cut-card verified/);
  assert.match(skor, / round-reserve verified/);
});

for (const facit of FACIT.bord) {
  test(`${facit.fro}: ${facit.rundor.length} rundor är som i den gamla koden, och varje belopp är gånger hundra`, async () => {
    const omspel = spelaOm(facit);
    for (const [nr, runda] of facit.rundor.entries()) assert.deepEqual(await omspel.runda(runda), runda, `runda ${nr + 1}`);
    assert.deepEqual(omspel.skor(), facit.skor);
    assert.equal((await omspel.bord.lager.audit.verifyChain()).ok, true);
  });
}
