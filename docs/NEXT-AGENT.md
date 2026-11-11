# Nästa agent

Aktuellt restarbete, uppdaterat 11 november 2026 (förmiddag); avsnitten "Läget 9 november (natt)", "Läget 8 november" och "Läget 7 november" och de daterade listerna nedan är bakgrund.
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

## Talet: läget 11 november

Talets ledare är sessionen `scoutgaming-c0`; uppdrag B leds av `scoutgaming-3b`. Före merge, bankbygge, motordeploy och prov vid ett bord säger de till varandra. Före varje merge kontrolleras att inget betalt studiojobb kör (läs `croupier_studio.studio_jobs`; `merge-train.mjs` gör det själv), eftersom varje merge till `main` startar om studio-workern. Hur en dealer får tal och var varje sak bestäms står i [Tal: så får en dealer tal, och en källa per sak](media/TAL-KALLOR.md), hur det fungerar och felsöks i [Rörligt tal](media/RORLIGT-TAL-FELSOKNING.md). `node tools/tal-status.mjs` ger läget.

**Jakobs besked 11 november 09:15Z:** inga fler dealers kopplas in nu; Maud, Vera och Blankurius räcker. Kör inte Sätt upp tal för en ny dealer och publicera inte Blankurius utan hans ord. Beviset att Maud talar medan hon delar ut räcker för att talet ska räknas som klart. Talet får aldrig klippas; hellre skjutas upp. **Undantag samma dag (~13Z):** Pamela ur labbrepot `super-feature-sg/dealer` sattes upp som Dealer V2.0 på Jakobs ord ("sätt bara upp allt"), med talet Av (nedan).

