# Spelbordets klient i gamla koden (commit 09a3002b)

**Slutsats: anslutning och kommandon går att ta med nästan hela. Vyn skrivs om. Det stora hålet är att korten bara ritas genom filmkedjan, som klipps. Kortvisning, handsummor och bordsklocka måste byggas nytt innan klienten går att spela.**

Sökvägar utan mapp gäller `services/game/public/`. Radnummer avser commit 09a3002b.

| Dom | Filer | Rader (räknat) |
|---|---|---:|
| Flyttas | `shared-room-{command-client,shortcuts,waiting}`, `abort-signals` | 317 |
| Binds om | `shared-room-{client,controller,layout}`, `blackjack-entry`, `presentation-startup` | 997 |
| Skrivs om | `shared-room-{app,view}` | 1 100 |
| Klipps | `shared-room-{presentation,chat,chat-reaction,opening-speech,recorded-line,scene-transitions,film-report}` | 1 227 |
| **Summa** | 19 filer | **3 641** |

## 1. Delarna och deras ansvar

| Fil | Ansvar | Beroenden utåt |
|---|---|---|
| `shared-room-app` | Kopplar ihop allt. 45–221 binder filmen till bordet, 223–272 startar. | 7 egna moduler, 3 ur `packages/` |
| `shared-room-client` | Bara läsning över WebSocket: validering, kö, återanslutning. | repris-, reaktions-, tal- och replikkontrakt (1–5) |
| `shared-room-command-client` | Alla skrivningar över HTTP, ett kommando åt gången. | inga |
| `shared-room-controller` | Läget: snapshot, vald mark och ruta, vad som får tryckas (`available`, 57–88). | layout |
| `shared-room-view` | DOM ovanpå den gamla `index.html` (kräver elementen på rad 33). | layout, genvägar, utseende, glaseffekt |
| `shared-room-layout` | Rena regler för rutor, markstaplar, utfall och texter. | 4 kontrakt ur `packages/` (5–8) |
| `shared-room-waiting` | Förnyar köplats vid fullt bord. | får `createCommands` utifrån |
| `shared-room-presentation` | Film, kort, tal, ljud, bakgrund, placering. | 9 moduler ur `packages/`, 5 egna |
| `blackjack-entry` | Inloggning och registrering. Inte blackjack. | `canonicalGameDestination`, kontoreglerna |
| `presentation-startup` | Laddningsruta med 30 s gräns och knappen Ladda om. | inga |

## 2. Vad klienten tar emot

En meddelandetyp bär spelet: `shared-room-state` = `{roomId, snapshot, presentation}` (`client` 51–77). Fälten sätts av `services/game/shared-room/shared-room-channel.mjs` 51–62.

| Del | Innehåll |
|---|---|
| Ordning | `version`, `presentationVer`, `configVersion`, `windowId`, `roundId`, `turnSeq` |
| Tid | `serverNow`, `deadline`, `actionDeadline`, `plan{startAt,endAt,turnAt}` |
| Bord | `phase` (bets, round, settled), `owners[7]`, `seatGen[7]`, `bets[7]{main,pp,tp}`, `players` |
| Kort | `round{active,dealer,hands,legalActions,holeDraw}`; det dolda kortet skickas aldrig (servern nekar, kanalen 112–113) |
| Jag | `me{seats,available,currency,pausedUntil,insuranceDue,lastSettlement}`. `lastSettlement` bär sedan 31 december också `hands` och `dealer`, valfria och med tom lista som förval |
| Regler | `settings{language,betMs,actionMs,limits,chips,refill}` |
| Presentation | `kind` (plan, collect, window), `events` (speak, idle, deal, reveal, settle, turn), `lines`, `startAt`, `endAt` |

Övriga typer är chatt, reaktion, öppningstal och inspelad replik (`client` 292–315). De begärs med en frågesträng (339) och klipps alla.

**Fälla:** ett okänt eller felformat meddelande avslutar klienten för gott (317–318). En ny typ måste därför antingen förhandlas fram som i dag eller ignoreras uttryckligen.

## 3. Hur den ritar

| Vad | Hur | Var |
|---|---|---|
| Pengar, knappar, rutor, status | DOM, hela vyn målas om per snapshot | `view` 644–815 |
| Marker på filten | DOM-staplar, byggs bara om när stapeln ändras | `view` 249–306, `layout` 126–152 |
| Utfall | Visas först när `serverNow >= plan.endAt` | `view` 309–318, `layout` 192–202 |
| Beslutets nedräkning | Ring och text mot serverns klocka | `view` 685–699, `controller` 94–102 |
| **Kort och summor** | **SVG av `local-card-overlay.mjs` och `card-presentation/game-cards.js`, styrt av filmens rutor** | `presentation` 328–334, 744, 763 |
| Var platserna står | Filmens landningspunkter och komposition | `presentation` 765–805 |
| Ruta mot konsol | Mätning av DOM med observatörer, tak och pass | `view` 319–331, 403–629 |

