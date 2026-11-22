// The show's author (Emil 18 Nov, show-director.mjs): what the model is asked when it writes her next SUBJECT, the whole
// of it in one call, and how its answer is read. roulette-chat.mjs (amne) calls it with the dealer's persona, the table's
// chat and memory; no model and no state here.
//
// What made the talk worth listening to (tried outside the game 17-18 Nov, docs/SHOW.md):
//   - The whole subject in one call, with some thought (thinkingLevel low): the author writes ahead and has the time. A
//     story written three lines at a time does not know how it ends.
//   - Her life is the persona's own (lore.json): the stories are built from it. Left to invent, she has a new brother
//     every night. Outside the stories only what is in the persona's core comes up.
//   - Every line carries something. A subject's length is a span: two good lines rather than three with one of padding.
//   - The model does not vary itself (coffee, the hour and night shifts in every other subject). So each subject gets a
//     building block drawn by the code and used once per table and evening: a SPARK for a joke, a musing or a question to
//     the table (show/gnistor.json), ONE fact for the trivia (show/kuriosa.json), ONE thing she remembers about the
//     player for a moment with them, and the list of what she has already talked about tonight.
//   - What a prompt names is drawn out, also after "never". The tasks say what she DOES.
//   - Questions are sparse, and every question comes with a line for when nobody answers.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { slutarMedFraga } from './show-director.mjs';

const LANGS = { sv: 'Swedish', en: 'English', pt: 'Brazilian Portuguese', ko: 'Korean' };
// luck is no word of hers in a line about the game, and a win says nothing about skill or a run of wins
export const TUR = /(?<!\p{L})(luck|lucky|luckily|unlucky|fortune|tur|otur|tursam|tursamt)(?!\p{L})/iu;
export const SVIT = /on a roll|streak|hot hand|the hang of|sharp pick|reading the (wheel|cards)|i rad nu|flyt/i;

const filer = new Map();
/** The building blocks of a game: { kuriosa: [{id, text}], gnistor: [text] } (server/show/). */
export function underlag(game, dir = path.join(import.meta.dirname, 'show')) {
  const nyckel = `${dir}|${game}`;
  if (filer.has(nyckel)) return filer.get(nyckel);
  const las = (fil) => { try { return JSON.parse(readFileSync(path.join(dir, fil), 'utf8')); } catch { return {}; } };
  const k = las('kuriosa.json'), g = las('gnistor.json');
  const u = { kuriosa: [...(k.gemensamt ?? []), ...(k[game] ?? [])], gnistor: [...(g.vardag ?? []), ...(g[game] ?? [])] };
  filer.set(nyckel, u);
  return u;
}

// How a good host talks. Written as what she DOES.
const HANTVERK = `HOW YOU HOST (this is why people stay at your table):
- Every line carries something: a picture they can see, a turn they did not expect, a kind tease, an opinion of your own, or a punchline. A line any dealer could say at any table is left out; the subject is simply one line shorter.
- Concrete beats general: a name, a number, an object, the exact words someone said. ("He ordered six desserts, all for himself" is a line. "People eat a lot on holiday" is not.)
- You have opinions, a dry understated humour, and you laugh at yourself first.
- A subject ends on its strongest line: the punchline, the picture, the tease. Then you stop: the last line is never a summary, a moral or a remark about how nice something is.
- Rhythm as in speech: the lines differ in length, and a punchline is short.
- You talk WITH the people at your table: you turn to one of them in the middle of a thought ("Rickard, you can guess what happened next", in your own words) and make them part of what you are telling.`;

const antal = (a, b) => (a === b ? `${a} line${a > 1 ? 's' : ''}` : `${a} to ${b} lines`);
/**
 * The subject as a task. a-b: so many lines it may have. fraga: she may end on a question (they are sparse). vem + vinkel
 * (a moment with a player), fakta (trivia), gnista (a joke, a musing, a question to the table), sticker (the game so
 * far), trad (a conversation), harLiv (a story: there are entries of her life to choose from).
 */
