// The dealer (Astrid, and Paow from 10 Nov) talks on her own at the blackjack table (Emil 6 Nov, as at the roulette:
// roulette-prat.mjs), every line made by the model with her blackjack persona and said to the whole table with her voice
// and lip sync:
//   - a player who sits down is welcomed by name, "welcome back" with something she remembers when they have met (once per
//     guest per 10 min: a reload or a new box is not a new guest)
//   - the show (Emil 13 and 18 Nov, show-director.mjs): she hosts the table. An AUTHOR writes her next subject ahead of
//     time, the whole of it (roulette-chat.mjs amne), and this PLAYER says the next line a breath after the last one, also
//     while she deals and while players decide. One subject at a time: the chat first (a message with something to build
//     on becomes her subject), else the subject she is on to its end, else a story the chat cut off, else something new.
//     Before 18 Nov a line was made when it was to be said (model, voice and the mouth's lead: ~5 s), never while she
//     dealt and only a short one while someone decided, so at a table in play she was mostly quiet.
//     Between two subjects the table gets to breathe (the knob amnespaus_s): the pace inside a subject is a breath a
//     line, but a new subject starts only so long after the last thing she said herself (a line of hers, an answer in
//     the chat, a welcome, the round's line; not a recorded call).
//   - the round's line (rundtext): when players came out ahead, her own words about the round in place of the fixed
//     "Congratulations, …", said when the last card has landed.
// Her lines of the show never speak of a card or a hand on the felt (they are said up to half a minute after they were
// written), so nothing is checked against the table when they are said; a comment on the game so far is dropped when the
// next round has been settled.
// Only for active players (Emil 2 Nov, the cost rule): someone at the table made a move or wrote within 5 min; a page left
// open is not a player, so a forgotten tab never costs tokens or GPU. And only while her lip sync is up (a warm worker):
// without it she stays quiet rather than fill the chat with text.
// Driven by the table's state polls (tick), no timers of its own. The knobs: server/show/blackjack.json (docs/SHOW.md).
import { tableNow, chatLanguage } from './blackjack-bordchatt.mjs';
import { installningar, paus, pausSpann, amnespaus, antalOrd, slutarMedFraga, utanNamn, FRAGESORTER } from './show-director.mjs';
import { total } from '../public/game-events.js';

export const AKTIV_MS = 300_000;   // a player is active 5 min after a move or a chat message (Emil 2 Nov), an open page is not
const SEDD_MS = 12_000;            // a page that polled within this is at the table now
const TYST_EFTER_CHATT = 8_000;    // her own line waits this long after a chat message (her answer to it comes in between)
const BESTALL_FORE = 4_500;        // a line is ordered this long before it starts: her voice (~1 s) and the mouth's lead (2.5 s)
const PARKERAD_HOGST = 150_000;    // a story cut off by the chat is picked up again within this, or not at all
const DEFAULT_NAME = /^(guest|visitor|player|friend|newcomer|regular)\s*\d+$/i;
/** The table's state as far as a line about it goes: the round, its phase, whose turn, how many cards each hand has. */
export const avtryck = (v) => v?.phase !== 'round' ? `mellan:${v?.roundId ?? ''}`
  : [v.roundId, v.round?.phase, v.round?.active, (v.round?.hands ?? []).map((h) => `${h.box}:${h.cards.filter((c) => c.r).length}:${h.result ?? ''}`).join(','),
     (v.round?.dealer ?? []).filter((c) => c.r).length].join('|');

