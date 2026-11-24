import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SV2-950: the insurance bet is a chip on the felt. Before, only the balance and "Your bet" changed: nothing on the table
// showed that a box was insured, and nothing showed that the insurance was lost.
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the server names the boxes whose player took insurance while the question is open', () => {
  const s = read('server/shared-table.mjs');
  assert.ok(s.includes("insuranceTaken:r.phase==='round'&&r.round?.phase==='insurance'?[...new Set(r.round.hands.filter(h=>r.insurance[r.owners[h.box]]===true).map(h=>h.box))]:[]"));
});

test('each box has an insurance chip beside it: there from the yes, collected when lost, paid 2 to 1 on the spot when won', () => {
  const b = read('public/table-boxes.js'), p = read('public/shared-table.js'), css = read('public/scout-ui.css');
  assert.ok(b.includes("const ins=svgNode('g',{class:'insurance-bet','aria-hidden':'true',transform:'translate(66 4)'});"));
  assert.ok(b.includes("stacks.get(id).ins.set(insWon?bet.ins*3:bet.ins||0,"), 'won: the stake and twice as much');
  assert.ok(b.includes("insWon=bet.ins>0&&bet.insOutcome==='won'&&Boolean(verdict)"), 'a win is shown with the main verdict, when her blackjack is on the felt');
  // the page: pending while the question is open, then what the round holds
  assert.ok(p.includes("...insuranceOn(round,i,h)"));
  assert.ok(p.includes("if(round.phase==='insurance'){if(!(state.insuranceTaken??[]).includes(box))return {};"));
  assert.ok(p.includes("return {ins,insOutcome:natural?'won':(peek?time()<peek.endAt:shown<INS_SHOWN_MS)?'pending':'lost'};"), 'the chip lies there until her check has ended (a moment, without that take)');
  assert.ok(css.includes('.insurance-bet.side-loss .side-chip{opacity:0;transform:translateY(-150px) scale(.6)'));
});