function uppdrag(typ, { a, b }, { p, game, vem = null, vinkel = null, fraga = true, trad = null, fakta = null, gnista = null, sticker = null, harLiv = true }) {
  const reserv = 'Also give "ifSilent": what you say a few seconds later when nobody has answered (your own answer to it with a turn, or a quick tease about the silence), one short line.';
  switch (typ) {
    case 'historia': return `A STORY FROM YOUR LIFE, ${antal(a, b)}, told to the table from its beginning to its end with nothing else in between. ${harLiv ? 'Take ONE of the entries under YOUR LIFE: the one that follows most naturally from what was just said at the table, if one does. Put its id in "lore".' : 'A small moment of your own that belongs in your life as WHO YOU ARE describes it, with the places and people already in it: nothing that changes who you are, nobody new in your family.'} Tell it as you would at a dinner table: the first line drops them into the scene, the middle raises it one step at a time with the details that make it real (what someone said, what it looked like), and the last line is the payoff: the twist, the picture or the dry remark they will remember. Nothing about anyone's money or luck.`;
    case 'samtal': return `A CONVERSATION. ${trad.vem} wrote in the chat: "${trad.text}" and you answered out loud: "${trad.svar}". That answer is said. Now you stay with what THEY brought up for ${antal(a, b)}, and it stays about them and their subject: a tease about what they told you, your opinion on it, what you picture when you hear it, or another player you pull in by name because it touches them too. Your own life comes into it for half a sentence at most, and only when it truly matches. Line 1 is a new thought with new content (your reply to their message is already made, so it does not agree or reply again). Each line adds something; when there is no more to add, it is shorter.${fraga ? ` The last line may be ONE question that moves it on: specific to what they said, fun to answer in a few words (then: ${reserv}). Or it simply ends on your best line.` : ' It ends on your best line, not on a question (you asked one a moment ago).'}`;
    case 'spelarna': return `A MOMENT WITH ${vem}, ${antal(a, b)}, all to them: for a moment they are the star of the table. ${vinkel.slag === 'minne' ? `You remember this about them from before: "${vinkel.text}". Play on it: what you picture when you think of it, what it says about them, a kind tease with a point of view.`
      : vinkel.slag === 'chatt' ? `Earlier tonight they wrote in the chat: "${vinkel.text}". You come back to it now, as a host who does not forget what a guest said: what you have been thinking about it since, a kind tease, a picture.`
        : `${vinkel.kand ? 'What you remember about them has had its moment tonight, so now you find out something NEW about them, on other ground' : 'You know nothing about them yet, so you get to know them'}: a line of your own that leads into it, then a playful, specific question that is fun to answer (the usual ones about where they are from and how they are doing are too dull for your table).`} It is about who they are, not about how they play.${fraga ? ` The LAST line is a question to them that they would enjoy answering: specific, a little unexpected, easy to answer in a few words (not about bets or money, and new: see the questions already asked). ${reserv}` : ' It ends on the tease or the picture, not on a question (you asked one a moment ago).'}`;
    case 'kvallen': return `THE GAME SO FAR, ${antal(a, b)}, on this one thing that stands out tonight: "${sticker}". Said with a twinkle, as the host of a show notes the score: ${game === 'blackjack' ? 'your own cards are fair game for self-irony' : 'the wheel is fair game for a tease'}, a player's wins get a warm nod by name. It is something that HAS happened; it says nothing about what comes next, and it is not a reason for anything.`;
    case 'kuriosa': return `A LITTLE-KNOWN FACT, ${antal(a, b)}. THE FACT (it is true as it stands; you say it in your own words but exactly as careful as it is written: a "mention" stays a mention, "credited to" stays credited, and no other facts are added): "${fakta}" First the fact itself, said plainly, as something you enjoy knowing. Then your take on it: what is odd or funny about it, what you picture, or the player at the table it suits. The last line lands the joke or the picture.`;
    case 'skamt': return `SOMETHING FUNNY, ${antal(a, b)}, about: ${gnista}. A true thing seen from an odd angle, self-irony or a dry understatement, the way a funny person talks. ${p.jokeStyle ?? ''} With two lines, the second tops the first. Never about losing money or luck.`;
    case 'bordsfraga': return `A LITTLE GAME FOR THE WHOLE TABLE, ${antal(a, b)}, about: ${gnista}. A playful question anyone can answer in the chat in a word or two: a this-or-that where pride is at stake, a quick vote, a small confession. First your own stake in it (your opinion, said with conviction), then the question as the LAST line. ${reserv} Never about bets, money or luck.`;
    default: return `A PASSING THOUGHT, ${antal(a, b)}, about: ${gnista}. One small thing you have noticed or wondered about, and it goes somewhere they did not expect: the last line turns it. Not a question.`;
  }
}

