# Roulette (staging)

European roulette with Astrid 2.0 as the dealer, built beside the blackjack (Emil, 30 Oct). It has its own pages,
tables and share links, so the blackjack's routes, tables and page policy are unchanged.

| Address | What |
|---|---|
| `/studio/roulette/` | Roulette Table Studio: dealer, wheel (Champagne, Classic Black), room (Champagne, Emerald, Onyx, Penthouse), limits, name. Same back office sign-in as `/studio/`. |
| `/t/<slug>` | A roulette table's share link (blackjack tables are matched first; slugs never collide) |
| `/roulette/?table=<slug>` | The game. Behind the same demo gate as the blackjack page: a studio table or a signed-in account. |
| `GET/POST /api/studio/roulette-table` | A table's choices / build a table (signed in, same origin, rate limited) |
| `POST /api/roulette/chat` | The dealer's chat reply (text), 8 messages a minute per guest; `/api/roulette/chat/forget` clears what the dealer remembers about the guest |
| `GET /api/roulette/round?table=<slug>` | The table's shared round: the server's clock, the previous and the current round, the last 100 numbers |
| `POST /api/roulette/bets` | A guest's bets for the open round (the whole list each time, by the guest cookie), checked against the table's limits |

**Shared rounds (Emil 2 Nov).** Everyone at a table (or in the demo without a table) plays the same round; nobody presses
PLAY. `server/roulette-rounds.mjs` runs one round every 35 seconds on a wall-clock grid, so no timers are needed:

| When | What |
|---|---|
| `kastAt` (every 35 s) | Astrid starts the throw clip; the wheel gets its push where her hand pushes it (per clip: `wheelImpulseMs`, ~1 s or ~2 s in) |
| (every round) | The round always spins, with or without bets on the table, as at a real casino (Emil 10 Nov). Until then a round without bets was skipped and a bet after a decision point 1.5 s before the throw moved the throw to just after the close |
| `kastAt + 5 s` | No more bets, ~3 s after the wheel started, as a live dealer does it. The number is drawn here, never before |
| ~`kastAt + 22.5 s` | Result and payout done; betting is open ~17.5 s until the next close. A countdown of its own above the chips (seconds in a ring, a bar, orange for the last 5 s, red for the last 3, then NO MORE BETS) shows the last 15 seconds; the main button is REPEAT when you have nothing on the table |

The idle clips rotate: a clip played recently weighs little and one not played for a while weighs more (`js/vila.mjs`), so
all of them come round while the calm ones still lead (about 43 % calm, 29 % chair turns, 29 % gestures between rounds;
`verktyg/idle-variation.mjs` in the prototype simulates an hour).

The page (`public/roulette/js/bordet.mjs`) asks for the state every second and right after each close, and keeps
its own estimate of the server's clock. The idle clips are chosen so that one ends at `kastAt`, or the one playing then is a
calm one that can be cut (`js/vila.mjs`). Because the number is only drawn at the close, the page plans the ball from the
round's seed towards a neutral pocket and, once the number is known, turns the rotor a whole number of pockets while the ball
is still on the track (~7 s, finished before the ball leaves it). The pockets are all alike, so the ball's path is the same in
every browser and it lands in the drawn number (`test/roulette-rounds.test.mjs` checks this with the physics). The balance
is still play money in the page; the server keeps each guest's bets per round to decide whether to spin and to list the
round's winners by name. `?solo=1` (and the recording tools) still play alone with the PLAY button.

**Server.** `server/roulette-routes.mjs` holds all of it; `server.mjs` only wires it in (an import, `roulette.api`,
`roulette.http`, `.mjs` served as JavaScript, and blackjack slugs and roulette slugs reserving each other).
Tables are saved in `roulette-tables.json` beside `studio-tables.json`. If the roulette files are missing it turns
itself off and the blackjack server runs on. Tests: `test/roulette.test.mjs`, `test/roulette-rounds.test.mjs`.

**Chat (Emil 1 Nov).** `server/roulette-chat.mjs`: one Gemini call per message (`ROULETTE_CHAT_MODEL`, default
`gemini-3.6-flash` with minimal thinking, falling back to `gemini-3.5-flash-lite`), off without `GEMINI_API_KEY`. Always sent:
the shared rules, the roulette facts and the dealer's core and style examples (`server/roulette-personas/`). Per message: the
table now (phase, last numbers, won or lost, never amounts), the guest (name, visits, at most three remembered notes that fit,
stories already heard, their last exchanges with the dealer) and the recent table chat. The dealer's life (`lore.json`) is
offered only when the chat touches the topic, never to a guest who already heard it. Memory is the blackjack's
`dealer-memory.sqlite` (same table, same dealer id) plus `roulette_lore_heard` in the same file. Every reply passes the
blackjack's guard plus a roulette guard (predictions, "due", "on a roll", "good luck", "next spin"); real distress and real
personal data get reviewed replies without the model. Text only for now; voice and lip-sync come next. Tests:
`test/roulette-chat.test.mjs` (a fake Gemini, no tokens).

