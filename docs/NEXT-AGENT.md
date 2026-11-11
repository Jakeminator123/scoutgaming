# Nästa agent

Aktuellt restarbete, uppdaterat 11 november 2026 (förmiddag, 09:15Z); avsnitten "Läget 10 november (sen kväll)", "Läget 10 november (kväll)", "Läget 10 november (eftermiddag)", "Läget 10 november (natt)", "Läget 9 november (morgon)", "Läget 9 november (natt)", "Läget 8 november" och "Läget 7 november" och de daterade listerna nedan är bakgrund.
Kanonisk checkout: huvudcheckouten på den dator du kör på (`<mapp>/scoutgaming`; Jakob har två
datorer, se [Ny dator](../START-HERE.md#ny-dator)). Börja i [START-HERE](../START-HERE.md)
och [AGENTS](../AGENTS.md); kontrollera färsk branch, HEAD och uppdragsägare.
Avslutade worktrees, tomma restmappar och mergade lokala brancher städas av sig själva: pre-commit startar
`clean-worktrees --apply --auto` i bakgrunden högst var sjätte timme per dator (logg `.git/scoutgaming/auto-clean.log`,
av med `SCOUTGAMING_AUTO_CLEAN=0`, [lokala mappar](../START-HERE.md#lokala-mappar)).
`node tools/clean-worktrees.mjs` (läsande) visar det som blir kvar: varje arbetskopia med ocommittade ändringar,
ej pushade commits eller öppen PR är ett avbrutet eller pågående uppdrag. Läs dess diff och
överlämning (`node tools/portable-workflows.mjs list --repo <huvudcheckout>`) innan du börjar något nytt.
En daterad uppgift här är inte aktuell molnacceptans.

## Läget 11 november (natt): hon pratar medan hon delar ut; kallstarten håller inte

### Uppdatering 11 november 09:15Z: Sätt upp tal finns, Blankurius talar, bordets anslutning säger varför den stängs (gäller före texten nedan där de skiljer sig)

Main `1607d3fc5` (Vercel och studio-workern kör den); motorn `croupier-v3` kör `e100ad765` sedan 08:24Z (#1315 kräver ingen
motordeploy). Workerreleasen är oförändrad (`8b1386c2…`). Tre dealers har rörligt tal i Sparläge: Maud, Vera och
Blankurius, alla med GPU-platsen i dealerns rad (`dealers[].movingEndpoint`).

**Jakobs besked 09:15Z:** inga fler dealers kopplas in nu; de tre räcker. Beviset att Maud talar medan hon delar ut
räcker för att talet ska räknas som klart. Knappen Sätt upp tal finns men körs inte för någon ny dealer utan hans ord.

**Mergat efter 05:20Z:** #1308 (talet överlever att bordets anslutning byts; anslutningen lever 590 s), #1310 (GPU-platsen
i dealerns rad, Bygg tal slår på talet, kapabilitet v59), #1313 (studiojobbet `talplats` skapar eller tar över en dealers
plats hos RunPod), #1314 (bordets anslutning: `shared_room_socket_closed`, `shared_room_read_timing`, en långsam läsning
läses om, filmfel från klienten som `shared_room_film_failed`) och #1315 (knappen Sätt upp tal på kortet Tal, Ta bort
GPU-plats, platsen slås upp när jobbet körs, På visas bara för dealerns nuvarande profil).

**Bevisat i produktionen 07:38Z–08:57Z:**
1. **Jobbet `talplats` mot riktiga RunPod:** Maud och Vera togs över ur miljövariabeln (35 s och 42 s, inget skapat) och
   Blankurius fick en ny plats `scoutgaming-moving-blankurius` på 15 s (samma image som Maud, 0 workers i vila).
2. **En ny dealer hela vägen:** Blankurius talbank byggdes på hennes egen plats på 16 min (första jobbet på en ny plats),
   replikerna på 11 min (11 tagningar med rösten Blanka, "Smet slut" bland dem), och efter det automatiska steget tar
   motorn emot hennes tal. Kostnad hos RunPod cirka 0,54 USD. Stegen kördes ett i taget med koden före #1315; själva
   knappen och Ta bort är bara provade mot falska tjänster.
3. **Blankurius svarar med tal och läppsynk** (08:33Z, ljudet 10,5 s efter frågan), och bordet blev varmt av sig självt
   (förladdningen klar på 45 s).
4. **Bordets anslutning efter #1314:** två prov (367 s och 495 s) utan en enda stängning mitt i; båda stängdes av provet
   självt (`by=peer code=1000`). `shared_room_read_timing` visar att omläsningen efter rundans första insats tar
   1,0–2,1 s, alltså vid eller över den gamla gränsen på 2 s (08:34:33Z: 2121 ms, skickad i stället för stängd). Det är
   den troliga orsaken till stängningarna 06:21Z och 06:27Z; den gamla koden loggade dem inte, så det är inte belagt.
5. **Maud efter #1308/#1314:** fem öppningsrepliker av sex spelade (den första föll på kallstarten).

**Inte löst:**
1. **Öppningsrepliken spelas inte hos Blankurius** (tre av tre avbrutna i klienten, `player.fail Speech cancelled`
   1,2 s efter givens lägesram). Belagt i koden: klienten väntar till första täckta kortets start plus luften ur ett
   negativt `deviationMs`, minst 1,2 s (`openingStartWait`, `shared-room-presentation.mjs`), och luften finns bara när
   bordets `goodluck` hörs (`native-room-game-budget.mjs`); strömmen behöver 1,5–2,5 s till första munlappen. Hos Maud
   hörs `goodluck` i 3,5 s före skon. Troligt men inte prövat: Blankurius bord har `goodluck` som tyst gest tills hon
   publicerats med sina nya repliker; en publicering kan alltså räcka. Den generella rättningen (klienten får biljetten
   när repliken är klar och buffrar under insatsfönstret) är byggd men INTE mergad: grenen
   `jakob/claude-oppning-forbuffring-1111`, head `f16464b9e`, 27 filer i motor, klient och brygga, bara provad i kod.
   Den är inte granskad och kräver motordeploy; risker i agentens rapport: en talström som står tyst i upp till 15 s
   genom Vercel-bryggan, och att Mauds replik börjar cirka 2 s tidigare.
2. `opening_line_plan_changed` är utrett och inget fel: alla tre fallen (Maud 04:59Z och 06:24Z, Blankurius 08:35Z) var
   spelarens blackjack, där starten avgörs direkt och enligt designen inte bär någon replik (ungefär en runda av tjugo).
3. **Omläsningen efter ett kommando tar 1–2 s.** Behörighetskontrollen körs två gånger per omläsning och tar Studios
   exklusiva lås (`shared-room-access.mjs`, `repository.mjs`); det är väntan spelaren ser som "Väntar på bordets
   bekräftelse…". Inte åtgärdat: det rör behörigheten och är ett eget beslut.
4. **Efter Veras flytt in i raden** bytte profilen namn (`vera` → `vera-v1`) och Slå på gjorde ingenting; Av följt av På
   löste det (hon var utan rörligt tal 07:40Z–07:50Z). #1315 rättar läget och Slå på.
5. **Blankurius plats skapades före #1315** och saknar bokföringen `skapad.<id>`: Ta bort lämnar endpointen
   `aitw3igocyrcf4` kvar hos RunPod, och ett nytt Sätt upp tal stannar då vid namnet tills den raderats för hand.
6. Dealerna `photo-2b6f3f97bacb` och `kevin-v3` kan inte få plats genom knappen: endpoints med deras namn finns redan
   på kontot utanför produktionen (`xdtgzndix4mcyb` får aldrig röras; `7rc53e1qr8cefa` är Jakobs beslut).
7. Workerns miljövariabel `STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID` läses inte längre av koden och är borttagen på Render
   09:27Z (ingen deploy). Äldre avsnitt nedan nämner den fortfarande.
8. Kvar sedan tidigare: en `http_4xx` från RunPods `/run` behandlas som osäker; giv mitt i ett svar, uppskjutet svar
   och fråga strax före given är inte provade; lås per dealer i stället för en GPU-session i hela miljön; mindre
   talbanker (Jakobs beslut); gränser och kostnad i Admin.

**Kvar, i ordning (inget av det är lovat Jakob i dag):** öppningsrepliken för dealers utan hörbar `goodluck` (punkt 1:
pröva publiceringen först, granska annars grenen); ett register i Admin över en dealers inspelade repliker med
uppspelning och nedladdning, och ett skript för lokal kopia (Jakobs önskan 11 november; replikerna är mp4 med ljud i
medielagret, de rörliga svaren sparas inte i dag och är ett eget steg); omläsningens tid (punkt 3); varför givfilmen
ibland inte spelas i datorläge (`shared_room_film_failed code=local_film_no_presented_frame kind=deal`, 09:03:34Z).

**Fällor:** varje merge till main startar om studio-workern (inget byggfilter), så inga betalda jobb får köra; en dealer
vars profil byter namn behöver Av och sedan På; `tal-status` visar platsens källa (rad eller variabel) och avvikelser.

### Uppdatering 11 november 05:20Z: kallstarten håller, Vera talar under given

Main `ebb61454f`, motorn `croupier-v3` kör den sedan 04:52Z. Workerreleasen `8b1386c2…` (image `@sha256:f4008bbf…`) är utrullad
sedan 03:11Z. Båda banorna står på Sparläge.

**Mergat efter 02:25Z:** #1299 (workerrelease), #1300 (TAL-KALLOR: så får en dealer tal), #1301 (kallstarten: förladdningen
provas igen, ett skickat jobb vars worker inte ringt får ladda klart, underorsak till `drift_not_admitting`, utgånget
journallås glöms och motorn stämmer av en utgången jobblös sändning själv), #1303 (bokföring av imagen) och #1306 (en
sändning som aldrig skickades släpps direkt genom journalens `releaseUnsentMovingSession`; förladdningen begärs först när
den varmhållna workern syns igång).

**Bevisat i produktionen 03:30Z–05:17Z** (loggar `prov/probe-kallstart-maud-*.log`, `prov/probe-kallstart-vera-*.log` i
återställningsmappen 2026-11-10; läs motorns rader med `skript/tal-handelser.mjs <ISO-start>`):
1. **Kallt bord blir varmt av sig självt (Maud 04:57Z):** runda 1 nekas kostnadsfritt (`detail=worker_starting`);
   förladdningen startar 35 s efter varmhållningen, är klar på 60 s och tas över (`adopted`); rundorna 3–7 har repliken klar
   på 3–4 s och använd (`opening_line_used`), fyra av fem spelade klart i webbläsaren.
2. **Vera säger öppningsrepliken över given (05:13Z–05:17Z):** fyra rundor av fyra, inga fel, med talbanken som byggdes om
   03:12Z–03:31Z (38 klipp).
3. **Bankens uppladdning på nya workern:** Veras bygge gick igenom med `bankUploadMs` 53,6 s (gamla gränsen var 30 s).
4. **Det ordnade avslutet:** `moving_speech_session_end` med `avbryt=true`, `cancel=worker`, `graceMs=589`,
   `status=COMPLETED` (Vera 05:12:25Z), och nästa replik var klar på 4 s (modellen låg kvar).
5. **Ett jobb får ladda klart:** Veras första replik blev sen, jobbet behölls (`moving_speech_preload kept`,
   `reason=opening_dropped`) och blev klart efter 338,9 s (första jobbet på nya imagen: RunPod hämtade imagen till en ny
   maskin).
6. **Motorn släpper en utgången osäker sändning själv:** `moving_speech_submission_expired_released` 04:07:34Z, tolv
   minuter efter sändningen, utan Av och utan omstart (motorn då på `0fe56ace3`).

**Fortfarande inte bevisat eller inte löst:**
1. **Bordets anslutning stängs och öppnas igen efter 292 s** (fem prov av fem som pågått så länge, Maud och Vera). En
   replik som spelas just då bryts (`player.fail Speech cancelled`, Maud 05:02Z). Orsaken är inte utredd; det bryter mot
   målet att talet aldrig klipps ungefär var femte minut.
2. `opening_line_plan_changed` för rundan där repliken tog över förladdningen (Maud 04:59:05Z): repliken var klar men
   släpptes vid starten. Inte utrett.
3. Första jobbet på en ny maskin efter en ny image tar minuter (338,9 s för Vera). Under tiden får rundorna ingen replik.
   Ingen åtgärd finns; en dealer kan värmas inför en spelkväll.