- Kortritningen står inte i flyttlistan. Skärmläsartexten per hand och summa finns där (`game-cards.js` 163). Kravet på raden för `view` i listan måste därför byggas i nya `Spelbord.tsx` och `visning/scen3d`.
- `view` 403–629 (227 rader, räknat) faller när `visning/scen3d` ger platsernas läge genom kameran. Facit för pekytorna är `game-overlay-layout.mjs` 6–22 och 48–60.

## 4. Hur den skickar kommandon

Kedjan: knapp → `controller.dispatch(op)` → `intent` (108–131) → `commands.send` → `POST /api/shared-room/<rum>/command`.

| Egenskap | Värde (mätt i koden) | Rad |
|---|---|---|
| Kommandon | join, leave, bet, undo, clear, doubleBets, allSeats, repeat, ready, act, insurance, next, pause, refill, wait | `command-client` 2–8 |
| Kommando-id | UUID, samma byte skickas vid omförsök | 172–176, 178–183 |
| Samtidigt | Ett; annars `shared_room_command_busy` | 170 |
| Tidsgräns, svarstak | 10 s, 256 KiB | 117 |
| Osäkert svar | Läget `uncertain`; bara uttryckligt Försök igen | 155, 162 |
| Efter ok | Knapparna står stilla tills en snapshot når svarets `version` | `controller` 103–107, 138–140 |
| 401 eller 403 | Kommandoklienten stoppas | `controller` 144 |

Regler som ska överleva: servern avgör allt; klienten ändrar aldrig pengar eller ägarskap själv; `clear` går även efter Redo (`controller` 81–83); beslutet öppnar vid `plan.turnAt` även om bilden inte är klar (70–73); pausad spelare får bara stanna (69).

## 5. Hur den återansluter

| Egenskap | Värde (mätt i koden) | Rad i `client` |
|---|---|---|
| Väntan | 250 ms, dubblas till högst 5 s | 126, 177 |
| Budget per avbrott | 20 försök eller 60 s, sedan `offline` | 126, 178–181 |
| Väckning | `online` och synlig flik hoppar över väntan | 189–196 |
| Tidsgränser | 5 s att ansluta, 10 s för återställning (appen ger 30 s) | 127; `app` 267 |
| Kö | Högst 4 lägen; nyare läge i samma presentation ersätter | 125, 322–333 |
| Aldrig bakåt | Äldre `version` eller `presentationVer` kastas | 274, 324–325 |
| Aldrig repris | `presentationVer` förbrukas före uppspelning | 275–282, `shared-room-replay.mjs` |
| Stängning 1002, 1003, 1007, 1009 | Slut direkt | 212 |
| Stängning 1008 | En ny socket, sedan utloggad | 219–224, 321 |
| Stängning 1008 `room_config_missing` | Ett försök till | 214–218 |

Under avbrottet ligger senaste läget kvar utan knappar, med skylt och Återanslut (`controller` 171–172, 204–205; `view` 60–62, 651–655).

## 6. Var film och tal är invävda

| Fil | Invävt | Rader | Åtgärd |
|---|---|---|---|
| `app` | Bindningsläsning, dealerbyte, Dealer In och Out | 26–221 | Klipps (cirka 195 rader, räknat) |
| `app` | Varningstext för media, chatt, tal, repliker | 235–236, 245–253, 260–267, 270 | Klipps |
| `client` | Tidsbudget för film | 12–32, 276 | Klipps; en fast tidsgräns räcker |
| `client` | Chatt, reaktion, tal, repliker | 2–5, 40–50, 137–138, 206–211, 292–315 | Klipps |
| `controller` | **`connected=false` tills bilden är återställd** | 156–162 | Vänds: läget gäller direkt |
| `controller` | **`presenting` låser allt utom beslut och försäkring** | 73, 177–186 | Vänds: klockan låser, inte bilden |
| `view` | Tvingad dold solomeny, dealerrail, ljudknapp, Utseende och Musik | 74–83, 179–184, 427–434, 618–629, 746–750 | Klipps eller görs nytt |
| `layout` | `fallbackSeatLayout` ur filmprofilen | 87–109 | Klipps |
| `startup` | Väntan på klick för film, krav på dealer-id | 35–44, 37 och 47 | Klipps |
| `entry` | Rouletteretur | 10–24 | Klipps |

