# Motorns signaler: kontrakt för presentation och OpenClaw

Spelmotorn (`services/game`, Render `croupier-v3`) äger kort, sko, saldo och utfall. Allt som ska visas eller talas skickas ut som **signaler** efter att spelsteget är committat. Presentationen (spelarens klient) och OpenClaw/Director läser signalerna; de skriver aldrig tillbaka in i spelet. Det här dokumentet är läsguiden; det maskinläsbara kontraktet är [`packages/presentation/contracts/engine-signals.json`](../../packages/presentation/contracts/engine-signals.json), läsaren [`engine-signals.mjs`](../../packages/presentation/contracts/engine-signals.mjs) och provet [`test/presentation/runtime/engine-signals.mjs`](../../test/presentation/runtime/engine-signals.mjs). Koden går före texten: provet jämför varje lista i kontraktet med motorn, kanalen, Director och OpenClaws runtimepaket i båda riktningarna.

## Var signalen finns

| Bord | Lagring | Kontrakt |
| --- | --- | --- |
| Delat bord | `croupier_game.shared_table_outbox`, raden skrivs i samma transaktion som spelsteget; `payload.presentation` har `{contract, kind, op, action, windowId, configVersion, before, after}` | `blackjack-presentation/1`; `kind` är `plan`, `collect` eller `window` |
| Enspelarbord | `croupier_game.native_presentations` (`player_id`, `request_id`, `version`, `payload`) | `POST /api/presentation/select` slår upp den committade instruktionen; browserns kort används aldrig |

