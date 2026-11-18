import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INSLAG, installningar, pausSpann, paus, amnespaus, taltid, tradSpann, nastaTrad, putsaOppning, utanNamn, slutarMedFraga } from '../server/show-director.mjs';
import { amnePrompt, lasAmne, underlag, TUR, SVIT } from '../server/show-forfattare.mjs';
import { createRouletteChat } from '../server/roulette-chat.mjs';

// Emil 13 Nov: "the dealer must be more like a radio host or a game-show host: only short moments where she does not
// talk, stories, comments on the action; fun, interactive, never repetitive". Emil 18 Nov: one subject at a time, as a
// person talks; an author writes the subject ahead of time and a player says it. For the blackjack and the roulette.
const MIX = { historia: 20, spelarna: 25, kvallen: 10, kuriosa: 10, skamt: 15, bordsfraga: 10, fundering: 10 };
const rnd = () => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; };

test('the knobs: a file per game, and what the amount of talk means in time', () => {
  const bj = installningar('blackjack'), ro = installningar('roulette');
  // the demo's knobs (18 Nov): 60 = 3-6 s between her lines, subjects of 2-4 lines, 25-40 s of air before a new subject
  assert.deepEqual([bj.pratmangd, bj.repliklangd, bj.tradlangd, bj.rundreplik, bj.amnespaus_s], [60, { min: 8, max: 18 }, { min: 2, max: 4 }, true, { min: 25, max: 40 }]);
  assert.deepEqual([ro.perRunda, ro.svepAndning_s, ro.repliklangd, ro.mix.kvallen], [4, 0.5, { min: 6, max: 12 }, 0], 'the roulette: short lines half a second apart, at most so many in one sweep');
  assert.equal(installningar('ett-spel-som-inte-finns').pratmangd, 80, 'the defaults without a file');
  assert.deepEqual(pausSpann(80), [1500, 3000]); assert.deepEqual(pausSpann(100), [800, 1500]); assert.deepEqual(pausSpann(60), [3000, 6000]);
  assert.equal(pausSpann(0), null, 'at 0 she says nothing of her own');
  for (const r of [0, 0.5, 0.999]) { const p = paus(80, () => r); assert.ok(p >= 1500 && p <= 3000, String(p)); }
  assert.equal(paus(0), Infinity);
  // the pause before a new subject (Emil 18 Nov: "more of a pause between subjects, questions and jokes")
  assert.deepEqual(bj.amnespaus_s, { min: 25, max: 40 }, 'the blackjack on the demo (18 Nov): more air before a new subject'); assert.deepEqual(ro.amnespaus_s, { min: 10, max: 18 }, 'the roulette as before (the spin is most of that pause)');
  for (const r of [0, 0.5, 0.999]) { const p = amnespaus(bj, () => r); assert.ok(p >= 25_000 && p <= 40_000, String(p)); }
  assert.equal(amnespaus({ amnespaus_s: { min: 0, max: 0 } }), 0, 'off'); assert.equal(amnespaus({}), 0);
  assert.ok(taltid(12) > 5000 && taltid(12) < 5500 && taltid(18) < 8000);
});

test('how long a subject may be: a span, and in the roulette what fits between two throws', () => {
  const t = { min: 2, max: 5 };
  assert.deepEqual(tradSpann('historia', t), { a: 3, b: 5 });
  assert.deepEqual(tradSpann('spelarna', t), { a: 2, b: 3 }); assert.deepEqual(tradSpann('kuriosa', t), { a: 2, b: 3 });
  assert.deepEqual(tradSpann('samtal', t), { a: 1, b: 3 }, 'a conversation ends when there is no more to say');
  assert.deepEqual(tradSpann('bordsfraga', t), { a: 2, b: 2 });
  assert.deepEqual(tradSpann('skamt', t), { a: 1, b: 2 }); assert.deepEqual(tradSpann('fundering', t), { a: 1, b: 2 });
  // the roulette: a subject is said in one sweep, so it is never longer than the gap holds; a story the gap is too
  // short for is told in two halves with the throw between them
  assert.deepEqual(tradSpann('skamt', t, 4), { a: 1, b: 2 }); assert.deepEqual(tradSpann('kuriosa', t, 3), { a: 2, b: 3 }); assert.deepEqual(tradSpann('spelarna', t, 2), { a: 2, b: 2 });
  assert.deepEqual(tradSpann('historia', t, 4), { a: 3, b: 4 }, 'a story that fits is told whole'); assert.deepEqual(tradSpann('historia', t, 3), { a: 3, b: 3 });
  assert.deepEqual(tradSpann('historia', t, 2), { a: 3, b: 4 }, 'two lines before the throw, the rest after it');
});

