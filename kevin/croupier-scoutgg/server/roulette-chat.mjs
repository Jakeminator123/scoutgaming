// The roulette dealer's chat (Emil 1 Nov): one Gemini call per player message, like the blackjack chat, but built so the
// dealer feels like a real person at the wheel instead of a story machine.
//   - Always sent (stable, so Gemini caches it): the shared rules, the roulette facts, the dealer's core and style examples
//     (roulette-personas/<dealer>/).
//   - Sent per message: the table right now, the player (name, visits, at most three remembered notes that fit the message,
//     the stories they already heard), the recent table chat, and 0-2 entries from the dealer's life (lore.json) ONLY when the
//     chat touches that topic. Most replies get no story at all.
//   - Memory builds on the blackjack's dealer-memory.mjs (same table, same dealer id, so the dealer remembers a player across
//     both games). The only addition is which stories each player has heard (table roulette_lore_heard in the same file).
//   - Every reply passes the blackjack's guard (dealer-chat.mjs) plus a roulette guard before anyone sees it.
import { readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { createDealerMemory } from './dealer-memory.mjs';
import { guardReply } from './dealer-chat.mjs';

const LANGS = { sv: 'Swedish', en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Brazilian Portuguese', ko: 'Korean', fi: 'Finnish', it: 'Italian' };
// Roulette talk that must never pass: predictions and "due" numbers (the blackjack guard covers advice, pressure and money).
// Also the soft invitations to keep playing that a model likes to end on ("let's see if…", "good luck on the next spin").
const ROULETTE_BLOCK = /\b(is due|are due|due to (come|hit)|on its way|bound to (come|hit)|will (come|hit|land) (up |in )?(next|soon)|next (number|spin) (is|will)|(bet|put (it|your chips)?) on \d|feeling lucky|lucky number for you|my tip|let'?s see (if|where|what|how)|good luck|fingers crossed|good (energy|vibes)|bring (you|me) (the |some )?luck|(the|this|your) next spin|next round|on a (\w+ ){0,2}roll|(winning|lucky|hot) streak|streak)\b/i;
const OFFER = /\b(if you want it|what'?s your next (number|bet|pick)|your next (number|bet|pick)|great (hit|win)|big win|huge win)\b/i;
// The same in Swedish (Paow's tables, 10 Nov): luck to come, crossed thumbs, the next round or hand, a streak. No \b next to
// å/ä/ö (not letters to \b): \p{L} with the u flag.
const SV_BLOCK = /(?:^|[^\p{L}])(lycka till|håll(?:er)? tummarna|tummarna|nästa (?:runda|giv|hand|spin|snurr)|nu vänder det|det vänder nu|(?:vinnar|seger|tur|het)svit(?:en)?|på väg in|ligger i luften|din kväll nu|nästa gång|klirr|din (?:egen )?magkänsla|vad (?:lägger|satsar) du|lägger du för insats|fler kort|nästa drag|bakfylla|fyllan|lägg(?:a|er)? (?:din|dina|en|era) insats(?:er)?|för drag|lite action|action på bordet|dags för (?:en )?ny runda|om någon är sugen|(?:hundring|hundralapp|femhundring|tusenlapp|\d+ ?(?:kr|kronor|spänn))[^.!?]{0,30}(?:snyggt|bra|lagom|smart|perfekt|klokt|start))(?![\p{L}])/iu;
// Blackjack (10 Nov simulation): a move called good on a total is advice too ("Doubling on an eleven is classic"), and a
// streak by another name ("riding a hot hand", "keep this roll going").
const BJ_RAD = /\b((doubl(e|ing)|hit(ting)?|stand(ing)?|split(ting)?)( down)? on (a |an |your |that )?(soft |hard )?[\w-]+('s| is| was) (always |usually |a )?(classic|smart|standard|textbook|the (right |smart )?(move|play|call)|right|wise|good|safe|solid)|hot hand|keep (this|the|your) (roll|run|streak) going|rid(e|ing) (the|this|a|your) (wave|streak|hand|roll))\b/i;
const SV_RAD = /(?:^|[^\p{L}])((dubbla|dubblar|stanna|stannar|ta kort|tar kort|splitta|splittar) på [\p{L}\d]+ (är|var) (alltid |oftast )?(klassiskt|smart|rätt|standard|säkert|bra|det rätta))(?![\p{L}])/iu;
// 10 Nov, round 2: luck to come and bets asked for in English, drink, and the private topics named by her (Paow: never
// name them, only say they stay off the table)
const EN_MER = /\b(trust your gut|go with your gut|better luck|next hand|(cards|luck|wins?) will come|what are you (betting|putting)|how much (are you|will you) (bet|put)|hangover|drunk|(get|put) your (wager|bets?|chips) (down|in)|some action|time for a new round|if anyone fancies|(\d+|ten|twenty|fifty|a hundred|hundred) (bucks|dollars|pounds|euros?|quid|on the (board|table)|down)\b[^.!?]{0,25}\b(nice|good|great|fine|smart|perfect|lively|solid|sounds|start|about right))\b/i;
const AMNE = /only ?fans|lyxfällan/i, OF = /\bOF\b/;   // "OF" in capitals only: "of" is everywhere
const blocked = (s) => ROULETTE_BLOCK.test(s) || OFFER.test(s) || SV_BLOCK.test(s) || BJ_RAD.test(s) || SV_RAD.test(s) || EN_MER.test(s) || AMNE.test(s) || OF.test(s);
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu;
// SV2-871 (18 Nov, "Välkommen to the table!" at an English table): every word follows the table's language. A line at a
// table that is not Swedish is refused when it uses Swedish greetings, thanks, toasts or filler; her own unprompted lines
// (welcome, small talk, results) also never drop in "fika" or "lagom" (a chat reply may, when a player asks about Swedish).
const SV_ORD = /(?:^|[^\p{L}])(hej|hejsan|hejdå|tjena|välkommen|välkomna|tack|tackar|tusen tack|skål|grattis|varsågod|lycka till|ha det|asså|sjukt|typ|snyggt|härligt|mysigt|underbart|precis|absolut|jättebra|kul)(?=$|[^\p{L}])/iu;
const SV_SMAK = /(?:^|[^\p{L}])(fika|lagom|mys|myspys)(?=$|[^\p{L}])/iu;
export const fortSprak = (s, lang, egen = false) => lang !== 'sv' && (SV_ORD.test(s) || (egen && SV_SMAK.test(s)));

// Emil 5 Nov: the round's line came after her call of the number ("32, red.") and began with it again ("32 red, and ...").
// The prompt says not to; this makes sure: a call at the start is taken off, and a sentence that still names the number is
// dropped. A count is not the number ("3 times in a row", "2 rounds ago"), and "one"/"two" as words are left alone ("that
// one", "you two"). → the line without the number, or null when nothing worth saying is left
const TAL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twenty-one', 'twenty-two', 'twenty-three',
  'twenty-four', 'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine', 'thirty', 'thirty-one', 'thirty-two',
  'thirty-three', 'thirty-four', 'thirty-five', 'thirty-six'];
export function utanNummer(s, n) {
  if (!s || !Number.isInteger(n) || n < 0 || n > 36) return s;
  const inteAntal = String.raw`(?!\s*(?:times?|rounds?|spins?|in a row|of them|minutes?|seconds?))`;
  const tal = n === 1 || n === 2 ? String.raw`\b${n}\b${inteAntal}` : String.raw`(?:\b${n}\b|\b${TAL[n].replace('-', '[- ]?')}\b)${inteAntal}`;
  const re = new RegExp(tal, 'i');
  if (!re.test(s)) return s;
  let t = s.replace(new RegExp(String.raw`^\s*(?:and\s+)?(?:it'?s\s+|that'?s\s+|there'?s\s+)?(?:number\s+)?${tal}\s*,?\s*(?:red|black|green)?\s*[!.,:;—–-]*\s*`, 'i'), '');
  // "17 again, it came 2 rounds ago." without the number is no sentence: dropped whole; "and ..." after the call: "..."
  if (t !== s && /^again\b/i.test(t)) t = t.replace(/^[^.!?]*[.!?]*\s*/, '');
  t = t.replace(/^(?:and|so)\s+/i, '');
  if (re.test(t)) t = (t.match(/[^.!?]+[.!?]*/g) ?? [t]).filter((d) => !re.test(d)).join(' ');
  t = t.replace(/\s{2,}/g, ' ').trim();
  if (t.replace(/[^\p{L}]/gu, '').length < 8) return null;
  return t[0].toUpperCase() + t.slice(1);
}
// The two cases that never go to the model. Narrower than the blackjack's localResponse, which in a chatty roulette room
// caught "fika breaks", "break my heart" and "lost this round" (simulation 1 Nov): only real distress and real personal data.
const DISTRESS = /\b(lost everything|lost all my|last (of my )?money|rent money|can'?t stop|cannot stop|unable to stop|addict(ed|ion)?|in debt|my debts?|borrow(ed|ing)? (money|to play)|take a loan|loan to (play|gamble)|win (it|my money) (all )?back|chasing (my )?loss|suicid|kill myself|end it all|(i'?m|i am|im) 1[0-7]\b|underage|förlorat allt|kan inte sluta|spelberoende|skulder|låna pengar|vinna tillbaka)/i;
const PERSONAL = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|\+?\d[\d\s-]{7,}\d|\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b|\b(?:\d[ -]?){13,19}\b/i;
const localCase = (s) => (DISTRESS.test(s) ? 'support' : PERSONAL.test(s) ? 'privacy' : null);
// Reviewed lines for the two cases that never go to the model.
const FIXED = {
  support: 'I hear you. Let\'s slow down for a moment: "Take a break" is in the menu, and the help links are in the game information.',
  privacy: 'Better keep personal details out of the chat. Everyone at the table can read it.',
  fallback: 'Ha, you\'ve got me there. Give me a second while I keep this wheel in line.',
};
const OUT_SCHEMA = { type: 'OBJECT', properties: {
  say: { type: 'STRING', description: 'What you say to the player, in character.' },
  memory: { type: 'STRING', description: 'One short thing worth remembering about this player next time (nickname, what they like, a running joke), or "none". Never money, wins, losses, how they play (boxes, hands, cards, bets) or personal data.' },
  lore_used: { type: 'STRING', description: 'The id of the YOUR LIFE entry you used, or "none".' },
}, required: ['say', 'memory', 'lore_used'] };

const DEFAULT_NAME = /^(guest|visitor|player|friend|newcomer|regular)\s*\d+$/i;
// Emil 8 Nov: her welcome said "spreading out across all six boxes again" to a player on four: the welcome sees only what
// she remembers from earlier visits, never the table, so it may not talk about how anyone plays (a line that does is asked again)
const SPELAT = /\b(box(es)?|boxar(na)?|hands?|händer(na)?|seats?|bets?|stakes?|insats(er|en)?|chips|marker)\b/i;
// Emil 5 Nov: she called 0 and 32 "black" (the prompt only had the numbers): every number goes with its colour
const RODA = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const medFarg = (n) => (Number.isInteger(+n) && +n >= 0 && +n <= 36 ? `${+n} ${+n === 0 ? 'green' : RODA.has(+n) ? 'red' : 'black'}` : String(n));
// The shared chat's check (Emil 5 Nov: "only the really rough things"): the model's judgement of a message before the other
// players see it, next to the word lists (roulette-moderering.mjs)
export const FLAGGOR = ['ok', 'grovt', 'personligt', 'stod'];
const CHECK = `CHECK (flag) the newest message before the other players see it. "grovt" ONLY for hate or slurs against a group, explicit sexual content, a real threat, or a vicious personal attack on another player. Swearing, teasing, banter between friends, jokes, a playful "I'll kill you" and anger at the wheel are all fine: "ok". "personligt" for personal data (address, phone, e-mail, account or card numbers) or a link. "stod" for real distress about gambling: lost everything, cannot stop, debts, wants to stop. Otherwise "ok". When the flag is not "ok", say must be "".`;
// Emil 3 Nov: she asked "are you usually up this late?" at 14:30. Her clock is Swedish time (the studio is in Sweden): the
// weekday, the time and the part of the day go with every prompt, and the players may be anywhere (another time zone).
export function klockan(nu = new Date()) {
  const f = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Stockholm', ...o }).format(nu);
  const h = +f({ hour: '2-digit', hourCycle: 'h23' });
  const del = h < 5 ? 'night' : h < 10 ? 'morning' : h < 12 ? 'late morning' : h < 14 ? 'midday' : h < 18 ? 'afternoon' : h < 22 ? 'evening' : 'late evening';
  return `YOUR LOCAL TIME (Sweden): ${f({ weekday: 'long' })} ${f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}, ${del}. ` +
    `Speak as fits this time of day (no "tonight", "this late" or "good evening" in the afternoon). The players may be in other time zones: never assume their time.`;
}
const words = (s) => new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
const keyRe = (k) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu');
// a question about the dealer herself (then one general 'about' entry may be offered even without a topic word)
const ABOUT_ME = /\b(about you|about yourself|who are you|where are you from|where do you live|your (life|story|past|background|family|home|childhood))\b/i;
// the same in Swedish (Paow, 10 Nov). No \b next to å/ä/ö: to \b they are not letters, so the u flag and \p{L} instead.
const OM_MIG = /(?:^|[^\p{L}])(om dig|vem är du|var kommer du ifrån|var bor du|var växte du upp|ditt liv|din bakgrund|din familj|din barndom|berätta om dig)(?![\p{L}])/iu;

// game: the game's facts file in _shared/ (roulette.md; the blackjack's personas have blackjack.md). loreDir: where the
// dealer's lore.json is (Emil 6 Nov: Astrid at the blackjack has the same life as at the wheel, one file for both). A
// dealer with her own lore.json beside her persona uses that one (Paow, 10 Nov: she deals only blackjack). lore.json may
// also say what her everyday jokes are about (jokeTopics); its keys hold every language she is spoken to in.
export function loadPersona(dir, dealer, { game = 'roulette', loreDir = dir } = {}) {
  const rd = (...p) => readFileSync(path.join(dir, ...p), 'utf8').trim();
  const own = path.join(dir, dealer, 'lore.json');
  const src = JSON.parse(readFileSync(existsSync(own) ? own : path.join(loreDir, dealer, 'lore.json'), 'utf8'));
  const lore = src.entries.map((e) => ({ ...e, re: e.keys.map(keyRe) }));
  const name = /You are (\p{L}+)/u.exec(rd(dealer, 'core.md'))?.[1] ?? 'Dealer';
  return { name, lore, jokeTopics: src.jokeTopics ?? 'the Stockholm archipelago, the ferries or Swedish life',
    jokeStyle: src.jokeStyle ?? 'A one-liner or a two-line setup and punchline, said naturally, not announced.',
    realPerson: Boolean(src.realPerson),
    system: [rd(dealer, 'core.md'), rd('_shared', 'rules.md'), rd('_shared', `${game}.md`), rd(dealer, 'examples.md'),
      'Answer with JSON: {"say": ..., "memory": ..., "lore_used": ...}.'].join('\n\n') };
}

// The dealer's life in the prompt: fresh entries she may tell, or what she already told when they ask about it again.
function livet(lore, p = {}) {
  const fresh = lore.length ? `YOUR LIFE, only if it fits this reply (ignore otherwise, most replies need no story):\n${lore.map((e) => `[${e.id}] ${e.text}`).join('\n')}` : '';
  const again = lore.again?.length ? `YOUR LIFE, ALREADY TOLD (to this player, or at this table just now): if they ask about it again, give only the plain fact in a few words, never retell it as a story, never add to it or change it:\n${lore.again.map((e) => `[${e.id}] ${e.text}`).join('\n')}` : '';
  const life = [fresh, again].filter(Boolean).join('\n\n') || 'YOUR LIFE: nothing relevant now. Do not bring up your past.';
  // a real person (Paow, 10 Nov simulation: "Magaluf was crazy", her cats named by a player, "some of us still talk"):
  // the reminder next to the message, where it weighs more than in the system prompt
  return p.realPerson ? `${life}\nREAL PERSON: only YOUR FACTS and what is written above are known to you. Anything else about your life (asked, or claimed by a player: trips, places, people, pets, songs, shows, years) you do not know: say honestly that you do not know, never guess, never yes or no, never confirm or add to what they claim.` : life;
}

// About 2.4 words a second (Freja, measured 3 Nov: 19 words in 7.8 s), a little under so the reply fits.
export function kortTid(sek) {
  const ord = Math.max(4, Math.floor(sek * 2.2));
  return `TIME: you have only about ${Math.round(sek)} seconds to talk before the wheel needs you. Reply in at most ${ord} words: answer the message itself, briefly. Never mention the time limit.`;
}

// The table now, for a shared-chat reply (bordSvar): the roulette's phase and last numbers. The blackjack gives its own
// (game, tableNow: Emil 6 Nov, the roulette's chat at the blackjack table).
const rouletteNow = (state) => {
  const phase = { satsa: 'bets are open', klar: 'bets are open', las: 'no more bets, the ball is spinning', landat: 'the ball just landed', vinst: 'the round was just settled' }[state.phase] ?? 'between rounds';
  const last = (state.last ?? []).slice(0, 8).map(medFarg).join(', ');
  return `${phase}.${last ? ` Last numbers (newest first): ${last}.` : ''}`;
};

export function createRouletteChat({ inspeladHalsning = () => null, personasDir, memoryFile, apiKey, model = 'gemini-3.6-flash', fallbackModel = 'gemini-3.5-flash-lite', thinking = 'minimal', temperature = 0.9,
  fetchImpl = fetch, timeoutMs = 12000, random = Math.random, loreCooldown = 40, game = 'roulette', loreDir = personasDir, tableNow = rouletteNow }) {
  const memory = createDealerMemory(memoryFile);
  const db = new DatabaseSync(memoryFile);
  db.exec(`CREATE TABLE IF NOT EXISTS roulette_lore_heard (visitor TEXT NOT NULL, dealer TEXT NOT NULL, lore TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (visitor, dealer, lore))`);
  const personas = new Map(), tables = new Map();
  const persona = (d) => personas.get(d) ?? personas.set(d, loadPersona(personasDir, d, { game, loreDir })).get(d);
  // egna: her own latest lines at the table (the show, show-director.mjs: none of them may come again); historia: the story
  // she is telling in parts ({ del, trad }: the part she is on, and the story so far in a sentence)
  const table = (id) => tables.get(id) ?? tables.set(id, { history: [], turn: 0, loreAt: new Map(), egna: [], historia: null }).get(id);
  let thinkingOk = true;

  // What the dealer knows about this player: Kevin's row, read as it is, plus the stories they heard.
  function player(visitor, dealer) {
    const row = visitor ? db.prepare('SELECT name, visits, last_seen, notes, lines FROM dealer_memory WHERE visitor=? AND dealer=?').get(visitor, dealer) : null;
    const heard = visitor ? db.prepare('SELECT lore FROM roulette_lore_heard WHERE visitor=? AND dealer=?').all(visitor, dealer).map((r) => r.lore) : [];
    return { row, notes: row ? JSON.parse(row.notes) : [], lines: row ? JSON.parse(row.lines) : [], heard };
  }
  // At most three notes: the ones that share words with the message, now and then one other (a running joke resurfacing).
  function pickNotes(notes, text) {
    const w = words(text), scored = notes.map((n, i) => ({ n, s: [...words(n)].filter((x) => w.has(x)).length, i })).filter((x) => x.s > 0);
    const out = scored.sort((a, b) => b.s - a.s || b.i - a.i).slice(0, 3).map((x) => x.n);
    const rest = notes.filter((n) => !out.includes(n));
    if (out.length < 3 && rest.length && random() < 0.15) out.push(rest[Math.floor(random() * rest.length)]);
    return out;
  }
  // 0-2 life entries: only on topic, never one this player heard, not again at this table within loreCooldown messages.
  function pickLore(p, t, text, heard) {
    const scan = [text, ...t.history.slice(-2).map((h) => h.text)].join(' \n ');
    // a guide entry (how she handles a topic, Paow 10 Nov) is not a story: always offered when the topic is there
    const free = (e) => e.guide || (!heard.includes(e.id) && !(t.loreAt.has(e.id) && t.turn - t.loreAt.get(e.id) < loreCooldown));
    const hits = p.lore.map((e) => ({ e, s: e.re.filter((r) => r.test(text)).length * 2 + e.re.filter((r) => r.test(scan)).length })).filter((x) => x.s > 0 && free(x.e));
    hits.sort((a, b) => b.s - a.s);
    const out = hits.slice(0, 2).map((x) => x.e);
    if (!out.length && (ABOUT_ME.test(text) || OM_MIG.test(text))) { const a = p.lore.find((e) => e.about && free(e)); if (a) out.push(a); }
    // Paow 10 Nov: asked again about something she already told (this player, or this table just now), the fact itself comes
    // along once more as ALREADY TOLD, so she repeats it briefly instead of making up a new answer (a real person's life)
    out.again = p.lore.filter((e) => !e.guide && !free(e) && e.re.some((r) => r.test(text))).slice(0, 1);
    return out;
  }

  // the main model, and once the fallback model if the main one fails (quota, outage, a key without access)
  // o: { schema, system (instead of the persona's), maxTokens, ms (timeout) }
  async function ask(p, prompt, retry, m = model, o = {}) {
    const body = { systemInstruction: { parts: [{ text: o.system ?? p.system }] },
      contents: [{ role: 'user', parts: [{ text: prompt + (retry ? '\n\nSay it differently this time: no betting talk at all, just a light, warm joke.' : '') }] }],
      generationConfig: { temperature, maxOutputTokens: o.maxTokens ?? 300, responseMimeType: 'application/json', responseSchema: o.schema ?? OUT_SCHEMA,
        ...(thinking && thinkingOk ? { thinkingConfig: { thinkingLevel: thinking } } : {}) } };
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), o.ms ?? timeoutMs);
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body), signal: ctl.signal });
      const j = await r.json();
      if (r.status === 400 && thinkingOk && /thinking/i.test(j.error?.message ?? '')) { thinkingOk = false; return ask(p, prompt, retry, m, o); }
      if (!r.ok) return fallbackModel && m !== fallbackModel ? ask(p, prompt, retry, fallbackModel, o) : { error: `${r.status} ${j.error?.message ?? ''}`.slice(0, 200) };
      const raw = (j.candidates?.[0]?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text).join('');
      return { out: JSON.parse(raw), usage: j.usageMetadata ?? null };
    } catch (e) { return fallbackModel && m !== fallbackModel && e.name !== 'SyntaxError' && !(o.ms && e.name === 'AbortError') ? ask(p, prompt, retry, fallbackModel, o) : { error: String(e.message ?? e).slice(0, 200) }; } finally { clearTimeout(timer); }
  }

  /** One player message -> the dealer's reply. state: { phase, last: [numbers], result: 'won'|'lost'|'none' } from the game. */
  // maxSek: how long she can talk before she must stop for the wheel (Emil 3 Nov evening, roulette-lipsync.mjs tid): the
  // reply is made to fit, so it is said at once instead of after the throw or the landing; null: no limit
  async function reply({ dealer = 'astrid2', guest = null, name = '', text, tableId = 'default', lang = 'en', state = {}, maxSek = null }) {
    const t0 = Date.now(), p = persona(dealer), t = table(`${dealer}:${tableId}`), said = String(text ?? '').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 280);
    const visitor = guest ? memory.key(guest) : null, me = player(visitor, dealer), asked = String(name ?? '').trim().slice(0, 24);
    // a default name ("Guest 123", as the blackjack hands out) never overwrites the name the dealer remembers: she uses that one
    const who = (!asked || DEFAULT_NAME.test(asked)) && me.row?.name && !DEFAULT_NAME.test(me.row.name) ? me.row.name : asked || 'Guest';
    const done = (say, extra = {}) => {
      t.history.push({ who, text: said }, { who: p.name, text: say }); t.history = t.history.slice(-12); t.turn++;
      if (visitor) memory.remember(visitor, dealer, { name: who, said, reply: say, note: extra.note });
      if (visitor && extra.lore) db.prepare('INSERT OR IGNORE INTO roulette_lore_heard (visitor, dealer, lore, at) VALUES (?,?,?,?)').run(visitor, dealer, extra.lore, Date.now());
      if (extra.lore) t.loreAt.set(extra.lore, t.turn);
      return { text: say, lore: extra.lore ?? null, note: extra.note ?? null, ms: Date.now() - t0, usage: extra.usage ?? null, fixed: extra.fixed ?? null, error: extra.error ?? null };
    };
    if (!said) return null;
    const local = localCase(said);
    if (local) return done(FIXED[local], { fixed: local });

    const notes = pickNotes(me.notes, said), lore = pickLore(p, t, said, me.heard);
    const phase = { satsa: 'bets are open', klar: 'bets are open', las: 'no more bets, the ball is spinning', landat: 'the ball just landed', vinst: 'the round was just settled' }[state.phase] ?? 'between rounds';
    const last = (state.last ?? []).slice(0, 8).map(medFarg).join(', ');
    const days = me.row ? Math.round((Date.now() - me.row.last_seen) / 86400000) : null;
    const prompt = [
      `Language: ${LANGS[lang] ?? 'English'}.`,
      klockan(),
      `TABLE NOW: ${phase}.${last ? ` Last numbers (newest first): ${last}.` : ''}${state.result && state.result !== 'none' ? ` This player ${state.result} the last round (never mention amounts).` : ''}`,
      `PLAYER: ${who}. ${me.row ? `You have met before: ${me.row.visits} visit(s), last ${days ? `${days} day(s) ago` : 'today'}.` : 'First time you meet.'}` +
        (notes.length ? ` You remember: ${notes.join('; ')}. Use only if it fits naturally.` : '') +
        (me.heard.length ? ` Stories this player already heard from you (never retell them): ${me.heard.join(', ')}.` : '') +
        // their last exchanges with you (Kevin's memory keeps them), so a question asked again gets a fresh answer, or a tease
        (me.lines.length ? `\nYour last exchanges with ${who} (never repeat these answers; if they ask the same again, say so with a smile):\n${me.lines.slice(-6).map((l) => `${l.who === 'player' ? who : p.name}: ${l.text}`).join('\n')}` : ''),
      livet(lore, p),
      `RECENT CHAT AT THIS TABLE:\n${t.history.length ? t.history.map((h) => `${h.who}: ${h.text}`).join('\n') : '(quiet so far)'}`,
      `MESSAGE FROM ${who}: ${said}`,
      ...(maxSek ? [kortTid(maxSek)] : []),
    ].join('\n\n');

    let res = await ask(p, prompt, false), usage = res.usage, say = null;
    for (const retry of [false, true]) {
      if (retry) { res = await ask(p, prompt, true); usage = res.usage ?? usage; }
      const s = res.out?.say ? guardReply(String(res.out.say).replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim()) : null;
      if (s && !blocked(s) && !fortSprak(s, lang)) { say = s; break; }
    }
    if (!say) return done(FIXED.fallback, { fixed: 'fallback', usage, error: res.error ?? 'guard' });
    const used = lore.find((e) => !e.guide && e.id === String(res.out.lore_used ?? '').trim())?.id ?? null;   // a guide is never 'heard'
    const note = /^none$/i.test(String(res.out.memory ?? '').trim()) ? null : res.out.memory;
    return done(say, { lore: used, note, usage });
  }

  // The shared table chat (Emil 5 Nov): every player reads every message and hears her reply, said to the whole table.
  //   - one message when she is free: one call both checks it (flag, moderera: true; roulette-moderering.mjs says what is
  //     stopped) and answers it, so the check costs nothing and makes nothing later
  //   - several that came while she was talking: one reply to them all, short, naming each one she answers
  //   - players talking among themselves: she may stay quiet (say "") or add a very short comment
  // → { flagga: 'ok'|'grovt'|'personligt'|'stod', text: her line or null (quiet), ms, usage }, or null without a message
  const clean = (s) => String(s ?? '').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 280);
  const BORD_SCHEMA = (mod) => ({ type: 'OBJECT', properties: {
    ...(mod ? { flag: { type: 'STRING', enum: FLAGGOR, description: 'The check of the newest message (see CHECK).' } } : {}),
    say: { type: 'STRING', description: 'What you say out loud to the table, in character; "" to stay quiet.' },
    memory: OUT_SCHEMA.properties.memory, lore_used: OUT_SCHEMA.properties.lore_used },
    required: [...(mod ? ['flag'] : []), 'say', 'memory', 'lore_used'] });
  async function bordSvar({ dealer = 'astrid2', tableId = 'default', lang = 'en', state = {}, maxSek = null, meddelanden = [], spelare = [], moderera: mod = false }) {
    const t0 = Date.now(), p = persona(dealer), t = table(`${dealer}:${tableId}`);
    const ms = meddelanden.map((m) => {
      const said = clean(m.text), visitor = m.guest ? memory.key(m.guest) : null, me = player(visitor, dealer), asked = String(m.namn ?? m.name ?? '').trim().slice(0, 24);
      const who = (!asked || DEFAULT_NAME.test(asked)) && me.row?.name && !DEFAULT_NAME.test(me.row.name) ? me.row.name : asked || 'Guest';
      return { said, visitor, me, who };
    }).filter((m) => m.said);
    if (!ms.length) return null;
    const ensam = ms.length === 1, m0 = ms[0], namn = [...new Set(spelare.filter((n) => n && !DEFAULT_NAME.test(n)))].slice(0, 8);
    const notes = ensam ? pickNotes(m0.me.notes, m0.said) : [], lore = ensam ? pickLore(p, t, m0.said, m0.me.heard) : [];
    const om = (m) => { const days = m.me.row ? Math.round((Date.now() - m.me.row.last_seen) / 86400000) : null;
      return `${m.who}: ${m.me.row ? `met before (${m.me.row.visits} visit(s), last ${days ? `${days} day(s) ago` : 'today'})` : 'first time you meet'}.`; };
    const flera = ms.length > 3;
    const prompt = [
      `Language: ${LANGS[lang] ?? 'English'}.`,
      klockan(),
      `TABLE NOW: ${tableNow(state, tableId)}`,
      `THE CHAT IS SHARED: everyone at the table reads every message and hears your reply out loud.${namn.length ? ` Players at the table now: ${namn.join(', ')}.` : ''}`,
      ensam
        ? `PLAYER: ${om(m0)}` + (notes.length ? ` You remember: ${notes.join('; ')}. Use only if it fits naturally.` : '') +
          (m0.me.heard.length ? ` Stories this player already heard from you (never retell them): ${m0.me.heard.join(', ')}.` : '') +
          (m0.me.lines.length ? `\nYour last exchanges with ${m0.who} (never repeat these answers; if they ask the same again, say so with a smile):\n${m0.me.lines.slice(-6).map((l) => `${l.who === 'player' ? m0.who : p.name}: ${l.text}`).join('\n')}` : '')
        : `THE PLAYERS WHO SPOKE: ${[...new Map(ms.map((m) => [m.who, m])).values()].map(om).join(' ')}`,
      livet(lore, p),
      `RECENT CHAT AT THIS TABLE:\n${t.history.length ? t.history.map((h) => `${h.who}: ${h.text}`).join('\n') : '(quiet so far)'}`,
      ensam ? `MESSAGE FROM ${m0.who}: ${m0.said}` : `MESSAGES THAT CAME WHILE YOU WERE TALKING (oldest first):\n${ms.map((m) => `${m.who}: ${m.said}`).join('\n')}`,
      ensam
        ? `HOW TO ANSWER: if the message is for you, a question, or invites you in, reply in one or two short sentences.${namn.length > 1 ? ` Several players are here: say ${m0.who}'s name so everyone knows whom you answer; now and then you may bring another player in.` : ''} If the players are only talking among themselves, stay quiet (say "") or add a very short, warm comment. Players tease each other: play along with a smile (a playful "I'll kill you" between friends is a joke), never lecture or scold.`
        : `HOW TO ANSWER: ONE reply to them all, at most two short sentences and 35 words in all, naming each player you answer${flera ? '; answer the three most interesting messages and greet the others together in a few words' : ''}. Skip what was only chat between players. If nothing needs an answer, say "". Teasing between friends: play along, never scold.`,
      ...(maxSek ? [kortTid(maxSek)] : []),
      ...(mod ? [CHECK] : []),
    ].join('\n\n');
    const system = p.system.replace(/Answer with JSON:[^\n]*$/, `Answer with JSON: {${mod ? '"flag": ..., ' : ''}"say": ..., "memory": ..., "lore_used": ...}.`);
    const o = { schema: BORD_SCHEMA(mod), system };
    const hord = () => { for (const m of ms) t.history.push({ who: m.who, text: m.said }); };
    let res = await ask(p, prompt, false, model, o), usage = res.usage, say = null;
    const flagga = mod && FLAGGOR.includes(res.out?.flag) ? res.out.flag : 'ok';
    if (flagga !== 'ok') return { flagga, text: null, ms: Date.now() - t0, usage };
    for (const retry of [false, true]) {
      if (retry) { res = await ask(p, prompt, true, model, o); usage = res.usage ?? usage; }
      const raw = String(res.out?.say ?? '').replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim();
      if (res.out && !raw) break;                                     // she stays quiet: the players talk among themselves
      const s = raw ? guardReply(raw) : null;
      if (s && !blocked(s) && !fortSprak(s, lang)) { say = s; break; }
    }
    hord();
    if (!say) { t.history = t.history.slice(-12); return { flagga, text: null, ms: Date.now() - t0, usage, error: res.error ?? null }; }
    t.history.push({ who: p.name, text: say }); t.history = t.history.slice(-12); t.turn++;
    const used = lore.find((e) => !e.guide && e.id === String(res.out.lore_used ?? '').trim())?.id ?? null;   // a guide is never 'heard'
    const note = ensam && !/^none$/i.test(String(res.out.memory ?? '').trim()) ? res.out.memory : null;
    for (const m of ms) if (m.visitor) memory.remember(m.visitor, dealer, { name: m.who, said: m.said, reply: say, note: m === m0 ? note : null });
    if (m0.visitor && used) db.prepare('INSERT OR IGNORE INTO roulette_lore_heard (visitor, dealer, lore, at) VALUES (?,?,?,?)').run(m0.visitor, dealer, used, Date.now());
    if (used) t.loreAt.set(used, t.turn);
    return { flagga, text: say, lore: used, ms: Date.now() - t0, usage };
  }
  // A message that came while she was talking (Emil 5 Nov): checked on its own at once (the fallback model, small and quick),
  // so the others see it within a second or two; she answers it with the others when she is free. → flag, or null (no
  // answer in time: the word lists already passed it)
  async function moderera({ text, dealer = 'astrid2', ms = 2500 }) {
    const said = clean(text);
    if (!said) return 'ok';
    const p = persona(dealer);
    const res = await ask(p, `MESSAGE: ${said}`, false, fallbackModel ?? model, { ms, maxTokens: 30,
      system: `You check one chat message at a live ${game} table before the other players see it.\n${CHECK}\nAnswer with JSON: {"flag": ...}.`,
      schema: { type: 'OBJECT', properties: { flag: { type: 'STRING', enum: FLAGGOR } }, required: ['flag'] } });
    return FLAGGOR.includes(res.out?.flag) ? res.out.flag : null;
  }

  // The dealer talks on her own (Emil 2 Nov): one line for the whole table, made by the model like a chat reply (the same
  // persona, rules and guards), said with her voice and lip sync (roulette-prat.mjs). kind:
  //   'resultat'  the round is settled: congratulate the winners by name, or comment on the number, and on the action when
  //               something stands out (many of one colour in a row, a number again) - what happened, never what comes next
  //   'smaprat'   players at the table, nobody chatting: a little musing to herself, or a polite question to a player by name
  const PRAT = { type: 'OBJECT', properties: { say: { type: 'STRING', description: 'What you say to the table, in character.' } }, required: ['say'] };
  // a part of her story: the line, and the story so far for herself (the next part is written from it)
  const PRAT_HISTORIA = { type: 'OBJECT', properties: { say: PRAT.properties.say, trad: { type: 'STRING', description: 'The story so far in one sentence, for yourself (not said).' } }, required: ['say', 'trad'] };
  // Emil 13 Nov (show-director.mjs): the segments of the show. Each is one line of hers; the director picks which.
  const cardsOrWheel = game === 'blackjack' ? 'cards' : 'wheel';
  function inslagText(inslag, facts, t, p, spelare, omFragad) {
    const h = t.historia;
    switch (inslag) {
      case 'kommentar': return `Comment on what is going on at your table right now, as the host of a live show calls it: what you see (${game === 'blackjack' ? 'the hands on the felt, who is in, the mood' : 'the last numbers, the table filling up, the mood'}), with energy and a smile. What IS, never what a player should do and never what will come. Not a question.`;
      case 'fraga': return facts.fraga && spelare.length ? `Ask ${facts.fraga} a polite, light question to get them involved (about their evening, what brings them to the table, a small fun question; never about their bets or money). Use their name. Never ask something they already told you or that was already asked at this table (see below): follow up on what they said instead, or ask something new. Do not greet them again if you already did.${omFragad}` : null;
      case 'skamt': return `Tell one short, clean joke, like a warm dealer who likes a laugh: ${facts.skamt === 'annat' ? `this time not about ${game}: something light from everyday life, ${p.jokeTopics}` : game === 'blackjack' ? 'a blackjack or casino joke (the cards, the shoe, twenty-one, dealers)' : 'a roulette or casino joke (the wheel, the ball, the zero, dealers, croupiers)'}. ${p.jokeStyle} Never about losing money, chasing losses, luck to come or encouraging bets. Never a joke already told at this table (see below).`;
      case 'historia': return !h
        ? `Begin a short story from your own life, told to the table in parts over the next minutes (a night at a table, a guest you remember, something that happened on the way to work: true to who you are, nothing about anyone's money or luck). This is PART 1: set the scene in two sentences and end on a small hook, so they want the next part.`
        : `Go on with the story you are telling the table. THE STORY SO FAR: ${h.trad}\nThis is PART ${h.del + 1}${h.del >= 3 ? ', the LAST one: give it its ending, warm or funny, in two sentences.' : ': move it forward in two sentences and end on a small hook.'} A word to pick it up again ("So, where was I..." in your own words, never the same twice), then the part.`;
      case 'kuriosa': return `Share one small, true, surprising fact, as a host would between two beats of a show ("Did you know..." in your own words): about ${game}, playing cards, casinos, their history, numbers, or the ${cardsOrWheel}. A fact you are sure of. Never odds, strategy or how to win.`;
      case 'publik': return `Put one light question to the WHOLE table that anyone can answer in the chat in a word or two (this or that, a quick vote, a guess, a favourite): invite them to type it. Never about bets, money or luck.`;
      case 'aterblick': return `Pick up something said earlier at this table (see below): a running joke, something a player told you, a line of your own, and play on it lightly. Not a question.`;
      default: return `Small talk to yourself, as a friendly dealer passing a quiet moment: a small observation about the room, the ${cardsOrWheel}, your evening or something light from your life. Not a question.`;
    }
  }
  async function prat({ dealer = 'astrid2', tableId = 'default', lang = 'en', kind, facts = {} }) {
    const t0 = Date.now(), p = persona(dealer), t = table(`${dealer}:${tableId}`);
    const spelare = (facts.spelare ?? []).filter((n) => n && !DEFAULT_NAME.test(n)).slice(0, 6);
    // Emil 3 Nov: she asked Rickard twice where he plays from, though he had answered in the chat. A question to a player
    // now sees what she remembers about them and their last exchanges with her, as a chat reply does
    const fragad = facts.fragaGast ? player(memory.key(facts.fragaGast), dealer) : null;
    const omFragad = fragad && (fragad.notes.length || fragad.lines.length)
      ? `\nWHAT YOU KNOW ABOUT ${facts.fraga}: ${fragad.notes.length ? `you remember: ${fragad.notes.slice(-6).join('; ')}.` : ''}` +
        (fragad.lines.length ? `\nYour last exchanges with ${facts.fraga}:\n${fragad.lines.slice(-8).map((l) => `${l.who === 'player' ? facts.fraga : p.name}: ${l.text}`).join('\n')}` : '')
      : '';
    const kand = fragad?.row && !DEFAULT_NAME.test(facts.namn ?? '');
    // the segment the director picked (show-director.mjs); the callers of before name a joke or a question in facts
    const inslag = facts.inslag ?? (facts.skamt ? 'skamt' : facts.fraga ? 'fraga' : 'fundering');
    const uppdrag = kind === 'valkommen'
      ? [`A PLAYER JUST SAT DOWN AT YOUR TABLE: ${facts.namn && !DEFAULT_NAME.test(facts.namn) ? facts.namn : 'a new guest (no name yet, do not invent one)'}.`,
         kand ? `You have met before (${fragad.row.visits} visit(s)). Welcome them back warmly; you may touch lightly on something you remember.${omFragad}
What you remember is from EARLIER visits: it says nothing about what they do today. You cannot see their seat or cards yet.` : 'Welcome them warmly to the table.',
         'One or two short sentences, at most 18 words, spoken out loud. Never about money, bets, boxes, hands or how they play.'].join('\n')
      : kind === 'resultat'
      // Emil 5 Nov: she has already called the number out loud ("32, red.") over the full picture of the wheel a moment
      // before this line; the line must never say it again ("32 red, and ..." was said twice)
      ? [`THE ROUND WAS JUST SETTLED: ${facts.nummer} ${facts.farg}. You ALREADY called the number out loud a moment ago ("${facts.nummer}, ${facts.farg}."), so do NOT say the number again, not as a call and not in the sentence: go straight to your comment.`,
         facts.vinnare?.length ? `Winners at the table: ${facts.vinnare.slice(0, 4).join(', ')}${facts.antalVinnare > 4 ? ` and ${facts.antalVinnare - 4} more` : ''}. Congratulate them warmly by name (never amounts).`
           : 'Nobody at the table won this one. A warm, light comment on how it went, a little sympathy or a light touch, never pity.',
         facts.monster ? `What stands out on the wheel: ${facts.monster}. You may comment on it with a smile, as something that happened, never as a sign of what comes next (call the number "it" or "that one", never by name).` : '',
         'One or two short sentences, at most 22 words, spoken out loud. No question this time.'].filter(Boolean).join('\n')
      : [`THE TABLE IS QUIET: ${spelare.length ? `players at the table: ${spelare.join(', ')}` : 'players at the table, names unknown'}. Nobody is chatting.`,
         facts.sista?.length ? `Last numbers (newest first): ${facts.sista.join(', ')}.` : '',
         // the blackjack (Emil 6 Nov): the cards on the table, as facts (blackjack-bordchatt.mjs tableNow)
         facts.bord ? `THE TABLE: ${facts.bord}` : '',
         // the show's segment (Emil 13 Nov, show-director.mjs); without one: as before (a joke, a question or a musing)
         'YOU ARE HOSTING THIS TABLE LIKE A LIVE SHOW: warm, quick, playful, always something going on. Speak as one does out loud, and never open two lines the same way. Never about luck (having it, running out of it, turning), what is due or what will come, and never what a player should do.',
         inslagText(inslag, facts, t, p, spelare, omFragad) ?? inslagText('fundering', facts, t, p, spelare, omFragad),
         `${inslag === 'historia' ? 'Two' : 'One or two'} short sentences, at most ${Math.max(8, Math.min(40, Number(facts.ord) || 20))} words, spoken out loud.`].filter(Boolean).join('\n');
    // her own latest lines: no opening, phrase, joke, fact or topic of them again
    const egna = t.egna.length ? `YOUR OWN LATEST LINES AT THIS TABLE, oldest first (never again an opening, a phrase, a joke, a fact or a topic from these; a new angle every time):\n${t.egna.map((s) => `- ${s}`).join('\n')}` : '';
    // the table's recent chat, both sides (her own lines included): never repeat herself, never ask what was answered
    const prompt = [`Language: ${LANGS[lang] ?? 'English'}.`, klockan(), uppdrag,
      `RECENT CHAT AND YOUR OWN LINES AT THIS TABLE (never repeat yourself, vary the wording, never ask what was already asked or answered):\n${t.history.slice(-12).map((h) => `${h.who}: ${h.text}`).join('\n') || '(nothing yet)'}`, egna].filter(Boolean).join('\n\n');
    const berattar = kind === 'smaprat' && inslag === 'historia';
    for (const retry of [false, true]) {
      const body = { systemInstruction: { parts: [{ text: p.system.replace(/Answer with JSON:[^\n]*$/, 'Answer with JSON: {"say": ...}.') }] },
        contents: [{ role: 'user', parts: [{ text: prompt + (retry ? `\n\nSay it differently: no betting talk at all, warm and light.${kind === 'resultat' ? ' Never say the number.' : ''}${lang !== 'sv' ? ` Every word in ${LANGS[lang] ?? 'English'}: no Swedish word at all, not even a greeting.` : ''}` : '') }] }],
        generationConfig: { temperature, maxOutputTokens: 260, responseMimeType: 'application/json', responseSchema: berattar ? PRAT_HISTORIA : PRAT,
          ...(thinking && thinkingOk ? { thinkingConfig: { thinkingLevel: thinking } } : {}) } };
      for (const m of [model, fallbackModel].filter(Boolean)) {
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
        try {
          const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body), signal: ctl.signal });
          const j = await r.json();
          if (!r.ok) continue;
          const raw = (j.candidates?.[0]?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text).join('');
          const svar = JSON.parse(raw);
          let s = guardReply(String(svar.say ?? '').replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim());
          if (s && kind === 'resultat') s = utanNummer(s, facts.nummer);   // the number is already called (Emil 5 Nov)
          if (s && !blocked(s) && !fortSprak(s, lang, true) && !(kind === 'valkommen' && SPELAT.test(s))) {
            t.history.push({ who: p.name, text: s }); t.history = t.history.slice(-12);
            t.egna.push(s); t.egna = t.egna.slice(-24);
            // her story: the next part is written from the story so far; after its ending (part 4) a new one may begin
            if (berattar) { const del = (t.historia?.del ?? 0) + 1; t.historia = del >= 4 ? null : { del, trad: String(svar.trad ?? s).slice(0, 400) }; }
            return { text: s, kind, inslag: kind === 'smaprat' ? inslag : null, historia: t.historia?.del ?? 0, ms: Date.now() - t0, usage: j.usageMetadata ?? null };
          }
          break;   // the guard said no: the retry asks again
        } catch { /* the fallback model */ } finally { clearTimeout(timer); }
      }
    }
    // SV2-871: a welcome that could not be said in the table's language falls back on the dealer's recorded welcome text
    // in that language (repliker/<lang>/texter.json greet_guest), so a new player is never met by silence
    const inspelad = kind === 'valkommen' ? inspeladHalsning(dealer, lang) : null;
    if (inspelad) { t.history.push({ who: p.name, text: inspelad }); t.history = t.history.slice(-12); t.egna.push(inspelad); t.egna = t.egna.slice(-24);
      return { text: inspelad, kind, inslag: null, historia: t.historia?.del ?? 0, ms: Date.now() - t0, usage: null, inspelad: true }; }
    return null;   // nothing safe to say: she stays quiet this time
  }

  return { reply, bordSvar, moderera, prat, namn: (dealer) => persona(dealer).name, player: (guest, dealer = 'astrid2') => player(guest ? memory.key(guest) : null, dealer),
    forget(guest, dealer = 'astrid2') { if (!guest) return; const v = memory.key(guest);
      db.prepare('DELETE FROM dealer_memory WHERE visitor=? AND dealer=?').run(v, dealer); db.prepare('DELETE FROM roulette_lore_heard WHERE visitor=? AND dealer=?').run(v, dealer); },
    close() { memory.close(); db.close(); } };
}
