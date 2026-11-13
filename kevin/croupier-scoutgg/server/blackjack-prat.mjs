// The dealer (Astrid, and Paow from 10 Nov) talks on her own at the blackjack table (Emil 6 Nov, as at the roulette: roulette-prat.mjs), every line made by the
// model (roulette-chat.mjs prat, her blackjack persona) and said to the whole table with her voice and lip sync:
//   - a player who sits down is welcomed by name, "welcome back" with something she remembers when they have met (once per
//     guest per 10 min: a reload or a new box is not a new guest)
//   - when there are players at the table but nobody is chatting: a little small talk to herself, a polite question to a
//     player by name, or a joke now and then (every 45-80 s, not within 25 s of a chat message, never while she or a deal
//     is busy; while a player decides only to herself, never a question that hurries them)
// Only for active players (Emil 2 Nov, the cost rule): someone at the table made a move or wrote within 5 min; a page left
// open is not a player, so a forgotten tab never costs tokens or GPU. And only while her lip sync is up (a warm worker):
// without it she stays quiet rather than fill the chat with text. The round's result keeps the table's own cheer.
// Driven by the table's state polls (tick), no timers of its own.
import { tableNow } from './blackjack-bordchatt.mjs';

export const AKTIV_MS = 300_000;   // a player is active 5 min after a move or a chat message (Emil 2 Nov), an open page is not
const SEDD_MS = 12_000;            // a page that polled within this is at the table now
const TYST_EFTER_CHATT = 25_000;
const DEFAULT_NAME = /^(guest|visitor|player|friend|newcomer|regular)\s*\d+$/i;
/** The table's state as far as her line about it goes: the round, its phase, whose turn, how many cards each hand has. */
export const avtryck = (v) => v?.phase !== 'round' ? `mellan:${v?.roundId ?? ''}`
  : [v.roundId, v.round?.phase, v.round?.active, (v.round?.hands ?? []).map((h) => `${h.box}:${h.cards.filter((c) => c.r).length}:${h.result ?? ''}`).join(','),
     (v.round?.dealer ?? []).filter((c) => c.r).length].join('|');

/**
 * chat: roulette-chat.mjs (prat); dealer(room) -> the table's dealer; speak(room, text, lang) -> her line said with lip sync, or null (no warm worker: nothing
 * is said); worker(room) -> a lip-sync worker is warm for the table's dealer; ledig(room) -> ms when her talk track is free;
 * view(room) -> the shared table's snapshot; lang(room).
 */