test('one subject at a time: the chat first, then the subject she is on, then a story that was cut off, then the mix', () => {
  const samtal = { vem: 'Sara', text: 'i saw a ferret on a leash once', svar: 'Faster than a pig, Sara.' }, parkerad = { sagda: ['a', 'b'] };
  assert.deepEqual(nastaTrad({ kvar: 3, parkerad, samtal, mix: MIX }), { lage: 'ny', typ: 'samtal', samtal }, 'a conversation goes before everything');
  assert.equal(nastaTrad({ kvar: 2, parkerad, mix: MIX }), null, 'the subject she is on has lines left: nothing is written');
  assert.deepEqual(nastaTrad({ kvar: 1, parkerad, mix: MIX }), { lage: 'ateruppta', trad: parkerad }, 'the story the chat cut off is picked up again');
  const r = rnd(), antal = {};
  let forra = [];
  for (let k = 0; k < 2000; k++) {
    const { lage, typ } = nastaTrad({ kvar: 0, mix: MIX, forraTyper: forra, random: r });
    assert.equal(lage, 'ny'); assert.ok(!forra.includes(typ), 'the same sort never comes again until two others have been');
    antal[typ] = (antal[typ] ?? 0) + 1; forra = [...forra, typ].slice(-2);
  }
  for (const n of INSLAG) assert.ok(antal[n] > 100, `${n}: ${antal[n]} of 2000`);
  assert.ok(antal.spelarna > antal.kuriosa, 'the mix weighs');
  // what there is nothing to build from is never drawn
  for (let k = 0; k < 300; k++) {
    const { typ } = nastaTrad({ kvar: 0, mix: MIX, harKvall: false, fragaOk: false, kan: { spelarna: false, kuriosa: false, historia: false }, random: r });
    assert.ok(['skamt', 'fundering'].includes(typ), typ);
  }
  assert.equal(nastaTrad({ kvar: 0, mix: { historia: 1 }, forraTyper: ['historia'] }).typ, 'fundering', 'nothing to draw: a thought');
  assert.equal(nastaTrad({ kvar: 0, mix: { ...MIX, kvallen: 0 }, random: () => 0.5 }).typ !== 'kvallen', true, 'a weight of 0 is never drawn');
});

test('a stock bridge is taken off the second time, and a name off a line to a player who has left', () => {
  const t = [];
  assert.equal(putsaOppning('Speaking of ferries, my captain whistled ABBA.', t), 'Speaking of ferries, my captain whistled ABBA.');
  assert.equal(putsaOppning('Sara, speaking of odd pets, I once met a parrot.', t), 'Sara, I once met a parrot.');
  assert.equal(putsaOppning('Anyway, the ball jumped out of the wheel.', t), 'Anyway, the ball jumped out of the wheel.');
  assert.equal(putsaOppning('Anyway, it ended well for everyone.', t), 'It ended well for everyone.');
  assert.equal(putsaOppning('My grandmother swims in the sea.', t), 'My grandmother swims in the sea.');
  assert.equal(utanNamn('They rubbed them down, Sara.', 'Sara'), 'They rubbed them down.');
  assert.equal(utanNamn('Sara, you would have loved him.', 'Sara'), 'You would have loved him.');
  assert.equal(utanNamn('He whispered, Sara, that seven was the date.', 'Sara'), 'He whispered, that seven was the date.');
  assert.equal(utanNamn('I told Sara about it.', 'Sara'), null, 'the name carries the sentence');
  assert.ok(slutarMedFraga('Tea or coffee?') && slutarMedFraga('"Tea?"') && !slutarMedFraga('Tea? No, coffee.'));
});