/** A settled round as the show remembers it: did she go bust, and how each named player's hand ended. */
export function rundansUtfall(v) {
  const names = Object.fromEntries((v.players ?? []).map((p) => [p.id, p.name])), r = v.round;
  return { id: v.roundId, dSprack: total((r.dealer ?? []).filter((c) => c.r)) > 21,
    hander: (r.hands ?? []).map((h) => ({ namn: names[v.owners?.[h.box]] ?? null,
      utfall: h.busted ? 'bust' : h.result > h.stake * 2 ? 'blackjack' : h.result > h.stake ? 'won' : h.result === h.stake ? 'push' : 'lost' })).filter((h) => h.namn && !DEFAULT_NAME.test(h.namn)) };
}
/** What stands out in the game so far (for her subject "the game so far"): [] = nothing worth a subject. */
export function sticker(rundor, namn) {
  const ut = [];
  if (rundor.length < 3) return ut;
  const dS = rundor.filter((r) => r.dSprack).length;
  if (dS >= 2) ut.push({ nyckel: 'dealer', text: `you have gone bust ${dS} times tonight` });
  if (dS === 0 && rundor.length >= 5) ut.push({ nyckel: 'dealer', text: 'you have not gone bust a single time tonight' });
  for (const n of namn) {
    const h = rundor.flatMap((r) => r.hander.filter((x) => x.namn === n)), vann = (x) => x.utfall === 'won' || x.utfall === 'blackjack';
    const bj = h.filter((x) => x.utfall === 'blackjack').length;
    let svit = 0; for (const x of [...h].reverse()) { if (vann(x)) svit++; else break; }
    if (bj >= 2) ut.push({ nyckel: `spelare:${n}`, text: `${n} has had ${bj} blackjacks tonight` });
    else if (svit >= 3) ut.push({ nyckel: `spelare:${n}`, text: `${n} has won the last ${svit} hands in a row` });
    else if (h.filter(vann).length >= 4 && h.filter(vann).length >= h.length * 0.6) ut.push({ nyckel: `spelare:${n}`, text: `${n} has won most of the hands they played tonight` });
  }
  return ut;
}

/**
 * chat: roulette-chat.mjs (prat, amne, borjat, sagt); dealer(room) -> the table's dealer; speak(room, text, lang, { notBefore })
 * -> her line said with lip sync, or null (no warm worker: nothing is said); worker(room) -> a lip-sync worker is warm for
 * the table's dealer; ledig(room) -> ms when her talk track is free; view(room) -> the shared table's snapshot; lang(room);
 * cfg() -> the show's knobs.
 */
