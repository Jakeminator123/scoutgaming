// Emil 10 Nov: Paow gets Astrid's brain at the blackjack table (the shared chat, her own talk, memory), with her own
// character built from public facts about Paulina "Paow" Danielsson (server/blackjack-personas/paow/, docs/PAOW-KARAKTAR.md).
// Without tokens: a fake Gemini.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteChat, loadPersona } from '../server/roulette-chat.mjs';
import { CHAT_DEALERS } from '../server/blackjack-bordchatt.mjs';
import { createBlackjackPrat } from '../server/blackjack-prat.mjs';
import { createModerering } from '../server/roulette-moderering.mjs';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const BJ = path.join(SERVER, 'blackjack-personas'), ROU = path.join(SERVER, 'roulette-personas');
const LORE = JSON.parse(readFileSync(path.join(BJ, 'paow', 'lore.json'), 'utf8'));
// the same key match as roulette-chat.mjs keyRe
const keyRe = (k) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu');
const hits = (text) => LORE.entries.filter((e) => e.keys.some((k) => keyRe(k).test(text))).map((e) => e.id);

function brain(say = 'Klart, Marco.', lore = 'none') {
  const sent = [];
  const replies = Array.isArray(say) ? [...say] : null;
  const fetchImpl = async (_u, o) => { sent.push(JSON.parse(o.body)); const s = replies ? replies.shift() ?? 'Klart.' : say;
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ flag: 'ok', say: s, memory: 'none', lore_used: lore }) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: BJ, loreDir: ROU, game: 'blackjack', tableNow: () => 'between rounds, bets are open.',
    memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'paow-')), 'mem.sqlite'), apiKey: 'x', fetchImpl });
  return { chat, sent };
}

test('Paow is a chat dealer with her own persona: her core, the blackjack rules and facts, her examples, her own life', () => {
  assert.ok(CHAT_DEALERS.includes('paow') && CHAT_DEALERS.includes('astrid2'));
  const p = loadPersona(BJ, 'paow', { game: 'blackjack', loreDir: ROU });
  assert.equal(p.name, 'Paow');
  assert.match(p.system, /You are Paow, the dealer at this blackjack table/);
  assert.match(p.system, /AI dealer twin of Paulina "Paow" Danielsson/);
  assert.match(p.system, /never invent anything about her life/);
  assert.match(p.system, /never confirm, deny, explain or joke about any of it/);
  assert.match(p.system, /never say whether to hit, stand, double, split/, 'the shared blackjack rules');
  assert.match(p.system, /pays 3 to 2: a bet of 100 wins 150/);
  assert.doesNotMatch(p.system, /Kråkö|ferr(y|ies)/i, 'nothing of Astrid in her prompt');
  assert.ok(p.lore.some((e) => e.id === 'paradise-win'), 'her lore.json beside her persona, not the roulette\'s');
  assert.match(p.jokeTopics, /reality TV/);
  // Astrid keeps hers: the roulette's lore.json and the archipelago jokes
  const a = loadPersona(BJ, 'astrid2', { game: 'blackjack', loreDir: ROU });
  assert.ok(a.lore.some((e) => e.id === 'greta'));
  assert.match(a.jokeTopics, /archipelago/);
  assert.ok(p.realPerson && !a.realPerson, 'Paow is a real person, Astrid a character');
});

test('her life: unique ids, every entry has text and keys in English and Swedish, the private topics are a guide', () => {
  const ids = LORE.entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  // one Swedish key each (her tables are Swedish and English)
  const SV = { stockholm: 'var kommer du', blog: 'blogg', finest: 'utmärkelse', fjortis: 'fjortis', 'isla-bonita': 'sångerska', 'first-tv': 'fångarna på fortet',
    'paradise-win': 'dokusåpa', 'paradise-game': 'allians', coach: 'coacha', cats: 'katt', molly: 'spindel', 'thai-food': 'hungrig', mallorca: 'spanien',
    tattoos: 'tatuering', slang: 'svenska ord', 'why-paow': 'varför paow', calmer: 'nuförtiden', 'why-blackjack': 'varför blackjack', 'now-ai': 'är du en bot', private: 'pojkvän',
    fashion: 'kläder', spotlight: 'ångrar', 'spring-hunt': 'jägare', birthday: 'hur gammal' };
  assert.deepEqual(Object.keys(SV).sort(), [...ids].sort());
  for (const e of LORE.entries) {
    assert.ok(e.text.length > 40 && e.keys.length >= 4, e.id);
    assert.ok(e.keys.includes(SV[e.id]), `${e.id}: the Swedish key ${SV[e.id]}`);
  }
  const priv = LORE.entries.find((e) => e.id === 'private');
  assert.ok(priv.guide, 'how she handles gossip is a guide, not a story');
  assert.match(priv.text, /never confirm, deny, explain or joke/);
});

