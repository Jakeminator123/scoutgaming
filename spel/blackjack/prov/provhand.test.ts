// Provhanden: det dolda kortet finns inte i något svar före vändningen, och svaren är de som en spelare får vid det riktiga bordet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { spelgranser } from '../kontrakt/granser.ts';
import type { Handelse, Presentation } from '../kontrakt/handelser.ts';
import { synligPresentation } from '../kontrakt/handelser.ts';
import type { Atgard, Bordslage, Kort } from '../kontrakt/lage.ts';
import { synligtLage } from '../kontrakt/lage.ts';
import { speltider } from '../kontrakt/tider.ts';
import { oversattPresentation } from '../spelbord/oversattare.ts';
import { provhand, PROVHANDER } from '../spelbord/provhand.ts';
import { BORD, nyttBord, SPELARE } from './bordshjalp.ts';

type Svar = ReturnType<typeof provhand>;
const START = 1_000_000;
/** Alla steg i en hand, det första först. */
const stegen = (id: string): Svar[] =>
  Array.from({ length: PROVHANDER.find((en) => en.id === id)!.antalSteg }, (_, i) => provhand({ id, steg: i + 1, startAt: START }));
const vandningen = (svar: Svar) => svar.presentation.events.find((h) => h.type === 'reveal');
const allaKort = (varde: unknown): Kort[] => {
  if (typeof varde !== 'object' || varde === null) return [];
  return [...('r' in varde && 's' in varde ? [varde as Kort] : []), ...Object.values(varde).flatMap(allaKort)];
};

test('det dolda kortet finns inte i något svar före vändningen, och samma sökning hittar det efter', () => {
  assert.equal(PROVHANDER.length, 12);
  let fore = 0;
  for (const { id } of PROVHANDER) {
    const svaren = stegen(id);
    const vands = svaren.findIndex((svar) => vandningen(svar));
    const { card: dolt } = vandningen(svaren[vands]!)!;
    // Ingen annan har det dolda kortets valör eller färg. Annars kan sökningen inte skilja det från ett kort som får synas.
    const andra = new Map(svaren.flatMap(allaKort).map((kort) => [`${kort.r}${kort.s}`, kort]));
    assert.ok(andra.delete(`${dolt.r}${dolt.s}`) && andra.size >= 3, id);
    for (const { r, s } of andra.values()) assert.ok(r !== dolt.r && s !== dolt.s, `${id}: ${r}${s} liknar det dolda kortet`);
    /** Valören eller färgen, var i texten de än står. */
    const syns = (varde: unknown): boolean => [`"${dolt.r}"`, dolt.s].some((del) => JSON.stringify(varde).includes(del));

    for (const [i, svar] of svaren.slice(0, vands).entries()) assert.ok(!syns(svar), `${id}, steg ${i + 1}: det dolda kortet syns`);
    fore += vands;
    // I steget där det vänds står det i vändningen och ingen annanstans, inte ens i läget. Sedan står det i kvittot.
    const { lage, presentation } = svaren[vands]!;
    assert.ok(syns(presentation), `${id}: sökningen hittar inte kortet som vänds`);
    assert.ok(!syns({ lage, events: presentation.events.filter(({ type }) => type !== 'reveal') }), id);
    assert.ok(syns(svaren[vands + 1]!.lage.me.lastSettlement), id);
  }
  // Bara dealerns blackjack med ett öppet kort värt tio vänds redan i given.
  assert.deepEqual(PROVHANDER.filter(({ id }) => vandningen(stegen(id)[0]!)).map(({ id }) => id), ['dealerns-blackjack']);
  assert.ok(fore > 30, `bara ${fore} steg ligger före en vändning`);
});

test('två händer som bara skiljer på det dolda kortet ger samma text fram till vändningen', () => {
  const [ett, annat] = [stegen('vinst'), stegen('annat-dolt-kort')];
  const vands = ett.findIndex((svar) => vandningen(svar));
  assert.ok(vands >= 2);
  assert.equal(JSON.stringify(annat.slice(0, vands)), JSON.stringify(ett.slice(0, vands)));
  assert.notDeepEqual(vandningen(annat[vands]!), vandningen(ett[vands]!));
});

test('ett okänt id eller steg nekas', () => {
  for (const id of ['finns-inte', '', '__proto__', 'constructor', 'Vanlig vinst']) assert.throws(() => provhand({ id, steg: 1, startAt: START }), RangeError, id);
  for (const { id, antalSteg } of PROVHANDER) {
    for (const steg of [0, -1, 1.5, NaN, antalSteg + 1]) assert.throws(() => provhand({ id, steg, startAt: START }), RangeError, `${id} ${steg}`);
  }
  assert.throws(() => provhand({ id: 'vinst', steg: '1' as unknown as number, startAt: START }), RangeError);
});

