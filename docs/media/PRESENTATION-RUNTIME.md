# Scoutgaming: lagring och uppspelning av presentationen

Det här är det tekniska kontraktet för hur dealerns media lagras, fryses vid publicering och spelas upp i spelet. Det beskriver vad koden på `main` gör i dag. Produktord står i [TERMINOLOGI](../TERMINOLOGI.md), användarsteg i [Studio-guiden](../../apps/admin/docs/README.md) och aktuellt restarbete i [NEXT-AGENT](../NEXT-AGENT.md). PR:er och nödvändiga driftkvitton bär daterade leveransbevis.

Kodens kontrakt går före texten. Källorna ligger i `packages/presentation/contracts/` (rena format och validering), `packages/presentation/server/` (publicering, frysning, urval), `packages/presentation/runtime/` (spelarens spelbild) och `services/game/` (spelmotorn och spelarens sida).

## Ansvar

| Del | Äger |
| --- | --- |
| Spelmotorn (Render `croupier-v3`, `services/game`) | Kort, sko, saldo, utfall, regler, tider och presentationsordningen. Den skriver presentationshändelser när ett spelsteg är committat. |
| Admin (`apps/admin`, Vercel) | Dealers, klipp, miljöer, bolag, spelbord, publicerade versioner och spelinställningar. Skriver bara via server-API:er med revisionskontroll. |
| Neon | Register: medieposter, dokument (projekt och administration), publicerade versioner, spelinställningar, ledger och journaler. |
| Vercel Blob (privat) | Mediebytes. Levereras bara via behöriga medierutter efter kontroll av ID, hash och storlek. |
| Spelarens sida (`services/game/public`, `packages/presentation/runtime`) | Visar det spelmotorn har bestämt, med det material den publicerade versionen har fryst. |

Presentationen påverkar aldrig kort, regler eller saldo. Ett klipp som saknas, inte laddar eller avbryts ger en synlig reserv (2D-kort, stillbild eller fast feltext), aldrig en annan dealers klipp eller en gissad ersättning. Ett valt klipp räknas inte som spelat förrän spelaren har kvitterat start, visad bildruta och slut.

## Mediaroller och versioner

Samma dealer kan förekomma på flera ytor med olika material. Ett porträttklipp bestämmer inte vilket klipp, bord eller vilken bakgrund spelet spelar upp.

| Yta | Konsument och bindning |
| --- | --- |
| Startsida | [Hero](../../apps/web/components/landing/hero-card.tsx) visar ett neutralt casinokort med länk till lobbyn och en separat fantasysida med uttryckligt vald marknadsföringsfilm. Dekorationen är inte en spelprofil. |
| Lobby | [Porträttkartan](../../apps/admin/client/lobby/lib/dealer-portraits.mjs) visar dealerns publicerade lobbymedia ur katalogen; annars visas namnet. Lobbyn visar bara katalogens dealers, inga handgjorda dealerbilder eller låsta teasers. |
| Admin: miljö | [Scenförhandsvisningen](../../apps/admin/components/admin/lib/scenes/scene-preview-media.mjs) läser sparat viloklipp och lager. |
| Blackjack | [Profilvalet](../../services/game/public/dealer-filmed-profiles.mjs) använder spelbordets frysta filmprofil och publicerade version, med kodregistrets profil som reserv. [Serverns filmval](../../services/game/presentation/filmed-deal-selection.mjs) binder den committade spelhändelsen till exakt tagning och klipphash. |
| Bord och bakgrund | [Lagertillgångar](../../packages/presentation/contracts/layer-asset-contract.mjs) har egna identiteter och roller. [Kompositionen](../../packages/presentation/runtime/presentation-composition.mjs) väljer bland annat geometri för det monterade bordets ID. Den publicerade versionen fryser kombinationen. |

Håll dessa versionsbegrepp åtskilda: **dealer-ID** identifierar dealern; **profil-ID och profilens formatversion** beskriver filmkalibreringens kontrakt; **medie-ID och hash** identifierar en tagning; **projekt-, paket- och spelkonfigurationsrevision** binder en sparad eller publicerad kombination. Dragan och PAOW har till exempel olika profiler men båda använder profilformat version 1. Personnamn eller suffixet `paow-v2` är ingen allmän kapabilitetsversion.

Kompositionsförmåga beskrivs av [kompositionskontraktet](../../packages/presentation/contracts/dealer-compositing.mjs), exempelvis alfa eller grönnyckling, och av separata lager. En historisk beskrivning som fullbildsfilm eller frilagd dealer är inte en ny personversion och återinför inte pensionerade dealers. Nya godkända lobbybilder eller spelklipp kräver ett uttryckligt materialval; det ena ersätter inte det andra automatiskt.

### V3-standard och materialversioner

Jakobs V3-standard beskriver kompatibilitet för dealerreferens, dealervideo,
bakgrund, bord och stol. Den är skild från varje materials `assetVersion`,
dealerns revisionsnummer och JSON-formatets `schemaVersion`. Kontraktet finns i
[media-standard-v3.mjs](../../packages/presentation/contracts/media-standard-v3.mjs).

Manifestet bär `standard: {id: "scoutgaming-media-v3", revision: 1}`,
`schemaVersion: 1`, materialets `kind`, `assetVersion`, hash, byteantal,
medietyp och verkliga bildmått. Video anger fps, bildrutor, längd och om ljudspår
finns. Scenplanet är 1920 × 1080 och V3:s videoplan använder 24 fps; en faktisk
transportbilds mått bevaras separat. En valfri affin transform binder det
bildplanet till scenplanet och måste vara inverterbar.

`binding.dealerVersion` binder en video till exakt referensversion, inte ett
personnamn eller dealer-slug. `tableId` binder möbelparet till bordets geometri.
`calibrationId` anges bara när en gemensam kalibrering finns belagd. Okänd
kalibrering utelämnas och ger **ej verifierad**. Recept och ursprungshash hör
till `provenance`; exporterade `passed`-fält accepteras inte som mätbevis.

`checkMediaStandardV3` jämför deklarationen med separat uppmätta fakta och
förväntade bindningar. Avvikelse ger **failed**, saknat underlag **unverified**.
Matchande tekniska fält bevisar inte läppsynk, geometri eller fysisk passning.
Placering av bord/stol kräver fortfarande granskning av den bundna miljön, utom
när bordsgrafikens manifest har en placering som är uppmätt för dealerns
filmbank (nedan): då blir kontrollen `placement` **passed** (*Uppmätt placering
för filmbanken PAOW (2026-11-05).*); en placering med `method: "förslag"` förblir
**unverified**.

Admins studioversioner fryser kandidater i `forge_dealers.profile.studioVersions`
med profilens jämför-och-byt-revision. Bilder lagras som oföränderliga privata
Blob-objekt; video använder det befintliga mediaregistret. Manifestets hash och
format måste höra till exakt valt material. Befintliga material utan V3-metadata
blir inte automatiskt kompatibla. Detta ändrar inga publicerade versioner eller
serverns val av utfall, kort, sko eller klipp.

Nya video-underlag måste sakna ljudspår. Servern verifierar Blob-filens hash,
läser spåren i en begränsad worker och fryser uppmätta bildmått och ljudstatus
med revisionen. MP4:s fasta bildruteplan ger även fps, antal bildrutor och längd;
`durationMs` följer den uppmätta CFR-planen, även för delar av en millisekund.
AV-budgetens separat uppåtrundade `endUs` ändras inte.
Saknad säker spåravläsning stoppar sparningen. WebM:s demuxer kan utelämna
spår och bevisar därför inte tystnad. Kopiering läser om originalet. Gamla
revisioner utan mätfakta behålls och får inte automatiskt godkänd kompatibilitet.

Privata bakgrunds-, bords- och stolsversioner lagras i samma Forge-profils
`studioMaterials`, med originalbytes i privat Blob. Ett manifest binds efter
serverns bildavkodning och hashkontroll. Samma materialversion får inte byta
bytes eller manifest. En sparad miljöversion fryser valda material och deras
manifest; stolens `tableId` jämförs med det valda bordets. Affina bildplan visas
i ordningen bakgrund → stol → dealer → bord. En AI-ritad stol (`role: chair` i
`POST /admin-app/api/layer-assets/generate`) får sitt manifest av servern över exakt
de WebP-bytes svaret bär; placeringen kommer från
[stolmallen](../../apps/admin/lib/filmed-chair-template.mjs) ur dealerns filmade
profil (`calibrationId` är profilens id) och `tableId` från anropet. Detta är underlagsvyn, inte
runtimekalibrering eller godkänd fysisk passning. Privata material läggs inte
automatiskt till i projektets spelbara `layerAssets`.

#### Standardbord per filmbank

En filmbank är en registrerad filmad profil
([registry.mjs](../../packages/presentation/contracts/filmed-profiles/registry.mjs)): de
landningar som flera dealers delar. `filmBankFor` ger en kodprofils eget id, en
studiokopias (`kind: "copy"`) `base` och den ärvda bankens (`kevin-paow-c7138759`,
`INHERITED_FILM_BANK_ID`) för en dealer utan profil; en uppmätt studioprofil (`kind: "measured"`) har
ingen bank. PAOW-banken delas av Vera, Orbit (robot) och de andra dealrarna ur samma tagningar; Kevins
egna har egna. Nya dealrar ur `/snabb` görs sedan 7 november på Standard 2 (`STANDARD_FILM_BANK_ID`,
`kevin-astrid2-99d6447b`, filmbanken astrid2-v1 med samma landningspunkter, kort, sko och bord A), och
deras kopia bär den banken som `base`.

Banken pekar ut sitt **Standardbord** med exakt bild: `tableStandard:
{tableSha256, label}` (exakt, okända nycklar nekas, även `alternatives`;
frånvaro = ingen standard). Det finns ett standardbord (Jakob 7 november):
**bord A** (`A-oliv-tryckt.png`, det djupa breda bordet J3 med tryckt filt,
sha256 `9b5cd545…` sedan K1 den 7 november: hel låg reling, inga mässingsändar,
helt ogenomskinligt; 2048 × 928), utan markerbricka och utan alternativ. Andra
bord (det olivgröna J3 utan tryck, det nordiska, `bord-3d-v2`) hör inte till
standarden. Nästa filmbank, Standard 2 (helkropp, grönt bord utan reling), är
planerad; bord A är standarden oavsett bank.
Hur bilden placeras står i dess eget V3-manifest, inte i banken: `kind: "table"`
får valfria `placements[]` (högst 8, en per `filmBank`) med `desktop`/`mobile`
`{table: {width, x, y}, dealer: {scale, x, y}}`, `geometry: {desktop, mobile}`
(en `blackjackTables`-rad utan `tableId`, med `autoScale` och `adjust`),
`measuredAt` (`ÅÅÅÅ-MM-DD`), `method` (`uppmätt` eller `förslag`) och valfritt
`dealerSplit: {y}`, `contactY` (kontaktraden som andel av dealerplanet) och
`note`. Värdena valideras med samma regler som en sparad miljö
(`validateCompositionSettings`). Sha256 och bytes binder placeringen till exakt
den bilden; en ny bildversion får ett nytt manifest, och eftersom samma
`assetVersion` inte får byta manifest kräver tillagda placeringar på ett redan
uppladdat manifest en ny materialversion.

[table-standard.mjs](../../packages/presentation/contracts/table-standard.mjs) möter
miljön: standardens bild söks i `project.layerAssets` på sha256, och manifestet
måste ha samma sha256, storlek, typ och mått som servern mätte vid uppladdningen.
Servern läser manifesten ur alla bankens dealers material och miljöversioner
(`GET /api/forge/<dealer>/studio/table-standard/<miljö>[/<bordsgrafik>]`, bara
läsning; `standard` och `bankStandard` är samma, eftersom det bara finns ett standardbord).
Admin lägger standarden i sitt eget utkast: en miljö utan förvald bordsgrafik och
utan egen placering (ingen `composition`, eller standardplanen och ingen
`blackjackTables`-rad) får bankens Standardbord (`tableStandard.tableSha256`,
aldrig ett annat bord som bara visas i förhandsvisningen) som tillåten och
förvald bordsgrafik, bordets och dealerns plan i båda formaten och raden för
bordet. En miljö med förvald bordsgrafik, egen placering eller bara ett förslag
rörs inte. **Återställ till standarden** sätter standarden när den är
bordsgrafiken i vyn (eller ingen är vald) och visas bara när något skiljer; radernas ordning räknas inte.
Bordets och dealerns plan delas av all bordsgrafik i miljön. Standarden sätter också
placeringens `dealerSplit` och tar bort miljöns om placeringen saknar den; publiceringen
kräver v48 som för all kontaktrad. Saknas bilden visas *Standardbordet är inte
uppladdat än*, saknas placeringen *Standardbordet saknar uppmätt placering för
den här filmbanken*. Inget av detta är visuell acceptans.

## Kort, marker och placering

I Admin: **Miljöer och material → öppna miljön → Redigera gemensam miljö → Kort och marker**. [Placeringseditorn](../../apps/admin/components/blackjack-scene-placement-editor.tsx) redigerar kort- och insatsplatser, skala och ankare; [kompositionspanelen](../../apps/admin/components/admin/tools/composition-panel.tsx) sparar `composition.blackjackTables` per bord-ID, separat för mobil och dator.

**Bordsstandarden (v55, Jakob 7 november).** En standard, [table-standard.mjs](../../packages/presentation/contracts/table-standard.mjs) (`TABLE_STANDARD`), som Admin, spelet och /snabb läser: sju insatsrutor i alla format (även stående mobil), J3-borden kontaktrad 0,3925, spridningen 1,7, filmbankens reling (rad 737 av dealerns 1920, /snabbs `FILMBANK_BORDSKANT`), J3-bordets kontur och detaljens plats (skon ur filmbanken; ingen markerbricka, Jakob 7 november). En tabellrad sparad med tre mobilplatser (rutorna 3–5) godtas fortfarande och visas med sju: `blackjackLayoutSeats` i [composition-settings.mjs](../../packages/presentation/contracts/composition-settings.mjs) behåller de tre och härleder de fyra andra ur datorns sju med samma relativa lägen (minsta kvadrat över rutorna 3–5), så publicerade bord får sju utan ompublicering. Nya rader och manifest skriver sju, och en telefon ger varje ruta minst 44 px tryckyta (rutans del av bredden, högst 98 px). Väljaren *Bordsvy* är borta.

**Bordets kontur (v55).** `blackjackTables[].contour` är relingens överkant som polylinje `[[x, y], …]` (2–16 punkter, x stigande, andelar av bordsbilden). J3-bordets (2048 × 928, uppmätt på alfan) skrivs på raden när Standardbordet läggs på i Admin eller av /snabb. I en miljö med kontaktrad följer kompositören konturen i stället för den raka raden: punkterna räknas om till dealerplanet för det bord som visas (`contourOnDealer` i [compositor.js](../../packages/presentation/compositor/compositor.js), en uniform-array i shadern och samma kurva per kolumn i CPU-reserven). Kroppen ovanför relingen står bakom bordet; armar och händer på relingen och filten ritas framför. Utan kontur, utan visat bord eller utan kontaktrad gäller den raka raden som tidigare. Scenbilder och lobbyexporten delar fortfarande på den raka raden. En miljö som lagts på före konturen räknas inte som standarden; **Återställ till standarden** i Admin skriver den.

**Spridning (v53).** Filmens landningar ligger inom dealerns räckvidd, ungefär en tredjedel av ett djupt bord. `autoScale.adjust.spread` (1–3, utan fältet 1) flyttar på dator rutorna utåt från dealerns mitt, och korten följer med på samma sätt som på mobil, så ytterkorten hamnar längre ut än där handen stannar. Mobilen har egna rutor och påverkas inte.

**Detaljer (v52, markerbrickan v55).** En scen kan ha små föremål som hör till filmen: skon och markerbrickan (`bricka`). Bordsstandarden har bara skon (Jakob 7 november): brickan framför dealern täckte armarna och händerna på relingen, och spelarens marker är gränssnitt. Typen `bricka` finns kvar, så en scen som redan har en brickdetalj är giltig och kan behålla, flytta eller ta bort den, men den erbjuds inte och **Återställ till standarden** lägger inte dit den. Materialet har rollen `detail` och väljs på scenens sida. `composition.details` är `[{kind, assetId, x, y, width, behind?}]`, en rad per typ i ritordning (brickan före skon, `detailsInDrawOrder`), och x, y och bredd är andelar av dealerplanet, så detaljen står rätt mot filmen i båda format. Kompositören ritar detaljerna efter bordet och före dealerns främre pass, så armar och händer under konturen hamnar framför brickan och skon.

**Detaljlager: skon bakom dealern (v57, Jakob 7 november).** En detaljrad med `behind: true` (bara `true`; utan fältet framför som förut) står mellan bordet och dealern, som filmens egen sko: hennes arm och hand går framför skon när hon drar ett kort, och ett kort som spelet ritar kan komma ur skons öppning. Standardens sko har fältet (`SHOE` i [registry.mjs](../../packages/presentation/contracts/filmed-profiles/registry.mjs), `TABLE_STANDARD.shoe`), och Admins scensida skriver det när skon väljs. Med dealern delad vid relingen (`dealerSplit`, utan `tableFront`) ritas en sådan detalj hel före hennes kropp, som täcker den, och igen nedanför relingen efter bordet, på sin plats bland detaljerna: på filten, under korten, kontaktskuggan och hennes händer (`detailPasses` i [geometry.js](../../packages/presentation/compositor/geometry.js); WebGL med delningens handpass på detaljens egna pixlar och relingen avbildad på dess ruta, Canvas2D med en klippning längs relingen, `belowRail`). Utan delning ritas dealern i ett pass efter alla detaljer, och med `tableFront` står alla detaljer framför henne, båda som förut. Scenstillbilden ([scene-still.mjs](../../packages/presentation/runtime/scene-still.mjs), med `details`: detaljbildernas storlekar) ger samma lager med `rows` från kontaktraden och nedåt; Admins scenkort, Admins förhandsvisning på *Bordets plats* (samma kompositör, med scenens detaljbilder) och miljöbildens export ritar därmed skon som spelet. En äldre motor nekar nyckeln, så Admin sparar den först när motorn annonserar v57; ett fryst paket utan fältet ritas som förut. Platsen kommer ur standarden (`standardDetails` i [table-standard.mjs](../../packages/presentation/contracts/table-standard.mjs): skon ur filmbanken i [registry.mjs](../../packages/presentation/contracts/filmed-profiles/registry.mjs)) och typerna ur [scene-details.mjs](../../packages/presentation/contracts/scene-details.mjs). Filmens egen sko är nyckelfärgad och försvinner, och dealerklippet är stående, så det ser aldrig skons bakre del. Skons bild ritar därför hela skon, opak med sin egen alfa (ingen nyckel, mask eller delning). Platsen går att justera per scen utan kodändring: scenens sida i Admin visar *Vänster*, *Uppifrån* och *Bredd* i procent av dealerns bild för en vald detalj, och ett nytt materialval (en ny skobild) behåller scenens plats; *bakom dealern* följer standarden. Lobbyn ritar inga detaljer.