4. En `http_4xx` från RunPods `/run` behandlas fortfarande som osäker (tolv minuters väntan, sedan släpper motorn den
   själv). Raden `moving_speech_submission_uncertain` bär nu svarsklassen.
5. Giv mitt i ett svar, uppskjutet svar och fråga strax före given är inte provade vid bordet.
6. "Smet slut" är inte inspelad för någon dealer (Jakob ska höra den först).
7. Webbläsaren rapporterar inte filmfel till motorn ("Filmen kunde inte spelas", `local_film_no_presented_frame`): se
   uppdrag B nedan. Talsessionen lägger till rapporteringen.

**Restlistan nedan, läst mot detta:** punkt 1 och 2 är gjorda utom det som står ovan (4xx, lås per dealer), punkt 3 är
utrullad och mätt, punkt 5 är bevisad utom de tre sista fallen. Kvar i ordning: anslutningen som återansluter efter 292 s;
knappen "Sätt upp tal" för vilken dealer som helst (byggförslaget står i `docs/media/TAL-KALLOR.md` och i talsessionens
rapport `Desktop\rapporter\Dealerns-tal-laget-2026-11-11.pdf`; väntar på Jakobs tre beslut där); lås per dealer i
stället för en GPU-session i hela miljön och taket på åtta dealers; mindre talbanker (Jakobs beslut); rapportering av
filmfel; gränser och kostnad i Admin; synk av dealers repliker till en mappstruktur (Jakobs önskan 11 november).

Skrivet av talsessionens ledare (`scoutgaming-c4`), uppdaterat 02:25Z. Jakob 02:10Z: talsessionen leder talet vidare tills
kallstarten är hel och en dealer kan få tal med en knapp; ledaren för uppdrag B (`scoutgaming-ce`) tar över därefter.
Motorn `croupier-v3` kör `71f374bd4` sedan 01:21Z (klienten på Vercel följer main). Båda banorna står på Sparläge med
öppen antagning.

**Mergat i natt:** #1290 (läppsynk under given: öppningsrepliken planeras med skoövergången och grundtagningarna;
`tools/saldo.mjs`; förladdningens avslut sägs i protokollet med `avbryt` och stängningsram) och #1295
(`tools/tal-budget.mjs`; repliken "Smet slut", talfacket `nofunds`) och #1297 (spelklienten: öppningsrepliken får goodlucks tid
på sig att börja) och #1299 (ny workerrelease `8b1386c2…`, image `@sha256:f4008bbf…`, utrullad 03:07–03:11Z: bankens uppladdning väntar på lagrets svar och görs om, `avbryt` före `start` är ett ordnat avslut) och #1300 (TAL-KALLOR: så får en dealer tal). Varmhållningens dygnstak är 40 USD på `croupier-v3`.
Mauds och Veras kumulativa talbudget är höjd 13,20 → 60 USD med `tal-budget` (Jakobs ord: "varje dealer får mer"). Mauds
och Veras tio repliker med egen röst är publicerade (Jakobsspel 71, Kalles Bolag 25); publiceringen tog med bolagets
sparade miljöändringar.

**Bevisat i produktionen i natt:** **öppningsrepliken sägs med läppsynk över rundans första givning** (Mauds bord 02:13Z, tre
rundor i rad: motorn `opening_line_used`, webbläsaren `player.audio-start` 2,7 s efter starten, `done` och inga
`player.fail`; film `prov/maud-pratar-under-given-0213.mp4`, logg `prov/probe-oppning-maud-5.log`). Det kräver en laddad
modell och en talbank med skoövergångarna. Ett svar på 6,3 s spelas klart (#1283 och #1286 håller). Mauds nya talbank (38 klipp,
med skoövergångarna) klarar motorns kostnadsfria prövning av öppningsrepliken: den släpps inte längre som
`moving_deal_source_mismatch`. Motorns plan ger samma take-nyckel som bordet för Maud och Vera (kört med grenens kod mot
publiceringen, `skript/geometri-oppning.mjs` i återställningsmappen 2026-11-10).

**INTE bevisat, och varför** (mätt vid Mauds och Veras bord 10 november 23:02Z till 11 november 01:33Z; loggar i
återställningsmappens `prov/probe-forladdning-*.log` och `prov/probe-oppning-maud-*.log`):