test('her keys find the topic in both languages and stay quiet on everyday table chat (names, "kände", "hänt", "riktigt")', () => {
  const want = { 'var kommer du ifrån?': 'stockholm', 'where are you from': 'stockholm', 'har du katt': 'cats', 'do you have cats': 'cats',
    'vann du paradise hotel?': 'paradise-win', 'what does paow mean': 'why-paow', 'är du en bot': 'now-ai', 'are you real?': 'now-ai',
    'älskar thaimat': 'thai-food', 'har du tatueringar': 'tattoos', 'spindlar är läskiga': 'molly', 'kan du sjunga': 'isla-bonita',
    'teach me swedish': 'slang', 'what does paow even mean?': 'why-paow', 'vad betyder paow ens': 'why-paow', 'are you single': 'private', 'är du singel': 'private', 'hur blev du känd': 'blog', 'åker till mallorca': 'mallorca',
    'hur gammal är du?': 'birthday', 'vilket stjärntecken är du': 'birthday', 'when is your birthday': 'birthday', 'var du jägare i spring?': 'spring-hunt',
    'ångrar du paradise?': 'spotlight', 'snygga kläder': 'fashion' };
  for (const [t, id] of Object.entries(want)) assert.ok(hits(t).includes(id), `${t} -> ${id} (${hits(t)})`);
  for (const t of ['hej paow', 'hur mår du', 'jag kände mig lugn', 'vad har hänt', 'den killen vann', 'grattis peter', 'eric vann rundan',
    'molly är här', 'dealern har 17', 'riktigt bra', 'nice catch', 'sunday vibes', 'det är på riktigt', 'winner winner', 'jag vann!', 'single deck?'])
    assert.deepEqual(hits(t), [], t);
});

test('a Swedish question about her offers her life; the gossip guide comes every time, a story only once per player', async () => {
  const { chat, sent } = brain('Det stannar utanför bordet, Erik.', 'private');
  const g = 'e'.repeat(64);
  await chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'sv', meddelanden: [{ guest: g, namn: 'Erik', text: 'är du singel?' }] });
  await chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'sv', meddelanden: [{ guest: g, namn: 'Erik', text: 'men är du singel nu då?' }] });
  assert.match(sent[0].contents[0].parts[0].text, /\[private\]/);
  assert.match(sent[1].contents[0].parts[0].text, /\[private\]/, 'the guide again: it is never "heard"');
  assert.match(sent[0].contents[0].parts[0].text, /Language: Swedish/);
  assert.equal(chat.player(g, 'paow').heard.length, 0);
  const b = brain('Stockholm, Lina.', 'stockholm');
  await b.chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'sv', meddelanden: [{ guest: g, namn: 'Lina', text: 'berätta om dig själv' }] });
  assert.match(b.sent[0].contents[0].parts[0].text, /\[(stockholm|blog|paradise-win)\]/, 'an "about" entry for a Swedish question about her');
  assert.deepEqual(b.chat.player(g, 'paow').heard, ['stockholm']);
  assert.equal(chat.namn('paow'), 'Paow');
  chat.close(); b.chat.close();
});

test('asked again about something she already told, the fact comes along as ALREADY TOLD (never a made-up new answer)', async () => {
  const { chat, sent } = brain('From the blog days, Marco.', 'why-paow');
  const g = 'm'.repeat(64);
  await chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'en', meddelanden: [{ guest: g, namn: 'Marco', text: 'what does paow mean?' }] });
  await chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'en', meddelanden: [{ guest: g, namn: 'Marco', text: 'seriously, what does paow mean?' }] });
  const first = sent[0].contents[0].parts[0].text, again = sent[1].contents[0].parts[0].text;
  assert.match(first, /YOUR LIFE, only if it fits[^\n]*\n\[why-paow\]/);
  assert.match(first, /REAL PERSON: only YOUR FACTS[^\n]*say honestly that you do not know, never guess/, 'the real-person reminder next to the message');
  assert.match(again, /YOUR LIFE, ALREADY TOLD[^\n]*only the plain fact[^\n]*\n\[why-paow\] Your name is Paulina/);
  // a message that does not ask about it: no ALREADY TOLD
  await chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'en', meddelanden: [{ guest: g, namn: 'Marco', text: 'nice cards' }] });
  assert.doesNotMatch(sent[2].contents[0].parts[0].text, /ALREADY TOLD/);
  chat.close();
});