// vantaInne (Emil 13 Nov, "the first thing she says to a player who comes to the table is not said properly with lip
// sync"): the welcome went out as soon as the player had a seat, and a studio link seats them the moment the page opens:
// behind the loading screen, the clips and her mouth's decoder still starting, the sound not yet allowed by the browser
// (it needs a tap). Now the page says when the player is in fact at the table (inne: the loading screen gone, the
// clips down, the sound unlocked by a tap, the tab in front; app.js, with its state question), and the welcome waits
// for that, up to 3 min. A page that never says it is not welcomed (and may be the next time it sits down).
export function createBlackjackPrat({ vantaInne = false, chat, speak, worker, ledig, view, lang = () => 'en', dealer = () => 'astrid2', log = console.log, random = Math.random, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!chat?.prat) return null;
  const bord = new Map();
  const tab = (room) => bord.get(room) ?? bord.set(room, { sedda: new Map(), inne: new Map(), chatt: 0, nasta: now() + 30_000, igang: false, halsade: new Map(), valkomnar: 0 }).get(room);
  const aktiva = (B, t = now()) => [...B.sedda.entries()].filter(([, v]) => t - v.at < SEDD_MS && t - (v.aktiv ?? 0) < AKTIV_MS);

  async function sag(room, kind, facts, farsk = () => true) {
    const B = tab(room);
    B.igang = true;
    try {
      // the table's own dealer (10 Nov: without it every table talked with Astrid's persona)
      const r = await chat.prat({ dealer: dealer(room), tableId: room, kind, facts, lang: lang(room) });
      if (r?.text && !farsk()) { log(`blackjack prat: bordet hann ändras, repliken släpps (${r.text.slice(0, 60)})`); return; }
      if (r?.text && worker(room)) await speak(room, r.text, lang(room));
    } catch (e) { log(`blackjack prat: ${e.message}`); }
    finally { B.igang = false; }
  }

  return {
    /** A guest has the game open (a state poll). Not activity. */
    sedd(room, guest) {
      if (!guest) return;
      const B = tab(room), g = B.sedda.get(guest) ?? { aktiv: 0, namn: null };
      B.sedda.set(guest, { ...g, at: now() });
    },
    /** A guest did something (a move, a chat message), with the name they play under: active for 5 min. */
    aktiv(room, guest, namn = null) {
      if (!guest) return;
      const B = tab(room), g = B.sedda.get(guest) ?? { namn: null };
      B.sedda.set(guest, { ...g, at: now(), aktiv: now(), namn: namn || g.namn || null });
    },
    /** The guest's page says the player is at the table for real (see vantaInne). */
    inne(room, guest) { if (guest) tab(room).inne.set(guest, now()); },
    /** Someone chatted: her small talk waits. */
    chattat(room) { tab(room).chatt = now(); },
    /** A player sat down: a welcome by name as soon as a worker is up (~1 min from cold), welcome back when they met. */
    async valkommen(room, guest, namn) {
      if (!guest) return;
      const B = tab(room), t = now();
      this.aktiv(room, guest, namn);
      if (t - (B.halsade.get(guest) ?? 0) < 600_000) return;
      B.halsade.set(guest, t);
      if (vantaInne) B.inne.delete(guest);   // what an earlier visit of theirs said does not count for this one
      // Beta report sv2-770 (11 Nov, only with the voice): "the dealer greets twice when you sit down". The welcome waits up
      // to 100 s for a worker (a cold GPU); meanwhile her small talk could ask the new player something ("Hi Lina, what
      // brings you here tonight?") and then the welcome came too. While a welcome is on its way she makes no small talk.
      B.valkomnar++;
      try {
        const redo = () => worker(room) && (!vantaInne || B.inne.has(guest));
        for (let i = 0; i < (vantaInne ? 360 : 50) && !redo(); i++) await sleep(vantaInne ? 500 : 2000);
        const da = B.sedda.get(guest);
        if (vantaInne && !B.inne.has(guest)) B.halsade.delete(guest);             // never came in: welcomed the next time
        if (!redo() || !da || now() - da.at > 15_000) return;                     // no worker, not inside, or the player left
        for (let i = 0; i < 40 && (B.igang || ledig(room) > now() + 4000); i++) await sleep(300);
        await sag(room, 'valkommen', { namn: da.namn, fraga: da.namn, fragaGast: guest });
      } finally {
        B.valkomnar--;
        B.nasta = Math.max(B.nasta, now() + 45_000);                              // no small talk right on top of a welcome
      }
    },
    /** On every state poll: small talk when the table is quiet. */
    tick(room) {
      const B = bord.get(room), t = now();
      if (!B) return;
      for (const [g, v] of B.sedda) if (t - v.at > 60_000 && t - (v.aktiv ?? 0) > AKTIV_MS) B.sedda.delete(g);
      const har = aktiva(B, t);
      if (!har.length || B.igang || B.valkomnar > 0 || t < B.nasta || t - B.chatt < TYST_EFTER_CHATT || ledig(room) > t || !worker(room)) return;
      let v = null;
      try { v = view(room); } catch { return; }
      if (v?.plan && v.plan.endAt > t) return;                                     // she is dealing
      const deciding = v?.phase === 'round' && v.round?.phase === 'decisions';
      if (v?.phase === 'round' && !deciding && v.round?.phase !== 'settled') return;   // insurance, her own hand
      B.nasta = t + 45_000 + random() * 35_000;
      const namn = [...new Set(har.map(([, x]) => x.namn).filter((n) => n && !DEFAULT_NAME.test(n)))];
      // a question to one of them, never while someone decides (it would hurry them); her memory of that guest goes with it
      const medNamn = har.filter(([, x]) => x.namn && !DEFAULT_NAME.test(x.namn));
      const vald = !deciding && medNamn.length && random() < 0.55 ? medNamn[Math.floor(random() * medNamn.length)] : null;
      const skamt = !vald && random() < 0.35 ? (random() < 0.7 ? 'spel' : 'annat') : null;
      // Emil 8 Nov: a line about the cards was heard after the hand had lost (the model and her talk track take seconds).
      // While players decide, the line is said only if the table is as it was and she can say it at once; a settled round
      // only until the next one is dealt
      const fore = avtryck(v);
      const farsk = () => {
        let w = null;
        try { w = view(room); } catch { return false; }
        if (deciding) return avtryck(w) === fore && ledig(room) <= now() + 1500;
        return !(w?.phase === 'round' && w.round?.phase !== 'settled' && w.roundId !== v?.roundId);
      };
      sag(room, 'smaprat', { spelare: namn, bord: tableNow(v), fraga: vald?.[1].namn ?? null, fragaGast: vald?.[0] ?? null, skamt }, farsk);
    },
    _bord: bord,   // (prov)
  };
}
