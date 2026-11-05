// Ordered presentation cues shared by native, preview, shared-table and Partner
// clients. The server owns the game facts; the registered package owns footage.
const DEAL_ACTION = box => box == null ? 'deal-dealer' : box <= 1 ? 'deal-left' : box >= 5 ? 'deal-right' : 'deal-centre';

// Turn a table response into an ordered list of presentation events a client should play.
export function presentationEvents(prevView, view, op, extra = {}) {
  const ev = []; const r = view?.round; const pr = prevView?.round;
  const cardsOf = v => { const out = []; if (!v?.round) return out; v.round.hands?.forEach((h, hi) => h.cards?.forEach(c => out.push({ where: 'box', box: h.box, handIndex: hi, card: c }))); v.round.dealer?.forEach(c => out.push({ where: 'dealer', card: c })); return out; };
  const before = new Set(cardsOf(prevView).map(c => c.card.shoeDraw));
  // The dealer's hole card is dealt face down at start (present in the view without rank) and revealed at settle: emit `reveal`, not a second `deal`.
  const holeDraw = prevView?.round?.holeDraw ?? view?.round?.holeDraw ?? null, prevDealerHidden = holeDraw != null && !(prevView?.round?.dealer ?? []).some(c => c.shoeDraw === holeDraw);
  const fresh = cardsOf(view).filter(c => !before.has(c.card.shoeDraw) && !(c.where === 'dealer' && prevDealerHidden && c.card.shoeDraw === holeDraw)).sort((a, b) => a.card.shoeDraw - b.card.shoeDraw);
  if (op === 'start') ev.push({ type: 'speak', line: 'goodluck', blocking: true });
  const holeAtStart = op === 'start' && view?.round?.holeDraw != null ? { type: 'deal', to: 'dealer', box: null, handIndex: null, card: null, faceDown: true, shoeDraw: view.round.holeDraw, clip: { action: 'deal-dealer', fallback: 'slide' } } : null;
  const dealQueue = fresh.map(c => ({ c, draw: c.card.shoeDraw })); if (holeAtStart) dealQueue.push({ hole: holeAtStart, draw: holeAtStart.shoeDraw }); dealQueue.sort((a, b) => a.draw - b.draw);
  for (const item of dealQueue) { if (item.hole) { ev.push(item.hole); continue; } const c = item.c; const box = c.where === 'dealer' ? null : c.box; const action = DEAL_ACTION(box); ev.push({ type: 'deal', to: c.where, box, handIndex: c.handIndex ?? null, card: { r: c.card.r, s: c.card.s }, faceDown: c.card.r == null, shoeDraw: c.card.shoeDraw, clip: { action, fallback: 'slide' } }); }
  if (r?.phase === 'insurance' && pr?.phase !== 'insurance') ev.push({ type: 'speak', line: 'insurance' });
  if (op === 'act' && extra.action === 'double') ev.push({ type: 'speak', line: 'double' });
  if (r?.phase === 'settled' && pr?.phase !== 'settled') {
    // result = total returned (stake included). win: > stake, push: == stake, lose: 0 (or busted).
    const hands = (r.hands ?? []).filter(h => h.stake > 0);
    const val = cards => { let t = 0, aces = 0; for (const c of cards ?? []) { if (c.r == null) continue; if (c.r === 'A') { aces++; t += 11; } else t += ['K','Q','J'].includes(c.r) ? 10 : Number(c.r); } while (t > 21 && aces--) t -= 10; return t; };
    const dealerTotal = val(r.dealer); const dealerBJ = (r.dealer?.length === 2 && dealerTotal === 21);
    // The core's natural: two cards, 21, and a hand that never took part in a split (splitFrom null; older views carry `split`).
    const outcome = h => h.busted || !(h.result > 0) ? 'lose' : h.result > h.stake ? (h.cards?.length === 2 && val(h.cards) === 21 && !h.split && (h.splitFrom ?? null) === null ? 'blackjack' : 'win') : 'push';
    const outs = hands.map(outcome); const anyWin = outs.some(o => o === 'win' || o === 'blackjack'), anyPush = outs.includes('push'), anyLose = outs.includes('lose');
    const line = dealerBJ ? 'dealerblackjack' : (outs.includes('blackjack') && anyWin) ? 'blackjack' : (dealerTotal > 21 && anyWin) ? 'dealerbust' : anyWin ? 'win' : (anyPush && !anyLose) ? 'push' : 'lose';
    // The reveal follows the card that triggered it (the player's last card, or the initial hidden deal) and comes before any
    // extra dealer card (draw after the hole), never ahead of the whole instruction list.
    const hole = r.dealer?.find(c => c.shoeDraw === holeDraw);
    if (prevDealerHidden && hole) {
      const extra = ev.findIndex(e => e.type === 'deal' && e.to === 'dealer' && e.shoeDraw > hole.shoeDraw);
      const at = extra >= 0 ? extra : ev.reduce((last, e, i) => e.type === 'deal' ? i + 1 : last, 0);
      ev.splice(at, 0, { type: 'reveal', to: 'dealer', card: { r: hole.r, s: hole.s }, shoeDraw: hole.shoeDraw });
    }
    ev.push({ type: 'settle', dealerTotal, dealerBlackjack: dealerBJ, hands: hands.map((h, i) => ({ box: h.box, stake: h.stake, returned: h.result ?? 0, outcome: outs[i] })) }); ev.push({ type: 'speak', line });
  }
  if (r?.phase === 'decisions') ev.push({ type: 'turn', box: r.hands?.[r.active]?.box ?? null, handIndex: r.active, legalActions: r.legalActions ?? [] });
  if (r?.phase === 'insurance' && pr?.phase !== 'insurance') { /* speak already queued above */ }
  if (op === 'collect') ev.push({ type: 'speak', line: 'placebets' }, { type: 'idle' });
  return ev;
}