test('what the author is asked: the whole subject, its building block, the table, and what is used up', () => {
  const p = { name: 'Astrid', realPerson: false, jokeStyle: 'A one-liner, said naturally.' }, langd = { min: 8, max: 18 };
  const bord = { namngivna: ['Rickard', 'Sara'], onamngivna: 1, minne: [{ namn: 'Rickard', vet: ['sails in the summer'] }, { namn: 'Sara', vet: [] }], kvallen: 'You have gone bust 2 times tonight.',
    chatt: [{ who: 'Sara', text: 'first time here' }], egna: ['An earlier line.'], fragor: ['Tea or coffee?'], amnen: ['a fact: the oldest dice'] };
  const h = amnePrompt({ p, game: 'blackjack', bord, typ: 'historia', spann: { a: 3, b: 5 }, langd, forra: 'An earlier line.',
    bygge: { liv: [{ id: 'seagull', text: 'A seagull called Konrad stole one shrimp sandwich a day.' }], vand: ['Rickard'] } }).prompt;
  assert.match(h, /A STORY FROM YOUR LIFE, 3 to 5 lines/); assert.match(h, /\[seagull\] A seagull called Konrad/);
  assert.match(h, /once in this subject you turn to Rickard by name/); assert.match(h, /BEFORE THIS you were on another subject.*"An earlier line\."/s);
  assert.match(h, /WHAT YOU REMEMBER ABOUT THEM FROM BEFORE.*- Rickard: sails in the summer/s, 'she knows what she knows, so she never asks it');
  assert.match(h, /WHAT YOU HAVE ALREADY TALKED ABOUT TONIGHT.*the oldest dice/s); assert.match(h, /QUESTIONS YOU HAVE ALREADY ASKED TONIGHT.*Tea or coffee\?/s);
  assert.match(h, /8 to 18 words as a rule/); assert.doesNotMatch(h, /YOUR LOCAL TIME/, 'the chat\'s clock line makes the hour a subject');
  const s = amnePrompt({ p, game: 'blackjack', bord, typ: 'spelarna', spann: { a: 2, b: 3 }, langd, bygge: { vem: 'Rickard', vinkel: { slag: 'minne', text: 'sails in the summer' } }, fraga: true }).prompt;
  assert.match(s, /A MOMENT WITH Rickard, 2 to 3 lines.*You remember this about them from before: "sails in the summer"/s); assert.match(s, /"ifSilent"/);
  assert.match(amnePrompt({ p, game: 'blackjack', bord, typ: 'spelarna', spann: { a: 2, b: 3 }, langd, bygge: { vem: 'Rickard', vinkel: { slag: 'ny' } }, fraga: false }).prompt, /not on a question \(you asked one a moment ago\)/);
  assert.match(amnePrompt({ p, game: 'blackjack', bord, typ: 'kuriosa', spann: { a: 2, b: 3 }, langd, bygge: { fakta: 'The joker is American.' } }).prompt, /THE FACT \(it is true as it stands.*"The joker is American\."/s);
  assert.match(amnePrompt({ p, game: 'blackjack', bord, typ: 'skamt', spann: { a: 1, b: 2 }, langd, bygge: { gnista: 'socks that disappear in the wash' } }).prompt, /SOMETHING FUNNY, 1 to 2 lines, about: socks that disappear in the wash/);
  assert.match(amnePrompt({ p, game: 'blackjack', bord, typ: 'kvallen', spann: { a: 1, b: 2 }, langd, bygge: { sticker: 'you have gone bust 3 times tonight' } }).prompt, /on this one thing that stands out tonight: "you have gone bust 3 times tonight"/);
  const c = amnePrompt({ p, game: 'blackjack', bord, typ: 'samtal', spann: { a: 1, b: 3 }, langd, trad: { vem: 'Sara', text: 'saw a ferret on a leash', svar: 'Faster than a pig.' }, bygge: {} }).prompt;
  assert.match(c, /A CONVERSATION\. Sara wrote in the chat: "saw a ferret on a leash" and you answered out loud: "Faster than a pig\."/);
  // the roulette: short lines with a hard limit, a story in two halves around the throw
  const r = amnePrompt({ p, game: 'roulette', bord, typ: 'historia', spann: { a: 3, b: 4 }, langd: { min: 6, max: 12 }, perRunda: 2, ordMax: 20, bygge: { liv: [{ id: 'storm', text: 'A storm.' }] } }).prompt;
  assert.match(r, /12 words is a hard limit here/); assert.match(r, /all of them together have at most 20 words/); assert.match(r, /THE WHEEL BREAKS IN.*lines 1 to 2 are said before a spin.*line 2 ends on a hook/s);
  // a story the chat cut off: what she had told, and back into it in a few words
  const u = amnePrompt({ p, game: 'blackjack', bord, typ: 'historia', upptar: true, spann: { a: 1, b: 2 }, langd, trad: { sagda: ['It was a stormy night.', 'The ball jumped.'], lore: 'storm' }, bygge: { liv: [{ id: 'storm', text: 'A storm.' }] } }).prompt;
  assert.match(u, /you were telling a story and a conversation in the chat came in between.*- The ball jumped\..*takes the table back into the story/s);
  // a real person tells only what is written
  assert.match(amnePrompt({ p: { ...p, realPerson: true }, game: 'blackjack', bord, typ: 'skamt', spann: { a: 1, b: 2 }, langd, bygge: { gnista: 'queues' } }).prompt, /you are a real person and nothing is added to your life/);
});

test('the answer as lines: whom a line is to, a line the guards stop ends the subject, luck is no word of hers', () => {
  const ren = (s) => (/\bbet on\b/.test(s) ? null : String(s ?? '').trim() || null);
  const o = { typ: 'historia', spann: { a: 3, b: 5 }, namngivna: ['Rickard', 'Sara'], livIds: ['storm'], ren };
  const l = lasAmne({ idea: 'the grandmother', lore: 'storm', lines: [{ say: 'It was a stormy night.' }, { say: 'The ball jumped, Rickard.' }, { say: 'Nobody spilled a drop.' }] }, o);
  assert.deepEqual(l.rader.map((x) => [x.till, x.sagNamn]), [[null, false], ['Rickard', true], [null, false]]);
  assert.deepEqual([l.lore, l.ide, l.sparrade, l.omTyst], ['storm', 'the grandmother', 0, null]);
  assert.equal(lasAmne({ lore: 'påhitt', lines: [{ say: 'x' }] }, o).lore, null, 'only an entry she was given');
  assert.equal(lasAmne({ lines: [{ say: 'One.' }, { say: 'You should bet on red.' }, { say: 'Three.' }] }, o).rader.length, 1, 'the rest hangs on the line that was stopped');
  assert.equal(lasAmne({ lines: Array.from({ length: 9 }, (_, i) => ({ say: `line ${i}` })) }, o).rader.length, 5, 'never more than the span');
  const q = lasAmne({ lines: [{ say: 'I say tea.' }, { say: 'Tea or coffee?' }], ifSilent: 'Tea it is.' }, { typ: 'bordsfraga', spann: { a: 2, b: 2 }, namngivna: [], ren });
  assert.equal(q.omTyst, 'Tea it is.', 'a question comes with a line for when nobody answers');
  assert.equal(lasAmne({ lines: [{ say: 'No question here.' }], ifSilent: 'x' }, { typ: 'skamt', spann: { a: 1, b: 2 }, namngivna: [], ren }).omTyst, null);
  assert.deepEqual(lasAmne({ lines: [{ say: 'You look rested.' }] }, { typ: 'spelarna', spann: { a: 2, b: 3 }, namngivna: ['Sara'], vem: 'Sara', ren }).rader[0], { say: 'You look rested.', till: 'Sara', sagNamn: false });
  assert.equal(lasAmne({ lines: [{ say: 'My luck has the turning radius of a ferry.' }] }, { typ: 'kvallen', spann: { a: 1, b: 2 }, namngivna: [], ren }).rader.length, 0);
  assert.ok(TUR.test('The house has all the luck') && TUR.test('Vilken tur!') && !TUR.test('a clucky hen') && !TUR.test('kulturen'));
  assert.ok(SVIT.test('You are on a roll') && !SVIT.test('a cinnamon roll'));
});

test('the building blocks: facts and sparks for both games, none of them about luck or money', () => {
  for (const game of ['blackjack', 'roulette']) {
    const u = underlag(game);
    assert.ok(u.kuriosa.length >= 20 && u.gnistor.length >= 40, `${game}: ${u.kuriosa.length} facts, ${u.gnistor.length} sparks`);
    assert.equal(new Set(u.kuriosa.map((x) => x.id)).size, u.kuriosa.length, 'every fact has its own id');
    for (const g of u.gnistor) assert.ok(!TUR.test(g) && !/money|bet\b|win\b/i.test(g), g);
  }
  assert.ok(underlag('blackjack').kuriosa.some((x) => x.id === 'cutcard') && !underlag('roulette').kuriosa.some((x) => x.id === 'cutcard'));
});

// the author in the chat's brain, with a model that answers what it is asked for
const PERSONAS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'roulette-personas');
function hjarna(svar) {
  const sent = [];
  const fetchImpl = async (url, o) => { const b = JSON.parse(o.body); sent.push(b); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(svar(b.contents[0].parts[0].text, sent.length)) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'show-')), 'mem.sqlite'), apiKey: 'x', fetchImpl, random: rnd() });
  return { chat, sent };
}
const CFG = { pratmangd: 80, repliklangd: { min: 8, max: 18 }, tillSpelare: 0.6, tradlangd: { min: 2, max: 5 }, mix: MIX, fragaVar_s: 60, svarstid_s: 6 };

