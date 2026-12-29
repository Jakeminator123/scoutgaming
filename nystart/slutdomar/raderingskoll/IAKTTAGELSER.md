# Iakttagelser ur raderingskontrollen

Skrivna av agenterna som öppnade filerna i [omgångarna](../omgangar.json). De är inte krav och ändrar ingen dom; kraven står i [KRAV.md](../KRAV.md). De läses av den som bygger platsen de nämner.

## admin-app

- test/operators/public-lobby.mjs (IN, bind_om) pekar next/link och next/image mot apps/admin/client/runtime/navigation.tsx och image.ts på rad 229 och 286. Båda filerna har domen RADERA, så aliasen måste bytas när provet tas in.
- Regeln att en spelare med pågående runda inte kan stängas prövas i packages/storage/server/player-administration.mjs:29-30 bara mot solobordet (blackjack_tables). För det delade bordet bärs den av triggern i ops/neon-game/008-shared-wallet.sql:34-36 (IN, skriv_om). Den nya databasfunktionen för att stänga en spelare måste behålla den spärren.
- apps/admin/client/build.mjs sätter noindex på den publika lobbyn. Målbilden säger inget om sökmotorer får visa lobbyn; jag hittade noindex bland IN-filerna bara för Admin och Partnerportalen. Det är ett val för lobbysidan i etapp 5, inget skäl att bära filen.

## admin-komponenter-ovrigt-1

- Bekräftelsedialogen i apps/admin/components/portal/form.tsx (IN) ska låsas under en åtgärd och börja på det säkra valet. Dess egna prov, apps/admin/test/admin/portal-form.test.mjs och portal-form-browser.test.mjs, har båda domen RADERA och ligger i området admin-prov. Provet i min omgång gällde den gamla kopian. Ett IN-prov täcker låset på en sida (admin-arkiv-konto.test.mjs:83-87), men jag hittade inget för fokus på det säkra valet. Överväg en rad i skyddsnat.md.
- Regeln att ett okänt svar vid publicering aldrig får heta misslyckat står inte i U2 eller U3 i skyddsnat.md. Den bärs av IN-filen apps/admin/components/table-card-flow.mjs:43 och 120, som ska skrivas om. Kravet bör följa med som text, så att det inte tappas då.
- Vid läsningen öppnade jag alla kodfiler, men de längre proven om klippkarta, klippintag, import och roulette (admin-client, clip-layout, clip-intake, dealer-import, roulette-clip-map) läste jag helt eller delvis bara genom provnamnen. Alla gäller film eller roulette, som utgår.

## admin-komponenter-ovrigt-2

- Raderingen håller för alla 56 filer. De längsta kodfilerna, proven och stilmallarna är skummade (början, provnamn och delar), inte lästa rad för rad.
- Studions sparregel står bara i slutdomen, inte i målbilden: vid 409 behålls användarens utkast, och det skrivs aldrig över tyst. B3 i skyddsnat.md säger bara en vinnare och en konflikt. Bolagets sida har regeln i IN-filen apps/admin/components/table-card-flow.mjs:36. Skriv gärna in den för studions steg 4.
- Bolaget kan i dag göra en tidigare publicering till ett nytt utkast (apps/admin/components/partner-appearance.tsx; skrivvägen finns i packages/operators/server/operator-store.mjs:949-951, som är IN och facit). Jag hittade inget om detta i MALBILD.md, datamodell.md eller skyddsnat.md. Avgör om det ska finnas för spelversioner.

## admin-komponenter-rot

- Kravet om scenutkastet är redan bestämt men inte infört. Motläsaren bad om det i slutdomar/kontroll-admin-komponenter-rot.json (scene-draft.tsx), och slutdomar/admin-komponenter-ovrigt.json hänvisar till B3. B3 i skyddsnat.md:93 säger inget om att utkastet ska finnas kvar.
- Målbilden säger inte hur spel som redan ligger ute får en ny scenversion. I dag når en ändrad dealer alla öppna spelbord i en handling, bolag för bolag (dealer-release.mjs:164-221). Studions steg 5 beskriver bara ett nytt spel. Jag dömde det inte som förlust, eftersom flödet bygger på paketkedjan, men ledaren bör avgöra vem som byter version.
- Manuell påfyllning av saldo finns i dag bara genom bolagens API-nycklar (integration-tools.tsx:104-128) och försvinner med dem. Den automatiska påfyllningen finns kvar som refill_minor i datamodell.md:85.

