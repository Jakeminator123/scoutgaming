// Ordered presentation cues shared by native, preview, shared-table and Partner
// clients. The server owns the game facts; the registered package owns footage.
const DEAL_ACTION = box => box == null ? 'deal-dealer' : box <= 1 ? 'deal-left' : box >= 5 ? 'deal-right' : 'deal-centre';
const handTotal = cards => { let t = 0, aces = 0; for (const c of cards ?? []) { if (c.r == null) continue; if (c.r === 'A') { aces++; t += 11; } else t += ['K','Q','J'].includes(c.r) ? 10 : Number(c.r); } while (t > 21 && aces--) t -= 10; return t; };
// result = total returned (stake included). win: > stake, push: == stake, lose: 0 (or busted). The core's natural: two
// cards, 21, and a hand that never took part in a split (splitFrom null; older views carry `split`).
const handOutcome = h => h.busted || !(h.result > 0) ? 'lose' : h.result > h.stake ? (h.cards?.length === 2 && handTotal(h.cards) === 21 && !h.split && (h.splitFrom ?? null) === null ? 'blackjack' : 'win') : 'push';

// The settlement line: one line for the whole table, chosen by the server from the settled round, never by a client
// (Jakob 7 Nov 2026, after Emil's outcomeSpeech in croupier-scoutgg public/game-events.js; docs/games/SIGNALER.md#resultatrepliken).
// A line is never said when it is false for most of the hands it speaks to. Busted hands were lost when their card
// landed and are not spoken to, unless every hand busted (lose). In this order:
// 1. The dealer's own outcome, when it holds for every hand: dealerblackjack when no hand pushes on its own blackjack;
//    dealerbust when no hand busted (its text says the whole table wins).
// 2. The common outcome of the standing hands: all win: blackjack when a winning hand is a natural, else win; all push:
//    push; all lose: lose.
// 3. Mixed: the outcome of more than half of the standing hands (blackjack counts as a win).
// 4. Otherwise silence (null).
export function settlementLine(round) {
  const hands = (round?.hands ?? []).filter(h => h.stake > 0);
  if (!hands.length) return null;
  const dealerTotal = handTotal(round.dealer), dealerBJ = round.dealer?.length === 2 && dealerTotal === 21;
  const busted = h => h.busted === true || handTotal(h.cards) > 21;
  const standing = hands.filter(h => !busted(h));
  if (!standing.length) return 'lose';
  const outs = standing.map(handOutcome), kind = o => o === 'blackjack' ? 'win' : o;
  if (dealerBJ && !outs.includes('push')) return 'dealerblackjack';
  if (dealerTotal > 21 && standing.length === hands.length && outs.every(o => kind(o) === 'win')) return 'dealerbust';
  const lineFor = k => k === 'win' ? (outs.includes('blackjack') ? 'blackjack' : 'win') : k;
  for (const k of ['win', 'push', 'lose']) if (outs.filter(o => kind(o) === k).length * 2 > outs.length) return lineFor(k);
  return null;
}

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
    const hands = (r.hands ?? []).filter(h => h.stake > 0);
    const dealerTotal = handTotal(r.dealer); const dealerBJ = (r.dealer?.length === 2 && dealerTotal === 21);
    const outs = hands.map(handOutcome), line = settlementLine(r);
    // The reveal follows the card that triggered it (the player's last card, or the initial hidden deal) and comes before any
    // extra dealer card (draw after the hole), never ahead of the whole instruction list.
    const hole = r.dealer?.find(c => c.shoeDraw === holeDraw);
    if (prevDealerHidden && hole) {
      const extra = ev.findIndex(e => e.type === 'deal' && e.to === 'dealer' && e.shoeDraw > hole.shoeDraw);
      const at = extra >= 0 ? extra : ev.reduce((last, e, i) => e.type === 'deal' ? i + 1 : last, 0);
      ev.splice(at, 0, { type: 'reveal', to: 'dealer', card: { r: hole.r, s: hole.s }, shoeDraw: hole.shoeDraw });
    }
    ev.push({ type: 'settle', dealerTotal, dealerBlackjack: dealerBJ, hands: hands.map((h, i) => ({ box: h.box, stake: h.stake, returned: h.result ?? 0, outcome: outs[i] })) });
    if (line) ev.push({ type: 'speak', line });
  }
  if (r?.phase === 'decisions') ev.push({ type: 'turn', box: r.hands?.[r.active]?.box ?? null, handIndex: r.active, legalActions: r.legalActions ?? [] });
  if (r?.phase === 'insurance' && pr?.phase !== 'insurance') { /* speak already queued above */ }
  if (op === 'collect') ev.push({ type: 'speak', line: 'placebets' }, { type: 'idle' });
  return ev;
}

// PR E (tal under given, 9 Nov 2026): the shared table's opening line said over the opening deal. When the room's
// generated line is ready for exactly this start (shared-room-opening-line.mjs), its goodluck step becomes the
// speak-moving step: the same speak event with a 'moving' part. It keeps the goodluck line, family, blocking and
// standard clip (speechTake) as its fallback: a client that cannot play the moving line (or does not know the part)
// plays goodluck in the same place, as before. The part names the room's speech (speechId), the plan it was rendered
// for (planKey: the opening's take key), the text and Emil's cue (moving-speech-deal-plan.mjs openingSpeechCue). Game
// facts are never touched: only this one speech instruction changes.
const HEX = (value, length) => typeof value === 'string' && value.length === length && /^[a-f0-9]+$/.test(value);
export function withMovingOpening(events, opening) {
  if (!Array.isArray(events) || !opening || !HEX(opening.speechId, 32) || !HEX(opening.planKey, 64)
    || typeof opening.text !== 'string' || !opening.text.trim() || opening.text.length > 200
    || !Number.isSafeInteger(opening.cue?.frame) || opening.cue.frame < 0 || !Number.isSafeInteger(opening.cue.after)
    || !Number.isSafeInteger(opening.cue.silenceMs) || opening.cue.audioLeadMs !== 220) return events;
  const index = events.findIndex(event => event?.type === 'speak' && event.line === 'goodluck' && !event.moving);
  if (index < 0 || events.some(event => event?.type === 'reveal' || event?.type === 'settle')) return events;
  const step = { ...events[index], moving: { speechId: opening.speechId, planKey: opening.planKey, text: opening.text,
    cue: { after: opening.cue.after, frame: opening.cue.frame, silenceMs: opening.cue.silenceMs, audioLeadMs: 220 } } };
  return events.map((event, i) => i === index ? step : event);
}
