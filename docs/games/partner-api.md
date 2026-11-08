# Scoutgaming Partner-API v1

Server-owned AI-dealer blackjack. The game engine (shoe, rules, outcomes, payouts) runs on our server. The AI dealer only presents the game. Partners integrate through this API. The current runtime supports internal demo funds only; external wallets and real-money operation are not enabled.

The engine implements this API in `services/game/storage/async-partner-api.mjs` (Render `croupier-v3`). The base URL is the engine's public origin, `https://www.scoutgaming.tech` in production: `PUBLIC_URL`, else `CROUPIER_PUBLIC_ORIGIN` (a blank value counts as unset). The cloud requires both to be the same HTTPS origin; a local QA start may use a loopback `http://127.0.0.1:<port>` origin. The engine refuses to start without a valid origin. All endpoints are `POST` with a JSON body unless stated otherwise.

## 1. Authentication (every request)

Each partner gets an API key and a secret from Admin (**Integrationer**). Every request carries three headers:

| Header | Value |
|---|---|
| `X-Api-Key` | your key, e.g. `ck_live_…` |
| `X-Timestamp` | Unix seconds, must be within 5 minutes of server time |
| `X-Signature` | hex HMAC-SHA256 over `${timestamp}.${METHOD}.${path}.${rawBody}` using the secret |

`path` is the URL path only (e.g. `/api/v1/table`). `rawBody` is the exact JSON string you send (empty string if no body).

Node.js example:

```js
import { createHmac } from 'node:crypto';
const KEY = 'ck_live_…', SECRET = 'cs_…', BASE = 'https://www.scoutgaming.tech';
async function call(path, payload) {
  const body = JSON.stringify(payload ?? {});
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', SECRET).update(`${ts}.POST.${path}.${body}`).digest('hex');
  const r = await fetch(BASE + path, { method: 'POST', body,
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY, 'X-Timestamp': ts, 'X-Signature': sig } });
  return r.json();
}
console.log(await call('/api/v1/ping'));
```

Errors are JSON `{ "error": "…" }` with HTTP 400/401/403/404/410/503. Key scopes: `launch`, `play`, `events`, `wallet`, `history`, `lobby`.

### Company binding

Admin creates each partner key for an active company in the engine's Studio scope.
The key's company is immutable. A bound launch, session and shared table must refer
to that same company; rotation or revocation invalidates affected sessions.
Partner players belong to the key. There is no cross-schema foreign key between
auth and Studio, so scope and active-company checks remain necessary.

Game migration 012 supplies `api_keys.operator_id`, its index and the immutable
binding. Admin refuses key creation when the column is missing. Launch claims and
URLs use the key's company, and page/socket/command checks revalidate it.
Readiness still marks 012 optional; tolerant `to_jsonb` reads, unbound-key paths
and `allowLegacyPartnerSessions` remain in the code. Their existence does not
prove a current deployment needs them. The [remaining company work](../plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans)
tracks readiness, removal of compatibility paths and isolation tests.

### Native player accounts

The intended account boundary is one company per player, with that account's
balance and game history kept separate from the same person's accounts elsewhere.
This is not yet complete: game-014 is optional and nullable; Admin and partner
creation paths can still omit the player company. `async-player-auth.mjs` reads
`playerOperatorId` tolerantly. `player_accounts.email` remains a global primary
key; company-local login names and mutable player-company binding are unresolved
product/schema decisions in the remaining work above. Never treat a free client
`operatorId` as proof of company access.

## 2. Endpoints

### POST /api/v1/ping
Returns `{ ok, key, scopes, serverTime }`. Use to verify signing.

### POST /api/v1/lobby (scope: lobby)
The retired cloud list answers **410** { "error": "legacy_lobby_retired", "url": "/lobby" }. Published tables are listed in `/lobby`.

