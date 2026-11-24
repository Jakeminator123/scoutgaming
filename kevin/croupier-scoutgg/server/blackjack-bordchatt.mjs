// The roulette's shared chat at the blackjack table (Emil 6 Nov: the roulette is good enough for production, the blackjack
// must feel like really sitting and playing with the dealer). For the dealers in CHAT_DEALERS (Astrid 2.0 first, Paow from 10 Nov with her own persona and life in
// blackjack-personas/paow/):
//   - a player's message is checked before the others see it (roulette-moderering.mjs: the word lists at once, then the
//     model); the sender sees it at once, a stopped one only the sender, with a private note, and she never answers it
//   - her reply comes from the roulette's brain (roulette-chat.mjs bordSvar) with her blackjack persona
//     (blackjack-personas/, her life in roulette-personas/astrid2/lore.json), the table's chat, the names at the table and
//     the cards on it; several messages while she talks get ONE short reply naming each player (roulette-bordchatt.mjs)
//   - she says it to the whole table on the talk track with her moving lip sync (the caller's speak); without a warm worker
//     the reply comes as text
//   - her talk goes first: a call (bust, blackjack) is said at most 2 s after its card, else not at all (CALLS_LATE)
// A question about the asker's own money (balance, last round) keeps the private table-fact path (server.mjs talkReply).
import { createBordchatt } from './roulette-bordchatt.mjs';
import { total } from '../public/game-events.js';

const dealerList = (v) => String(v).split(',').map(s => s.trim()).filter(Boolean);
export const CHAT_DEALERS = dealerList(process.env.BJ_CHAT_DEALERS ?? 'astrid2,paow');
// Kevin 24 Nov (Skorpion Live and the Betsson girl at the table chat on this machine): this module is loaded before the
// server reads its .env (server.mjs loadEnv), so a BJ_CHAT_DEALERS written there was never seen. The server calls this
// right after loadEnv: the list is replaced in place (everything holding CHAT_DEALERS sees it). A variable set when the
// server starts still wins, as loadEnv never overrides one; without either, the list stays Astrid's and Paow's.
export function chatDealersFromEnv(env = process.env) {
  if (env.BJ_CHAT_DEALERS != null) CHAT_DEALERS.splice(0, CHAT_DEALERS.length, ...dealerList(env.BJ_CHAT_DEALERS));
  return CHAT_DEALERS;
}
// Emil 6 Nov: "her talk may go over a bust or a blackjack; those calls may not be pushed more than 2 s, then she comments on
// old events: better not commented"
// Emil 6 Nov, later: "No more bets, here come the cards" (goodluck) said when she had dealt almost every card, because she
// was busy talking: skipped too unless it fits within 2 s of the round's start ("the flow of the talk matters more")
export const CALLS_LATE = Object.freeze({ ms: 2000, events: ['bust', 'dealerbust', 'blackjack', 'twentyone', 'goodluck'] });

const cardsText = (cards) => cards.filter((c) => c.r).map((c) => `${c.r}${c.s ?? ''}`).join(' ');
/** The table now, from a shared-table view, in plain words for the model. */
export function tableNow(v) {
  if (!v) return 'between rounds.';
  const names = Object.fromEntries((v.players ?? []).map((p) => [p.id, p.name]));
  const round = v.phase === 'round' ? v.round : null;
  if (!round) {
    const seated = (v.players ?? []).map((p) => p.name).filter(Boolean);
    return `between rounds, bets are open.${seated.length ? ` Seated: ${seated.join(', ')}.` : ''}`;
  }
  const phase = { insurance: 'insurance is offered', decisions: 'the players are deciding', dealer: 'the dealer is playing her hand', settled: 'the round was just settled' }[round.phase] ?? 'cards are being dealt';
  const hands = (round.hands ?? []).map((h) => {
    const shown = h.cards.filter((c) => c.r), value = total(shown), who = names[v.owners?.[h.box]] ?? 'a player';
    const res = round.phase === 'settled' && h.result != null ? (h.busted ? ', bust' : h.result > h.stake * 2 ? ', blackjack' : h.result > h.stake ? ', won' : h.result === h.stake ? ', push' : ', lost') : h.busted || value > 21 ? ', bust' : '';
    return `${who} (box ${7 - h.box}): ${cardsText(h.cards)} = ${value}${res}`;
  });
  const up = (round.dealer ?? []).filter((c) => c.r), turn = round.phase === 'decisions' ? round.hands?.[round.active] : null;
  return `${phase}. Dealer (you): ${cardsText(up) || 'no cards yet'}${up.length > 1 ? ` = ${total(up)}` : ''}. ${hands.join('; ')}.` +
    (turn ? ` It is ${names[v.owners?.[turn.box]] ?? 'a player'}'s turn (box ${7 - turn.box}).` : '') +
    // Emil 8 Nov: "that seventeen on box four is still standing strong" was heard after it had lost: before the dealer's
    // hand is played no hand is safe
    (round.phase === 'settled' ? '' : ' The dealer has not played her hand yet: never call a hand safe, strong or still standing, and never guess how it ends.') +
    ' Every hand is face up: talk about the cards as facts, never as advice or a prediction.';
}

/**
 * chat: roulette-chat.mjs made with the blackjack personas; shared: the shared table; dealerOf(room); speak(room, dealer,
 * text, lang) -> the talk {id, startAt} said with lip sync, or null (no warm worker: the caller shows the text);
 * broadcast(msg, room, except) and send(ws, msg) the room's socket.
 */
export function createBlackjackChatt({ chat, shared, dealerOf, speak, broadcast, send, chattat = () => {}, svarat = () => {}, log = console.log }) {
  const bord = createBordchatt({
    // chattat: someone wrote (her own talk waits); svarat: she has answered (the show: a message with something to build
    // on becomes her subject, blackjack-prat.mjs)
    chat, log, chattat, svarat,
    lip: {
      ledig: (room) => shared.talkUntil(room),
      async tal({ key, text, lang }) { return speak(key, dealerOf(key), text, lang); },
    },
    // namn: the dealer's name on her lines in the chat (the persona's "You are ...")
    info: (room) => { const dealer = dealerOf(room); return { dealer, lang: shared.language(room), namn: chat.namn?.(dealer) ?? 'Astrid' }; },
    spelare: (room) => { try { return (shared.snapshot(room).players ?? []).map((p) => p.name).filter(Boolean); } catch { return []; } },
  });
  return {
    handles: (dealer) => CHAT_DEALERS.includes(dealer),
    callsLate: (room) => (CHAT_DEALERS.includes(dealerOf(room)) ? CALLS_LATE : null),
    /** A player's message at a table of a chat dealer: the sender sees it at once, the others once it is checked. */
    async say(ws, text) {
      send(ws, { t: 'said', who: ws.name, text });
      const r = await bord.skicka({ key: ws.session, guest: ws.guest, namn: ws.name, text }).catch((e) => { log(`blackjack chatt: ${e.message}`); return { status: 'ok' }; });
      if (r.status === 'ok') broadcast({ t: 'said', who: ws.name, text }, ws.session, ws);
      else if (r.status === 'stoppad') send(ws, { t: 'notice', text: r.notis });
      return r;
    },
  };
}