test('her next subject from the chat\'s brain: written with some thought, built from her life, and used up once it has begun', async () => {
  const { chat, sent } = hjarna((prompt) => {
    const id = /A STORY FROM YOUR LIFE/.test(prompt) ? /\n\[([a-z-]+)\] /.exec(prompt.split('YOUR LIFE (')[1] ?? '')?.[1] : '';
    return { idea: 'the point of it', lines: [{ say: 'First line of it.' }, { say: 'Second line, Marco.' }, { say: 'And its end.' }], ifSilent: '', lore: id ?? '' };
  });
  const g = 'a'.repeat(64), spelare = [{ guest: g, namn: 'Marco' }];
  // a story: some entries of her life to choose from, and the model is given time to think
  const a = await chat.amne({ cfg: { ...CFG, mix: { historia: 1 } }, spelare, tableId: 'bord' });
  assert.equal(a.typ, 'historia'); assert.equal(a.rader.length, 3); assert.equal(a.rader[1].till, 'Marco');
  assert.ok(a.lore, 'she told an entry of her life');
  assert.equal(sent[0].generationConfig.thinkingConfig.thinkingLevel, 'low');
  assert.equal((sent[0].contents[0].parts[0].text.split('YOUR LIFE (')[1].match(/\n\[[a-z-]+\] /g) ?? []).length, 4, 'four entries to choose from');
  assert.match(sent[0].systemInstruction.parts[0].text, /You are Astrid/);
  assert.equal(await chat.amne({ cfg: CFG, spelare, tableId: 'bord', kvar: 2 }), null, 'the subject she is on has lines left');
  // it has begun: the story is told at this table, and that guest has heard it (the chat never retells it to them)
  chat.borjat({ tableId: 'bord', amne: a, gaster: [g] });
  chat.sagt({ tableId: 'bord', text: 'First line of it.' });
  assert.deepEqual(chat.player(g).heard, [a.lore]);
  const b = await chat.amne({ cfg: { ...CFG, mix: { historia: 1, skamt: 1 } }, spelare, tableId: 'bord', forraTyper: ['historia'] });
  assert.equal(b.typ, 'skamt', 'not a story again so soon'); assert.ok(b.gnista, 'a joke starts from a spark');
  const t2 = sent.at(-1).contents[0].parts[0].text;
  assert.match(t2, /YOUR OWN LATEST LINES AT THIS TABLE.*- First line of it\./s); assert.match(t2, /WHAT YOU HAVE ALREADY TALKED ABOUT TONIGHT.*a story from your life: the point of it/s);
  // a fact is used once per table and evening
  const fakta = new Set();
  for (let i = 0; i < 6; i++) { const k = await chat.amne({ cfg: { ...CFG, mix: { kuriosa: 1 } }, spelare, tableId: 'bord' }); assert.equal(k.typ, 'kuriosa'); assert.ok(!fakta.has(k.fakta)); fakta.add(k.fakta); chat.borjat({ tableId: 'bord', amne: k }); }
  // a conversation from the chat, and a story picked up again
  const c = await chat.amne({ cfg: CFG, spelare, tableId: 'bord', samtal: { vem: 'Marco', text: 'i sail every summer', svar: 'Lovely, Marco.' } });
  assert.equal(c.typ, 'samtal'); assert.equal(c.rader[0].till, 'Marco'); assert.equal(c.chattText, 'i sail every summer');
  const u = await chat.amne({ cfg: CFG, spelare, tableId: 'bord', kvar: 0, parkerad: { sagda: ['First line of it.'], lore: a.lore } });
  assert.deepEqual([u.typ, u.upptar, u.lore], ['historia', true, a.lore]);
  assert.match(sent.at(-1).contents[0].parts[0].text, /you were telling a story.*- First line of it\./s);
  chat.close();
});