// vantaInne (Emil 13 Nov, "the first thing she says to a player who comes to the table is not said properly with lip
// sync"): the welcome went out as soon as the player had a seat, and a studio link seats them the moment the page opens:
// behind the loading screen, the clips and her mouth's decoder still starting, the sound not yet allowed by the browser
// (it needs a tap). Now the page says when the player is in fact at the table (inne: the loading screen gone, the
// clips down, the sound unlocked by a tap, the tab in front; app.js, with its state question), and the welcome waits
// for that, up to 3 min. A page that never says it is not welcomed (and may be the next time it sits down).
export function createBlackjackPrat({ vantaInne = false, chat, speak, worker, ledig, view, lang = () => 'en', dealer = () => 'astrid2', cfg = () => installningar('blackjack'),
  log = console.log, random = Math.random, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!chat?.prat) return null;
  // Kevin 24 Nov ("a mode to switch to spanish"): a switching dealer's own talk follows his chat at the table, Spanish once a
  // player there asked for it (blackjack-bordchatt.mjs chatLanguage); every other dealer keeps the table's language
  const tableLang = lang;
  lang = (room) => chatLanguage(room, dealer(room), tableLang(room));
  const bord = new Map();
  const tab = (room) => bord.get(room) ?? bord.set(room, { sedda: new Map(), inne: new Map(), chatt: 0, igang: false, halsade: new Map(), valkomnar: 0,
    // the show: the lines written and not yet said (ko), the story a conversation cut off, a conversation to write, when
    // she last asked something and how many questions in a row nobody answered, the pause before her next line
    ko: [], skriver: false, skrivTidigast: 0, parkerad: null, samtal: null, sistFraga: 0, obesvarade: 0, vanta: 0, pausMs: 6_000, ankare: now(), egetSlut: 0, amnesMs: 0, tur: [], typer: [], sist: null, rundor: [], settledSedd: null }).get(room);
  const aktiva = (B, t = now()) => [...B.sedda.entries()].filter(([, v]) => t - v.at < SEDD_MS && t - (v.aktiv ?? 0) < AKTIV_MS);
  const slapp = (B, trad) => { B.ko = B.ko.filter((x) => x.trad !== trad); };
  const utanReserv = (B) => { B.ko = B.ko.filter((x) => !x.omTystRad); };

  // a welcome: made and said at once (chat.prat)
  async function sag(room, kind, facts) {
    const B = tab(room);
    B.igang = true;
    try {
      const r = await chat.prat({ dealer: dealer(room), tableId: room, kind, facts, lang: lang(room) });   // the table's own dealer
      if (r?.text && worker(room)) await speak(room, r.text, lang(room));
    } catch (e) { log(`blackjack prat: ${e.message}`); }
    finally { B.igang = false; B.egetSlut = Math.max(B.egetSlut, ledig(room), now()); }
  }

  // The author: her next subject, the whole of it, when at most one line of the one she is on is left (and at once
  // after an answer that opened a conversation). The lines wait in ko until the player says them.
  function skriv(room, B, v, har, c, t) {
    if (!chat.amne || B.skriver || t < B.skrivTidigast) return;
    const kvar = B.ko.filter((x) => !x.omTystRad).length;
    if (!B.samtal && kvar > 1) return;
    // with a pause between her subjects the next one is written when its start is near (the chat and the game as they
    // are then), not while she says the last line of this one
    if (!B.samtal && !B.parkerad && c.amnespaus_s?.max > 0 && B.sist && (kvar === 1 ? c.amnespaus_s.min >= 8 : B.egetSlut + B.amnesMs - t > 9_000)) return;
    const sam = B.samtal, park = B.parkerad;
    const fragaOk = !B.ko.some((x) => x.fraga) && t - B.sistFraga >= c.fragaVar_s * 1000 * (1 + Math.min(B.obesvarade, 3)) && t >= B.vanta;   // questions grow sparser when nobody answers
    const medNamn = new Map(har.filter(([, x]) => x.namn && !DEFAULT_NAME.test(x.namn)).map(([g, x]) => [x.namn, g]));
    const sistKo = B.ko.filter((x) => !x.omTystRad).at(-1) ?? B.sist;
    B.skriver = true;
    chat.amne({ dealer: dealer(room), tableId: room, lang: lang(room), cfg: c, kvar, samtal: sam,
      parkerad: park ? { sagda: [...park.trad.sagda], lore: park.trad.lore ?? null, utanUpptakt: Boolean(park.utanUpptakt) } : null,
      forraTyper: [...new Set([...B.typer.slice(-2), ...B.ko.map((x) => x.typ)])].slice(-2), spelare: B.tur.filter((n) => medNamn.has(n)).map((n) => ({ namn: n, guest: medNamn.get(n) })),
      onamngivna: har.length - medNamn.size, kvallen: kvallen(B, [...medNamn.keys()]), sticker: sticker(B.rundor, [...medNamn.keys()]),
      mellanRundor: v?.phase !== 'round' || v.round?.phase === 'settled', fragaOk, forra: sistKo?.say ?? null,
    }).then((r) => {
      if (!r) return;                                                   // the subject she is on has lines left
      if (B.samtal !== sam) return;                                     // the chat brought a new subject meanwhile: this one is never said
      if (sam) B.samtal = null;
      if (!r.rader?.length) { B.skrivTidigast = now() + 4_000; if (r.fel) log(`blackjack prat: ämnet blev inte skrivet (${r.fel})`); return; }
      if (r.upptar) B.parkerad = null;
      const trad = r.upptar ? park.trad : { typ: r.typ, sagda: [], lore: r.lore ?? null, amne: r };
      const av = trad.sagda.length + r.rader.length;
      r.rader.forEach((x, i) => {
        const sist = i === r.rader.length - 1, fraga = sist && FRAGESORTER.includes(r.typ) && slutarMedFraga(x.say);
        B.ko.push({ trad, typ: r.typ, nr: trad.sagda.length + i + 1, av, say: x.say, till: x.till ?? null, fraga, omTyst: fraga ? r.omTyst ?? null : null, skrivenVid: now(), rundor: B.rundor.length });
      });
      if (B.ko.at(-1).fraga) B.sistFraga = Math.max(B.sistFraga, now());
      log(`blackjack prat [${room}]: ${r.upptar ? 'historien tas upp igen' : r.typ} skrivet, ${r.rader.length} repliker på ${r.ms} ms${r.ide ? ` (${r.ide})` : ''}`);
    }).catch((e) => { B.skrivTidigast = now() + 4_000; log(`blackjack prat: ${e.message}`); }).finally(() => { B.skriver = false; });
  }

  // The player: the next line a breath after the last one. It is ordered when its start is near (her voice and the
  // mouth's lead), over a deal and over a player's decision; her talk goes first, a call (bust, blackjack) is said within
  // 2 s of its card or not at all (CALLS_LATE).
  function spela(room, B, v, har, c, t) {
    if (B.igang || !B.ko.length || t - B.chatt < TYST_EFTER_CHATT) return;
    const fas = v?.phase === 'round' ? v.round?.phase : null;
    if (fas === 'insurance' || (fas === 'dealer' && c.tystVidDoldaKortet)) return;   // insurance is offered; the drum roll while her own hand is played
    // ankare: when her talk track became free (a chat answer, a welcome and a call move it too); her line starts a pause after it
    const fri = ledig(room);
    if (fri > B.ankare) B.ankare = fri;
    // a NEW subject (not a conversation, which hangs on her answer, and not a story picked up again) waits the subject's
    // pause after the last thing she said herself; inside a subject the next line comes a breath after the last
    const r0 = B.ko[0], nytt = B.amnesMs > 0 && B.sist && !r0.omTystRad && !r0.trad.borjad && r0.typ !== 'samtal';
    const start = Math.max(nytt ? Math.max(B.egetSlut + B.amnesMs, B.ankare + (pausSpann(c.pratmangd)?.[0] ?? 1500)) : B.ankare + B.pausMs, B.vanta, t);
    if (start - t > BESTALL_FORE) return;
    const r = B.ko.shift();
    B.igang = true;
    Promise.resolve(speak(room, r.say, lang(room), { notBefore: start })).then((talk) => {
      if (!talk) { B.ko.unshift(r); B.vanta = now() + 3_000; return; }   // no warm worker just now: the line waits
      if (!r.omTystRad) {
        if (!r.trad.borjad) {                                            // the subject has begun: what it was built from is used up
          r.trad.borjad = true; B.typer.push(r.typ); B.typer = B.typer.slice(-12);
          B.amnesMs = amnespaus(c, random);                              // (the pause before the subject after this one)
          chat.borjat?.({ dealer: dealer(room), tableId: room, amne: r.trad.amne, gaster: har.map(([g]) => g) });
        }
        r.trad.sagda.push(r.say);
      } else B.obesvarade++;
      chat.sagt?.({ dealer: dealer(room), tableId: room, text: r.say });
      B.sist = r; B.egetSlut = Math.max(B.egetSlut, ledig(room), now());
      if (r.till) B.tur = [...B.tur.filter((n) => n !== r.till), r.till];   // the one she just talked to is last in turn
      if (r.fraga) {
        // a question: she waits for the answer; when nobody has written by then she says the line written for that
        B.sistFraga = now(); B.pausMs = c.svarstid_s * 1000;
        if (r.omTyst) B.ko.unshift({ trad: r.trad, typ: r.typ, nr: r.nr, av: r.av, say: r.omTyst, till: null, fraga: false, omTystRad: true, senast: Math.max(ledig(room), now()) + c.svarstid_s * 1000 + 8_000, skrivenVid: r.skrivenVid, rundor: r.rundor });
      } else B.pausMs = paus(c.pratmangd, random);
    }).catch((e) => { log(`blackjack prat: ${e.message}`); }).finally(() => { B.igang = false; });
  }

  // the evening so far, as facts for the author: her own busts and the named players' wins (never their losses)
  function kvallen(B, namn) {
    if (!B.rundor.length) return null;
    const dS = B.rundor.filter((r) => r.dSprack).length;
    const rad = namn.map((n) => { const h = B.rundor.flatMap((r) => r.hander.filter((x) => x.namn === n)), w = h.filter((x) => x.utfall === 'won' || x.utfall === 'blackjack').length, bj = h.filter((x) => x.utfall === 'blackjack').length;
      return w ? `${n}: ${w} hand${w > 1 ? 's' : ''} won${bj ? `, ${bj} of them with a blackjack` : ''}` : null; }).filter(Boolean);
    return [`You have gone bust ${dS} time${dS === 1 ? '' : 's'} tonight.`, ...rad].join('\n');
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
    /** Someone chatted: her own line waits (her answer comes in between), and nobody needs the line for a question left unanswered. */
    chattat(room) { const B = tab(room); B.chatt = now(); utanReserv(B); },
    /**
     * She has answered in the chat (the shared chat, roulette-bordchatt.mjs). namn: the player she answered (null: several);
     * text: what they wrote; svar: what she said; more: the chat's brain found something to stay on.
     * A message with something to build on becomes her subject: what was written is dropped, a story she was in the
     * middle of waits. A laugh or a short answer gets its answer only, and she goes on where she was. An answer of hers
     * that ends on a question: she waits for the reply.
     */
    svarat(room, { namn = null, text = '', svar = '', more = false } = {}) {
      const B = bord.get(room);
      if (!B) return;
      const t = now(), c = cfg();
      B.obesvarade = 0; utanReserv(B); B.pausMs = paus(c.pratmangd, random); B.egetSlut = Math.max(B.egetSlut, ledig(room), t);
      if (slutarMedFraga(svar)) { B.vanta = Math.max(ledig(room), t) + c.svarstid_s * 1000; B.sistFraga = t; return; }
      if (!more || !namn || DEFAULT_NAME.test(namn) || antalOrd(text) < 5) return;   // a few words in the chat are a reaction, not a subject
      const pagaende = B.ko.find((x) => !x.omTystRad)?.trad ?? null;
      if (pagaende?.typ === 'historia' && pagaende.sagda.length > 0) B.parkerad = { trad: pagaende, vid: t };
      B.ko = [];
      B.samtal = { vem: namn, text, svar };
    },
    /**
     * The round's line in place of the fixed "Congratulations, …" (Emil 18 Nov): written when the server knows how the
     * round ends (the table's plan is made then), in her own words, with the winners' names. → the line, or null (the
     * knob is off, the model was slow or said something the guards stop: the fixed line is said).
     */
    async rundtext(room, names, language, ms = 1_800) {
      if (!cfg().rundreplik || !names?.length) return null;
      try {
        await sleep(30);                                                 // (the table saves the round it is settling)
        const v = view(room);
        if (v?.phase !== 'round' || v.round?.phase !== 'settled') return null;
        const r = await Promise.race([chat.prat({ dealer: dealer(room), tableId: room, kind: 'runda', lang: language, facts: { bord: tableNow(v), vinnare: names } }), sleep(ms).then(() => null)]);
        if (r?.text) { const B = tab(room); B.egetSlut = Math.max(B.egetSlut, now() + 5_000); }   // (she says it in a moment)
        return r?.text ?? null;
      } catch (e) { log(`blackjack prat: ${e.message}`); return null; }
    },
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
      // brings you here tonight?") and then the welcome came too. While a welcome is on its way she says nothing of her own.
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
        B.pausMs = paus(cfg().pratmangd, random);   // her show goes on a breath after the welcome
      }
    },
    /** On every state poll: the show goes on while players are active. */
    tick(room) {
      const B = bord.get(room), t = now();
      if (!B) return;
      for (const [g, v] of B.sedda) if (t - v.at > 60_000 && t - (v.aktiv ?? 0) > AKTIV_MS) B.sedda.delete(g);
      const har = aktiva(B, t), c = cfg();
      if (!har.length || B.valkomnar > 0 || !worker(room) || !pausSpann(c.pratmangd)) return;
      let v = null;
      try { v = view(room); } catch { return; }
      // the game so far: every settled round once
      if (v?.phase === 'round' && v.round?.phase === 'settled' && B.settledSedd !== v.roundId) { B.settledSedd = v.roundId; try { B.rundor.push(rundansUtfall(v)); B.rundor = B.rundor.slice(-40); } catch { /* an odd view */ } }
      // the named players here now, in the order she turns to them: new ones first, the one she just talked to last
      const namn = [...new Set(har.map(([, x]) => x.namn).filter((n) => n && !DEFAULT_NAME.test(n)))];
      B.tur = [...namn.filter((n) => !B.tur.includes(n)), ...B.tur.filter((n) => namn.includes(n))];
      // what was written and no longer holds: a line to a player who has left (the name is taken out where it only called
      // for attention), a comment on the game when the next round is settled, the line for a question long past
      for (const r of [...B.ko]) {
        if (!B.ko.includes(r)) continue;
        if (r.till && !namn.includes(r.till)) { const ny = r.typ !== 'spelarna' && r.typ !== 'samtal' ? utanNamn(r.say, r.till) : null; if (ny) { r.say = ny; r.till = null; } else slapp(B, r.trad); }
        else if (r.typ === 'kvallen' && (r.rundor !== B.rundor.length || t - r.skrivenVid > 75_000)) slapp(B, r.trad);
        else if (r.senast && t > r.senast) B.ko = B.ko.filter((x) => x !== r);
      }
      if (B.parkerad && t - B.parkerad.vid > PARKERAD_HOGST) B.parkerad = null;
      skriv(room, B, v, har, c, t);
      spela(room, B, v, har, c, t);
    },
    _bord: bord,   // (prov)
  };
}
