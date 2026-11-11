# Ordlista

Det här är repots enda ordlista. Samma sak ska heta samma sak i Admin, partnerportalen, lobbyn, dokumenten och koden. Listan beskriver orden som koden och UI faktiskt använder (Jakobs beslut 2026-11-05): ändras ett ord i koden ändras listan i samma leverans, och listan rättar inte koden. Kolumnen *Ord i UI* är orden UI visar. Kod och kommentarer får behålla sina kodnamn, men förklarar dem med samma ord. Ett kodnamn byts bara tillsammans med sina konsumenter och lagrade data.

## Ytor

Appen heter **Admin** och ingenting annat ([ADMIN-NY](plans/ADMIN-NY.md#besluten)). Den har tre nivåer, en per målgrupp:

| Nivå | Adress | Används av | Kod |
| --- | --- | --- | --- |
| 1, Admin | `/admin` | Scoutgamings personal: dealers, scener, material, bolag, konton och system | `apps/admin/app/admin`, `apps/admin/components/admin` |
| 2, Partnerportalen | `/partner/<bolag>` | Bolagets team: spelbord, spel och gränser, publicering | `apps/admin/app/partner`, `apps/admin/components/partner` |
| 3, Lobbyn | `/lobby`, spelet `/game?game=…` | Spelaren | `apps/admin/client/lobby`, `apps/web` |

Bredvid nivåerna finns **Studio**, skapandeytan, på `/studio` (`apps/studio`, se avsnitt 9) med sidan **Ny dealer**, som bara släpper in Admin-rollen `admin` med samma inloggning som Admin. Den korta adressen `/snabb` leder till `/studio/snabb`, där en ny dealer skapas ur ett foto eller en beskrivning; den gamla adressen `/skapa` leder till `/studio`. Den manuella videostudion som låg där är borttagen. Tre ord håller isär ytorna: **Studio** är skapandeytan, **Admin** är förvaltningen (Admin, Partnerportalen och lobbyn), och **jobbmotorn** är workern som kör Jobb (`services/studio-worker`, avsnitt 8). `apps/admin` och basePath `/admin-app` är kodens och driftens namn på Admin, ingen egen produkt; ordet `studio` i kod- och driftnamn (`croupier_studio`, `studio_jobs`, `scoutgaming-studio-worker`, `CROUPIER_STUDIO_*`) är Admins gamla kodnamn, inte skapandeytan.

Produkten har sju begrepp för användaren: **Bolag**, **Spelbord**, **Scen**, **Dealer**, **Material**, **Publicera** samt **Konto, team och spelare**. Allt annat är delar av dem eller interna begrepp.

Bytet till de fasta orden i [ADMIN-NY](plans/ADMIN-NY.md#orden) är gjort i Partnerportalen och Admin. Där gäller två meningar: en **scen** är en dealer med en bakgrund och ett bord, och ett **spelbord** är en scen hos ett bolag, med språk och insats. Gamla Admins sidor är raderade. De verktyg Admin fortfarande lånar ur `apps/admin/client/admin` (klippkartan, placeringsverktyget och dialogerna, steg 3 i planen) kan ännu visa *Miljö*, *Tilldelning* och *Publicerad version* tills de flyttats; gamla ord som bara lever kvar där står i listorna med förbehållet *utom Admins lånade verktyg*. Den delade redigeraren (`components/partner-appearance*`) och journalen (`components/partner-journal-loader.mjs`) visar Partnerportalens ord även i Admin, utom i de grenar bara Admin når.

## 1. Bolag

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Bolag | `operator`, `croupier_studio.operators` (`operator_id`, `slug`, `name`, `status`) | Spelbolaget som får innehåll och har egna spelbord, eget team och egna publiceringar | Spelbord, Publicera, Team | operator, operatör, partner (utom i namnet Partnerportalen) |
| Får använda (Admins sida på bolaget), *Bolaget får ändra själv* | Sidan är [company-allowed-flow.mjs](../apps/admin/components/admin/company-allowed-flow.mjs): fyra listor med bockar, Dealers, Bakgrunder, Bord och Nivåer (insatsprofiler) och Språk; *Liten bild* och *Passar N av M dealers* är märken, inga spärrar. **Spara och publicera** publicerar listorna, inget annat: de gör listorna uttryckliga, och bolagets frysta scener står kvar och får bara listornas bakgrunder och bord ([company-assignment-publication.mjs](../apps/admin/lib/company-assignment-publication.mjs)); bara en scen som är ny för bolaget hämtas ur projektet, och ändras bara `allow`, nivåer eller språk skrivs bara `assignment`. Scenerna visas inte: en ibockad dealer tar med sin scen (görs som *Sätt vid bord* om den saknas), och en dealer som ett av bolagets spelbord har kan inte bockas ur (servern svarar `in-use`, och `no-scene` för en dealer utan scen). Scenerna är publiceringens `lanes`. Resten är `assignment` i den publicerade radens branding: brytarna `allow` (`dealer`, `background`, `tableAsset`, `language`, `limit`, `pause`), `limitPresets`, `languages` och valfritt listorna `dealers`, `backgrounds` och `tables`. Den gällande tilldelningen räknas på ett ställe, `companyAssignment` i [partner-assignment.mjs](../apps/admin/lib/partner-assignment.mjs), som Admin, Partnerportalen och publiceringen läser | Det Scoutgaming ger bolaget: vad bolaget får ändra själv, bland vilka språk och insatsprofiler, och med listorna vilka dealers, bakgrunder och bord bolaget har. En lista som finns är sanningen för sitt lager: varje publicerad scen erbjuder listans bakgrunder och de bord som går att placera där (scenens egen mätta rad, eller standardens mått och en mätt rad med samma plats) plus scenens förval, publiceringen säger vilket material som inte passar vilken scen och dealer (`notOffered`), och `allow` avgör ensamt om bolaget får byta; ett val utanför listan nekas med skäl. Saknas en lista härleds den ur bolagets scener som förut (`source`: `explicit` eller `derived`), och dealer, bakgrund och bord öppnas då bara om scenen ger bolaget lagret. Bara bibliotekets material (`project.layerAssets`) kan stå i en lista, aldrig ett bolags eget material. Spelmotorn läser bara det frysta paketet. Partnerportalen säger *dealers och scener ni får använda*; verbet är *ge* eller *får använda*. Att ge bolaget något är inte att publicera | Dealer, Scen, Material, Publicera | tilldelning (utom Admins lånade verktyg), Dealers och scener (Admins sida) |
| Journal | `operator_audit_events` | Bolagets händelselogg: publicering, team, spelbordens läge och förfrågningar | Team, Spelbord | |
| Integration och API-nyckel | `croupier_auth.api_keys`, Partner-API `/api/v1/*` | Bolagets start av spelare från egen sajt | Spelare | |
| Portalinställningar (byggs) | `croupier_studio.operator_portal_settings` (Studio 028): `accent`, `logo`/`logo_type`/`logo_sha256`, `embed_origins` | Bolagets accentfärg, logga (PNG eller WebP, högst 128 kB) på den varumärkta inloggningen och de högst fem https-sajter som får bädda in spelet | Integration, Spelbordets adress | |

## 2. Spelbord

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Spelbord | `room`: `administration.rooms[]`, `operator_packages.rooms` och `tables`; fälten `id`, `name`, `operatorId`, `presentationLaneId`, `gameLaneId`, `state`, `game` | En scen hos ett bolag, med spel, språk och insats: bolagets ingång till ett spel i lobbyn. Dealern är vid spelbordet: lobbykortet visar spelbordets namn, dess dealer (eller antal dealers) och scenen. I Admin skapas det med *Sätt vid bord* eller *Nytt spelbord* och ändras på bolagets spelbordskort | Bolag, Dealer, Scen, Publicera | rum, room, spelrum |
| Öppet / pausat | `room.state`: `live` är öppet, `preview` och `pending` visas som pausat | Om spelare kan välja spelbordet i lobbyn. Regeln mot *live* gäller Admin, partnerportalen och lobbyn | Livscykel nedan | live (i UI) |
| Spelinställningar | Utkast: `administration.roomGameConfigs`. Publicerat: `croupier_game.shared_table_configs` med huvudet `shared_table_config_heads`; publiceringen pekar ut dem med `roomGameConfigVersions` | Språk, tider, gränser och insatsprofil för just detta spelbord | Publicera | |
| Insatsprofil | `limitPreset` | Casual, Privé eller High | Spelinställningar | |
| Materialval | `branding.roomOverrides[<spelbordets id>]` med `background`, `table`, `dealer`, `color` | Spelbordets egna val ovanpå bolagets; ändrar inte den delade scenen. *Standardmaterialval* (`standardAppearance`) är det publicerade materialval som nya blackjackspel får från början; det ändrar inga befintliga spelbord | Material, Scen | utseende (för materialvalet), standardutseende, branding |
| Delat bord | `services/game`, `shared-table`, `croupier_game.shared_table_*` | Flera spelare vid samma spelbord; enda spelvägen. Servern äger regler, kort, sko och saldo. | Spelinställningar | |
| Spelbordets adress (byggs) | `croupier_studio.operator_table_addresses` (Studio 028): `address`, `room_id`, `state` `current`/`previous` | Spelbordets namn i adressen `/{bolag}/{spel}/{spelbord}`, unikt per bolag. Ett gammalt namn leder vidare och hör till sitt spelbord tills Scoutgaming släpper det | Spelbord, Integration | |
| (visas inte) | `gameLaneId` → `administration.gameLanes[]`, genereras som `room-lane-<hash>` | Spelbordets uppspelningsbindning, se Interna begrepp | Dealer | |

Spelbordet bär alltså tre saker: sina spelinställningar (utkast, publicering och huvud), sitt materialval och sin uppspelningsbindning.

**Spelbord eller bordsgrafik?** Ordet `table` betyder olika saker i koden:

- Spelbordet: `operator_packages.tables` (spelbordens id), `table` i en spellänk (`/play/blackjack?operator=…&table=<spelbordets id>`), behörigheterna `tables.*` och spelmotorns tabeller `shared_table_*`.
- Bordsgrafiken, en bild: `table` i branding och `roomOverrides`, `tableId` i scenens placering och materialrollen `table`.

I UI heter det första alltid *spelbord* och det andra *bordsgrafik*; bilden får också heta *bord* när det är bilden som menas.

## 3. Scen

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Scen (Admins lånade verktyg: Miljö) | `lane`: `project.lanes[]` ([studio-model.mjs](../packages/presentation/contracts/studio-model.mjs)) med `layers`, `composition` och `illustration`; spelbordens `presentationLaneId` pekar dit och publiceringen fryser den | En dealer med en bakgrund och ett bord, med bordets plats. Listan Scener i Admin och Partnerportalens scener är dessa rader. I Admin skapas en scen med *Ny scen*, *Nytt spelbord* eller *Sätt vid bord* och ändras på scenens sida | Dealer, Material, Spelbord | miljö (för scenen), environment (för scenen), lane, composition, komposition (i UI), lounge (som typnamn), sammansättning, uppmätt uppsättning, scenmall, mall (för scenen) |
| Följer standarden, Avviker | `standardFourGaps` ([scene-list.mjs](../apps/admin/components/admin/scene-list.mjs)): bordet är bankens Standardbord i 2048 × 928, bakgrunden är minst 1920 × 1080 åt båda håll (`backgroundFitsBand` i [scene-standard.mjs](../packages/presentation/contracts/scene-standard.mjs): 16:9, 4:3-ramen eller ett panorama) och `usesTableStandard` godtar bordets plats; för material och spelarens val samma regel ([appearance-options.mjs](../packages/presentation/contracts/appearance-options.mjs)) | Märket på en scen eller ett material i Admin. *Följer standarden* (grön) är djupt brett bord på sin uppmätta plats och bakgrund i minst 1920 × 1080; *Avviker:* (orange) säger vad som avviker, för en för liten bakgrund *Avviker: för liten (minst 1920 × 1080)*. Bara det som följer standarden kan spelaren välja under Utseende, utom när bolagets tilldelning har en bakgrundslista: då erbjuds listans bakgrunder oavsett storlek, och en för liten bär märket `small` i tilldelningen (*Liten bild* under Får använda) | Scen, Standardbord, Får använda | Standard 4 |
| Scenkontroll | `checkScene`, `applySceneFixes` ([scene-check.mjs](../apps/admin/components/admin/scene-check.mjs)), kortet `SceneCheckPanel` på scenens sida | Kontrollen av den sparade scenen i tre fönster (dator 16:9, högt 4:3, mobil 390 × 844) med kompositörens geometri: relingen mot dealerns kontaktrad, bakgrundens storlek och ram, bord A, skon bakom dealern, dealerns klipp och tal, och ljuset (tillfälligt). Svarar **Inga fynd** eller högst 15 punkter med högst tre anmärkningar. **Rätta** gör bara de säkra rättningarna (`SCENE_FIX_FIELDS`); **Nytt utkast** öppnar Skapa med AI med scenen som mall | Scenlogg, Följer standarden, Skapa med AI | |
| Scenlogg | `scenlogg/1` ([scene-log.mjs](../apps/admin/components/admin/scene-log.mjs)), `/admin-app/api/scene-log/<scen-id>` ([scene-log-api.mjs](../apps/admin/lib/scene-log-api.mjs)), privat Blob `croupier/scenlogg/<scen-id>.json` | En rad per scenkontroll: tid, avståndet reling–midja i varje fönster, fynden och åtgärden (Rätta, Nytt utkast). Högst 30 rader per scen; ingen ny tabell och ingen ändring av projektet | Scenkontroll | |
| Finjustera bordets plats | placeringsverktyget (`components/admin/scene-place-tool.tsx`), som lånar gamla Admins lagerredigerare | Bordsgrafikens läge och skala i scenen på dator och mobil. **Spara** sparar scenen; spelborden får ändringen när de publiceras | Scen, Bordsgrafik | |
| Klippval | `lane.openclaw` (`idle`, `deal`, `reveal`, `speak`, `probe`; lägena `OPENCLAW_MODES` i [studio-model.mjs](../packages/presentation/contracts/studio-model.mjs)), kortet på scenens sida ([scene-clip-choice.mjs](../apps/admin/components/admin/scene-clip-choice.mjs)) | Hur spelet väljer dealerns klipp i scenen: **Automatiskt** (`rules`), **Slump** (`random`), **OpenClaw skugga** (`shadow`) eller **OpenClaw styr** (`active`), satt för vila, giv, visa kort och tal på en gång; **Blandat** när faserna skiljer sig. **Mer** visar varje fas, **Av** (`off`) och **Bildgranskning** (`probe`). Gäller alla spelbord med scenen när de publiceras | Scen, Spelbord, Publicera | Automatik / OpenClaw, Regler, Skuggläge, Aktiv (för klippvalet) |
| Detaljer | `lane.composition.details[]` ([scene-details.mjs](../packages/presentation/contracts/scene-details.mjs)), materialrollen `detail` | Små föremål i scenen som står på dealerns plan, mellan bordet och dealerns händer, till exempel skon. En detalj *bakom dealern* (`behind`, v57; standardens sko) står mellan bordet och henne: hennes arm går framför den. En detalj kräver att filmbanken har en plats för den; standarden har bara skon, och en markerbricka (`bricka`) som en scen redan har får stå kvar | Scen, Material, Filmbank | |
| Sätt vid bord | `createDealerTable` ([dealer-table-flow.mjs](../apps/admin/components/admin/dealer-table-flow.mjs)), `runQuickCreate` med `ownScene` | Vägen på dealerns sida i Admin: bolag och bakgrund ger en scen med Standardbordet, ett spelbord hos bolaget och publiceringen i ett steg | Dealer, Scen, Spelbord, Publicera | |
| Arkiv (Scener) | Miljöversionerna, `forge_dealers.profile.studioVersions[]` ([dealer-studio-versions.mjs](../apps/admin/lib/dealers/dealer-studio-versions.mjs), [scene-archive.mjs](../apps/admin/components/admin/scene-archive.mjs)) | Den hopfällda delen av Scener där dealernas sparade miljöversioner ligger; inget spelbord kan använda dem. Varje kort har *Ta bort* | Miljöversion | |
| Miljöversion (bara i Arkiv) | `studioVersions[]` med löpnumret `sequence`, `source`, `background`, `table`, `chair`, `framing` och V3-manifest (`manifests`); status `candidate` | En sparad, oföränderlig V3-uppsättning av dealerns underlag, bakgrund, bordsgrafik och stol, kontrollerad mot V3. Den byggdes i gamla Admins Dealer Studio, som är borttaget; i dag kan en version bara visas och tas bort. Numret är versionens plats i listan och räknas om | Scen, Underlag | Dealer Studio-version |
| Bindning | `manifests.<roll>.binding`: `tableId`, `calibrationId`, `transform`, `dealerVersion`; V3-standarden `scoutgaming-media-v3` | Vilket bord, vilken kalibrering och vilket av dealerns underlag (`dealerVersion`) varje fil är gjord för | Material | |
| Kontroll | `checkMediaStandardV3` mot serverns egen mätning (`inspectImage`, `inspectVideo`) | Om filens bytes, mått och film stämmer med manifestet. Placering och fysisk passning står kvar som ej verifierade tills de granskats; en bordsgrafiks placering som är uppmätt för dealerns filmbank på exakt de bytes är *Uppmätt*. | | |
| Spelbild | `stage` i `mountPublishedScene` ([published-scene.mjs](../packages/presentation/runtime/published-scene.mjs)); klippläget `full-scene` och `drawFullSceneFrame` för klipp som täcker hela bilden | Den ritade bild spelaren ser vid spelbordet: scenens bakgrund och bordsgrafik, dealern och korten | Scen, Dealer, Spelbord | scen (när det betydde bilden) |

Bordsgeometri och kortspår ligger i dealerns filmprofil (`filmedProfile`), inte i scenen; kortspår lagras aldrig i Studio. En miljöversion är en kandidat: den är inget godkännande och binder inget spelbord.

**Scenens delar i koden.** Scenen är en fritt placerad sammansättning (kallades V2 när V3-miljöerna byggdes): valfri bakgrund, valfri bordsgrafik och placering. Admins `compositionId` och spelbordens `presentationLaneId` pekar på den. Delarna heter:

| Del | I koden | Betydelse |
| --- | --- | --- |
| Lager | `lane.layers.background`, `.table`, `.dealer` med `default` och `allowed` | Scenens tre lager och vad varje lager tillåter |
| Placering | `lane.composition`: `mobile` och `desktop` med `dealer`, `background`, `table`; bordsgrafik per `tableId` | Lagrens läge och skala på dator och mobil |
| Lobbybild | `lane.illustration`, materialrollen `illustration` | Bild i lobbyn och Admin; ritas aldrig i spelet |

**Spara** på scenens sida sparar scenen; spelborden får ändringen när de publiceras.

## 4. Dealer

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Dealer | `project.dealers[]` (`id`, `label`) | Filmad person med egna klipp, röst och repliker | Scen, Spelbord | profil (för dealern) |
| Underlag | Miljöversionens `source`; V3-typerna `dealer-reference` och `dealer-video`; bindningen pekar ut det med `dealerVersion` | Dealerns foto eller tysta video (eller en beskrivning) som en miljöversion bygger på. Där sammanhanget behövs skrivs *dealerns underlag*. Koden säger `dealerVersion` | Scen, Miljöversion | dealerversion, dealerunderlag, dealerrevision |
| Klipp och klippkarta | `clip`, `media_records`, klippens platser (`slots`) | Filmad situation och vilken händelse i spelet den hör till | | |
| Grund och Utökad (omfattning, klippnivå) | `omfattning` (`grund`, `utokad`) i Ny dealer-kedjan; `CLIP_TIERS`, `CLIP_TIER_SLOTS` och `CLIP_TIER_PLAN` i [clip-tiers.mjs](../packages/presentation/contracts/clip-tiers.mjs) | Hur mycket av dealerns klippserie som görs. *Grund*: det spelet behöver (grundloopen, givblocken för alla platser och dealerns, dolt kort och vändning, skon, den tysta gesten, Dealer kommer in / går ut). *Utökad* (förval och allt som gjordes före nivåerna): Grund plus vilovarianter, väntbitar, tal-kroppen och fler kandidater. *Fyll på* gör en Grund-dealer till Utökad i efterhand med bara det som saknas (omgörningen `niva:utokad`). *Ultra* (fler varianter av varje giv) kommer senare | Klipp och klippkarta, Ny dealer, Vila | |
| Nödvändig, rekommenderad, valfri (fackets slag) | `slag`: `nodvandig`, `substantiell`, `rekreationell` (clip-tiers.mjs) | Hur viktigt ett fack är. *Nödvändigt*: Grund kräver det. *Substantiellt* (i UI *Rekommenderad*): inte nödvändigt men rekommenderat; Utökad gör det. *Rekreationellt* (i UI *Valfri*): en variant, vilken som helst som passar; ingen nivå planerar den, den läggs till med omgörningen | Grund och Utökad | |
| Vila och körregel | `idle`, `rotation`, `idlePolicy`, `dealerIdlePolicies`, `mediaPolicy` | Dealerns grundloop och viloklipp mellan händelserna, och villkoren för uppspelning. Grundloopen (standardvilan, `base[0]`) andas bara och händerna ligger stilla. Beteendeklipp (`variants[]`; i klippkartan `role: variant`, `behaviour: true`) rör händerna, blickar, kliar sig eller reagerar och blir aldrig standard. **Vilosekvens** (`rotation`): viktat urval bland viloklippen, aldrig samma två gånger i rad, huvudrörelser sällan; **variationsminne**: de tre senaste klippen vägs ned (0, ¼, ½). **Väntbit** (`vantbit-<n>`): en vila på cirka 1 s som bara spelas medan spelaren bestämmer sig (fasen `decide`) | Klipp, Lobbymedia | |
| Replik och tagning | `lines`, `take` | Exakt text och en godkänd inspelning av den. Talkedjans bakade tagningar godkänns automatiskt (granskaren `Talkedjan`) och står som **Klar** i Admin; en människa kan underkänna eller byta | Röst | |
| Röst | `speechProfile.voice` | Dealerns sparade röst och modell | Replik | |
| Persona | `personaProfile` | Ton och svarsspråk i dealerns chattsvar | | |
| Landningar (filmprofil) | `filmedProfile` (filmad profil, filmprofil) | Var dealerns hand lägger kort i bild; bär bordsgeometrin och kortspåren | Scen, Filmbank | |
| Filmbank | en registrerad filmad profil ([registry.mjs](../packages/presentation/contracts/filmed-profiles/registry.mjs)); `filmBankFor` | De Landningar flera dealers delar. Nya dealers kopierar standardbanken Standard 2 (`STANDARD_FILM_BANK_ID`, profil-id `kevin-astrid2-99d6447b`); en studiokopia (`kind: copy`) använder sin bas och binder dealerns egna klipp, aldrig bankens. Undantaget är bankens egen dealer, en sparad dealer vars klipp är bankens film byte för byte (registrets `ownDealerIds`; Standard 2:s är Astrid, `astrid-6`): hennes kopia binder varje tagnings egna bytes till samma tagning och får bankens kortspår och standardbord. En dealer utan egen profil ärver reserven Standard (PAOW, `kevin-paow-c7138759`, en bank och ingen dealer; `filmedProfileOrStandard`), och Admin skriver ”Ärver Standard (PAOW)” på dealerns sida | Landningar, Standardbord | |
| Landning och Insats (kortläget i Miljöer) | `blackjackTables[]` (`dealer`, `seats[].card`, `seats[].bet`, `anchors.cards`, `anchors.bets`) | Landning är kortets plats på bordet och Insats markernas plats, per plats, bordsgrafik och format. Skilj landningen från dealerns Landningar ovan (filmad profil): med Autoskala landar korten där filmen visar | Landningar, Scen | |
| Dealer kommer in / går ut | `transition.scene` (`enter`, `exit`) på dealerns linje | Klippet när dealern kommer till (entré) eller lämnar (utgång) bordet, 16:9. En ny dealer får båda som dealerklipp på grön skärm med hela figuren (helfigur), ritade genom dealerlagret så att bordet döljer benen där det står; äldre helscensklipp med inbakad scen ritas över hela spelbilden. Tomma fack spärrar inget och görs om på Ny dealer | Klipp, Scen, Spelbild, Helfigur-ankare | |
| Ankarbild | `ny-dealer/<namn>/ankare/<namn>_vila.png` och `_redo.png`, `ankare.json`; klippkartans `ankrad` och `ankare` ([ankare.mjs](../services/studio-worker/pipelines/snabblage/lib/ankare.mjs)) | Dealerns bild för en pose (VILA eller REDO) som varje klipp börjar och slutar i: Emils och Kevins *startbild*, och det referensbilden blir när den binder. *Nyckelbild* är ankarbilden placerad vid en posgräns i ett aleph2-anrop; *ankarsnäppning* tonar ett godkänt klipps första och sista rutor till ankarbilden. Visas i Admin som *Ankrad* i klippets anteckning | Klipp och klippkarta, Filmbank, Passning | – |
| Helfigur-ankare | `lib/helfigur.mjs`, `helfigur-16x9.png` (snabbläget) | En stående helkroppsbild av dealern (samma person och kläder som VILA, med ben och skor, på grönt) som Dealer kommer in / går ut låses i: varje riktning är en wan3-del och en syntetisk övergång till VILA som möts i den. Bara ett arbetsunderlag i jobbmotorn, inget material i Admin | Dealer kommer in / går ut, VILA | helfigur |
| Passning (klippassning) | `classification.sourceFit` (`plane`, `lead`, `cuts`, `fits`), `clip-fit-measure.mjs`, `clip-fit-status.mjs`, `POST /api/studio-clip-fit` | Klippets uppmätta läge i dealerns ram: hur dealerns pixlar skalas och flyttas så att de ligger som basloopen och givklippen. Mäts automatiskt av spelmotorn efter uppladdning; saknad, inaktuell eller avvikande passning är en varning, aldrig en spärr | Klipp, Vila, Landningar | clipFit, fit |
| Dealerns ram | basloopens `sourceFit` (`dealerFitFrame`) | Den gemensamma ram alla passningar uttrycks i: där givklippen landades och korten ligger. Basloopens egen passning är ramen | Passning, Landningar | referensplan |
| Lobbymedia (lobbybild, lobbyloop) | `dealers[].lobby` (`still`, `loop`, `source`), materialrollen `portrait`, `portraits` i den publika katalogen, `POST /api/studio-lobby-media` | Dealerns stillbild och korta tysta loop på lobbyns dealerkort, härledda automatiskt ur grundloopen av spelmotorn och lagrade som material. Visas bara för exakt den dealern; saknas de visas namnet | Vila, Material, Lobby | porträtt (för lobbymedia), Lobbybild per dealer |

*Dealer Studio* var gamla Admins verktyg för miljöversioner och V3-material. Det är borttaget och inget eget begrepp; kodnamnen (`dealer-studio-*`, `/api/forge/<dealer>/studio`) står kvar för arkivet och materialet.

## 5. Material

Material är biblioteket med alla filer, oavsett väg in.

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Material | `LayerAsset` ([layer-asset-contract.mjs](../packages/presentation/contracts/layer-asset-contract.mjs)) och V3-materialet `studio-material` ([studio-material-versions.mjs](../apps/admin/lib/dealers/studio-material-versions.mjs)) | En oföränderlig fil med en roll | Scen, Spelbord | lagerfil, lager (utom Admins lånade verktyg), layer (utom Admins lånade verktyg), asset, tillgång |
| Bakgrund | roll `background` | Bildfilen bakom dealern, även som video | Scen | miljöbild, bild på rummet, bakgrundsgrafik |
| Rörelseklipp | `lane.backgroundExperience.media[]` (roll `background`, video) | Ett kort klipp som rör en del av en bakgrund, till exempel en gardin. Det hör till sin bakgrund genom scenen: Admins Material räknar det på bakgrundens kort och visar det inte som eget kort | Bakgrund, Scen | |
| Bordsgrafik | roll `table` | Bordets bild; får också heta bord när det är bilden | Scen | |
| Standardbord | `tableStandard` i filmbanken (`tableSha256`, `label`); placeringen i bordsgrafikens V3-manifest (`placements[]` per `filmBank`), [table-standard.mjs](../packages/presentation/contracts/table-standard.mjs) | Den bordsgrafik en filmbank är uppmätt för, utpekad med exakt sha256. Det finns ett: bord A (djupt brett J3 med tryckt filt, 2048 × 928), utan markerbricka och utan alternativ (Jakob 7 november 2026); detaljen på dealerplanet är skon. Bord A är standarden också när nästa filmbank, Standard 2 (helkropp utan reling), kommer. Manifestet säger hur den placeras för banken; Admin förifyller en ny scen med den och erbjuder **Återställ till standarden**. Ordet står alltid i sammansättningen och betyder bilden, inte ett spelbord | Bordsgrafik, Filmbank, Scen | |
| Eget bord | en bordsgrafik vars sha256 inte är standardbordets ([material-gallery.mjs](../apps/admin/components/admin/material-gallery.mjs) `standardState`) | Varje bord som inte är bord A. Admins Material visar måtten som egen rad: **Rätt mått 2048 × 928** eller **Fel mått**. Ersätter "Följer standarden" på materialkort, som bara betyder något för en scen | Standardbord, Bordsgrafik | |
| Scenramen | `SCENE_STANDARD.frame` ([scene-standard.mjs](../packages/presentation/contracts/scene-standard.mjs)) | Bakgrundens storlek i standarden, 1920 × 1440; de nedre 1920 × 1080 är spelbilden. Bredare bilder panoreras | Bakgrund, Scen | |
| Dubblett | samma `sha256` på flera kort i Admins Material | Samma fil sparad på flera ställen (biblioteket och hos dealers). Admins Material samlar versionerna av samma sak och erbjuder **Ta bort de oanvända** | Material | |
| Stol | roll `chair`, bara i V3-vägen | Möbel i scenens uppsättning; binds till ett bord (`tableId`) | Scen | |
| Lobbybild | roll `illustration` | Bild i lobbyn och Admin, aldrig i spelet | | miljöbild |
| Detalj | roll `detail` (Admins Material: *Detaljer*) | Bild av ett litet föremål som en scen placerar på dealerns plan, till exempel skon | Scen | |
| Bakgrundsljud | roll `background-audio` | Ljud till bakgrunden | | |
| Materialversion | `sha256`, `assetVersion`; V3-standarden `scoutgaming-media-v3` | Exakt filversion; skild från dealerns id och standardens version | | |
| Bolagsmaterial | `croupier_studio.operator_materials` (migrering 021) | Bolagets egen bakgrund eller bordsgrafik: samma `LayerAsset` plus en journal (väntar, godkänd, avvisad, återkallad) | Bolag | bolagets eget material |

Två vägar in leder i dag till samma sak:

| Väg | Lagras i | Skillnad |
| --- | --- | --- |
| Uppladdning på Admins sida Material | `project.layerAssets[]` | Rollerna bakgrund, bordsgrafik, bakgrundsljud och detalj laddas upp; lobbybild och lobbymedia (`portrait`) lagras på samma ställe. Inget V3-manifest och ingen versionsbindning. |
| V3-intaget (gamla Admins Dealer Studio) | `forge_dealers.profile.studioMaterials[]` | Roller bakgrund, bordsgrafik och stol. Servern mäter filen och binder den till ett V3-manifest. Admins Material visar också dessa filer, som **Sparad hos** dealern (utan V-märke), med Ta bort på kortet. Ett eget bords sparade material som bara bär dess uppmätta plats tas bort med bordet; bara Standardbordets plats skyddas. |

Bara V3-vägen är versionsbunden och servermätt. En scen kan ändå välja material från båda vägarna. V3-materialet är samma sorts material lagrat en gång till och ska på sikt gå in i samma bibliotek.

## 6. Publicera

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Publicering N (Admins lånade verktyg: Publicerad version) | `croupier_studio.operator_packages` (`package_revision`, `lanes`, `games`, `tables`, `branding`, `rooms`) | Bolagets frysta innehåll med ett löpnummer; spelet och lobbyn läser bara detta. *Publicera* gör ett spelbords ändringar synliga för spelare. Partnerportalen skriver *Publicering N*, och *det publicerade* när numret inte behövs | Bolag, Spelbord | paket (för det publicerade), paketrevision, operator package, presentation package, fryst paket, release (utom Admins lånade verktyg), publicerad version (utom Admins lånade verktyg) |
| (del av publiceringen) | `branding._scoutPresentation` i samma rad | Den frysta presentationen: scener, dealers och material som spelborden visar | Scen, Dealer, Material | presentationspaket |
| Utkast och projektutkast | `operator_branding_drafts`; projektdokumentet (`croupier_studio.documents`, `kind = 'project'`) | Sparat men inte publicerat. *Projektutkast* är projektdokumentets utkast, som klippkartan och scenerna sparar med **Spara utkast** och som alla dealers delar (klippkartan visar *Projektutkast sparat*) | | |
| Senast sparade (senaste läget; Admins lånade verktyg: sparad version) | `revision`, `expectedRevision`, `draft_revision` | Det senast sparade läget av ett utkast eller dokument. En sparning mot en äldre sparad version nekas som konflikt. | Utkast | revision (i UI) |

Ett nytt nummer skapas automatiskt vid varje publicerande ändring: publicering, spelinställningar, öppna eller pausa spelbord och Ta bort som rör ett publicerat spelbord (spelbordet, dess bolag eller en dealer eller scen som det visar) eller ett material som bara är ett val i bolagets publicering. Ett sparat utkast skapar inget nummer. Att Admin ändrar bolagets tilldelning (`assignment`) höjer också numret, eftersom den ligger i samma rad; i UI kallas det ändå inte att publicera. Sparas bara tilldelningen fryses inget om: listornas bakgrunder och bord når scenerna vid nästa publicering, och svaret säger redan då vad som inte passar.

**Fyra betydelser av "paket".** Bara den första är ett gammalt ord; de andra är aktuella och står kvar:

1. Det publicerade (`operator_packages`, `package_revision`): i UI *Publicering N*, i text *publiceringen* eller *det publicerade*.
2. Ett kodpaket under `packages/` (till exempel `packages/presentation`) eller ett npm-paket.
3. I snabbläget: steget *Paket* gör ett dealer-rum-paket (`services/studio-worker`).
4. Ett jobbs `PAKET.md`, den läsbara sammanfattningen i jobbets mapp.

## 7. Konto, team och spelare

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Konto | `croupier_auth.users` (`username`, `role`) | Inloggning för Admin och partnerportalen | Team | |
| Team och roll | `operator_memberships`, `operator_roles`; `partner-admin`, `partner-editor`, `partner-viewer` | Bolagets medlemmar som administratör, redaktör eller läsare | Bolag | |
| Behörighet | `permissions`, till exempel `tables.configure` | Vad en roll får göra | Team och roll | |
| Spelare | `croupier_game.players`, `player_accounts`, `partner_players` | Konto med saldo och bolagsbindning | Bolag, Integration | |

## 8. Jobb

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte används |
| --- | --- | --- | --- | --- |
| Jobb | `croupier_studio.studio_jobs` (Studio 025), `/admin-app/api/jobs`, `kind` och `payload` | Ett arbete som Admin eller /studio köar och som körs utanför webben, till exempel ett steg i snabbläget. Status: *Köat*, *Körs*, *Klart*, *Misslyckades*, *Avbrutet*; *Avbryts* medan en begärd avbrytning väntar. | Journalen och filerna i `croupier/jobs/<id>/` ([lagringsguiden](storage/BLOB-NEON.md#studio-jobben-under-croupierjobs-och-filmbanken-under-croupierbank)) | worker (i UI), task (i UI) |
| Jobbtyp | `kind`: `echo` (prov), `snabblage`, `snabb`, `tal` | Vad jobbet gör; varje typ har egen validering, egna försök och egen tidsgräns i `STUDIO_JOB_KINDS` ([studio-jobs-contract.mjs](../packages/studio-registry/server/studio-jobs-contract.mjs)). Ett betalt jobb startas aldrig om av sig självt. `tal` gör dealerns talklipp för en klar Ny dealer-kedja (`/admin-app/api/jobs/snabb/<kedja>/tal`) och körs bara av talköraren på en dator med GPU, aldrig av jobbmotorn på Render | Snabbläget, Ny dealer | – |
| Snabbläge | jobbtypen `snabblage`, ett steg per jobb | En beskrivning av dealer, rum, bord och stol blir ett dealer-rum-paket. Planen visar alla jobb och kostnaden innan något betalt skickas. | PLAN och BETALT i jobbets journal | – |
| Ny dealer (snabbjobb) | jobbtypen `snabb`, sidan `/studio/snabb` (kort adress `/snabb`), `/admin-app/api/jobs/snabb`; kedjan i `snabb-chain.mjs` (`kedja`, `nr`, `efter`, `tak`) | Ett foto och/eller en beskrivning blir en dealer: en kedja av jobb med ett steg per jobb (*Kontroll och kostnad*, *Porträtt*, *Dealerns klipp*, *Klippkartan*, *Dealern i Admin*). Ett steg startar först när steget före lyckats. *Skapa dealern* köar de betalda stegen med planens högsta kostnad som tak; *Provkörning* kör kedjan utan kostnad. Steg på sidan: *Väntar*, *Pågår*, *Klart*, *Fel*, *Avbrutet*. | Jobb, Dealer, Klipp och klippkarta | – |

Jobben körs av jobbmotorn (`services/studio-worker`, Render `scoutgaming-studio-worker`, se Drift- och infrastrukturnamn), utom `tal`, som talköraren (`services/studio-worker/tools/tal-korare.mjs`) hämtar ur samma kö. Jobbmotorn hämtar jobben ur kön i Neon och skriver journal och filer i Blob; Admins jobb-API (`/admin-app/api/jobs`) köar och läser dem ([jobbmotorns guide](../services/studio-worker/README.md)). Hur en Ny dealer-kedja går från foto till dealer i spelet, med modeller, format och kontroller, står i [dealerkedjan](media/DEALERKEDJAN.md).

## 9. Studio

**Studio** är skapandeytan: `apps/studio` på `/studio` ([guiden](../apps/studio/README.md)), sidan Ny dealer och biblioteket som snabblägets steg i jobbmotorn använder. Den kräver Admin-rollen `admin` och samma inloggning som Admin, sparar bara under eget prefix `croupier/skapa/` i Blob (prefixet behåller ytans gamla namn, eftersom nycklarna är lagrade data) och skriver aldrig själv i produktens register. Jobb köas genom Admins `/admin-app/api/jobs`; det enda som når Admin är snabbjobbets sista steg, *Dealern i Admin*, som jobbmotorn kör. Biblioteket i samma mapp (`apps/studio/lib` och `scene`: Runway-recepten, V3, koordinatfilerna, klippkartan) och exportläget lever kvar för snabblägets steg; när workerns kod och texter säger *videostudions lib*, *videostudions server* eller *videostudions koordinatfiler* menas det biblioteket och exportläget, inte den borttagna sidan. Den manuella **videostudion** (sidorna Scen, Katalog, Generera och Exportera video med koordinateditorer per dealer, bakgrund och scen) är borttagen sedan 7 november 2026: bordsstandarden och snabbkedjan gör det arbetet, och bakgrund, bord och stol ändras i Admin. Till 7 november 2026 hette mappen `apps/video-studio` och adressen `/skapa`; `/skapa` och `/snabb` leder till Studio tills vidare, och Admins gamla vägar under `/studio` (Admins basväg till samma dag) leder till `/admin-app`.

| Ord i UI | Väg och kod | Betydelse |
| --- | --- | --- |
| Studio | `/studio`, `apps/studio`, Vercel-tjänsten `studio` | Skapandeytan: startsidan leder till Ny dealer och Admin |
| Ny dealer | `/studio/snabb` (kort adress `/snabb`), `app/snabb/` | Skapar en dealer ur ett foto eller en beskrivning med snabbjobbet (avsnitt 8; steg för steg i [dealerkedjan](media/DEALERKEDJAN.md)) |

## Interna begrepp

Dessa ord visas aldrig i UI. UI beskriver i stället vad som händer.

| Begrepp | I koden | Betydelse |
| --- | --- | --- |
| Revision | `revision`, `expectedRevision`, `package_revision`, `draft_revision` | Löpnummer för en sparad rad eller ett dokument. En skrivning med fel förväntad revision nekas som konflikt. I UI heter det *senast sparade* (under Publicera). |
| Huvud / pekare | `shared_table_config_heads`, `standardAppearance` | Pekar ut vilken oföränderlig version som gäller nu. |
| Tombstone | låst markering före radering (`layer-asset-deletion.mjs`, `runtime-object-retirement.mjs`) | Spärrar alla skrivare innan bytes tas bort ur Blob. |
| gameLane | `administration.gameLanes[]`, id `room-lane-<hash>` | Spelbordets uppspelningsbindning: renderare och mediesamling för dealern. Ingen scen och inget att redigera. |
| Capability-version | `X-Presentation-Capability-Version`; versionerna som motorn läser listas i [capability-contract.mjs](../packages/presentation/capability-contract.mjs) | Vilka format spelmotorn i drift kan läsa. Ett nyare format skrivs först när motorn stöder versionen. |
| dealerSets | `project.dealerSets` | Ordnar dealerreferenser; inga personer och inget uppspelningsval. |
| Kantbehandling | `EDGE`, `edgeSettings`, `edgeAlpha`, `edgeUnmix`, `edgeSpill`, `HAND_SHADOW` i [compositor.js](../packages/presentation/compositor/compositor.js) | Hur spelbilden behandlar den grönnycklade dealerns kant: matten mjukas över 2 px och äts 1 px in, en blandad kantpixel blir så genomsynlig som dess färg säger, och kantpixlar med grönt i filmen tar färgen bakom sig, läst i bilden där (bakgrunden bakom kroppen, bordet bakom armarna). Händerna kastar en egen mjuk skugga på bordet (handskugga). Lika i WebGL och CPU-reserven ([runtimeguiden](media/PRESENTATION-RUNTIME.md#spelbild-och-lager)). |
| Scenton | `sceneToneFromPixels`, `dealerToneFromPixels`, `toneGain` i [compositor.js](../packages/presentation/compositor/compositor.js) | En bilds ljus och värme (röd mot blå); scenens ljus är rummets nyckel (logaritmiskt medelljus) på den del av bakgrunden som syns, utan hennes siluett, och värmen i bildens mitt och bordets bortre tredjedel, dealerns på hennes nycklade bild. Spelbilden drar dealern mot scenens ton med golv och tak: ljus −25 %/+15 %, värme ±10 %, och sänker hennes kontrast lite i ett dovt rum. |
| Djupskärpa och filmkorn | `SCENE_DEPTH`, `depthRadius`, `FILM_GRAIN` i [compositor.js](../packages/presentation/compositor/compositor.js) | Spelbilden mjukar bakgrundsbilden efter hur skarp den är (Laplace-varians i två skalor; Kasinohallen lämnas, Takvåningen och Skogen mjukas mest) och lägger ett mycket svagt gemensamt filmkorn över hela bilden. Förval i klienten, inget lagras ([runtimeguiden](media/PRESENTATION-RUNTIME.md#spelbild-och-lager)). |
| Bakgrundens djup | `SCENE_STANDARD.backdrop` ([scene-standard.mjs](../packages/presentation/contracts/scene-standard.mjs)), `backdropRect` i [geometry.js](../packages/presentation/compositor/geometry.js), [background-backdrop.mjs](../packages/presentation/runtime/background-backdrop.mjs) | Det delade bordets förval för en bakgrundsbild: förstorad 1,3 gånger kring mitten av raden tre fjärdedelar ned i bilden (det mesta av taket utanför, en liten del av lamporna kvar), suddad och en tiondel mörkare, från en kopia som görs en gång per bild (en webbläsare utan canvasfilter, som Safari, ritar bilden själv förstorad, skarp och omörkad). Inget annat i scenen flyttas och inget lagras ([runtimeguiden](media/PRESENTATION-RUNTIME.md#spelbild-och-lager)). |

**Fyra betydelser av "version".** Håll dem isär; Admins lånade verktyg kan ännu visa flera av dem. Partnerportalen använder inte ordet version:

1. *Miljöversion*: en sparad V3-uppsättning i Scener › Arkiv, en kandidat med löpnummer (`studioVersions[].sequence`).
2. *Underlag*: dealerns foto eller tysta video som miljöversionen bygger på (`source`; bindningens `dealerVersion` i koden).
3. *Materialversion* och V3-standarden: en exakt fil (`sha256`, `assetVersion`) och formatet `scoutgaming-media-v3`.
4. *Publicering N* (Admins lånade verktyg: *Publicerad version*): bolagets löpnummer (`package_revision`). Partnerportalens översikt och sidomeny visar inte numret utan när bolaget senast publicerades (*Publicerat 11 nov. 2026*, *Allt är publicerat*).

Dessutom finns ett utkasts *sparade version* (`revision`, se Senast sparade) och den interna capability-versionen ovan, som aldrig visas. Bara *Publicering N* är bolagets nummer; ingen av de andra är det.

**Två betydelser av "live".** I branding och utkast betyder `live` publicerat; i UI heter det *publicerat*. I `room.state` betyder `live` att spelbordet är öppet; i UI heter det *öppet*. Det gäller Admin, partnerportalen och lobbyn.

**Livscykel.** Ta bort är ett steg (Jakobs beslut Q7): ingen papperskorg, inget Ångra och ingen spärr utöver det servern behöver för att inte peka på något som saknas. Det som arkiverades före Ta bort står sist i tabellen; papperskorgens arkivering och återställning finns inte längre i koden.

| Ord | I koden | Betydelse |
| --- | --- | --- |
| Ta bort | `delete-check` och `delete` per typ ([permanent-deletion-api.mjs](../apps/admin/lib/permanent-deletion-api.mjs), [dealer-deletion.mjs](../apps/admin/lib/dealers/dealer-deletion.mjs), [layer-asset-deletion.mjs](../apps/admin/lib/layer-asset-deletion.mjs), [studio-media-deletion.mjs](../apps/admin/lib/studio-media-deletion.mjs)) | Dealer, material, scen, bolag, spelbord och klipp. Dialogen visar vad som påverkas (`affects`), vad som måste ändras först (`requires`, till exempel en ersättare) och vad som finns kvar (`keeps`); Bekräfta tar bort exakt det kontrollen visade, och en ändring däremellan ger konflikt. Id återanvänds aldrig. Filens bytes raderas först när inget annat refererar den (Tombstone ovan). |
| Väntar på att raderas | `layerAssetDeletions` med `pending`; `POST /admin-app/api/layer-assets/cleanup` ([layer-asset-deletion.mjs](../apps/admin/lib/layer-asset-deletion.mjs) `drain`, [pending-deletions.mjs](../apps/admin/components/admin/lib/pending-deletions.mjs)) | Materialet är borttaget men filen väntar på referensgrinden. Material visar det med vad som håller filen och **Försök igen**; Admins skal försöker igen när en sida öppnas och varje minut medan något väntar. Utan något som väntar läser städningen bara de väntande raderna, inte hela medieregistret. |
| Publiceras igen | `affects.republish` i materialets `delete-check` | Ett aktivt material som bara är ett tillåtet val i ett bolags senaste publicering släpps ur scenerna, och bolaget publiceras igen utan det i samma steg. Det som ett publicerat spelbord visar ([material-shown.mjs](../apps/admin/lib/material-shown.mjs): bolagets eller spelbordets val, förval, händelseklipp, detalj, lobbybild, rörelse, allt i andra spel än blackjack) kräver Ersätt. Ett pausat spelbord med publicerade spelinställningar (`affects.settings`) måste öppnas eller tas bort först. Arkiverat material och material som ingen senaste publicering har tas bort utan ny publicering. Kortet i Material följer samma regel. |
| Sparat för borttagna dealers | rader i `forge_dealers` vars dealer inte finns i projektet ([dealer-remains.mjs](../apps/admin/lib/dealers/dealer-remains.mjs)) | Sparade scener och dealermaterial som blev kvar när en dealer togs bort tidigare. Material visar dem under Används inte, märkta **Dealern finns inte**, och Ta bort tömmer raden. En dealer som tas bort nu tar sin rad och sin lobbymedia med sig. |
| Raderas aldrig | `DELETION_KEEPS` i [deletion-contract.mjs](../apps/admin/lib/deletion-contract.mjs): `journal`, `ledger`, `publicationHistory` | Journalen, ledgern och publiceringshistoriken. |
| Pausat | `room.state` är inte `live` | Spelbordet syns inte i lobbyn tills det öppnas igen. Admins sidor pausar inte ett helt bolag. |
| Arkiverat | `project.dealerTrash`, `project.layerAssetTrash`, `archivedAt`; spelbord och bolag i `_scoutLifecycle` (komprimerat och hashat i den publicerade radens branding) | Det som arkiverades före Ta bort. Admin visar det märkt arkiverat (till exempel *Arkiverade dealers*, och *Arkiverade spelbord* på bolagets sida) med bara Ta bort. |

Ett borttaget bolag stängs (`operators.status = 'suspended'`) och får `deletedAt` i `_scoutLifecycle` i en sista publicering utan spelbord. Bolagsraden, spelarna och nycklarna finns kvar som historik, men bolaget kan inte återställas och visas inte i Admins listor. Ett bolag som arkiverades före Ta bort har `suspended` och `archivedAt` och visas som *arkiverat*; ett avstängt bolag utan arkivtid visas som *avstängt*.

## Produktnamn

| Ord i UI | Gamla ord som inte längre används |
| --- | --- |
| Scoutgaming | Croupier |

## Drift- och infrastrukturnamn

Gamla projektnamn finns kvar i drift och kod. De byts bara med sina konsumenter, och molnnamn bara med Jakobs ja.

*Miljö* betyder här en driftmiljö: produktion (`main`) eller preview (`preview`), med egen databas, eget medialager och egen spelmotor ([miljöplanen](plans/MILJOER.md)). Det är den betydelse som står kvar; för scenen är ordet gammalt.

| Namn i kod eller drift | Betyder |
| --- | --- |
| `scoutgaming` | Produkten: repo, Vercel-team och -projekt |
| `croupier`, `croupier_*`, `CROUPIER_*`, Blob-sökvägar `croupier/media/…` | Scoutgaming; det gamla projektnamnet |
| Render `croupier-v3` | Produktionens spelmotor |
| Neon `croupier-production`, databas `scoutgaming_main`, roller `scoutgaming_main_migrator`, `scoutgaming_main_app` och `scoutgaming_main_readonly` | Produktionens databas sedan 2026-11-05 |
| Blob `scoutgaming-main-media` | Produktionens medialager sedan 2026-11-05 |
| Studio-miljö `production`, arbetsyta `croupier` | Produktionens id i databasraderna, oförändrat i `scoutgaming_main` |
| Databas `croupier_game` i `croupier-production`, roll `croupier_game` | Gammal data, raderas i [fas 5](plans/REN-PRODUKTION.md#fas-5-säkerhet-och-avveckling): produktionens databas före 2026-11-05; ingen tjänst ansluter dit. Schemat `croupier_game` i `scoutgaming_main` är något annat och behålls (`croupier_*` ovan). |
| Blob `croupier-media-private` | Gammal data, raderas i fas 5: produktionens medialager före 2026-11-05, frånkopplat |
| `apps/admin` (till 2026-11-07 `apps/studio`), Vercel-tjänsten `admin`, basePath `/admin-app` | Admin, Partnerportalen och lobbyn i samma app; adresserna är `/admin`, `/partner` och `/lobby` |
| `/admin-app/api/…` | Admins API-adress, samma som monteringen. `/api/admin/<åtgärd>` i Admins kod är Admins egen admin-namnrymd sedd utan basePath (`/admin-app/api/admin/<åtgärd>`), ingen publik adress ([CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#admins-adresser-admin-app-och-den-gamla-studio)) |
| `apps/studio` (till 2026-11-07 `apps/video-studio`), Vercel-tjänsten `studio`, basePath `/studio` | Studio, skapandeytan: sidan Ny dealer och biblioteket för snabblägets steg (avsnitt 9) |
| `/skapa/…`, `/snabb` | Studios adress till 2026-11-07 och den korta adressen till Ny dealer; leder till `/studio/…` respektive `/studio/snabb` tills vidare |
| Admins gamla vägar under `/studio/…` (`RETIRED_ADMIN_PATHS` i `apps/studio/next.config.mjs`) | Admins basväg till 2026-11-07; Studio-appen leder dem till `/admin-app/…` tills vidare, och `vercel.json` skriver om Admins gamla API-adress `/studio/api/…` (utom Studios `/studio/api/media/…`) till Admin utan omdirigering |
| `studio` i kod- och driftnamn: `croupier_studio`, `studio_jobs`, `scoutgaming-studio-worker`, `vercel-lab-ui`, `CROUPIER_STUDIO_*`, `STUDIO_WORKER_*` | Admins gamla kodnamn (Admin hette Studio i koden till 2026-11-07), inte skapandeytan Studio |
| `/admin/ny/…` och gamla Admins adresser | Leder vidare till Admins sidor (`apps/admin/lib/admin-old-addresses.mjs`) |
| `services/openclaw/lab`, `croupier-lab-director`, `croupier-lab-openclaw` | Talkedjans Director och Gateway |
| `services/studio-worker`, Render `scoutgaming-studio-worker`, roller `scoutgaming_main_worker` och `croupier_staging_worker` | Jobbmotorn (Studio-workern i kod och drift), tjänsten som kör Jobb; i UI heter det Jobb, aldrig worker |
| `services/moving-gpu-worker`, `services/moving-gpu-prep` | RunPod-workern för rörligt tal och dess förberedelse; rörligt tal är av i produktionen |
| `/control`, `/lab`, `/labb` | Redirect till Admin |
| `bo_*`, `bo_jwt`, `lab_session` | Admins inloggningskakor, namngivna efter den gamla backoffice-inloggningen och labbet; `/bo` är borta |
| staging, `k06-k07` | Preview. K06 och K07 var arbetspaketen som skapade miljön. |
| Vercel `scoutgaming-preview` | Previews webbplats, preview.scoutgaming.tech |
| Render `scoutgaming-preview-engine`, adressen `croupier-k06-k07-staging.onrender.com` | Previews spelmotor |
| Neon `scoutgaming-preview`, databas `croupier_staging`, roll `croupier_staging_app` | Previews databas |
| Studio-miljö `staging_k06_k07` | Previews id i databasraderna; ett nytt namn kräver datamigrering |
| Blob `scoutgaming-preview-blob` (tidigare `croupier-k06-k07-staging`) | Previews medialager |
| `STAGING_ADMIN_LOGIN_*` | Previews Admin-inloggning i den lokala `.env.local` |
| K0x, J0x, O0x | Gamla aktivitets-id; använd begriplig saktext i UI |