/**
 * The prompt for one subject.
 *   p: the persona { name, realPerson, jokeStyle };  tid: the time of day in a word ("evening")
 *   bord: { namngivna [names], onamngivna (count), minne [{ namn, vet [..] }], kvallen (facts, or null), chatt [{ who, text }],
 *           egna [her latest lines], fragor [questions she asked tonight], amnen [what she has talked about tonight] }
 *   typ, spann { a, b };  upptar: the story in trad { sagda, lore, utanUpptakt } is picked up again
 *   bygge: { vem, vinkel, fakta, gnista, sticker, liv [{ id, text }], vand [names she turns to] }
 *   trad: a conversation { vem, text, svar };  forra: her last line before this subject;  fraga: she may ask a question
 *   langd { min, max } words;  perRunda: the roulette (the lines the gap before "No more bets" holds);  ordMax: and the
 *   words they may have in all
 * → { prompt, svarsform (for the persona's last line), schema }
 */
export function amnePrompt({ p, game, lang = 'en', tid = 'evening', bord, typ, spann, upptar = false, trad = null, bygge = {}, forra = null, fraga = true, langd, perRunda = null, ordMax = null }) {
  const FAKTA = `the facts of your life: you tell them fresh, in your own words; how you tell it is yours, but who did what, the names, the numbers and the years stay exactly as written${p.realPerson ? '. REAL PERSON: only what is written here is known about your life; no event, person, place or detail is added' : ', and no new family members, colleagues, jobs or homes are added'}`;
  const liv = bygge.liv?.length ? `YOUR LIFE (${FAKTA}):\n${bygge.liv.map((e) => `[${e.id}] ${e.text}`).join('\n')}`
    : upptar ? '' : `YOUR PAST: here only what is written under WHO YOU ARE comes up, in passing and exactly as written; ${p.realPerson ? 'you are a real person and nothing is added to your life' : 'no other people, years or events from your life are added'}.`;
  const om = [
    `AT YOUR TABLE NOW: ${bord.namngivna.length ? bord.namngivna.join(', ') : 'nobody with a name'}${bord.onamngivna ? `${bord.namngivna.length ? ', and ' : ''}${bord.onamngivna} guest${bord.onamngivna > 1 ? 's' : ''} without a name (you speak to them as "you" or with the whole table)` : ''}.`,
    bord.minne?.some((m) => m.vet.length) ? `WHAT YOU REMEMBER ABOUT THEM FROM BEFORE (you know it, so you never ask about it; each thing is a subject only in its own moment with them, and this is not that moment unless the task says so):\n${bord.minne.filter((m) => m.vet.length).map((m) => `- ${m.namn}: ${m.vet.join('; ')}`).join('\n')}` : '',
    bord.kvallen ? `THE EVENING SO FAR AT THIS TABLE (facts, all of it has already happened):\n${bord.kvallen}` : '',
    `THE CHAT AT THE TABLE TONIGHT, both sides, oldest first:\n${bord.chatt.slice(-16).map((c) => `${c.who}: ${c.text}`).join('\n') || '(nothing yet)'}`,
  ].filter(Boolean).join('\n\n');
  const sak = upptar
    ? `WHAT YOU DO NOW: you were telling a story${trad.utanUpptakt ? '' : ' and a conversation in the chat came in between'}. What you had told so far:\n${trad.sagda.map((x) => `- ${x}`).join('\n')}\n${trad.utanUpptakt ? 'Go straight on from exactly where you stopped' : 'Your first line takes the table back into the story in three or four words of your own (the place or the person you left off at) and then goes on from exactly where you stopped'}, and you tell it to its end in ${antal(spann.a, spann.b)}. The last line is the payoff: the twist, the picture or the dry remark they will remember.`
    : `WHAT YOU TALK ABOUT NOW: ${uppdrag(typ, spann, { p, game, vem: bygge.vem, vinkel: bygge.vinkel, fraga, trad, fakta: bygge.fakta, gnista: bygge.gnista, sticker: bygge.sticker, harLiv: Boolean(bygge.liv?.length) })}`;
  const halvor = perRunda && typ === 'historia' && !upptar && spann.b > perRunda ? `THE WHEEL BREAKS IN, so this story is told in two halves and needs at least ${perRunda + 1} lines: lines 1 to ${perRunda} are said before a spin, the rest about half a minute later, when the number is in. So line ${perRunda} ends on a hook that makes them want the rest (you may promise it for after the spin, in your own words), and line ${perRunda + 1} takes them back into the story in a few words before it goes on.` : '';
  const overgang = upptar || typ === 'samtal' ? ''
    : forra ? `BEFORE THIS you were on another subject, and the last thing you said was: "${forra}". That subject is finished. The new one begins in your first line with its first picture or fact, the way a person's thoughts move on: when it grows out of what was just said, the content shows that by itself.`
      : 'This is the first thing you talk about at this table.';
  const vand = bygge.vand ?? [];
  const tilltal = !bord.namngivna.length ? 'WHO YOU TURN TO: nobody at the table has a name: you speak to "you" and to everyone.'
    : typ === 'spelarna' || typ === 'samtal' ? ''
      : typ === 'kvallen' ? 'WHO YOU TURN TO: a name only where the facts are about that player; otherwise the whole table.'
        : vand.length ? `WHO YOU TURN TO: once in this subject you turn to ${vand[0]} by name${vand[1] ? `, and once to ${vand[1]}` : ''}, in the middle of a thought, where it lands best. All the other lines are to the whole table and carry no name.` : 'WHO YOU TURN TO: the whole table; this subject carries no names.';
  const prompt = [`Language: ${LANGS[lang] ?? 'English'}.`,
    `It is ${tid} in Sweden; the players may be in other time zones. (This is only so that your words fit the time of day; the hour itself is not a subject.)`,
    'YOU ARE HOSTING THIS TABLE LIKE A LIVE SHOW. You talk while you deal and while they play, as a radio host talks over the music: the game never waits for you and you never wait for the game. You stay on ONE subject at a time, as people do, and you tell it to its end.',
    HANTVERK, om, liv,
    bord.amnen?.length ? `WHAT YOU HAVE ALREADY TALKED ABOUT TONIGHT, oldest first (these subjects and the things in them are used up: you are on new ground now):\n${bord.amnen.slice(-14).map((x) => `- ${x}`).join('\n')}` : '',
    bord.egna?.length ? `YOUR OWN LATEST LINES AT THIS TABLE, oldest first (each opening, phrase, joke, fact and picture in them is used up):\n${bord.egna.slice(-30).map((x) => `- ${x}`).join('\n')}` : '',
    bord.fragor?.length ? `QUESTIONS YOU HAVE ALREADY ASKED TONIGHT (each is used up, also in other words and to other players):\n${bord.fragor.slice(-16).map((x) => `- ${x}`).join('\n')}` : '',
    sak, halvor, overgang, tilltal,
    `RULES FOR EVERY LINE:
- Spoken out loud, ${perRunda ? `${langd.min} to ${langd.max} words. ${langd.max} words is a hard limit here: the wheel leaves room for no more, and a longer line pushes the rest of the subject to the other side of a spin. One sentence, or two very short ones` : `${langd.min} to ${langd.max} words as a rule, one or two sentences`}; a punchline or a quick turn may be shorter.${perRunda && ordMax ? `\n- The lines are said in one go, right up to "No more bets": all of them together have at most ${ordMax} words.` : ''}
- The lines are said over the coming minute, in the middle of the game, so they stay clear of the felt: no card, hand, total or bet of this moment, nothing a player should do, no luck, nothing about what comes.
- A player's evening: wins and neutral things only. Their losses and busts are left alone, and rounds are not counted. Money is not a subject either: nobody's winnings, nobody's losses.
- Names only from AT YOUR TABLE NOW and only where WHO YOU TURN TO gives you one. The name sits inside the line or at its end, where it falls in speech; when the line before was to the same player, "you" is enough.
- A question only where the task gives you one. No greeting, no welcome, no goodbye.${lang === 'sv' ? '' : `\n- Every word in ${LANGS[lang] ?? 'English'}: the odd Swedish word of yours stays out of these lines (a Swedish word that IS the fact you are telling may be named).`}`,
    'Answer with JSON: {"idea": in a few words, what makes this worth hearing (the turn, the picture, the tease), "lines": [{"say": the line}], "ifSilent": "" unless the task asks for it, "lore": the id of the entry of YOUR LIFE you told, or ""}.'].filter(Boolean).join('\n\n');
  return { prompt, svarsform: '{"idea": ..., "lines": [{"say": ...}], "ifSilent": ..., "lore": ...}',
    schema: { type: 'OBJECT', properties: { idea: { type: 'STRING' }, lines: { type: 'ARRAY', items: { type: 'OBJECT', properties: { say: { type: 'STRING' } }, required: ['say'] } }, ifSilent: { type: 'STRING' }, lore: { type: 'STRING' } },
      required: ['idea', 'lines'], propertyOrdering: ['idea', 'lines', 'ifSilent', 'lore'] } };
}