/** Det spelaren gjorde, läst ur det som hände. */
function draget(events: readonly Handelse[]): Atgard | 'ja' | 'nej' {
  const forsakring = events.find((h) => h.type === 'insurance' && h.steg === 'svar');
  if (forsakring) return forsakring.type === 'insurance' && forsakring.tagen ? 'ja' : 'nej';
  const har = (type: Handelse['type']): boolean => events.some((h) => h.type === type);
  return har('split') ? 'split' : har('double') ? 'double' : events.some((h) => h.type === 'deal' && h.to === 'player') ? 'hit' : 'stand';
}
/** Det som ska vara lika vid båda borden. Provbordets hjälp väljer egna färger, och där är id:n och tider egna. */
const jamfor = ({ lage, presentation }: { lage: Bordslage; presentation: Presentation }): unknown => {
  const { phase, turnSeq, round, bets, plan, actionDeadline, me } = lage;
  const { roundId: _, ...kvitto } = me.lastSettlement ?? { roundId: null };
  const planen = plan && { langd: plan.endAt - plan.startAt, beslut: actionDeadline && actionDeadline - plan.endAt };
  const varde = {
    phase, turnSeq, round, bets, planen, seats: me.seats, insuranceDue: me.insuranceDue, kvitto, kind: presentation.kind,
    events: presentation.events, langd: presentation.endAt - presentation.startAt,
  };
  return JSON.parse(JSON.stringify(varde, (falt, v: unknown) => (falt === 's' ? undefined : v)));
};

test('varje steg är det som det riktiga bordet svarar en spelare, med samma kort och samma drag', async () => {
  for (const { id } of PROVHANDER) {
    const svaren = stegen(id);
    const dragna = svaren.flatMap(({ presentation }) => presentation.events)
      .flatMap((h) => ((h.type === 'deal' && h.card) || h.type === 'reveal' ? [{ nr: h.shoeDraw, kort: h.card! }] : []))
      .sort((a, b) => a.nr - b.nr);
    const bord = nyttBord();
    // Samma tider och marker som ett spel får när det läggs ut.
    bord.kontroll.publish(BORD, { tider: speltider(), granser: spelgranser('casual') });
    const { seats } = svaren[0]!.lage.me;
    await bord.anslut(SPELARE.ett, seats);
    for (const plats of seats) await bord.satsa(SPELARE.ett, plats, svaren[0]!.lage.bets[plats]!.main);
    bord.laggSko(dragna.map(({ kort }) => kort.r));
    for (const [i, svar] of svaren.entries()) {
      if (i === 0) await bord.klar(SPELARE.ett);
      else if (i === svaren.length - 1) await bord.nasta(SPELARE.ett);
      else if (i === svaren.length - 2) {
        bord.tidigast((await bord.lage()).plan!.endAt);
        await bord.tomKlockan();
      } else {
        const drag = draget(svar.presentation.events);
        await (drag === 'ja' || drag === 'nej' ? bord.forsakra(SPELARE.ett, drag === 'ja') : bord.gor(SPELARE.ett, drag));
      }
      const lage = synligtLage(await bord.lage(), { bordId: BORD, spelareId: SPELARE.ett });
      const rad = bord.kontroll.outbox().find(({ ver }) => ver === lage.presentationVer)!;
      const presentation = synligPresentation(oversattPresentation(rad), BORD)!;
      assert.deepEqual(jamfor(svar), jamfor({ lage, presentation }), `${id}, steg ${i + 1}`);
    }
  }
});

test('dörren drar varken in koordinatorn, planboken, slumpen eller något annat paket', () => {
  const lasta = new Set<string>();
  const las = (fil: URL): void => {
    if (lasta.has(fil.href)) return;
    lasta.add(fil.href);
    for (const [, vag = ''] of readFileSync(fil, 'utf8').matchAll(/^(?:import|export)\b[^;]*?\bfrom '([^']+)';/gms)) {
      assert.match(vag, /^\.\.?\//, `${fil.pathname} läser ${vag}`);
      las(new URL(vag, fil));
    }
  };
  las(new URL('../spelbord/provhand.ts', import.meta.url));
  const filer = [...lasta].map((fil) => fil.split('/').slice(-2).join('/'));
  assert.ok(filer.includes('karna/runda.ts'), 'provhanden går inte genom reglerna');
  assert.deepEqual(filer.filter((fil) => !/^(kontrakt\/|karna\/runda\.ts$|spelbord\/(provhand|avrakning)\.ts$)/.test(fil)), []);
});
