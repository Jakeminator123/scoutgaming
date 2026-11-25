// Kevin 24 Nov: "more funny answers for luizz and a mode to switch to spanish and fun facts about that world cup side stories
// René Higuita or scary stories about pablo escobar", and the Betsson girl "needs to be argentiniaan so she speaks about
// messi". Skorpion Live and the Betsson girl answer a table in Spanish once a player asks for it or writes in Spanish, keep to
// it until someone asks for English or Swedish again, and their Spanish is read by ElevenLabs as Spanish in their own voices.
// No tokens: fake Gemini, fake ElevenLabs.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.env.ELEVENLABS_VIDEO_KEY ??= 'test-key';
const { askedLanguage, writesSpanish, noteChatLanguage, chatLanguage, createBlackjackChatt, SWITCH_TO, SWITCH_QUIET_MS, _switched } = await import('../server/blackjack-bordchatt.mjs');
const { createBlackjackPrat } = await import('../server/blackjack-prat.mjs');
const { draggeVoice, spoken } = await import('../server/dragge-voice.mjs');
const { loadPersona } = await import('../server/roulette-chat.mjs');
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const BJ = path.join(SERVER, 'blackjack-personas'), ROU = path.join(SERVER, 'roulette-personas');
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };

test('a request for Spanish, or a message in Spanish, asks for Spanish; English, Swedish and Portuguese chat does not', () => {
  for (const t of ['can you speak spanish?', 'Speak Spanish please', 'spanish please', 'switch to spanish', 'en español por favor', 'habla español', '¿hablás español?',
    'háblame en español', 'hablame en castellano', 'prata spanska!', 'hola skorpion, ¿cómo estás?', 'hola como estas', 'contame del mundial 2022', 'buenas noches, qué tal',
    'cuéntame de Higuita, por favor hermano', '¡Messi!', 'vos sos genial che'])
    assert.equal(askedLanguage(t), 'es', t);
  for (const t of ['speak english please', 'back to English', 'english please', 'en inglés por favor', 'hablá en inglés', 'prata svenska', 'på svenska tack', 'switch to swedish'])
    assert.equal(askedLanguage(t), 'back', t);
  for (const t of ['hola', 'gracias!', 'how do you say goal in spanish?', 'what is that in english?', 'hej skorpion, hur är läget?', 'tell me about higuita', 'nice hand',
    'I love the mundial vibes', 'como você está?', 'uno more round', 'SOS', 'del två'])
    assert.equal(askedLanguage(t), null, t);
  assert.ok(writesSpanish('¿Qué?') && !writesSpanish('Hola!'));
});

test('Skorpion Live and the Betsson girl switch a table to Spanish and back; no other dealer switches', () => {
  _switched.clear();
  assert.deepEqual(Object.keys(SWITCH_TO).sort(), ['betssondam', 'skorpionlive']);
  for (const dealer of ['skorpionlive', 'betssondam']) {
    const room = `t-${dealer}`, t0 = 1_000_000;
    assert.equal(chatLanguage(room, dealer, 'en', t0), 'en', 'the table\'s language first');
    assert.equal(noteChatLanguage(room, dealer, 'hi there', t0), null);
    assert.equal(noteChatLanguage(room, dealer, '¿hablás español?', t0), 'es');
    assert.equal(chatLanguage(room, dealer, 'en', t0 + 1), 'es');
    assert.equal(noteChatLanguage(room, dealer, 'nice hand', t0 + 60_000), null, 'English chat keeps the Spanish');
    assert.equal(chatLanguage(room, dealer, 'en', t0 + 60_000 + SWITCH_QUIET_MS - 1), 'es', 'the quiet hour counts from the last message');
    assert.equal(chatLanguage(room, 'paow', 'en', t0 + 2), 'en', 'another dealer at the table now: the table\'s language');
    assert.equal(noteChatLanguage(room, dealer, 'speak english please', t0 + 120_000), 'back');
    assert.equal(chatLanguage(room, dealer, 'en', t0 + 120_001), 'en');
    noteChatLanguage(room, dealer, 'en español', t0);
    assert.equal(chatLanguage(room, dealer, 'sv', t0 + SWITCH_QUIET_MS + 1), 'sv', 'an hour without a message: back to the table\'s own');
    assert.equal(chatLanguage(room, dealer, 'sv', t0 + 2), 'sv', 'and it stays back');
  }
  for (const dealer of ['paow', 'astrid2', 'adebayor']) {
    assert.equal(noteChatLanguage('t-x', dealer, 'en español por favor'), null, dealer);
    assert.equal(chatLanguage('t-x', dealer, 'en'), 'en', dealer);
  }
});

