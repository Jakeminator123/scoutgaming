# Talhändelser och talkö: vilka repliker spelkärnan utlöser, och Emils kö mot vår

7 november 2026, kväll. Läsande granskning av grenen Samling 17 (`bd3ca8fce`). Ingen kod ändrad, inga sviter körda. OpenClaw-minnet och chattreaktionerna utreds separat av sidosessionen scoutgaming-5e och behandlas inte här.

## Fråga

1. Svarar talklippen på händelser som faktiskt kommer från spelkärnan, och heter vissa fel?
2. Finns Emils logik för att förgenerera tal parallellt, köa det till nästa klippgräns och lägga det över ett givklipp? Vad saknas hos oss?
3. Finns en maskinläsbar klippkatalog per dealer med "när används" som Admin-roboten, OpenClaw eller en reaktionsväljare kan läsa?

## Läst

- Spelkärnan: `services/game/games/blackjack/round.mjs:6, 87-278` (regler, `emit`, `legal()` :183-190), `services/game/presentation/partner-presentation.mjs:6-41`, `services/game/games/blackjack/presentation/outbox-presentation.mjs:10-51`, `packages/presentation/contracts/native-room-game-budget.mjs:9-125`, `packages/presentation/runtime/filmed-deal-sequence.mjs:7-24`.
- Soloklienten: `services/game/public/app.mjs:169-181, 1030-1123, 1165-1182, 1290-1300, 1419-1425`, `blackjack-feedback.mjs:31-43`, `local-presentation.mjs:26, 85-113, 138-158, 361-391, 780-783, 792-842`.
- Namn och fack: `packages/presentation/contracts/speech-lines.mjs:2-20`, `speech-slot-bindings.mjs:7-14`, `policies/studio-contract.json` (`speak.*`), `apps/admin/lib/dealers/dealer-import-catalog.mjs:26-32`, `services/studio-worker/dealer-factory/dealer_factory/speech.py:40-61`.
- Rörligt tal och talkedja: `services/game/speech/moving/*` (filhuvudena, `moving-speech-deal-plan.mjs:15-77`, `moving-speech-transport.mjs:200-205`, `moving-drift-controller.mjs:95`), `docs/media/PRESENTATION-RUNTIME.md:1040-1048`, PR #1164 (öppen), `packages/presentation/runtime/live-idle.mjs:31-56, 98-104`, `services/studio-worker/pipelines/snabblage/lib/talkropp.mjs:1-15`, `services/studio-worker/tools/tal-korare.mjs:1-16`.
- Katalog: `apps/admin/lib/dealers/dealer-clip-map.mjs`, `apps/admin/lib/assistant/reads.mjs:36-58`, `packages/director/openclaw.mjs:66-74`, `apps/admin/lib/dealers/snabb-import-plan.mjs:87-110`.
- Emils paket (Astrid-råmaterialet, `logik/`): `astrid-demo-v3-emil/README.md`, `INTEGRATION.md`, `public/app.js:26-48, 108-116`, `public/media/manifest.json` (`handelser`); `croupier-scoutgg/server/astrid.mjs:17-89`, `serverless.mjs:58-73, 281-327`, `rorlig-lipsync.mjs:1-30, 116-230`, `shared-table.mjs:176-222`, `public/game-events.js:25-71`. Kopian `astrid-demo-v3-emil` har ingen `server/`. Serverlogiken är därför läst i `croupier-scoutgg`, Emils och Kevins stagingserver.

## Fynd