Inget nytt databasfält behövs: kontraktet pekar på de rader som redan finns (Neon-migrering `009-shared-blackjack.sql` och `product-schema.sql`). Spelmotorns läsförmåga förhandlas med headern `X-Presentation-Capability-Version` ([kapabilitetskontraktet](../media/PRESENTATION-RUNTIME.md#runtimekapabilitet)).

## Vad som skickas

`presentationEvents()` i `services/game/presentation/partner-presentation.mjs` gör spelsteget till en ordnad lista av händelser. Det finns sex typer; fyra är klippfack och två är spelfakta:

| Typ | Publika fält (delade bordets kanal släpper inte igenom något annat) | Fack |
| --- | --- | --- |
| `speak` | `type line blocking family silent speechTake` | `speak.goodluck`, `speak.insurance`, `speak.double`; alla andra repliker i `speak.other` med repliken som situation |
| `deal` | `type to box handIndex faceDown shoeDraw family card clip filmedTake filmedTransitions` | `deal.dealer` (`dealer-up`/`dealer-hole`), `deal.player.left` (box 0–1), `centre` (2–4), `right` (5–6) med `box<n>` |
| `reveal` | `type to shoeDraw family card filmedTake filmedTransitions` | `reveal.dealer/dealer-hole` |
| `idle` | `type family` | `idle.ready/ready` |
| `turn` | `type box handIndex legalActions` | inget fack; vilareaktionen `turn` |
| `settle` | `type dealerTotal dealerBlackjack hands[box stake returned outcome]` | inget fack; vilareaktion `blackjack`, `dealer-bust`, `win-big`, `win-small`, `push` eller `lose` |

`family` är `eventId/situation`, till exempel `deal.player.centre/box3` eller `speak.other/placebets`. Så heter klippen: samma namn används av klippkartan i Admin, importguiden (`clip-naming.mjs`) och den publicerade versionen. `transition.shoe` (`to-shoe`, `from-shoe`) är ett fack men ingen egen motorhändelse; det följer med som `filmedTransitions.before`/`after` på det giv- eller vändsteg som behöver det. `transition.scene` (`enter`, `exit`: dealer kommer in och går ut) är också ett fack utan motorhändelse; spelbordets konfiguration bär valet som `sceneTransitions {enter, exit}`. Kontraktet markerar sådana fack med `emitted: false`, och provet läser den mängden ur kontraktet.

Repliker som motorn uttalar är tio: `goodluck`, `insurance`, `double`, `placebets`, `dealerblackjack`, `blackjack`, `dealerbust`, `win`, `push`, `lose`; den publicerade versionen binder `speechTake` bara för dem. Enspelarklienten (`services/game/public/app.mjs`, `blackjack-feedback.mjs`) utlöser ytterligare tre i ett spelsteg: `greeting` vid entrén, `bust` när en hit går över 21 och `sidebet` när en sidoinsats vinner. De skickas som `{type: 'speak', line}` utan `speechTake` till `POST /api/presentation/select`, som släpper igenom varje replik-ID som matchar `^[a-z][a-z0-9]{1,39}$` (gemen bokstav först, sedan gemener eller siffror) och väljer dealerns standard. De fyra återstående av de sjutton replik-ID:na (`peek`, `chatter1`, `chatter2`, `farewell`) finns bara i repetitionspanelen (`?rehearsal=1`, `dealer-rehearsal.mjs`), som erbjuder alla repliker; inget spelsteg utlöser dem. Även `chatter1` och `chatter2` når `select` med sin siffra. Kontraktet listar klientens repliker under `emitter.singlePlayerClient`. Provet utgår från den listan och kräver att `select` släpper igenom varje replik; klientens `voice.say`-anrop läses inte som text.

### Resultatrepliken

Servern väljer en resultatreplik för hela bordet vid avräkningen (`settlementLine` i `partner-presentation.mjs`, efter Emils `outcomeSpeech`); klienten väljer inte. Repliken sägs aldrig om den är fel för de flesta händer den talar till. Spruckna händer förlorade när kortet landade och räknas inte, utom när alla händer har spruckit. Då är repliken `lose`. Regeln, i ordning:

1. Dealerns eget utfall, när det gäller alla händer. `dealerblackjack` sägs när ingen hand får lika med egen blackjack. `dealerbust` sägs när ingen hand har spruckit, eftersom texten säger att bordet vinner.
2. De kvarstående händernas gemensamma utfall. Vinner alla blir det `blackjack` om en vinnande hand är en naturlig blackjack, annars `win`. Får alla lika blir det `push`, och förlorar alla blir det `lose`.
3. Blandat utfall: det som gäller för mer än hälften av de kvarstående händerna. Blackjack räknas som vinst.
4. Annars sägs ingen resultatreplik.

Lika bredvid en sprucken hand blir alltså `push`. En vinst och en förlust vid samma bord ger tystnad, och dealerns blackjack mot en ensam spelares blackjack ger `push`. Admins förklaring per replik (`apps/admin/lib/dealers/speech-line-use.mjs`) säger samma sak.

Enspelarklienten (`announceRound` i `blackjack-feedback.mjs`) avgör efter spelarens nettoresultat med sidospel och försäkring. Dealerns blackjack sägs inte heller där när spelaren får lika med egen blackjack. En replik som saknas i dealerns bank hoppas över tyst. Reserverna sägs vid sin egen tidpunkt, aldrig i stället för repliken. `bust` har `lose` som reserv: när alla händer har spruckit står dealern utan att dra, och avräkningen säger `lose` om ingen `bust` hördes under rundan. `greeting` har `goodluck` vid rundstart som reserv, och den sägs redan vid varje start. `sidebet` har ingen reserv.

## Hur ett klipp väljs per fack och dealer

| Fack | Val | Fält på signalen |
| --- | --- | --- |
| `speak.*` | Dealerns uttryckliga standardval i den publicerade versionens projekt: variant-ID `<dealerId>.<eventId>.standard` för de tre dedikerade facken, `<dealerId>.speak.other.slot-<replik>` för övriga. Kräver `recordedSpeech` för exakt dealer, replik och spelbordets språk (`en` eller `sv`) samt godkänd AV-granskning. Ingen sökning i biblioteket. | `speechTake {id, sha256}` för motorns tio repliker; spelas direkt bara när den publicerade versionens `lane.openclaw.speak` är `off` och vilan inte följer `rules`; annars, och alltid för klientens egna repliker, väljer `POST /api/presentation/select` samma standard |
| `deal.*`, `reveal.dealer` | Dealerns filmprofil: en tagning per nyckel `<target>:<posevariant>` med `target` 1–7 (box + 1), `dealer`, `hole` eller `flip` och posevariant `base` (REDO → REDO), `i` (VILA → REDO), `v` (REDO → VILA), `iv` (VILA → VILA), `u` eller `iu`. `u` och `iu` är spelbara tagningar med samma poser som `v` och `iv` men bas- respektive i-tagningens spår (samma film med påhängd retur till VILA); `v` och `iv` är egna tagningar, separat filmade med eget spår (en studiokopia får binda dem till bas-/i-filmen med påhängd retur). Sekvensplaneraren utgår från bastagningen och lägger till `i` när steget måste börja i VILA och `u` när det måste sluta i VILA; har profilen `v`/`iv` för samma mål spelas den, annars `u`/`iu`. I ett klippfilnamn vid import läses `-u`/`-iu` som `v`/`iv`. En dealer utan egen profil använder PAOW:s som standard. | `filmedTake {profileId, takeKey, id, sha256}` |
| Givvariant (`deal.player.*`) | `film.schemaVersion: 3`, högst 16 varianter per dealer med egen uppmätt profil. Väljs bara när `lane.openclaw.deal` är `rules`, inne i speltransaktionen, och förbrukar ett väntande uppspelningsvillkor. | `filmedChoices` på planen (`eventIndex, type, shoeDraw, box, variantId, profileId, takeKey, id, sha256`) |
| `idle.ready` | Dealerns `idlePolicy`: basklipp och vilosekvens. Ett klipp med `use: openclaw` eller `rules` kan föreslås en gång (högst 30 s) efter en committad tur/avräkning eller ett chattsvar. | Förslag `{videoId, requestId, expiresAt}` |
| `transition.shoe` | Till skon före en kedja som börjar i REDO, från skon efter en kedja som slutar i REDO. | `filmedTransitions {before, after}` |
| `transition.scene` | Dealerns sparade fackstandard per riktning (`<dealerId>.transition.scene.slot.enter`/`exit`): helscensklipp i 16:9 med inbakad miljö. Ett tomt fack stoppar aldrig spelet. | Inget; spelbordets konfiguration `sceneTransitions {enter, exit}` |

Urvalsläget per fas är den publicerade versionens `lane.openclaw.<fas>` med faserna `idle`, `deal`, `reveal`, `speak`, `probe` och lägena `off`, `rules`, `random`, `shadow`, `active`. `turn`, `settle` och `idle` läses under fasen `idle`. Spelarens begäran kan aldrig vidga läget; saknat läge är `off`.

## Vad OpenClaw och Director får läsa

Director (`packages/director/engine.mjs`, tjänsten `services/openclaw/lab/src/server.mjs`) tar bara emot de sex typerna och projicerar varje händelse till kontraktets `eventPaths` (`type`, `line`, `blocking`, `to`, `box`, `handIndex`, `faceDown`, `shoeDraw`, `clip.action`, `card.r`, `card.s`, `dealerTotal`, `dealerBlackjack`, `hands.outcome`, `hands.box`, `legalActions`). Insats, utbetalning, saldo, spelaridentitet och dolt kort når aldrig modellen: ett dolt kort blir `card: null` och en avräknad hand bara `{box, outcome}`. Begäran till OpenClaw är `{requestId, catalogRevision, event, context, nodeId, candidates[{variantId, label, priority}], baselineVariantId}` och svaret exakt `{requestId, catalogRevision, variantId}`. Ett råd kan bara peka på ett redan tillåtet klipp; servern binder publicerad version, medie-UUID och hash.

Vilareaktioner på delat bord skickas som `sourceRef.kind: 'game-event'` med händelsen namngiven `turn`, `blackjack`, `dealer-bust`, `win-big`, `win-small`, `push` eller `lose`, giltig 30 s, bara i lägena `active` och `shadow`. OpenClaws runtimepaket (`services/openclaw/lab/deploy/runtime-bundle/`) ger rollerna `croupier-director`, `croupier-chat`, `croupier-operator` och `croupier-speech` den begreppsmodellen; provet kontrollerar att runtimepaketet bara namnger fack som finns i kontraktet. Personaprofilen (version 1, [dealer-chat-persona.mjs](../../packages/presentation/contracts/dealer-chat-persona.mjs)) styr ton bland redan tillåtna kandidater; filnamn, `v3`-namn och versionsnummer är aldrig instruktioner ([OpenClaw-guiden](../AI/openclaw/README.md)).

## Att läsa kontraktet från kod

```js
// Relativ sökväg från den egna modulen, här från services/game/:
import { ENGINE_SIGNALS, engineSlotFor, engineSignalFields } from '../../packages/presentation/contracts/engine-signals.mjs';
engineSlotFor({ type: 'deal', to: 'box', box: 3 });   // { eventId: 'deal.player.centre', situation: 'box3', family: 'deal.player.centre/box3', clipChoice: 'filmed-profile' }
engineSlotFor({ type: 'settle' });                     // null: spelfakta, inget fack
engineSignalFields('speak');                           // ['type', 'line', 'blocking', 'family', 'silent', 'speechTake']
```

Ändra en signal så här: ändra koden, uppdatera `engine-signals.json` i samma PR, kör `node --test test/presentation/runtime/engine-signals.mjs` och Atlas (`python tools/system-map.py --strict-anchors`). Kartan visar kedjan motor → kontrakt → presentation/OpenClaw i grafen **Motorns signaler**.