test('at the table: his reply is asked in Spanish and said in Spanish once a player asks; Paow\'s table stays English', async () => {
  _switched.clear();
  for (const [dealer, want] of [['skorpionlive', ['en', 'es', 'es', 'en']], ['paow', ['en', 'en', 'en', 'en']]]) {
    const asked = [], said = [], room = { session: `bord-${dealer}`, name: 'Luiz', guest: 'g'.repeat(64) };
    const chat = { moderera: async () => 'ok', bordSvar: async ({ lang }) => { asked.push(lang); return { flagga: 'ok', text: `reply in ${lang}` }; } };
    const bj = createBlackjackChatt({ chat, dealerOf: () => dealer, log: () => {},
      shared: { talkUntil: () => 0, language: () => 'en', snapshot: () => ({ players: [{ name: 'Luiz' }] }) },
      speak: async (key, d, text, lang) => { said.push(lang); return { id: `t${said.length}`, startAt: Date.now() }; }, broadcast: () => {}, send: () => {} });
    for (const t of ['hi!', 'can you speak spanish?', 'nice hand', 'speak english please']) { await bj.say(room, t); await settle(); }
    assert.deepEqual(asked, want, `${dealer}: the language his reply is asked in`);
    assert.deepEqual(said, want, `${dealer}: the language his reply is said in`);
  }
});

test('his own talk at the table follows: a welcome and a subject in Spanish while the table is switched', async () => {
  _switched.clear();
  for (const [dealer, want] of [['skorpionlive', 'es'], ['betssondam', 'es'], ['paow', 'en']]) {
    let now = 1_000_000; const skrivna = [], voices = [];
    const chat = { prat: async (o) => ({ text: `hola ${o.lang}` }), borjat: () => {}, sagt: () => {},
      amne: async (o) => { skrivna.push(o.lang); return { typ: 'skamt', rader: [{ say: `line in ${o.lang}`, till: null }], omTyst: null, ide: 'x', ms: 10 }; } };
    const p = createBlackjackPrat({ chat, now: () => now, random: () => 0.1, sleep: async (ms) => { now += ms; }, dealer: () => dealer, lang: () => 'en',
      cfg: () => ({ pratmangd: 80, repliklangd: { min: 8, max: 18 }, tillSpelare: 0.6, tradlangd: { min: 2, max: 5 },   // blackjack-prat.test.mjs CFG
        mix: { historia: 20, spelarna: 25, kvallen: 10, kuriosa: 10, skamt: 15, bordsfraga: 10, fundering: 10 }, fragaVar_s: 60, svarstid_s: 6, tystVidDoldaKortet: true, rundreplik: true }),
      speak: async (room, text, lang) => { voices.push(lang); return { id: 'x', startAt: now + 3500 }; }, worker: () => true, ledig: () => 0,
      view: () => ({ phase: 'bets', round: null, players: [{ id: 'p', name: 'Luiz' }], owners: [] }) });
    noteChatLanguage('t', dealer, 'en español, por favor');   // the chat's own clock (the rig's clock is the show's)
    p.aktiv('t', 'g'.repeat(64), 'Luiz');
    for (let i = 0; i < 3; i++) { p.sedd('t', 'g'.repeat(64)); p.tick('t'); await settle(); now += 5_000; }
    assert.ok(skrivna.length >= 1, `${dealer}: a subject was asked for`);
    assert.ok(skrivna.every((l) => l === want), `${dealer}: ${skrivna}`);
    assert.ok(voices.every((l) => l === want), `${dealer}: said in ${voices}`);
    _switched.clear();
  }
});

test("their Spanish is read as Spanish in their own voices; every other dealer's voice is asked as before", async () => {
  const code = async (dealer, language) => {
    const seen = [];
    const fetchImpl = async (url, opts) => { seen.push({ url, body: JSON.parse(opts.body) }); return { ok: true, arrayBuffer: async () => new ArrayBuffer(4800) }; };
    await draggeVoice('¡Hola, qué tal!', language, { fetchImpl, dealer });
    return [/text-to-speech\/([A-Za-z0-9]+)\?/.exec(seen[0].url)[1], seen[0].body.language_code];
  };
  assert.deepEqual(await code('skorpionlive', 'es'), ['fpeUuNZbcfZX5VywXrB1', 'es']);
  assert.deepEqual(await code('betssondam', 'es'), ['K78W3JJWC2ItrTwB5por', 'es']);
  assert.deepEqual(await code('skorpionlive', 'en'), ['fpeUuNZbcfZX5VywXrB1', 'en']);
  assert.deepEqual(await code('betssondam', 'sv'), ['K78W3JJWC2ItrTwB5por', 'sv']);
  for (const dealer of ['paow', 'adebayor']) assert.equal((await code(dealer, 'es'))[1], 'en', `${dealer}: as before, no Spanish`);
  assert.equal(spoken('¡Bienvenid@ a la mesa, amig@s!', 'es'), '¡Bienvenido a la mesa, amigos!', 'said with an o, never "arroba"');
  assert.equal(spoken('Bienvenid@', 'en'), 'Bienvenid@', 'only the Spanish read changes');
});