### POST /api/v1/launch (scope: launch)
Get a game URL for one of your players. Open it in a new tab or as a top-level page; the game may only be framed by its own origin today. Embedding in an iframe on your site comes with a per-company list of allowed sites. The session lasts 6 hours. For a bound key, the server puts that key's company in the signed claims and URL; use the returned URL unchanged.
```json
// request
{ "playerId": "your-player-123", "displayName": "Jakob", "currency": "EUR", "language": "sv", "returnUrl": "https://your-site/lobby" }
// response
{ "url": "https://www.scoutgaming.tech/game?operator=<operator-slug>&launch=<token>", "expiresIn": 21600, "playerRef": "…" }
```
`playerId` is your stable technical identifier. We map it to an internal player on first use; changing `displayName` never opens another profile, wallet or memory. Optional `displayName` is untrusted presentation data only: it is normalized, limited to 40 characters and never used for authentication. If it is omitted, the dealer uses the neutral name `spelaren` ("the player"). Do not put instructions or secrets in this field.

One authenticated player can currently place bets on several boxes in the same round. A box is a table position, not a separate player identity.


### Getting a test session without writing code
In Admin, **Integrationer** can create and rotate a key, mint a test launch for it and add demo funds (internal-wallet keys only).

### POST /api/v1/table (scope: play)
Drive the table server-side without the UI (for your own front end, bots, or QA). Same engine as the UI.

Every non-`state` call needs a unique `requestId` (idempotency: replays return the original response).

New `main`, `pp` and `tp` stakes must be whole demo chips (nonnegative integers, subject to table limits). Fractional stakes are rejected without changing funds. Insurance, payouts and balances can still include half chips: a natural on a stake of 5 returns 12.50. This does not change the handling of an already-started round.

| op | body | notes |
|---|---|---|
| `state` | `{ playerId, op:"state" }` | current view, no requestId needed |
| `start` | `{ playerId, requestId, op:"start", bets:[{box:3, main:10, pp:0, tp:0}] }` | places bets and deals. `box` 0–6, sparse list is fine. Optional `version` for optimistic locking |
| `act` | `{ playerId, requestId, op:"act", action:"hit"\|"stand"\|"double"\|"split" }` | for the active hand |
| `insurance` | `{ playerId, requestId, op:"insurance", take:true\|false }` | when dealer shows an ace |
| `collect` | `{ playerId, requestId, op:"collect" }` | settles and returns balance |

Response: `{ version, shoe:{ id, total, remaining, dealt, cutAfter, cutReached, shufflePending, decks, burn }, round:{ boxes, hands, dealer, phase, active, holeDraw, legalActions }, balance, requestId, presentation:[…] }`. Shoe order, burn card and the hole card's identity are never exposed before reveal. See *Presentation events* below.

### POST /api/v1/demo-credit (scope: wallet, internal wallet only)
`{ playerId, amount }` adds demo funds for integration testing. `amount` must be a JSON number from 0.01 to 100000 in whole cents; sub-cent amounts are rejected. The same normalized amount is credited and journaled. Keys with a wallet URL receive HTTP 503 (external wallet disabled).


### POST /api/v1/assets (scope: lobby)
The legacy Astrid manifest is retired. A valid signed request with the `lobby` scope receives **410** `{ "error": "legacy_assets_retired" }`. Authentication and scope checks still run first (401/403); the optional `dealer` value no longer selects a manifest. The endpoint reads no dealer metadata or media.

Partner clients must handle this retirement response instead of expecting scene URLs, camera geometry or stream/deal/speech catalogues. The published game uses its registered published version.

Existing public media aliases are a separate contract: the engine checks registered media before the retired local-dealer route guard. A registered alias can therefore be served before that guard. When no registered media response is returned, the guard answers **410** `local_dealer_retired` for retired local-dealer paths. Retiring this manifest endpoint does not remove Neon records, Blob objects or registered aliases, and does not establish that every old media URL returns 410.

### Presentation events (on every `table` response and on the event stream)
Each non-`state` `table` response includes `presentation`: an ordered list of what our dealer does for that state change. Play them in order.

| type | fields | meaning |
|---|---|---|
| `speak` | `line`, `blocking?` | speech cue `line`, not a playable file URL. `blocking` = wait before dealing |
| `deal` | `to` (`box`/`dealer`), `box`, `handIndex`, `card` (`{r,s}` or null), `faceDown`, `shoeDraw`, `clip.action`, `clip.fallback` | deal direction `clip.action`, with `slide` as the rendering fallback. Place the server's card at `to`/`box` using the client's table layout. `faceDown` = show card back |
| `reveal` | `to:"dealer"`, `card`, `shoeDraw` | flip the dealer's hole card |
| `turn` | `box`, `handIndex`, `legalActions` | highlight the active hand, show its buttons |
| `settle` | `dealerTotal`, `dealerBlackjack`, `hands[{box,stake,returned,outcome}]` | pay out. `outcome`: win / blackjack / push / lose |
| `idle` | | return dealer to idle loop |