1. **Så är det: spelkärnan själv talar inte.** `round.mjs` sänder `round.dealt`, `insurance.offered`, `dealer.peek`, `dealer.blackjack`, `hand.thinking`, `card.dealt`, `hand.split`, `dealer.reveal`, `dealer.draw` och `round.settled` (:102-278), men ingen läser dem för tal. Replikerna härleds i stället ur skillnaden mellan två publika vyer i `presentationEvents` (`partner-presentation.mjs:6-41`). I soloklienten kommer de från egna `voice.say`-anrop.
2. **Så är det: delat bord utlöser exakt sju situationer med tio repliker.** Vid `start` sägs goodluck, vid försäkringsfas insurance och vid dubbling double. Vid avräkning sägs en av sex resultatrepliker och vid nytt insatsfönster placebets. Budgeten tillåter bara de tio och högst två repliker per plan (`native-room-game-budget.mjs:9, 107-125`). Mauds tio motsvarar alltså exakt det delade bordet, och ingen av dem är död där.
3. **Så är det: sju av de 17 namnen utlöses aldrig vid delat bord.** Det gäller greeting, peek, bust, sidebet, chatter1, chatter2 och farewell. Admin förklarar ändå bust som "Tal när spelaren går över 21" och peek som "Tal medan dealern kontrollerar korten" (`dealer-import-catalog.mjs:29-32`). Ett klipp i de facken spelas aldrig vid delat bord.
4. **Så är det: soloklienten anropar tre repliker som Mauds bank saknar.** Det är bust (`app.mjs:1181`), sidebet (:1115) och greeting (:1424), och utan klipp hoppas talet tyst över (`local-presentation.mjs:834-841`). När alla händer har spruckit tiger dealern också vid avräkningen, eftersom bust antas redan vara sagd (`blackjack-feedback.mjs:35-38`). Med tio repliker får en spelare som spricker alltså ingen replik alls.
5. **Så är det: resultatreglerna skiljer sig mellan solo och delat bord, och från Emils.** Delat bord säger dealerbust även om någon sprack, och lose när lika och förlust blandas (`partner-presentation.mjs:27`). Emil säger bust när kortet landar och dealerbust bara om ingen sprack. Han säger push när alla som står kvar fick tillbaka insatsen (`game-events.js:51-52, 59-71`).
6. **Så är det: dealerblackjack och win säger ibland fel sak.** Dealerns blackjack väljs före allt annat (`partner-presentation.mjs:27`), alltså också när en spelare med egen blackjack får lika. Då säger dealern "Den här rundan går till huset" (`speech.py:55`). Vid delat bord sägs en enda resultatreplik för hela bordet, så win ("Njut av din vinst") hörs också av den som förlorade. Emil gratulerar bara dem som gick plus netto, och med namn när namnen kan sägas (`shared-table.mjs:200-209`).
7. **Så är det: några namn stämmer illa med vad som händer.** goodluck används både som "insatserna stängda" och som öppningen av given (`filmed-deal-sequence.mjs:11-17`). blackjack sägs först vid avräkningen, inte när kortet landar. double ligger efter dubbelkortet i den råa listan (`partner-presentation.mjs:15-18`), men den filmade ordningen flyttar den först (`filmed-deal-sequence.mjs:20-23`). I soloklienten tappas placebets om ett annat tal pågår, eftersom anropet inte är tvingat (`app.mjs:178, 1300`).
8. **Så är det: förgenerering parallellt finns bara för chattsvar, och bara i en öppen PR.** #1164 förvärmer GPU:n medan modellen svarar och startar TTS samtidigt som workern blir redo. Inspelade repliker bakas i förväg av talköraren på tal-kroppen (`talkropp.mjs:1-15`). I webbläsaren förvärms de i fast ordning när dealern syns (`local-presentation.mjs:26, 138-158`).
9. **Så är det: tal över rörlig kropp finns i en enda form.** Det är ett chattsvar som spelaren köat till nästa giv, och det sägs i soloklienten över öppningsgiven (`moving-speech-deal-plan.mjs:15-77`, `app.mjs:1052-1060`). Det kräver `CROUPIER_MOVING_SPEECH_ENABLED` och en rörlig bank per dealer, och workern tar ett uttalande åt gången (`PRESENTATION-RUNTIME.md:1046`). Spelrepliker är egna VILA→VILA-klipp, så dealern slutar ge för att tala. Vid delat bord är replikerna egna steg på bordsklockan (`native-room-game-budget.mjs:14-16`).
10. **Så är det: klippgränsen hanteras med att gesten landar, inte med en kö.** Från Samling 17 får en vila som når VILA inom 400 ms spela klart innan tal eller giv börjar (`local-presentation.mjs:372-391, 780-783`). Talkön i solo spelar ett tal åt gången. Läget `server-chain` (`live-idle.mjs:31-56`) har fortfarande inget anrop, så vid delat bord slumpar varje tittare sin egen vila.
11. **Så är det: klippkatalogen finns för Admin-roboten men inte för spelets väljare.** `dealerClipMap` ger en rad per klipp med fack, användning, regel (vikt, fas, lugn, huvud), beskrivning (högst 80 tecken), taggar och replikens text (`dealer-clip-map.mjs:77-88`). Roboten läser den som källan `clips` (`reads.mjs:36-58`). Fackets förklaring (`SPEECH_EXPLANATIONS`) följer inte med i raden. Spelets OpenClaw-väljare får bara `variantId`, `label` och `priority` per kandidat (`openclaw.mjs:66`).
12. **Så tror jag: tal-varianter upprepas.** Emil slumpar bland tre tagningar och spelar aldrig samma två gånger i rad (`shared-table.mjs:182-184`). Vi binder en tagning per replik. `speak.other` tillåter fyra alternativ (`speech-slot-bindings.mjs:40`), men jag hittade inget variationsminne för tal i `selection.mjs`.