test('their characters: Skorpion funnier and full of 1990s Colombian football history, the Betsson girl Argentinian and full of Messi', () => {
  const lore = (d) => JSON.parse(readFileSync(path.join(BJ, d, 'lore.json'), 'utf8')).entries;
  const keyRe = (k) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu');   // roulette-chat.mjs keyRe
  const hits = (d, t) => lore(d).filter((e) => e.keys.some((k) => keyRe(k).test(t))).map((e) => e.id);
  const sk = loadPersona(BJ, 'skorpionlive', { game: 'blackjack', loreDir: ROU }), bd = loadPersona(BJ, 'betssondam', { game: 'blackjack', loreDir: ROU });
  for (const p of [sk, bd]) {
    assert.match(p.system, /the language the prompt names/, `${p.name}: the switch is made for them`);
    assert.match(p.system, /never state today's results, transfers or news|never state today's results, scores, transfers or news/, `${p.name}: no news as fact`);
    assert.match(p.system, /never speak for a brand, a club or a betting company/);
  }
  assert.match(sk.system, /Genuinely funny/); assert.match(sk.system, /never admire him/); assert.match(sk.system, /not any real footballer/);
  assert.match(bd.system, /Argentinian/); assert.match(bd.system, /vos/); assert.match(bd.system, /You are not Messi or anyone real/);
  assert.match(bd.system, /never make up a first name or a surname/, 'still no name of her own');
  // the stories, as checked on 24 Nov 2026
  const text = (d, id) => lore(d).find((e) => e.id === id).text;
  assert.match(text('skorpionlive', 'scorpion-kick-1995'), /6 September 1995 at Wembley.*0-0.*Jamie Redknapp/);
  assert.match(text('skorpionlive', 'italia-90'), /23 June 1990 Cameroon won 2-1 after extra time/);
  assert.match(text('skorpionlive', 'andres-escobar'), /22 June 1994.*2 July 1994.*no relation of Pablo Escobar/);
  assert.match(text('skorpionlive', 'dark-1989'), /November 1989.*cancelled its whole championship.*Never name anyone as guilty/);
  assert.match(text('betssondam', 'messi-2022'), /18 December 2022.*3-3 after extra time and 4-2 on penalties/);
  assert.match(text('betssondam', 'messi-napkin'), /14 December 2000.*eight Ballon d'Or awards between 2009 and 2023/);
  for (const [d, entries] of [['skorpionlive', lore('skorpionlive')], ['betssondam', lore('betssondam')]])
    for (const e of entries) if (!e.guide) assert.doesNotMatch(e.text, /\b2025\b|\b2026\b/, `${d} ${e.id}: nothing newer than 2023 told as fact`);
  // the topics are found in English, Swedish and Spanish
  const want = {
    skorpionlive: { 'who was higuita?': 'scorpion-kick-1995', 'cuéntame de higuita': 'el-loco', 'tell me a fun fact': 'italia-90', 'berätta om vm 90': 'italia-90',
      'scary stories about pablo escobar?': 'escobar-guide', 'y pablo escobar?': 'la-catedral', 'what happened in 1994?': 'usa-94', 'el autogol de andrés escobar': 'andres-escobar',
      'was higuita in prison?': 'higuita-1993', 'una historia de miedo': 'dark-1989', 'qué lindo bigote': 'moustache', '¿de dónde eres?': 'home' },
    betssondam: { 'do you like messi?': 'messi-2022', 'contame de messi': 'messi-napkin', 'el gol al getafe': 'messi-getafe', 'copa america 2021': 'copa-america',
      'messi in miami': 'inter-miami', 'did argentina win world cup 2026?': 'messi-news', 'are you messi?': 'not-messi', '¿de dónde sos?': 'home', 'are you argentinian?': 'home',
      'te gusta el fútbol': 'football', '¿cómo te llamás?': 'name' },
  };
  for (const [d, cases] of Object.entries(want)) for (const [t, id] of Object.entries(cases)) assert.ok(hits(d, t).includes(id), `${d}: ${t} -> ${id} (${hits(d, t)})`);
});