test('a moment with a player: one thing she remembers at a time, the same player at most every third minute; the chat says when there is something to stay on', async () => {
  const { chat, sent } = hjarna((prompt) => /MESSAGE FROM/.test(prompt) ? { say: 'Lovely waters out there, Marco.', more: true, memory: 'sails in the summer', lore_used: 'none' }
    : { idea: 'a tease', lines: [{ say: 'You look like a sailor.' }, { say: 'Calm seas or storms?' }], ifSilent: 'Storms, I think.', lore: '' });
  const g = 'b'.repeat(64), spelare = [{ guest: g, namn: 'Marco' }];
  const r = await chat.bordSvar({ tableId: 'bord', meddelanden: [{ guest: g, namn: 'Marco', text: 'i sail every summer out of Gothenburg' }], spelare: ['Marco'] });
  assert.deepEqual([r.text, r.more, r.vem], ['Lovely waters out there, Marco.', true, 'Marco'], 'the chat\'s brain says there is something to stay on');
  assert.match(sent[0].systemInstruction.parts[0].text, /"more": true or false/);
  const a = await chat.amne({ cfg: { ...CFG, mix: { spelarna: 1 } }, spelare, tableId: 'bord' });
  assert.deepEqual([a.typ, a.vem, a.vinkel], ['spelarna', 'Marco', { slag: 'minne', text: 'sails in the summer' }]);
  assert.equal(a.omTyst, 'Storms, I think.'); assert.equal(a.rader[1].till, 'Marco');
  chat.borjat({ tableId: 'bord', amne: a, gaster: [g] });
  const b = await chat.amne({ cfg: { ...CFG, mix: { spelarna: 1, fundering: 1 } }, spelare, tableId: 'bord' });
  assert.equal(b.typ, 'fundering', 'not the same player again within three minutes');
  // nobody with a name at the table: nothing to build a moment from
  assert.notEqual((await chat.amne({ cfg: { ...CFG, mix: { spelarna: 5, skamt: 1 } }, spelare: [{ guest: 'c'.repeat(64), namn: 'Guest 12' }], tableId: 'annat' })).typ, 'spelarna');
  chat.close();
});