## admin-lib-dealers-rum

- services/studio-worker/kinds/snabblage.mjs:95-96 (IN, skriv_om) kräver i sin startkontroll att apps/admin/lib/dealers/dealer-filmed-profile.mjs och apps/admin/lib/mp4-media-timing.mjs finns. Båda raderas, så listan REPO_FILES ska bort när filen skrivs om.
- apps/admin/lib/studio-native-runtime.mjs:113 (IN, skriv_om) har kvar delen för taldrift, som bara finns för rorligt-tal.mjs. Den ska inte följa med.
- Raderingen av studio-material-versions.mjs vilar på att studions uppladdning av bilder använder packages/shared/image-signature.mjs (IN), som avkodar bilden och begränsar måtten. MALBILD.md nämner inte den kontrollen i steg 1 i studion, så skriv gärna in den där.

## admin-lib-rot

- Kravet om EXIF och GPS är redan påpekat i nystart/slutdomar/kontroll-studio-tal.json rad 156 (samma skydd i apps/studio/lib/snabb/photo.ts). Det står fortfarande inte i MALBILD.md eller malbild/. Ett krav räcker för båda filerna.
- Utlämningen av privata filer som följer med (packages/studio-registry/server/blob-reader.mjs rad 100 och 351) sätter nosniff men ingen CSP, och private-media-contract.mjs rad 4 tillåter svg. Därför bärs sandbox-regeln inte av någon IN-fil. Risken är liten så länge bara Scouts personal laddar upp.
- studio-composition.mjs och upload-native-video.mjs är webbläsarens halva av den signerade uppladdningen. Serverns kvitto är redan flaggat på layer-upload-service.mjs i kontroll-admin-lib-rot.json. Jag räknar det inte en gång till här, men kravet behöver skrivas in för grund/filer.

## admin-prov-1

- De tre fynden gäller tillgänglighet och dialoger, inte pengar, behörighet eller bolagsgränser. Koden de skyddar är IN; det som försvinner är provet. En enda ny rad i skyddsnat.md om dialoger, fokus och kontrast räcker för alla tre.
- apps/admin/components/admin/lib/deletion.mjs är IN (skriv_om) men inget prov med domen IN laddar den. Dess eget prov, apps/admin/components/admin/lib/deletion.test.mjs, är RADERA och ligger utanför den här omgången. Kravet att radering kräver serverns kvitto bör därför skrivas ut i provet för U7.
- Domen håller för apps/admin/test/admin/scene-edit.test.mjs och table-publish.test.mjs, men två krav står bara delvis i målbilden. Vid en krock behålls det egna utkastet av en scen (scene-edit.test.mjs:163-200). Ett okänt utfall vid publicering sägs ärligt (table-publish.test.mjs:125). Skriv in dem när proven av scenutkast och publicering görs.

## admin-prov-2

- Båda fynden är samma lucka: en raderad person kan komma tillbaka genom en sen uppladdning eller ett sent jobb. packages/studio-registry/server/repository.mjs:379-389 stoppar det i dag. Filen är IN, men bara rad 60-107 bärs över. Målbilden kräver full radering men nämner inte de två fallen.
- Uppladdningens eget krav saknar bärare: ett signerat tillstånd bundet till aktör och sökväg, som prövas igen före registrering. Motläsaren skrev det i kontroll-admin-lib-rot.json om layer-upload-service.mjs, men det står inte i MALBILD.md eller skyddsnat.md. I omgången syns det i dealer-video-registration.test.mjs:45.
- Två krav på lobbyns läsning finns bara i skälet i slutdomar/admin-prov.json, inte i skyddsnat.md: sessionen prövas före varje läsning, och antalet databasfrågor växer inte med antalet bolag (design-preview-catalog-read.test.mjs:136 och :61). För in dem under O4 innan nystart/ raderas i etapp 8.

