// The show's director (Emil 13 Nov: "the dealer must be more like a radio host or a game-show host: only short moments
// where she does not talk, stories, comments on the action; fun, interactive, never repetitive"). For the blackjack and
// the roulette.
//
// 13 Nov: one line at a time, each of a segment drawn by the director, written when it was to be said.
// 18 Nov (Emil, after reading that as a script: "people do not talk like that": a story, a fact, a question, the story
// again): an AUTHOR and a PLAYER.
//   - The author (roulette-chat.mjs amne, show-forfattare.mjs) writes her next SUBJECT ahead of time, the whole of it in
//     one call: a story from its first line to its punchline, a moment with one player, a fact and what she makes of it.
//   - The player (blackjack-prat.mjs, roulette-prat.mjs) says the next line a breath after the last one, also while she
//     deals and while players decide. Nothing of it is recorded: every line is written for this table, tonight.
// ONE SUBJECT AT A TIME, as a person talks:
//   1. A player wrote something to build on in the chat: THAT is the subject. She answers and stays in the conversation.
//      (A laugh or a short answer gets its answer only; then she goes on where she was.)
//   2. Else she finishes the subject she is on. A story is told from its beginning to its end.
//   3. A story that a conversation cut off is picked up again when the conversation is over (one story waits at most).
//   4. Only when she has nothing to build on does she start something new, drawn from the mix.
// The rules here need no model: what the knobs mean, which subject is next, when a line may start. Pure functions.
// The knobs: server/show/blackjack.json and roulette.json, explained in docs/SHOW.md.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const HAR = import.meta.dirname;
const GRUND = {
  pratmangd: 80, repliklangd: { min: 8, max: 18 }, tillSpelare: 0.6, tradlangd: { min: 2, max: 5 },
  mix: { historia: 20, spelarna: 25, kvallen: 10, kuriosa: 10, skamt: 15, bordsfraga: 10, fundering: 10 },
  amnespaus_s: { min: 0, max: 0 }, fragaVar_s: 60, svarstid_s: 6, tystVidDoldaKortet: true, rundreplik: true, perRunda: null, svepAndning_s: 0.5,
};
const last = new Map();   // file -> { at (checked), mtime, cfg }
/** The knobs of a game (server/show/<game>.json over the defaults), read again when the file changes. */
export function installningar(game, { dir = path.join(HAR, 'show'), now = Date.now } = {}) {
  const fil = path.join(dir, `${game}.json`), l = last.get(fil), t = now();
  if (l && t - l.at < 10_000) return l.cfg;
  let mtime = 0, cfg = l?.cfg ?? GRUND;
  try { mtime = statSync(fil).mtimeMs; if (mtime !== l?.mtime) cfg = { ...GRUND, ...JSON.parse(readFileSync(fil, 'utf8')) }; } catch { cfg = l?.cfg ?? GRUND; }
  last.set(fil, { at: t, mtime, cfg });
  return cfg;
}

/** pratmangd 0-100 -> the pause between two lines of hers, [least, most] in ms; null: she says nothing of her own. */
const ANKARE = [[1, [60, 120]], [20, [15, 30]], [40, [6, 12]], [60, [3, 6]], [80, [1.5, 3]], [100, [0.8, 1.5]]];
export function pausSpann(pratmangd) {
  const p = Math.max(0, Math.min(100, Number(pratmangd) || 0));
  if (p < 1) return null;
  for (let i = 1; i < ANKARE.length; i++) {
    const [a, A] = ANKARE[i - 1], [b, B] = ANKARE[i];
    if (p <= b) { const k = (p - a) / (b - a); return [(A[0] + (B[0] - A[0]) * k) * 1000, (A[1] + (B[1] - A[1]) * k) * 1000]; }
  }
  return ANKARE.at(-1)[1].map((x) => x * 1000);
}
/** ms of quiet after a line before her next one starts: a breath, not a silence. */
export const paus = (pratmangd = 80, random = Math.random) => { const s = pausSpann(pratmangd); return s ? Math.round(s[0] + random() * (s[1] - s[0])) : Infinity; };

/**
 * ms of quiet before a NEW subject of hers starts (the knob amnespaus_s), counted from the last thing she said herself;
 * 0: the knob is off. Emil 18 Nov, after an evening at the table: "she talks my ear off. I like the pace once she has
 * started a story or a subject, but there must be much more of a pause between subjects, questions and jokes."
 */
export const amnespaus = (cfg, random = Math.random) => { const a = cfg?.amnespaus_s; return a?.max > 0 ? Math.round((a.min + random() * (a.max - a.min)) * 1000) : 0; };