Cards are ordered by `shoeDraw` (server draw order), so the sequence is exactly what a real table would do.

New events omit the retired Astrid-specific `clip.prefer` filename hints. `clip.action`, `clip.fallback`, card facts and event order are unchanged. Stored responses may still contain old hints when an idempotent request is replayed; clients must not require them or treat them as a media binding.

### GET /api/v1/events (scope: events or play) — server-sent events
Live stream of presentation events for one player, for clients that render in real time (bots, second screens, or your own UI driven by another process).

```
GET /api/v1/events?playerId=<id>&key=<X-Api-Key>&ts=<unix seconds>&sig=<hex>
sig = HMAC-SHA256( `${ts}.GET./api/v1/events.${playerId}` , secret )
```
Events: `hello` on connect, then `round` with `{ op, requestId, version, phase, balance, events:[…presentation] }` after a newly committed non-`state` `table` call with presentation events for that player. State reads and idempotent replays do not publish another event. Keep-alive comment every 25 s. Reconnect with a fresh `ts`/`sig` (5-minute window).

### POST /api/v1/balance (scope: wallet)
`{ playerId }` → `{ playerId, balance, currency }` from the internal demo wallet. Keys with a wallet URL receive HTTP 503; no external wallet is contacted.

### POST /api/v1/history (scope: history)
`{ playerId?, from?, to?, limit? }` (limit ≤ 1000) → `{ rounds:[{ id, playerId, tableVersion, shoeId, op, requestId, stake, delta, currency, round, at }] }`. Every bet, action and settlement is logged with the full round state at that moment. Use this for reconciliation and regulator exports.

`from` and `to` are inclusive instants in `YYYY-MM-DDTHH:mm:ss[.fraction]Z` or `YYYY-MM-DDTHH:mm:ss[.fraction]±HH:mm` format. Equivalent timezone offsets match the same rounds, including when milliseconds are omitted. Rounds have millisecond precision; a `from` between stored milliseconds matches only later rounds, while `to` includes earlier rounds. For example, `from: "2026-11-03T01:00:00.0001Z"` excludes a round at `.000Z`, and `to` at that same instant includes it. Invalid calendar dates, missing timezones, non-string or empty bounds, and bounds outside UTC years 0000–9999 return HTTP 400. Omit either field to leave that side unbounded.

## 3. Wallet availability

Without a wallet URL the key uses the internal demo wallet (starts at 0; integration testing only). A payout credits game balance; it is not a withdrawal to a bank account.

External wallet integration is disabled in the current PostgreSQL runtime. If a key has a wallet URL, `/api/v1/launch`, `/api/v1/table`, `/api/v1/demo-credit` and `/api/v1/balance` return HTTP 503 before creating a player or changing funds. Admin test launches are also blocked. The server does not call the configured URL and never falls back to internal demo funds for that key.

External wallet support requires a separate implementation and verification of reservations and recovery. There is currently no supported debit/credit callback contract or real-money integration to enable.

## 4. Engine boundaries

- Game engine and AI dealer are separate. The dealer layer has no write access to shoe, outcomes, payouts or balances.
- RNG: cryptographic OS random (`crypto.randomFillSync` via `packages/game-rng`), Fisher-Yates shuffle without modulo bias, 8 decks, cut card at 312, one burn card, no mid-round shuffle.
- This API guide does not establish certification or real-money acceptance.

## 5. Support

Scout Gaming Group, Kevin Negash — kevin.negash@scoutgaminggroup.com

## 6. Retired generations endpoints

The `/api/v1/generations` endpoints (catalogue, `/:id/video` and `/mapping`) were removed on 2026-11-08. The public origin no longer forwards them to the engine (`backendPlatformPath` in `packages/navigation/server/platform-routing.mjs`), so the web frontend answers them like any path it does not have (**404**, whatever the method). Behind the signed ingress the engine treats them as unknown `/api/v1/` paths: **405** for methods other than POST, and a POST is authenticated like every partner call (**401** without a valid signature, then **404** `unknown endpoint`). The published game plays only the registered published version.