**Gömt i `presentation.mjs`, som inte är film och måste skrivas på nytt:**

| Beteende | Rader | Ny plats |
|---|---|---|
| Vid återanslutning läggs alla kort direkt | 249, 267–269, 297 | `klient/valj-rorelse.ts` |
| Bordsklocka `offset = serverNow - mottaget` | 273, 299 | `klient` |
| Alla kort ligger senast vid `turnAt` | 300–335 | `klient`, `visning/scen3d` |
| Nyare plan spolar fram den gamla | 336–350 | `klient` |
| Vilans signal (beslut eller mellan händer) | 77–78 | `klient` |
| Ljudvalet per flik, av som förval | 79–83, 691–694 | `klient` |
| Förladdning när man tar plats | 839–846 | `visning/scen3d` |

## 7. Vad som följer med till `spel/blackjack/klient`

| Ny fil (förslag) | Ur | Behåll | Klipp eller byt |
|---|---|---|---|
| `anslutning.ts` | `client` | 34–39, 51–91, 122–286 (kärnan), 316–366 | Allt i avsnitt 6. `readState` 51–77 binds till `kontrakt`. |
| `kommandon.ts` | `command-client` | Hela | Fälten och felkoderna (2–21) tas ur `kontrakt`, så att de inte står två gånger. |
| `bordslage.ts` | `controller` | 8–24, 35–151, 187–212 | 26–31 (partnernekanden), `presentation`-porten byts mot en som aldrig kan stoppa spelet. |
| `regler.ts` | `layout` | 10–84, 111–202 | 5–8 (gränser och antal ur `kontrakt`), 87–109, 204–214 görs om mot spelets gränsprofil. |
| `vanta.ts`, `genvagar.ts`, `avbryt.ts` | `waiting`, `shortcuts`, `abort-signals` | Hela | – |
| `uppstart.ts` | `startup` | 4–34, 45–61 | Bordet öppnar även utan dealer. |
| `Spelbord.tsx` | `view`, `app` 14–19 och 229–277 | Se nedan | Inloggningsvägen skickas in av `ytor/webb`. |

Ur `view` bärs detta över som beteende, inte som kod:

| Krav | Rader |
|---|---|
| 24-timmarspausen frågar först, fokus på Avbryt | 145–159 |
| En ruta väljs på bordet; andra trycket lägger marken | 67–73, 207–212, 756–793 |
| Sidoinsats visas först när rutan har huvudinsats | 11–16, 796–806 |
| Tangentbordsfokus överlever omritning | 332–374 |
| Knapp som byter plats tar inte tryck på 400 ms | 377–401 |
| Konsolens ändringar läses upp | 115–124, 683–684 |
| Pekytor minst 44 px, H/S/D/P | 213–217, 203–204 |
| Nedräkning på Redo mot serverns tid | 630–641 |
| Skylt och Återanslut vid avbrott, Logga in vid utgången session | 58–64, 651–655 |

## 8. Avgjort här

| Fråga | Val | Skäl |
|---|---|---|
| Var bor `blackjack-entry`? | Förslag: `ytor/webb/app/logga-in`, inte klienten | Filen är inte blackjack, läser kontoreglerna som klienten inte får läsa, och rollvalet hör dit. Målbilden avsnitt 12 säger klienten och gäller tills raden ändras. |
| Ny bindningsläsning i stället för `app` 45–221? | Nej, scenversionen följer med läget | En extra hämtning höll kort och knappar i 3–6 s enligt kommentaren vid 131–134. Byt scen när `configVersion` ändras, bakom den spelbara vyn. |
| Flytta chatten? | Nej | Den står inte i flyttlistan. |

## 9. Risker

| Nr | Risk | Sannolikhet 1–5 | Påverkan 1–5 (skattat) |
|---|---|---:|---:|
| 1 | Kortvisningen saknar ägare i leveranserna | 4 | 5 |
| 2 | Händelseformatet från etapp 4 skiljer sig från `events` och `lines`; `anslutning.ts` får bindas två gånger | 4 | 3 |
| 3 | Bildens väntan smyger tillbaka i knapplåsningen | 3 | 4 |
| 4 | Fokus, spärren på 400 ms och uppläsningen tappas när vyn skrivs om | 4 | 3 |

**Inte kontrollerat:** `spel/` finns inte än i stommen, så `kontrakt/` kunde inte jämföras. Proven för filerna är inte lästa eller körda. `local-card-overlay` är läst, `card-presentation/game-cards.js` bara genom sökning.
