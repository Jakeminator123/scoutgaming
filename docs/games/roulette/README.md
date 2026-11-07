# Roulette

Europeisk roulette med enkel nolla, spelbar vid publicerade spelbord via `/play/roulette`. Spelmotorn (`services/game`, Render `croupier-v3`) äger dragning, saldo och kvitton. Aktuella spelbord kommer från publicerade versioner. Ingen komplett dealer- eller utfallsbank är godkänd enligt dokumentationens underlag; äldre demorumslistor är ingen aktuell datainventering.

[Teknisk referens](TEKNIK.md) · [Klippkarta och signaler](KLIPPKARTA.md) · [Krav på utfallsbank](UTFALLSFILMER.md) · [Klipp och format](../KLIPP-OCH-FORMAT.md)

## Regler

- 37 lika sannolika fack (0–36), oberoende serverdrag med [game-rng](../RNG.md) (`rouletteSpin`, `secure`-läge) i [index.mjs](../../../services/game/games/roulette/index.mjs). Generatorn tar bolags-, rums- och rund-ID, aldrig seed eller önskat nummer, och varje utfall bär sitt kvitto.
- Nollan är grön och ingår inte i röd/svart, jämn/udda eller låg/hög.
- [Satsningskatalogen](../../../services/game/games/roulette/rules.mjs): straight, split, street/trio, corner, six-line, dozen, column och outside, med nettovinst 35:1, 17:1, 11:1, 8:1, 5:1, 2:1 respektive 1:1. Ingen La Partage eller En Prison.
- Gränser: 1–2 000 per fält och 10 000 per runda. Personliga rundor; inget gemensamt tidsstyrt hjul.

## Kommandon

`POST /api/roulette/table` tar `op: 'state'` eller `op: 'spin'`. Spin anger `requestId`, aktuell `version`, `playerId`, `currency`, `bets` och `context: {operator, table, dealer?}`. Servern kräver att spelar-ID och valuta stämmer med den autentiserade sessionen. [`room.mjs`](../../../services/game/games/roulette/room.mjs) validerar och avräknar, och [storage.mjs](../../../services/game/games/roulette/storage.mjs) skriver saldo, bokföring och kvitto atomärt i PostgreSQL. Exakt återförsök ger samma sparade kvitto, aldrig en ny dragning; de senaste 20 kvittona sparas per spelare, bolag och spelbord.

Spelingång: `/play/roulette?operator=<slug>&table=<rum-id>&dealer=<dealer-id>`. Inloggning och demosaldo delas med blackjack. Partner-launch-konton är spärrade tills deras plånbokskontrakt stöder roulette.

## Spelbild

| Ansvar | Källa |
| --- | --- |
| Rumstillgång och publiceringskontroll | [access.mjs](../../../services/game/games/roulette/access.mjs) |
| Sida och resurser | [http.mjs](../../../services/game/games/roulette/http.mjs) |
| HTML, CSS, hjul och interaktion | [services/game/public/roulette](../../../services/game/public/roulette/) |
| Dealer, bord och bakgrund från publicerad version | [scene.mjs](../../../services/game/public/roulette/scene.mjs) |
| Gemensam publicerad spelbild | [published-scene.mjs](../../../packages/presentation/runtime/published-scene.mjs) |
| Bolag, speltyp och spelbord | [presentation-room.mjs](../../../packages/presentation/contracts/presentation-room.mjs) |
| Källmetadata för bordsmaterial | [media-specification.json](../../../services/game/games/roulette/media-specification.json) |

Spelbilden läser `/api/operators/<slug>/rooms/<rum-id>/preview` med `revision` och dealer. Ett spelbord har en speltyp. Bolagets publicerade bord (bild, MP4 eller WebM) används som scenlager; annars prototypbordet. Hjulet ritar de 37 facken i motorns `WHEEL`-ordning och en separat kula som landar i serverkvittots fack.

Dealern kopplas uttryckligen med `dealers[].rouletteIdle` (bas, högst tre varianter, inramning och handpolygoner, frysta med exakta medierevisioner) och valfritt `rouletteStart` (startgest bunden till hjulstart, kulsläpp och återgång till vila). Spelbord utan sådan koppling visas utan dealer, aldrig med blackjackens vila. Serverns kvitto bestämmer resultat och saldo; ingen film eller bild gör det.

## Återstår före godkänd medieintegration

Godkänd dealerbank och startgest, kalibrerad handkontakt och mask, separat roulette-taluppsättning, en 37-utfallsbank enligt [kraven](UTFALLSFILMER.md), samt verklig mobil, desktop, tangentbord, reducerad rörelse och fokusåtergång i en publicerad spelbild. Inga produktionssaldon ändras för acceptansprov.