/** About how long a line of that many words takes her to say (ms). Freja, measured 3 Nov: 19 words in 7.8 s. */
export const taltid = (ord) => Math.round(ord / 2.44 * 1000 + 300);
export const antalOrd = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length;
export const slutarMedFraga = (s) => /\?["”']?\s*$/.test(String(s ?? ''));

/** The subjects she can start on her own (the mix). 'samtal' (a conversation) is born from the chat only. */
export const INSLAG = Object.freeze(['historia', 'spelarna', 'kvallen', 'kuriosa', 'skamt', 'bordsfraga', 'fundering']);
/** The subjects whose last line may be a question to the players. */
export const FRAGESORTER = Object.freeze(['spelarna', 'bordsfraga', 'samtal']);

/**
 * How many lines a subject of that sort may have: { a, b } (least, most). The author chooses within it: as many as the
 * subject carries, never padding. tradlangd { min, max } (the knob), mid = (min + max) / 2 rounded down:
 *   historia (a story)                     mid … max    (3-5 with 2-5)
 *   spelarna (a moment with a player), kuriosa (a fact)   min … mid    (2-3)
 *   samtal (a conversation from the chat)  1 … mid      (1-3: it ends when there is no more to say)
 *   bordsfraga (a question to the table)   min          (2: why she asks, then the question)
 *   skamt, fundering, kvallen (the game so far)           1 … min      (1-2)
 * perRunda (the roulette): so many lines fit in the gap before the next "No more bets". A subject is said in one sweep
 * there, so it is no longer than that. A story that fits is told whole; only when the gap holds fewer lines than a story
 * needs is it told in two halves with the throw between them (the first half ends on a hook).
 */
export function tradSpann(typ, tradlangd, perRunda = null) {
  const { min, max } = tradlangd, mitten = Math.max(min, Math.floor((min + max) / 2));
  const s = typ === 'historia' ? { a: mitten, b: max } : typ === 'spelarna' || typ === 'kuriosa' ? { a: min, b: mitten } : typ === 'samtal' ? { a: 1, b: mitten } : typ === 'bordsfraga' ? { a: min, b: min } : { a: 1, b: min };
  if (!perRunda) return s;
  if (typ === 'historia' && perRunda < s.a) return { a: Math.min(s.b, perRunda + 1), b: Math.min(s.b, perRunda * 2) };
  return { a: Math.min(s.a, perRunda), b: Math.min(s.b, perRunda) };
}

/**
 * Which subject the author writes next, or null (the subject she is on has lines left).
 *   kvar        lines of the subject she is on that are written and not yet said
 *   parkerad    a story a conversation cut off: { sagda: [...] } (or null)
 *   samtal      { vem, text, svar }: a player wrote something to build on and she has answered (else null)
 *   mix         { sort: weight }: what she starts when she has nothing to build on
 *   forraTyper  the sorts of the two subjects before (the same sort never comes again until two others have been)
 *   harKvall    a comment on the game may be written now (something stands out, the table is between two rounds);
 *               kvallFaktor: so much heavier it weighs then, as it may only be written part of the time
 *   fragaOk     she may ask a question now (they are sparse: the knob fragaVar_s)
 *   kan         { spelarna, historia, kuriosa }: there is something to build the subject from
 * → null | { lage: 'ny', typ } | { lage: 'ny', typ: 'samtal', samtal } | { lage: 'ateruppta', trad: parkerad }
 */
export function nastaTrad({ kvar = 0, parkerad = null, samtal = null, mix, forraTyper = [], harKvall = true, kvallFaktor = 1, fragaOk = true, kan = {}, random = Math.random }) {
  if (samtal) return { lage: 'ny', typ: 'samtal', samtal };
  if (kvar > 1) return null;
  if (parkerad) return { lage: 'ateruppta', trad: parkerad };
  const vikt = (n) => (mix[n] ?? 0) * (n === 'kvallen' ? kvallFaktor : 1);
  const val = INSLAG.filter((n) => vikt(n) > 0 && !forraTyper.includes(n) && kan[n] !== false && !(n === 'kvallen' && !harKvall) && !(n === 'bordsfraga' && !fragaOk));
  let typ = 'fundering';
  if (val.length) { let r = random() * val.reduce((s, n) => s + vikt(n), 0); typ = val.at(-1); for (const n of val) if ((r -= vikt(n)) < 0) { typ = n; break; } }
  return { lage: 'ny', typ };
}

/**
 * The first words of a new subject. The author is asked to begin straight in, but a stock bridge ("Speaking of …,",
 * "Anyway,") comes now and then, and the second time in an evening it is heard. The same bridge as in one of the latest
 * subjects is taken off. text: the subject's first line; tidigare: the keys of the latest bridges (filled in here).
 */
const OVERGANGAR = [['speaking', /^(?:speaking|talking) of [^,.!?]{2,48}, */i], ['anyway', /^anyway,? */i], ['nowthen', /^now then,? */i], ['youknow', /^you know,? */i], ['well', /^well,? */i], ['so', /^so,? */i]];
export function putsaOppning(text, tidigare = []) {
  // (a bridge at the very start is no name: "Anyway, …")
  const namn = OVERGANGAR.some(([, re]) => re.test(text)) ? null : /^(\p{Lu}\p{L}+), /u.exec(text), kropp = namn ? text.slice(namn[0].length) : text;
  const minns = (k) => { tidigare.push(k); if (tidigare.length > 12) tidigare.shift(); };
  for (const [nyckel, re] of OVERGANGAR) {
    const m = re.exec(kropp);
    if (!m) continue;
    const forr = tidigare.includes(nyckel);
    minns(nyckel);
    if (!forr) return text;
    const rest = kropp.slice(m[0].length);
    if (antalOrd(rest) < 4) return text;
    return (namn ? namn[0] : '') + (namn ? rest : rest[0].toUpperCase() + rest.slice(1));
  }
  minns('-');
  return text;
}

/**
 * The line without the name it is said to ("Sara, they …", "…, Sara.", "…, Sara, …"), or null when the name carries the
 * sentence. For a player who has left: a story does not lose a line because a name stood in it.
 */
export function utanNamn(text, namn) {
  const n = String(namn).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const s = String(text).replace(new RegExp(`^${n}, (\\p{L})`, 'u'), (_, c) => c.toUpperCase()).replace(new RegExp(`, ${n}([.!?…]|$)`, 'gu'), '$1').replace(new RegExp(`, ${n},`, 'gu'), ',');
  return new RegExp(`(?<!\\p{L})${n}(?!\\p{L})`, 'u').test(s) ? null : s;
}