## admin-prov-3

- Uppladdningen saknar bärare i målbilden: skyddsnat.md U8 gäller bara utlämning av fil, och alla dagens uppladdningsfiler i apps/admin/lib har domen RADERA. Kravet nämns i slutdomar/admin-prov.json, prov-media.json och kontroll-admin-lib-rot.json men inte i MALBILD.md, datamodell.md eller skyddsnat.md.
- Spärren i services/studio-worker/lib/queue.mjs skyddar bara jobbets egen rad. Dealerworkern ska själv skriva dockor och bakade rörelser, så de skrivningarna behöver samma spärr. Samma krav finns i apps/admin/test/jobs/tal-route.test.mjs:281; den filen står som att raderingen håller, med hänvisning till talplats-route.
- De långa proven (till exempel presentation-runtime-readiness med 2 145 rader och operator-package-api med 1 018) är dömda efter alla provnamn och utvalda delar, inte rad för rad. Inga prov är körda.

## drift-rot

- Raderingen håller för alla 12 filer. ambience.mp3 är dömd efter sökväg och läsare, inte öppnad.
- Driftregistret nystart/drift.md finns inte än. Id:n för Director och Gateway (OpenClaw) och för Renders workspace står inte i nystart/ men i tools/render-services.json:2, 7 och 8, som har domen IN. De bör skrivas in i registret i stommens PR.
- ops/cloud/gateway.mjs:6 (IN) importerar ops/cloud/lab-session-check.mjs, som raderas. Slutdomen för drift-rot säger redan att importen ska klippas när gatewayen binds om.

## openclaw

- Alla 32 raderingar håller. Filerna gäller bara OpenClaw Gateway, Director, AI-tal, klippval och labbets webbsida. De flesta prov har jag bedömt efter provnamn, importer och lästa delar, inte rad för rad.
- Den enda koden utanför området med domen IN som proven importerar är packages/presentation/contracts/dealer-identity.mjs, och där används bara isActiveDealerId. gateway-rpc.test.mjs nämner också services/game/package.json. Inget krav i skyddsnat.md hänger på de här proven.
- tools/environments.json:21-22 (IN, skriv_om) pekar på croupier-lab-director och croupier-lab-openclaw, med bland annat Gatewayns Dockerfile. Raderna ska bort när tjänsterna är stängda på Render, precis som raderna 7-8 i tools/render-services.json.

## paket-ovrigt

- packages/studio-registry/server/studio-jobs-contract.mjs (IN, skriv om) importerar packages/studio-registry/server/snabb-omgor.mjs på rad 13. Importen gäller bara omgjord dealerfilm och måste klippas när filen tas in.
- De två typsnitten och tre OFL-licenserna i omgången är byte för byte samma som i casinos studion/sidor/app/visningen/fonts (jämfört med git hash-object). Licenserna måste följa med när typsnitten hämtas därifrån; kravet står i nystart/malbild/skyddsnat.md:266 men har inget prov i dag.
- packages/director/companion-personas.mjs innehåller förnamn med skämtsamma beskrivningar i ett publikt repo. Raderingen tar bort den från main, men den finns kvar i historiken.

## presentation-1

- Tappad grafik mitt i spelet hanteras i dag i packages/presentation/compositor/compositor.js:392-393. Nya kravet står i nystart/malbild/telefonprov.md (startar inte, tappas eller går för långsamt), men nystart/MALBILD.md:269 nämner bara att 3D inte startar. Lägg gärna till ordet tappas där.
- Regeln att klienten bara visar serverns redan gjorda val och aldrig väljer om efter omladdning finns i packages/presentation/contracts/native-room-filmed-choices.mjs:7-8. Närmaste nya regel är nystart/malbild/studio-kontrakt.md:87 (servern skickar handlingens id). Den räcker så länge varje handling har ett klipp. Får en handling flera varianter bör det skrivas ut vem som väljer.
- Ingen fil med domen IN importerar någon av de 72 filerna, enligt nystart/inventering/importer.json. 32 av dem är rena typfiler (.d.mts). De stora filerna compositor.js, project.seed.json och de två filmbankerna är lästa i delar, inte rad för rad.

