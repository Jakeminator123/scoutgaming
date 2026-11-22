# The show: how the dealer's own talk works, and the knobs that steer it

For the blackjack and the roulette with an AI dealer (Astrid, Paow). This explains how the dealer's own talk is made,
which knobs there are, what each one does and how to try a change.

**Status 18 Nov 2026:** on `kevin-staging`. The method was tried outside the game first (a simulated table with the
game's model and persona); with a real voice, mouth and GPU it is new, so the numbers below are from that simulation.

## The method in a minute

The dealer hosts the table like a radio host: she talks most of the time, mostly with the players at the table, and
everything she says is written by the model for that table at that moment. Nothing of the show is recorded. Two roles:

- **The author** writes her next subject ahead of time, the whole of it in one call (a story from its first line to its
  punchline). She sees who is at the table, what she remembers about them, the chat and what has happened in the game.
  `server/roulette-chat.mjs` (`amne`), the prompt in `server/show-forfattare.mjs`.
- **The player** says the next line a breath after the last one, also while she deals and while players decide.
  `server/blackjack-prat.mjs`, `server/roulette-prat.mjs`. The rules without a model: `server/show-director.mjs`.

### One subject at a time

She stays on one thing until it is finished and then changes the subject, as a person does:

1. **The chat first.** She answers at once. If the player gave her something to build on (told her something about
   themselves, asked about her life) she stays in that conversation. A "haha" or a short answer gets its answer only,
   and she goes on where she was.
2. **Else she finishes the subject she is on.** A story is told from its beginning to its end.
3. **A story a conversation cut off is picked up again** when the conversation is over ("Back to my dad…"). One waits at most.
4. **Only when she has nothing to build on** does she start something new, drawn from `mix`.

### Three kinds of talk

| Kind | How it is made | Rule |
|---|---|---|
| **Answers** (chat replies, welcomes, the round's line) | Written in the moment | Go before everything else. |
| **The show** (the subjects above) | Written ahead by the author | Fills the time that is left. |
| **Calls** ("Bust", "Blackjack", "No more bets") | Recorded, as before | Blackjack: said within 2 s of the card or not at all (`CALLS_LATE`). Roulette: fixed times her talk always yields to (`FRI`). |

The game never waits for the talk and the talk never waits for the game. So the show's lines never speak of a card or a
hand on the felt: they are said up to half a minute after they were written. What is about the game right now is the
**round's line**, written in the moment (see `rundreplik`).

### What the subjects are built from

The model does not vary itself: left alone, every other subject is about coffee, the hour and night shifts. So each
subject gets a building block drawn by the code, and no block is used twice at a table in an evening. The blocks are
material, never lines: the text is always written in the moment.

| Subject | Building block | Where |
|---|---|---|
| A story (`historia`) | Four entries of her life to choose from | the dealer's `lore.json` in the persona folder |
| A moment with a player (`spelarna`) | ONE thing she remembers about them, or something they wrote a while ago, or (when she knows nothing) a question to get to know them | the dealer memory, tonight's chat |
| A fact (`kuriosa`) | One reviewed fact | `server/show/kuriosa.json` |
| A joke, a musing, a question to the table | A spark: what it is about | `server/show/gnistor.json` |
| The game so far (`kvallen`) | One thing that stands out (her own busts, a player's wins) | counted from the rounds |
| A conversation (`samtal`) | What the player wrote and what she answered | the chat |

**Three lists anyone can add to without touching code:**

- **`lore.json`** (the persona folder): her life. More entries, more stories. Astrid has 25; a story is told once per
  table and evening, at most every fourth subject. When they are used up Astrid tells small moments from the same
  life; Paow, a real person, then tells no stories at all.
- **`server/show/kuriosa.json`:** facts about cards, casinos, blackjack and roulette. Add only what is documented. The
  list was written from general knowledge and should be read by someone who knows the subject.
- **`server/show/gnistor.json`:** everyday subjects for jokes and musings. Never luck, money or how to play.

## The knobs

One file per game: `server/show/blackjack.json` and `server/show/roulette.json`. The server reads a file again within
10 s of a change. Change one knob at a time.

| Knob | What it does | Blackjack | Roulette |
|---|---|---|---|
| `pratmangd` (0-100) | How densely she talks: the pause between two lines of hers. 100: 0.8-1.5 s, 80: 1.5-3 s, 60: 3-6 s, 40: 6-12 s, 20: 15-30 s, 0: nothing of her own | 80 | 80 |
| `amnespaus_s` (`min`-`max` seconds) | How long the table breathes before a NEW subject starts, counted from the last thing she said herself (a line, an answer in the chat, a welcome; in the blackjack the round's line too; never a recorded call). The pace inside a subject is not touched. Not before a conversation from the chat, not when a story is picked up again. 0-0: off | 10-18 | 10-18 |
| `repliklangd` (`min`-`max` words) | How long her lines are (she says about 2.4 words a second). In the roulette `max` is a hard limit | 8-18 | 6-12 |
| `tradlangd` (`min`-`max` lines) | How long she stays on a subject. A story: mid to `max`; a moment with a player, a fact: `min` to mid; a conversation: 1 to mid; a joke, a musing, the game so far: 1 to `min`. The author chooses within the span, never padding | 2-5 | 2-5 |
| `tillSpelare` (0-1) | The share of her own subjects (story, fact, joke, musing) in which she turns to a player by name, one player per subject | 0.6 | 0.4 |
| `mix` | What she starts when she has nothing to build on (weights). The same sort never comes again until two others have been | see the file | see the file |
| `fragaVar_s` | The least time between two questions of hers. It grows by itself for every question in a row nobody answered | 60 | 90 |
| `svarstid_s` | How long she waits after a question before she says the line written for a silent table and moves on | 6 | 6 |
| `rundreplik` | Her line about the round (below). `true`, `false`, and in the roulette `"alltid"` | true | true |
| `tystVidDoldaKortet` | Blackjack: no line of hers starts while her own hand is played (the drum roll) | true | - |
| `perRunda` | Roulette: the most lines in one sweep. How many a gap holds is counted from its length (four without the round's line first, three with it) | - | 4 |
| `svepAndning_s` | Roulette: the pause between two lines of one sweep | - | 0.5 |

### `rundreplik`: her line about the round

- **Blackjack:** when players came out ahead, her own words about the round in place of the fixed "Congratulations, …"
  ("Two blackjacks in one round! My twenty felt so good for a second, Rickard."). The server knows her hand when it
  starts to be played, so the line is written then and said when the last card has landed. If the model is slow (1.8 s)
  or the guards stop the line, the fixed line is said as before.
- **Roulette:** when a player came out ahead (congratulations by name), or the zero or the same number twice in a row
  stands out. A round nobody won gets no line: she goes straight on with her subject. Before 18 Nov she commented on
  every round; `"alltid"` gives that back.

### The roulette: one sweep that ends at "No more bets"

A subject cut in two by a spin is spoilt: the set-up before the throw, the point 40 seconds later. So in the roulette a
subject is said in one sweep, or it waits for the next gap. Emil 18 Nov (evening): "she must be able to talk in the clip
where she throws the ball", and "many lines one after the other on a subject, then quiet for a while until the next
one, as the new blackjack".

- **The gap** runs from when the picture is back on her (21 s after the throw, or after her line about the round) until
  "No more bets" moves her mouth, about 4.7 s after the NEXT throw starts: a good 22 s, and she talks while she throws.
  Her mouth is laid on whatever clip the table shows (the throw clip too), so the length of the idle clips does not
  matter. Where "No more bets" starts comes from the lip sync (`roulette-lipsync.mjs spann`).
- **The lines of a sweep** follow each other half a second apart (`svepAndning_s`).
- **The sweep is laid to end** 0.8 s before "No more bets". Her voice for the whole sweep is made first
  (`roulette-lipsync.mjs rostFore`): only the voice says how long a line is (counted from the words, the sweeps ended 5 s
  early on staging). The quiet comes before her subject, not between her last word and the throw.
- **The author is told** how many lines the gap holds (at most `perRunda`) and how many words they may have in all,
  once the ball is thrown: by then the server knows whether the round's line comes first.
- **A story that fits is told whole.** Only when the gap holds fewer lines than a story needs is it told in two halves
  with the throw between them: the first half ends on a hook, the second picks it up.
- **A line that would run into "No more bets"** (an answer in the chat came in between) waits for the next gap.
- **The quiet before her next subject** is the spin: "No more bets", the ball, the number, the picture of the wheel.
  With `amnespaus_s` 10-18 s every round still gets a subject; from about 25 s some rounds go by without one.

A round, in seconds after the throw starts: 0-4.7 the end of her sweep, 4.9-6.5 "No more bets", 9-12 the ball lands and
the number is called, 21 the picture is back on her (and her line about the round when someone won), about 27-43 her
next sweep, over the next throw at 39.

### `amnespaus_s`: air between her subjects

Emil 18 Nov, after an evening at the table: "she talks my ear off. I like the pace once she has started a story or a
subject, but there must be much more of a pause between subjects, questions and jokes." In the simulation (blackjack,
ten minutes): off, she talks 66-68 % of the time and starts 22 subjects; 6-10 s: 56-58 % and 16-20; 10-18 s: 46-51 %
and 14-15; 15-25 s: 41-43 % and 11. More of the calls are heard with a pause (14 of 19 against 11 of 19). The next
subject is written when the pause is nearly over, so it builds on the chat and the game as they are then. In the
roulette the spin lies between two subjects already (20 s at the least): the same 10-18 s changes nothing there, and
with 40-55 s about every other round goes by without a subject (the round's line does not count there).

## Fixed rules (not knobs)

- A message in the chat becomes her subject only when the chat's brain says there is something to stay on (`more`), and
  never on fewer than five words. An answer of hers that ends on a question: she waits for the reply.
- What she remembers about a player is always in front of the author (so she never asks what she knows), but it is a
  subject only in its own moment with them, one thing at a time, and the same player at most every third minute.
- The game so far is written between two rounds only, dropped when the next round is settled, and the same thing (her
  busts, a player's wins) comes at most once in five minutes.
- A player who leaves: the name is taken out of the lines that wait; a moment with that player is dropped.
- How she is asked to talk (`HANTVERK` in `server/show-forfattare.mjs`): every line carries something, the concrete
  before the general, a subject ends on its strongest line and never on a summary, the lines differ in length.
- Never a card or a hand on the felt, never advice, luck or what comes, never a player's losses or anyone's money, never
  anything new about her own life beyond the persona. The game's own guards apply to every line, and lines about the
  game are also checked for the word luck and for talk of a run of wins.
- Only for active players (a move, a bet or a chat message within 5 min) and only with a warm lip-sync worker.

## What it costs

Per table and hour, from the simulation: blackjack about 230-260 model calls (0.75-0.85 million tokens in, 50 000 out),
roulette about 190 (0.5-0.6 million in, 50 000 out). The author takes 2 s in the median and 6-9 s at the most (it
thinks a little: `thinkingLevel: low`; the chat's replies keep `minimal`). A line's voice is made when it is ordered, so
a line that is never said costs no voice.

## What the simulation showed

Ten minutes of active play per run. "Before" is the rules of 13 Nov run on the same simulated table.

| Run | She talks | Before | Silences over 5 s | Before |
|---|---|---|---|---|
| Blackjack, three players who chat | 66-68 % | 46-49 % | 10-12 | 30-31 |
| Blackjack, nobody writes in the chat | 68 % | 41 % | 7 | 38 |
| Blackjack, Paow | 67 % | 45 % | 5 | 31 |
| Roulette, three players who chat | 41-44 % | 37 % | 24-33 | 30-37 |

The blackjack gains much in time: the subjects are ready before the gap comes and are said over the deal. The roulette
gains little in time and much in coherence: every round gets one whole small subject instead of a loose line.

## If something feels wrong

| What you notice | Turn |
|---|---|
| She talks too much | `amnespaus_s` up (more air between her subjects), or `pratmangd` down (more air between her lines) |
| Dead moments | `amnespaus_s` down, `pratmangd` up, `svarstid_s` down |
| She goes on too long about one thing | `tradlangd` down |
| "Bust" and "Blackjack" are heard too seldom | `repliklangd` down, `pratmangd` down |
| She says names too often | `tillSpelare` down |
| Too impersonal | `tillSpelare` up, more `spelarna` in `mix` |
| Too many questions | `fragaVar_s` up, less `spelarna` and `bordsfraga` in `mix` |
| Too much about her own life | less `historia` in `mix` |
| Too little about the game | more `kvallen`, `rundreplik` on |
| The stories run out | more entries in the dealer's `lore.json` |
| The same kind of jokes and musings | more sparks in `server/show/gnistor.json` |
| A fact is wrong | correct it in `server/show/kuriosa.json` |
| Roulette: too many lines in a row | `perRunda` down |
| Roulette: the lines of a subject too close or too far apart | `svepAndning_s` |
| Roulette: a subject every round is too much | `amnespaus_s` up (from about 25 s some rounds go by without one) |
| The text sounds wrong in another way | not a knob: the author's task in `server/show-forfattare.mjs` |

## Tests

`test/show-director.test.mjs` (the rules, the prompt, the author in the chat's brain), `test/blackjack-prat.test.mjs`
and `test/roulette-prat.test.mjs` (the players). In the server log every subject is one line:
`blackjack prat [room]: historia skrivet, 4 repliker på 5312 ms (the idea of it)`.

## Not done yet

- A line's voice is made when the line is ordered (about 4.5 s before it starts in the blackjack, 7 s in the roulette),
  not when the subject is written.
- In the blackjack she does not hold a line back for a call she knows is coming; the calls keep their own rule
  (within 2 s of the card or not at all).
- The round's line in the blackjack comes only where the fixed congratulations came before (players ahead, four names
  at the most), not for her own blackjack or a round where everyone pushed.
- Swedish, Portuguese and Korean use the same English tasks with the language named; only English has been read through.