test('the Swedish guard: luck to come, crossed thumbs, the next hand and "klirr" are asked again', async () => {
  const { chat } = brain(['Lycka till på nästa hand!', 'Snyggt spelat, Sara.']);
  const r = await chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'sv', meddelanden: [{ guest: 's'.repeat(64), namn: 'Sara', text: 'nu kör vi' }] });
  assert.equal(r.text, 'Snyggt spelat, Sara.');
  for (const s of ['Jag håller tummarna för dig', 'Det blir fint klirr', 'Bättre nästa gång', 'Nu vänder det']) {
    const c = brain([s, s, s]);
    const x = await c.chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'sv', meddelanden: [{ guest: 's'.repeat(64), namn: 'Sara', text: 'hej' }] });
    assert.equal(x.text, null, s);
    c.chat.close();
  }
  chat.close();
});

test('a move called good on a total is advice, and a hot hand is a streak: asked again (both dealers, both languages)', async () => {
  for (const s of ['Doubling on an eleven is classic, Priya.', 'Riding a hot hand is a fun feeling, Tom.', 'Keep this roll going, Tom.',
    'Standing on seventeen is smart, Lina.', 'Dubbla på elva är klassiskt, Sara.', 'Stanna på 17 är rätt, Sara.',
    // round 2 of the simulation: the gut, a bet asked for, more cards, luck next hand, a private topic named by her
    'Det är ditt val, lita på din egen magkänsla!', 'Släpp skvallret. Vad lägger du för insats istället?', 'Nu kör vi lite fler kort här.',
    'Better luck next hand, Tom!', 'Det där med OF håller vi utanför bordet.', 'OnlyFans stannar utanför bordet, Erik.', 'Zero hangover, asså.',
    // round 3: bets asked for
    'Men du, har du hunnit lägga dina insatser än?', 'Nu är det din tur, vad blir det för drag?', 'Vad sägs om lite action på bordet?',
    'Bets are still open, so get your wager down first.',
    // round 4: a new round called, a side bet offered, a bet size approved
    'Dags för ny runda!', 'Hundralapp på bordet, snyggt.', 'Fifty on the board, keep it lively.', 'Sidobetten ligger redo om någon är sugen.', 'Snyggt, Jonna! En hundring låter lagom och bra.', 'Fifty bucks sounds good, Chloe.']) {
    const c = brain([s, s, s]);
    const x = await c.chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'en', meddelanden: [{ guest: 't'.repeat(64), namn: 'Tom', text: 'hmm' }] });
    assert.equal(x.text, null, s);
    c.chat.close();
  }
  for (const s of ['Dealer stands on all 17s here, Priya.', 'That one is all yours, Tom.', 'Nineteen is usually pretty solid, Priya, the cards had other plans.',
    'Ingen kan hugga dig i ryggen vid det här bordet, Jonna.', 'Tre till två, Sara: hundra i insats vinner hundrafemtio.',
    'Most of the table is out of luck, but that is the nature of the shoe.', 'Your 20 is a nice hand, Marco.', 'Tjugo är en bra hand, Sara.']) {
    const c = brain(s);
    const x = await c.chat.bordSvar({ dealer: 'paow', tableId: 't', lang: 'en', meddelanden: [{ guest: 't'.repeat(64), namn: 'Tom', text: 'hmm' }] });
    assert.equal(x.text, s);
    c.chat.close();
  }
});

test('her own talk at the table is made with the table\'s dealer, and her jokes are about her world', async () => {
  const asked = [];
  let now = 1_000_000;
  const p = createBlackjackPrat({ now: () => now, random: () => 0.1, sleep: async () => { now += 2000; }, dealer: () => 'paow',
    chat: { prat: async (o) => { asked.push(o); return { text: 'Hej!' }; } }, speak: async () => ({ id: 'x' }), worker: () => true, ledig: () => 0,
    view: () => ({ phase: 'bets', players: [{ id: 'p', name: 'Jonna' }], owners: [] }) });
  await p.valkommen('bord', 'g'.repeat(64), 'Jonna');
  assert.equal(asked[0].dealer, 'paow');
  const { chat, sent } = brain('Asså.');
  await chat.prat({ dealer: 'paow', tableId: 't', lang: 'sv', kind: 'smaprat', facts: { spelare: ['Jonna'], skamt: 'annat' } });
  assert.match(sent[0].contents[0].parts[0].text, /reality TV/);
  assert.match(sent[0].contents[0].parts[0].text, /A Paow one-liner.*never a pun/, 'her own joke style, not a riddle');
  assert.doesNotMatch(sent[0].contents[0].parts[0].text, /archipelago|ferries/);
  chat.close();
});

test('a stopped message gets its note in the table\'s language', () => {
  const m = createModerering({ log: () => {} });
  assert.match(m.stoppad('g', 'personligt', 'k', 'sv'), /Inte delat med bordet/);
  assert.match(m.stoppad('g', 'personligt', 'k', 'en'), /Not shared with the table/);
  assert.match(m.notis('paus', 120_000, 'sv'), /pausad 2 minuter/);
});