## Replik → händelse

| Replik | Utlöses av (delat bord) | Fil:rad | Solo | Bedömning |
| --- | --- | --- | --- | --- |
| placebets | nytt insatsfönster (`window`) | partner-presentation.mjs:40, outbox-presentation.mjs:42 | bordet rensat, app.mjs:1300 | rätt; solo kan tappa den (:178) |
| goodluck | `op === 'start'` | :13 | app.mjs:1072 | rätt händelse; namnet säger "lycka till" men betyder "stängt, given börjar" |
| insurance | fasen blir `insurance` (ess upp, round.mjs:104) | :17 | app.mjs:1120 | rätt |
| double | `act` med `double` | :18 | app.mjs:1174 | rätt; i rå ordning efter kortet, i filmad ordning före |
| blackjack | avräkning, någon naturlig och vinst | :25-27 | blackjack-feedback.mjs:37 | sen: sägs vid avräkning, inte när kortet landar |
| dealerblackjack | avräkning, dealern har två kort och 21 | :23, :27 | :36 | fel text när spelaren får lika med egen blackjack |
| dealerbust | avräkning, dealern över 21 och någon vann | :27 | :39 | sägs även när andra sprack (Emil tiger då) |
| win | avräkning, någon vann | :27 | :40 | hela bordet hör den, även förlorare |
| push | avräkning, lika och ingen förlust | :27 | :41 | lika bredvid en sprucken hand blir lose |
| lose | avräkning, annars | :27 | :42 | sägs också för spruckna händer; solo tiger om alla sprack |
| bust | aldrig | – | app.mjs:1181 | Mauds bank saknar den; facket förklaras ändå i Admin |
| sidebet | aldrig | – | app.mjs:1115 | saknas i banken |
| greeting | aldrig | – | app.mjs:1424 | saknas i banken |
| peek, chatter1/2, farewell | aldrig | – | aldrig | döda fack (`dealer.peek` sänds, round.mjs:152) |
| (saknas) hit, stand, split, surrender, reveal, turn | ingen replik | :16, :34, :38 | – | surrender finns inte i reglerna (round.mjs:6); Emil har bust och "twentyone" på kortet (game-events.js:51-53) |

## Emils kö mot vår