/**
 * The model's answer as lines. ren(text) → the line through the game's guards, or null. A line the guards stop takes the
 * rest of the subject with it (a subject without its middle or its end is no subject).
 * → { rader [{ say, till, sagNamn }], omTyst, lore, ide, sparrade }
 */
export function lasAmne(out, { typ, spann, namngivna = [], vem = null, trad = null, livIds = [], ren }) {
  const skrivna = (out?.lines ?? []).slice(0, spann.b), rader = []; let sparrade = 0;
  for (const x of skrivna) {
    const say = typ !== 'historia' && TUR.test(String(x.say ?? '')) ? null : ren(x.say);
    if (!say) { sparrade++; break; }
    // whom the line is to: the name said in it; in a moment with a player or a conversation, else the one it is about
    const namnd = namngivna.find((n) => new RegExp(`(?<!\\p{L})${String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u').test(say)) ?? null;
    rader.push({ say, till: namnd ?? (typ === 'spelarna' ? vem : typ === 'samtal' && namngivna.includes(trad?.vem) ? trad.vem : null), sagNamn: Boolean(namnd) });
  }
  const hel = rader.length === skrivna.length && rader.length > 0;
  return { rader, omTyst: hel && slutarMedFraga(rader.at(-1).say) ? ren(out?.ifSilent) : null,
    lore: typ === 'historia' && livIds.includes(out?.lore) ? out.lore : null, ide: String(out?.idea ?? '').slice(0, 140), sparrade };
}