**Talbanken på dealern (v58, 9 november).** `dealers[].movingSpeech` ([kontraktet](../../packages/studio-registry/server/moving-speech-registration.mjs)) är dealerns serverägda talbank för rörligt tal: manifestposten (samma form som ett värde i `CROUPIER_MOVING_SPEECH_BANK_RECORDS`), arkivets hash, källmängden, `enabled`, jobbet och tiden. Bara jobbet talbank skriver fältet ([workerns guide](../../services/studio-worker/README.md#talbank)); projektets PUT bär över det och nekar en ändring. En äldre motor nekar nyckeln, så Admin sparar den först när motorn annonserar v58. Fältet fryses aldrig in i ett paket: de frysta dealerraderna väljer sina fält och nekar okända.

**GPU-platsen på dealern (v59, 11 november).** `dealers[].movingEndpoint` ([kontraktet](../../packages/studio-registry/server/moving-speech-registration.mjs)) är dealerns serverägda plats för rörligt tal: endpointen hos RunPod, mallen, jobbet och tiden, utan release och talbank. Motorn och Admin läser den före miljövariabeln `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` ([GPU-platsen i dealerns rad](TAL-KALLOR.md#gpu-platsen-i-dealerns-rad)). Bara Admins mottagning från jobbtjänsten skriver fältet (`POST /admin-app/api/jobs/<id>/talplats`); projektets PUT bär över det och nekar en ändring. En äldre motor nekar nyckeln, så Admin sparar den först när motorn annonserar v59. Fältet fryses aldrig in i ett paket.

**Dealerns kontaktrad (v48).** Valfria `composition.dealerSplit: {y}` (0 < y < 1) är raden där dealerns midja möter bordskanten, som andel av hennes 16:9-aktörsplan uppifrån efter inramningen (med standardinramning källraden genom källhöjden, Vera 739/1920 = 0,385): kompositören ritar då kroppen ovanför raden bakom bordet och händerna under den framför, och lobbybildens export delar dealern på samma rad, medan `tableFront: true` och roulettens handregion går före och en miljö utan fältet ritar hela dealern framför bordet som tidigare. Bordets placering bär raden, och den gäller dealers vars film har filmbankens inramning: de djupa J3-borden har 0,3925, relingens underkant mot filten, så allt av dealern ovanför relingen står bakom bordet och händerna ligger på filten. En dealer vars film står annorlunda (genererad film kan driva) behöver egen plan och egen rad i sin miljö; Admin har ännu inget reglage för raden.

[Den gemensamma layoutmotorn](../../packages/presentation/runtime/game-overlay-layout.mjs) beräknar positionerna mot kompositörens `referencePlane()` (bordets ritade rektangel). [Enspelarens gränssnitt](../../services/game/public/game-interface.mjs) och [det delade bordets presentation](../../services/game/public/shared-room-presentation.mjs) använder dem för klientens kort/marker och klickytor. Overlayens kompaktläge (`isStandingPhone`) är stående telefon: liggande iPhone (`isLyingPhone`, `touchRow`) är kompositörens desktopscen och sprider inte de sju tryckytorna över letterbox; dess rutor behåller datorns rad och flyttas bara isär till `TOUCH_ROW_PITCH_PX` (44 px finger + 6 px) kring sina platser, så raden står kvar mitt på bordet. HUD och meny behåller `(max-width: 860px)`. Filmens landningsprofil och serverns kort-/insatstillstånd är separata underlag; CSS är inte ensam källa för koordinaterna.

## Medieidentitet

Varje klipp är en medieport i `croupier_studio.media_records`, validerad av `validateStudioMedia` (`packages/studio-registry/server/storage-contract.mjs`):

- `id` (UUID), `sha256`, `size`, `contentType` och Blob-`pathname`. Identiteten är UUID **och** SHA-256; ett namn, en etikett eller ett filnamn är aldrig identitet. Lika namn är skilda poster.
- `classification`: `dealerId`, `eventId` (fack), `kind` (`idle`, `action`, `speech` …), `role` (standard eller alternativ), `situation`, `familyId`, etikett och noteringar, samt `recordedSpeech` för talade repliker.
- Valfritt `mediaTiming` (se nedan) och `deletion` (papperskorg, bara för arkiverade poster).

Registret tar bara emot `video/mp4` och `video/webm` (upp till 128 MiB). MP3, WAV och PNG kräver separat schemastöd och får inte beskrivas som fungerande intag. Bilder och videor för lager (bakgrund, bord) är separata lagertillgångar enligt `packages/presentation/contracts/layer-asset-contract.mjs`: PNG, JPEG, WebP, MP4 eller WebM, 16 byte–128 MiB, heltalsmått 1–16 384 px.

Uppladdning går via privat Blob-grant, återläsning av SHA-256 och autentiserad commit med revisionsskydd. En osäker commit körs inte om automatiskt; den stäms av mot biblioteket. Ändrade bytes är ett nytt klipp och ogiltigförklarar tidigare mätning, talgranskning och visuellt godkännande. Astrids presentationsbank, mediefamiljer och bevarade bankoriginal (`retainedBank`) är borttagna ur koden; registret godtar bara uppladdade medieposter.

Runtime läser metadata enbart från Neon: `runtime_media_catalogs` (layout, Blob-index, presentationsmanifest och de publika JSON-originalens exakta text, under miljö och arbetsyta) och `speech_reply_records` (svarsbibliotekets metadata). Saknad eller felaktig katalog ger fel, aldrig ett tyst tomt register eller en lokal filreserv. Presentationsmanifestet är alltid den tomma presentationen (`source: 'scoutgaming-empty'`, inga familjer eller poster); en katalog som bär den gamla låsta banken är ogiltig. Uppladdade klipp läses bara från det sparade registret. Bara den helt tomma katalogen får sakna filer. `media/layout.json`, `media/blob-index.json` och `media/catalog/*.json` är källor för uttryckligt authoring- och importarbete (`ops/neon-studio/runtime-media-import.mjs` med förberedelse, läsande plan och uttrycklig apply); de är inte produktens register. Dekorativa lobbyfilmer under `apps/admin/client/lobby/public/videos/` är UI-resurser i Git, inte spelmedia.

Webbbygget distribuerar spelarkod och stilar, aldrig den pensionerade lokala talförteckningen `/speech-media.json`. Inspelade repliker för aktiva dealers följer det sparade videoregistret och spelbordets låsta publicerade version.

## Inspelat tal med bild och ljud i samma MP4

En talad replik är en MP4 med ett videospår och exakt ett ljudspår. Kontraktet är `recordedSpeech.schemaVersion: 2` med `sourceKind: 'embedded-mp4-av'` (`packages/presentation/contracts/recorded-speech.mjs`). Identiteten binder `dealerId`, `lineId` (replik), `takeId` (tagning), `language`, `exactText`, `videoSha256`, `fps`, `frameCount`, `videoTrackId`, `audioTrackId` samt `entryPose` och `exitPose`. Ingen separat ljudfil, indexfil eller kalibreringshistorik behövs. Repliken får vara högst 120 sekunder.

Två oberoende statusar:

- **Källa** (`source.status`): börjar som `pending`. Servermätningen (`saveMediaTiming`) verifierar Blob-bytes, videospåret och det enda ljudspåret och stämplar `verified-embedded-av` med autentiserad aktör, serverns UTC-tid och exakt identitet i samma CAS- och audittransaktion. Vanlig klassificering kan bevara beviset men inte skapa, flytta eller återspela det. Ändrad identitet kräver `pending` och ny mätning.
- **Granskning** (`review`): AV-bedömningen. Människans skrivare är `POST /api/videos/speech-review` (dealerns Klipp → talfacket: **Godkänn tal**, **Underkänn**, **Ta bort bedömning**) med `id`, `sha256`, `dealerId`, `lineId`, `language`, `expectedIdentity` och `verdict` (`approved`, `rejected` eller `null`). Den kräver Admin-session, samma origin och scope, och godkännande kräver `verified-embedded-av`. Felkoder: 409 `studio_speech_source_unverified`, 409 `studio_speech_identity_changed`, 404 `studio_speech_take_missing`. Bytes, hash, källbevis och mätning ändras aldrig av granskningen.
- **Talkedjans automatik** (Jakob 2026-11-07: inget talklipp ska vänta på ett klick): en v2-tagning vars källa och granskning båda är `pending` godkänns av servern i samma transaktion som Mät speltid (`POST /api/videos/measure-timing`) stämplar `verified-embedded-av` (`recordedSpeechAutoApproves` i [recorded-speech.mjs](../../packages/presentation/contracts/recorded-speech.mjs), `reviewRecordedSpeech` med `automatic`). Granskaren (`review.by`) är `Talkedjan` och auditraden bär den inloggade aktören; Admin visar tagningen som **Klar**. Bara bakade tagningar bär v2 (talköraren, `tal-upload.mjs`, robotimporten); Admins egen uppladdning till ett talfack har inget talkvitto och berörs inte, och filmade v1-tagningar granskas för hand. En tagning som redan har en bedömning, eller vars källa redan är verifierad (till exempel efter Ta bort bedömning), godkänns aldrig av en ny mätning.
- **Talfackets standard för talkedjans tagningar** (`recordedTakeTakesSpeechSlot` i [speech-slot-bindings.mjs](../../packages/presentation/contracts/speech-slot-bindings.mjs)): standarden är ett klipp per dealer och replik, utan språk. En godkänd tagning tar den när facket är tomt eller standarden är en tyst gest, en underkänd, borttagen, oläsbar eller ogiltig tagning, eller en tagning på samma språk vars källa verifierades före den nya (en äldre körning). En standard på ett annat språk, en tagning från samma eller en nyare körning, en filmad tagning och ett klipp utan talkvitto som någon valt för hand står kvar. Talköraren sparar kopplingen i projektet (samma `PUT /api/project` som Sätt som standard); spelborden får den när spelbordet publiceras. Snabbimportens kopplingssteg lämnar ett talfack orört när standarden är en inspelad tagning som inte är underkänd, så en omimport lägger inte tillbaka den tysta gesten.

Ordinarie uppspelning kräver godkänd granskning. Den uttryckliga repetitionsvägen (`rehearsal`) får använda verifierad källa med väntande granskning. Underkänd eller omätt källa blockeras alltid. Publicerade versioner behåller sin granskning tills en ny version publiceras.

Det äldre `recordedSpeech` v1 (separat ljud, index, kalibrering, `audioDelayMs`) behåller sin betydelse för befintliga poster. Ny v2-metadata, även `pending`, kräver runtimekapabilitet **v30** (`recordedEmbeddedAv: 'embedded-mp4-av-v2'`), också för publicerade versioner, publicering och livscykeländringar som bevarar materialet.

Text, ljud, bild, bildindex och godkännande hör ihop. Använd aldrig ungefärlig klipplängd, en loopad mening eller en fristående munanimation som ersättning. Hash, vågform, första munrörelse eller ett testpass bevisar inte läppsynk; talkedjans automatiska godkännande är Jakobs beslut att lita på bakningen, och en tagning han inte vill ha underkänner han i Admin.

Bakade tagningar från snabbkedjan ([talkedjan](../../services/studio-worker/README.md#tal)) har MuseTalks mun på exakta rutor ur dealerns bank: VILA-rutan ur grundloopen i början och slutet och däremellan dealerns tal-kropp, ett eget genererat klipp med stängda läppar som är registrerat som manuell vilovariant och aldrig spelas av sig själv. Tagningarna laddas upp som alternativ med granskning `pending`, godkänns automatiskt när Mät speltid verifierar källan och blir talfackets standard enligt regeln ovan.

## Tyst gestklipp i talfack

Ett blackjacktalfack kan hålla ett tyst gestklipp i stället för en inspelad
replik: dealern gör en gest, till exempel hyschar. Det är en synlig platshållare
som senare kan få egen logik. Fack kan blandas fritt; ett fack kan ha godkänt tal
och ett annat en gest. Ett fack utan både tal och gest spärrar publiceringen som
tidigare (`native_material_speech_slot_missing`).

- **Datamodell.** Klippet är en vanlig talvideo (`kind: 'speech'`, exakt
  `eventId`/`situation` för facket) med `classification.silentGesture: true` och
  utan `recordedSpeech` (`video-intake.mjs`; `silentGestureForVideo` och
  `speechSlotClipAdmitted` i `speech-slot-bindings.mjs`). Klassningen binder
  posten till ett fack, och en post kan vara standard i högst ett fack. Samma
  gest i tio fack är därför tio poster med samma bytes: ladda upp eller
  registrera filen en gång per fack. Ingen ny pekare från
  facket till klippet behövs, och fackets standard väljs som förut
  (`bindSpeechSlotStandard`).
- **Publicering.** Grinden (`native-room-game-material.mjs`) godtar gesten i
  stället för godkänt tal. Inget språk, ingen tagning, inget godkännande och
  ingen pose kontrolleras. Gesten ska börja och sluta i VILA, men det kontrolleras
  inte eftersom talklipp saknar posemetadata. Klippet måste vara uppmätt och sakna
  ljudspår (`native_material_gesture_audio`). Dess uppmätta längd räknas i
  talbudgeten (`speechUs`, `placebets`, `leadMs`) och i planens tidsbudget
  (se [planens tidsbudget](#spelinställningar-och-materialbindning)) precis som en inspelad replik.
  Spelregler, slump, kort och pengar ändras inte.
- **Uppspelning.** Spelbordets talklipp (`native-room-speech-clips.mjs`, planens
  `speechTake`) och POST select tar med gesten. Projektionen till webbläsaren bär
  `silentGesture: true`. Klienten (`local-presentation.mjs`) spelar gesten
  ljudlöst även när ljudet är på. Ingen ljudspärr, ingen ljudknapp och inget
  klick behövs, och ljudreglaget slår aldrig på gesten. Steget slutar när filmen
  är slut. Mellan händerna laddas varje gestfil i förväg en gång, efter replikerna.
  Gesten saknar repliktext, så ingen text visas. Spelets talfack visar i dag ingen
  textning för inspelade repliker heller.
- **Admin.** Ett talfack godtar gesten som standard (`speechSlotVideoFits`).
  Rumsutgivningens kvitto visar facket som "tyst gest" utan krav på godkännande.
  Det finns ännu inget reglage i Admin för att märka en film som gest. Fältet
  sätts i klassningen vid uppladdning eller registrering. Röst och tal visar
  gesten som "Tyst gest · inget tal att granska".
- **Kapabilitet.** Uppladdning, klassning, sparning och publicerade versioner med fältet
  kräver v45 på Render. Äldre läsare nekar fältet.

**Gesten håller inte bordet.** Jakobs beslut 6 november 2026: ett fack vars standard är ett tyst gestklipp
och inget inspelat tal tar ingen tid i en spelplan. `nativeRoomSpeechDurations` svarar 0 för facket, planen tidsätts som
en plan utan tal och koordinatorn sparar repliken i `silentLines` med planens budget. Klienten får händelsen med
`silent: true`, hoppar över filmen och skickar bara lagerhändelsen `speak.<replik>`. Har en annan replik i planen ingen
mätt längd får den repliken tilläggstiden i [planens tidsbudget](#spelinställningar-och-materialbindning), och gesten hoppas ändå över. Betfönstrets `placebets` spelar som förut bredvid öppna kontroller.
En enkel runda med Orbit gick från cirka 25 s till 12 s bunden väntan.

## Dealer kommer in / går ut (helscensklipp)

Klippkartan har ett eget kort med två fack, **Dealer kommer in** och **Dealer går
ut**, på dealerns linje `transition.scene` (`enter`, `exit`). Klippen är
helscensklipp i 16:9 med miljön inbakad (Jakobs beslut 4 november 2026: Kevins
`kevin-enter-palma` och `kevin-exit-palma`, 1920 × 1080, 192 rutor), inte
frilagda dealerlager. Tomma fack spärrar varken spel eller publicering;
mannen i blått saknar båda.

- **Fack och projekt.** Facket är ett uppskjutet seedfack
  (`seed-events.mjs`): klippkartan visar det ur seeden (`catalogEvents`) även
  när projektet saknar händelsen, och `ensureSeedEvent` lägger in händelsen med
  en standardlinje per aktiv dealer först när ett klipp binds (`bindClip`).
  Arkiverade dealers snapshot rörs inte (en vanlig projektsparning får inte
  ändra `dealerTrash`); valideringen och återställningen kompletterar deras
  linjer (`withDeferredSeedLines`). Ett sparat projekt utan facket förblir
  giltigt och läses inte om; nya projekt får det inte automatiskt. Varje riktning sparas som fackets
  standard på linjen (`<dealer>.transition.scene.slot.enter|exit`), som
  skoövergångarna. Ingen körregel, inga alternativ.
- **Klassning.** `eventId: 'transition.scene'`, `kind: 'action'`, `situation`
  `enter` eller `exit` och `compositing: {mode: 'opaque'}`; skrivningen sätter
  alltid opak (`video-intake.mjs`). Grön nyckling, alfa, `framing`, `sourceFit`
  och poskedja nekas: klippet ritas över hela spelbilden och mäts inte som
  dealerlager. Filnamn med `enter`, `entre`, `kommer-in`, `exit`, `utgang`,
  `gar-ut` m.fl. föreslår facket (`clip-naming.mjs`); intaget sparar opakt utan
  att fråga efter grön bakgrund. Publiceringsgrinden mot opak dealervideo
  (`frozen-presentation-capture.mjs`) undantar facket. Facket gäller blackjack;
  en pose som exportören satt på klippet (Dealer Factorys `TOM`, dealern utanför
  bild) nekas som poskedja, aldrig som roulettemedia. Intaget och grinden
  kontrollerar inte måtten: ett opakt dealerplansklipp (1080 × 1920) godtas
  tekniskt men ritas då grönt över hela spelbilden. Bind bara helscensversionen
  i 1920 × 1080.
- **Dealerplansklipp på grön skärm (capability v54).** Facket tar sedan
  2026-11-07 också ett klipp med dealerns gröna nyckel
  (`compositing.mode: 'green-screen'`, `isSceneTransitionDealerPlane` i
  `scene-transitions.mjs`): snabblägets Till bord / Från bord, 16:9 med dealern
  i dealerplanets inramning och en tom grön ruta i ena änden. Intaget behåller
  nyckeln; `framing`, `sourceFit`, alfa och poskedja nekas fortfarande. En sådan
  post kräver v54 (`sceneTransitionDealerPlane`) före registrering och
  publicering (`presentation-runtime-readiness.mjs`), eftersom en äldre motor
  nekar nyckeln på posten och en äldre spelare skulle rita det gröna klippet
  över bordet. Snabbimporten lägger in och binder paret i ett eget sista steg
  (`snabb-import.mjs`, steget `scene`); en äldre motor ger en varning, och
  dealern blir klar utan paret.
- **Publicering.** Materialproducenten (`native-room-game-material.mjs`) godtar
  ett bundet klipp som är uppmätt och saknar ljudspår
  (`native_material_scene_audio`); det ingår i den publicerade versionens media men i ingen plan
  eller tidsbudget. En fryst post som inte är fackets standard nekas
  (`native_material_take_unrecognized`). Den publicerade versionen bär facket bara när linjerna
  finns (`frozen-dealer-playback.mjs`).
- **Uppspelning.** Spelbordets konfiguration (`frozen-dealer-presentation.mjs`)
  bär `sceneTransitions: {enter, exit}` med id och hash eller `null`; klippen
  ligger i `inventory` som övriga poster. Spelaren
  (`local-presentation.mjs`, `playSceneTransition(direction)`) spelar ett
  dealerplansklipp (grön nyckel, v54) genom dealerlagret med kompositionens läge
  `transition`, nycklat som vilan över bakgrund och bord, så att den tomma gröna
  änden lämnar det tomma bordet; kvittot bär `plane: 'dealer'`. Ett opakt
  helscensklipp spelas ljudlöst med kompositionens läge `scene`: kompositören
  (`presentation-composition.mjs`) döljer bakgrund och bord, stänger av
  nycklingen och ritar klippet kant i kant över hela spelbilden
  (`drawFullSceneFrame`, stage identitet, täcker spelbilden i båda
  orienteringarna) medan kortplanet behåller vilans geometri; `#scene` får
  `data-presentation-clip-mode="full-scene"`. Klippet äger spelbilden som en
  handling: `state()`-anrop under uppspelningen startar inte om vilan. Efter
  entrén återtar vilan dealerplanet; efter utgången hålls den tomma spelbilden tills
  dealern kommer in igen eller ett spelsteg behöver dealern vid bordet. En
  entré utan klipp (tomt fack, dold flik) tar ändå tillbaka en dealer som gått.
- **Utlösare.** Det delade bordet startar klippen ur ögonblicksbilderna
  (`shared-room-scene-transitions.mjs`, inkopplad i
  `shared-room-presentation.mjs`): när bordet stått utan spelare
  (`snapshot.players` tom) i 30 s (`EMPTY_TABLE_EXIT_MS`) spelas utgången, och
  när ett bord som dealern lämnat får sin första spelare spelas entrén. En
  spelare som sätter sig under utgången får entrén direkt efter den. Varje
  sidas egen klocka räknar; inget skickas till servern. Utan klipp spelas
  ingenting och dealern står kvar som förut. Enspelarbordet startar inga
  helscensklipp.
- **Dealerbyte (Jakob 7 november).** När en ny publicerad konfiguration ger
  bordet en annan dealer spelar den avgående dealern sin utgång (Dealer Out,
  högst 12 s, `DEALER_OUT_MS` i `shared-room-app.mjs`) innan dess media
  stängs, och nästa dealer monteras borta från bordet (`arriving`) och
  kommer in med sin entré (Dealer In). Saknas entrén står den nya dealern vid
  bordet direkt. Samma dealer i en ny konfiguration går varken ut eller in.
- **Kapabilitet.** Händelsen, linjerna (aktiva, arkiverade och frysta) och
  klassningen kräver v46 på Render. Äldre läsare nekar dem.
- **Grön skärm från /snabb (på väg).** Jakob 6 november 2026: klippen ska vara
  dealerklipp på grön skärm i dealerlagret, så att samma klipp passar alla
  scener. Snabbjobbets dealersteg gör dem (`tillbord.mjs` i workern: 16:9,
  1920 × 1080, med dealerplanet centrerat i bildens höjd och grön kant åt båda
  sidor, så att klippet fyller dealerns 16:9-plan och dealern går ut genom
  bildens kant; VILA i ena änden, tom grön ruta i den andra). Tills intaget godtar grön
  nyckling i facket och spelaren ritar klippet genom dealerlagret i stället för
  kant i kant ligger de bara i leveransen och klippkartans JSON
  (`frivillig: true`); importen lägger inte in dem i Admin.

## Lobbymedia (lobbyns dealerkort)

Lobbyn visar ett kort per publicerad dealer vid det valda spelbordet, med en
stillbild och en kort tyst loop. De härleds automatiskt ur dealerns grundloop.
De tidigare handgjorda lobbybilderna och låsta teaserkorten är borttagna. En
dealer utan lobbymedia visas med sitt namn, aldrig med någon annans bild.
Härledningen är ingen visuell acceptans.

- **Härledning.** Admin frågar spelmotorn (`POST /api/studio-lobby-media`,
  `services/game/studio/studio-lobby-media.mjs`, samma Studio-session som
  klippassningen) med grundloopens id, hash och revision. Motorn
  (`packages/presentation/server/lobby-media-derivation.mjs`, ffmpeg) läser
  dealerns kopplade grundloop, mäter första rutan (`measureFrame`: hjässa och
  hals) och tar ett kvadratiskt utsnitt kring huvud och skuldror
  (`lobbyCropFor`, 62 % av kortsidan). Friläggningen är produktens egen nyckel
  (`keyAlpha` som `lut2`) med kompositörens kantbehandling, så dealern ser ut
  som vid bordet: masken i full utsnittsupplösning mjukad med kompositörens
  femtappskors, 30 % choke inom 3 px från skärmen, kantfärgen uppblandad ur
  skärmens färg (annars blir håret brunt i kanten) och grönt spill klämt
  (G högst max(R, B) + 0,02 inne i dealern, högst medelvärdet av R och B där
  hon är genomskinlig). Stillbilden är PNG 720 × 720 med alfa, så lobbyns
  miljö syns genom håret utan vit eller grön rand. Loopen är MP4 540 × 540,
  högst 4 s, utan ljudspår, med dealern över vit duk och hård kant; lobbyn
  nycklar duken vitt (`dealer-key-filter.tsx`, en pixels choke, ingen
  stängning som fyller hårglipor med vita block). Dealerns egna färger går
  mjukt ned under nyckelns tröskel (`LOBBY_WHITE_KNEE`: högst 240 av 255), så
  en vit skjorta skärs aldrig bort. Motorn skriver inget: filerna svaras som
  base64 med mått och fakta. Lobbymedia som skapades före ändringen har JPEG
  över vitt och grön kant kvar tills någon trycker **Skapa om lobbymedia**.
- **Lagring.** Admin (`POST /admin-app/api/dealers/lobby-media`,
  `apps/admin/lib/dealers/dealer-lobby-media-api.mjs`) kontrollerar att källan
  är dealerns kopplade grundloop, lagrar filerna i privat Blob under
  `croupier/media/portraits/` som material med rollen `portrait`
  (`layer-asset-contract.mjs`; aldrig uppladdningsbar för hand, aldrig ett lager
  eller en miljös lobbybild), läser måtten och ljudfakta ur de lagrade byten
  (`inspectLayerMedia`) och binder dealern: `dealers[].lobby = {still, loop,
  source: {id, sha256}}` (`lobby-media.mjs`). Källan gör att Admin ser när
  grundloopen bytts (`lobbyMediaStatus`: saknas, aktuell, inaktuell). Dealerns
  tidigare lobbymedia arkiveras (Material › Arkiverat); publicerade spelbord visar
  de nya efter nästa publicering, tills dess namnet om de gamla inte längre
  finns i biblioteket.
- **Admin.** Grundloopens kort i klippkartan har avsnittet **Lobbymedia** med
  läget och knappen **Skapa lobbymedia ur grundloopen** / **Skapa om**.
  Saknad eller inaktuell lobbymedia skapas en gång per dealer och grundloop
  utan att någon frågar när kartan öppnas med sparat utkast; ett osparat
  utkast väntar (bindningen görs med CAS på den sparade revisionen).
- **Snabbjobbet.** En dealer från /snabb får lobbymedia redan vid importen:
  workern härleder dem ur leveransens grundloop med samma
  `deriveLobbyMediaFiles` (steget klippkarta, `lobbymedia.json` i jobbets mapp),
  och importen (`snabb-import.mjs`, fasen `lobby`) lagrar och binder dem med
  `createLobbyMediaBinder` i `dealer-lobby-media-api.mjs`: samma källprov,
  inspektion, CAS och städning, med kedjans aktör i stället för en session.
  Saknas eller nekas filerna blir importen ändå klar med en varning.
- **Automatiskt på servern.** En dealer som får sin grundloop och saknar
  lobbymedia får dem utan att någon trycker eller har klippkartan öppen. När
  en projektsparning (`PUT /admin-app/api/project`) ger en dealer en ny
  grundloop (standardvarianten i `idle.ready`), eller en klassning
  (`POST /admin-app/api/videos/classify`) gör ett klipp till dealerns
  `idle.ready`, kör Studio-servern samma väg som knappen efter svaret (Next
  `after()`). Den frågar spelmotorn med den sparande administratörens
  session över den privata ingången
  (`apps/admin/lib/dealers/lobby-media-engine.mjs`: `CROUPIER_BACKEND_ORIGIN`
  och ingångshemligheten, som `studio-game-authority.mjs`) och binder genom
  `dealer-lobby-media-api.mjs` med samma källprov, lagring, inspektion, CAS
  och städning. Körningen väntar 10 s så att en öppen klippkarta hinner
  först, försöker en gång till om motorn är upptagen och binder bara om
  dealern fortfarande saknar lobbymedia. Befintlig lobbymedia, aktuell eller
  inaktuell, ersätts aldrig automatiskt. En misslyckad härledning, lagring
  eller inspektion lämnar varken bindning eller filer och loggas med dealer
  och kod. Kvittot är sparningen: projektets journal (`document_history`,
  `audit_events` `save_document`) bär föregående värde med administratören
  som aktör, och materialen heter `<Dealer> · lobbybild v<n>` och
  `<Dealer> · lobbyloop v<n>`.
- **På begäran och för befintliga dealers.**
  `POST /admin-app/api/dealers/lobby-media/auto` med `{dealerId, dryRun?}`
  (samma Admin-session och origin som knappen) gör samma sak direkt och
  svarar med läget (`missing`, `current`, `stale`, `unavailable`) och, när
  något skapades, materialen; `dryRun` läser bara. Importskript och en
  framtida knapp använder det. Verktyget
  `node tools/lobby-media-auto.mjs --origin <origin> --operator <bolag>
  --env-file .env.local --user-env <NAMN> --password-env <NAMN>` listar
  dealerna vid bolagets publicerade spelbord och deras läge (provkörning är
  förval). Med `--apply` skapar det de saknade, en dealer i taget, och
  namnger spelborden som behöver publiceras om innan lobbyn visar dem.
- **AI-lobbybild (förberedd, inte byggd).** En stiliserad lobbybild kan
  senare ersätta den härledda med knappen **Skapa lobbybild med AI** i
  dealerns designpass, utan ny motorkapabilitet eller nytt fält. En ny
  staff-route föreslår 1–3 bilder och sparar inget, som **Skapa bakgrund med
  AI** (`ai-background-api.mjs`: OpenAI-bilder bakom
  `CROUPIER_AI_IMAGE_ENABLED` och dess dagsgräns), med dealerns lobbybild
  eller grundloopens första ruta som referens. Runway (`runway-client.mjs`,
  `RUNWAY_API_KEY`) kan på samma sätt göra en kort lobbyloop av den valda
  bilden. När en person väljer **Använd** postar Admin förslaget till den
  befintliga bindningen `POST /admin-app/api/dealers/lobby-media` med
  grundloopen som `source`. Servern kontrollerar, lagrar, inspekterar och
  arkiverar då som för den härledda: stillbild JPEG, PNG eller WebP högst
  1 MB (helst kvadratisk 720 × 720 som den härledda) och loop MP4 eller
  WebM högst 2 MB utan ljudspår, eller ingen loop. Bindningen visar inte om
  bilden är härledd eller AI-gjord. Den automatiska vägen ersätter aldrig
  en befintlig bild, så en vald AI-bild står kvar tills någon skapar om.
  Byts grundloopen blir den inaktuell som den härledda.
- **Publicering och lobby.** Infångningen fryser bindningen med dealerraden
  (`captureFrozenRegisteredDealers`) och den publicerade versionen bär porträttmaterialen med
  banornas material (`buildPresentationPackage`, `mergePresentation`; en
  förnyad lobbymedia följer med vilken banas publicering som helst, utan
  konflikt mot bevarade banor). Den publika katalogen får per spelbord `portraits:
  [{id, still, loop}]` med material-id (`operator-rooms-contract.mjs`,
  `public-rooms.mjs`), och lobbyn läser bilderna via
  `/api/presentation/layers/<bolag>/<id>` (`roomDealerPortrait`), samma väg som
  miljöns lobbybild. Utan spelarsession serverar spelmotorn bara ett lager som
  den anonyma rumskatalogen publicerar (lobbybild, lobbymedia och erbjudna bord
  och bakgrunder), för katalogens paketversion
  (`services/game/storage/published-layer-assets.mjs`); övriga lager och
  `/api/`-vägar kräver fortfarande session.
- **Kapabilitet.** Rollen `portrait`, dealerbindningen (aktiv, arkiverad och
  fryst) och katalogens `portraits` kräver v47 på Render. Äldre läsare nekar
  rollen och fältet; en lobbybundle som inte känner `portraits` ignorerar
  fältet (rumsfält är framåtkompatibla).

## Uppmätt tidslinje (`mediaTiming`)

`POST /api/videos/measure-timing` tar bara `id`, `sha256` och `expectedRevision`. Servern läser oförändrade Blob-bytes utanför SQL-låset och sparar ett bytebundet kvitto med behörighet, scope, revision och audit (`packages/presentation/contracts/media-timing.mjs`, mätare `apps/admin/lib/mp4-media-timing.mjs`).

Kvittot (`schemaVersion: 1`) innehåller `mediaId`, `sha256`, `size`, `recordedSpeechIdentitySha256` (digest av talidentiteten, eller `null`), `video` (`trackId`, `frameCount`, `fps`, `firstPtsUs`, `lastPtsUs`, `endUs`), `audio`, `endUs` och `audioTailUs`. Bara progressiv MP4 med entydig tidslinje mäts; bildrutor, fps, sample- och edit-slut och alla ljudspårs slut måste stämma, annars nekas mätningen. Avbrott städar delvis hämtade filer.

Kvittot bevisar containertider och bindning till exakt de bytes som mättes, inte avkodning eller läppsynk. Ändrad talidentitet ogiltigförklarar det. Nya kvitton kräver runtimekapabilitet **v29**.

## Versionerade bakgrundshändelser

En miljös valfria `backgroundExperience` binder en separat revisionsidentitet
(`versionId`) till bakgrundens exakta V3-`sourceManifest`: materialversion, hash,
bytes och bildmått. [Kontraktet](../../packages/presentation/contracts/background-experience.mjs)
validerar VIDEO4:s profilversion 1–3, zoner, ljus, dagsljus, rörelseklipp och ljud.
Profilversion, V3-kompatibilitetsstandard och materialrevision är olika begrepp.
Den publicerade versionen fryser profilen och dess mediereferenser; senare utkast ändrar inte den.

Profilens filnamn ger ingen åtkomst. Varje klipp- och ljudhash binds till ett
registrerat material-ID i samma scope och servern lämnar endast dess auktoriserade
medieadress. Rörelseklipp är tysta MP4 med servermätta videofakta. Rollen
`background-audio` tar okomprimerad WAV (PCM/float, mono/stereo, 8–96 kHz,
0,1–600 sekunder, högst 40 MiB); den kan inte väljas som visuellt lager.
Upload-commit mäter verkliga Blob-bytes före CAS. Ändrade fakta kräver nytt material.

Bakgrundens aktiva klocka stannar när spelbilden pausas eller fliken döljs. Schemalagda
tillfällen har intervall, tidsvariation och sannolikhet, väntar före första start
och köar inte missade händelser. Ljud kräver ett aktivt användarval och följer
huvudreglaget för ljud. Reducerad rörelse stoppar rörliga effekter. Fel i en
bakgrundseffekt lämnar grundbilden och blockerar aldrig dealer, tal eller spelutfall.
Ersatt grundbild återanvänder inte gamla zoner; borttaget material kopplas loss
i en ny revision, och återställning aktiverar inte ljud eller spelbord.

**Panorering (v49).** Profilversion 3 kan bära `experience.pan` (`{enabled, rangeDesktop 0–0,2, rangeMobile 0–0,8, recenterMs 0 eller 1000–30000, zoom 1–1,3}`, [kontraktet](../../packages/presentation/contracts/background-pan.mjs)); utan fältet står bakgrunden still och äldre profiler och granskningsnycklar är oförändrade. Kompositören förstorar bakgrunden runt spelbildens mitt och flyttar den med en blick i [−1, 1] (`backgroundRect` med vy i [geometry.js](../../packages/presentation/compositor/geometry.js), som Palma Lounges `cameraTravel`): högst räckvidden av bredden (i mobil visas bildens sidor), 5,5 % av höjden och aldrig så långt att spelbildens kant blir tom. Panoreringen är en kamera över hela scenen: bord, dealer, detaljer, kort och platser flyttas med bakgrunden (`sceneShift`), lika långt utan djup och annars panoreringens djup av bakgrundens förflyttning (v56, nedan). De står kvar i dealerns ram, så landningar och mätningar är oförändrade, och platserna och korten följer med genom CSS-variablerna `--scene-pan-x` och `--scene-pan-y`. Bara bakgrunden är förstorad, också i vila: dess överskott är ytan att dra fram, medan bordet behåller sin marginal och ingen reling klipps i vila. Bottenkontrollerna står still, och zonernas effekter följer bilden eftersom de ritas i bakgrundens egna pixlar. I spelet ([background-pan.mjs](../../packages/presentation/runtime/background-pan.mjs)) dras scenen med pekare eller finger efter en tröskel på 8 px från en yta utan kontroller, också från filten, vänster-/högerpil flyttar och Home centrerar när den sammansatta filmen har fokus. Dragningen blir tyngre mot kanten i stället för att ta stopp, och vid släpp fjädrar bilden hem direkt med fingrets fart och en liten översväng; ett tryck fångar den på vägen. `recenterMs` 0 låter bilden stanna där den släpptes, annars är det väntetiden efter ett tangenttryck. Med reducerad rörelse rör sig inget av sig självt, men dragning fungerar. Lobbybilden och Admins förhandsvisning visar zoomen i mitten.

**Panorama (Jakob 7 november).** En bakgrund bredare än 16:9 (till exempel 3840 × 1080) beskärs centrerat i bandets höjd som förut, och blicken flyttar den över hela den extra bredden utöver räckvidden (`panoramaExcess` i geometry.js: bildens bredd utöver 16:9-formen på varje sida, i den förstorade bilden), fortfarande aldrig så långt att spelbildens kant blir tom. Bordsplanet följer bara räckvidden (`backgroundTravel(...).lookAround` i `sceneShift`), så omgivningen sveper bakom ett bord som står kvar; en 16:9- eller 4:3-bild har ingen extra bredd och rör sig exakt som förut. Återfjädringen räknas i blick, så sidledes går fjädern och släppfartens tak i tid sträckt med kvadratroten av räckvidden genom det en 16:9-bild rör sig (`stretchOf` i background-pan.mjs, högst 3; kompositionens `travelPixels` lämnar `lookAround`): ett panorama glider hem i stället för att svepa, medan höjden, en 16:9-bild och videostudions panorering fjädrar som förut. Admin godtar bakgrundsbilder i minst 1920 × 1080 oavsett bredd (`backgroundFitsBand` i scene-standard.mjs; samma regel ger scenens och materialets märke och spelarens bakgrundsval i `appearance-options.mjs`) och märker mindre bilder *Avviker: för liten (minst 1920 × 1080)*. Har bolagets tilldelning en bakgrundslista ([ordlistan](../TERMINOLOGI.md#1-bolag)) är listan spelarens bakgrundsval i varje publicerad scen med bildbakgrund, oavsett storlek, plus scenens förval; en bordslista ger de bord som går att placera i scenen (scenens egen mätta rad, eller standardens mått och en mätt rad med samma `placementKey`), och publiceringen namnger varje bord som inte passar (`notOffered`). Utan lista erbjuder varje scen som förut de andra publicerade scenernas standardbakgrunder och standardbord. Panoreringen är scenens `experience.pan`, bunden till den valda bakgrunden: ett panorama utan den visas stilla i mitten. Ingen kapabilitet: inget lagras, och en äldre motor visar samma panorama med räckvidden ensam.

**Djup (v56, Jakob 7 november).** `experience.pan` kan bära `depth` (0–1): hur stor del av bakgrundens förflyttning bordsplanet (bord, dealer, detaljer, kort och platser) följer, så att scenen får 2,5D-parallax mot bakgrunden. Utan fältet följer bordsplanet hela vägen som före v56; nya panoreringar i Admin börjar från scenstandardens 0,6 (`BACKGROUND_PAN_DEFAULTS`), och en panorering sparad före v56 får inget djup när den redigeras. Bakgrunden rör sig som förut. En äldre motor nekar hela bakgrundsupplevelsen (exakta nycklar), så Admins readiness kräver v56 före sparning. Videostudions förhandsvisning flyttar bordsplanet på samma sätt ([pan.mjs](../../apps/studio/scene/pan.mjs) `scenePanShift`).

**Scenram och scenstandard (Jakob 7 november).** [scene-standard.mjs](../../packages/presentation/contracts/scene-standard.mjs) (`SCENE_STANDARD`, utan beroenden) samlar scenramen, tomzonen bakom dealern (`wall`, i bandets px; /snabbs `VAGG_BAKOM_DEALERN`), boden, djupen, panoreringens förval och kontaktskuggan; bord, kontur och detaljernas platser är Bordsstandarden. Standardbakgrunden är 1920 × 1440 (4:3): dess nedre 1920 × 1080 är 16:9-bandet där bord, dealer, detaljer och kort står exakt som förut, ankrat i underkant, och de övre 360 raderna är huvudrum ovanför dealern. Ett fönster högre än 16:9 visar så mycket av huvudrummet som ryms (`sceneHeadroom` i [geometry.js](../../packages/presentation/compositor/geometry.js): 3:2 ger 200, 4:3 och högre alla 360; i mobil upp till 640) i stället för svarta band, och ett bredare fönster får band på sidorna som förut. Spelbilden blir då högre (`scene.headroom`), bandet och alla uppmätta platser behåller sina koordinater under huvudrummet, och platserna följer genom samma projektion. En 16:9-bakgrund har inget huvudrum och ritas exakt som förut, utan ompublicering; en bild med annan form än 4:3 behåller sin centrering. Helscensklipp (Dealer kommer in / går ut) är 16:9 och visas utan huvudrum. Boden målas in i bakgrundsbilden och är ingen egen lagerroll; parallaxen ligger mellan bakgrunden (med boden) och bordsplanet. /snabb mäter en 4:3-bakgrund på dess band.

**Kontaktskugga.** Där dealern möter relingen ritar kompositören en mjuk skugga på bordet som följer bordets kontur (annars den raka kontaktraden), efter bordet och detaljerna och före korten och dealerns händer. Den kräver kontaktrad och visat bord, och `SCENE_STANDARD.contactShadow.enabled` slår på den. Förvalet är av (ledarens beslut 7 november): påslagen ändrar den alla publicerade scener vid nästa deploy, så den slås på först när någon har sett den i spelet. Ingen kapabilitet: inget lagras.

**Dealerns händer över korten (Kevins lagerordning, 7 november).** Spelets kort (`#local-card-overlay`, z 4) ligger mellan två canvasar från samma kompositör: den komponerade filmen (z 2: bakgrund, dealerns kropp bakom relingen, bord, detaljer) och `.presentation-dealer-front` (z 5): det som ritas efter korten, alltså händer-passet (hela dealern utan kontaktrad) samt förgrund och överlägg. Kompositören ritar framlagret först på en genomskinlig rensning och kopierar det dit, sedan sin egen ruta (`render(…, {front, inFront})`, [compositor.js](../../packages/presentation/compositor/compositor.js)); därför har spelets kompositör `alpha: true`, och rutan den visar är fortfarande ogenomskinlig. Ett givet kort ligger alltså under fingrar och ärm tills handen dragits tillbaka, och bordsbyte, bakgrundsbyte och panorering ritar om båda lagren i samma ruta. En hel bakad scen (Dealer kommer in / går ut) täcker korten och ritas därför som förut med framlagret tömt. En senare komponerad film (talets egen komposition) döljer ett tidigare framlager (CSS `:has`). Reservvisningen utan WebGL behåller den gamla ordningen.

**Filmkortet bort efter sin form.** Eftersom händerna ligger över spelets kort måste filmens rekvisitakort bort där spelets kort ligger. Längs spåret skickar [filmed-table-projection.mjs](../../services/game/public/card-presentation/filmed-table-projection.mjs) (`filmedPropRect`) kortets fyra spårade hörn (`quad`, ur filmprofilens `tracks`) för hela rörelsen, lutande eller plant; `filmRectOnFrame` för dem till dealerrutan punkt för punkt, och skuggaren nycklar ut fyrhörningen med mjuk kant (helt 3 px utanför kanten, borta 5 px ut vid 1080 rader, `propQuadCoverage`) och behåller huden, som Kevins `dealer-layer.js:246-262`. Från landningsrutan nycklas även viloplatsens rektangel ut (grå kant och skugga). Utan hörn, alltså en uppmätt profil utan spår, gäller rektangeln från landningen som förut. Inget lagras och ingen kapabilitet: hörnen finns redan i de publicerade profilerna. En profil vars spår inte följer just den filmen (en kopierad profil över genererade klipp) nycklar ut fel ställe, och då ligger filmkortet synligt över spelets kort tills det landat; det måste ses i spelet per dealer. Spelets kortbild på det spårade kortet hörnnålas i perspektiv som ett 3 × 3-nät (`triangleMatrices` i [card-face-projection.js](../../services/game/public/card-presentation/card-face-projection.js), Kevins `GRID`/`squareToQuad`) i stället för två affina trianglar, så att den inte böjs längs diagonalen.

**Klickbara zoner.** En effekt med utlösaren `toggle` (av/på) eller `once` (ett tillfälle) får i spelet en osynlig knapp över sin zon ([background-zones.mjs](../../packages/presentation/runtime/background-zones.mjs)), placerad genom samma bakgrundsrektangel som bilden så att den följer panoreringen: `aria-label` är zonens namn (med `aria-pressed` för av/på, "Prova: …" för ett tillfälle), en svag ljus kant visas vid hover och fokus, knapparna ligger under bordet och spelets kontroller, och eftersom filmen ritar dealern och bordsgrafiken i samma canvas över bakgrunden räknas ett klick där deras pixlar täcker bakgrunden inte som zonens (tangentbordet når alltid zonen), ett tryck som rör sig 8 px eller mer är ett drag och inget klick, och klick fungerar även med reducerad rörelse. Zonerna visas bara när upplevelsens egen bakgrund visas med effekterna på; kapabiliteten är oförändrad eftersom zoner och utlösare redan finns i profilen.

Admins **Bakgrundens händelser** kan skapa zoner eller importera den exporterade
profilen tillsammans med exakt V3-metadata. Vid omkodad produktionsbild används
den återbundna `background-production-<sha12>.json` och motsvarande sidecar,
inte originalbildens profil. Tekniskt giltig import innebär inget mediegodkännande.

En AI-bakgrundsloop ([ai-motion-loop.mjs](../../apps/admin/lib/ai-motion-loop.mjs),
`POST /admin-app/api/layer-assets/motion-loop`) beställs från en bakgrundsbild i
biblioteket och registreras med samma prepare/Blob/commit som en importerad
rörelsefil. Beställningen svarar med en signerad biljett som binder jobbet till
bakgrundens exakta bytes, zonen, personen och scopet; hämtningen tar bara emot
den. Svaret bär klippets `motion-clip`-identitet (namn, hash, bakgrundens
hash, mått, fps, längd och zon), kontrollerad mot profilkontraktet. Runways
`kling3.0_standard` och `veo3.1_fast` får zonen som både första och sista bildruta,
så klippet börjar och slutar på samma bild; `gen4.5` och `gen4_turbo` tar bara första
bildrutan, och där vilar slingan på prompten (provet 2026-11-04 med `gen4.5` gav en
synlig skarv). Modellen har ingen standard och väljs med `CROUPIER_AI_MOTION_MODEL`.
Ett klipp med ljudspår eller fel bildformat registreras inte.

## Runtimekapabilitet

Vercel (Admin) och Render (spelmotorn) uppdateras vid olika tidpunkter, och spelmotorns läsare är strikta: ett okänt fält i ett dokument eller en publicerad version gör att hela dokumentet nekas. Därför annonserar spelmotorn vilka format den läser (`packages/presentation/capability-contract.mjs`), och Admin skriver ett nytt fält först när kapabiliteten finns.

- Förhandling sker med headern `X-Presentation-Capability-Version` (v1–v57). Utan header svarar endpointen med v2. En felaktig eller okänd version väljer aldrig tyst en annan.
- Admins readiness (`apps/admin/lib/presentation-runtime-readiness.mjs`) kontrollerar kravet före SQL och igen under transaktionen; den gör inga provideranrop under SQL-lås och höjer inte generella startkrav.
- Deploya kompatibla läsare före nya skrivningar. En äldre release som inte läser ett lagrat format är ingen giltig rollback när sådana poster eller publicerade versioner finns; då måste fältet först tas bort ur lagringen.

| Version | Nytt format |
| --- | --- |
| 2–4 | Bolagsägda spelbord (`operator-owned-v2`), registrerade dealers och fryst grundloop (versionsformat v2), frysta dealerhändelser (versionsformat v3) |
| 8 | `backgroundPlayback: 'rules-v1'` |
| 12 | `mediaAlpha: 'png-vp9-v1'`, `rouletteMedia: 'action-pose-slots-v1'` |
| 13 | `tableGame: 'immutable-game-v1'` (bordet märkt `blackjack` eller `roulette`) |
| 16 | `blackjackTableGeometry` (kort- och insatsplatser per bord) |
| 17 | `recordedSpeech: 'exact-take-review-v1'`, `filmedDealVariants` |
| 18 | `presentationCompression: 'gzip-brotli-v1'` |
| 19 | `blackjackBetMode: 'under-cards-v1'` |
| 20 | `speechSlots: 'explicit-line-standard-v1'` (talfack med vald standardtagning) |
| 21 | `blackjackAnchors: 'v1'` |
| 22 | `clipPoses: 'vila-redo-v1'` |
| 23 | `roomGameConfigs: 'administration-drafts-v1'` (utkast till spelinställningar) |
| 24 | `layerPlayback: 'table-and-jitter-v1'` |
| 25 | `blackjackAutoScale: 'dealer-source-v1'` |
| 26–27 | `blackjackCardView: 'saved-layout-v1'`, `blackjackGameUi: 'responsive-controls-v1'` |
| 28 | `idleRotation: 'pose-graph-v1'` |
| 29 | `extendedPresentation: 'bounded-envelope-v2'` och `mediaTiming` |
| 30 | `recordedEmbeddedAv: 'embedded-mp4-av-v2'` |
| 31 | `nativeFilmedPlanning: 'frozen-topology-v2'` |
| 32 | `idleRotationOffers: 'rest-proposals-v1'` (ett viloklipp i vilosekvensen får `use` `openclaw`/`rules`) |
| 33 | `laneIllustration: 'environment-image-v1'` (lobbybild `lane.illustration` och materialrollen `illustration`) |
| 34 | `filmedProfiles: 'frozen-studio-profile-v1'` (v33 + dealerns egna landningar `dealers[].filmedProfile`, frysta i den publicerade versionens dealerrad och i spelbordets material som `film` schemaVersion 2; kodprofilerna dragan/paow är frö och fallback) |
| 35 | `filmedTakeSources: 'registered-take-source-v1'` (v34 + explicit `sourceTakeKey` på kopierade tagningar med påhängd återgång; skrivning spärras tills Render kan läsa formatet) |
| 36 | `layerAssetDeletion: 'project-tombstones-v1'` (v35 + serverägda `project.layerAssetDeletions`; första pending-skrivningen kräver verifierad v36-läsare på Render) |
| 37 | `standardAppearance: 'published-reference-v1'` (en serverägd `project.standardAppearance`-referens till en publicerad native-v2-konfiguration) |
| 38 | `sceneRetirement: 'frozen-room-binding-v1'` (scenbyte med fryst rumsbindning och fortsatt aktuell åtkomstkontroll) |
| 39 | `dealerRetirement: 'room-scoped-bindings-v1'` |
| 40 | `backgroundExperience: 'source-bound-profile-v3'` (versionerade bakgrundshändelser, uppmätta klipp och rollen `background-audio`) |
| 41 | `presentationRetirement: 'scoped-absence-v1'` (logisk borttagning med aktuell tillgänglighet och bevarad fryst spelkonfiguration) |
| 42 | `chatClipConditions: 'typed-phrase-facts-v1'` (villkor för aktuell spelarfras och bekräftat uppspelad dealerfras) |
| 43 | `filmedVariantPlanning: 'transactional-measured-variants-v1'` (en givvariant med egen uppmätt profil, fryst i `film` schemaVersion 3 och vald i serverns speltransaktion) |
| 44 | `dealerSourceFit: 'reference-plane-v1'` (klippets uppmätta passning `classification.sourceFit` mot dealerns ram; flyttar bara dealerns pixlar) |
| 45 | `silentGesture: 'speech-slot-gesture-v1'` (ett tyst gestklipp `classification.silentGesture` i ett blackjacktalfack, utan inspelat tal, ljudspår eller replikgodkännande) |
| 46 | `sceneTransitions: 'full-scene-clips-v1'` (facket `transition.scene`, Dealer kommer in / går ut: helscensklipp i 16:9 med inbakad miljö, sparade som fackstandarder och projicerade som `sceneTransitions`) |
| 47 | `lobbyMedia: 'dealer-portraits-v1'` (materialrollen `portrait` och dealerns `lobby`-bindning) |
| 48 | `dealerSplit: 'contact-row-v1'` (kompositionens `dealerSplit`, dealerns kontaktrad, i aktiva, arkiverade och frysta miljöer) |
| 49 | `backgroundPan: 'drag-look-v1'` (bakgrundsprofilens `experience.pan`, Panorering, i aktiva, arkiverade och frysta miljöer; en äldre motor nekar hela bakgrundsupplevelsen, så Admin sparar fältet först när motorn annonserar v49) |
| 50 | `packageLimit: 122880` (en siffra, inte en sträng: det längsta presentationskuvert motorn läser, i tecken; se [presentationskuvert](#publicerad-version-och-presentationskuvert)) |
| 53 | `seatSpread: 'desktop-spread-v1'` (`autoScale.adjust.spread` i aktiva, arkiverade och frysta miljöer) |
| 54 | `sceneTransitionDealerPlane: 'green-key-dealer-layer-v1'` (ett `transition.scene`-klipp med dealerns gröna nyckel, ritat genom dealerlagret; se [Dealer kommer in / går ut](#dealer-kommer-in--går-ut-helscensklipp)) |
| 55 | `tableStandard: 'seven-seats-contour-tray-v1'` (Bordsstandarden: en tabellrad med sju mobilplatser, en rads `contour` och detaljtypen `bricka` i aktiva, arkiverade och frysta miljöer; tre sparade mobilplatser kräver den inte) |
| 56 | `sceneDepth: 'pan-depth-v1'` (panoreringens `depth`, bordsplanets andel av bakgrundens förflyttning, i aktiva, arkiverade och frysta miljöer) |
| 57 | `sceneDetailBehind: 'behind-dealer-v1'` (en detaljrads `behind`, detaljen bakom dealern, i aktiva, arkiverade och frysta miljöer; se [Detaljlager](#kort-marker-och-placering)) |
| 52 | `sceneDetails: 'dealer-plane-v1'` (kompositionens `details` och materialrollen `detail` i aktiva, arkiverade och frysta miljöer) |
| 51 | `packageLimit: 262144`, `packageOutputLimit: 1048576`, `packageNodeLimit: 100000` (siffror: kuvertets tecken, den uppackade JSON:ens byte och dess värden som motorn läser; v50 behåller exakt 122880) |

Chattvillkoren `context.chat.playerPhrases` och `context.chat.playedDealerPhrases`
kräver v42 före sparning, även som oanvända villkor, i papperskorgen eller i en
publicerad version. En dealerfras blir ett minnesfaktum först efter autentiserad
bekräftelse på färdig uppspelning. En givvariant med egen `filmedProfile` kräver
v43. Publiceringsskrivaren kontrollerar samma förmåga under transaktionen;
ett äldre verifierat sammanhang ger inte rätt att skriva det nya filmformatet.
Variantens väntande minne förbrukas först när serverns givplan committas.
V3 på dealer eller material är en mediestandard, skild från dessa
förhandlade versionsnummer för spelserverns läsförmågor.

Kapabilitetssvaret för v45 är 2085 byte. Readiness läser högst 4096 byte
(`JSON_LIMIT`, höjd från 2048 i samma leverans som v45).

### Klippassning (v44)

Ett genererat klipp kan vara inramat lite annorlunda än dealerns referens, och
inramningen kan ändras vid en hård klippning inne i klippet. Klippets uppmätta
passning sparas därför per klipp som `classification.sourceFit`
(`packages/presentation/contracts/dealer-source-fit.mjs`): `plane` (källplanets
bredd, höjd och fps), `lead`, `cuts` och en `fits`-rad `[s, tx, ty]` per segment,
där R = s·C + (tx, ty) i källplanets pixlar. Kompositören ritar dealerns pixlar
med segmentet för den ruta som faktiskt visas (`requestVideoFrameCallback`).
Inramningen (`framing`), kortplanet, landningar, kortspår och insatser ändras
inte. De första `lead` källrutorna visas inte när kompositionen redan visat en ruta:
den rutan hålls kvar, så varje händelse ligger kvar på sin ursprungliga
källruta. Den allra första rutan efter start eller miljöbyte ritas med sitt
eget segment. Fältet gäller bara blackjackens vilo- och handlingsklipp och tysta gestklipp i talfack (v45), som ritas på samma sätt.
Uppladdning, klassning, sparning och publicering med fältet kräver v44 på
Render. En rendition med annat bildformat ritas utan passning i stället för att
stoppa klippet. Källrutans index är `Math.round(mediaTime · fps)`, samma regel som
övriga rutlåsta spelare, eftersom rutornas tider är avrundade till hela
mikrosekunder. Samma passning följer rutan på skärmen i Admins
miljöförhandsvisning (`composition-preview.tsx`, `dealerFit`), i den publicerade
miljöns renderare (`published-scene.mjs`) och i rörligt tal: en kroppssekvens
skickar stegvideons `sourceFit` till kompositören en gång och varje kroppsruta
sin egen medietid (`moving-speech-player.mjs`, `sequenceGeometryChanged`,
`sequenceMediaTime`).

**Dealerns ram.** Alla passningar uttrycks i en gemensam ram: den ram givklippen
landades i (landningar och kort ligger där). Ramen bärs av basloopens egen
sparade passning (`dealerFitFrame` i `clip-fit-measure.mjs`): ett klipp mäts mot
basloopens första ruta (R = s·C + t) och sätts sedan samman med ramen innan det
sparas. En basloop utan passning definierar ramen själv (identitet). Mäts
basloopen om behåller den sin ram, så övriga passningar förblir giltiga. Byts
basloopen mot ett nytt klipp i en annan kameraram ska dealerns klipp mätas om
(*Mät om alla* i kartan); det upptäcks inte automatiskt.

**Mätningen är automatisk.** Spelmotorn (ffmpeg i Render-bilden) mäter varje
vilo-, handlings-, sko- och tyst gestklipp mot dealerns basloop: hårda klippningar
(rutskillnad ≥ 6 och ≥ 4× den lokala medianen), överhoppad nyckelruta i början
(`lead`, högst 4 rutor i ett klipp som börjar i VILA), skala (medianen av
krona→list, huvudbredd och huvudhöjd) och ankare (listen vertikalt, halsens mitt
horisontellt) i varje VILA-ruta; skalor utanför 0,7–1,45 lämnas oförändrade.
Kroppsmåtten är hela pixlar (1 px av en cirka 222 px hög huvudhöjd är 0,45 %
skala), så en mätpunkt är medianen av s, tx och ty över upp till fem rutor i
samma stilla pose (`stillWindow`, `fitFromMeasures`), och en passning under 2,5 %
skala och 6 px förflyttning vid både halsen och bordskanten sparas som identitet
mot basloopen (`FIT_DEAD_ZONE`, `fitShift`): en enda ruta gav Veras stilla klipp
upp till 1,8 % skala och flyttade huvudet 9 px vid skarven. Skalzonen höjdes
från 2 % till 2,5 % (5 nov 2026): ett mätsteg är cirka 0,44 % skala, och en
huvudvridning eller blick ger en falsk skala på cirka 2,1 % (robotens
`vila_blick_01`). Med 2 % skalades sådana klipp och fick sömmar på cirka 4 exportpx.
Varningsgränsen för skala (`CLIP_FIT_DEVIATION`) är samma 2,5 %. Ett
REDO-segment har ingen egen ruta att mäta och lånar blockets ram av det
syskonklipp (same fack först) som slutar i VILA och delar REDO-rutan vid sin
segmentgräns (`borrowFromSiblings`); en överhoppad nyckelruta lånar aldrig ut
sin ram. Ett klipp vars första ruta är basloopens, eller en tyst gest gjord på
basloopen, ritas exakt som basloopen (`asBase`). Maskinen:
`packages/presentation/contracts/clip-fit-measure.mjs` (ren matematik, i
webbläsaren och på servern) och `packages/presentation/server/clip-fit-measurement.mjs`
(avkodning: alla rutor i kvartsupplösning strömmas, bara de rutor som mäts läses
i full upplösning). Mätningen är ingen visuell acceptans.

**Vägen.** Admin anropar `POST /api/studio-clip-fit` med `id`, `sha256` och
`expectedRevision` (signerad transport och administratörssession,
`platform-routing.mjs`); spelmotorn (`services/game/studio/studio-clip-fit.mjs`)
läser registrets ögonblicksbild, kräver klippets `mediaTiming` (rutnätet),
hittar basloopen (`ownDealerIdle`) och syskonen, mäter ett klipp i taget
(`studio_clip_fit_busy` annars) och svarar med `sourceFit`, segment, lånade
rutor och varningar utan att skriva något. Admin sparar passningen med den
vanliga klassningsskrivningen (CAS på klippets revision,
`apps/admin/components/admin/lib/clip-fit.mjs`), direkt efter uppladdning i
kartan och i intaget, med *Mät om passning* per klipp och *Mät passningar* /
*Mät om alla* per dealer (`clip-fit.tsx`). Speltiden mäts först om den saknas.

**Varningar, aldrig spärrar** (Jakobs beslut). `describeClipFit`
(`clip-fit-status.mjs`) läser passningen i klara ord: *saknas* (klippet ritas i
sin egen ram), *inaktuell* (mätt på ett annat rutnät än klippets servermätta;
spelet ritar då klippet utan passning, `usableSourceFit` i
`frozen-dealer-presentation.mjs`), *avviker* (mer än 2,5 % skala eller 20 px
förskjutning i ramen i något visat segment: vad, hur mycket, åt vilket håll och
vad man gör) eller *ok*. Publiceringen stoppar inte längre på en passning i
otakt med rutnätet; `native_material_source_fit_mismatch` utgår. Importkatalogen
och assistentens prompt vet att mätningen sker automatiskt
(`DEALER_IMPORT_FIT_NOTE`, `measurement` i katalogen).

**Ommätning och frysta spelbord.** Ett publicerat spelbord spelar sin frysta
klipppost, med den passning som frystes. Spelmotorns kontroll av frysta poster mot
registret (`frozenMediaIdentity` i `current-presentation-materials.mjs`, samma i
`shared-room-access.mjs`) bortser därför från `sourceFit`, liksom från namn och
anteckningar: en ommätt passning ändrar inte klippets bytes och får inte neka
spelbordet. Den nya passningen gäller i spelet först när spelbordet publiceras om
(**Publicera spelbordet**): spelarna får den nya versionen vid nästa runda; ett tomt
bord får den direkt när någon sätter sig ([Delat bord](#delat-bord)). Andra ändrade fält, till exempel storlek, hash eller klippets plats, nekar
fortfarande med 403.

**Anteckningar fryses inte.** En ny fångst skriver `classification.notes` som `''`
på varje fryst klipppost (`frozenMediaWithoutNotes` i `frozen-dealer-playback.mjs`);
registret behåller anteckningen och publiceringens förvillkor jämför hela
registerposten. Spelet läser aldrig anteckningen, och varje läsare tar `''`. Ett
paket fryst med anteckningar och en ny fångst utan dem är samma uppspelning:
delad dealer vid nytt spelbord, dealerbyte, spelbordets effekt
(`roomPresentationEffect`, som behåller spelinställningarna), materialkontrollen
mot registret och standardmaterialvalet jämför utan anteckningar
(`withoutFrozenMediaNotes`). En sammanslagning som bara skiljer i anteckningar
behåller de publicerade byten; annars tappar hela paketet sina anteckningar.

### Bakgrund, borttagning och standardmaterialval (v37–v41)

Nya bakgrundsfakta kräver v40 redan innan uppladdningstoken utfärdas och igen
vid commit. Profilen kräver samma läsare vid projektsparning, arkivändringar
och publicering, även när formatet bara finns i en bevarad publicerad version. Äldre data
höjer inte kravet. Deploya läsaren till Render före första sådan skrivning.

Logisk borttagning kräver v41. Ett borttaget visuellt material ersätts av ett
redan tillåtet val med egen kalibrering eller lämnar lagret tomt. Om en
V3-bakgrund saknar källa, ljud eller rörelse tas hela upplevelsen bort ur
visningen; återstående visuella lager följer det vanliga kompositionskontraktet.
Frysta spelkonfigurationer ändras inte och fysisk mediestädning kan vänta.

Standardmaterialvalet (`standardAppearance`) lagras som `operatorId`, `roomId`, `packageRevision`, `configVersion`
och `presentationLaneId` i det befintliga projektdokumentet. Ingen mediedefinition
kopieras dit. `GET /admin-app/api/admin/standard-appearance?operatorId=…&roomId=…`
kontrollerar källan och lämnar `reference`, `expectedRevision`, `previewToken` och
`writeReady`. `POST` med de tre första fälten kontrollerar samma underlag igen under
scope- och bolagslåset; vanlig projekt-PUT får inte ändra referensen.

Ordning: deploya den toleranta läsaren till Render, verifiera v37, välj den
publicerade Jakob-/Paow-standarden och skapa sedan nya spel. Admin visar vänteläge
om readiness saknas. Källans nuvarande rumshuvud måste fortfarande binda samma
konfiguration. Källans sparade miljö ska motsvara den frysta definitionen och dess
effektiva dealer/bord/bakgrund ska vara förvalen. Pensionerade media, arkiv,
versionskonflikt eller bolagsval som skulle ersätta standarden blockerar skapandet.
Om bolaget redan har publicerade spelinställningar måste hela den sammanslagna
presentationen vara oförändrad. Annars stoppas skapandet före skrivning, även
om bara en annan miljö läggs till: publiceringen hashar hela presentationen och
skulle annars rotera befintliga rumshuvuden. Kontrollen görs både i preflight
och under skrivlåset; ett byte av befintliga spel är ett separat uppdrag.
Äldre källpaket med `rooms:null` får rumsauktoritet från dagens bolagspaket, som
den ordinarie startvägen. Nya spel återanvänder fryst material; befintliga spelbord,
historiska konfigurationer och aktiva pins skrivs inte om. Materialbibliotekets
befintliga ersättningsplan kan även välja standardens bord eller bakgrund via
`useStandard: true`. Den planen kontrollerar källa, målurval och gamla pins igen;
standardkällan och konfigurerade grannspel utanför urvalet får inte påverkas.
Originalet behålls tills separat arkivering eller permanent radering.
`resource-delete-check` / `resource-delete` med `kind: 'composition'` och
`useStandard: true` byter granskade blackjackrum till standarden och tar bort
miljön ur katalogen atomiskt. Bekräftelsen binder standard, dokumentrevisioner,
bolagspaket, konfigurationshuvuden och verkliga pins. Källan och bolagen läses igen
efter låsning. En ny konfiguration behåller språk, insatsgränser och speltider.

Låsta spel hämtar sin gamla scen- och adapterbindning ur konfigurationens
oförändrade källpaket. Dagens bolag, spelbord, tillstånd och session bestämmer fortfarande
åtkomsten. Aktuellt scoped register avgör vilka visuella delar som visas.
Historik kan därför inte återöppna ett borttaget eller pausat spelbord eller återaktivera
en dealer eller tal. Äldre källpaket utan egen rumsbindning (`rooms:null`),
arkiverade återställningsberoenden, andra grannspel, roulette och
påverkan på standardens eget bolag stoppar scenbytet. Giltiga äldre konfigurationer
med icke-native material kan fortfarande spelas, men scenplanen nekar dem med
`studio_scene_replacement_material_incompatible` före namnbekräftelsen: deras
material kan inte byggas om för standardscenen. Apply gör samma kontroll under
lås, även om materialformatet ändrats efter en tidigare kontroll. Runtime v38 krävs före bytet.
Kapabilitet **41**, `presentationRetirement: 'scoped-absence-v1'`, tillåter
avveckling utan att frysta konfigurationer eller aktiva spel först dräneras.
En borttagen dealer visas inte; en annan bolagsdealer hämtas aldrig som reserv.
Ett borttaget bord eller en bakgrund ersätts med ett redan tillåtet, tillgängligt
val i samma frysta miljö, med egen sparad bordsgeometri, eller ett tomt lager.
En bakgrundsupplevelse där en bunden fil saknas utelämnas i sin helhet.
Historiska konfigurationer och deras hash ändras inte. Kända avvecklade
medieportar svarar 410 utan Blob-anrop; spelauktoritet, kort och pengar fortsätter.
Adminpreview gör samma aktuella tillgänglighetskontroll. Läsaren måste vara
driftsatt innan Admin tillåts skriva avvecklingen; se [materialets livscykel](../storage/BLOB-NEON.md).

## Publicerad version och presentationskuvert

En **publicerad version** är bolagets publicerade miljöer, spel, spelbord och varumärkesval, fryst med ett revisionsnummer i `croupier_studio.operator_packages`. Raden skrivs aldrig om; en ändring är en ny revision. `OperatorStore.publishPackage` (`packages/operators/server/operator-store.mjs`) låser bolaget, jämför `expectedRevision` (`null` = första versionen) och lägger in nästa revision i samma transaktion. Spelet läser bara publicerade versioner, aldrig utkast. Klienten skickar aldrig egna betrodda mediereferenser till publiceringen; servern läser projekt och medieposter i en sammanhängande snapshot.

Presentationen ligger i den publicerade versionens `branding` under den reserverade nyckeln `_scoutPresentation` som ett komprimerat kuvert `{format, encoding, sha256, data}` (`packages/presentation/server/presentation-package.mjs`). Det uppackade innehållet är kanonisk JSON, högst 256 KiB, och `sha256` gäller de uppackade bytena.

| Kuvert | Kodning och gräns | Krav |
| --- | --- | --- |
| `croupier-lanes-v1` | `gzip-base64url` ≤ 6 500 tecken, annars `br-base64url` ≤ 7 400 tecken | Inga. Befintliga kuvert behåller exakt sina bytes. |
| `croupier-lanes-v2` | `br-base64url` ≤ 30 720 tecken, eller ≤ 122 880 med Studio-migrering 026 och kapabilitet v50 | Studio-migrering 020 och runtimekapabilitet v29. Väljs bara när v1 inte räcker och skrivaren uttryckligen tillåter det. Över 30 720 tecken krävs dessutom 026 och att motorn annonserar `packageLimit` (v50). |

Den redigerbara delen av `branding` får vara högst 8 000 byte. Med ett v2-kuvert får hela `branding` vara högst 32 KiB, men den vanliga delen är fortfarande högst 8 000 byte. Studio-migrering **020** (`ops/neon-studio/020-extended-presentation.sql`) höjer bara de två CHECK-gränserna på `operator_packages.branding` och `operator_branding_drafts.branding` till 32 768 byte; den ändrar inga befintliga rader. Studio-migrering **026** (`ops/neon-studio/026-presentation-package-limit.sql`) höjer samma två CHECK:ar till 131 072 och ändrar inget annat; hela `branding` får då vara högst 128 KiB, med samma 8 000 byte för den vanliga delen. Skrivaren kontrollerar på samma transaktionsanslutning att 020 finns i `storage_migrations` med exakt checksumma och att båda CHECK:arna är validerade, antingen på 32 768 utan 026 eller på 131 072 med 026 och dess exakta checksumma (`assertExtendedPresentationStorage` i `packages/presentation/server/presentation-storage.mjs`), annars 503 `studio_extended_presentation_storage_unavailable`. Kontrollen ger lagringens gräns för kuvertet: 30 720 tecken med 020 och 122 880 med 026 (131 072 minus 8 KiB för bolagets egen del och kuvertets övriga fält), och nekar en `branding` över lagringens gräns med 413 innan något skrivs. 020 är applicerad i produktionen; 026 är valfri för readiness (`deploymentOptional`).

När en publicering inte ryms svarar skrivaren 413 med koden `studio_presentation_package_too_large` och `details: {size, limit, measure}` (`packages/presentation/contracts/presentation-package-size.mjs`). `measure` är `compressed` (kuvertets tecken mot 7 400 eller mot den gräns som gäller, se nedan), `uncompressed` (uppackad JSON mot 256 KiB) eller `branding` (hela `branding` mot lagringens 32 768 eller 131 072 byte, eller den vanliga delen mot 8 000). Admin-API:t, spelbordets publicering (förhandsvisningens hinder och svaret) och Nytt spelbord skickar koden och storleken vidare, och Admin visar dem.

Gränsen som gäller för en publicering är den lägsta av motorns och lagringens:

- **Motorn** läser kuvert upp till 122 880 tecken (`PRESENTATION_PACKAGE_LIMIT` i `packages/presentation/contracts/presentation-package-size.mjs`; `isExtendedPresentationEnvelope` och `decodePresentationPackage`) och annonserar det som `packageLimit: 122880` i kapabilitet v50; sedan v51 läser den 262 144 (nedan). Gamla publicerade versioner läses som förut. En motor utan v50 svarar 406 och läser högst 30 720 tecken.
- **Lagringen** ger 30 720 tecken med bara 020 och 122 880 med 026 (ovan).
- **Admin** (`apps/admin/lib/presentation-runtime-readiness.mjs`) mäter kandidatens verkliga kuvert före SQL. Över 30 720 tecken begärs v50; utan annonsen (406) gäller 30 720 som tidigare, och med annonsen den lägsta av `packageLimit` och lagringens gräns (`presentationStorage` i `apps/admin/lib/studio-native-runtime.mjs`). Ryms kuvertet inte blir svaret 413 med den gräns som gäller i `details.limit`, innan någon transaktion börjar. Det gäller spelbordets publicering (förhandsvisningens hinder och publiceringen), Admin-API:ts publiceringar och Nytt spelbord. Under SQL kontrollerar skrivaren lagringen igen.
- **Skrivarna** har två gränser som hör ihop: kuvertet och hela `branding`. De är antingen de gamla (30 720 tecken och 32 768 byte) eller de stora (122 880 och 131 072), och de stora gäller bara när motorn annonserar v50 och lagringen har 026; `branding` blir aldrig större än lagringen tillåter. Utan annat besked gäller de gamla (`encodePresentationPackage`, `withPackagePresentation`). En verifierad readiness-transaktion skriver mot sina förhandlade gränser. En förberedelse (förhandsvisning, Admin-API:t, Nytt spelbord) körs först mot de gamla utan att fråga motorn; bara när kuvertet inte rymdes där, med eller utan bolagets material, läses gränserna som gäller och förberedelsen körs om en gång (`prepareWithinPackageLimit`). Utan v50 eller 026 släpps därför bolagets material som inte ryms med varningen `operator_material_package_full`, som tidigare, i stället för att publiceringen nekas. Ett publicerat paket över de gamla gränserna kan bara ha skrivits med v50 och 026, så det skrivs om med de stora gränserna var det än sker (`presentationRewriteLimits`): dealer- och scenpensionering, materialets papperskorg och bolagets egen publicering nekar det aldrig för en storlek det redan har. Motorn och lagringen kontrolleras ändå före och under SQL.

Utrullningen följer *tolerant kod först*: den driftsatta koden nekar en okänd version i Studio-ledgern (`planStudioMigrations` vid start, i både Admin och motorn) och kräver exakt 020:s CHECK-text. Därför appliceras 026 först när koden som känner den kör överallt:

1. Merge till `main`. Vercel deployar Admin, som känner 026 men räknar mot 30 720 tills båda villkoren nedan finns.
2. Render `croupier-v3` deployas låst till merge-SHA:n. Motorn läser upp till 122 880 och annonserar v50.
3. Jakob applicerar 026 som migratorrollen: `node tools/check-migration-readiness.mjs --apply --only 026` med `CROUPIER_GAME_DATABASE_URL` satt till migratorns URL och `CROUPIER_MIGRATION_CONFIRM=apply-pending` (lägg till `--skip` med de av 024 och 025 som finns i repot och fortfarande väntar; de delar ingen tabell med 026). Preview först om Jakob vill se det där.

Därefter räknar Admin mot 122 880 utan ny deploy. Rollback: före 026 räcker en vanlig kodrollback. Efter 026 läser en äldre release inte ledgern; återställ då i stället 020:s CHECK och ta bort 026:s ledgerrad, och det går bara så länge ingen `branding` är längre än 32 768 tecken.

Läsningen (`readPackagePresentation`) styrs av den uppackade JSON:en. Skrivaren skriver högst 256 KiB och 20 000 JSON-värden, oavsett komprimerad storlek. En syntetisk presentation på 250 KB JSON läses på cirka 20 ms lokalt, och motorn avkodar samma bytes en gång (`runWithPresentationMemo`).

**Läsarnas större gräns (kapabilitet v51).** Den uppackade gränsen är ingen lagrings- eller transportgräns. Paketet lagras komprimerat i `branding` (CHECK:en ovan), Blob bär bara mediebytes och WS-ramar och HTTP-svar bär bara ett spelbords urval, aldrig hela paketet. Gränsen skyddar varje läsare mot minne och avkodningstid. Därför läser alla läsare (motorn, Admin och workern, som delar `presentation-package.mjs`) sedan v51 upp till 1 048 576 byte JSON och 100 000 värden (`PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT` och `PRESENTATION_PACKAGE_READ_NODE_LIMIT`; den kanoniska texten som läsarna jämför och hashar tar samma antal, `STUDIO_CANONICAL_NODE_LIMIT`), i ett kuvert på upp till 262 144 tecken (`PRESENTATION_PACKAGE_READ_LIMIT`; hela `branding` läses upp till 270 336 byte). Motorn annonserar gränserna i v51. En syntetisk presentation på 910 KB JSON läses på cirka 65 ms lokalt. Minnet för avkodade paket är högst 32 paket och 16 MiB JSON. Lagringen (026) begränsar fortfarande kuvertet till 122 880 tecken.

**Skrivaren över 256 KiB (v51).** Admin (`presentation-runtime-readiness.mjs`) mäter kandidatens uppackade JSON (`presentationPackageMeasure`). Över 262 144 byte eller 20 000 värden begärs v51 före SQL. Med annonsen skriver Admin upp till motorns `packageOutputLimit` och `packageNodeLimit`. Utan den (406) blir svaret 413 med `measure: 'uncompressed'` (262 144) eller `'nodes'` (20 000), och ingen transaktion börjar. En förberedelse som slog i 262 144 körs om en gång under v51:s gränser (`prepareWithinPackageLimit`; `presentationWriteLimits` frågar v51 och sedan v50). Ett publicerat paket över de gamla gränserna kan bara ha skrivits med v51, så det skrivs om med v51:s gränser (`presentationRewriteLimits`). Motorn kontrolleras ändå före SQL. Kuvertet räknas som förut mot den lägsta av motorns och lagringens gräns. Skrivaren får därför aldrig mer än 122 880 tecken med 026.

Skrivaren (`buildPresentationPackage`) fryser bakgrundsupplevelsens zoner, ankare, masker och klippens `zoneRect` med fyra decimaler (`compactBackgroundExperience` i `packages/presentation/contracts/background-experience.mjs`). En tiotusendel av en bild på 1 920 px är 0,19 px, så placeringen blir densamma. Formatet är oförändrat, så alla läsare läser det som förut och ingen kapabilitetsversion behövs. Det sparade projektet behåller sina exakta värden, och redan publicerade versioner läses oförändrade. En oförändrad upplevelse behåller de bytes som den aktuella versionen frös (`retainFrozenBackgroundExperiences`, via `previous` i `captureFrozenPresentation`), också från före kompakteringen. Därför räknas den aldrig som en ändrad presentation, och inga spelbords spelinställningar binds om för den. En ny eller redigerad upplevelse fryses kompakt. Nytt spelbord jämför miljön efter kompaktering. En upplevelse som valideringen skulle neka efter avrundningen, till exempel en mycket liten mask, fryses exakt.

Det frysta innehållet omfattar miljöerna (`lanes`) med tre lager (bakgrund, dealer, bord), tillåtna val och förval, `playback.media` med fullständiga medieposter och `registeredDealers` (eget ID, visningsnamn och grundloopens medieport med UUID, SHA-256, storlek, MIME, sökväg och klassificering). Spelklienten och partnerportalen läser samma projektion (`readPackagePresentation`); kuvertet exponeras aldrig råt. En publicerad version utan fryst lagerformat måste publiceras om innan det kan redigeras i de nyare vyerna.

Spelbord (schema 2) skiljer miljö och uppspelningsbindning: `{schemaVersion: 2, id, name, operatorId, presentationLaneId, gameLaneId, state}` och ett `game` (saknat fält läses som blackjack). Spelbordets ägare, den publicerade versionens `tables` och `lanes`, den frysta presentationen och uppspelningsbindningen måste stämma; en uttrycklig `table`-query kräver ett levande spelbord och ger aldrig ett annat spelbord som reserv. Ett valt spelbord gör inte en ändring i miljön spelbordsspecifik; spelbordets egna val går via `roomOverrides`.

`operator_packages.rooms` är spelbordens enda lagrade källa. Studio 023 krävs. Admins `administration.rooms` är en serverprojektion av varje bolags senaste publicerade version inom exakt environment/workspace; dokumentet lagrar bara övriga administrationsfält. Rumsskrivningar publicerar den uttryckliga rumslistan tillsammans med `tables` och behåller dokumentets revisionskontroll i samma transaktion. En fristående dokumentändring får inte lägga till, ändra eller ta bort spelbord. Vanliga material- och utseendepubliceringar bevarar den publicerade versionens spelbord.

Historiska publicerade versioner med `rooms: null` förblir oföränderliga och får inga spelbord från dagens dokument i revisionsvyer. Spelkonfigurationer kan fortfarande peka på ett sådant äldre materialpaket: den betrodda serverporten validerar konfigurationskedjan och skickar den senaste publicerade versionen separat som `roomAuthorityPackage`. Presentation, konfigurationsversion och medie-URL:er behåller källpaketets revision. Dagens publicerade version avgör ägare, rumsbindning och live-status; paus, arkiv eller borttagen medlemskap stänger även en äldre spelkontext. En låst pågående hand får behålla sin tidigare konfiguration efter en senare inställningspublicering.

Partnern får endast återöppna sin egen obrutna paus. Den senaste explicita `package.publish`-händelsen för spelbordet måste vara en partnerpaus; hela paketkedjan till dagens revision ska behålla bordet och dess pausade status. Admins öppna–pausa och arkiv–återställ bryter detta bevis. Dokumenthistorik används inte som rumskälla.

## Spelbordets effektiva dealer

Materialproducent, publiceringsvalidator, launch och åtkomst till delat bord använder samma paketbundna val (`resolvePackageRoomDealer`): spelbordets `roomOverrides` före bolagets standard och därefter miljöns standard, alltid inom miljöns publicerade `allowed` och bolagets spelbord. Bolagets `dealer: null` rensar dess standard. Ett ogiltigt uttryckligt rumsval ger ingen reserv. Vid ett spelbord med publicerade spelinställningar nekas en avvikande `?dealer=` före klientstart; spelbord utan publicerade spelinställningar behåller sitt tillåtna queryurval.

## Spelinställningar och materialbindning

Spelinställningar (`room game config`, `packages/presentation/contracts/room-game-config.mjs`) gäller blackjackrum och består av `language` (`en` eller `sv`) och `limitPreset`:

| Insatsnivå | Min–max | Sidoinsats max | Marker | Påfyllning |
| --- | --- | --- | --- | --- |
| `casual` | 1–500 | 50 | 1, 5, 10, 25, 50, 100 | 500 |
| `prive` | 5–2 000 | 200 | 5, 10, 25, 50, 100, 500 | 1 000 |
| `high` | 100–25 000 | 1 000 | 100, 500, 1 000, 5 000, 10 000, 25 000 | 50 000 |

Tiderna är fasta: 20 s för insatser och 15 s per beslut.

Flödet (`apps/admin/lib/rooms/room-game-config-api.mjs`, `GET`/`POST /admin-app/api/admin/room-game-config`):

1. **Utkast.** `save-draft` sparar `{roomId, operatorId, revision: 'room-config-<uuid>', basePackageRevision, gameConfig}` i administrationsdokumentets `roomGameConfigs` (kräver v23) med revisionskontroll mot både dokument och publicerad version.
2. **Materialprov.** Servern härleder materialet ur den publicerade versionen, inte ur Admins begäran: `{revision, dealerId, language, leadMs, cardMs, media: [{id, sha256}], film?}`. Varje medieport måste finnas fryst i den publicerade versionen för rätt dealer, vara oförändrad i registret, inte arkiverad eller raderad, och en talad replik måste ha godkänd tagning för rätt språk och replik. Saknat material blockerar publiceringen med en namngiven orsak (`native_material_*`), aldrig med fixturtider eller ett annat språk. Talfria native-v2-planer med film, till exempel Hit och Split, får serverns sluttid från den exakt valda filmkedjan: hela bildrutor i naturlig hastighet, valda skotransitioner, öppningsmarginal och mellanrum. En talfri turväxling utan film, som Stand till nästa hand, öppnar nästa beslut direkt med hela beslutsfönstret. Planer med tal räknas efter innehållet, se **Planens tidsbudget** nedan. Redan committade planer behåller sina lagrade sluttider även vid återanslutning.
3. **Publicering.** `publish` kräver att utkastets `basePackageRevision` är den aktuella publicerade versionen. Det skriver i samma transaktion ett nytt publiceringsnummer, en fryst rad i `croupier_game.shared_table_configs` (`configVersion`, spelbord, bolag, publiceringsnummer, scen, presentationens hash, språk, gränser, marker, tider, `leadMs`, `cardMs`, material) och flyttar spelbordets huvud i `shared_table_config_heads`. Den publicerade versionens `branding.roomGameConfigVersions[roomId]` pekar på versionen.

En senare vanlig paketpublicering tar med bundna spelbord: är spelbordets effektiva presentation oförändrad behålls versionen, annars skrivs en ny version med samma språk och insatsnivå och omräknat material. En paketpayload kan inte själv ändra `roomGameConfigVersions`. Spelmotorn läser alltid spelinställningarna via den frysta versionen.

**Filmat material.** Nytt material använder `native-film-v2-<sha256>` och kräver runtimekapabilitet **v31** innan spelinställningar skrivs. Producenten (`packages/presentation/server/native-room-game-material.mjs`) utgår från den frysta presentationen, vald dealer, registrerad filmprofil, exakta UUID, hashar och storlekar, talidentiteter och mätkvitton; den läser inget gammalt dealerregister. Den härleder nödvändiga tagningar genom samma sekvensplanerare som servervalet: alla sju platser, öppning, split, vändning, dealerns dragkedjor och de sparade skoövergångarna med uppmätta längder (`film: {schemaVersion: 1, profileId, transitions: {toShoe, fromShoe}}`). Blandade språkbanker och ofullständigt material nekas. Historiskt `native-film-v1` behåller sitt fullbankskontrakt. Den kompletta händelselistan planeras före commit, och en saknad nåbar tagning rullar tillbaka spel, saldo, ledger, kvitto och outbox.

**Planens tidsbudget.** Mätningen i produktionen den 5 november (Vera och Orbit) visade att en hand tog cirka 60 s från Redo till resultat, och att dealern stod i vila nästan halva tiden. Reservbudgeten `leadMs + draws * cardMs` räknar två längsta repliker och placebets per plan och båda skoövergångarna per kort, även när planen bara har en gest. En native-v2-plan med tal räknas därför efter vad den spelar (`nativeRoomSequenceDurationMs`):

- den exakta filmkedjan: hela bildrutor i naturlig hastighet, de skoövergångar som används, öppningsmarginal och mellanrum;
- varje repliks uppmätta längd, en gång;
- 400 ms per klipp som planen spelar, alltså varje replik, tagning och skoövergång (`NATIVE_ROOM_CLIP_MARGIN_MS`). En replik spelas hel från första rutan, så bordsklockan tar inte igen dess select, fil och start som för en sen tagning.

Placebets ingår inte, eftersom en ny plan avslutar insatsfönstrets replik direkt. Replikernas längder läses ur den publicerade version som spelbordets spelinställningar är bundna till (`nativeRoomSpeechDurations`): den längsta godkända tagning eller gest som materialet listar för repliken, alltså standarden och varje variant som select kan välja. Motorn läser dem aldrig med SQL i speltransaktionen. Den läser dem i förväg (`prepare` i `shared-room-filmed-steps.mjs`): i bakgrunden för varje spelbord som schemaläggarens pass ser, och väntande högst 1,5 s före ett Redo-, beslut- eller försäkringskommando och före en tick, alltid utanför transaktionen. Jakob 6 november 2026: före det fanns längderna bara när en socket hade läst insatsfönstret, så första handen efter en omstart eller deploy av motorn fick reservbudgeten och knapparna tändes cirka 20 s efter sista kortet. Saknas längden ändå för en replik får den repliken 5 s (`NATIVE_ROOM_UNMEASURED_LINE_MS`) i samma kedja, aldrig mer än reservbudgeten, och motorn loggar `shared_room_plan_budget_fallback` med koden `unmeasured_lines`, spelbord, konfiguration, repliker och budget. För Vera och Orbit blir en sådan givplan 15,6 s i stället för 34,6 s. Materialet `native-film-v1` behåller reservbudgeten och loggas med koden `frozen_reserve`. Talfria planer behåller sin exakta kedja. För Vera och Orbit blir givplanen 15,6 s i stället för 34,6 s och dealerns tur 9,8 s i stället för 20,8 s. Beslutstiden (`actionMs`) och insatsfönstret (`betMs`) ändras inte. Materialets `leadMs` och `cardMs` och dess revision är oförändrade, och budgeten lagras bara i den committade planen. Befintliga spelbord får därför den nya budgeten utan ny publicering och utan ny kapabilitet.

**Villkorad givvariant.** En icke-standardvariant för `deal.player.*` kan bära `variant.filmedProfile`: en egen `measured`-profil med exakt en tagning kopplad till variantens `videoGenerationId`. Sparning och frysning kontrollerar dealer, klipp-ID, hash, situation och poser. Den inhemska materialproducenten kontrollerar dessutom mätkvittots fps/bildrutor, ljudets överlämning och samma plan, kortstorlek och landningspositioner som basprofilen. Den skriver `film.schemaVersion: 3`, som behåller basprofilen och lägger till högst 16 unika `variants: [{id, profile}]` per dealer. Ett gammalt format utan egna varianter behålls oförändrat. Formatet kräver samordnad runtimekapabilitet 43 före skrivning. Varje variant behåller egna kontakt-, landnings- och slutrutor. Den får bara ersätta en redan beslutad öppen spelargiv med samma start-/slutpose; kort, utdelningsordning och spelutfall påverkas inte.

Ett kvitterat uppspelat dealersvar kan ge ett privat engångsvillkor bundet till bolag, spelbord, dealer, paket-, konfigurations- och personarevision. Genererad text eller spelarens chatt räcker inte. `played` är klientens uppspelningskvitto, inte bevis på att någon hörde ljudet. Den befintliga lokala regelväljaren kan använda villkoret när givens publicerade läge är `rules` (Automatik) eller `active` (OpenClaw, en överuppsättning av Regler). Övriga lägen och saknad, borttagen eller inkompatibel variant behåller standardgiv och väntande villkor. Ingen modell anropas i speltransaktionen.

Variantval, dess tidsbudget och förbrukning av villkoret sparas atomiskt med spelsteget. Återförsök, spelkanal och HTTP läser samma låsta profil/tagning/medieidentitet. En längre tagning förlänger planen med sin uppmätta tid; ett befintligt talutrymme förkortas inte. Klienten använder variantens egna landningsrutor. Den interna planläsaren använder spelbordets serverägda bolag och konfigurationsversion, samma aktuella materialkontroll och samma yttersta transaktion före rum-/spelarlåsen; den skapar ingen spelarsession. Formatet aktiverar inget material: kompatibla läsare, aktuell behörighetskontrollerad materialtillgänglighet och godkända egna mätningar krävs före publicering.

## Publiceringsordning

1. Kompatibla läsare deployade (Vercel och Render) och erforderlig migrering applicerad av Jakob.
2. Tal mätt och godkänt i Admin (Röst & tal).
3. Bolagets version publicerad.
4. Spelbordets spelinställningar publicerade.

Ordningen skyddar mot att en publicerad version eller en spelinställning pekar på material som spelmotorn inte kan läsa eller som inte är godkänt. Admin-publicering i produktionen görs av Jakob, när koden är live.

## Presentationshändelser

Spelmotorn skriver presentationshändelser först när spelsteget är committat; klientens kort, tillåtna drag eller resultat ersätter aldrig serverns kvitto. Händelsetyper, publika fält, fack och klippval är maskinläsbara i [signalkontraktet](../../packages/presentation/contracts/engine-signals.json) med läsguiden [SIGNALER](../games/SIGNALER.md); provet `test/presentation/runtime/engine-signals.mjs` håller kontraktet och koden i takt.

**Enspelarbord.** Spelarens senaste presentation ligger i `croupier_game.native_presentations` (en rad per spelare med `request_id`, `version` och payload). `POST /api/presentation/select` slår upp dealinstruktionen där för aktuell spelare och version; browserns kort och handindex används inte, och dolt hålkort maskeras även i urvalet. Fel version, fel hand eller saknad händelse avvisas. Exakt familj gäller både för standard och variant; en annan box eller replik lånas aldrig.

**Delat bord.** Koordinatorn (`services/game/games/blackjack/table/coordinator.mjs`) skriver varje committat steg som en rad i `shared_table_outbox` med kontraktet `blackjack-presentation/1`: sorterad offentlig vy före och efter, åtgärd, `windowId`, `configVersion`, språk och tider. Mottagaren (`services/game/games/blackjack/presentation/postgres-receiver.mjs`, schema 010) gör en låst kontroll per spelbord: högre version lagras, exakt samma version med samma innehåll godtas utan ny skrivning, lägre version är inaktuell och samma version med annat innehåll är ett leveransfel. Mottagarens rad är spelbordets aktuella presentation vid återanslutning. Mottagaren har ingen skrivväg in i spelet.

`presentationForRow` (`outbox-presentation.mjs`) översätter raden till händelser i katalogens fack:

| Spelhändelse | Fack |
| --- | --- |
| Utdelning till spelare | `deal.player.left`, `deal.player.centre`, `deal.player.right` (box 0–1, 2–4, 5–6) |
| Utdelning till dealern | `deal.dealer` |
| Kortvändning | `reveal.dealer` |
| Vila | `idle.ready` |
| Replik | `speak.goodluck`, `speak.insurance`, `speak.double`, annars `speak.other` med replik-ID |

Dealer kommer in / går ut (`transition.scene`, `enter`/`exit`) har ingen spelhändelse i tabellen: det delade bordet startar klippet ur ögonblicksbildernas spelarlista (`playSceneTransition`), se [helscensklippen](#dealer-kommer-in--går-ut-helscensklipp). `turn` och `settle` är spelfakta, inga mediefack; nya skrivningar till sådana videofack avvisas. Tyst beteende använder `idle.ready` och tal exakta `speak.*`-fack. Varje replik får ett stabilt `lineId` ur spelbord, `talkId`, index och replik, så samma committade rad ger samma ID vid omspelning. Ett nytt insatsfönster ger repliken `placebets` och vila; insamlingen (`collect`) rensar bordet utan egna klipp.

Ett avslutat kommandos `turn`/`settle` får trigga ett kopplat vilobeteende (`rules`) en gång per version och händelse. Svaret binds till presentationsversion och publicerad version, löper ut efter 30 sekunder och går till samma vilokontroll som redan hanterar kvot, talprioritet och klippgränser.

## Delat bord

En avgjord runda öppnar nästa betfönster själv `RESULT_HOLD_MS` (4 s) efter resultatet (`round.next`, samma
`resetRound` som `next`, så fönstret binder senaste publicerade version). **Nästa runda** öppnar det direkt; ett klick
som kommer efter tiden gör ingenting. En sittande spelare som inte satsar lämnar sina rutor efter
`FULL_TABLE.idleSeatMs` i fönstret, så en frånvarande spelare blockerar inte längre bordet.

Ett nytt fönster med samma konfiguration öppnas direkt i klienten, och bindningen bekräftas bakom vyn
(`confirmWindow` i `shared-room-app.mjs`). Läsningen tog 3–6 s i produktionen 6 november, och vyn väntade in den.
Svarar den med fel eller en annan bindning läser nästa snapshot bindningen först och stannar där. En ny konfiguration
läses alltid före media och kontroller, och servern prövar varje kommando som förut.

### Öppningsrepliken under given (`speak-moving`, PR E)

Jakob 8 november 2026 om Mauds inspelning: "Hon ska röra på munnen när hon pratar, medan hon delar ut." På det delade
bordet kan rundans öppningsreplik genereras för spelarna vid bordet och sägas över öppningsgiven, i stället för den
bakade `goodluck` före korten.

- **Servern** (`services/game/shared-room/shared-room-opening-line.mjs`): rundans första insats ber om texten (kort,
  personlig, spelarnas visningsnamn, högst cirka åtta ord, dealerns persona; `openClawOpeningLine` på den vanliga
  OpenClaw-vägen) och förvärmer GPU:n samtidigt. När texten finns renderas repliken mot den giv bordet kommer att dela
  (`predictOpeningEvents`: varje ruta höger till vänster, dealerns öppna kort, rutorna igen, hålkortet). En replik per
  rum och runda (betfönstret), högst två renderingar om rutorna ändras. En runda vars replik har använts, släppts eller
  löpt ut (120 s) får ingen ny, hur länge fönstret än står öppet (avslutsmarkering per rum och runda, de senaste 256).
  Ingen fråga och ingen förvärmning startar om ingen socket i rummet har bett om `opening-speech`
  (`hearsOpening` i `shared-room-channel.mjs`); en senare insats provar igen när någon lyssnar.
- **Emils tider** (`openingSpeechCue` i `moving-speech-deal-plan.mjs`): rösten börjar 600 ms in i greppet mot skon
  före första kortet, eller 62 % in i ett korts tagning efter det; munkartan börjar 220 ms tidigare på en hel ruta av
  tagningen (arbetarens ledtid, `LEAD_MS`). `cue.silenceMs` är tystnaden före rösten, så att talruta k är givens ruta k
  från första tagningens första ruta. Kropp och kort kommer från originaltagningarna.
- **Vid `start`** avgör servern en gång (filmstegsläsarens `enrich`, efter `withFilmedSteps`): är repliken klar och
  renderad för exakt de tagningar starten fick (`committedOpeningTakeKey`) får startens `goodluck` en `moving`-del
  (`withMovingOpening` i `partner-presentation.mjs`): `{speechId, planKey, text, cue}`. Händelsen är fortfarande
  `speak goodluck` med sitt standardklipp, så en klient utan biljett spelar `goodluck` som förut. Varje socket får en
  egen biljett i ramen `shared-room-opening-speech` (bara sockets som öppnats med `OPENING_SPEECH_QUERY`).
- **Reservationen** (`createRoomDealReservations`) gäller rummets runda och tagningsnyckel. En ny runda, en start med
  andra tagningar eller en släppt rendering gör att `assertCurrent()` kastar `moving_deal_changed`; reläet
  (`planKey`/`planCurrent`, `retirePlan`) stänger då sändningen och sena paket når ingen tittare.
- **Reserv:** ingen text, en text som inte duger, en bank utan givklippen (`moving_deal_source_mismatch`), en replik som
  inte är klar vid `start`, en start som visar hålkortet direkt (dealerns blackjack) eller andra tagningar ger
  `goodluck` som i dag. Given väntar aldrig. Klienten (`shared-room-presentation.mjs` `openingRun`) väntar högst
  1,2 s på att repliken börjar; annars spelas `goodluck` på sin plats. Talspelaren spelar givens tagningar med munnen
  och lägger varje täckt kort när dess tagning är slut. Slutar repliken mitt i given tar mediavägen resten av korten.
  Pose-gaten (`speech-pose-gate.mjs` `reserveDeal(..., {room:true})`) avbryter repliken vid reveal, avräkning eller gest.
- **Körningen** (`moving-speech-runtime.mjs` `forRoomOpening`) är talporten. Repliken är ett rumssvar utan frågeställare:
  ägaren är rummet (`room-opening:<rum>`), och samma antagning, budget och journal gäller som för varje svar. `prewarm`
  antar och skickar jobbet medan texten tas fram. `prepare` kör `prepareMovingDealPlan` på den förutsagda kvittensen
  (rummets frysta kontext och bankens källmängd) före röst och antagning (vid förvärmning före rösten), binder
  reservationen till planens tagningsnyckel (`preparedOpeningTakeKey`), lägger `cue.silenceMs` tystnad före rösten och
  öppnar reläet med `planKey`/`planCurrent`. Bufferten väntar tills starten delar ut biljetterna; utan lyssnare stoppas
  jobbet först när någon har haft en biljett. En andra rendering (andra rutor) får en egen journalnyckel. En bank utan
  givklippen ger `moving_deal_source_mismatch` utan att något betalt jobb startar (ett förvärmt jobb stoppas).
  Förvärmningen får replikens avbrottssignal, så ett inskickat jobb stoppas när repliken släpps. Fick ingen socket en
  biljett vid starten stoppas bufferten direkt (`discard`). Dealerns varma hålltid förlängs först när repliken spelas
  (första biljetten), inte när den förvärms eller renderas. Repliken går före spelarens fråga på samma dealer under
  fönstret: medan den förvärms eller renderas håller den dealerns GPU, och en fråga får då ingen egen förvärmning och
  gör sitt enda försök med texten (sessionens upptagetregel kan avböja det rörliga talet; svaret står då kvar som text).
- **Inkopplingen** (`server.mjs`): med `CROUPIER_MOVING_SPEECH_ENABLED=1` skapas `createSharedRoomOpeningLine` med
  körningens port (läses per anrop, eftersom körningen startar efter rumstjänsten), `requestLine` på OpenClaw
  (`openClawChat` med `escalate:false`, dealerns persona ur statusen) och spelarens visningsnamn, och ges till
  `createSharedRoomService({openingLine})`. `describe` ger också rummets operatör, som rumspubliceringen läses med.
  Är rörligt tal av saknas porten och funktionen är av. Saknar dealern bana eller aktiv röstprofil ställs ingen
  modellfråga och inget jobb startar. I båda fallen spelas `goodluck` som förut. Klientens `opening-speech=1` släpps
  igenom av motorns och plattformens socketvägar (`shared-room-upgrade.mjs`, `server-transport/paths.mjs`) bara efter
  `chat-reactions=1`. En äldre server som vägrar frågan ger först ett försök utan repliken, sedan utan reaktioner. Felsökning:
  [Öppningsrepliken](RORLIGT-TAL-FELSOKNING.md#öppningsrepliken-tal-medan-hon-delar-ut).

Flera spelare vid samma blackjackbord. Inkopplingen styrs av `CROUPIER_SHARED_TABLE_ENABLED` på spelmotorn och kräver Postgres med spelmigreringarna 008–010 (start avbryts annars; inget installeras vid start). Preview och produktion kör `CROUPIER_SHARED_TABLE_ENABLED=1` (verifierat 30 oktober 2026). Drift- och återställningsläget beskrivs i [ENVIRONMENT-RESTORATION](../operations/ENVIRONMENT-RESTORATION.md) och [NEXT-AGENT](../NEXT-AGENT.md). Se [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md#delade-blackjackrum--avgränsad-inkoppling).

- Rumsvägarna är `/shared-room/*` (WebSocket via Vercel-tjänsten `speech`) och `/api/shared-room/*`. I enkel-origin-layouten (PR #442) godtas den publika originen som webbläsarorigin.
- Spelinställningarna binds per insatsfönster: ett nytt fönster binder spelbordets senast publicerade `configVersion`, och en pågående runda behåller sin version även om en ny publiceras. Spelarna får alltså den nya versionen vid nästa runda; ett tomt bord får den direkt när någon sätter sig. Ett orört fönster (insatsfas, ingen ruta tagen, inga insatser) har ingen deadline och ingen tick som stänger det, så den första `join` läser spelbordets senaste version och öppnar vid en ny version ett nytt fönster på den (nytt `windowId`, `presentation.window`), i samma transaktion och med samma regel som efter en runda (`resetRound` i `coordinator.mjs`). Ett fönster där någon har en ruta eller insats behåller sin version, och schemaläggarens pass läser aldrig versionen. Plånbok, sko och audit är serverns.
- Fullt bord (K6, värdena i `FULL_TABLE` i `services/game/games/blackjack/table/coordinator.mjs`): en tittare utan plats vid fullt bord skickar kommandot `wait`. Registreringen gäller i 30 s, och klienten förnyar den var 10 s (`public/shared-room-waiting.mjs`). Finns en giltig registrering när rundan återställs (`next`), behåller varje spelare högst 3 platser, de som spelades först. Inget tas från en pågående runda. En spelare som varken satsar eller skickar något kommando på 90 s i insatsfönstret släpper sina platser (ticken `seat.idle`). Klockan hör till fönstret (`windowAt` med fönstrets id). Ett fönster som en motor utan klockan har öppnat får ingen sådan tick, till exempel ett äldre spelbord, den gamla instansen under en deploy eller efter en rollback. Där gäller bara frånvaroregeln. Registreringen syns inte i någon snapshot och ger ingen ny ram. En förnyelse inom 5 s skriver inte om spelbordet (`WAIT_WRITE_AFTER_MS`), så ett förlorat svar ryms inom de 30 s.
- Spelarens presentation läses via `GET /api/presentation/shared-room/<rum>/binding?configVersion&windowId` och `/config?operatorSlug&roomId&packageRevision&dealerId` samt `room-idle`, `room-video` och `room-layers` under samma prefix, alla bundna till spelbordets aktiva fönster och den publicerade versionen (`services/game/shared-room/shared-room-presentation-http.mjs`).
- Kommandon delar den scopade databastransaktionen; samtidiga och upprepade kommandon är idempotenta per `commandId`. Tysta spelbord får inga tick, och en ledig plats frigörs.
- En partnerlanserad session sitter vid bordet med en spelares rättigheter när partnernyckelns bolag (`croupier_auth.api_keys.operator_id`, spelmigrering 012) är spelbordets bolag ([bolagskontraktet](../games/partner-api.md#company-binding)). Ett annat bolag eller en nyckel utan bolag får sidan *Nyckeln gäller ett annat bolag* respektive *Nyckeln saknar bolag* (403) i stället för spelet, och rumssocketen stängs med 1008 och koden `partner_operator_mismatch` eller `partner_key_unbound`, som klienten visar utan nya försök.
- WebSocketen är en läsande snapshot-kanal (`services/game/shared-room/shared-room-channel.mjs`); kommandon går över HTTP. En socket läser om spelbordet när den egna instansen committar (kommando, tick eller mottagarens presentationsversion) och när motorns pass rapporterar spelbordets committade versioner (`observeRoom`). Passet läser ändå varje spelbords tillstånd var 250 ms. En socket som har skickat en lägre version läser därför om en gång, utan extra SQL och utan polling. Det täcker commits från en annan motorinstans: [F11:s driftprov](../plans/organisation/F11-DRIFTKVITTO.md) på e8d0b935 verifierade 169 s samtidigt gammalt/nytt socketflöde fram till den gamla gatewayens faktiska offentliga drain. Använd serverns lifecycleloggar som gräns; varken ett antaget providerintervall eller klientens senare 1012 är i sig bevis för när servern slutade leverera. Har mottagarens rad inte kommit än skickas ingen ram med blandade versioner; samma observation provas om högst en gång per sekund. Vid SIGTERM stänger tjänsten varje rumssocket med 1012 `shared_room_restart` direkt, och klienten återansluter. Nya kommandon får då 503. Ett kommando som redan är inne blir antingen helt committat eller helt tillbakarullat; avbryts det före COMMIT lämnar det varken kvitto eller ändrat spelbord.
- **Varför en bordssocket stängs** (11 november 2026; i produktionen stängdes Mauds bords socket ungefär 4 s efter rundans första insats, två gånger på tolv rundor, utan spår i loggen). Motorn skriver `shared_room_socket_closed` för varje rumssocket som stängs: `by` (`engine`, eller `peer` för webbläsaren och Vercel-bryggan, vars livstid ger 1001), `code`, `reason`, motorns egen `cause` (`read_timeout`, `read_failed`, `read_behind`, `inconsistent`, `invalid_state`, `unauthorized`, `expired`, `backpressure`, `send_failed`, `socket_error`, `read_only`, `restart`, `capacity`, `internal`), `ageMs`, `lastReadMs` och `frames` (lägesramar socketen fick), och när en omläsning pågick eller väntade på sitt nya försök när socketen stängdes `readingMs` och `readingStep` (`check`, `read`, `project`, `recheck` eller `retry_wait`); en läsning som stängningen avbryter får ingen egen tidsrad. En peers `reason` loggas bara när den är webbläsarklientens egen (`shared_room_closed`) eller bryggans standard (`transport_closed`), eftersom webbläsaren väljer texten. En omläsning som tar minst 1 s, faller eller stänger socketen ger `shared_room_read_timing` med ms per steg (`checkMs` och `recheckMs` för de två revalideringarna, `snapshotMs`, `presentationMs`, `totalMs`), steget som hängde (`pending`), `retry`, `timeoutMs` och `poolWaitingMax` (flest frågor som väntade på en anslutning i motorns pool, som har 8). Enda id:t är `socketNonce`, samma som i `shared_room_socket_identity`; aldrig spelare, session eller rum. Ett läsningspar har 4 s på sig (en revalidering kan vänta upp till 3 s på Studios scope-lås, `lock_timeout` i `packages/studio-registry/server/repository.mjs`), och ett par som tog för lång tid eller föll läses om en gång efter 250 ms innan socketen stängs med 1011 (ett nytt försök per omläsningsomgång, som en commit-signal eller en observation startar; en skickad ram nollställer det). 403 och ett par som projektionen vägrar stänger direkt som förut. Kommandots tid (`shared_room_command_timing`: `op`, `authorizeMs`, `transactionMs`) når också loggen. Uppföljning: sök i Render-loggen för `croupier-v3` på `shared_room_socket_closed` och `shared_room_read_timing`, och para ihop dem med `socketNonce`.
- **Filmfel från spelaren** (11 november 2026): när bordets klient inte kan spela en film (texten *Filmen kunde inte spelas.*, till exempel `local_film_no_presented_frame`) postar den felet en gång till `POST /api/shared-room/<rum>/film-error` (`services/game/public/shared-room-film-report.mjs`), och motorn loggar `shared_room_film_failed` (`services/game/shared-room/shared-room-film-report.mjs`): `code` (`local_film_*`, annars `local_film_failed`), `clipId` (klippets UUID), `kind` (stegets slag), `hidden`, `shown` och en grov enhetsklass (`device` phone/tablet/desktop/unknown, `os` ios/android/other). User agent lämnar aldrig webbläsaren, och rum, spelare och session loggas inte. Rutten kräver inloggad spelare och exakt origin, tar JSON på högst 512 byte och tar emot högst 60 rapporter i minuten per process och 6 per session; klienten skickar högst 6 i minuten, en per kod och klipp.
- Spelarens bordslayout (`services/game/public/shared-room-view.mjs`, regler i `shared-room-layout.mjs`, K04 F12–F16): platserna står där kompositionens bordsgeometri placerar dem. Med automatisk landning är det dealerns filmade landningar (`packages/presentation/contracts/filmed-profiles/`); med manuell geometri är det Admins placering på bordsgrafikens boxar. Utan kompositionsplan står de under dealerns filmade landningar, och den kalibrerade raden gäller bara en dealer utan filmprofil. Bordsgrafik som är bredare än landningarna ritas om efter dem, så att kort och markörer hamnar på samma box. Bara `#actions-top` beslutar (den nativa minibaren `#actions` döljs). När en av dess knappar har fokus väljer H, S, D och P Hit, Stand, Double och Split genom samma knapp (`shared-room-shortcuts.mjs`); utan fokus där gör bokstäverna ingenting, så en felaktig tangent aldrig dubblar eller splittar en insats. Panelen är en sammansatt kontroll: med fokus på vilken som helst av dess knappar gäller alla fyra tangenterna, också D och P ([tangentbordsproven](../../test/rooms/shared-room-shortcuts-browser.mjs)). Den skrivna bokstaven avgör (Dvorak och AZERTY skriver H på sin H-tangent); en layout utan latinska bokstäver (kyrillisk, grekisk, arabisk) faller tillbaka på den fysiska tangenten (`code` KeyH, KeyS, KeyD, KeyP). Efter varje ögonblicksbild får panelen fokus tillbaka; stängs knappen som hade fokus av den nya turen (Double efter ett kort) går fokus till panelens första öppna knapp, så nästa tangent inte går förlorad. Begränsning: Safari och Firefox på macOS ger ingen knapp fokus vid klick (systemets inställning för tangentbordsnavigering), så där verkar tangenterna först efter Tabb in i panelen. `aria-keyshortcuts` behålls: attributet betyder enligt WAI-ARIA en genväg som aktiverar eller ger fokus till elementet, inte att den gäller från hela sidan, och skärmläsaren läser den när knappen får fokus, vilket är just då tangenten verkar. Statusrad, Redo, Nästa runda, försäkring och beslutspanel ligger i en egen rad i bottenkontrollerna, så att varken saldo eller marker kan täcka dem. Bottenkontrollerna står i ett samlat fält vid skärmens nederkant, på samma plats i varje runda. Står raden så lågt att fältet inte ryms under den (Kevin V3 vid 1440×900 i provspelet 2026-11-05, där **Alla egna** låg över ruta 4:s insatsruta), delar sig kontrollerna på båda sidor om raden. Mittkolumnen hålls då tom, så att varje insatsruta tar emot sitt eget klick. Markerraden och bordsknapparna tar bara emot klick på själva knapparna ([provet](../../test/rooms/shared-room-bet-spot-browser.mjs), bordet `?plane=low`). Resultatet (senaste vinst och *Rundan är avslutad*) följer den avräknade ögonblicksbilden. Spelmotorn skriver den först vid planens `endAt` (`round.settle`), och klienten tar emot den först när rundans presentation spelat klart eller dess tid är slut (`shared-room-client.mjs` spelar en presentation i taget), så vinsten syns aldrig före korten. Egna platser som ligger tätare än en insatsrad behåller sin huvudinsats, och bara den valda platsen visar Par, 21+3 och Lämna. En telefon visar alla sju boxar med minst 44 px tryckyta och dockar den valda platsens insatser ovanför bottenraden. Med kompositionsplan men utan bordsgeometri behåller planet den högsta bottenrad som setts vid skärmstorleken, så att korten står still mellan faserna. **Ta paus i 24 timmar** sitter bland platskontrollerna, nås i varje fas och bekräftas i en dialog (namnet är inte Spelpaus, som är det nationella avstängningsregistret). Rubriken följer spelbordets insatsprofil (`limitPreset`, annars gränser och marker), och en bruten anslutning visar en skylt med **Återanslut**. Layouten provas i Chrome med `test/rooms/shared-room-layout-browser.mjs` vid 1440, 1920, 390 och 320 px, tangenterna med `test/rooms/shared-room-shortcuts-browser.mjs`.

## Uppspelning

### Spelbild och lager

Ordningen bakifrån är **bakgrund → frilagd dealer → bord → spelets kort, marker och knappar**. Bakgrunden är spelneutral och ljudlös; den får aldrig ersätta, blockera eller synka om dealerns tal eller kortflöde. Ett lager som är inbakat i en dealerfilm kan inte bytas separat, och grön bakgrund kräver friläggningsbart källmaterial (`packages/presentation/contracts/dealer-compositing.mjs`). Hela 1080×1920-filmen visas med `object-fit: contain`. Spelbilden monteras av `packages/presentation/runtime/published-scene.mjs` och hålls dold tills första bildrutan finns (`services/game/public/presentation-startup.mjs`).

Spelkorten är serverns 2D-överlägg. Ett filmat kontaktspår används bara när det är bundet till exakt filmhash, profil och aktuell spelplan; ändrad bindning återgår till stilla serverkort. Byte av bord, bakgrund eller dealer är spärrat under en pågående runda. Spelarens val begränsas av den publicerade versionen; ingen URL från query eller localStorage hämtas. Ett lager ritas först när hela bilden har kommit (`compositor.js` `pictureUnready`, samma kontroll för WebGL, CPU-reserven och tonläsningen): en halvladdad bordsbild gav tidigare en svart rektangel över dealern och filten (produktionen 8 nov 2026). En dealer vars matt inte är klar ritas inte än. Ett valt bord vars bild inte går att hämta tas bort efter omförsöken; spelet glömmer valet och återgår till scenens eget bord mellan rundorna (`presentation-composition.mjs` `onTableUnavailable`, `player-choices.mjs` `forgetTableChoice`).

Canvasen ritar det fönstret visar, aldrig under 1280 px på långsidan och aldrig över scenens egen storlek
(`renderScale` i kompositören; pixeltätheten räknas högst 1,5 gånger, så en mobil stannar vid 720 × 1280).

Grönnyckelns mörkergolv är G 0,18–0,32 (46–82 av 255). Under det nycklas inget bort, hur grönt det än är, eftersom
genererad video tonar mörka kläder och metall grönt (Orbits midja, RGB 12/27/10), medan skärmen ligger över G 131.
Samma golv står i kompositören, dess CPU-reserv, `keyAlpha`, `keyGreenPixels`, lobbyns filtergraf och
Studios `DealerLayer` (`apps/studio/scene/DealerLayer.tsx`). Snabblägets mätskript räknar kvar med det gamla golvet och är därför strängare.

**Kantbehandling, handskugga och scenton (Jakob 7 och 8 november).** Tre steg i kompositören ([compositor.js](../../packages/presentation/compositor/compositor.js)) gör att en grönnycklad dealer ser ut att höra hemma i scenen, utan inställning i Admin, och är lika i WebGL och CPU-reserven:

- *Kantbehandling* (`EDGE`): matten mjukas över 2 källpixlar i nio tappar och äts sedan 1 px in (`edgeAlpha`), så att den yttersta pixeln, där skärmens brus sitter, inte fräser mellan rutorna. En kantpixel som filmen blandat av henne och skärmen får högst den täckning dess egen färg säger (`edgeUnmix`): dess gröna överskott mellan skärmens (läst 3 px ut) och hennes (6 px in). Nyckeln ensam höll en pixel med upp till ungefär en tredjedel skärm hel, och kantrensningen gav den hennes inre färg, så fingrarna fick en hård hudkant mot filten (Jakob 8 november: "fingrarna ser inklistrade ut"). En kantpixel (genomskinlig eller inom 3 px från skärmen) med grönt i filmen tar upp till 0,6 av färgen bakom sig (`edgeSpill`), läst per pixel i bilden som står där (`behindAt`): bakgrunden bakom kroppen, bordet (med spelarens filtfärg) bakom armarna och händerna; medelfärgen (bakgrundens synliga del, bordets bortre tredjedel) där bilden är genomskinlig eller tar slut. Inre pixlar (alfa 1, inget grönt) behåller sin färg. Kevins gamla krympning (0,3 vid skärmen) är ersatt av erosionen, och kantsökningen läser skärmen med en mjuk ramp i stället för ett steg. `key.edge {erode, soft, spill}` styr en enskild dealer om hennes kompositionsinställning bär fältet; det publicerade kompositionskontraktet har det inte i dag, så alla får standardvärdena.
- *Handskugga* (`HAND_SHADOW`): filmens skugga under händerna är grön och nycklas bort med skärmen, så fingrarna stod på filten utan att röra den. Händernas pass kastar därför en egen skugga på bordet: dess matt (alfamatten inräknad) 3 källpixlar lägre, mjukad över 8 px i sjutton tappar, högst 0,6 mörk, bara under relingen (konturen eller kontaktraden, också med handmatt), efter bordet och detaljerna och före korten och händerna (pass 3; i CPU-reserven händernas canvasskugga på en egen canvas). Den kräver nyckel, kontaktrad och visat bord och lagrar inget. Relingens kontaktskugga nedan är en annan skugga och fortfarande av.
- *Scenton* (`sceneToneFromPixels`, `dealerToneFromPixels`, `toneGain`): scenens ljus är rummets nyckel, det logaritmiska medlet av Rec. 709-luminansen, som några ljusa lampor knappt rubbar, och dess värme ((R−B)/(R+G+B) av medelfärgen). Båda läses i klienten på den del av bakgrundsbilden scenen visar (`toneView`), hennes siluett borträknad (`viewSkip`), en gång per bild och vy och högst varannan sekund för en filmbakgrund, som bakgrundens svartpunkt. Bordet är samma bild i alla rum och räknas inte i ljuset. Värmen läses som förut: bildens mitt (x 0,2–0,8, y 0,15–0,85) två delar och bordets bortre tredjedel en del (`WARMTH_PARTS`); lästes den på den synliga delen gjorde Takvåningens blå fönster hennes tröja grå i den varma nischen. Till 8 november lästes medelljuset i bakgrundens mitt (två delar) och bordets bortre tredjedel (en del): Kasinohallens lysrör och upplysta vägg lästes som ett ljust rum medan spelaren såg en mörk hall (Jakob: "lite dov belysning, hon känns lite för ljus"). Ett band på hennes höjd prövades och förkastades: väggen bakom dealern är enligt scenstandarden lugn och kontrasterande, så bandet läste Takvåningens och Loungens mörka nisch (0,18 och 0,17) mörkare än Kasinohallens upplysta vägg (0,26), tvärt emot hur rummen upplevs. Dealerns ton och siluett läses på hennes nycklade bild utan grönt i samma kopia som hudtonen, en gång i sekunden (en ruta utan henne tar bort siluetten, och scentonen läses om för varje ny siluett): första läsningen gäller direkt, sedan rör den sig en tiondel av vägen per läsning, så att ett klipp med armarna någon annanstans inte gör henne synbart ljusare eller mörkare. Hennes ljus är också en nyckel (Mauds är 0,96 av hennes medelljus), så ett mörkt rum och mörka kläder mäts lika; den dras halva vägen (logaritmiskt) mot 2,1 gånger scenens, hennes värme 0,6 av skillnaden, aldrig mörkare än −25 % eller ljusare än +15 % och högst ±10 % värme; i ett dovt rum sänks hennes kontrast dessutom upp till 8 % (vid golvet) kring hennes eget medelljus (`dimContrast`), i samma formel för graderingen. Taken finns för att hud och vita kläder inte ska bli grå eller utfrätta. Maud i spelet 8 november (dator/mobil): Kasinohallen −25 %/−23 % (förut −11,5 %), Takvåningen −4 %/−3 %, Skogen +15 %/+14 %. Bakgrundens svartpunkt (`roomGradeFromPixels`) ligger kvar; bakgrundens medelfärg styr inte längre vitbalansen för sig. `scene.roomMatch === false` stänger av båda, och `data-room-grade` visar den vinst dealern får. Tonen räknas i klienten och inte i den publicerade konfigurationen: kompositören läser redan samma bilder för svartpunkten, spelarens val av bakgrund och bord byts utan ny publicering, och ingen kapabilitetsversion behövs.

**Djupskärpa och filmkorn (Jakob 8 november).** Jakob jämförde rummen: Kasinohallen är bäst för att bakgrunden är lite dimmad så att skärpan ligger på dealern, medan Takvåningen och Skogen känns för skarpa och onaturliga. Kompositören ([compositor.js](../../packages/presentation/compositor/compositor.js)) gör därför två saker, lika i WebGL och CPU-reserven och utan fält i den publicerade konfigurationen (ingen kapabilitet):

- *Djupskärpa* (`SCENE_DEPTH`, `backgroundSharpness`, `depthRadius`): bara bakgrundsbilden mjukas, aldrig bord, detaljer, dealer eller kort. Styrkan följer hur skarp bilden är: Laplace-variansen i en kopia 512 px bred delad med den i en kopia 128 px bred, läst en gång per bild (en films första ruta) i delen bakom dealern (x 0,1–0,9, y 0,1–0,62). Ett skarpt foto har ungefär lika mycket detalj i alla skalor, en redan oskarp bild tappar den fina. I spelet läser Kasinohallen 0,11, Takvåningen 0,69 och Skogen 0,86; under 0,25 mjukas inget, från 0,65 fullt, linjärt däremellan (`depthStrength`). Båda kopiorna har fast bredd, så en 4K-bild och en 1920-bild läses lika. Full radie är 0,4 % av scenens kortsida (cirka 4,3 scenenheter), så oskärpan på skärmen är densamma oavsett bildens egen storlek (`depthRadius`). En stillbild mjukas en gång per bild och radie på en canvas med canvasens `filter: blur()` (ovanpå bilden själv, så kanterna förblir hela); båda renderarna ritar den, och kantens färg bakom henne läses ur den. En film, eller en webbläsare utan canvasfiltret, mjukas när den ritas (en skiva i tre ringar, ungefär en gauss med halva radien), och färgen bakom läses lika mjukt. En bild som inte går att läsa (ej avkodad, utan CORS) prövas högst en gång i sekunden. `scene.depth === false` stänger av.
- *Filmkorn* (`FILM_GRAIN`): ett mycket svagt gemensamt korn över hela bilden efter alla lager, så att dealer, bord och bakgrund ser ut att komma från samma kamera (Emils klipp har synligt korn, våra är släta). Högst 3 % ljus, triangulärt brus ur en ruta på 128 px som flyttas 24 gånger i sekunden; mot vitt eller svart med `DST_ALPHA`, så att det på den främre bilden bara hamnar på hennes händer. I en jämn yta i spelet går finbruset från 0,3 till 1,8 nivåer. CPU-reserven lägger en grå brusruta med `overlay`. `scene.grain === false` stänger av.

**Bakgrundens djup (Jakob 11 november).** Om Takvåningen sade Jakob att vinkeln var mindre tilltalande och bad om en bakgrund vinklad upp, så att varken taket eller lamporna syns, förstorad mycket och suddad för att ge djup och mer att titta på åt sidorna. Det delade bordet ber därför kompositionen om *bakgrundens djup* (`createLayerComposition(…, {backdrop: true})` i [shared-room-app.mjs](../../services/game/public/shared-room-app.mjs)); värdena står i scenstandardens `backdrop` (`zoom 1,3`, `anchorX 0,5`, `anchorY 0,75`, `blur 6`, `dim 0,1`, `sweep 1`). Ledaren valde förstoringen och punkten mot spelets Takvåningen, Kasinohallen, Skogen och Vegas på dator och telefon (Jakob: "kanske bara en liten del av ljusen"); 1,5 gånger kring nederkanten gjorde Vegas och Skogen till nästan bara golv och tog Takvåningens stadsvy. Inget lagras och ingen kapabilitet behövs:

- *Geometrin* (`backdropRect` i [geometry.js](../../packages/presentation/compositor/geometry.js), genom `scene.backdrop`): bakgrundens inpassade rektangel förstoras kring en punkt i bilden själv, mitten av raden tre fjärdedelar ned. Av ramen 1920 × 1440 visas då de mittersta tio trettondelarna av bredden (x 222–1698) och höjden från 17 % (ett fönster med allt huvudrum), 30 % (16:10) eller 37 % (16:9) ned till 94 %; på en stående telefon (390 × 844) de mittersta 24 % av bredden och höjden från 24 %. Det mesta av taket hamnar utanför: av ramens översta tredjedel syns knappt hälften i ett fönster med allt huvudrum, en tiondel i 16:10 och inget i 16:9 eller bredare (utan förstoringen allt, hälften och en fjärdedel), och golvets nedersta 6 % går under scenen. Den förstorade bilden täcker allt den inpassade täckte. Scenens mått, dealerplanet, bordet, detaljerna, huvudrummet och varje uppmätt plats läser aldrig `scene.backdrop`; en `contain`-inpassad bakgrund förstoras inte.
- *Bilden* ([background-backdrop.mjs](../../packages/presentation/runtime/background-backdrop.mjs)): en kopia av stillbilden, suddad med canvasens `filter: blur()` och mörkad med en nästan svart ton, görs en gång per bild och ritas sedan som vilken bild som helst av båda renderarna; färgen bakom dealerns kant läses ur den. Dealerns färgmatchning (rummets svartpunkt och scenens ton, `look` i [compositor.js](../../packages/presentation/compositor/compositor.js)) läses i stället ur bilden själv, som kopian bär med sig (`original`), på den del av bilden som scenen visar utan förstoringen: dealern ser ut exakt som utan förvalet, och det mörkare rummet blir mörkare än hon (granskningen 11 november: läst ur kopian sjönk hennes gröna kanal från 90 till 80 i webbläsarprovet). Bakgrundens effekter, som målas ovanpå kopian, flyttar därför inte heller hennes färg. Sudden är 6 px räknat i den förstorade bilden så som datorscenen ritar den (sigma 4,6 px i en 1920 px bred bilds egna pixlar, 9,2 px i en dubbelt så stor), så den ser likadan ut för alla bildstorlekar och på telefon. Kopian skalas ned tills sudden är 3 av dess egna pixlar (1248 × 936 för en bild på 1920 × 1440) och tar därför mindre minne än bilden den ersätter. Den görs i ett svep när bilden visas första gången, 7–13 ms för de vanliga storlekarna (canvasen avkodar bilden där och då). Kompositörens egen djupskärpa läggs inte ovanpå (`scene.depth = false`). Ingenting suddas per filmruta.
- *Utan canvasfiltret* (Safari, alltså varje iPhone; Jakob 11 november: "Svaga telefoner kan få en vanlig bakgrund"): ingen kopia görs. Bilden själv ritas på samma förstorade rektangel som kopian, skarp och omörkad, och scenen är i övrigt densamma (`scene.backdrop`, ingen djupskärpa, samma bordsplan). Dealerns färgmatchning läses då på det vanliga sättet ur bilden som ritas. Webbläsarprovet `Chrome Bakgrundens djup` kör en gång utan canvasfiltret och kräver en skarp, omörkad vägg på den förstorade platsen och att bordet, dealern och hennes färg, rutorna och korten står exakt som utan förvalet.
- *Panoreringen*: bredden som förstoringen lägger till på varje sida är bakgrundens egen att röra sig över, som ett panoramas extra bredd (`backgroundTravel` med `backdrop`, `sceneTravel`; `sweep` är andelen, 1 = hela). Räckvidden som bordsplanet följer (`lookAround`) och rörelsen i höjdled räknas på den inpassade bilden som förut, så bord, dealer, kort och platser rör sig exakt lika långt per blick som utan förstoringen. Förstoringen lägger till 15 % av den inpassade bredden på varje sida. På datorn når blicken hela: bakgrunden rör sig tre gånger så långt som utan förstoringen (518,4 mot 172,8 scenenheter vid fullt utslag) och bildens kant stannar 1 % utanför scenens. På en stående telefon rör den sig 1,8 gånger så långt (1392 mot 777,6) och når aldrig sin kant. Effekter och zoner målas i bildens egna pixlar ovanpå kopian och följer bilden. Webbläsarprovet i [shared-room-layout-browser.mjs](../../test/rooms/shared-room-layout-browser.mjs) (`Chrome Panorering with Bakgrundens djup`) visar det med appens egen komposition och den riktiga kompositören, på dator och telefon: piltangenterna och Home, ett drag som följer fingret och fjädrar hem, två motsatta hörn utan tom remsa (där når varje kant sitt yttersta läge) och `prefers-reduced-motion` som förut. När bilden står still läser provet ur panoreringens eget läge (`panView()` på kompositionen: blicken och om den är på väg), inte genom att räkna lika bildrutor: utan GPU (CI:s Chrome ritar med SwiftShader) hinner scenen bara en eller två bildrutor i sekunden, varje riktig tangent- och musrörelse väntar på en egen bildruta, och fjädern, som tar högst 64 ms av sin tid per bildruta, behöver 25–40 av dem. Därför läses geometrin vid varje blick och i hörnen med `prefers-reduced-motion`, där en tangent flyttar blicken direkt; en riktig tangenttryckning glider till samma plats och Home tillbaka, och ett drag fjädrar hem. Under SwiftShader och utan WebGL tar provet 155–180 s, i Chrome med GPU cirka 20 s.
- *Ritas som förut*: en bakgrund som är en film (den kan inte suddas en gång), en scen med levande bakgrundsklipp (en film tar stillbildens plats en stund), en hel scen i dealerns film (`mode: 'baked'` och Dealer kommer in / går ut, som saknar bakgrundslager) och en bild vars kopia inte går att göra. Den som inte ber om det får inget: soloklienten, Admins förhandsvisningar och placeringsverktyg, stillbilderna och videostudion. `setBackdrop(false)` på kompositionen stänger av.

### Klipp, vila och tal

Grundloopen läses ur vald dealers `dealerIdlePolicies`; en global gammal Astrid-policy används inte som reserv. Publicerade versioner behåller sina egna policyer och exakta medieposter. Det proaktiva talinitiativet är pensionerat och vägarna `/api/probe*` är borttagna. Spelarens kamera, mikrofon och transkribering är borttagna (Jakobs beslut 2026-11-05): `/chat` nekar fältet `observation` med `410 observation_retired`. Generisk chatt, faktaminnet och partnerhändelser har egna levande konsumenter.

- **Grundloop och vila.** Varje dealer har en grundloop och kan ha beteendeklipp i vila (`idlePolicy`, högst 30 beteenden). Grundloopen (`base[0]`, standardvilan) andas bara: bröstet rör sig och händerna ligger stilla (Jakobs beslut 2026-11-05). Klipp som rör händerna, kliar sig, blinkar, blickar eller reagerar är beteenden i `variants[]` och blir aldrig standard; samma klipp kan inte stå i båda (`validateIdlePolicy`). Grundloopen är också källan till lobbymedia och ramen för klippassningen. Klipp spelas hela till faktisk slutbild. Nästa viloklipp väljs och förbereds i ett dolt element medan klippet spelar (`upcoming()` i vilostyrningen, `prepareIdleClip` i spelaren); bytet sker på sista visade rutan när elementet kan spela vidare, annars efter `ended` som förut. Ett förberett givsteg går före och frigör viloelementet, så högst ett dolt element avkodar bredvid filmen. Ett godkänt OpenClaw- eller regelförslag hämtas och verifieras när det godkänns och förbereds som nästa klipp. Solobordets paketläsning för nästa viloklipp görs medan det föregående spelar, en gång per klipp. Valfri `rotation.clips` (v28) beskriver varje klipp med `from`/`to` (`rest`/`clasped`), fas (`any`/`bets`/`decide`), vikt och lugn eller huvudrörelse. Fasbyte eller färdigt tal tvingar utgång till standardklippet för talets bildbevis. Avbrott för osynlig flik återupptar samma klipp och senast presenterade medietid. Återställning i Admin: **Återgå till enbart basklippet**, spara och publicera; originalen behålls. Ett klipp i sekvensen som börjar och slutar i vila kan dessutom ha `use` `openclaw` eller `rules` (v32): det ingår i sekvensen som förut och kan föreslås av OpenClaw eller en spelregel. Förslaget spelas en gång vid nästa klippgräns i vila och sekvensen fortsätter sedan. Ett klipp spelaren bett om i chatten tar i stället över grundloopen inom 0,4 s (Jakobs beslut 2026-11-08): når grundloopen sin sista ruta inom 400 ms i högst 2× (minst 1,5×) landar den där som för en giv, annars klipps den på rutan den visar, och chattklippet startar ur sitt förberedda element. Grundloopen räknas då som avslutad och chattklippet som startat, med samma spärrar som vid klippgränsen; spelfasen läses först som vid klippgränsen, och ett förslag som inte längre gäller (utgånget, fel fas) klipper ingenting. Den klippta grundloopens kvitto är `interrupted` med `reason: 'taken_over'`, inte ett fel. Det sker bara när chattklippets element kan spela vidare inom 1,5 s, så att inget svart eller fruset glapp syns; annars, och när ett beteendeklipp spelar, ett tal är redo eller en giv eller replik tar scenen, gäller klippgränsen (`chatTakeover` i `packages/presentation/runtime/live-idle.mjs`, `takeOver` i vilostyrningen, `startChatTakeover` i `local-presentation.mjs`). Förslag efter tur och resultat väntar alltid på klippgränsen. Förslaget gäller högst 30 s, högst ett föreslaget klipp efter tur eller resultat startar per minut (ett klipp spelaren bett om i chatten har en egen spärr på 15 s mellan chattklipp), samma klipp högst var 30:e sekund, i spelarens beslut bara lugna klipp, aldrig samma klipp två gånger i rad och en huvudrörelse först fyra klipp efter den förra (`packages/presentation/runtime/idle-rotation.mjs`).
- **Urvalet i vilosekvensen** (Kevins vilor för alla dealers, 7 nov 2026; `chooseRotationClip` i `packages/presentation/runtime/idle-rotation.mjs`). Vikten per klipp är data i dealerns vilopolicy (`rotation.clips[].weight`), aldrig ett dealernamn. Urvalet är viktat med **variationsminne** per bord: klippet som just spelats väger 0 (aldrig samma klipp två gånger i rad), klippet före det en fjärdedel och klippet före det hälften av sin vikt (`RECENT_WEIGHT`, Kevins `app.js:115-122`), så att alla klipp går runt i stället för att de två tyngsta turas om. Lämnar minnet inget kvar spelas ett annat än det senaste, och finns bara det spelas det igen. En huvudrörelse (`head`) kommer först när minst fyra andra klipp spelats sedan den förra (`HEAD_GAP`). Medan spelaren bestämmer sig (fasen `decide`) spelas bara lugna klipp, och fasens egna klipp (väntbitarna) får 70 % av vikten; under insatsen får fasen `bets` 32 %. Urvalet är deterministiskt ur vilostyrningens seed: samma seed och samma händelser ger samma klipp. I dag ger spelklienten varje tittare ett eget seed (`local-presentation.mjs`), så två spelare vid samma bord ser samma slags urval men inte samma klipp; en gemensam kedja på bordsklockan (`server-chain` i `live-idle.mjs`) kräver att servern lägger kedjan och är inte inkopplad. Admins förhandsvisning (`createIdlePreviewPlan`) väljer med samma urval och minne.
- **Snabbkedjans dealers får vilosekvensen.** Snabbkedjans `vila.json` bär `rotation: {base: {weight}}` och en plats `rotation: {weight, phase, head, calm}` på varje godkänd variant (andning 30, blinkar 25, rör händerna 10, blick 8 och nickar 6 som huvudrörelser, ler 3, kliar-huvud 2, väntbitar 10 i fasen `decide`; [studio-worker](../../services/studio-worker/README.md)). Snabbimporten (`apps/admin/lib/dealers/snabb-import-plan.mjs` `snabbSekvensPolicy`) gör då vilopolicyn till en rotation: grundloopen som `base[0]` och första klipp, varje variant med plats som `use: 'rotation'`, alla från vila till vila. En manuell rad (underkänd kandidat, tal-kroppen) registreras men står utanför policyn och spelas aldrig av sig själv. En dealer som importerats före sekvensen får den med sin nästa leverans; hans tidigare automatiska varianter som inte ingår i leveransen behålls i sekvensen med vikt 5. En leverans utan `rotation` ger grundloop plus schemalagda varianter som förut. Policyns form är oförändrad sedan v28/v32, så ingen ny kapabilitetsversion behövs.
- **Väntbitar.** Korta vilor på 25 rutor (1,04 s), VILA först och sist, som bara spelas i fasen `decide` (`phase: 'decide'`, `calm: true`), så att dealern inte står i en femsekundersloop medan spelaren bestämmer sig och nästa klippgräns kommer inom en sekund. Snabbkedjan gör tre som standard (wan3 VILA till VILA, rutorna 0–12 och tillbaka; Emils `vantbitar.sh`).
- **Vilosekvens per dealer.** `apps/admin/lib/idle-rotation-sources/<dealer>-<ref>.json` fryser Kevins urval för en dealer vid en exakt ref: Git-blob, SHA-256, byteantal, bildrutor, fas, pose, vikt, huvudrörelse och lugn per klipp. I dag gäller `kevin@de31659c`: PAOW 21 klipp (utan `andasb`, `rakrygg6101` och `plattaxlar5101`, som Kevin valde bort 27 oktober) och Dragan 16 H3-klipp, varav sex med knäppta händer i insatsfasen och två i spelarens beslut; alla 39 bilder vid 24 fps. `apps/admin/lib/idle-rotation-sources.mjs` validerar källan och binder Admins valda delmängd till registrerade original med exakt SHA-256, byteantal, ägare och viloklassificering; befintliga UUID återanvänds. Basklippet `andas` ingår alltid, knäppta händer kräver både in- och utgång, och ett valt original som saknas namnges och spärrar kopplingen tills det laddats upp eller valts bort. Kevins `once` (Dragans `blickhoger` högst en gång per viloperiod) finns inte i main; klippet är markerat som huvudrörelse, så minst fyra andra klipp spelas mellan två blickar. Spelbordets **Publicera PAOWs viloklipp** (`refresh-dealer-idle`) fryser PAOWs policy och medieposter utan att ersätta den publicerade versionens övriga innehåll; andra dealers vilosekvens publiceras med bolagets version.
- **Filmad utdelning.** `services/game/presentation/filmed-deal-selection.mjs` väljer den registrerade filmprofilens SHA-bundna tagningar för rätt box. Vid ett publicerat spelbord kommer både valen och filmhasharna från den publicerade versionen, så en klippändring måste publiceras. Planeraren lägger Till skon före en REDO-start och Från skon efter ett REDO-slut vid filmsekvensens gränser; utan sparad övergång behålls profilens tidigare tagningar. Bara kortfilmen får kortspårets callbacks, och avbrott stoppar hela kedjan.
- **Vilan landar, sena tagningar glider (Kevins staging, 7 nov 2026).** Gemensamt för alla dealers. När en giv, en vändning eller en replik begär dealern medan ett viloklipp som slutar i VILA spelar, och klippet når sin sista ruta inom 400 ms i högst 2× (minst 1,5×), spelas det klart i den hastigheten och nästa film startar på den rutan (`idleLanding` i `packages/presentation/runtime/live-idle.mjs`, `startLanding` i `local-presentation.mjs`). Repliken väntar till samma gräns. Ett rotationsklipp som slutar i knäppta händer, ett klipp längre från slutet, en frånkoppling, en dold flik, en scenövergång, ett paketbyte eller ett bord som släpps igen klipper som förut; ett uteblivet slut klipps senast 100 ms efter planerad landning. En filmad tagning som ligger efter bordsklockan söker inte längre upp till 0,6 s: den börjar på första rutan och spelas högst 1,25× (minst 1,08×) tills den är i fas, beräknat så att den är i fas vid kortets kontaktruta (`filmedCatchUp` i `filmed-deal-timeline.mjs`, `contactTime` till `local-film-player.mjs`). Hastigheten sätts när glidningen börjar och när den är i fas, aldrig varje ruta. Mer än 0,6 s efter, eller mer än 0,4 s efter när kontaktrutan inte nås i fas, söker den som förut. Kortet följer filmens medietid, så det landar aldrig före handen.
- **Talade repliker.** Inspelade repliker spelas från sin exakta MP4 med inbäddat ljud. Ett talpaket får förberedas under utdelning men spelas först efter en faktiskt renderad vila; en ny utdelning avbryter pågående tal. Sena chatt- eller vilocallbacks får inte avbryta en ny utdelning.
- **Urval.** `packages/presentation/server/selection.mjs` väljer exakt familj och tillåten variant med samma triggers, regler och slump i Studio och spelmotorn. OpenClaw-rådgivning får bara föreslå redan tillåtna klipp; skuggläget spelar aldrig förslaget. Automatik ändrar aldrig spelhandlingen eller utdelningspositionen. Vilans OpenClaw-förslag utlöses av chatt eller, på delat bord, av spelhändelsen: när miljöns vila är `active` eller `shadow` frågar POST select vid tur och resultat OpenClaw om en tyst vilareaktion (`sourceRef.kind: 'game-event'`, `packages/presentation/server/idle-advice.mjs`). Händelsen namnges `turn`, `blackjack`, `dealer-bust`, `win-big` (nettovinst minst 3:2 på hela insatsen; jämn vinst är `win-small`), `win-small`, `push` eller `lose`; Director ser bara den publika händelsen och klassen, aldrig belopp. Ett svar per spelbord och händelse delas av alla spelare vid bordet (ett Director-anrop), och 30 s-gränsen räknas från planens publicering. Enspelarbord skickar ingen sådan fråga. Svaret `idleAdvice` spelas en gång i `active`; `shadow` loggas (`idle_game_event_advice`) men spelas aldrig, och övriga lägen frågar inte. Spelare som kommer eller går är ingen sådan händelse ännu.
- **Miljöns automatik.** En ny miljö får `openclaw: {idle, deal, reveal, speak: 'active', probe: 'off'}` (`defaultPresentationLane`; Admin: **Aktiv**, etiketten OpenClaw). En befintlig miljö ändras bara i Admin. `active` är en överuppsättning av `rules`, och varje klipps eget val avgör: ett viloklipp på **Vid spelhändelse** (`use: 'rules'`) eller ett alternativ med enbart regelval spelas först när dess villkor matchar, precis som i `rules` (`registered-idle-rules.mjs`, `selection.mjs`); annars väljer OpenClaw bland klippen markerade OpenClaw; annars spelas standard. Ett alternativ med både regel- och OpenClaw-val väljs av OpenClaw. **Ibland · intervall** går av sig själv i alla lägen. Matchar en vilregel vid tur eller resultat frågas OpenClaw inte. En filmad givvariant (`services/game/presentation/filmed-deal-variant.mjs`) förbrukar ett väntande villkor i `rules` och `active`, fortfarande utan modellanrop. `shadow` spelar aldrig en regel.
- **Inga kandidater, inget anrop.** Har facket eller vilan inget matchande klipp markerat OpenClaw utöver standard spelas standard direkt: select anropar varken Director eller fjärr-Director, svarar `provider: 'only_standard_no_model'` och beslutsloggen säger "Inga kandidater" (`selection.mjs`; vilan i `idle-advice.mjs`). Spelarens chatt skickar ingen vilofråga när inget viloklipp är markerat OpenClaw. Inget av detta väntar på OpenClaw; skälet är latens och kostnad.
- **Automatisk persona.** En dealer utan sparad persona och utanför registret i `packages/presentation/contracts/dealer-chat-persona.mjs` får den automatiska personan: neutral och vänlig ton, högst 2 meningar och 130 tecken (mitten av gränserna), dealerns visningsnamn ur registret som rollnamn och spelbordets språk (`config.language`; utan spelbord `DEFAULT_DEALER_CHAT_LANGUAGE`). Den publicerade versionen fryser den på standardspråket; spelbordets chattkontext ger den spelbordets språk (`tableDealerPersona`), och talets systemprompt får efter de gemensamma reglerna personan, språkregeln och bordsreglerna (`DEALER_TABLE_RULES`, oförändrade). Ett visningsnamn som inte är ett enkelt namn på högst två ord blir "dealern". En sparad eller registrerad persona vinner och behåller sitt språk; Astrids regel är oförändrad. Ett uppspelat svars villkor binds fortfarande till den publicerade versionens personarevision; spelbordets språk binds av konfigurationsversionen. Enspelarbord och publicerade versioner utan persona behåller den generiska prompten. En sparad persona som är exakt den automatiska på engelska (samma text, längd och tom stil) räknas som automatisk. Inga nya fält i API:t eller den publicerade versionen och ingen ny kapabilitet: en äldre Director får personan som data som förut.
- **Faktaminne per dealer med persona.** En dealer med persona får eget faktaminne per spelare och dealer (`player_probe_*`, chattpolicyns modell): på solobordet en dealer i personaregistret (`DEALER_CHAT_PERSONAS`, i dag Paow, Dragan och Jakob), vid bolagens delade bord varje dealer med persona i statusen (sparad i Admin eller automatisk). Alla andra dealers får den generiska chatten utan faktaminne. Ingen dealer-id särbehandlas i motorn, och Director tar emot `conversationMemory` bara när dealern finns i registret eller statusen har `persona`. Faktaextraktionen följer `memoryEnabled`; `mode` styr bara de pensionerade initiativen.
- **Chattminne vid delat bord (6 nov 2026).** Samtalet vid bolagens bord sparas som solobordets (`player_chat_memory_*`, 30 repliker, 8000 tecken, 30 dagar från senaste användning) men med bolaget i nyckeln (`operatorId` i spelarreferensens HMAC, v2). Det överlever händer, nya anslutningar, publiceringar och deploy, och delas aldrig mellan spelare eller bolag. Dealern får spelarens visningsnamn (Profil eller partnerns `displayName`), aldrig inloggningsnamn eller e-post; saknas det står det `spelaren`. `/api/chat/memory` och `/api/chat/memory/forget` tar `operatorId` för ett bolags bord.
- **Helfilstal borttaget, stillbildstal pausat.** Helfilsjobbet (tjänst, provider och `/api/generated-speech`) tjänade bara Astrids inbyggda avatar och är borttaget; motorn svarar 410 `route_retired` på den gamla vägen och journalens lagrade fullfilsrader ligger kvar som data. Det strömmade stillbildstalet är pausat (`STILL_IMAGE_SPEECH_PAUSED` i `services/game/speech/generated/generated-speech-chat.mjs`): koden finns kvar eftersom dealers med egen talprofil använder samma ström, men motorn startar ingen stillbildstjänst och en sådan dealer svarar med text och skälet `generated_speech_still_not_configured`. Rörligt tal påverkas inte. Talströmmen har ingen inbyggd dealer kvar (2026-11-07): varje dealer, även en som heter Astrid, kräver sin sparade talprofil och en profilbunden GPU-session, och strömdeskriptorn har alltid version 2 med profilrevision och bildhash. Läppsynkpaketet `speech-package`, spelarens helfilsladdare och labbryggans mediaöverföring är borttagna; labbryggan bär bara textbeslut. Standardrösten heter `DEFAULT_VOICE_PROFILE` (`packages/presentation/contracts/default-voice-profile.mjs`) och är samma röst som Admins val "Astrid · Victoria".

### Talfel och autoplay

Webbläsare nekar ljud innan spelaren har interagerat med sidan. När ljudsatt tal nekas före start (PR #446, `local-film-player.mjs` och `local-presentation.mjs`):

- Spelet visar knappen **Slå på ljud** vid statusraden, aldrig webbläsarens råa text.
- Repliken behåller sin plats högst sin egen längd (8 s innan längden är känd), som om den hade spelats, och slutar sedan tyst med koden `local_film_sound_blocked`. Handen väntar aldrig på klicket.
- Ett riktigt klick (`isTrusted`) under den tiden startar samma verifierade video synkront i klicket, om repliken fortfarande är aktuell (samma ägare, serie och bordsversion). Ett senare klick slår bara på ljudet för resten av sessionen.
- Andra talfel, även fel i granskning eller identitet, visar den fasta texten *Talet kunde inte spelas.* Orsaken finns bara i uppspelningskvittot (`reason`, `code`).

Ljudlösa klipp, viloklipp och handlingsklipp påverkas inte. Ett spel utan klick är inget talbevis. Riktig iOS- och desktop-Safari är inte provad.

### Tal på delat bord

Mätningen i preview den 28 oktober (48 repliker i 17 händer) visade att varje replik väntade på `POST /api/presentation/select` (0,9–4,3 s), sedan på sin GET och sin hash: 1,0–7,4 s innan ljudet kom. Det gäller nu i stället:

- Motorns plan och insatsfönster bär varje repliks standardklipp som `speechTake: {id, sha256}` (`services/game/shared-room/shared-room-filmed-steps.mjs`, `packages/presentation/server/native-room-speech-clips.mjs`). Det är samma klipp som select väljer i läget *off* för spelbordets publicerade version. Klienten spelar det direkt i select-svarets form när spelbordets tal följer standard (`openclaw.speak` är `off`) och vilan inte följer regler. Ett annat läge, en äldre motor utan fältet eller ett okänt klipp går via select som förut.
- **Rörligt tal läser bordets egen publicering (8 nov 2026).** Smal publicering låter ett grannbord behålla en äldre `packageRevision`, och bordets fönster kan vara bundet till en äldre konfiguration tills en runda spelats. Ett rumssvar har därför en egen bevisläsare (`createRoomSpeechEvidence` i `services/game/speech/moving/moving-speech-evidence.mjs`), som rumschatten lämnar till körtiden via `forContext`. Vid admission fångas fönstrets konfiguration en gång, med samma regel som chatten (`windowPresentation` i `shared-room-service.mjs`, före första rundan huvudet): frusen kontext, projektets revision och room-video-adresser ur en och samma ögonblicksbild. Per ljudbit kontrolleras bara att fönstret fortfarande pekar på samma konfiguration (en radläsning). Fel på vägen blir `moving_speech_publication_changed`, och svarets avbrottssignal följer med till läsningarna. Spelaren (`moving-speech-player.mjs`, `MOVING_SOURCE_PREFIXES`) godtar room-video som kroppskälla, och den tjänas bara med bordets lästillåtelse eller fångade kontext. En webbläsare med ett äldre cachat paket nekar room-video tills sidan laddas om. Ensamspel läser som förut med den allmänna läsaren.
- Planens repliker förbereds och förvärms tillsammans med korten. Utan `speechTake` hittas tagningen via `recordedSpeech.lineId` i spelbordets språk, och mer än en kandidat ger inget val. Planens första kort laddas före talet.
- **Smet slut (11 nov 2026).** Talfacket `nofunds` (`packages/presentation/contracts/budget-line.mjs`) är en inspelad replik utanför varje plan: ingen plan talar den och den räknas inte in i planens reserv (`native-room-game-material.mjs`). När ett svars tal nekas av budgeten (`generated_speech_total_budget_exhausted` eller `generated_speech_daily_budget_exhausted`) ber rumschatten motorn spela den, högst en gång per bord och fem minuter (`shared-room-chat.mjs`). Motorn läser rummets standardtagning ur konfigurationens frysta paket (`lineClip` i `shared-room-filmed-steps.mjs`) och skickar ramen `shared-room-recorded-line` med `speechTake` bara till sockets som öppnats med `RECORDED_LINE_QUERY` (`?chat-reactions=1&opening-speech=1&recorded-lines=1`, `services/game/public/shared-room-recorded-line.mjs`); saknar dealern tagningen skickas inget. Webbläsaren spelar den bara i en paus: ljud på, samma konfiguration, inget svar som talar eller väntar, ingen plan som spelar eller väntar och inget insatsfönster som stänger inom 6 s plus svarens marginal (`recordedLine` i `shared-room-presentation.mjs`, `playRecordedLine` i `local-presentation.mjs`). Ett svar eller en plan som kommer under tiden tar dealern direkt. Annars hoppas repliken över utan text; svaret står som text som förut.
- Efter dealerns första ruta förvärms spelbordets alla repliker, en fil i taget. För PAOW:s tio svenska fack är det cirka 7,7 MB. Förvärmningen sker bara mellan presentationer och aldrig i en dold flik, med datasparläge eller på 2G. Buffertens budget och LRU gäller.
- Ljudknappen ändrar bara den pågående replikens `video.muted`, så repliken stoppas eller startas aldrig om. Valet sparas för fliken i `sessionStorage` (`scoutgaming.shared-room.sound`), och en ny montering, till exempel efter en ompublicering, behåller ljudet. Utan lagring startar bordet ljudlöst.
- En ny montering spelar fortfarande insatsfönstrets placebets om fönstret är öppet. Repliken väntar högst 5 s på sin första ruta.
- Insatsfönstrets replik håller inte kontrollerna. I produktionen 5 nov blev platserna klickbara först 21 s efter att sidan öppnats, när placebets (select 4,9 s och sedan en gest på 5 s) var slut. Kontrollern höll alla kontroller medan en presentation spelade. Ett fönster visar inga kort, så plats, marker, insats och **Redo** är öppna medan repliken spelar (`shared-room-controller.mjs`). Planer håller kontrollerna som förut.
- `room-video` skickas med `Cache-Control: private, max-age=31536000, immutable` när servern har verifierat filen mot postens SHA-256. Adressen namnger ett publiceringsnummer som inte kan ändras och ett media-ID, så samma adress kan aldrig ge andra bytes. `room-idle`, `registered-*` och felsvar revaliderar eller lagras inte, som förut.
- Läsrätt för klipp och lager (`withRoomMedia` i `services/game/shared-room/shared-room-presentation-access.mjs`). Varje fullständig läsning av spelbordets aktiva presentation går genom båda capture-varven: bindning, config, `room-video` eller `room-layers`. Den ger sedan spelarsessionen rätt att läsa just den configens klipp och lager i 60 s, aldrig efter sessionens utgång. Därefter läses `room-video` och `room-layers` för samma publiceringsnummer, dealer och media-ID utan SQL och utanför låsen, men genom samma verifierade privata läsare (`getPrivateMedia` med diskcache, SHA-256, Range/206 och 304). Cache-huvudena är oförändrade. Bakgrund: i produktionen 5 nov tog låsen 2–3 s per läsning, medan Blob-läsningen tog 0,4 s. Fyra klipp samtidigt gav 503.
  - Inloggningsgrinden prövar sessionen vid varje anrop. Rätten är knuten till en härledd nyckel av sessionstoken, spelare, bolag, spelbord och publiceringsnummer; token sparas inte. Den flyttar inget tillstånd för spelbord, plånbok, runda eller fönster.
  - Ett klipp eller lager som tas ur bruk, eller ett spelbord som får en ny config, kan läsas av en session som nyss haft rätten i högst 60 s till.
  - Samma rätt gäller `POST /api/presentation/select` och config-läsningen. I produktionen 5 nov tog select 4–7 s och config 3,4–3,7 s genom samma två capture-varv, så en gest började flera sekunder in i sin plan. Den läsning som ger rätten sparar också det den läste av den aktiva configen: den frysta publicerade versionen, config, aktuell tillgänglighet och behörighet. Lika läsningar delar en kopia, högst 16. Select görs sedan utan SQL-lås mot den sparade läsningen. Repliken eller kortet prövas mot spelbordets accepterade publika presentation, som mottagaren redan ger varje socket utan lås (`readCommittedPresentation`). Ingen spelbords-, plats-, rund-, fönster-, plånboks- eller deadlinedata läses. Även en låst select ger rätten.
  - Config-läsningen svarar ur rätten bara när den kommer från en läsning som bekräftade spelbordets fönster, alltså bindning, config, klipp eller lager. Bindningen läses alltid med lås, eftersom den bekräftar spelbordets aktuella fönster. Annan session, dealer, publicerad version, config, presentationsversion eller replik, eller en rätt som gått ut, ger den låsta läsningen som förut.
  - Ett misslyckat delat presentationsanrop loggas som `shared_room_presentation_failure` med status, kod, sökväg, tid och orsakens namn och SQLSTATE, till exempel `55P03` för låsväntan. Meddelandet loggas inte.

### Saknat media och långsam uppkoppling

Gäller sedan K04-rättningen (PR #451). På delat bord öppnas plats, marker, insats och **Redo** när presentationsadaptern är monterad och servern har bekräftat samma bindning före och efter monteringen; dealerns första filmruta är ingen grind längre. Tills den första verifierade rutan visas står *Dealern laddas…* på dealerns plats (*Dealern kunde inte visas.* om idlefilmen fallerar). Svarar servern 502, 503 eller 504 på grundloopen görs två nya försök, efter 250 ms och efter 1 s, samma väntetider som bindningen har. Varningen försvinner med den första rutan. Den verifierade bufferten begränsar en nedladdning med tystnad (15 s utan nya byte), aldrig med filens längd. Mottagna byte förnyar stegets framstegsvakt, och presentationens frysta totalbudget är fortfarande den absoluta gränsen. En ofullständig nedladdning som sista ägaren lämnar fortsätter i 5 s, så att en omstartad idle eller nästa steg återanvänder samma byte. Ett exakt klipp som svarar 404/410 eller `studio_presentation_idle_media_unavailable` avslutar sitt steg direkt utan standardfilm. Resten av samma presentationsversion visar sina committade kort utan film, och spelarens knappar öppnas vid serverns `turnAt`. Spelaren ser *Talet kunde inte spelas.* eller *Filmen kunde inte spelas.* i minst 6 s; kvittot behåller `reason`, `code`, `status`, `serverCode` och `unavailable`. Kontrollerna av SHA-256, UUID, publicerad version och talidentitet är oförändrade.

Sedan K04-omprovet 28 oktober (F1 och F2) får media inte hålla bordet efter stegets tid. En tagning som bordsklockan eller överlämningen avslutar innan uppspelningen har börjat (`playing`) kom för sent: steget hoppas över utan standardfilm, feltext eller mediefel, och kvittot får `state: 'skipped'` med `late: true` i stället för `local_film_incomplete`. Ett steg är förfallet när dess fönster på bordsklockan är slut och, i en plan som öppnar ett beslut (`decisions` eller `insurance`), senast vid serverns `turnAt`. En filmdel som inte har visat någon ruta då lämnas: det committade kortet visas direkt, kvittot får `late: true` och `reason: 'step_time_over'`, och nedladdningen ligger kvar i buffertens 5 s grace för den som behöver samma bytes. Efter `turnAt` visar resten av planen sina kort utan film, så knapparna öppnas vid `turnAt` även om ett klipp inte hunnit laddas. En del som redan visar rutor spelar klart på sin egen klocka; klipp som hinner i tid har oförändrad tidtagning. Ett klipp som `/api/presentation/select` just har valt läser inte konfigurationen en gång till, eftersom select-anropet är paketkontrollen för det klippet. Vilofilmer och Studio-repetitionen läser konfigurationen före varje uppspelning som förut.

### Kvitton

Spelarens kvitto rapporterar urval, faktisk start, presenterad bildruta, slut, avbrott och reserv. MP4-slut kräver verkligt `ended` och presenterad bild; avbrott eller stopp ger aldrig ett falskt slutkvitto. Sena slutkvitton kan inte godkänna nästa klipp. Ett DOM-korts landningskvitto anger `calibratedContact: false` när ingen kontakt är kalibrerad; filmens slut är inget bevis för handkontakt. Transportanslutning är inte speldata, och ett valt klipp är inte ett spelat klipp.

## Miljöns lagerinställningar

Alla fält nedan ligger i miljön (`composition`, `lane` i koden), skrivs via miljöns revision och följer den publicerade versionen. Saknat fält ger exakt tidigare beteende, och publicerade versioner ändras inte.

- **`backgroundPlayback`** (v8) och **`tablePlayback`** (v24): grundbild eller ljudlös loop som bas, och korta tillåtna klipp vid spelhändelse (`speak.*`) eller intervall med `jitterMs` (0–120 000, kortare än `everyMs`). Varje regel har maxlängd och rullande budget. Schemaläggaren `packages/presentation/runtime/background-playback.mjs` kör en per lager; slut, fel, paus eller maxlängd återställer basen, och dold flik stoppar effekten utan att köa missade tillfällen. Bordsklipp ändrar bara pixlar: spelplanet räknas alltid från basbordet. Media som `tablePlayback` refererar till är aldrig ett bordsval (`selectableLayerBases`); ett val som pekar på ett sådant klipp faller tillbaka till standardbordet och Admin svarar 422.
- **`blackjackTables`** (v16, högst 32): kort- och insatsplatser per uppladdat bords-UUID, sju platser i båda format (en mobil sparad med tre läses som sju, v55), med `cardWidth` (0,02–0,15), `dealer {x,y}` och `seats [{card, bet}]` normaliserade 0–1 i bordbildens hela rektangel. Varje bordsdesign kalibreras separat.
  - `anchors.cards`/`anchors.bets` (v21): ram `{target: 'table' | 'dealer' | 'scene', rect}`; dealerplanet är kompositionens stabila 1080×1920-plan.
  - `betMode: 'under-cards'` (v19): markerna följer aktuell kortvy; sparade insatspunkter behålls för återgång.
  - `autoScale: {landing, cardSize, chips, adjust?}` (v25): korten landar på filmens boxposition och följer dealerplanets skala; `adjust` lägger kort- och markerjustering ovanpå.
- **Kortvy** (v26): sparad layout per bord och format. Upplyft eller På bordet är en lokal spelarpreferens som inte ändrar spelbeslut eller publicering.

En tillåten fil är inte en godkänd miljö. Bakgrunder granskas i 16:9 och 9:16 med verklig beskärning och två loopvarv; bord behöver korrekt friläggning och geometri (JPEG saknar alfa). Bristande media ger tydlig status, aldrig en tyst ersättning.

## Medieformat för roulette och blackjack

Produktions- och acceptanskraven för spelens media ägs av spelmanualerna: [klipp och format](../games/KLIPP-OCH-FORMAT.md), [blackjack](../games/blackjack/README.md) och [roulette](../games/roulette/README.md) med [37 utfallsfilmer](../games/roulette/UTFALLSFILMER.md). Den uppmätta rouletteleveransen och Jakobs beslut finns i [media-specification.json](../../services/game/games/roulette/media-specification.json). Gemensamma regler:

| Material | Leverans |
| --- | --- |
| Bakgrund, master | 3 840 × 2 160 PNG/WebP, 16:9, spelneutral (inga inbakade bord, dealers eller utfall) |
| Bakgrund, webbvideo | 1 920 × 1 080 MP4/H.264, 30 fps CFR, SDR Rec.709, utan ljud, låst kamera |
| Bord | Transparent PNG i spelets egen geometri; bordsvideo bara med PNG-alfamask från samma registrering |
| Dealer | Frilagd dealer bakom bordet, samma klipp för mobil och dator |

- Vanlig H.264 behandlas som opak video. En statisk PNG-alfamask fungerar för ett bord med konstant ytterkontur; en svartvit bild utan alfa fungerar inte som mask. Ingen grönnyckling av bordets gröna filt.
- Bord har oföränderligt `game: blackjack | roulette` (v13). Äldre omärkta bord är blackjack, och ett blackjackbord blir aldrig ett roulettebord genom namnbyte eller nya mått. Samma dealeridentitet kan finnas i båda spelen, men rörelse- och talbankerna är separata; publicerad blackjack-`idle.ready` exponeras inte för roulette.
- Roulette visar i dag PNG-bordet `/roulette/assets/roulette-bord.png` via det scoped Neon-registret och Blob (1 672 × 941 RGBA) i en logisk 1 920 × 1 080-scen vid x = 192, y = 216, bredd 1 536 (`desktop.table = {width: 0.8, x: 0, y: 0.2}`). Satsningsytorna ligger som polygoner i `services/game/public/roulette/table-layout.mjs`. För designen `roulette-anna-v1` renderas hjul och kula av `wheel.mjs` och `wheel-motion.mjs` utifrån serverns resultat. En eventuell filmad utfallsbank är ett separat materialarbete, och en dekorativ snurrfilm får aldrig föreställa rundans utfall om den inte är kopplad till serverns bekräftade resultat.

Roulettens samma bild-URL går via Vercels externa rewrite och Renders privata ingress till den verifierade medieläsaren. För GET/HEAD förs den ursprungliga `If-None-Match` separat i `x-croupier-roulette-if-none-match`, eftersom standardheadern kan försvinna i rewritesteget. Vercel kastar alltid klientens kopia; Render återställer validatorn enbart på exakt roulettebildsväg efter befintlig secret-/origin-/hostkontroll och tar bort transportfältet. Normal Origin/behörighet gäller fortfarande. Matchande strong/weak/list/`*` ska ge innehållslös 304 före även ogiltig Range; en icke matchande validator behåller HEAD-/Range-/If-Range-kontraktet. Git-PNG och filfallback används inte. Frånvarande registrering ger 404; läs-/integritetsfel ger 503. Den stabila URL:en, byteidentiteten och roulettebeteendet ska bestå vid lagringsändringar.

- Blackjackens bordsgeometri kalibreras per bord i Admin; kopiera aldrig roulettens ankare.

## Klippnamn och import

`packages/presentation/contracts/clip-naming.mjs` är den enda tolkningen av filnamn till fack (`parseClipFilename`, `clipNamingGuide`). Den täcker vila, båda skoövergångarna, box 0–6, öppet och dolt dealerkort, vändning, standardrepliker och entré/utgång (`transition.scene`, även Dealer Factorys `<dealer>_scen_enter_<nr>`). Tur och resultat är körvillkor, inga fack: en tyst reaktion med prefix (`settle`, `reaktion`, `reaction`, `resultat`) eller `turn` föreslås till Vila som beteendeklipp. `clipIdleBehaviour` läser ett beteende ur ett vilonamn (blick, nick, axlar, kliar, ögon, händer, en reaktion) eller ur en beteendemapp (`idle-v2/`, `beteenden/`); intaget föreslår då klippet som variant, aldrig som standard, och varnar. Mönstret för beteenden är `<dealer>_vila_<beteende>_<nr>`; standardvilan heter `<dealer>_idle`. Filnamnet är bara ett förslag och kan aldrig skapa fack, dealers eller media.

Posekedjan VILA/REDO (v22) är authoringmetadata på `deal.*`, `reveal.*` och `transition.shoe`: `-i`/`in` sätter starten till VILA, `-v`/`-u`/`ut` slutet, `-iv`/`-iu` båda; till skon är VILA → REDO och från skon REDO → VILA. Spelarens filmade utdelning läser fortfarande den verifierade profilens tagningar, inte dessa fält.

Samma poser gör inte `-u` till `-v`. I Kevins material för plats 1–7 och dealerns öppna kort är `-u` grundtagningen med en påbyggd återgång till VILA (60–66 bildrutor mot grundtagningens 39), medan `-v` är en egen filmad tagning på 39 bildrutor med eget rörelseförlopp, eget kortspår (`<plats>v`) och egna landningsrutor; `-iu` och `-iv` skiljer sig på samma sätt (`poseMetadata.frames` i `apps/admin/lib/dealers/dealer-import-kevin-source*.json`, `track` och `landFrame` i profilerna). De filmade profilerna i `packages/presentation/contracts/filmed-profiles/` har därför bara `base`, `i`, `v` och `iv` för plats 1–7 och dealerns öppna kort, plus `hole:base`, `hole:i` och `flip:base`. `planFilmedDealSequence` byter `u` mot `v` när profilen har en v-tagning för platsen och binder varje steg till tagningens exakta SHA-256, och **Koppla hela givbanken** binder bara profilens tagningar. Den filmade utdelningen spelar alltså aldrig `-u` eller `-iu`. Ladda inte upp dem: importkällorna (`apps/admin/lib/dealers/dealer-import-sources.mjs`) märker dem bara som förladdning och reserv i Kevins egen klient, och för `hole` och `flip` är de samma bytes som filen utan suffix respektive `-i`.

Importassistenten på `/admin/clips?tool=import` registrerar högst 30 MP4/WebM-filer per gång som alternativ för en redan registrerad dealer; ingen standard, grundloop, miljö eller publicering byts automatiskt. Frysta Kevin-källor (`apps/admin/lib/dealers/dealer-import-sources.mjs`) ger fack, poskedja, språk och tagning med hög konfidens när filnamn och storlek matchar exakt. Rådgivaren (`/admin-app/api/dealers/import-proposal`, N1-session) får bara en begränsad projektion av dealer- och fackkatalogen; servern väljer modell, och svaret är råd, aldrig en sparad ändring. Se [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md) för modellinställningarna.

### Standard för exporterade dealerklipp

Kontrakten i `packages/presentation/contracts/` är standarden; ett exportmanifest är överföringsunderlag, inte ett andra produktregister. Neon sparar dealer, klassning, mätning och profil; Blob sparar de exakta mediebytesen.

| Uppgift | Auktoritet | Kontroll |
| --- | --- | --- |
| Fack och VILA/REDO-poser | `clip-naming.mjs` föreslår; sparad klassning beslutar | Namn och AI-förslag är inte bevis för filens innehåll |
| Filidentitet och speltid | `media-timing.mjs` | SHA-256 för hela filen, media-id, byteantal och verkliga MP4-rutor/fps måste höra ihop |
| Giv, landning och kortbana | `filmed-profiles/studio-profile.mjs` | `filmed_profile.json` importeras mot dealerns egna uppladdade och uppmätta klipp |
| Sekvens och skoövergångar | `filmed-deal-coverage.mjs` och `filmed-bank-bindings.mjs` | Alla nåbara givkedjor måste gå ihop med de valda skoövergångarna |
| Inspelat tal | `recorded-speech.mjs` | Text, språk, tagning, video/ljudspår, poser, bytes och AV-granskning binds tillsammans |

Fabriksnamnet `pos1-v` beskriver en posevariant. När filmen faktiskt är `pos1` med påhängd återgång anger exporttagningen `sourceTakeKey: "1:base"`; `1:iv` anger `"1:i"`. Importen kräver samma mål och startpose, slutpose VILA, hela källans registrerade kortbana/rutnummer samt ett exakt uppmätt längre klipp (högst dubbla källängden). Den kompakta kopian sparar exempelvis `"1:v": {"sha256":"<hela filens SHA-256>","frames":60,"sourceTakeKey":"1:base"}`. Ingen godtycklig retiming, annan plats eller uppskattad kortbana accepteras. Äldre kopior utan fältet behåller sin betydelse. Dessa deklarationer bevisar inte att AI-genereringen bevarat handens rörelse: kortkontakt, skarvar och läppsynk granskas separat.

Admin › Dealers › Landningar läser profilfilen, visar antal tagningar och importerar med projektets revision. Klippkartan använder därefter dealerns sparade profil även för en egen dealer; **Koppla för delat bord** binder de tagningar som de valda övergångarna kräver. Saknad mätning, fel filhash eller fel pose blockerar kopplingen. För äldre givklipp utan separata posetiketter gäller den exakt hashbundna profilens poser, precis som vid publicering; en uttrycklig motstridig klassning avvisas. Skoövergångar kräver fortfarande egna start-/slutposer. Importen ändrar ingen publicerad paketversion.

OpenClaw får fortsatt föreslå valbara uttrycks-, vilo- och talvarianter genom befintlig policy. Givbankens filmvarianter har `selection.model/random/rules: false`: serverns kort och den verifierade posekedjan styr given. Ett AI-förslag kan aldrig ändra filidentitet, mätning, kortordning eller AV-godkännande.

## Livscykel

- Arkivering av ett spelbord påverkar bara den spelbara ingången; dealer, miljö och delade filer raderas inte. Ett återställt bolag öppnar inga spelbord, och ett återställt spelbord blir `pending` tills det öppnas uttryckligen (`apps/admin/lib/resource-lifecycle-api.mjs`).
- Dealer- och materialpapperskorgen kopplar loss levande val atomiskt. Frysta spelbord och historik behöver inte låsas upp. Återställning återöppnar inga spelbord eller betald talgenerering.
- Permanent radering tar bort produktvalet direkt och köar exakt fysisk städning. Andra scopes och pågående byteägare kan skjuta upp filstädningen; Admin visar detta och återkontrollerar automatiskt. Historik, auth och spelutfall ändras inte.
- Livscykeländringar som rör publicerade versioner kontrollerar versionernas faktiska fält mot runtimekapabiliteten före SQL och igen under låset.

## Rörligt tal (Dragan)

Status 2026-10-30 00:24 UTC: rörligt tal är inte aktiverat i produktionen (`moving flag=0`); `CROUPIER_MOVING_SPEECH_BANK_RECORDS` saknas och basprofilen saknar `dealerId`. I preview är `generated/moving=0`, utan bank eller endpoint. Stillbildsendpointens auth/health-kontroll med HTTP 200 bevisar åtkomst och hälsosvar, inte fungerande ljud/video. Förinspelade MP4-repliker är en separat väg och deras publicering godkänner inte livegenerering. Avsnittet nedan beskriver runtimekontraktet, inte aktuell produktionsacceptans.

Rörligt tal betyder att ansiktet genereras för **samma källfilm och bildruta som kroppen visar**. Dragan-bankens karta binder varje klipp-ID och SHA-256 till exakta poolrutor, ansiktsrektangel, latentdata och mask. Talplanen och workerattesteringen binder text, PCM, profil, bank och workerrelease. Bakgrund och bord läggs på efter dealerlagrets komposition. Ändrade originalbytes kräver ny verifierad bankbindning; ändrad scenplacering gör det inte. Workern finns i `services/moving-gpu-worker` (RunPod), körningen i `services/game/speech/moving/moving-speech-runtime.mjs` och aktiveringen i `CROUPIER_MOVING_SPEECH_ENABLED` (se [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md)).

- **Tider.** Workern kör ett uttalande åt gången, 24 kHz/24 fps, 220 ms förmarginal, 530 ms eftermarginal och högst 600 rutor; sista giltiga ljud är 582 999 samples (`services/game/speech/moving/moving-speech-timing.mjs`). Både worker och spelmotor kräver minst 30 uppmätta uppvärmningsrutor per sekund. Genererad OpenClaw-text normaliseras före förhandsvisning, TTS och hashning; inspelade repliker behåller originaltexten.
- **Spelaren.** Ljudet startar när hashverifierat PCM och en sekund exakta rutor (24, från första hörbara rutan) är avkodade; workern renderar resten medan ljudet spelar (högst 4 MiB komprimerat i kö och 48 avkodade ansiktsrutor). Saknas nästa ruta pausas ljudet, dess klocka ställs tillbaka in i rutan som visas och uppspelningen återupptas när en ny sekund är avkodad. Har ljudet sprungit mer än två rutor förbi rutan som visas (svulten ritning, dold flik, utanför avkodningsfönstret) stoppas talet som förut i stället för att spela om hört tal. Exakt genererat ljud och tillhörande bildrutor följer samma klocka; ingen separat munanimation och ingen ruta visas före eller efter sin ljudtid. `done` avslutar repliken och måste ha planens antal rutor, alla mottagna; annars stoppas talet. Transportbudgeten (45 s) gäller till start; därefter gäller uppspelningsbudgeten (ljudets längd + 5 s, förlängd med avslutade pauser), så `done` får komma medan ljudet spelar och en paus längre än återstoden stoppar talet. Vilans verifierade bildruta sparas per sida och återanvänds vid nästa svar så länge originalets sha256 är detsamma. Den tillfälliga `playbackReceipt` innehåller socketöppning, första hashverifierade PCM, `reply_ready_ms`, ljudets `play()`, `frames_buffered_at_start`, `stalls`, `stalled_ms` och första renderade talruta, men varken repliktext eller transportbiljett.
- **Ordning (Jakob 2026-11-07).** När frågan kommer förvärmer motorn talet parallellt med modellen: driftantagning, profil och röstverifiering, publiceringsbevis, register, RunPod-antagning med reservation och den enda POST:en, så att kallstart och uppvärmning sker medan modellen tänker. Antagningens fingeravtryck har ingen text; texten binds av planen (`textSha256`, startmeddelandets id) och beskrivningen. När texten finns startar TTS direkt om antagningen såg en körande worker eller jobbets worker redan attesterats (förvärmningen hann göra den redo); annars väntar TTS på ready, så en kallstart betalar aldrig för röst. PCM-hashen räknas över hela strömmen medan den kommer. Planen (antal rutor, startmeddelandet) bestäms av den slutliga PCM-längden. Den pinnade workern kräver startmeddelandet före första PCM-biten, så PCM skickas till workern först när TTS är klar, och workern renderar först när hela ljudet kommit (`services/moving-gpu-worker/session.py`). Blir svaret tomt, nekat eller inaktuellt, eller kommer ingen text inom 45 s, avbryts det förvärmda jobbet som ett vanligt avbrutet försök: reservationen är bokförd som ett försök, journalen avslutar jobbet och ett outnyttjat dealfönster (solo) öppnas igen. Misslyckas en förvärmning efter reservationen görs frågans försök under en härledd journalnyckel. Förvärmningen hoppas över utan kvitto när driften är Av eller ett annat svar håller dealerns GPU; ett svar som renderat klart men vars session ännu avslutas (leverantörens slutstatus läses, högst `cleanupMs`) väntas in i stället (10 november 2026), så att förvärmningen inte tappas och frågan antas först efter texten. Förberedelsens oberoende läsningar körs sida vid sida (10 november 2026, uppmätt 24,6 s från varm fråga till röst): röst och profil, publicering och registrets viloklipp före antagningen, och i varje färskhetskontroll (`current`) frågaren, journalen, rösten med sin källa, given och publiceringen; alla måste godkännas och första felet i den gamla ordningen är kontrollens fel. En röst som verifierats inom TTL ger ingen leverantörsfråga och därför en färskhetskontroll i stället för två. En varm röst som redan startat (med sin egen kontroll före den betalda begäran) får ingen separat kontroll efter ready; kontrollen efter planen är den sista före beskrivningen. Chattens kontroll före `prepare` körs bredvid resten av förvärmningen. Högst ett förvärmt jobb per dealer, och sessionens regel om ett försök åt gången gäller även förvärmningen. Vid delade bord får frågeställaren ställa nästa fråga när svaret är publicerat (nedkylningen på 10 s räknas fortfarande från frågan), och övriga vid bordet får sin talbiljett så snart den finns, före reaktionsväntan.
- **Worker och antagning.** Endpointen är exklusiv för journalen: `workersMin=0`, `workersMax=1`, högst 60 s `idleTimeout`. En ledig egen worker får återanvändas bara med serverns färska RunPod-läsning (högst 15 s): exakt image-digest, template och version, ingen kö och högst en aktiv GPU. Kontrollen upprepas under journalens SQL-lås och precis före provider-POST. Osäker submission hålls reserverad utan automatisk omkörning. En EXITED-worker eller cachepost är ingen aktiv GPU.
- **Budget.** Varje dealer har en egen kumulativ budget, `movingTrialBudget(dealerId)` med ID `<dealerId>-test-20261017` (Dragans `dragan-test-20261017` är oförändrad); dygnstaket gäller miljön och delas av alla dealers. Det effektiva taket är det lägsta av koden och den sparade policyraden `gpu_budget_policies`, som bara ändras med `amendBudgetPolicy` och uttrycklig bekräftelse; schemats CHECK-gränser följer Studio-migreringarna 015, 017, 018, 019 och 027 (dygnstaket 80 USD och 18 USD per reservation, Jakob 2026-11-07). Reservationen är 1,2 USD per försök och historiken bevaras. Journalens reservationer är ingen faktura.
- **Lagring.** Moving-vägens PCM och ansiktspaket (H.264 Annex-B 256×512) är flyktiga och sparas inte i svarsbiblioteket. Originalfilmerna finns i privat Blob med identiteter i Neon; härledda renderingar och referens-ZIP är inte nya original eller godkända repliker. Ofullständiga eller avbrutna resultat får aldrig markeras färdiga.

### Genererat tal och svarsbibliotek

Dealerpostens privata `speechProfile` (v2) sparar röstleverantör, `voiceId`, `modelId` och en egen referensvideo med SHA-256 och offset. Profilen följer inte med den publicerade versionen; servern läser den aktuella profilen och kontrollerar bolagets publicering och sessionens ägare före varje betalt anrop. Betald TTS startar först när exakt text och färska kontroller av spelare, runda, publicering och profil finns; rörligt tals GPU-jobb antas och startas redan när frågan kommer, efter samma kontroller, och avbryts om ingen text blir talad. Färdiga fullfile-svar sparas som privat WAV och MP4 i Blob med metadata i `speech_reply_records` (scopad, revisionskontrollerad, `reviewStatus=pending` tills någon har granskat); spelarens mikrofonljud sparas aldrig. Inspelade fria chattsvar är text-only när deras exakta text- och videopaket inte är verifierat.

### Driftväljare: kontrollplan

<a id="driftvaljare-kontrollplan"></a>

`packages/presentation/contracts/moving-drift/moving-drift.mjs` definierar kommandot `expectedRevision`, `commandId`, `mode` (`off | saving | warm`), `profileId` (för saving och warm) och `durationSeconds` (bara warm: 1 800, 7 200 eller 86 400). Servern bestämmer sluttiden; klienten anger aldrig endpoint, pris, budget eller workerstatus. `services/game/speech/moving/moving-drift-controller.mjs` ger serverklocka, revision, önskat läge, observerad status, profil, release- och bankberedskap och skälkod; saknad eller gammal observation ger `unknown`. `nextAction` är en intern plan, aldrig ett kvitto. Lagringen (`services/game/speech/moving/postgres-moving-drift.mjs`, Studio-migrering 016 och 017) använder databasklockan och en rad per miljö med ett läge per dealer (`state.dealers.<dealerId>`). Varje dealer har en egen profil och endpoint, en egen executor och en egen bank; en dealers Av tömmer bara den dealerns försök och sessioner. Journalen tillåter fortfarande en öppen GPU-session åt gången i miljön.

Admin registrerar `GET`/`POST /admin-app/api/admin/moving-drift` bakom N1, färsk session, exakt origin och CSRF. 200 bekräftar önskat läge, aldrig genomförd GPU-drift; konflikter ger 409 och saknad migrering 503. API:t är avstängt utan serverns opt-in och profilkonfiguration enligt [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md#driftväljarens-api). Första runtimeetappen tillåter Av och Sparläge på en befintlig verifierad min0/max1-endpoint; varm drift och profilbyte är spärrade. Av kräver nekad antagning, färsk observerad Av, noll aktiva workers och öppna sessioner. Nekanden loggas som `moving_drift_guard_rejected` och läsvarvens tidsklass som `moving_drift_readback_timing` (`services/game/moving-drift-diagnostics.mjs`), utan token, UUID, hashar, URL:er eller råfel.
