# Shared recorded-card presentation

This is shared presentation infrastructure, independent of a scene's identity.
The standard scene uses it to project server-owned cards onto measured film.
Adding or removing a scene must not delete these modules or shared calibration.

Imported selectively from `scout-gg/croupier`, branch `codex/astrid-languages`,
commit `0d12b7a559d328a333598b7e583b980e88d7925c` (Kevin review delivery).

- `card-table-layout.js`, `card-face-tracks.js`,
  `dealer-hand-occlusion.js`, `dealer-hand-tracks.js`: unchanged source files
  from `public/`. Includes hole/flip measurements, now activated with their exact source media.
- `card-face-projection.js`: source `public/card-face-projection.js`; `triangleMatrices` is Kevin's later corner pin
  (`origin/kevin-staging`, `GRID`, `squareToQuad`): a 3x3 mesh in perspective instead of two affine triangles.
- `game-cards.js`: source `public/game-cards.js`; helper imports and back
  media URL adapted, with later presentation-only changes noted below.
  `back-scout.png` is the source `public/media/cards/` image. The browser loads
  it from `/images/cards/back-scout.png`, which the Vercel frontend serves from
  `apps/web/public/images/cards/` (byte-identical to `media/game/runtime/cards/`).
  `/media/` is not served in the cloud: the engine answers 404 and the frontend
  copies no media.
- `renderer-support.js`: minimal product DOM/color/display-total adapters.
  No game engine, wallet, provider, login or server code imported.
- `calibration.mjs`: source manifest positions/dimensions plus the ten
  standard local MP4 SHA-256 hashes. Their Git blobs matched the source films;
  `test/presentation/layout/local-card-overlay.mjs` also checks actual bytes and the adapted
  source renderer regression cases.

The product adapter is `../local-card-overlay.mjs`; it uses server snapshots
and `requestVideoFrameCallback` media time from the existing PerformancePlayer.
Unknown hashes, seat mismatches and unmeasured variants use a static completion
fallback. These must not be reported as calibrated hand contact. No filmed
collection/pickup integration is claimed. Visual approval requires browser review;
passing these tests alone does not establish that approval.

## The filmed card

A dealer clip carries its own prop: a white card, and a black one for the hole card. `filmedPropRect` names the part of
the film the game's card stands in for, and `local-card-overlay` hands it to the compositor, which keys it out with
the dealer's skin left in place (`scene.propCard`). Along the track that is the tracked card's own four corners (`quad`,
keyed with a soft edge for the whole movement, since her hands are drawn above the game's cards); from its landing frame
also the resting card's rectangle. A profile without a track keeps the rectangle from the landing. The cut stays until
the next clip is prepared, so a held last frame does not bring it back.

## Hole/flip and preparation — 2026-09-29

Source `public/media/deal/hole.mp4` and `flip.mp4` copied byte-for-byte into
`emil/dealklipp-v1/deal/deal_hole` and `deal_flip`. Both 1080×1920, 24 fps;
67 and 56 frames. Full hashes are in `calibration.mjs` and the generated
manifest. The card cursor uses first-visible frame 45 for hole and 31 for flip.
Only a committed server reveal can select the flip; client rank/suit are ignored.

`verified-video-buffer.mjs` and PerformancePlayer adapt the ideas from source
`video-buffer.js` / `video-preloader.js`: LRU cache and one inactive decoder.
The implementation retains SHA-256 checks, independent abort ownership, pinned
URLs, 15-second fetch timeout and one-clip lookahead. 96 MiB cache target;
currently playing/prepared clips are pinned until released. Preloading is
limited to standard films for the already committed opening sequence; it does
not call selectors, models or game commands. A different selected variant
replaces the preparation. No iOS verification bypass is imported.

## Soft totals — 2026-10-13

Adapted Kevin's `public/game-events.js` total label and `public/game-cards.js`
badge sizing from reference `f15b2af`. Both product card renderers now show
soft hands as `7/17` and completed 21 as `21`. Labels only use presented cards;
hidden hole cards remain excluded. Wider badges preserve the dealer fan's
clearance. Card coordinates, measured contact frames and media are unchanged.
`test/presentation/layout/local-card-overlay.mjs` covers these display and hidden-card boundaries.

## Regression coverage

`test/blackjack/blackjack-presentation.mjs` checks presentation order against committed
server draws and preserves hidden-card boundaries across 300 deterministic rounds.
`test/blackjack/blackjack-core.mjs` compares fixed cards, outcomes, money and proof signatures
captured from the independent migration engine over two complete shoes. The small
reference is `test/fixtures/blackjack/regression.json`; duplicate executable engine
and browser snapshots have been removed. Its source blob IDs and cryptographic
digests are historical evidence, not requirements on the current state layout.

`test/presentation/runtime/postgres-presentation-flow.mjs` exercises the coordinator, durable receiver,
restart/replay and exact media selection against a synthetic frozen native-film
publication on the QA runner's isolated PostgreSQL cluster. Current publication
uses the frozen package's registered dealer, filmed profile and per-media
`mediaTiming` through `packages/presentation/server/native-room-game-material.mjs`.
The historical K04 catalogue, revision helper and timing fixtures have been removed;
they had no product consumer. These tests do not approve real production media.

## The landing

The game's card leans from the filmed card into its own place as far as the filmed card has travelled
(`filmedTrackLean`), so it stands in its place at the release cue. Cards already on the table start to make space a
quarter of a second before contact and take half a second (`FILMED_GLIDE`). The dealer's upcard steps aside as far as her
incoming card has travelled. A deal without film keeps the plain glide from contact.