**Läget:**
- Maud (`bo8xu23swg5cmr`), Vera (`1pt07624s5iqfg`) och Blankurius (`aitw3igocyrcf4`) har rörligt tal i Sparläge med GPU-platsen i dealerns rad. Talbudget: Maud och Vera 60 USD, Blankurius 13,20 USD (förvalet; 0,35 använt).
- **Pamela (`pamela-v2`, Dealer V2.0):** tio viloklipp (labbets 1764×1174/30 bryggade till 1080×1920/24, skon maskad), rösten Lily, persona och körregler (OpenClaw styr blickar och leenden), talbank på bara vilan (#1323, `{"omfang":"allt","klipp":"vila"}`), GPU-plats `52zzvr5p1nbi6h` (plats 4 av 4 – ägarens tak är nått), 11 repliker, **rörligt tal Av** (Jakob: bara text i chatten). 37 givklipp i Standard 2-format (block 01 via API, 02–10 via Runway MCP på webbkontot med en nyckelbild per block; frisyren skiftar mellan några block), landningar och skoövergångar importerade; täckningen full. Eget rum i Admin: sex bakgrunder (Saloonen, Entréhallen, Sällskapsrummet, Trädgården, Venedig, Dimskogen), bordet Smaragd (bord A:s mått) och scenutkastet `pamela-saloonen`. **Inget publicerat**: Sätt vid bord och publicering väntar på Jakobs ja. Underlag och journaler: `scoutgaming-recovery\2026-11-11\pamela-v2\`.
- Motorn `croupier-v3` kör `3216f874c` (11 november ~11:35Z). Workerreleasen är `8b1386c2…`, image `…f4008bbf811d` ([IMAGES](operations/IMAGES.md)).
- Runway har två kassor: webbkontot (MCP, ~4 690 credits kvar) och utvecklar-API:t (`RUNWAY_API_KEY`, Studio /snabb och workern) med 48 credits. Ny dealer i Studio faller tills API-kassan fylls på.
- `node tools/tal-status.mjs`: 32 OK och 1 AVVIKER (Arga Clownens röst finns inte hos ElevenLabs) för de gamla; Pamela 9 OK och AVVIKER "Av", som är avsiktligt.
- Sätt upp tal är klickat via API för Pamela (avgränsat till vilan); Ta bort GPU-plats har aldrig körts i produktionen.
- RunPod pensionerar REST v1 (`rest.runpod.io/v1`) 15 november 2026. Motorn kör v2 som förval, och v1 är bara en reserv bakom `CROUPIER_MOVING_SPEECH_RUNPOD_API=v1`, som inte är satt på `croupier-v3` (kontrollerat 11 november). Jobben `talplats`, `talbank` och `repliker` använder v2. `tal-status`, `saldo` och `env-ping` läser RunPod med GraphQL, som pensioneras tidigt 2027.

**Kvar för talet, i ordning (inget är lovat Jakob):**
1. Öppningsrepliken hos Blankurius spelas inte: klienten avbryter den 1,2 s efter givens start. **Belagt läsande 11 november:** i hennes publicerade bord är alla tio repliker tysta gester (`nativeRoomSpeechDurations` ger `goodluck` 0 ms; Maud 3375, Vera 3459), medan Admins projekt har hennes nya `goodluck` på 3250 ms. En publicering av Blankurius (Jakobs ord) ger alltså given luft; grenen `jakob/claude-oppning-forbuffring-1111` (head `f16464b9e`, ogranskad, kräver motordeploy) släpps om publiceringen räcker.
2. En väg för alla dealers, utan arvet: den fristående mallen är byggd i #1319 (`services/moving-gpu-worker/endpoint.json`; väntar på CI, där workerbygget fallit sex gånger på `snapshot.ubuntu.com`); kvar: Maud och Vera bara i raden (variabeln `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` tom); bokföring för Blankurius plats; städning av driftradens fack (taket åtta olika dealers); beslut om `7rc53e1qr8cefa` (Jakobs; `xdtgzndix4mcyb` får aldrig röras).
3. Workerns image-utrullning som ett repokommando som också skriver `releaseSha256` i `docs/operations/images.json`.
4. Ett riktigt klick på Sätt upp tal och Ta bort GPU-plats i produktionen (Jakobs ord).
5. Ett register i Admin över dealerns inspelade repliker med uppspelning och nedladdning, och ett skript för lokal kopia (Jakobs önskan).
6. Omläsningen efter ett kommando tar 1–2 s, eftersom behörighetskontrollen körs två gånger.
7. v1-reserven i motorn tas bort efter 15 november.
8. En film med ljud som bevis kräver att talströmmens PCM muxas in; provets inspelning saknar ljud.

Ur de raderade planerna TALKEDJA och RORLIGT-TAL-ADMIN, prövade mot koden 11 november och inte prioriterade:
- Felisolering mellan dealers: en GPU-session åt gången i hela miljön (inget lås per dealer), och ett oväntat fel i bankkontrollen stänger rörligt tal för alla dealers till omstart (`bank_verification_error`).
- Rester i talkoden: stillbildstalet (`services/game/speech/generated/`, utan endpoint), env-vägen för talbanker (`CROUPIER_MOVING_SPEECH_BANK_RECORDS`, `{}` i produktionen), Emils image-regel i `moving-speech-transport.mjs` och förvalet `dragge` i `moving-transport.mjs`. Följ konsumenterna före radering.
- Ett talklipp med valfri text (välj klipp, text och språk, granska, spara i ett talfack) finns inte; Bygg tal gör bara de fasta replikerna.
- Talet i en egen tjänst utanför `croupier-v3` (riktning 30 oktober) är inte påbörjat.

Givfilmen som ibland inte spelas i datorläge (`shared_room_film_failed`) ägs av uppdrag B.

**Fällor (farligast att röra; se också [så hålls talet stabilt](media/RORLIGT-TAL-FELSOKNING.md#så-hålls-talet-stabilt)):**
- Journalen och sändningen (`postgres-speech-journal.mjs`, `moving-speech-session.mjs`): en GPU-session gäller hela miljön, och en hängande session stoppar allas tal tills motorn startas om.
- Radera eller ändra aldrig en endpoint medan en worker kör eller en session är öppen.
- Veras profil heter `vera` i variabeln och `vera-v1` i raden; ett namnbyte kräver Av och sedan På.
- Rulla aldrig motorn bakåt förbi `71f374bd4` (Blankurius har talfacket `nofunds`) eller `0bd73fa1b` (raderna bär `movingEndpoint`).

Mindre följder från granskningarna av talets PR:er 9–11 november (#1257, #1258, #1269, #1285, #1288) är inte prövade mot koden sedan; listan står i `git show 32de6c13f:docs/NEXT-AGENT.md`.

## Uppdrag B (bolag, scen, bord, spelets gränssnitt): läget 11 november 04:50Z

Skrivet av ledaren för uppdrag B (`scoutgaming-ce`). Plan: `docs/plans/BOLAG-SCEN-UI.md`. Handoff, kartläggning och bilder: återställningsmappen `2026-11-11\uppdrag-b\`.

**Mergat i natt:** #1293 (Ta bort som fungerar: Admins städkörning `POST /admin-app/api/layer-assets/cleanup`, listan *Väntar på att raderas*, dödläget kring bordens uppmätta plats löst, tillåtna val tas bort med ompublicering, arkiverade spelbord visas), #1298 (radering del 2: pausat spelbord sägs som krav, arkiverat material tas bort utan ompublicering, *Ta bort allt* tar dealermaterial, en borttagen dealers profil och lobbymedia följer med), #1302 (bolagets tilldelning bär listor över dealers, bakgrunder och bord; sidan *Får använda* ersätter *Dealers och scener*; Spara och publicera lägger bara listorna ovanpå den frysta publiceringen) och #1305 (K1, spelets konsol vid delat bord: knappar visas bara när de gör något och har fasta platser, en rad på dator, tre rader på stående telefon, frostat glas med scenen i fönstrets underkant, insatsringarna närmare spelaren på stående telefon). Main `76acbcd9d`. Inget av det krävde motordeploy.

**Mergat efter 04:50Z (rader från ledaren för uppdrag B):**
- Radering del 3 (#1309, 11 november 06:34Z): en lång Ta bort-dialog rullar inne i dialogen; Admins städkörning letar referenser utan skrivlås och fäller inte längre en samtidig Ta bort, kontroll eller inloggning; efter ett fel går nästa kort att ta bort utan att läsa om sidan. Inte provat i produktionen mot Neon. Följd: städkörningens sökning ser databasen som den var när sökningen började, så en talsession som startar under de sekunderna syns inte (godtaget av talsessionen 06:10Z); Ta bort på ett klipp svarar fortfarande fel om filen inte kan raderas efter att borttagningen sparats.
- Våg 3A (#1311, 11 november 07:48Z): spelbordets kort i Admin och Partnerportalen har bakgrund, bord, nivå och språk och en knapp; ett val som inte går säger varför; publiceringen går i två steg genom de smala vägar som fanns (nivå och språk, sedan spelbordets materialval) och den frysta presentationen står kvar. Två oberoende granskningar. Inte provat: en riktig publicering från kortet i produktionen. Följder: Partnerportalens breda publicering slår ihop bolagets eget material (inget extra går ut i dag); en dealer som scenen inte längre erbjuder pekas inte ut på kortet; länken Provspela finns inte på kortet; kortet bara på svenska.

- K2 (#1312, 11 november 09:32Z): vid delat bord ritas en stillbildsbakgrund förstorad 1,3, suddad och 10 % mörkare (`SCENE_STANDARD.backdrop`); utan canvasfilter (Safari) förstorad men skarp, på Jakobs ord. Dealer, bord, kort och rutor på samma pixlar. Provad i produktionen 09:37Z i 390 × 844 och 1440 × 900. Inte provat: riktig iPhone. Undantag: panoreringsprovet i webbläsaren körs inte i CI (`panSkipInCi` i `test/rooms/shared-room-layout-browser.mjs`; föll tre gånger i CI:s Chrome utan grafikkort, går igenom lokalt); följd att återskapa felet och ta bort undantaget. Övriga följder: en rörelseeffekt i en bakgrund ritas skarp ovanpå den suddade bilden (misstänkt); inramningen är ett värde för alla bakgrunder. Ingen motordeploy behövs.

Från 11 november 09:41Z leds uppdrag B av Claude-sessionen `scoutgaming-3b` (efter `scoutgaming-ce`).

**Admin och Partnerportalen, 11 november eftermiddag (Jakob: "fruktansvärt fult", "smartare, mer interaktivt och ballare"; mergat av `scoutgaming-3b`, provat i produktionen bara läsande):**
- #1321: ny inloggning för Partnerportalen, Admin och Välj lösenord; Partnerportalens Dealers visar dealern i bild (lobbybilden, bara när ett öppet spelbord erbjuder dealern); sidopanelen hela vägen; telefonens kontoblock nederst; bolaget ser datum i stället för "publicering N".
- #1324: spelbordskortets "1 ändring väntar på publicering" jämför bakgrunds- och bordsvalen utan ordning (`apps/admin/lib/rooms/room-release.mjs`); Kalles fem kort visar nu Publicerat. Emils (Skogen 2 som val, Kevin · Palma bakgrund på, klipp för Arga Clownen och Vera) och Jakobsspels (Blankurius svenska talklipp) väntande ändringar är verkliga och publiceras bara på Jakobs ja. Följd: Översiktens Väntar räknar bara spelbord som aldrig publicerats.
- #1325: Partnerportalens översikt med trendlinjer, 7/30 dagar och dagspanel i diagrammet; spelbordslistan som bildkort; dealerkorten i båda nivåerna spelar vilo-loopen när muspekaren vilar (`components/portal/dealer-media.tsx`; bara med mus, aldrig vid minskad rörelse).
- #1326: ⌘K-palett i skalet för båda nivåerna (`cmdk`, bara navigering, Partnerportalen ser bara sitt bolag), paketet `motion` i apps/admin, Admins startsida som lägesbild (tre genvägar, alla spelbord som bildkort per bolag), kvitton med `sonner`.
- #1327: död CSS bort (`app/globals.css` 57 → 25 kB, `tool-css/admin.css` 75 → 27 kB; källsökning och CSS-täckning på 142 sidor), gamla kitets dialoger (Ta bort, Ersätt, AI-bakgrund och loop, Spara och publicera) i portalens utseende (`components/portal/form.tsx`). Kvar av kitet: `Button` och dialogen för talets kort (`dealer-tal.tsx`, talsessionens); verktygsytan och resten av `tool-css` bär klippkartan, Bordets plats, `dealer-slot-panel`, `table-card-controls`, Tal och Röst.
- Nästa för Admin: bakgrund och bord väljs bara på spelbordskortet, menyn efter uppgifter med Scener borta (Jakobs ja krävs, hör ihop med våg 4–5), en sida Rensa för papperskorg och arkiv, Översiktens Väntar som räknar det korten visar.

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
- Jobbmotorns `buildFilter` i Render-panelen ska matcha `services/studio-worker/render.yaml` (apps/admin/lib,
  apps/studio/lib, apps/studio/scene sedan namnbytet); kontrollera i panelen.
- Återställningsmappen `2026-11-07/video-studio-rester/` (den manuella videostudions lokala arbetsyta, 581 MB,
  flyttad ur `apps/video-studio` 7 november) gallras på Jakobs ord.
- Lobbymedias livscykel: gamla lobbybilder arkiveras i dag direkt vid omskapning, så publicerade
  spelbord visar namnet till nästa publicering. Alternativet är att de ligger kvar tills de nya publicerats.
- Ja per resurs i fas 5, tidigast en vecka efter omkopplingen.
- GitHub-miljön `kretslopp-moln` enligt [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#miljökontroll): required reviewer Jakob, admin-bypass av, enda secret `VERCEL_TOKEN`.
- Kling-loopprovet (0,45 USD) körs av Jakob själv; `CROUPIER_AI_MOTION_MODEL` krävs när bakgrundsloopen slås på.
- Satsningsrutorna ligger för tätt på det breda bordet i liggande format. Utspridningen är fältet
  `desktop.autoScale.adjust.spread` på scenens bordsrad i Admin (saknas i dag, alltså 1; cirka 2,3 ger 60–70 % av
  bordsbredden, men korten glider då ut ur bordets tryck). Bilder: `scoutgaming-recovery/2026-11-10/satsningsrutor/`.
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
| Tal | Inspelade repliker och rörligt tal byggs med Sätt upp tal eller Bygg tal i Admin. Läget och det som återstår: [Talet: läget 11 november](#talet-läget-11-november) ovan och [TAL-KALLOR](media/TAL-KALLOR.md). |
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

- VIDEO var ett eget uppdrag: videostudion på `/skapa` mergades i #971 och den manuella delen revs 7 november; kvar är Studio (`apps/studio` på `/studio`; `/skapa` leder dit) med Ny dealer (`/studio/snabb`), snabblägets bibliotek och exportläget. Tal: se [Talet: läget 11 november](#talet-läget-11-november); bakade tagningar godkänns automatiskt.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native- och partneradaptrar har aktiva konsumenter (Admins Provspel raderades 7 nov 2026). `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Kretsloppet står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
