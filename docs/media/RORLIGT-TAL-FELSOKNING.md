# Rörligt tal: så fungerar det och så felsöker man

Sidan är till för den som ska förstå, följa upp eller felsöka dealerns rörliga tal (tal med läppsynk) vid det delade bordet. Drift och teknik står i [TALKEDJA-RUNPOD](TALKEDJA-RUNPOD.md), läget just nu i [NEXT-AGENT](../NEXT-AGENT.md). Siffrorna är mätta i produktionen 10 november 2026.

## Kedjan, steg för steg

En fråga i chatten går genom sju led. Tiderna gäller en varm worker.

1. **Webbläsaren** skickar frågan till motorn (`croupier-v3` på Render, Frankfurt).
2. **Motorn kontrollerar** att spelaren sitter vid bordet och läser bordets läge och spelarens minne (cirka 2 s).
3. **Texten** hämtas från OpenClaw via Director (2–4 s). Den visas i chatten så fort den finns.
4. **Förvärmningen** startar samtidigt som steg 2. Motorn kontrollerar röst, publicering, driftläge och budget och postar ett jobb till dealerns egen GPU-bana på RunPod (5–7 s sedan #1269, förut 8–10 s).
5. **Workern**, en container med läppsynksmodellen, tar jobbet, kontrollerar modell och talbank och ringer upp motorn (cirka 6–7 s varm, 30–55 s kall; den nya releasen i #1270, utrullad 10 november, ska ta det varma till cirka 1,5 s, ännu inte mätt).
6. **Rösten** hämtas från ElevenLabs när texten finns (0,3 s för hela svaret).
7. **Munrutorna** ritas av workern i stycken om 12 rutor (0,5 s film) och går via motorn till alla webbläsare vid bordet. Webbläsaren startar ljudet när 24 rutor har kommit och lägger munnen ovanpå dealerns kroppsklipp.

Från fråga till ljud tar det 13–15 s med varm worker och 50–70 s med kall.

Dealern har **en bana**, alltså en GPU-worker. Två saker kan inte renderas samtidigt för samma dealer; den som kommer tvåa får svaret som bara text.

### Förladdningen: modellen laddas när bordet börjar användas

- En worker som hålls varm har startat sin container, men läppsynksmodellen laddas först av dealerns första jobb (31–52 s). Därför tog första svaret efter vila 50–120 s, även när workern redan var varm (uppmätt 10 november: 122,7 s och 83,8 s kallt, 51,6 s varmt).
- När en varmhållning har beviljats (första spelaren sätter sig, en runda startar eller Admin väljer Varm) startar motorn därför **ett jobb utan text och utan röst** för dealern. Workern ringer upp först när modellen är laddad. Då avslutar motorn jobbet ordnat: den skickar ett `avbryt` utan id (workern väntar på `start` och avslutar sin session på det, med modellen kvar) och stänger sedan kanalen med en stängningsram. Workern slutar själv och modellen ligger kvar.
- Kommer en fråga till samma dealer under tiden nekas den inte som upptagen och avbryter inte jobbet. Den väntar på uppringningen och tar sedan över jobbet, så svaret kommer så fort modellen är laddad. Försvinner frågan fortsätter förladdningen som om inget hänt.
- Journalen tillåter **en GPU-session åt gången i hela miljön**. Under förladdningen (1–2 min med kall worker) blir en fråga eller öppningsreplik vid **en annan dealers** bord därför bara text (`generated_speech_lease_busy` eller `generated_speech_session_busy`), precis som när en annan dealer talar.
- Förladdningen kostar efter avräkning cirka 0,05–0,14 USD. Beloppet dras från dealerns kumulativa provbudget (`<dealer>-test-20261017`, 13,20 USD totalt tills ett tillägg görs) även när ingen frågar. När den är slut nekas allt tal för dealern (`generated_speech_total_budget_exhausted`). `node tools/tal-budget.mjs` visar vad som är kvar och höjer taket.
- Högst en förladdning per dealer och varmhållningsperiod. Den hoppas över när ett tidigare jobb redan har laddat modellen, eller när en fråga redan är på väg (frågans eget jobb laddar modellen). En förladdning som misslyckas görs inte om förrän nästa period.
- **Första mätningen i produktionen (10 november 23:02Z, Veras bord):** förladdningen startade 3 s efter att varmhållningen beviljats och modellen var laddad efter 84,8 s. Avslutet gick däremot inte: motorn stängde bara anslutningen, workern avslutade inte sitt jobb inom 4 s, jobbet avbröts hos RunPod och modellen försvann (`moving_speech_preload … failed`, `reason: end`, `code: provider_cancel`). Frågan 80 s senare fick därför vänta 53 s (`modelCache: miss`). Samma sak hade hänt två gånger tidigare under kvällen för avbrutna svar (`moving_speech_session_end` med `avbryt: false`, `graceMs: 4001`, `cancel: provider`).
- **Mätningarna 11 november 00:17Z–01:33Z** nådde aldrig avslutet: förladdningen nekades före antagning tre gånger (`reason: guard`, `code: drift_not_admitting`: efter ett bankbygge på endpointen, medan en osäker session spärrade banan, och 3 s efter att varmhållningen beviljats) och en gång av RunPod (`reason: submit`, `code: generated_speech_moving_submission_unknown`). Den provas inte igen under perioden ([NEXT-AGENT](../NEXT-AGENT.md), "Läget 11 november (natt)").
- **Sedan 11 november** säger motorn avslutet i protokollet (stycket ovan). Sedan utrullningen 11 november 03:11Z (release `8b1386c2…`) avslutar workern ett `avbryt` före `start` ordnat med utfallet `cancelled`; före det (release `747dad83…`) slutade jobbet som misslyckat (`invalid_start`, i svaret `moving_worker_failed`) med modellen kvar. Det kan också hända ett `avbryt` under ett svar, när kanalen redan stängts innan workern hunnit kvittera; även det avslutas ordnat: `done` med `aborted`, utfallet `cancelled`, modellen kvar. **Inte mätt i produktionen ännu.** Väntat: `moving_speech_session_end` med `avbryt: true` och `cancel: worker`, ingen `failed`-rad, och en fråga efter förladdningen får ett varmt svar (`modelCache: hit`, i dag 8–9 s).

### Öppningsrepliken: tal medan hon delar ut

- Vid rundans **första insats** prövar motorn först, utan kostnad, om dealerns publicerade material kan bära en replik över den giv bordet kommer att dela. Bara då begär den en kort lyckönskning (högst 10 ord) och förvärmer banan.
- Repliken renderas mot de givklipp bordet kommer att spela, så att munnen följer given.
- Insatsfönstret är **20 s**. Är repliken klar när given startar sägs den under given. Annars spelas den inspelade lyckönskningen som förut. Given väntar aldrig.
- Går modellens svar inte att säga (för långt, fel sorts svar eller fel) säger hon svarets första mening eller "Lycka till, <namn>!" (#1276).
- Repliken planeras som bordet planerar sin giv: rörelsen mot skon (dealerns sparade skoövergång, ett eget klipp före första kortet), grundtagningarna och hålkortet. Prövningen och renderingen gör samma plan (`openingDealPlan` i `moving-speech-runtime.mjs`). Tidigare planerade talet med posvarianterna, som inte är kopplade till projektets rader för Maud och Vera, och repliken släpptes varje gång med `moving_deal_exact_video_missing`.
- Dealern behöver en filmad givprofil och en **talbank byggd efter den här ändringen** (Admin › dealern › Röst och persona › kortet Tal › Bygg tal): banken innehåller då också skoövergångarna, hålkortet och vändningen. En äldre bank saknar skoövergången: repliken släpps med `moving_deal_source_mismatch` och den inspelade lyckönskningen spelas som förut. Ett sådant bord pausas en timme (#1278). Maud och Vera behöver alltså en ombyggd talbank innan repliken kan sägas; "Rörligt tal och repliker" gör också om replikerna, som bakas på den nya banken.
- Skoövergången och givklippen ska ha samma nyckel, inramning och klippassning. Annars släpps repliken med `moving_deal_geometry_changed`, också det före förvärmningen och med en timmes paus.
- Felet upptäcks sedan 10 november av den kostnadsfria prövningen, **före** förvärmningen: inget GPU-jobb startas, inget avbryts hos RunPod och banan är ledig för en chattfråga i samma ögonblick. Förut betalade rundans första insats varje timme med ett avbrutet jobb, och en fråga som ställdes samtidigt blev bara text. Går publiceringen inte att läsa just då (nät, tidsgräns på 4 s) avgör prövningen ingenting och rundan fortsätter som förut, utan paus.
- Bankbygget får 1500 s på endpointen (förut 900); den större banken tar längre tid.
- Planen är provad i kod, **inte vid ett bord i produktionen**: en hel öppningsreplik över skoövergång, grundtagningar och hålkort har ännu inte spelats i en webbläsare.

### Smet slut: repliken när budgeten är slut

- När ett svars tal nekas för att budgeten för tal är slut (`generated_speech_total_budget_exhausted`, dealerns kumulativa provbudget, eller `generated_speech_daily_budget_exhausted`, dygnstaket) säger dealern en inspelad replik: "Sorry, smeten till RunPod är slut. Jag svarar i text så länge." (engelska: "Sorry, we're out of dough for RunPod. I'll answer in text for now."). Svaret står i text som förut.
- Högst en gång per bord och fem minuter, hur många frågor som än ställs. Spärren ligger i motorns minne och börjar om vid en omstart.
- Andra fel spelar den aldrig. Varken RunPods saldo eller ElevenLabs kvot har en egen kod: motorn ser båda bara som ett misslyckat anrop (`TTS stream failed`, `moving_runpod_unavailable`), så de ger bara text. Därför finns en replik, inte en per leverantör.
- Repliken är talfacket `nofunds` och byggs med **Bygg tal** (kortet Tal) tillsammans med de tio, med dealerns röst. Den hörs först när dealern publicerats efter bygget. Saknas den händer ingenting nytt: bara text.
- Den spelas bara i en paus och aldrig över ett svar eller en giv ([runtimeguiden](PRESENTATION-RUNTIME.md#tal-på-delat-bord)).
- **Ordningen vid utrullning (granskningen av #1291):** en motor från före 11 november 2026 kan inte läsa ett projekt där en dealer har en standard i talfacket `nofunds` (`invalid_speech_slot_binding`), och då faller både rörligt tal och presentationen. Motorn `croupier-v3` ska därför vara utrullad med den här koden innan Bygg tal körs eller ett klipp läggs i facket, och motorn eller Admin får inte rullas tillbaka förbi den utrullningen så länge en dealer har repliken.

## Det som är rätt inställt i dag

- **Konto och image:** produktionen kör på Jakobs RunPod-konto med en endpoint per dealer (`bo8xu23swg5cmr` maud, `1pt07624s5iqfg` vera-v1), RTX 4090/A40/A6000 i europeiska datacenter, min 0 och max 1. Alla dealers delar en image ([IMAGES](../operations/IMAGES.md)). Det som är per dealer är talbanken i Blob.
- **Röst:** dealerns röst står i hennes talprofil i Admin (Röst och persona), inte i någon miljövariabel. Maud har sin klonade röst. Talköraren för inspelade repliker läser samma profil (#1267).
- **Driftläge:** Sparläge för Maud och Vera. Av nekar allt tal.
- **Anslutningar:** `node tools/env-ping.mjs --env-file .env.local` provar varje nyckel (Render, Vercel, Neon, Blob, RunPod, ElevenLabs) utan att skriva ut något värde.

## Det som ofta går fel

| Symptom | Orsak | Så syns det | Åtgärd |
|---|---|---|---|
| Väntan 50–120 s på första svaret efter vila | Modellen laddas av dealerns första jobb (31–52 s), även när workern hålls varm; kall worker dessutom 30–55 s containerstart | `tal-logg`: kall, eller varm med lång "worker redo" | Förladdningen (se ovan) laddar modellen när varmhållningen börjar. Följ `moving_speech_preload`: `started` → `ready`. Saknas raden: varmhållningen nekades (`moving_speech_warm … refused`), driftläget är Av eller förladdningen hoppades över (`skipped` med orsak) |
| Förladdningen misslyckas | Banan tog inte emot (`failed`, `reason` är steget och `code` orsaken), eller avslutet behövde ett avbrott hos RunPod (`reason: end`, `code: provider_cancel`), och då laddas modellen om vid nästa jobb | `moving_speech_preload … failed` | Ingen åtgärd behövs för talet: nästa fråga laddar modellen själv. Återkommer `provider_cancel`: se "Kända svagheter" |
| Kallstart mitt i en session | Ett jobb avbröts hos RunPod (`cancel: provider`), vilket startar om workern. Vanligast: ett svar som klipptes av en giv eller en spelare som lämnade. En öppningsreplik som materialet inte kan bära startar inget jobb längre (10 nov 2026) | `moving_speech_session_end … cancel: provider` följt av ett kallt svar | Releasen i #1270 är utrullad 10 november och behåller modellen när workern hinner sluta själv |
| Bara text, inget tal | Banan tog inte emot: den startar om efter ett avbrott, är upptagen av ett annat svar, står på Av, eller motorn deployades nyss. En pågående förladdning för samma dealer nekar inte: frågan väntar och tar över jobbet. En förladdning för en annan dealer nekar (en GPU-session åt gången i miljön) | `moving_speech_preparation_failed … cause` | Vänta tills antagningen är öppen och fråga igen |
| Talet klipps mitt i | Sidan återanslöt, fliken doldes eller bordet stängdes. En giv eller en ny fråga klipper inte längre ett svar (10 nov 2026) | `moving_speech_stream_interrupted … moving_speech_no_listeners` | Se "Kända svagheter" |
| Svaret tystnar efter 4–5 s utan giv | Kroppen ritas ur viloklippet, som har en enda nyckelruta. Varje påfyllning avkodade klippet från början och hann till slut inte före uppspelningen | `moving_source_frame_unavailable` i webbläsaren, `stalls` 0 | Rättat 10 nov 2026: avkodaren fortsätter där den slutade. En sen kroppsruta pausar svaret och avbryter det inte |
| Ljudet hackar eller pausar | Munrutorna kom för glest (ett stycke räcker 0,5 s) | `moving_speech_stream_timing … maxGapMs` över 1000 | Takten rättades i #1262; följ `maxGapMs` |
| Hon talar inte under given | Öppningsrepliken släpptes: materialet kan inte bära den (`moving_deal_source_mismatch` när talbanken är byggd före skoövergångarna, `moving_deal_exact_video_missing` eller `moving_deal_geometry_changed`; upptäcks före förvärmningen), texten gick inte att säga (rättat i #1276) eller den hann inte på 20 s | `opening_line_dropped … reason` | Se "Öppningsrepliken" ovan och NEXT-AGENT |
| Inget tal efter en ändring på RunPod | Endpointen ändrades medan en varm worker körde (`drift_observation_unverified`) | Admin › Taldrift | Sätt `workers.min` 0 och vänta ut workern |
| Fel röst på inspelade repliker | Replikerna gjordes före #1267 med fabrikens förvalda röst | Admin › dealerns Klipp › talfacken | Gör om replikerna |
| Bygg tal faller efter 13–18 min med färdig bank | Lagret svarade på det uppladdade arkivet (cirka 350 MB) först efter mer än 30 s, och workern gav upp; banken sparades aldrig (två av tio byggen 10–11 nov) | `talbank_prep_misslyckades: endpointen svarade moving_worker_timeout`; workerns diagnostik `firstFailedPhase: bankUploadMs` | Bygg tal igen. Releasen `8b1386c2…` väntar 180 s på svaret och försöker högst tre gånger (`bankUploadAttempts`; `prep_upload_unanswered` när inget svar kom) |
| Bygg tal eller repliker nekas med `release_mismatch` | Repots workerrelease är mergad men imagen på dealerns endpoint är inte bytt | `talbank_prep_misslyckades … release_mismatch` | Vänta tills utrullningen är klar ([workerns README](../../services/moving-gpu-worker/README.md), Release) |

## Kända svagheter

- **En osäker sändning spärrar banan tills motorn startas om.** Svarar RunPod inte 2xx på `/run` blir sessionen `submission_uncertain` utan jobb-id. Den ska släppas efter 12 minuter när endpointen är tom, men 11 november 00:39Z–01:21Z släppte varken tiden eller Av och Sparläge i Taldrift den: förladdning, öppningsreplik och svar nekades med `drift_not_admitting` och svaren blev text i 42 minuter. **Åtgärd i dag:** `node tools/tal-status.mjs` visar "antagning stängd (banan är upptagen)"; finns ingen worker igång och inget svar pågår, deploya om motorn (`render-deploy.mjs`, när inget bord är aktivt). Startens avstämning släpper sessionen (`expired_missing_status`).
- **Ett kallt bord blir inte varmt av sig självt.** En öppningsreplik som inte hinner till given (`opening_line_late`) får sitt jobb avbrutet hos RunPod innan workern ringt upp. Workern startar om, modellen laddas om från början vid nästa jobb och nästa runda är lika kall. Först en fråga som får vänta ut laddningen (50–90 s) gör bordet varmt.
- **Talbankens uppladdning kan falla** (`talbank_prep_misslyckades` med `moving_worker_timeout`; jobbets diagnostik säger `firstFailedPhase: bankUploadMs`): workern väntar högst 30 s på lagrets svar för ett arkiv på cirka 350 MB. Banken är då byggd men inte sparad, och dealern behåller sin gamla bank. Bygg om; gränsen sitter i workerns release.

- **En giv klipper inte längre ett svar (10 nov 2026).** Startar en plan medan dealern talar, talar hon klart. Planens kort läggs på sin tid på bordsklockan utan film, och planens inspelade repliker hoppas över. Slutar svaret mitt i planen spelas nästa steg med film (`shared-room-presentation.mjs`, `speechLive()` per steg). Den tysta slutdelen av ett svar (kroppens varv går klart) lämnar plats direkt när en giv eller nästa svar väntar.
- **Svar väntar på sin tur, högst 30 s.** Webbläsaren löser in biljetten direkt och buffrar svaret. Talet börjar först när ingen plan spelas eller väntar, tidigare svar är klara och insatsfönstret inte stänger inom svarets talade del plus 1,5 s; annars väntar det till efter given. Efter 30 s blir svaret text (`speech_wait_timeout`). Klientens transportgräns är 45 s från anslutningen, så ett svar som buffrat länge och sedan väntar länge kan sluta som `speech_playback_failed`.
- **En dold flik** kan ge fel på ett svar som hördes klart (`moving_speech_sequence_incomplete`).
- **Loggen säger inte varför antagningen nekade** (`drift_not_admitting` har ingen underorsak i raden).
- **Förladdningens avslut har 4 s på sig.** När workern har ringt upp skickar motorn `avbryt`, stänger kanalen och väntar högst 4 s på att workern avslutar sitt eget jobb. Hinner den inte avbryts jobbet hos RunPod, workern startar om och modellen laddas om vid nästa jobb (`moving_speech_preload … failed`, `code: provider_cancel`). Så gick det vid första mätningen 10 november, då motorn bara stängde anslutningen; avslutet med `avbryt` och stängningsram är inte mätt i produktionen.
- **Förladdningen görs en gång per varmhållningsperiod.** Startar workern om mitt i perioden (ett avbrott hos RunPod) eller misslyckas förladdningen, laddar nästa fråga modellen själv och får vänta. Detsamma gäller när en fråga redan var på väg när perioden började och den frågan avbröts.
- **Webbläsaren rapporterar inte** vad den faktiskt spelade. Pauser i uppspelningen (`stalls`) syns bara i ett prov.

## Följa upp

- **`node tools/tal-logg.mjs --minutes 60`** ger en rad per fråga, replik och förladdning: väntan, kall eller varm, var tiden gick och varför något avbröts.
- **`node tools/tal-status.mjs`** visar om röst, repliker, talbank, driftprofiler och image hänger ihop, med OK eller AVVIKER per sak ([Tal: en källa per sak](TAL-KALLOR.md)).
- **Motorns rader** i Render-loggen för `croupier-v3`: `shared_room_chat_timing`, `moving_speech_start` (med tid per fas i förvärmningen), `moving_speech_stream_timing`, `moving_speech_session_end`, `moving_speech_preparation_failed`, `moving_speech_stream_interrupted`, `opening_line_*`, `moving_speech_warm` och `moving_speech_preload` (`mode` started, ready, adopted, skipped eller failed, med `ms` sedan starten och `reason`/`code`). Raderna bär aldrig text, spelare eller rum. Taken räknas per timme.
- **Workerns diagnostik** finns hos RunPod i cirka 30 minuter efter ett jobb, och bara när jobbet inte avbröts via API.
- **Prov vid bordet** görs i en Chrome med fönster. En fönsterlös ritar inga munrutor. En plats utan insats släpps efter cirka 90 s.

## Regler som håller det stabilt

- Ändra aldrig en endpoint medan en varm worker kör.
- Kalla inte talet klart förrän ett helt svar har spelats i en vanlig webbläsare.
- Vänta efter en motordeploy tills antagningen är öppen innan ett prov räknas.
- Bygg ingen talbank och inga repliker mellan merge av en ny workerrelease och utrullningen av imagen.
- Byt inte röstmodell eller språkmodell för fartens skull. De står för under 4 s av väntan.