**Lip-synced chat replies (Emil 2 Nov).** Astrid answers with her voice (Cartesia, `draggeVoice` astrid2) and a moving
mouth; the text appears when the voice starts, never before, and without a worker, a voice or a patch in time the reply is
text only. It is the blackjack's moving lip sync (`server/rorlig-lipsync.mjs`, the same worker) with her roulette clips as
avatar `astrid2r` (croupier-lipsync-worker 1994531, release *avatarer*), on its own serverless endpoint `h3f2ss0wdbu7wp`
(`ROULETTE_RORLIG_ENDPOINT_ID` overrides; on where `rorligOn()` is). `server/roulette-lipsync.mjs`: the chat route makes the
voice and a talk on the asker's screen (`startAt` = now + 1.8 s); the worker's map covers the chain of clips the page will
show while she talks (`public/roulette/js/kedja.mjs`, laid the same way on both sides: the clip on screen, idle clips, the
round's throw if it comes during the reply, calm clips after it). The page plays that chain, fetches the pieces from
`/api/roulette/lip/<id>` (`js/lappar.mjs` = the blackjack's `lip-layer.js` with this address) and blends the patch into
the dealer shader before the key (`js/dealer.mjs`). A chain laid again (a talk laid on it) remaps the talk from there.
`POST /api/roulette/lip/warm` (page open, chat focus) keeps a worker; it leaves 8 min after the last activity.
`GET /api/roulette/lip/status` shows it. Tests: `test/roulette-lipsync.test.mjs`.

**She talks on her own (Emil 2 Nov).** No recorded lines: `server/roulette-prat.mjs` decides, `roulette-chat.mjs prat()`
makes the line with her persona and guards, `roulette-lipsync.mjs tal()` says it to the whole table (voice, lip sync, the
text in the chat when she starts). After a round someone bet on (a spin nobody bet on is only called by the number) she
congratulates the players who came out ahead by name, or comments on the zero or the same number twice in a row, never
what comes next, ~21 s after the throw; a round nobody won gets no line (Emil 18 Nov; the knob `rundreplik`). With
players at the table she hosts it like a show (Emil 13 and 18 Nov): her next subject is written ahead of time, the
whole of it (`roulette-chat.mjs amne()`), and said in one sweep between the winners and the next "No more bets". The
method, the knobs (`server/show/roulette.json`) and what the subjects are built from: [SHOW.md](SHOW.md). One talk
track per table (replies and lines never overlap). Only while a worker is warm. The pieces reach the page the moment
they are made (`GET /api/roulette/lip/<id>?efter=n` waits for the next piece).

**Never the voice without the mouth (Emil 3 Nov).**
- The page starts her voice only when the whole line's mouth is already there, or provably arrives in time. It must be at least 0.5 s ahead of the voice, arriving at a rate (measured during the line) that keeps it ahead to the last word. Otherwise the line is text only (`spel.mjs hinner`).
- The lead is laid for the slowest page. Each page measures how long a mouth piece (12 frames, 0.5 s of talk) takes to fetch and decode (`lappar.mjs styck()`) and sends it with the chat and the round polls (`&styck=`).
- `roulette-lipsync.mjs forsprang(dur, styck)` gives a reply, or a line to the table, the lead its slowest active page needs for its length. It is at least the old 2.4 s, at most 10 s.
- The worker starts a line as soon as it is known (`horizonMs` 12 s).
- A body frame without its own patch borrows the nearest frame's patch in the same clip, from the same moment of the talk, and draws it at its own place. The mouth places come from `media/dealers/astrid2/roulette/lapprutor.json`, made from avatar `astrid2r` by metodik `lapprutor.py`.
- Every page reports what each line became when it is over:
  - voice or text only, and why
  - how much of the mouth was there when the voice started
  - while the voice was heard, frames with a mouth (own or borrowed), silent on purpose, or without one (pieces not there yet, or the wrong clip on screen)
- Reports go to `POST /api/roulette/lip/rapport`. They carry no names and no guest token, are limited to 20 per minute per guest, and the server keeps the last 300. The summary and the last 40 are at `GET /api/roulette/lip/rapporter`.

**Slow internet, below 1 Mbit/s (Emil 3 Nov).**
- The mouth pieces come in three quality levels (`roulette-lipsync.mjs NIVAER`, `GET /api/roulette/lip/<id>/<del>?q=`):
  - 0: the worker's own, 256x512 crf 20, ~25 kB a piece (~400 kbit/s while she talks)
  - 1: the same size at crf 30, ~9 kB, hardly visible
  - 2: 128x256 at crf 32, ~3.3 kB, a little softer
- The server codes a piece again with ffmpeg, once per piece and level, as it arrives, in ~50 ms of one core. On any failure the page gets the original (`X-Lapp-Q`).
- The page picks the best level where a piece takes at most ~300 ms to fetch and decode. It steps down at once when one is slow, and up when the level above would provably make it. The first level comes from the game's own downloads at load (Resource Timing).
- Pieces are fetched in order, at most two at a time, each in the level that holds when it is fetched.
- At level 2 the voice is AAC 32 kb/s (`.../ljud?q=2`).
- Reports at `GET /api/roulette/lip/rapporter` show per line which quality level the pieces came in (`nivaer`).
- Tested through the bridge: at 400 and 250 kbit/s every line had voice and the mouth on 100 % of the frames. Only the first line after the connection got slower mid-game was text, while the page found its level.
- A line to the table is said at least 6.5 s after it is made, so a gesture a page is in ends before it. A page also swaps a gesture it has queued for a calm clip when a line is coming, and seeks a calm clip back to the chain's frame.

**Number calls (Emil 2 Nov).** Astrid calls the number ("6, black.", "Zero.") in her voice (Cartesia Freja) when it
shows full screen over the wheel, where she is not on screen, so no lip sync: `media/dealers/astrid2/roulette/nummer/<lang>/
<n>.mp3` (37 files, -16 LUFS), the catalogue's `nummer: {mapp, sprak}`. Loaded as soon as the number is known.

**Round winners.** After each round the winners at the table are listed on the left (count, total, one line per winner, by
the name from the chat's Nickname box), as in other live roulette games, and leave when the next spin starts.

**Page policy.** The game page gets the global Content-Security-Policy plus the hash of its inline import map
(three.js) and `blob:` for the wheel module, which the page runs as a blob (`public/roulette/js/hjul.mjs`). Every
other page keeps the global policy.

**Files.**
- `public/roulette/`: the game. Index, `katalog.json` (dealers, wheels, rooms, limits), `js/`, `3d/` (wheel and physics), `vendor/three/`.
- `public/studio/roulette/`: the roulette Table Studio. `studio-kevin.css` is the studio's stylesheet verbatim.
- `public/media/dealers/astrid2/roulette/`: Astrid's green throw clips, idle clips and still (Emil 17 Nov: only clips of one colour family, so every cut is seamless: 19 idle, 2 throws; the older idle, throws and the reaction clips are removed), each clip folder also in AV1, HEVC and H.264.
- `public/media/roulette/`: rooms, wheel and studio previews.

**Not yet.**
- The outcome is drawn by this server (shared rounds) and the balance is a demo balance in the page. The engine's spin call, a real wallet and back office limit tiers come next.
- Rounds live in the server's memory: a restart starts the tables' history again.
- No voice or lip-sync for the dealer's calls (the chat replies have them).
- No phone layout.
- One dealer.
- The green clips are regenerated later, which also closes the small gap between Astrid's side and the wheel rim.

**Tempo, No more bets and more (Emil 3 Nov).**
- **Rounds** (`server/roulette-rounds.mjs`): betting opens when a round is done and lasts 20 s (`BETTING`). The countdown shows the whole 20 s.
  - The throw is at `stangerAt` − 5 s (`LEAD`), as on a real table. Every round spins, bets or not (Emil 10 Nov); a bet in the last seconds counts in the same round.
  - The number is drawn at the close. Betting opens again 23 s after the throw (`SNURR`).
- **No more bets** (`public/roulette/js/utrop.mjs`, catalogue `utrop`): she says it at every close, in the calm clip `idle_vantar_f124_s37001` that the throw glides into (Emil 17 Nov: on a clip of the new colour family; the older clips are out of the game). Three readings of the same line (`nomorebets-1..3`, Emil 14 Nov: not the same sound every time); the round's seed picks one, so the whole table hears the same.
  - It is made in advance by `mockups/26_…/gor-utrop.mjs` (17 Nov: `mockups/37_…/utrop/gor-utrop.mjs`, the same three voice takes on the new clip): Cartesia Freja and the roulette lip sync, with 1.38 s of silence so the voice falls on the close. There are three variants, each also in the lighter levels.
  - The voice starts on the clip's clock, and each frame gets the patch made for it. The camera stays on her until she has said it.
  - Her replies and lines keep clear of it (`roulette-lipsync.mjs undvik`).
- **The mouth follows the voice:** a frame's own patch is used only when it was made for this moment (±3 frames). Otherwise the patch of this moment is borrowed from the nearest frame of the same take and drawn at this frame's place. Reports count `kroppSen`.
- **While a reply is awaited** only calm clips play, and replies get calm chains.
- **Winners:** each has `netto`. She congratulates only those ahead.
- **Her clock:** Swedish time (`roulette-chat.mjs klockan`).
- **Spin sound:** the rotor and the rolling ball at 10 % (`ljud.mjs SNURR`).