## presentation-2

- Kravet ur idle-rotation.mjs gäller 3D-dealern också. Games har 14 vilslingor i A1, 3 i A1.2 och två övergångar (games-delta.md:35). MALBILD.md:264 räknar inte in vägen från A1.2 till A1 i lead_ms. Målbilden säger inte heller hur nästa slinga väljs.
- Casino har redan ett urval av vilslingor i TypeScript (casino: dockan/kropp/vilval.ts, läst på 27cce132d) som inte upprepar samma slinga. Det är en bättre källa än den gamla filen, men målbilden nämner det inte. I vilval.ts såg jag ingen regel om lugna slingor under spelarens beslut.
- De övriga 70 filerna gäller film, tal, AI-dealer, roulette, 2D-scenen eller frysta paket. Jag hittade inga regler om pengar, behörighet eller bolagsgränser som saknas bland IN-filerna eller i målbilden. De långa talspelarna är skummade, inte lästa rad för rad.

## prov-media-1

- Kort 8 och uppåt saknar svar i målbilden. MALBILD.md:262-264 räknar bara kort 1 till 7. I games är antalet fast sju (spel/blackjack/kortlagen.ts:35), och casinos prov räknar ett åttonde kort som en händelse som inte finns (dockan/tester/ordnare.test.ts:189). Reglerna tillåter fler kort.
- Köptaken finns som rader i datamodell.md:120, men ingen text säger att de ska hålla när två köp godkänns samtidigt. Games budget.py räknar ur lokala filer. Andra omgångar har dömt köptaket som täckt utan att ta upp samtidighet.
- Mitt fel: scratchmappen delas med andra agenter. Min första körning skrev över a.txt, b.txt, c.txt, d.txt och e.txt, som redan fanns där. Innehållet går inte att återskapa. a.txt och b.txt flyttade jag sedan till undermappen prov-media-1; c, d och e ligger kvar med mitt skräp. in.txt skrev jag också över, men den är återskapad ur domar.json. Inget i repot berördes utom min leveransfil.

## prov-media-2

- Kontrastkravet har nu hittats i två omgångar (lobbyn här, bolagets meny i admin-prov-1). Inventeringen skrev det som krav (nystart/inventering/prov-media.json:812), men det kom aldrig med i MALBILD.md eller skyddsnat.md. En gemensam rad räcker.
- Proven av talets betalda jobb (postgres-speech-journal.mjs, moving-speech-session.mjs) skyddar ett anrop per nyckel, inget omförsök vid tappat svar och dagstak. Samma krav på köp står i datamodell.md:119-120 och MALBILD.md:437, så raderingen håller. De två filerna är bra facit när proven av grund/jobb skrivs.
- Inga prov är körda. Jag läste provnamn, importer och kommentarer i alla 72 filer, men hela provkroppen bara där ett krav kunde finnas. De stora talfilerna är alltså inte lästa rad för rad.

## prov-ovrigt

- Ingen fil i omgången behöver bäras över. De två som inte håller kan raderas när kravet är inskrivet i målbilden.
- Kravet om mellanliggande commits rör ansikten: repot är publikt, så en docka eller bild som råkar committas och sedan tas bort i samma PR ligger kvar i historiken. Koden tools/check-repo-limits.mjs är IN, men flyttlistan (nystart/flyttlista/smaomraden.json) beskriver bara kontroll av hela repot.
- De långa proven av chatt, tal, film, gamla CI och Atlas är lästa genom provnamn, importer och valda delar, inte rad för rad. Inga prov har körts.

## regler-dokument