test('both games use the author and the player: the chat first, her line a breath after the last, eight seconds after a chat message', () => {
  const srv = f => fs.readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  for (const f of ['blackjack-prat.mjs', 'roulette-prat.mjs']) {
    const s = srv(f);
    assert.match(s, /const TYST_EFTER_CHATT = 8_000;/, f);
    assert.match(s, /chat\.amne\(\{/, f); assert.match(s, /svarat\((room|key), \{ namn = null, text = '', svar = '', more = false \} = \{\}\)/, f);
    assert.match(s, /B\.pausMs = paus\(c\.pratmangd, random\)/, f);
    assert.doesNotMatch(s, /valjInslag/, f);
  }
  assert.match(srv('server.mjs'), /svarat: \(room, o\) => bjPrat\?\.svarat\(room, o\)/);
  assert.match(srv('server.mjs'), /const egen = pratAt\(room\) \? await bjPrat\.rundtext\(room, names, language\)/);
  assert.match(srv('roulette-routes.mjs'), /svarat: \(key, o\) => prat\?\.svarat\(key, o\)/);
  assert.match(srv('roulette-bordchatt.mjs'), /svarat\(key, \{ namn: ms\.length === 1 \? r\?\.vem \?\? ms\[0\]\.namn : null/);
  const chat = srv('roulette-chat.mjs');
  assert.match(chat, /thinking: 'low'/); assert.match(chat, /return \{ reply, bordSvar, moderera, prat, amne, borjat, sagt,/);
});