1. **Förladdningen har inte fungerat en enda gång av fem.** 23:02Z: modellen laddad på 84,8 s, avslutet blev
   `provider_cancel` (rättat i #1290, inte mätt sedan dess). 00:17Z, 01:02Z och 01:27Z: `failed`, `reason: guard`,
   `code: drift_not_admitting` en halv sekund efter starten. 00:39Z: `reason: submit`,
   `code: generated_speech_moving_submission_unknown` (RunPods `/run` svarade inte 2xx; statuskoden loggas inte).
   Förladdningen görs en gång per varmhållningsperiod och provas inte igen, så perioden blir utan.
2. **Öppningsrepliken hinner inte vid ett kallt bord.** (Vid ett varmt bord stoppades den av webbläsaren fram till #1297:
   starten väntade 1,2 s på repliken, rösten kom fram i samma ögonblick och goodluck spelades i stället, fem rundor av
   fem 01:38–01:43Z.) Kallt släpps den som `drift_not_admitting` de första minuterna efter att varmhållningen beviljats,
   sedan som `opening_line_late` (modellen laddas på 40–50 s, given börjar efter cirka 20 s). Den sena replikens jobb avbryts hos RunPod innan workern har ringt upp
   (`moving_speech_session_end` med `cancel: provider` utan `graceMs`), workern startar om och modellen är borta igen:
   nästa runda är lika kall. Så länge ingen fråga får ladda modellen i lugn och ro blir bordet aldrig varmt.
3. **Ett misslyckat RunPod-anrop spärrade allt rörligt tal för Maud i 42 minuter** (00:39Z–01:21Z). Sessionen blev
   `submission_uncertain` utan jobb-id. Den ska släppas efter 12 minuter när endpointen är tom, men varken tiden eller Av
   och Sparläge i Taldrift släppte den; bara motoromstarten gjorde det (`expired_missing_status`). Under tiden nekades
   förladdning, öppningsreplik och svar med `drift_not_admitting`, och svaren blev text.
4. **Talbankens uppladdning från GPU-workern faller ofta.** `prep.py` gör en enda PUT med 30 s tidsgräns per
   socketoperation; lagret svarar ibland långsammare för ett arkiv på cirka 350 MB (`firstFailedPhase: bankUploadMs`,
   `moving_worker_timeout`). Av tio bankbyggen sedan 9 november har tre fallit på `moving_worker_timeout`, två av dem
   belagt på uppladdningen (`skript/talbank-historik.mjs`, `skript/job-diagnostik.mjs`). Veras bank är därför fortfarande den gamla (33 klipp): hennes öppningsreplik släpps
   kostnadsfritt tills banken byggts om med `POST /admin-app/api/jobs/talbank/vera-v1` (cirka 18 min, inga merges under
   tiden).
5. **Efter ett bankbygge på dealerns endpoint** nekar banan en stund (`drift_not_admitting`), så en spelare som sätter
   sig direkt efteråt får ingen förladdning.
6. **"Smet slut" är inte byggd för någon dealer.** Koden är ute. Kvar: Bygg tal (Bara repliker) för dealern, kontrollera
   att `nofunds` är standard i talfacket, publicera. Jakob ska höra repliken först. Motorn får inte rullas tillbaka förbi
   `71f374bd4` när en dealer har repliken ([felsökningen](media/RORLIGT-TAL-FELSOKNING.md#smet-slut-repliken-när-budgeten-är-slut)).

**Pågår 11 november 02:25Z (talsessionens agenter, grenar utan PR):** `jakob/claude-kallstart-1111` (punkt 1 och 2 nedan, i
motorn), `jakob/claude-worker-release-1111` (punkt 3: uppladdningen och `avbryt` före `start`), och
`jakob/claude-tal-alla-dealers-1111` (steg-för-steg i TAL-KALLOR, Atlas, och ett byggförslag för knappen som sätter upp
tal för vilken dealer som helst: endpointen skapas av sig själv och står hos dealern). Jakobs rapport med samma läge:
`Desktop\rapporter\Dealerns-tal-laget-2026-11-11.pdf`.

### Kvar för talet, i ordning

1. **Gör kallstarten hel** (störst nytta, rör `services/game/speech/moving/`):
   - en förladdning som nekas före antagning (`guard`, inget betalt) provas igen några gånger under perioden;
   - ett jobb vars worker inte har ringt upp avbryts inte hos RunPod när repliken blev sen eller frågan försvann: det får
     ringa upp och avslutas sedan ordnat (som en förladdning), så att modellen ligger kvar;
   - ta reda på varför banan nekar i upp till 2,5 min efter att varmhållningen beviljats (01:27:21Z–01:29:51Z) när den
     23:02Z tog emot efter 3 s, och skriv orsaken i loggraden (`drift_not_admitting` har ingen underorsak).
2. **En osäker sändning får inte spärra miljön:** logga RunPods statuskod; ett uttryckligt nej från RunPod (4xx) är inte
   osäkert; den utgångna sessionen ska släppas av motorns egen avstämning utan omstart; och en dealers session ska inte
   stoppa en annan dealer (lås per dealer i stället för en GPU-session i hela miljön).
3. **Ny workerrelease (`8b1386c2…`) är utrullad, återstår att mäta den:** ett bankbygge som går igenom med
   `bankUploadAttempts` i diagnostiken, och en förladdning som slutar med `cancel: worker` och utfallet `cancelled`.
   Gör också utrullningen av en workerimage till ett repokommando (i natt gjordes den med `skript/utrullning-worker.mjs`
   i återställningsmappen 2026-11-10).
4. **Mindre talbanker (Jakobs beslut):** 25 av 38 klipp i Mauds och Veras banker (posevarianterna i, v, iv och `hole:i`)
   finns inte i något publicerat bord. Utan dem blir banken en fjärdedel så stor, bygget 3–4 min och uppladdningen
   säker. Det rör hans mål "läppsynk med alla varianter som inte är talklipp", så fråga först.
5. Bevisen som saknas: förladdning med `moving_speech_session_end` (`avbryt: true`, `cancel: worker`) och varmt första
   svar; öppningsreplik vid kallt bord och vid Veras bord (efter ombyggd bank); giv mitt i ett svar; uppskjutet svar;
   fråga strax före given.
6. Gränser och kostnadshistorik per dealer i Admin (Jakob: "styrbart på lämpligt sätt i admin", dygnstak omkring 80 USD);
   dealerns endpoint i dealerns rad. `tal-budget` och `saldo` finns som kommandon i dag.
7. Kontexten till språkmodellen (Jakobs fråga 11 november): ett svar vid delat bord skickar 6 000–9 500 tecken, varav
   cirka 5 000 är samma regeltext varje gång. Förslag: de senaste 6–8 replikerna i stället för upp till 30, reglerna om
   spelresultat bara när de behövs, korta nummer i stället för långa klipp-id:n i klippvalet. Directorn deployas för hand
   och kräver Jakobs ja.
8. Små saker: fjärrgrenarna `jakob/claude-smet-slut-1111` och `jakob/claude-tal-budget-1110` kan raderas i GitHub
   (innehållet är inne som squash; hooken nekar agenten); ElevenLabs-nyckeln saknar `user_read` (`saldo` kan inte läsa
   kvoten); på Kevins RunPod-konto står podden "PROD lipsync 02-11" igång för 0,28 USD/h (fråga Kevin eller Emil).

**Fällor från i natt:** prova inte inom fem minuter efter en motordeploy och inte direkt efter ett bankbygge på samma
endpoint; en provspelare tappar sin plats efter cirka 90 s utan insats (lägg en insats varje runda); bordets socket
återansluter när fönstret binds om efter en publicering; Git Bash skriver om argument som börjar med `/`
(`MSYS_NO_PATHCONV=1` före skript som tar en API-sökväg); GitGuardian läser `--authorization <värde>` och en lång
literal bredvid `authorizationId` som hemligheter, och anmärkningen följer commiten (ny squash från main).

## Uppdrag B (bolag, scen, bord, spelets gränssnitt): läget 11 november 04:50Z

Skrivet av ledaren för uppdrag B (`scoutgaming-ce`). Plan: `docs/plans/BOLAG-SCEN-UI.md`. Handoff, kartläggning och bilder: återställningsmappen `2026-11-11\uppdrag-b\`.

**Mergat i natt:** #1293 (Ta bort som fungerar: Admins städkörning `POST /admin-app/api/layer-assets/cleanup`, listan *Väntar på att raderas*, dödläget kring bordens uppmätta plats löst, tillåtna val tas bort med ompublicering, arkiverade spelbord visas), #1298 (radering del 2: pausat spelbord sägs som krav, arkiverat material tas bort utan ompublicering, *Ta bort allt* tar dealermaterial, en borttagen dealers profil och lobbymedia följer med), #1302 (bolagets tilldelning bär listor över dealers, bakgrunder och bord; sidan *Får använda* ersätter *Dealers och scener*; Spara och publicera lägger bara listorna ovanpå den frysta publiceringen) och #1305 (K1, spelets konsol vid delat bord: knappar visas bara när de gör något och har fasta platser, en rad på dator, tre rader på stående telefon, frostat glas med scenen i fönstrets underkant, insatsringarna närmare spelaren på stående telefon). Main `76acbcd9d`. Inget av det krävde motordeploy.

**Mergat efter 04:50Z (rader från ledaren för uppdrag B):**
- Radering del 3 (#1309, 11 november 06:34Z): en lång Ta bort-dialog rullar inne i dialogen; Admins städkörning letar referenser utan skrivlås och fäller inte längre en samtidig Ta bort, kontroll eller inloggning; efter ett fel går nästa kort att ta bort utan att läsa om sidan. Inte provat i produktionen mot Neon. Följd: städkörningens sökning ser databasen som den var när sökningen började, så en talsession som startar under de sekunderna syns inte (godtaget av talsessionen 06:10Z); Ta bort på ett klipp svarar fortfarande fel om filen inte kan raderas efter att borttagningen sparats.
- Våg 3A (#1311, 11 november 07:48Z): spelbordets kort i Admin och Partnerportalen har bakgrund, bord, nivå och språk och en knapp; ett val som inte går säger varför; publiceringen går i två steg genom de smala vägar som fanns (nivå och språk, sedan spelbordets materialval) och den frysta presentationen står kvar. Två oberoende granskningar. Inte provat: en riktig publicering från kortet i produktionen. Följder: Partnerportalens breda publicering slår ihop bolagets eget material (inget extra går ut i dag); en dealer som scenen inte längre erbjuder pekas inte ut på kortet; länken Provspela finns inte på kortet; kortet bara på svenska.

- K2 (#1312, 11 november 09:32Z): vid delat bord ritas en stillbildsbakgrund förstorad 1,3, suddad och 10 % mörkare (`SCENE_STANDARD.backdrop`); utan canvasfilter (Safari) förstorad men skarp, på Jakobs ord. Dealer, bord, kort och rutor på samma pixlar. Provad i produktionen 09:37Z i 390 × 844 och 1440 × 900. Inte provat: riktig iPhone. Undantag: panoreringsprovet i webbläsaren körs inte i CI (`panSkipInCi` i `test/rooms/shared-room-layout-browser.mjs`; föll tre gånger i CI:s Chrome utan grafikkort, går igenom lokalt); följd att återskapa felet och ta bort undantaget. Övriga följder: en rörelseeffekt i en bakgrund ritas skarp ovanpå den suddade bilden (misstänkt); inramningen är ett värde för alla bakgrunder. Ingen motordeploy behövs.

Från 11 november 09:41Z leds uppdrag B av Claude-sessionen `scoutgaming-3b` (efter `scoutgaming-ce`).

**Bevisat i produktionen:**
1. *Får använda*: Spara och publicera på Kalles Bolag 03:51Z gav publicering 26 med uttryckliga listor; `lanes`, `rooms`, `roomGameConfigVersions` och presentationens sha256 var identiska med 25.
2. Ta bort med ompublicering 04:13–04:22Z: Bläck, Svarta bordet och dubbletten av Bord A. Jakobsspel 74, Emils Spelbolag 19, Kalles Bolag 27; `lanes`, `tables`, `rooms` och `roomOverrides` identiska med före. Spelbordens spelinställningar byggdes om: gränser, marker och tider oförändrade utom `leadMs`, som följer projektets nuvarande repliker (maud 15414, vera-v1 15916).
3. Registret är städat genom Admins egen Ta bort: Material visar 44 poster (10 bakgrunder, 3 bord i biblioteket, 8 dealerkopior av Bord A och Natt som bär bordens uppmätta plats, 1 detalj, 22 lobbymedia); före städningen 56 aktiva, 23 arkiverade och 35 dealermaterial. Admins städkörning har raderat filerna: *Väntar på att raderas* är tom 04:49Z (0 material, 0 klipp).
4. K1: demorunda vid Empas bord 04:29Z med produktionens klient i 390 × 844 och 1440 × 900 (`bilder\13-k1-i-produktionen-*`).

**INTE bevisat:**
1. K1 på en riktig telefon, Safari och iOS.
2. Filmfelet "Filmen kunde inte spelas" (`local_film_no_presented_frame` på givfilmen, `local-film-player.mjs:64-66`): kommer i ungefär varannan runda i headless Chrome, före och efter K1, i telefon- och datorläge. Går inte att avgöra utan en riktig telefon; klienten rapporterar inte filmfel till motorn.
3. *Får använda*: att bocka ur en dealer eller ett material och publicera (läst, inte gjort), och Partnerportalens vy efter listorna.
4. Ersätt på ett material (det enda försöket nekades, se Gröna bordet nedan).

**Kvar, i ordning:** våg 3B (bolagets förval lossas från `branding.lane`; kräver motordeploy och samordnas med talsessionen), våg 4 och 5. U0–U5 (spelvyn i React) väntar på Jakobs dolda gren.

**Jakobs besked 11 november (via talsessionen):** bordet Natt står kvar tills vidare; bakgrundens variant och om förstoringen blir förval väljer ledaren för uppdrag B, och Jakob ser bilden före merge; den dolda grenen med plats- och insatsöverlägget väntar.

**Följder (inte byggda):**
- Gröna bordet går varken att ta bort eller ersätta: det är det enda bordet i scenen *Astrid · Gröna bordet* (`astrid-6`) och förvalet i *Maud · Skogen*, och Bord A har ingen uppmätt plats i någon av dem (409 `studio_material_replacement_incompatible`, `material-replacement.mjs:38-47`). Natt är uppmätt i Maud · Skogen.
- Admins städkörning (varje minut, och särskilt när den körs tätt) ger fel i en samtidig Ta bort eller kontroll ("Materialet kunde inte tas bort"), och en misslyckad Ta bort lämnar dialogen i ett läge där nästa kort också nekas tills sidan lästs om.
- I en lång Ta bort-dialog (18 spelbord) hamnade Bekräfta utanför fönstret i headless Chrome 1440 × 1000; inte kontrollerat för hand.
- Standardbordet har inget eget skydd i *Ta bort allt som inte används*.
- Lobbymedia som står i en publicering men inte visas av någon dealer ger 503 vid Ta bort; Bekräfta kan ge 409 när annat arkiverat material står kvar i publiceringen.
- *Får använda*: en av två scener för samma dealer går inte att ta bort; partnerns översikt visar id:n för listat material som ingen scen bär; ett nytt bord i en fryst scen kan få sin uppmätta rad ur projektet; en struken scen kontrolleras inte mot användning.
- `forge_dealers`-rader töms men raderas inte (rollen saknar DELETE).
- K1: liggande telefon 844 × 390 med sju egna rutor lägger utfallsord inom 16 px från konsolen (ingen försämring).
- Kevins två sparade scener (*Kevin V3 · referens* och *stabil vila*) står kvar; de går att ta bort, men källbilden och källvideon följer med, så det är Jakobs ord.

## Läget 10 november (sen kväll): talet klipps inte, en källa per sak, Bygg tal

Jakobs uppdrag till ny ledare 10 november kväll: talet ska aldrig brytas (hinner det inte ska talet skjutas upp), läppsynk
ska gå med alla klipp som inte är talklipp, en knapp i Admin ska bygga både talbank och repliker med dealerns röst, och
röst-id, repliker, RunPod, Render, Vercel och GitHub ska ha en gemensam källa. Läs [Tal: en källa per sak](media/TAL-KALLOR.md)
och kör `node tools/tal-status.mjs` först: det läser allt och skriver OK eller AVVIKER per dealer.

- **Mergat:** #1283 (ett talat chattsvar klipps aldrig: svar köas, buffras direkt och börjar när ingen presentation spelas
  eller väntar och insatsfönstret rymmer den talade delen; en giv under ett svar lägger korten utan film tills svaret
  slutat; den tysta slutdelen lämnar plats; bokföring av tre raderade workerimages i GHCR, 24,2 GB), #1284
  (`tools/tal-status.mjs` och TAL-KALLOR), #1285 (kortet Tal med knappen Bygg tal, jobbtypen `repliker` på Render-workern:
  ElevenLabs med talprofilens röst, RunPod `op: "bake"` mot dealerns talbank, standard i talfacken bara när alla
  standarder på språket har dealerns röst), #1286 (kroppsrutorna avkodas löpande), #1287 (replikernas tystnad klipps i
  processen: jobbtjänstens ffmpeg 5.1.9 gav noll byte ur `silenceremove`+`areverse` för riktigt tal), #1288 (motorn: en
  fråga tappas inte vid rundbyte, öppningsrepliken prövas gratis före förvärmningen, modellen förladdas när en
  varmperiod beviljats). `ELEVENLABS_API_KEY` är satt på `scoutgaming-studio-worker`. Motorn `croupier-v3` kör
  `35a41183d` sedan 22:24Z.
- **Varför svar klipptes "i slutet":** viloklippen har en enda nyckelruta (Vera 168 rutor, Maud 120). Spelaren avkodade
  kroppsrutorna i fönster om 24 och började om från ruta 0 för varje fönster, så ett svar över cirka 4,5 s hann inte och
  föll med `moving_source_frame_unavailable` (prov vid Veras bord 20:07Z, `prov/probe-obrutet-1.log` i återställningsmappen).
  Efter #1286: ett svar på 6,2 s tal (166 rutor) spelades klart vid Veras bord 21:11Z (`prov/vera-langt-svar-2107.mp4`).
- **Bygg tal i produktionen:** Mauds och Veras tio repliker är gjorda om med dealerns röst genom Admins väg (jobben
  `701f7a31` och `c5ef6459`, cirka 10 min och 0,2 USD GPU var). `tal-status` visar 0 avvikelser för båda. Replikerna är
  standard i projektet men når borden först när dealern publiceras; Jakob ska lyssna först (klipp i
  `bygg-tal/` i återställningsmappen).
- **Varför allt var kallt på kvällen:** varmhållningens dygnstak (`CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD`, förval
  10 USD, nollställs 00:00Z) var nått: motorloggen `moving_speech_warm … refused … generated_speech_warm_budget_exhausted`.
  Varje svar tog då 50–120 s. Bokat är inte verklig kostnad: 14,75 USD bokat 10 november mot cirka 4,3 USD på RunPod.
- **Prov mot nya motorn 22:31Z** (`prov/probe-motor-2.log`): en fråga 0,4 s efter rundans första insats fick tal och
  spelades klart (förut bara text, eftersom öppningsrepliken tog banan). Ett prov som startar inom ett par minuter efter
  en motordeploy kan få `drift_not_admitting` mitt i ett svar (`prov/probe-motor-1.log`): vänta fem minuter.
- **Parkerat, mergas inte utan Jakobs ord:** `jakob/claude-tal-under-given-1110` (talets givplan väljer bordets klipp:
  skoövergång, grundtagningar och hålkort; talbanken får hålkort, vändning och skoövergångar; `TALBANK_TTL_SECONDS` 1500).
  Jakob arbetar med skoövergångar i labbrepot `Jakeminator123/dealer`. Efter merge krävs ombyggda talbanker och sedan
  motordeploy, i den ordningen. Grenen krockar sedan #1288 med `planOpening`: dess `transitions` ska in i den gemensamma
  `openingDealPlan` (`moving-speech-runtime.mjs`), som både prövningen och renderingen använder.
- **Labben** `Jakeminator123/dealer` och `Jakeminator123/scout-dealerlab` är fristående och matar inte produktionen. Säg
  alltid uttryckligen "scoutgaming, produktionen" när en rapport nämner skoövergångar eller andra klippord.

### Kvar, i ordning (ersätter listan i avsnittet nedan där de överlappar)

1. **Väntar på Jakob (frågade 10 november 21:25–22:10Z, obesvarade):** höja varmhållningens dygnstak från 10 till 20 USD;
   höja dealerns kumulativa talbudget `<dealer>-test-20261017` (tak 13,20 USD; Maud 8,62 kvar, Vera 11,07 kvar 22:05Z;
   när den är slut nekas allt tal för dealern, `generated_speech_total_budget_exhausted`; läs med `skript/dealer-budget.mjs`);
   publicera Maud och Vera efter att han lyssnat på de nya replikerna; mergas den parkerade grenen om läppsynk under given.
2. **Bevis för förladdningen:** efter 00:00Z (varmhållningen beviljas igen) ska motorloggen vid första spelaren visa
   `moving_speech_warm` → `moving_speech_preload started` → `ready`, och en fråga 90 s efter att spelaren satt sig ska ge
   ljud på 8–10 s. Larm: `preload failed … provider_cancel`, `moving_speech_budget_settle_failed`. Varje förladdning
   avräknas (cirka 0,11 USD) mot den kumulativa talbudgeten i punkt 1.
3. **Bevis som saknas i produktionen:** en giv som startar mitt i ett svar, och ett svar som skjuts upp till efter given
   (bara enhetsprov). `skript/table-probe-plan.mjs` vid Veras bord (`PROBE_TABLE=room-71875bfc-…`, inte Jakobs): lägg
   insatsen före frågan (en plats utan insats släpps efter cirka 90 s), steget `bet` faller när en runda pågår, och
   steget `ready` hittar ingen Redo-knapp.
4. **En GPU-session åt gången i hela miljön** (journalens lås): en förladdning eller ett svar för en dealer gör att en
   fråga vid en annan dealers bord under tiden blir bara text. Kräver ett lås per dealer i `postgres-speech-journal.mjs`.
5. **Följder från granskningarna:** #1285: en filmad standard med okänd röst håller nya tagningar; bakningen stänger den
   varma talmotorn på dealerns endpoint under bygget; klipp som Admin nekar blir kvar i Blob. #1288: den kostnadsfria
   prövningen tar 1–1,5 s av öppningsreplikens 20 s; en deploy mitt i ett avslut kan lämna en session öppen.
6. **En källa på riktigt:** dealerns endpoint står i `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` på Render och för hand i
   Vercel, och workerns digest på flera ställen (TAL-KALLOR). Flytta endpointen till dealerns rad i projektet och gör
   imagebytet till ett kommando i repot (`skript/utrullning-*.mjs` i återställningsmappen är förlagan).
7. **Småsaker ur `tal-status`:** arga-clownens röst finns inte hos ElevenLabs; talbanksbyggen för en dealer utan
   driftprofil går genom Mauds endpoint; tre röstvariabler på Vercel (`ELEVENLABS_PAOW/DRAGAN/JAKOB_VOICE_ID`) läses inte
   av någon kod; raden `production` i `moving_drift_control` är en rest från före driftläge per dealer.
8. Ett bordsavbrott (till exempel en motordeploy) stoppar fortfarande ett pågående svar, eftersom servern binder
   lyssnaren till rumssocketen (`moving-speech-room-relay.mjs`, `recipient.signal`).

## Läget 10 november (kväll): talet följs upp, öppningsrepliken rättad

Hur kedjan fungerar, vad som ofta går fel och hur man följer upp står i
[Rörligt tal: så fungerar det och felsökning](media/RORLIGT-TAL-FELSOKNING.md). Läs den först.

- **Mätt i produktionen (Maud, delat bord, varm worker):** 13–15 s från fråga till ljud efter #1269 (18–19 s före, 22–25 s
  på morgonen). Kall worker 50–70 s. Förvärmningen tar 5–7 s (förut 8–10 s), workern 6–7 s av egna omkontroller.
  `node tools/tal-logg.mjs --minutes 60` visar en rad per fråga.
- **Den största orsaken till "ibland tar det lång tid" är hittad:** varje rundas öppningsreplik släpptes efter cirka 4 s
  (`opening_line_text_unavailable`: modellens svar gick inte att säga), och släppet avbröt det förvärmda GPU-jobbet hos
  RunPod (`cancel: provider`). Det startar om workern, så nästa chattsvar blev kallt (53 s), och frågor under omstarten
  blev bara text (`drift_not_admitting`). #1276 ger repliken en reservtext i stället för att släppa den.
- **Hon talar ändå inte under given, och det beror på materialet:** efter #1276 finns texten efter 4 s, men repliken
  släpps med `moving_deal_exact_video_missing`. Öppningsgiven behöver filmprofilens posvarianter (`5:i`, `dealer:v` …).
  Maud och Vera har alla 35 tagningar i registret, men bara de 10 grundtagningarna är kopplade till projektets rader, och
  givplanen räknar bara med kopplade klipp (`moving-speech-deal-plan.mjs`, `refs`; bordets egen filmade giv gör likadant
  och klarar sig med skoövergångar). #1278 pausar ett sådant bord en timme, så att felet inte kostar en kallstart per runda.
- **Mergat 10 november eftermiddag och kväll:** #1267 (talköraren tar rösten ur dealerns talprofil), #1269 (kortare
  förvärmning: cache per revision av projektdokumentet, RunPod-läsningar sida vid sida, tid per fas i `moving_speech_start`;
  kontrollen före POST läser alltid kvittot färskt), #1271 (bokföring av GPU-images, [IMAGES](operations/IMAGES.md)),
  #1272 (öppningsreplikens steg i motorloggen, loggtaken per timme), #1273 (`tools/tal-logg.mjs`), #1274 (ett talat
  chattsvar visar ingen text mitt i bilden; texten står i chatten), #1276 (öppningsreplikens reservtext), #1278 (paus för
  bord vars material inte kan bära repliken; kontrollera att den är mergad och utrullad), #1281 (städningen gallrar
  `worktree-cache/` efter sju dagar).
- **#1270, den nya workerreleasen (`747dad83…`), är mergad, imagen publicerad och utrullad 10 november 18:24Z:** ett varmt jobb
  utan omkontroller (väntat 6–7 s → cirka 1,5 s), motorn hålls vid liv när ett svar avbryts (ingen kallstart efter avbrott),
  `op: "bake"` kan hämta banken själv. Image `ghcr.io/jakeminator123/moving-gpu-worker@sha256:e9bf4635…` (GHCR-version
  1537979105, tagg `sha-648365ca…`, publicerad 18:13Z), release `747dad8352dbbba3…`; förra imagen `@sha256:268daf1a…` med
  release `ff4c8151…` är återgångsvägen. RunPod-mallarna `g6fxpfjog4` (maud) och `u9s97qja8c` (vera-v1), Render `croupier-v3`
  och Vercel pekar på den nya, motorn deployad på `648365ca`, Taldrift i Sparläge, motorloggen visar `moving_speech_bank ready`
  för maud och vera-v1. Mätningen på den nya imagen står i överlämningen
  `scoutgaming-recovery/2026-11-10/HANDOFF-ledare.md`.

### Kvar, i ordning

1. **Mät den nya workern**: ett varmt jobb ska vara redo på cirka 1,5 s (workerns diagnostik `modelCache hit`,
   `bankVerify memo`), och ett avbrutet svar ska inte ge kallstart (`engineAfterJob kept`). Återgång till 268daf1a står i
   #1270:s text.
2. **Tal under given (inte bevisat, kräver material eller klipplogik):** välj väg tillsammans med Emil (klipplogik).
   Antingen kopplas posvarianterna till dealerns rader i Admin och bordet planerar öppningen utan skoövergångar, så att
   bordets plan och talets plan väljer samma tagningar (`committedOpeningTakeKey` måste bli lika), eller så lär sig
   talets givplan skoövergångarna (kräver att övergångsklippen finns i talbanken). Läs `filmed-deal-sequence.mjs`
   (`enter`/`leave`/`variant`), `filmed-deal-selection.mjs` och `moving-speech-deal-plan.mjs`. Bevisa sedan med
   `opening_line_ready … sinceMs` under 20 000 och `opening_line_used`. Provet:
   `scoutgaming-recovery/2026-11-10/skript/table-probe-plan.mjs` (insats inom 90 s efter att platsen tagits; rör inte
   provets fönster). Kontrollskript för tagningarna: `skript/takes.mjs maud vera-v1`.
3. **En giv klipper ett pågående svar** och ett svar som blir klart under en giv väntar tills biljetten gått ut
   (`shared-room-presentation.mjs`, se "Kända svagheter" i felsökningssidan). Kräver ett beslut: låt given vänta några
   sekunder på svaret, eller låt ljudet gå klart utan mun.
4. **Avbrott före uppringning:** ett jobb som avbryts innan workern ringt upp avbryts hos RunPod (omstart). Efter #1270
   lönar det sig att vänta in uppringningen och låta workern sluta själv (`moving-speech-session.mjs` `finalize`).
5. **Loggen:** underorsaken till `drift_not_admitting` saknas i raden; webbläsaren rapporterar inte pauser (`stalls`);
   `tal-logg` parar inte `opening_line_requested` (utan dealer) med rundans övriga steg och kallar ett släpp för "hann inte".
6. **Inspelade repliker i molnet:** knappen i Admin (Röst och persona) → jobb på Render-workern → RunPod `op: "bake"`
   med bankhämtning (#1270 beskriver jobbets indata fält för fält). Mauds tio repliker görs om med hennes röst den vägen.
7. **GPU-images:** tre oanvända versioner (24 GB) raderas med `node tools/image-inventory.mjs --delete 1404603488
   1404343638 1401501221 --apply` när Jakob kört `gh auth refresh -h github.com -s delete:packages`.
8. **Satsningsrutorna ligger för tätt på det breda bordet i liggande format.** Rutorna följer kortens filmade landningar;
   utspridningen är fältet `desktop.autoScale.adjust.spread` på scenens bordsrad i Admin (saknas i dag, alltså 1;
   cirka 2,3 ger 60–70 % av bordsbredden, men korten glider då ut ur bordets tryck). Stående format sprider redan.
   Bilder: `scoutgaming-recovery/2026-11-10/satsningsrutor/`. Jakobs beslut.
9. Följder från granskningarna: cachenyckeln i `studio-revision-cache.mjs` täcker inte `operator_packages` och
   nyckelfrågorna saknar egen tidsgräns (#1269); `--delete --apply` i `image-inventory.mjs` är bara provat mot attrapp (#1271).

## Läget 10 november (eftermiddag): talet spelas klart

- `main` står på `b979d84bb` och motorn `croupier-v3` kör den. Rörligt tal spelas nu klart vid delat bord (provat med Maud i en vanlig
  Chrome, kallt och varmt, 14:00–14:04Z). Mätt: kall worker 55–86 s från fråga till hörbart tal (modellen tar 31–52 s att ladda,
  `enginePrepareMs`), varm worker 22–25 s; workern ger 33–66 munrutor/s på RTX 4090.
- Vad som var fel, i den ordning det rättades:
  - **Takten (#1262).** Motorn gjorde alla färskhetskontroller synkront per PCM-meddelande och per stycke (2–4 s per stycke mot 0,5 s
    som spelaren behöver). Nu väntas bara den första per fas in; resten går i bakgrunden högst varannan sekund
    (`moving-speech-stream-checks.mjs`), och ett fel där avbryter strömmen. En rad per svar: `moving_speech_stream_timing`.
  - **Rundbytet (#1264).** Svaret och talet var bundna till frågans runda eller insatsfönster och till att frågaren var aktiv, och
    den kontrollen kördes i varje steg (`stale_round_revision`, dold bakom `moving_speech_unavailable`). Nu gäller bindningen fram till
    textsvaret; därefter är talet bordets ([Bordets svar och rundbyte](media/TALKEDJA-RUNPOD.md)). Kvitton i motorloggen har fältet
    `cause` med den ursprungliga koden.
  - **Avbrottet (#1265).** Ett avbrutet svar gav alltid ett API-avbrott hos RunPod, som startar om workerns container; nästa fråga
    laddade ner banken igen. Nu får workern 4 s att sluta själv först (`moving_speech_session_end` med `cancel: worker|provider`).
    Modellen laddas ändå om efter ett avbrutet svar, eftersom workern stänger sin motor (`session.py` `stop()`); det kräver en ny image.
  - **RunPod.** Mauds endpoint hade en bredare GPU-lista än Veras och fick en halv Blackwell-skiva (MIG, 1,75 USD/h). Båda endpoints
    tar nu RTX 4090, A40 eller A6000 och bara europeiska datacenter (`dataCenterIds` sätts med v2 `PATCH /v2/serverless/<id>`; REST v1
    tar `gpuTypeIds`). Ändra aldrig en endpoint medan en worker hålls varm: den gamla workern blir `stale`, driftobservatören ger
    `drift_observation_unverified` och all admission nekas tills den slutat (sätt `workers.min` till 0 först).
  - **Rösten.** Mauds talprofil pekade på biblioteksrösten "Maud (Sanna, sv)"; den är bytt till hennes klonade röst "Maud" genom Admins
    röstsparning. Hennes 20 inspelade repliker är gjorda med fabrikens förvalda röst (`tal`-jobbet läser inte dealerns profil) och ska göras om.
- Prova så här: headless Chrome ritar inga munrutor, så ett prov måste köra Chrome med fönster. Workerns egna tider
  (`modelCache`, `enginePrepareMs`, `renderFps`, `gpuName`) står i RunPods `/status/<jobb>` i cirka 30 minuter, och bara när jobbet inte
  avbröts via API. En plats utan insats släpps efter cirka 90 s, och då lämnar dealern bordet.
- Admin: de tre röda raderna Taldrift, Svarsbibliotek och Dialogtest ("Pausat") under Röst och persona är borta; de styrde ingenting.
  Verktygen är Talbank och Prova talet.
- Miljö: bootstrap-paret `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/_PASSWORD` är raderat på `croupier-v3` (databasen har användare, starten
  kontrollerar det). RunPod-endpoints `zsudl8tmzcmiv1` (gamla Astrid-testet) och `zjsdlni6cn8dvo` (Dragan) är raderade på Jakobs konto;
  `xdtgzndix4mcyb` behålls (ett lokalt labb läser dess registry-inloggning). Miljögranskningen fann ingen felkoppling.
- Kvar, i nyttoordning: förvärmning och färre kontroller i följd före första stycket (mål 10–12 s varmt); ny worker-image som behåller
  motorn efter ett avbrutet svar och har en längre nedladdningsgräns än 60 s (Mauds bank är 342 MB); göra om Mauds inspelade repliker
  med hennes röst; lyssnarkontroll under förberedelsen (granskningen av #1264, fynd 2); prov med insatser och rundor i gång
  (klienten avbryter ett tal när en giv börjar och väntar högst 15 s på vila).

## Läget 10 november (natt): talbanker i dokumentet

- `main` står på `66ccd80c0` (motorn `croupier-v3` och jobbmotorn kör den). Mergat i natt: **#1257** en vilande THROTTLED-slot utan jobb på RunPod stänger inte längre admission för
  rörligt tal (motorn `croupier-v3` kör `0faa22f2c`), **#1258** Admins drift-API med dokumentprofiler och talbankens sista steg (Vercel
  READY på main, jobbmotorn på `7a2b9e577`), **#1259** [ENV-FILES](operations/ENV-FILES.md) och `node tools/env-ping.mjs`: var varje
  `.env` ligger, vem som läser den och ett läsande prov per nyckel som bara skriver ok/fel och maskerad identitet.
- Maud talar igen med läppsynk. Hon var tyst av tre skäl samtidigt: driftläget var Av (`drift_not_admitting` → `moving_speech_unavailable`
  i fasen guard, utan synligt fel), env-banken och dokumentbanken krockade, och en vilande THROTTLED-slot stängde admission (#1257).
  Maud har nu dokumentbank (`"bankHash":"document"` i Render- och Vercel-profilen, ingen env-post) och driftläge Sparläge.
- Vera har dokumentbank sedan 04:07Z (jobb `d26b7df7`, 14 min, tredje försöket). Båda dealers är nu dokumentbaserade:
  `CROUPIER_MOVING_SPEECH_BANK_RECORDS={}` på Render, `"bankHash":"document"` för båda i Render- och Vercel-profilen, motorn deployad
  på `66ccd80c0` och loggar `moving_speech_bank` `ready` för `vera-v1` och `maud`; Admin visar Sparläge och admission tillåten för båda.
  De två första försöken föll: `a8104e08` i steget prep på RunPod (`moving_worker_timeout` efter 518 s GPU, inte jobbets tak på 900 s,
  troligen en överföring som stod still i 30 s; planen uppskattar Veras 1917 rutor till cirka 1019 s, alltså över taket) och `4279c4a4`
  när en merge till main autodeployade `scoutgaming-studio-worker` mitt i jobbet (`studio_worker_restarted`; workern har inget
  byggfilter, så varje commit på main startar om den). **Merga inget till main medan ett talbanks- eller annat studiojobb kör**
  (`tools/merge-pr.mjs` kontrollerar det inte än). Faller ett stort bygge igen på `moving_worker_timeout`: höj `TALBANK_TTL_SECONDS`
  (900, `services/studio-worker/kinds/talbank.mjs`; workern tillåter högst 1800).
- Fällor: läs `moving_drift_control` först när en dealer är tyst. Vid profilbyte: Render först, deploy, sedan Vercel och omdeploy (Vercel
  läser env vid deploy; en `"document"`-profil kräver Admin från #1258). Varje deploy av `croupier-v3` bryter bordets socket
  ("Återansluter till bordet…"), så deploya inte medan Jakob spelar. Ett headless bord svarar bara text utan
  `sessionStorage scoutgaming.shared-room.sound=on`.
- Kvar: latens vid kall worker (40–55 s till röst; Sparläge håller workern varm bara medan någon sitter och 15 min efter), ta bort
  env-vägen för talbanker ur koden nu när båda dealers är dokumentbaserade (`speech-startup.mjs`, `ops/cloud/config.mjs`, docs), ett
  stopp i `tools/merge-pr.mjs` när ett studiojobb kör, och
  granskningsfynden från #1257 och #1258 (prov för `running:1+throttled:1`, Varm med throttled slot stänger fortfarande,
  `drift_catalogue_changed` i Admin tills motorn läst ett nytt bankbygge, ett ogiltigt progressvärde lämnar jobbet hängande).
  Ledarens överlämning med skripten: `<återställningsmappen>/2026-11-10/HANDOFF-ledare.md`.
- Frågeregeln är ändrad: agenten beslutar själv och slutar inte svar med frågor av vana ([När Jakob ska frågas](../AGENTS.md#när-jakob-ska-frågas)).

## Läget 9 november (morgon): rörligt tal steg 2

- `main` står på `82c9e3f11`. Mergat i morse, allt på Jakobs uppdrag "orkestrera allt" (briefen `<återställningsmappen>/2026-11-09/UPPDRAG-rorligt-tal-2.md`):
  **#1240** ett modellpass för dealertexten vid delade bordet (`escalate:false` till Director, GPU-förvärmning före minnesstegen, parallella
  steg, `routeStage`/`escalated` i `shared_room_chat_timing`; bakom reläet gäller ett pass först när Director deployats om, tills dess
  loggas `relay-legacy`), **#1243** kortet Prova talet på dealerns sida (`POST /api/moving-speech-trial`, produktionskedjan mot viloklippet,
  mätrad, inspelning som webm, högst 10 per inloggning), **#1241** talbanker ur projektdokumentet (`dealers[].movingSpeech`, motorn läser
  var 30 s och lägger banan utan omstart; driftprofil med `"bankHash":"document"`; env `CROUPIER_MOVING_SPEECH_BANK_RECORDS` är övergångsväg),
  **#1244** varm worker (`workersMin` 0|1 på RunPod, automatisk värmning i Sparläge när en spelare sitter eller en runda startar, 15 min
  hålltid, högst 60 min utan replik, tak `CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD` förval 10, loggar `moving_speech_warm` och
  `moving_speech_start` med `textToFirstFrameMs`), **#1247** Bygg talbank från Admin (jobbtyp `talbank` i jobbmotorn med RunPods `op:prep`,
  kortet Talbank, motorkapabilitet v58; motorn måste köra v58 före första talbanken).
- Drift 9 november: worker-release `ff4c8151…` publicerad (`ghcr.io/jakeminator123/moving-gpu-worker@sha256:268daf1a…`); produktionens
  RunPod-endpoints flyttade till Jakobs eget konto (vera-v1 `1pt07624s5iqfg`, maud `bo8xu23swg5cmr`), Render `croupier-v3` och Vercel
  pekar dit; jobbmotorn har `STUDIO_WORKER_RUNPOD_API_KEY` och `STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID`. Två RunPod-konton: Jakobs
  privata bär produktionens rörliga tal (Render `croupier-v3` och studio-workern, verifierat 9 november 14:35Z); Kevins bär bara de gamla
  Astrid-, PAOW- och Dragan-endpointsen, och hans kopior av Maud och Vera (`e6v2vc74f416cj`, `swffj4peuk4i5p`) raderades 14:40Z på
  Jakobs ja. Rör inget annat på Kevins konto. Läs `moving_speech_bank ready` och `moving_speech_warm` efter varje motordeploy.
- **Admins Vercel-bygge föll från #1247 (05:50Z) till #1252:** Admin importerade motorns Blob-klient, Vercel installerar bara
  `apps/admin/node_modules`, och CI bygger inte Admin, så produktionen (Admin och spelklienten i samma projekt) stod kvar på `4c46b0e77`
  utan rött. Rättning och kontrollen `tools/check-admin-imports.mjs` i [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#från-merge-till-produktion).
  Efter varje merge som rör `apps/admin` eller `apps/web`: läs Vercels deploylista och kräv READY på main-commiten.
- Budget (eftermiddag): **#1242** är mergat och i drift (main `82c9e3f11`, motorn deployad dit 14:05Z): ett släppt försöks reservation
  avräknas till uppskattad kostnad, och ett försök mot varm worker reserverar 0,25 USD. Rättighetsfilen `ops/neon-studio/roles/01-grants.sql`
  är körd som migratorn i produktionen (inte i preview, som saknar migratoradress i `.env.local`). Avräkningen av Veras 11 och Mauds 7
  provförsök 7–8 november är gjord 14:09Z: 21,60 → 1,86 USD; Vera har 11,87 och Maud 12,66 USD kvar av 13,20. Verktyget föll först på
  att det gav journalen sin anslutna klient; rättat i **#1251**. Director är deployad på `38d85cf35`, så ett modellpass gäller även bakom reläet.
- **#1245** tal under given på delade bordet är mergat och i drift (main `314f3b5fe`): repliken begärs vid rundans första insats, bara när
  någon i rummet lyssnar, renderas mot givklippen med Emils tider och faller tillbaka till `goodluck`; en betald replik per runda, rumsläget
  `forRoomOpening` i `moving-speech-runtime.mjs`, `createSharedRoomOpeningLine` i `server.mjs`. För att höras kräver den banker med
  givklipp: bygg Mauds och Veras talbanker med knappen i Admin (motorn kör v58). Visuell acceptans av läppsynken
  är inte gjord (`skript/spela-in-2.mjs` i `<återställningsmappen>/2026-11-08/rorligt-tal/`). Läget Varm i Admins API är inte öppnat;
  automatisk värmning i Sparläge gäller. Granskningarnas följdfynd (varm worker, bankregistret, budgeten, talbanken) står i briefen.

## Läget 9 november (natt)

- `main` står på `03acf7ee8`. Mergat i natt: **#1236** scenens sida tål att någon annan sparat (409 behåller utkastet,
  *Läs senaste och behåll utkast* jämför tre vägar, scenkontrollen börjar om vid ny version; `scene-draft.tsx`,
  webbläsarprov `scene-editor-browser.test.mjs`), **#1237** varianter i dealerns fack och flera grundloopar i vilan
  tillbaka på sidan Klipp (`dealer-slot-variants.mjs` + `-panel.tsx`; två moduler med samma basnamn i en mapp stoppas
  av `module-basenames`-provet och av webpack), och **#1238** rörelselagret steg 2 (Big Shoulders och JetBrains Mono som egna woff2 i Admin, Studio, webben och
  spelklienten, `packages/ui/motion.css`; spelets HUD vid ≤360 px är kortad så att *Mer* inte täcker satsningsruta 7,
  ett fel som fanns i produktion; motorn `croupier-v3` deployas till samma commit).
- Städat: 20 tomma restmappar under `.worktrees/`, rumsstudien (`jakob/codex-skogsrum-4k-1107`, PR #1156 stängd; resten
  sparat på grenen på GitHub), `jakob/claude-skapa-look-1106` (bundle i `<återställningsmappen>/2026-11-09/`), Codex
  worktree `admin-ux-1108` (överspelad av #1236). Inga worktrees med okommittat arbete återstår.
- Codex-agenten "UI/UX 2" (ChatGPT) startade från repot 8 november och ville fortsätta med: ny scen utan att först
  välja bolag, rättvisande namn och grupper under Material, och `docs/TERMINOLOGI.md:19` som pekar på
  `apps/admin/client/admin`, som inte finns längre. Inget av det är påbörjat.
- Följer senare från granskningarna: #1237 villkorslistan visar vilans villkor för givvarianter och platsvillkor med
  tekniska ord; #1236 `adopt` i `scene-editor.tsx` kan skriva över ett pågående namnbyte när Rätta blir klar
  (fanns före PR:en).
- Startsidan: en fristående kandidat (`new-front2`, pnpm, Next 16 + three/R3F/motion) finns lokalt hos Jakob utanför
  repot; bedömd 3/10 i svårighet att lägga in i `apps/web`, men den visar Astrid och gamla rumsnamn. Jakob har inte
  beslutat.
- Läsande kontroll i produktionen: `POST /admin-app/api/auth/login` kräver rubrikerna `origin` (samma origin) och
  `sec-fetch-site: same-origin`, JSON `{user, pass}` utan `returnTo`; svaret sätter `bo_jwt`.
- Väntar på Jakob: GitGuardian-incident 39804395 (falsklarm från provfixtur) stängs i dashboarden; Admin-lösenordet
  bör bytas (det har stått i chatt igen 9 november).

## Läget 8 november (morgon)

- `main` står på `1c4c89495` efter tågen 4–11 (#1191–#1233); motorn `croupier-v3` kör samma commit. Alla merges
  går via ledarsessionen med `tools/merge-train.mjs` (ensam PR: `tools/merge-pr.mjs`); varje commit på `main`
  startar om jobbmotorn, så starta inga betalda jobb förrän nattens sista merge är ute. Inga öppna PR:er.
- Admin steg 3 är klart (#1231): `apps/admin/client/admin` finns inte längre, Taldrift- och Svarsbibliotekssidorna
  är borta (servervägarna för rörligt tal, `moving-drift`, ligger kvar med avsikt). Klippvalets logik ligger i
  `apps/admin/components/admin/lib/clip-policy.mjs` men saknar UI sedan steg 3: varianter per fack och flera
  grundloopar ska byggas tillbaka (plan och utkast i `<återställningsmappen>/2026-11-08/admin-redigering/`,
  okommittat i `.worktrees/admin-varianter-1108`). "Pausat"-raderna för Taldrift och Svarsbibliotek i
  `dealer-page.mjs` ska bort.
- Varför redigering i Admin kändes som att inget hände (#1224 rättade tre tysta fel): spelarens sparade
  Utseende-val och bolagets val går före scenens bakgrund och bord, och spelarens meny räknas fram ur bolagets
  publicerade scener. Kartläggning och beslutet M4/S1 för Jakob: `<återställningsmappen>/2026-11-08/admin-mappning/`.
  Det finns ingen 1080-spärr för bakgrunder (gränserna är 128 MB och 64 Mpx).
- Studio 028 är applicerad; spelbordets adress `/{bolag}/{spel}/{spelbord}` ger 307 till `/game` (#1230).
- Snabbkedjan har ankarbilder (VILA/REDO) sedan 7 november kväll, till och från bord i helfigur, och delen mellan
  VILA och helfiguren med dolda ben görs syntetiskt (#1219, 12 rutor, gratis). Dealers som gjordes före
  ankarbilderna (bland andra Maud och Empa) kan få hår och ansikte som glider mellan klippen.
- Rörligt tal: bankarkiven verifieras efter start (#1222), och starten är ren. Talet ligger i dag före och efter
  given; läppsynk medan dealern delar ut kräver givklipp i talbankerna och en varm worker. Mål och kostnad står i
  `<återställningsmappen>/2026-11-08/rorligt-tal/HANDOFF-rorligt-tal.md`. Veras testbudget är förbrukad.
- Maud har personan "pensionär och före detta kommunalpolitiker" (publicerad 8 november). Nya dealers byggs inte
  på pressfoton av verkliga, kända personer; Göran byggs därför ur en beskrivning (röst Bengt – Calm and Soft).
- Väntar på Jakob: GitGuardian-incident 39804395 är ett falsklarm från en provfixtur och stängs i dashboarden;
  Admin-lösenordet bör bytas.

## Läget 7 november (eftermiddag)

- Jakobs beslut 2026-11-04: **allt arbete sker i produktionen på `main` med en nystart av
  produktdata**; preprod och dev är uppskjutna. Ordningen står i
  [REN-PRODUKTION](plans/REN-PRODUKTION.md) och gäller före [MILJOER](plans/MILJOER.md).
- Ren produktion: fas 0–3 är klara. Produktionen kör på databasen `scoutgaming_main` och lagret
  `scoutgaming-main-media` ([identiteter](../START-HERE.md#identiteter)), och media är importerat.
  Fas 4 (UI/UX och ord) pågår. Fas 5 är inte påbörjad: gamla `croupier_game` och
  `croupier-media-private` ligger kvar orörda; snapshot, spegling och kvitton finns i
  `<återställningsmappen>/2026-11-04/ren-produktion/`.
- Motorn på Render `croupier-v3` kör `fbe24bce4` (Samling 10, 7 november); `main` står på Samling 13
  (`39da24837`) utan motorkod däremellan. Jobbmotorn (`scoutgaming-studio-worker`) följer `main` automatiskt när
  en sökväg i dess `buildFilter` ändras; merga aldrig sådan kod medan ett betalt snabbjobb kör. Läs `/__cloud/version`
  mot `origin/main` före nästa motordeploy.
- Admin heter `apps/admin` (till 7 november `apps/studio`) med den tekniska basvägen `/admin-app`;
  API:ernas adress är `/admin-app/api/…`. Studio, skapandeytan, heter `apps/studio` (till 7 november
  `apps/video-studio`) och har adressen `/studio` (`/studio/snabb` är Ny dealer); `/skapa` och `/snabb` leder
  dit, och Admins gamla vägar under `/studio` leder till `/admin-app` från Studio-appen. Deployordningen
  (Vercel, motorn, jobbmotorn) och jobbmotorns `buildFilter` i Render står i
  [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#admins-adresser-admin-app-och-den-gamla-studio).
- Studio-migreringarna 025–027 är applicerade i produktionen. Jobbmotorn
  (`scoutgaming-studio-worker`, [guide](../services/studio-worker/README.md)) kör hela snabbkedjan:
  Empa blev 7 november den första dealern ur `/snabb` (PAOW-banken) och spelar på jakobsspel och kalles-bolag.
  Standard 2 (filmbanken `astrid2`, helt grönt: duk, reling och sko) är standardbank för nya dealers; Maud är
  den första på den och stannade på referensbildens inramning (relingen 27–98 px för lågt i sex bilder), så
  dealersteget får en korrigering till bankens inramning (gren `jakob/claude-referensbild-1107`).
- Bordsstandarden (7 november): ett bord, bord A utan bricka, sju insatsrutor i alla layouter och bordets kontur i
  stället för en rak kontaktrad; skodetaljen togs bort ur alla scener i produktionen (koden har kvar `sko` i
  `standardDetails`). Scenstandarden: bakgrund 1920 × 1440 med huvudrum, djup per lager i panoreringen,
  kontaktskuggan av. Spelets meny Utseende låter spelaren välja bakgrund och bord; dealern är bordsgemensam.
- Tal: talkedjans tagningar godkänns automatiskt och kopplas i talfacken (`jakob/claude-tal-auto-1107`); Veras
  tio (Louise) och Mauds tio väntar på engångsskriptet efter deploy; rörligt tal via
  RunPod är i drift genom Jakobs andra agent (#1161–#1165, #1164 öppen). Talköraren för bakade tagningar körs
  lokalt på en dator med GPU ([Tal](../services/studio-worker/README.md#tal)).
- v5 av miljö och bord (Jakob 7 november): förebilden är den fristående studien `Desktop\wow\blackjack-studio`
  (läsreferens, rörs inte): fast bordsgeometri 297,0 × 141,8 × 84,5 cm, neutral kamera (3 m, 1,48 m, 48°),
  panoraman med intakt projektion, dealern bakom bordet utan glapp. Första pipelinen (bakgrund 1920 × 1440,
  bord-PNG med kontur och placering, kontrollbild) byggs på `jakob/claude-miljo-v5-1107` (`tools/miljo-v5/`);
  kriterier och manifest får brytas för v5.
- Arbetsfördelningen (Jakobs ord 2026-11-05) står i [ARBETSFÖRDELNING](plans/ARBETSFÖRDELNING.md):
  Jakob spelbackend och drift, Emil klipplogik, Kevin gränssnitt och allt annat.
- `.env.local` på stationära har `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING`, `NEON_API_KEY` och
  rollernas adresser till `scoutgaming_main` (namnen i
  [registret](operations/ENVIRONMENT-VARIABLES.md#övriga-poster-i-registret)).
- `merge-pr.mjs` kräver gh 2.100 eller nyare (`gh api --allow-escape-sequences`). Stationära har
  2.103.3 sedan 2026-11-05; kontrollera `gh --version` på bärbara.
- Branchen `preview` står på `439e8d64a` och är parkerad.
- Ordlistan [TERMINOLOGI](TERMINOLOGI.md) vinner vid ordval. Efter ordtvätten (#942, #954, #957, #977),
  ordlistans driftnamn (#978) och Samling 1 (#1151) gav `node tools/check-terminology.mjs` 91 varningar
  7 november (65 i dokument, 26 i UI); de rättas på `jakob/claude-ord-atlas-2-1107` tillsammans med Atlas-noderna
  efter namnbytet. [Designguiden](design/README.md) är UI-reglernas enda hem; reglerna är standard att utgå
  från, R3, R5 och R10 gäller alltid. Av [UI/UX-planen](plans/UI-UX.md) återstår PR 4c och Jakobs öppna beslut.
- Kretslopp: `node tools/check-all.mjs` ger rapporten; `node tools/check-environments.mjs` är den
  läsande miljökontrollen (Vercel-, Blob- och ledger-delarna hoppas över utan lokala nycklar;
  `.env.local` har Vercel-token under namnet `VERCEL_TOKEN_SCOUTGAMING`). Atlas har vyerna
  Kretslopp och Miljöer ([Atlas-guiden](../tools/system-map/README.md#kretslopp)).
  `node tools/clean-worktrees.mjs` rapporterar; `--apply` städar bara bevisat avslutat, och pre-commit kör
  `--apply --auto` av sig själv högst var sjätte timme.

## Mergat 5–6 november

Natten, Ren produktion fas 0–2 och följder: #935 (START-HERE: ny dator), #936 (planen Ren produktion),
#937 (alla Blob-lager i miljökontrollen och Atlas), #938 (fas 0 och 1 i dokumenten), #939 (rollfiler
för `scoutgaming_main`), #940 (spegling av Blob-lagret), #941 (uppföljningar, `CROUPIER_CLOUD_LAYOUT`
läses inte), #942 (ordtvätt i dokumenten), #943 (webbens ljusa läge), #944 (blob-mirror efter
granskningen), #945 (småfix), #946 (repot följer omkopplingen), #948 (Nexts agentfiler av), #949
(webbens prov utan Studio) och #950 (sår registrets grunddokument i en ny databas).

| PR | Vad |
| --- | --- |
| #947 | PR 8 server: Ta bort i ett steg enligt Q7 |
| #953 | OpenClaw i Admin: svarslängd, regler för bordet och klippkartan för Adminroboten |
| #954 | PR 3 och ordtvätt: Miljöer och Material visar V3 först |
| #955 | Prov: public-lobby-hänget och tysta sökvägslås (PR 1) |
| #956 | Lobbymedia: den lagrade posten inspekteras med provider |
| #957 | Ordtvätt lager 2b: serverns texter, partnerportalen och G5-editorn |
| #959 | PR 4a: Skapa med AI för stol och Skapa bakgrundsloop i Admin |
| #960 | Spelvy: bottenkontrollerna täcker inte längre insatsrutorna |
| #961 | Lobbyns bilder via Blob-katalogen, publika spelbordsbilder, inga teaserkort |
| #952 | B: Admin- och lobbyklienten blir en del av Studios npm-paket |
| #973 | Samling: #958 (PR 8 klient), #962 (spelarregistrering med timbudget per nät), #963 (spelvyn läser om spelbordets konfiguration efter 502/503/504), #966 (klipp och lager läses utan spelbordets lås inom sessionens läsrätt), #967 (dealerns miljöversioner: stegen och status Kandidat), #968 (Miljöer-sidan), #969 (spelbordets utsnitt behåller dealerns lobbymedia, 503 vid `publish-room`) och #970 (tillvalstemat Skapa) |
| #965 | Rotprovens källås blir beteende och runtimekopian härleds (PR 2 i provstädningen) |
| #976 | Samling 2: #972 (V3-korten i Miljöer), #974 (klippassningens dödzon mot mätbruset) och #975 (`dealerSplit`, kapabilitet v48) |
| #977 | Ordtvätt i Admin och en ordkontroll som ser UI-texten |
| #978 | Ordlistan: driftnamn efter Ren produktion, miljöversion och underlag, Ta bort |
| #971 | Videostudion på `/skapa`: studio, Runway-recept, export, Admin-session och Blob (VIDEO) |
| #980 | Admin nivå 1: en sidmall och en kortmall |
| #979 | Next 16.4.1 till 16.4.5 i Studio och webben |
| #982 | Lobbymedia skapas automatiskt ur grundloopen |
| #986 | Planen [MOTORKARNA](plans/MOTORKARNA.md): liten, certifierbar motorkärna |
| #987 | Runway-generering på webben i `/skapa`, med journalen i lagret |
| #991 | Slumppaketet `packages/game-rng` |
| #992 | Klippkarta och namngivning à jour; standardvilan andas bara |
| #995 | CI: Studios prov i två parallella ben (`studio-a`, `studio-b`) |
| #984 | Spelvy: planbudget efter innehåll, `select` inom läsrätten, öppna platser under placebets |
| #985 | Admin nivå 2, PR B: dealerns Spara och publicera i ett steg, V3:s statusord på ett ställe |
| #993 | Videostudion: nordisk miljö, och Vera i den (`nordisk-vera`) |
| #994 | Videostudion: media strömmas direkt ur Blob |
| #951 | Radera `services/astrid-gpu-worker` och allt som bara fanns för den |
| #964 | G: lösa moduler i `services/game`-roten till 13 funktionsmappar |
| #981 | OpenClaw som förval, inget AI-anrop utan kandidater, automatisk persona |
| #983 | Admin nivå 2, PR C: spelbord, bolag och material |
| #988 | Videostudion: Orbit i Jakobs bod, entré och utgång, Vera vid olivbordet, `bord-3d-v2` |
| #989 | Panorering av bakgrunden (kapabilitet v49) |
| #990 | Videostudion: export till MP4 i webbläsaren |
| #996 | Dealerbyte i `/skapa` |
| #997 | Klippassning: skalans dödzon 2 % till 2,5 % |
| #998 | Dokument: läge kväll 5 november, arbetsfördelning, miljöregister |
| #999 | Standardbord per filmbank: bordets V3-manifest bär placeringen, Admin förifyller nya miljöer |
| #1000 | Delat bord: tomt fönster binds om till publicerad version vid join |
| #1001 | Videostudion: loggrad per mediesvar, `Content-Length` på HEAD i prov |
| #1002 | Studio-workern: jobbkö i Studios Postgres och worker för Render (echo, snabbläge) |
| #1003 | Den frysta presentationen: komprimerad upplevelse och felkod vid för stort paket |
| #1004 | Videostudion: robotens REDO-sömmar, 20 klipp pekar på `_v2` |
| #1005 | Den frysta presentationen: större gräns med migrering och annonserad kapabilitet |
| #1006 | Astrid tas bort: kamera, transkribering och basdealer, tal per dealer med persona |
| #1007 | Spelkärnan: all slump via `game-rng`, importgräns i CI och `coreSha` i versionen |
| #1008 | Videostudion: robotens VILA-sömmar (omgång 2), 13 klipp till slutfilerna |
| #1009 | Standardbord: Återställ visas bara när något skiljer, förifyllning tar alltid bankens standard |
| #1010 | Infra-natt: Studio-workern i drift (Render, 025, roll) och prestandarapport |
| #1011 | Admin och lobbyn: radering av död kod och namn som följer koden |
| #1014 | Ta bort papperskorgens rester efter Q7: arkivrutter och robotens arkivera/återställ |

## Mergat 7 november

Ledaren samlar underagenternas grenar i samlings-PR:er (Jakobs beslut 7 november); varje PR granskas en gång av mergaren.

| PR | Vad |
| --- | --- |
| #1151 | Samling 1: publicering utan nedladdning, ord och Atlas |
| #1152 | Admin: Röst & tal slumpar en röst ur ElevenLabs-poolen |
| #1153 | Samling 3: kedjan ett klipp i taget, entré och utgång på grön skärm, tal-kropp |
| #1155 | Samling 4: bordsstandard med sju rutor och kontur, dealeroberoende standardbank, Astrids familjer ur koden, 2.5D-scen, Kevins metoder, klippkontrollen korrigerar glid |
| #1157 | Samling 5: Admin steg 3, en klippkarta med tagningar och Godkänn |
| #1158 | Spelvyn: join-felet i klienten efter Samling 4 |
| #1159 | Samling 6: spelets meny Utseende, versionsfärg i Admin, kedjeavvikelser |
| #1160 | Samling 7: en bordsstandard i koden, klippkontroll v3 och omgörning per block |
| #1161, #1162, #1163, #1165 | Jakobs andra agent: talbudget 18/80, klienten spelar tal tidigt, RunPod v2 |
| #1166 | Samling 8: Standard 2-banken (`astrid2`, tio block) |
| #1168 | Samling 9: den manuella videostudion riven, panorama som bakgrund |
| #1169 | Samling 10: Admin = `apps/admin` (`/admin-app/api`), Studio = `apps/studio` (`/studio`) |
| #1170 | Samling 11: skarvlinjen i kompositören, skons ingång förankras |
| #1172 | Samling 12: klippkontroll v4, nyckelbilder i par, placering per bank, gest i omgörning |
| #1173 | Samling 13: trådtak i jobbmotorn, kraschlogg, föräldralösa jobb |

## Öppna PR:er

9 november 14:50Z: **#1252** (Admins Vercel-bygge, talbankens manifestkontroll utan Blob-klienten) om den inte redan är mergad. Läs färsk status före merge.

## Astrid (Jakobs beslut 2026-11-05)

- Astrid är inte längre basdealer. Kamera, mikrofon och transkribering tas bort helt.
- Faktaminne blir individuellt per dealer som har persona (solobordet: personaregistret Paow, Dragan och
  Jakob; delat bord: varje dealer med persona i statusen, även sparad i Admin); övriga dealers får det generiska. Helfilstalet är
  borttaget (det tjänade bara Astrid) och det strömmade stillbildstalet är pausat.
- Render-variablerna `CROUPIER_ASTRID_CAMERA`, `CROUPIER_ASTRID_TRANSLATION_KEY` och
  `CROUPIER_SPEECH_FULLFILE_RESERVE_USD` togs bort ur `croupier-v3` 2026-11-06 (API, efter deploy av #1006);
  previews motor har kvar `CROUPIER_ASTRID_CAMERA`. Jakob återkallar OpenAI-nyckeln. Materialet är
  arkiverat lokalt hos Jakob.
- Borttagnings-PR:en (kamera, transkribering, basdealer, tal per dealer med persona) är mergad (#1006), och #951 har tagit bort GPU-workern.

## Dealers i produktion 7 november

- Vera (Lounge med Takvåningen och Nordisk), Orbit, Arga Clownen och Empa spelar på bord A utan bricka och utan
  skodetalj. `marta` och `paow` är borttagna. Maud (Standard 2) pågår i snabbkedjan `5931c35c-…`.
- Kvitton, klipp och skript per dealer ligger i återställningsmappen `2026-11-07/ny-dealer/<dealer>/` på
  stationära; produktionen läser inget därifrån.

## Väntar på Jakob

- Neon-integrationen i Vercel (16 `CROUPIER_NEON_*`) kopplas bort: Storage → `croupier-production` →
  Connected Projects ([MILJOER](plans/MILJOER.md) steg 8.5). Blob-delen är gjord.
- Veras (Louise) och Mauds väntande tagningar: kör `tal-godkann.mjs` (återställningsmappen 2026-11-07) efter
  deploy av talkedjans automatik, och publicera.
- Jobbmotorns `buildFilter` i Render-panelen ska matcha `services/studio-worker/render.yaml` (apps/admin/lib,
  apps/studio/lib, apps/studio/scene sedan namnbytet); kontrollera i panelen.
- Återställningsmappen `2026-11-07/video-studio-rester/` (den manuella videostudions lokala arbetsyta, 581 MB,
  flyttad ur `apps/video-studio` 7 november) gallras på Jakobs ord.
- Lobbymedias livscykel: gamla lobbybilder arkiveras i dag direkt vid omskapning, så publicerade
  spelbord visar namnet till nästa publicering. Alternativet är att de ligger kvar tills de nya publicerats.
- Ja per resurs i fas 5, tidigast en vecka efter omkopplingen.
- GitHub-miljön `kretslopp-moln` enligt [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#miljökontroll): required reviewer Jakob, admin-bypass av, enda secret `VERCEL_TOKEN`.
- Kling-loopprovet (0,45 USD) körs av Jakob själv; `CROUPIER_AI_MOTION_MODEL` krävs när bakgrundsloopen slås på.
- RunPod: active workers (min) = 0 på endpointen.
- Kvar från #918: `--strict` i hooken, etiketten och ärendet "Kretsloppsrapport", och om `paket` ska få förbehåll i ordlistan.

## Verkligt restarbete

| Område | Kvar och nästa underlag |
| --- | --- |
| Ren produktion | [REN-PRODUKTION](plans/REN-PRODUKTION.md): fas 0–3 klara, fas 4 (UI/UX och ord) pågår, fas 5 (säkerhet och avveckling) är inte påbörjad. Bootstrap-variablerna `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` tas bort ur `croupier-v3` efter första inloggningen. Kvitton i `<återställningsmappen>/<datum>/ren-produktion/`. |
| Motorkärna | [MOTORKARNA](plans/MOTORKARNA.md): #964 mergad; importgränsen i CI, all spelslump via `packages/game-rng` med kvitton per dragning, utfallslogg per runda och `coreSha` i `/__cloud/version` är gjorda ([Fasstatus](plans/MOTORKARNA.md#fasstatus), [RNG](games/RNG.md)). Kvar i fas 0: död kod och lat laddning (#951 är klar). Nio öppna beslut för Jakob. |
| Dealerflöde | Snabbkedjan gör en dealer ur foto (Empa 7 november); importen binder klipp, landningar, vila, givbank, tysta gester, passning, lobbymedia och till/från bord. Kvar: referensbildens korrigering för Standard 2 (`jakob/claude-referensbild-1107`), en riktig skodetalj i rätt perspektiv (Standard 2 har grön sko), dealerbyte vid rundgräns (A8 del 3: kontaktrad och skala ur dealerns egen profil, inte scenen), och att omgörningen kan göra om gesten utan att kedjan stannar på `delvis`. |
| UI/UX | PR 3 (#954), 4a (#959) och 8 (#947, #958) är mergade, liksom Admin nivå 1 (#980). Kvar: 4c (egen biljettnyckel, server och env; se [planen](plans/UI-UX.md#4-pr-ordning)) och Admin nivå 2 PR C (#983); PR B är mergad (#985). Webbens Om oss har kvar egna hårdkodade färger och är mörk även i ljust läge. |
| Ord | Dokumenten (#942), serverns texter (#957) och Admin-UI (#954, #977) är tvättade; kvar är kodens identifierare, bara när modulen ändå rörs. |
| Mappstruktur | Adminroboten och Scoutguiden är borttagna (7 november 2026, scenkontrollen tog över); OpenClaw-admin är en egen ingång. Bolagets livscykelnyckel hör till `packages/operators/contracts/`. `services/game`-roten flyttas till funktionsmappar i #964. Fortsatt funktionsgranskning av Admins `lib`, `components` och `tools` återstår; följ verkliga konsumenter. |
| Kod, release och lås | Ny radering följer granskad plan/revision → låst pending-tombstone → exakt Blob-objekt → återvaliderad deleted-markering. Referensgrinden får inte kringgås. Se [Atlas](../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Spelkärna och tjänstelager | Motorn byggs utan Astrid-gateway och talet resolveras ur `services/game/speech` (#919, #922). Bevara betreglage, serverauktoritet och aktiv outbox/återleverans; övriga lagerflyttar följer [MOTORKARNA](plans/MOTORKARNA.md). |
| Tal | Två vägar i drift: bakade tagningar (ElevenLabs + MuseTalk på tal-kroppen, talköraren lokalt, Godkänn tal i Admin) och rörligt tal via RunPod (Jakobs andra agent, #1161–#1165). Kvar: Veras godkännande, Mauds tal efter importen, och #1164. Se [TALKEDJA](plans/TALKEDJA.md) och [RunPod-underlaget](media/TALKEDJA-RUNPOD.md). |
| Bolagsbindning | Game-012/014 och samtliga skap-/startvägar är ännu inte fullt kravhöjda. [Körplanen](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) bär ordning och beslut; [Partner-API](games/partner-api.md#company-binding) bär kontraktet. Extern partnerwallet saknar real-money-acceptans. |
| Data och media | Den granskade raderingen stoppades kontrollerat den 2 november: 53 objekt raderade och kvitterade, 446 väntar med beständiga spärrar. **Återkör aldrig initialapply**, och kör inte de väntande raderingarna. Nystarten ersätter fortsättningen: gamla `croupier_game` och `croupier-media-private` rörs inte förrän planens fas 5. Den okända Dragan-reservationen och dess 50 referenser bevaras. Se [lagringsguiden](storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt). |
| Materialersättning | Materialbyte, standardpekare, scen- och dealeravveckling är levererade; dealeravvecklingen kräver uttrycklig ersättare för berörda spelbord. Kontrollera aktuell motorrelease före skrivning. |
| OpenClaw/Slack | `files:read` och ominstallation är godkända men inte utförda. Koppling till samtliga spelares namn/utbetalningar är inte verifierad. Privat underlag finns i återställningsmappen (`2026-11-03/.cache/agent-tva-openclaw`, på Jakobs bärbara). **Till Kevin-agenten:** Forge-prislistan i `apps/admin/lib/dealers/dealer-forge-catalog.mjs` behöver uppdateras enligt #931:s PR-text (Runway läst 2026-11-04): `gen4_image_turbo` 2 credits per bild finns som billigare stillbild, `gen4.5` 12/s om Forge ska erbjuda den, `avatar_videos` kostar `max(2, ceil(s/3))` plus `ceil(tecken/50)` vid textmanus i stället för sessionspriset, och `PRICE_CHECKED` blir `'2026-11-04'`. Övriga modeller är oförändrade. |
| Miljöer | Tre miljöer enligt [MILJOER](plans/MILJOER.md) är parkerade; promoteringskedjan ligger bakom policyflaggan `promotionChain` (av). Inga plattformsnycklar läggs som repository secrets ([AGENTS](../AGENTS.md#molnverktyg)). |
| Databasbehörighet | Rollfiler, verifiering och prov finns ([DATABASE-ROLES](operations/DATABASE-ROLES.md)) för `croupier_game`, `croupier_staging` och `scoutgaming_main`. Produktionens tjänster och CI ansluter sedan 2026-11-05 som `scoutgaming_main_app` respektive `scoutgaming_main_readonly`. |
| Säkerhet och repo | GitGuardian-incident 39534753 avfärdades som falsk träff 2026-11-04. Noll öppna incidenter bevisar inte historisk täckning (skanningen stod som `too_large`); läs färsk status före push/merge. [Historikmätning](incidents/2026-10-31-repository-history.md) och [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) är separat beslutsunderlag. |
| Lounge/prototyper | `local-test/bordmall` och `local-test/lounge` finns som worktrees på Jakobs bärbara (`dev/worktrees/scoutgaming/`); loungen har ocommittade ändringar i studiofiler, sparade som diff i räddningen 2026-11-04. Jakob avgör om de och `fable-organisation-1031` ska behållas; merga inte en gammal prototypbranch som hel produkt. |

## Studio-workern

- `services/studio-worker` ([guide](../services/studio-worker/README.md)) kör Jobb ur kön `croupier_studio.studio_jobs` med journal och artefakter under `croupier/jobs/<id>/`, filmbankerna under `croupier/bank/<bank>/` (`paow`, `astrid2`) och materialbanken under `croupier/bank/snabblage-material/`. I drift på Render `scoutgaming-studio-worker` (`srv-dbmgohdbedkc73e2lc90`, Standard med disken `/var/data` 5 GB, autodeploy från `main` via `buildFilter`), rollen `scoutgaming_main_worker`, `RUNWAY_API_KEY`, `STUDIO_WORKER_ADMIN_TOKEN` och `CROUPIER_PUBLIC_ORIGIN` satta. `/studio/snabb` (kort adress `/snabb`) gör en dealer ur foto och/eller beskrivning som en kedja av jobb av typen `snabb` (plan, porträtt, dealer, klippkarta, import) och sedan omgörning per klipp eller block; `tal` köas efter importen och körs av talköraren lokalt. Containern har 2 GiB: snabblägets steg låses till CPU-kvoten (Samling 13) sedan gestens efterarbete tog slut på minnet; en större plan är Jakobs beslut om det återkommer. En jobblista i Admin är en egen PR.

## Uppföljningar

- Registreringsbudgetens kapplöpning: skapade konton räknas först efter skrivningen, så samtidiga anrop
  från ett nät kan nå anropstaket 60 i stället för 20 konton per timme, och e-postvägen
  `/api/auth/register` saknar budget (`services/game/storage/async-player-auth.mjs`, #962).
- Legacy `e.message` läcker i felsvar: `createPresentationApi` i `services/game/presentation/presentation-api.mjs` svarar med `error.message` utanför delat bord.
- Läsrätten i #966 kan i högst 60 s servera ett nyss borttaget klipp eller lager, eller ett pausat
  spelbord; efter Blob-rensning blir svaret 503 i stället för 410 (`withRoomMedia` i
  `services/game/shared-room/shared-room-service.mjs`).
- Den frysta presentationens gräns är 122 880 tecken (motorn annonserar `packageLimit`; Studio-migrering 026
  är applicerad). 413 har koden `studio_presentation_package_too_large` med storlek och gräns, och nya eller
  redigerade bakgrundsupplevelser fryses kompakt
  ([utrullningen](media/PRESENTATION-RUNTIME.md#publicerad-version-och-presentationskuvert)).
- Användarguidens punkt "Dealers i den gemensamma miljön" (`apps/admin/docs/README.md`, rad 462 när #968
  skrevs) byter namn till "Dealers som spelborden får välja".
- Render-rotens omdirigering: `croupier-v3.onrender.com/` svarar 307 till www.scoutgaming.tech/game,
  som leder vidare till `/lobby` (läst 2026-11-05); texten om roten ska säga det
  (`gameEntryRedirect` i `packages/navigation/game-entry.mjs`).
- Snabbkedjan: en stoppad kedja behåller dealer-id:t i 24 timmar; Försök igen kör dealersteget igen utan att
  betala om klara delar. Journalens `kostnad` i `omgor-status.json` visar förra omgörningens rad för ett gestjobb (småfel).
- Studio (`apps/studio`, `/studio`) efter rivningen av den manuella videostudion (7 november): sidan Ny dealer och exportläget för snabblägets skript är kvar. Utkasten under `croupier/skapa/` i Blob (prefixet behåller det gamla namnet) har ingen skrivare längre och gallras med eget mandat. Omdirigeringarna från `/skapa`, `/snabb` och Admins gamla vägar under `/studio` är tillfälliga; när inget anropar dem längre tas de bort.
- Motorkärnan efter RNG-integreringen: presentationsporten och vetot (MOTORKARNA steg 5–6), hashkedjad spellogg för
  nativebordet och rouletten efter Jakobs beslut 1 och CI-krav på kärnversion när `coreSha` ändras ([Fasstatus](plans/MOTORKARNA.md#fasstatus)).
- Fas 0 i [MOTORKARNA](plans/MOTORKARNA.md#det-som-raderas-nu): död kod raderas i en egen PR efter #964.
- CI: studiosviten låg redan på 530–583 s av 600 s på en normal maskin, och CI-maskinerna varierar
  1,5–2 gånger i fart (samma oförändrade prov tar 19 s på en snabb och 39 s på en långsam körning).
  Det gav kvällens röda "Regression (studio)" med `timed-out 602.0s, fail 0, cancelled 57`; #982
  (lobbymediats timers) och Next 16.4.5 orsakade det inte. #995 (två ben) är åtgärden. Förslag: en
  `nproc`/`lscpu`-rad i benens loggar för att se variationen, och varje ben under cirka 400 s.
- Kretsloppets miljökontroll 5 nov kväll: previewlagret `scoutgaming-preview-blob` saknar registrets
  `game/runtime/assets/cardback.png` och `game/runtime/audio/ambience.mp3`, och `CROUPIER_PREVIEW_DATABASE_URL`
  saknas i `.env.local`, så previewns migreringsledger hoppas över. Åtgärd: kopiera de två objekten till
  previewlagret och lägg variabeln i `.env.local` på båda datorerna (`node tools/check-environments.mjs`).
- #913, när kedjan slås på: isolation mot preview räknar mains hotfix-commits som dev-historik; `push-github-work` skapar kedjebranch via SHA, vilket pre-push vägrar.
- v45: gest utan språk under Övriga filer, kvittot tagning→gest på två rader, förladdning av alla gester, intaget kontrollerar inte talfack. `native_material_source_fit_mismatch` är död kod.
- #941 lämnade: kontraktstexten i `packages/presentation/contracts/engine-signals.json` (`rehearsal.rule`, `select.speakRule`) har kvar mönstret `^[a-z]{2,40}$`.
- Lobbymedia: biblioteket kan nå taket 128, materialborttagningen räknar inte `dealers[].lobby`, skapningen låser klippkartan i upp till cirka 110 s, och Admin-rutten kontrollerar inte måtten.
- `CROUPIER_CLOUD_LAYOUT` ska tas bort i Render-panelen (`croupier-v3`, enligt registret även `scoutgaming-preview-engine`) nu när #941 är deployad; därefter tas posten under `panelRemovals` och raden i panelborttagningstabellen bort. `CROUPIER_VERCEL_FRONTEND_ORIGIN` har levande läsare och kräver eget beslut (#941).
- `tools/blob-mirror.mjs` efter #944:s granskning: kvittot byggs bara av körningens klara rader (misslyckade eller nykolliderande objekt kan tappas), ingen override för `receipt_would_shrink` vid ändrat lager, kapplöpning mellan käll- och skrivfel i `download`, "upp till fyra gånger" betyder fyra försök totalt, dubblerad omförsökslogik, Render-omdirigering försöks om i cirka 14 s och `mkdir` per objekt.
- `check-test-locks` läser bara hooken som svitregister; prov som bara körs via `package.json` skannas inte.
- #934 lämnade: `room-game-publication.mjs` (Publicera utan nyinfångning) nekar fortfarande med 422 efter en ommätt passning; **Publicera spelbordet** fångar om och fungerar.

## Aktiva gränser

- VIDEO var ett eget uppdrag: videostudion på `/skapa` mergades i #971 och den manuella delen revs 7 november; kvar är Studio (`apps/studio` på `/studio`; `/skapa` leder dit) med Ny dealer (`/studio/snabb`), snabblägets bibliotek och exportläget. Tal: bakade tagningar via talköraren (GPU lokalt) och rörligt tal via RunPod; ändrade talmedier kräver Jakobs godkännande i Admin.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native- och partneradaptrar har aktiva konsumenter (Admins Provspel raderades 7 nov 2026). `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Kretsloppet står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