- En GPU-plats på ett annat konto och de sju mallarna finns annars bara i docs/operations/images.json, som också har domen RADERA. Den filen ingår inte i någon omgång, bara i motläsningen kontroll-regler-dokument.json.
- MALBILD.md:358 säger att GPU-platserna och imagen raderas i etapp 7, men nämner inte RunPod-mallar. Tre mallar och två platser ligger på ett annat konto och använder samma image. MALBILD.md:362 säger att andras saker inte räknas upp i det publika repot, så ledaren behöver välja hur de märks.
- docs/media/PRESENTATION-RUNTIME.md är inte läst rad för rad. Avsnitten om delat bord, spelinställningar, lobby och lagring är lästa. Avsnitten om film och tal är bedömda efter rubriker och ordsökning.

## spelklient-webb

- Alla 75 raderingar håller. De 5 mediefilerna är dömda efter sökväg och grupp. De största filerna (local-presentation.mjs, table-music.mjs, local-film-player.mjs, dealer-hand-tracks.js och roulettens scene.mjs, wheel.mjs och style.css) är lästa i utdrag, inte rad för rad.
- Målbilden säger inget om spelljud. Bara solobordet har ljud för marker och vinst i dag (services/game/public/table-audio.mjs, app.mjs:244). Det delade bordet har inga, så inget går förlorat där. Vill Jakob ha ljud är det ett nytt krav.
- Vid tomt delat bord går den filmade dealern ut efter 30 sekunder och kommer tillbaka när en spelare sätter sig (services/game/public/shared-room-scene-transitions.mjs:6). Rörelsestandardens nivåer i MALBILD.md nämner ingen sådan handling. Jag räknar det som film, inte som ett krav.

## spelmotor

- Alla 33 raderingar håller. 23 filer gäller tal och läppsynk, 2 gäller filmval, 3 gäller roulette, 2 gäller medieregistret, 1 gäller GPU-arbetarens anslutning för läppsynk och 2 är README-filer. Ingen av dem avgör kort, saldo, inloggning eller bolagsgräns. Min sökning på filnamn i IN-filerna gav ingen läsare av de 31 filerna utom README-filerna.
- Närmast gränsen låg services/game/speech/moving/moving-speech-session.mjs:520-563: ett betalt anrop skickas högst en gång, och ett förlorat svar räknas som betalt. Kravet finns redan i nystart/malbild/datamodell.md:119 (purchases, unknown körs aldrig om). Men jobbkön som bärs över lägger tillbaka ett avbrutet jobb i kön (services/studio-worker/lib/queue.mjs:121), så köpraden måste skrivas före anropet och läsas vid varje nytt försök. Det bör få ett eget prov i etapp 6.
- services/game/README.md:32 beskriver taket för nya spelarkonton per nät: 20 konton och 60 anrop i timmen. Koden finns i services/game/storage/async-player-auth.mjs:13 (IN). Tabellen login_attempts i nystart/malbild/datamodell.md:40 beskriver bara misslyckade lösenord, så registreringens tak behöver också en plats när taken flyttas till databasen.

## studio-tal-1

- SVG-kravet hör ihop med kravet på CSP med sandbox för utlämnade filer, som redan är rapporterat (apps/admin/lib/studio-jobs-api.mjs:108-110). Båda gäller grund/filer och kan skrivas in som en rad bredvid U8 i skyddsnat.md.
- Kravet att plats och kamera tas bort ur uppladdade foton har fortfarande ingen plats i målbilden. Sidan apps/studio/app/snabb/snabb-flow.tsx:180 använder det genom lib/snabb/photo.ts. Jag räknar det inte en gång till, eftersom en annan omgång redan har föreslagit det som KRAV (apps/admin/lib/ai-background-api.mjs:162-171).
- De tre typsnittsfilerna har samma kontrollsumma som filerna i apps/admin/app/fonts, och alla kopior i repot har domen RADERA. Typsnitten och deras licensfiler måste därför komma från casino, som kontroll-spelklient-webb.json och kontroll-paket-ovrigt.json säger.

## studio-tal-2

- Omgången studio-tal-1 lät lib/base-path.mjs gå med skälet att nya studion har egen adress. MALBILD.md:281 lägger den under /studio i samma projekt, så kravet på prefix gäller fortfarande.
- Att SVG nekas vid uppladdning står bara i slutdomar/prov-media.json:149, inte i målbilden. IN-filen private-media-contract.mjs:4 tillåter image/svg+xml. Skriv in kravet när filen binds om.
- Köpskyddet i filmtjänstens två prov (ett köp skickas en gång, okänt svar sänds inte om, dagstak) bärs av datamodell.md:119-120. Raderingen håller bara om de raderna står kvar.