| Del | Emil (croupier-scoutgg, demo V3) | Vi |
| --- | --- | --- |
| Kö till klippgräns | klienten köar svar och händelser till nästa klippslut och startar ingen ny vila medan hon tänker (`app.js:26-48`) | gesten landar inom 400 ms (Samling 17); talkön tar ett tal åt gången i solo; delat bord har tidsatta steg |
| Serverkö | seriell, högst 6 (`astrid.mjs:17-51`); rörligt tal: tidigast deadline först, en replik per worker, flera pods som egna banor (`rorlig-lipsync.mjs:183-226`) | ett uttalande åt gången, `workersMax=1` |
| Förgenerering | en replik görs tidigast 3 s (`horizonMs`) före behov; ljudet hämtas vid rundstart (`rorlig-lipsync.mjs:148-160, 297`) | #1164 (öppen): förvärmning medan modellen svarar och TTS parallellt med workerstart; repliker bakas i förväg offline |
| Session mot RunPod | workern ringer upp över wss och stannar (ttl 55 min, förnyas); pods först, serverless som reserv (`rorlig-lipsync.mjs:7-10, 148-158`) | ett journalfört jobb per uttalande; driftväljarens läge `warm` håller en worker igång (`moving-drift-controller.mjs:95`) |
| Långsamma GPU:er | under 30 rutor/s skickas workern bort och en ny beställs; utan NVENC beställs en till, högst 3 per 10 min (`serverless.mjs:72, 321-327`) | under 30 rutor/s ger `moving_worker_incompatible` och försöket faller (`moving-speech-transport.mjs:202`) |
| Tal på givklipp | spelrepliker läggs över korten, 62 % in i tagningen eller mitt i greppet mot skon, aldrig överlappande (`rorlig-lipsync.mjs:121-132`, `shared-table.mjs:187-188`) | bara ett köat chattsvar över öppningsgiven i solo; repliker är egna klipp |
| Tal över vila | vilokedja som bestäms av talets id, lika för alla (`idleChain`) | tal över en upprepad vila; `server-chain` oanropat |
| Varianter | tre per replik, aldrig samma två gånger i rad; fyra språk | en tagning per replik och språk |

## Förslag

1. Rätta resultatreglerna i `partner-presentation.mjs:27` efter Emils `outcomeSpeech`: dealerbust bara när ingen sprack, push bredvid en sprucken hand, ingen dealerblackjack-replik när spelaren får lika. Ägare: Jakob (spelkärnan; soloklienten via `blackjack-feedback.mjs` följer med).
2. Bestäm om bust (och gärna twentyone) ska sägas när kortet landar vid delat bord, och lägg den i så fall i `NATIVE_ROOM_SPEECH_SLOTS` och dealerfabrikens `REQUIRED_SPEECH_LINES`. Ägare: Jakob (beslut och spelkärna), Emil (klippen).
3. Visa i Admin vilka fack som aldrig spelas (greeting, peek, sidebet, chatter och farewell vid delat bord), och lägg fältet `explanation` i `dealerClipMap`, med vad som faktiskt utlöser facket. Ägare: Jakob.
4. Låt dealerfabriken göra tre tagningar per replik, och lägg variationsminne i talvalet. Ägare: Emil (klipplogik).
5. Porta `scheduleTalks` (tal över givklippen när kortet landat) till rörligt tal för spelrepliker, först i solo och sedan vid delat bord. Ägare: Emil (klipplogik), Jakob (worker och budget).
6. Merga #1164, och låt en långsam worker ersättas i stället för att försöket faller, som i Emils bortval. Ägare: Jakob.
7. Anropa `server-chain` vid delat bord, så att vila och tal går över samma kedja för alla. Ägare: Emil (klipplogik), Kevin (visning).

## Osäkerheter

- Inget är kört. Tystnaden för bust, sidebet och greeting (fynd 4) är läst ur koden, inte sedd i en webbläsare.
- Driftläget för rörligt tal den 7 november är taget ur NEXT-AGENT ("i drift", #1161–#1165), inte kontrollerat mot Render.
- Emils V3-server finns inte i kopian. Siffrorna (3 s horisont, 55 min ttl, 62 %) kommer från `croupier-scoutgg` och kan skilja sig från demot som körs hos Scout.
- Fynd 12 bygger på en sökning utan träff, inte på ett prov.