## verktyg-leverans-1

- Fyndet i tools/merge-train.mjs är samma krav som omgången prov-ovrigt redan har för test/delivery/merge-train.mjs. Skriv in det en gång, i skyddsnat.md och MALBILD avsnitt 9.
- Vilken GPU-plats som använder vilken avbildsversion står i detalj i docs/operations/images.json (RADERA). frysning.md:118-130 har paketet och platserna, men jag såg inga versioner där. Läs filen ur historiken innan paketet raderas i etapp 7, eftersom platser på ett annat konto också använder det.
- De längsta verktygen är lästa i delar, inte rad för rad: bland annat clean-worktrees, inbox, f11-preview-ports, check-terminology samt miljo-v5/render.mjs och web/scene.mjs. Alla är arbetsverktyg eller hör till den gamla filmade miljön.

## verktyg-leverans-2

- tools/saldo.mjs:35-36 säger vilket nyckelnamn hos RunPod som hör till vilket konto. nystart/malbild/frysning.md skiljer kontona åt men inte nyckelnamnen. För in det i driftregistret före städningen i etapp 7. Raderingen håller ändå.
- tools/security-status.mjs hämtar GitGuardians id:n för arbetsyta och källa ur repository-policy.json. De måste nå driftregistret innan den filen raderas.
- Ingen IN-fil importerar någon av de 51 filerna enligt nystart/inventering/importer.json. En sökning efter vanliga id-format för molntjänster gav ingen träff. De längsta filerna i kodkartan och talkedjan är delvis skumlästa, inte lästa rad för rad.

## worker-gpu-1

- Målbilden säger inte rakt ut att ett redan skickat köp med känt jobb-id ska läsas av och hämtas, inte köpas igen. purchases har bara UNIQUE (job_id, step) och regeln för unknown (nystart/malbild/datamodell.md:119), så ett nytt jobb för samma underlag kan köpa igen. Filmkedjan har regeln (services/studio-worker/dealer-factory/dealer_factory/pipeline.py, block_status_of), och games har den i motor/forlagor/flode.py:187 och :776. Den följer alltså med bara om games-koden flyttas med den kvar. Skriv gärna in den vid purchases.
- En mätning som kan spara tid i etapp 6: för en fil på cirka 350 MB svarade Blob först efter mer än 30 sekunder, och två av tio bankbyggen föll på det (services/moving-gpu-worker/prep.py, kommentaren vid UPLOAD_ANSWER_SECONDS). Det gäller en egen HTTP-klient i Python. Laddar dealerworkern upp tunga dockor på samma sätt behövs längre väntan och omförsök. Jag räknar det inte som ett krav.
- Så grundligt lästes filerna: alla 80 är öppnade. Åtta provfiler för talworkern (bland dem test_session, test_prep, test_engine och test_bake) och fem långa filer i Dealer Factory (profile, bank_runpod, runpod_bake, speech_series, speech) är lästa genom inledning, provnamn, funktionsnamn och utvalda delar, inte rad för rad. De paketlåsfiler som är längre än fem rader lästes bara i början. Allt i dem rör film eller tal.

## worker-gpu-2

- Ingen av de 79 filerna behöver bäras över. De två som inte håller är prov vars krav ska skrivas in i målbilden; koden i dem är film och tal.
- Köptaket har nu två anmälda krav som bör bli ett: två samtidiga köp får inte gå över taket (raderingskoll/prov-media-1.json) och okänt belopp räknas som högsta pris (den här omgången).
- De stora filmproven och skripten är dömda efter filhuvud, exporter och provnamn, inte lästa rad för rad. Det gäller bland annat robot-import.mjs, tillbord.mjs, inramning.mjs och de flesta snabb-*.test.mjs. Prov om köp, Blob-filer och GPU-platser är lästa i de delar som rör frågan.
