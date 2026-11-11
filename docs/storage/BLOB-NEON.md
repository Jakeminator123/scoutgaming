# Klipp, Neon och Blob

Hur dealerklipp och övrigt material lagras, importeras och raderas. Produktbegreppen (bolag, spelbord, miljö, dealer, material, publicerad version, spelinställningar, klippkartan) står i [TERMINOLOGI](../TERMINOLOGI.md), uppspelningskontrakten i [PRESENTATION-RUNTIME](../media/PRESENTATION-RUNTIME.md) och läget i [NEXT-AGENT](../NEXT-AGENT.md).

## Lagringsgränsen

**Neon är produktregistret; privat Blob lagrar mediebytes.** Neon-flytten är avslutad och återöppnas inte utan ett konkret runtimefel.

| Neon (`croupier_studio`) | Innehåll |
| --- | --- |
| `media_records` och projektets bindningar | Varje mediepost: identitet, hash, storlek, dealer, funktion och granskningsstatus |
| `runtime_media_catalogs` | Scoped layout, Blob-index och presentationsmanifest, revisions- och hashbundna |
| `speech_reply_records` | Talrepliker: text, språk, tagning och exakta ljud-, video- och indexhashar |
| Frysta paket och spelinställningar | Det spelet läser; ändras aldrig efter publicering |
| `operator_materials`, `operator_material_policies`, `operator_ai_attempts` (migrering 021, valfri) | Bolagsmaterial: en journal per bakgrund eller bordsgrafik (väntar, godkänt, avslaget, återkallat; ett nytt läge är en ny rad) med exakt materialfil och, för bordsgrafik, dealerns landningsmall; bolagets AI-dagstak (standard 0 = av) och spärr; AI-försök per bolag och UTC-dygn |

Bolagsmaterial hamnar bara i bolagets egen frysta publicering, aldrig i någon annans. Publicerare som bygger om presentationen sammanfogar, övriga bevarar. Sammanfogar gör Admins paketpublicering, publicering av scenlayout och viloklipp, nytt spelbord och bolagets brandingpublicering, via `packages/presentation/server/operator-material-merge.mjs` och `apps/admin/lib/operator-material-publication.mjs`. Godkända bakgrunder hamnar på mallar som låser upp en bildbakgrund och har ett av bolagets spelbord. Bordsgrafik hamnar bara på sin egen mall, och bara när landningsmallen fortfarande stämmer med mallens dealer och placering. Bevarar gör spelbordets livscykel, materialpapperskorgen, dealerarkivet och spelbordets spelinställningar: de skriver om det frysta paketet som det är, så återkallat material försvinner först vid nästa sammanfogande publicering, och därför måste ett återkallande publicera om direkt. Ett materialid tillhör ett enda bolag per workspace och kan aldrig vara ett av Admins egna. Utan 021 läses inget material, skrivningar ger `operator_materials_unavailable` och varje publicering är exakt som förut. DDL följer aktuellt uppdrag, readiness och återställningsunderlag; en äldre planfras skapar inget nytt godkännandekrav.

Repo-JSON (`media/layout.json`, `media/blob-index.json`, importfiler) och äldre Blob-JSON är authoring- och importunderlag, aldrig runtime-reserv. Saknad eller felaktig katalog ger 503, inte en lokal fallback.

## Lobby- och Admin-media

Webbläsarens `/lobby/_assets/lobby/{images|videos}/...` och den behörighetskontrollerade `/admin/_assets/lobby/{images|videos}/...` behåller sina adresser. Validerade PNG-, JPEG-, WebP- och MP4-filer läses via det interna aliaset `/media/site/runtime/lobby/{images|videos}/...` i den scoped Neon-katalogens publika index och den befintliga privata Blob-läsaren. Admin kontrollerar behörigheten innan katalogen öppnas; dokument, JS, CSS och typsnitt använder inte denna läsväg.

Registrerad lobby-media har inga Git-bytes som reserv, och lobbyn har inga egna publika filer kvar i bygget; endast en faktiskt frånvarande logisk registrering får använda en byggfil. En registrering med `private` eller `source` ger 404 och `private, no-store`, även om gamla byggbytes finns kvar eller anropet är villkorat. Åtkomst och bytes avgörs från samma katalogversion. Katalogfel eller ett registrerat publikt objekt med saknade/felaktiga bytes ger 503 och `private, no-store`. Verifierade svar behåller samma CSP, `Vary: Cookie`, same-origin-policy och `private, max-age=3600`, med SHA-256-ETag, HEAD, villkorade svar och enskilda byteintervall. Blob-ETag har annan form än byggfilens gamla ETag; en gammal `If-Range` hämtar därför hela filen.

Ett matchande `If-None-Match` ska ge 304 före behandling av Range, även för ett ogiltigt intervall. Vercels steg mellan Studio-proxy och route kan ta bort standardheadern. Därför överför proxyn dess värde i `x-croupier-lobby-if-none-match` för dessa medieanrop; en klientinskickad kopia rensas alltid först. Läsaren återställer standardheadern efter sökvägsvalidering och, för Admin, efter behörighetskontroll. Den interna headern är bara en cachevalidator och ger ingen åtkomst.

Bygget rensar tidigare kopior under lobbyns genererade `images` och `videos` innan de kvarvarande publika filerna kopieras. Därmed kan en inkrementell byggning inte lämna kvar migrerade Git-bytes som reserv. Komponenternas medieadresser och spelarnas/Admins åtkomstvägar behålls; de registrerade filerna kommer från Neon/Blob även efter att Gitkopiorna tagits bort.

Katalograderna för sajtens 12 objekt under `site/runtime` (lobbyns sex bilder och film, webbens fyra alias och roulettebordet nedan) finns i `media/layout.json` och `media/blob-index.json`. En ny miljös additiva import (`ops/neon-studio/runtime-media-import-run.mjs`) återställer dem därför; bytes finns bara i Blob och kopieras dit med exakt pathname ur indexet. [Katalogprovet](../../test/media/runtime-media-catalog.mjs) kräver att raderna är exakt de som en levande konsument begär. Saknas ett objekt visar lobbyns dekorativa bilder ingenting, aldrig en trasig bild eller alt-text.

Admins privata bytes för en sparad post (`/admin-app/api/layer-assets/<id>` och Dealer Studios `/admin-app/api/forge/<dealer>/studio/...`) är bundna till postens sha256. Verifierade svar har `private, no-cache, must-revalidate`, `Vary: Cookie` och ETag: webbläsaren får spara filen men frågar vid varje användning. Behörighet och postuppslag går före 304, så en utloggad får 401 och ett borttaget material 404. Proxyn bär validatorn över Vercels hopp i `x-croupier-lobby-if-none-match`. Listkorten läser `<adress>/preview`, en 800 px bred WebP som ritas vid begäran med befintlig sharp och inte lagras på servern (`apps/admin/lib/admin-media-response.mjs`).

## Roulettebild under övergången

Roulettens befintliga `/roulette/assets/roulette-bord.png` läses via exakt `/media/site/runtime/roulette/assets/roulette-bord.png`, samma scoped katalog och privata Blob-läsare som övriga publika medier. Den särskilda roulettehandlern kör före den generiska mediarouten och injiceras därför med den gemensamma läsaren. Gitfil och filfallback används inte. Frånvarande registrering, `private` och `source` ger 404, medan saknad reader, katalogfel och korrupta eller otillgängliga publika bytes ger 503. Ingen sådan källa får falla tillbaka till en lokal fil.

Bildens stabila adress, roulette-CSP, `private, no-store` och same-origin-kontroll behålls. Registrerade publika bytes får SHA-256-ETag, GET/HEAD, villkorade svar och enskilda byteintervall från den verifierande läsaren. Rumsval, inloggning, spelregler och pengaadaptrar ändras inte. Lagringen ägs av den scoped registreringen och Blob. Ändringar ska verifieras med exakt readback och HTTP-kontraktet via den verkliga bildadressen i respektive miljö. En kodstädning skriver inga Blobobjekt eller katalogposter.

## Webbmedier med oförändrade URL:er

Startsidan och Om-sidan har fyra exakta [webbalias](../../packages/studio-registry/web-media-aliases.mjs):
`/about/scout-lounge.png`, `/about/scout-lounge.mp4`, `/videos/ai-casino-demo.mp4`
och `/videos/fantasy-card.mp4`. Startsidan länkar inte längre till `ai-casino-demo.mp4`, som visar Astrid. [Plattformsroutingen](../../packages/navigation/server/platform-routing.mjs)
väljer deras signerade backendväg under `/media/site/runtime/web` utan att ändra
webbläsarens URL. Bildens OpenGraph-URL, mått och Om-sidans klickytor är kvar.
Det finns ingen generell `/about`- eller `/videos`-proxy och ingen publik Blob-URL.

[Webbens medieläsare](../../apps/web/lib/web-media.mjs) släpper igenom Nexts
befintliga Gitfil endast när backend uttryckligen har verifierat att den aktuella
scopade Neon-katalogen saknar posten. En registrerad `private`-/`source`-post
nekas; registerfel, felaktiga bytes, otillgänglig Blob och en vanlig 404 ger aldrig
lokal reserv. Beslut och bytesval måste använda samma katalogsnapshot.
Anonyma crawlers kan läsa den publika PNG-bilden utan session; Blob-läsarens
befintliga origin- och bytekontroller gäller fortfarande.

Registrerade svar behåller MIME, Content-Length, ETag och Content-Range.
GET/HEAD, enkla byteintervall, 416 och stark/svag/list-/stjärnrevalidering stöds.
Verifierade svar använder `private, no-cache, must-revalidate` och CDN `no-store`,
inte den äldre Gitfilens `public, max-age=0, must-revalidate`. Felsvar sparas inte.
Kall Blob-cache hämtar och verifierar hela objektet även för HEAD/liten Range;
detta är inget löfte om lägre latens eller färre hämtade byte.

De fyra tidigare Gitkopiorna och deras storleksundantag är borttagna efter
import av identiska bytes, scoped Neon-registrering och verifierad HTTP-readback
i produktion och preview på `d9788bb7d4fcca1eef5d45e18cb0a47e40597ad2`.
URL:er, OpenGraph-bildens mått och uppspelningens konsumenter är oförändrade.
Transportproven använder syntetiska bytes; de kräver inga lokala produktoriginal.
Återgång återställer kompatibel kod/Gitbytes före selektiv katalogändring;
den raderar inga Blobobjekt. [Beteendeproven](../../apps/web/test/platform-ui.mjs)
skiljer kodkontrakt från efterföljande moln- och uppspelningsacceptans.

## Scheman och skrivare

Neon-projektet heter `croupier-production` (`wandering-hill-60561912`) och databasen i det `scoutgaming_main` (sedan 2026-11-05; den tidigare databasen `croupier_game` ligger kvar orörd till [fas 5](../plans/REN-PRODUKTION.md#fas-5-säkerhet-och-avveckling)); någon databas `croupier_production` finns inte. All produktdata ligger i den databasen, uppdelad i scheman. Läst 2026-10-29 i `croupier_game`, 74 tabeller:

| Schema | Tabeller | Innehåll | Skrivs av |
| --- | --- | --- | --- |
| `public` | 0 | tomt | – |
| `croupier_auth` | 7 | personal (`users`), tokens, `meta`, auth-epoker, sessioner (`lab_sessions`), partnernycklar (`api_keys`, med `operator_id NOT NULL` sedan `game-012`), BO-resten `bo_lab_handoffs` | Studio och motorn (`users`, `meta`); Studio skapar nycklarna och motorn autentiserar dem |
| `croupier_game` | 39 och 2 vyer från `pg_stat_statements` | spelare, saldo och transaktioner, spelarinloggning, delat bord (008–010), roulette, Partner-API:ts spelare och rundor, chattminne och probe | motorn, utom spelbordets spelinställningar (`shared_table_configs`, `shared_table_config_heads`; `packages/presentation/server/room-game-publication.mjs`) och spelaradministrationen (`packages/storage/server/player-administration.mjs`), som Studio skriver |
| `croupier_studio` | 28 (31 med den valfria 021, 2 till med den valfria 028) | dokumentregistret (`documents`, `document_history`, `audit_events`, `media_records`), bolag och paket (`operator_*`, med 028 även spelbordens adresser `operator_table_addresses` och bolagets portalinställningar `operator_portal_settings`), runtimekatalog och talrepliker, Forge | Studio, utom tal- och GPU-tabellerna (`speech_*`, `gpu_*`, `fullfile_*`, `operator_qa_*`, `moving_*`), som motorn skriver |

Schemat följer alltså inte skrivaren. Båda tjänsterna ansluter som approllen `scoutgaming_main_app`, med exakt de rättigheter skrivarna ovan behöver, och migratorn `scoutgaming_main_migrator` äger databasen ([databasrollerna](../operations/DATABASE-ROLES.md)).

Det finns två migreringsledgrar med krockande nummer: `ops/neon-game/011` och `012` är inte samma sak som `ops/neon-studio/011` och `012`. Ange alltid ledgern (`game-012`, Studio 012).

Kodavstämning 1 november 2026:

- **Studio**, `croupier_studio.storage_migrations`: manifestet
  `ops/neon-studio/migrations.mjs` styr readiness. 021 (bolagsmaterial) och
  022 (partneråtgärder i journalen) är valfria kodkontrakt. 023 och paketets
  `operator_packages.rooms` krävs nu; `packages/operators/server/operator-store.mjs`
  läser publiceringens spelbord och använder inte administrationsdokumentet som reserv.
  028 (operatörsvägen: spelbordets adress och bolagets portalinställningar) är tillagd
  som `deploymentOptional`: utan den läser lagret null och nekar skrivningar, och den
  appliceras först efter Jakobs ja. Den kräver en ledgerförd 022; utan den står 028 kvar
  som väntande. Återgången rör aldrig ledgern: tabellerna lämnas tomma och oanvända.
  Äldre instruktioner om att vänta på L3 eller publicera utan 023 är förbrukade.
- **Spel**, `croupier_game.storage_migrations`: `product-v1` kontrolleras
  vid start. `ops/neon-game/migrations.mjs` listar även 006–014 som
  `deploymentOptional`; senare funktioner kan ha egna readinesskrav.
  `tools/check-migration-readiness.mjs` läser **båda** ledgrarna och använder
  `planGameMigrations`. Nummer måste alltid anges med rätt ledger.
- Den daterade molninventeringen och senare migrationskvitton finns i
  [ENVIRONMENT-RESTORATION](../operations/ENVIRONMENT-RESTORATION.md#migrerat-schema-i-produktionen).
  Tabellantal ovan beskriver 29 oktober, inte en ny molnkontroll. Läs aktuell
  ledger i varje miljö inför schemaändring eller kravhöjning.

## Sökvägar i Blob

```text
croupier/media/dealers/<dealer-id>/
  source/<ursprung>/<objekt-id>/<sha256>.<format>
  review/uploads/<media-id>/<sha256>.<format>
  runtime/<bank-eller-format>/<objekt-id>/<sha256>.<format>
  staging/<arbetssteg>/<objekt-id>/<sha256>.<format>
croupier/media/backgrounds/<lager-id>/<sha256>.<format>
croupier/media/tables/<lager-id>/<sha256>.<format>
```

- `source` bevarar original; `runtime` håller härledda spel- och talbanker (till exempel `runtime/moving-bank`).
- `review/uploads` är en lagringsväg, inte en granskningsstatus.
- Val eller publicering flyttar inga filer och skapar inga kopior. Nya undermappar används först när sökvägsvalideringen stödjer dem.
- Privata klipp levereras bara via behöriga API-vägar (GET, HEAD, Range) som kontrollerar familj, roll, fil-ID, hash, storlek och sökväg. Publika filer kräver public-allowlist.

### Utkasten under `croupier/skapa/`

Studio (`apps/studio`, www.scoutgaming.tech/studio; till 7 november 2026 `/skapa`) har ett eget prefix i samma privata lager. Prefixet behåller ytans gamla namn, eftersom nycklarna är lagrade data. Den manuella videostudion som skrev dit är borttagen sedan 7 november 2026; prefixet bär de utkast den sparade, och appens lager (`lib/storage`) kan fortfarande läsa och skriva det:

```text
croupier/skapa/media/<sha256>.<format>                 mediebytes, oföränderliga, en nyckel per innehåll
croupier/skapa/media/index.json                        logisk sökväg → sha256, storlek, mått, mätning
croupier/skapa/coordinates/<typ>/<id>.json             koordinatfiler som sparades i den borttagna studion
croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/<jobb>/<fil>        Runway-journalen i webbläget (request, submit, task, download, output, manifest.v3)
croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/usage.json          dagens Runway-förbrukning (credits per jobb, UTC-dygn)
```

- Allt under prefixet är verktygsutkast, aldrig produktens register: Neon är fortfarande registret, och inget här publiceras, spelas upp i lobbyn eller räknas som godkänt material. Material når produkten bara genom uppladdning i Admin. Inget på Vercel skriver dit längre (medievägen bara läser); en gallring av utkasten är ett eget beslut med eget mandat.
- Sökvägskontraktet för produkten (`validatePrivateMedia` i `packages/studio-registry/server/private-media-contract.mjs`) godtar bara `croupier/media/`. Studio och spelmotorn kan därför varken läsa, publicera eller radera studions objekt, och papperskorgen och raderingsflödena når dem aldrig. Studion använder `@vercel/blob` direkt med samma regler: privat åtkomst, ingen slumpad ändelse, ingen överskrivning av media och etag (`ifMatch`) för JSON.
- `tools/check-environments.mjs` räknar prefixet som en egen post bredvid rollerna, inte som utanför kontraktet. `tools/blob-mirror.mjs` speglar det som allt annat i lagret.
- Nycklarna och skrivreglerna står i `apps/studio/lib/storage/keys.mjs` och [appens README](../../apps/studio/README.md#3-lagret-under-croupierskapa).

### Studio-jobben under `croupier/jobs/` och filmbanken under `croupier/bank/`

Studio-workern (`services/studio-worker`, [guide](../../services/studio-worker/README.md)) skriver varje jobbs filer i en egen mapp och läser filmbanken ur ett eget prefix:

```text
croupier/jobs/<jobb-id>/journal.json          steg, PLAN och BETALT, artefakternas storlek och sha256
croupier/jobs/<jobb-id>/PAKET.md              läsbar sammanfattning när försöket är slut
croupier/jobs/<jobb-id>/artifacts/<fil>       jobbets utdata (till exempel plan.md för snabbläget)
croupier/jobs/<jobb-id>/artifacts/foto.jpg    snabbjobbets foto, skrivet av Studio-API:t i planjobbets mapp innan planen köas
croupier/jobs/<kedja>/artifacts/dealer-bindning.json   att kedjan skapar sin dealer, skrivet av Studios import innan dealern skapas
croupier/bank/<bank>/BANK.json                filmbankens förteckning: sökväg, storlek, sha256
croupier/bank/<bank>/<fil>                    bankens filer, till exempel croupier/bank/paow/ för Dealer Factory
```

- Nycklarna valideras av `packages/studio-registry/server/studio-jobs-contract.mjs` och `services/studio-worker/lib/bank.mjs`. Neon (`croupier_studio.studio_jobs`, Studio 025) bär jobbets status; Blob bär bara filerna.
- Inget här är produktens material: `validatePrivateMedia` godtar bara `croupier/media/`, så Studio och spelmotorn varken publicerar, spelar upp eller raderar objekten, och papperskorgen når dem aldrig. Det som ska användas laddas upp i Admin.
- Studio skriver bara snabbjobbets foto (`POST /admin-app/api/jobs/snabb/foto`, JPEG eller PNG, högst 4 MB) och dealerns bindning till kedjan (`apps/admin/lib/snabb-binding.mjs`); allt annat i mappen skriver workern.
- Admin läser jobbens filer bara genom `/admin-app/api/jobs/<id>/files/<namn>` bakom Admin-sessionen; lagrets privata adress (`journal_url`) lämnar aldrig servern.
- Banken ligger utanför `croupier/jobs/`, så en jobbmapp alltid är ett jobb och en framtida gallring av gamla jobb aldrig når banken. Uppladdningen av banken är ett engångssteg för hand.
- `tools/check-environments.mjs` räknar ännu inte prefixen som egna poster; deras objekt visas som utanför `croupier/media/` tills räkningen får dem.

## Identitet och hash

- Likadan SHA-256 betyder likadana bytes, inte samma ägare, språk, kalibrering eller publiceringsidentitet. Slå inte ihop olika ägares poster.
- Behåll en fungerande identitet när både innehåll och användning matchar; importera bara det som saknas.
- Ändrad film- eller ljudhash ger en ny mediepost och ogiltigförklarar tidigare audiovisuellt godkännande för tagningen.
- Ett Git-blob-ID är inte filens SHA-256, och en Git-commit är ingen backup av molnmedia.
- Bytes hashas vid uppladdning (läses tillbaka) och vid varje servering. Publiceringens kontroll (`verifyCapturedMedia`) laddar inte ner klippen: den jämför Blobs metadata (sökväg, storlek, innehållstyp) med registerraden och bara för klipp som det levande paketet inte redan bär; ett objekt kan inte skrivas över. Den lokala nedladdningscachen i `tmpdir()` har ett tak, standard 400 MB (`CROUPIER_PRIVATE_MEDIA_CACHE_BYTES`), och tar bort äldst använda filer som varken laddas ner eller serveras.

## Klippkartans fack

| Fack | Innehåll |
| --- | --- |
| Vila (idle) | Grundloop och beteendeklipp (blick, nick, andning) som återgår till vila |
| Till skon / redo | VILA → REDO; ett kroppstillstånd, ingen extra spelplats |
| Utdelning | Box 1–7 (internt `box0`–`box6`; `pos4` är box 4 = `box3`) samt dealerns öppna och dolda kort |
| Från skon | REDO → VILA |
| Vända dolt kort | Egen handling och kalibrering |
| Talade repliker | Allt där dealern talar: exakt text, språk, repliknyckel och en eller flera tagningar |
| Dynamiskt tal | Genererat ljud och läppsynk på en vald bank; resultaten är egna artefakter, inte original |

Varje klipp har tre egenskaper som sparas för sig: **funktion** (vila, övergång, utdelning, vändning, beteende, tal), **rörelse** (start- och slutpose, kalibrering) och **val** (standard, variant, händelse- eller tidsstyrd, OpenClaw). Standardvalet hör till sparade bindningar, inte till filnamnet. Kort och utbetalningar ägs av spelmotorn.

Poser i Kevins material: grundutdelningen är REDO → REDO; `-i` börjar i VILA, `-u` slutar i VILA, `-iu` gör båda, `-v`/`-iv` är filmade avslut till VILA. `planFilmedDealSequence` (`packages/presentation/runtime/filmed-deal-sequence.mjs`) väljer en sammanhängande posekedja; spela aldrig ett fristående inträde och samma inträde inbakat i `-i`. Anta inte att suffixen betyder samma sak i material från en annan källa.

## Import

Ordinarie väg är Admins importassistent: välj dealer, dra in filer, granska facken, spara. Vald dealer och bekräftad placering är auktoritet; ett filnamn får bara föreslå. Tvetydiga rader visas som "Välj placering" med orsak. AI-förslag (`CROUPIER_DEALER_IMPORT_AI`) får begränsad metadata och kan aldrig skriva eller godkänna själva.

Läsbart namn för nytt material (rekommendation, inget krav i parsern):

```text
dragan__idle__breath__t01.mp4
dragan__deal__pos4__redo-vila__t01.mp4
dragan__speech__blackjack__sv__t01.mp4
```

Varje importerad fil behöver validerad identitet, format, storlek och hash, dealer, spel, funktion, situation och källproveniens. Poseklipp behöver start- och slutpose och kalibreringsrevision; tal dessutom språk, exakt text, replik och tagning. Fält som saknas i schemat införs med en versionerad migrering, aldrig som ad hoc-fält i produktions-JSON.

Frysta importkällor i `apps/admin/lib/dealers/dealer-import-sources.mjs` används av Admins importassistent för kända filers placering, pose och inspelade text. Källmanifestens exakta identiteter och filmprofiler hör till den aktiva importen; de registrerar, publicerar eller godkänner inget själva. Även större importer går genom Admins revisionsskyddade skrivare:

1. Frys källmanifest, mål-scope, projekt- och medierevisioner och spara ett privat återgångsunderlag.
2. Ladda upp saknade bytes, läs tillbaka och verifiera hash och storlek innan registrering.
3. Byt utkastets bindningar atomiskt. Import publicerar aldrig automatiskt.
4. Verifiera box 1–7, dolt kort och vändning, posekedjor, språk och ljud. Publicera ett nytt paket; gamla paket ändras inte.

## Radering

**Ta bort** är ett steg för dealer, material, miljö, bolag, spelbord och klipp (Jakobs beslut Q7, 2026-11-04): ingen papperskorg, inget Ångra-fönster och ingen spärr. Varje typ har en läsande kontroll som visar konsekvensen och en radering som kräver kontrollens token:

| Typ | Kontroll och radering | Kod |
| --- | --- | --- |
| Dealer | `POST /admin-app/api/dealers/delete-check`, `delete` | `apps/admin/lib/dealers/dealer-deletion.mjs` |
| Material | `POST /admin-app/api/layer-assets/delete-check`, `delete` | `apps/admin/lib/layer-asset-deletion.mjs` |
| Väntande filer (återupptas) | `POST /admin-app/api/layer-assets/cleanup` (`{}` eller `{id}`) | samma, `drain`; klipp i `apps/admin/lib/studio-media-deletion.mjs` |
| Miljö, bolag, spelbord | `POST /admin-app/api/admin/resource-delete-check`, `resource-delete` | `apps/admin/lib/permanent-deletion-api.mjs` |
| Klipp | `POST /admin-app/api/videos/delete-check`, `delete` | `apps/admin/lib/studio-media-deletion.mjs` |
| Sparad scen (Arkivet) | `POST /admin-app/api/forge/<dealer>/studio/<version>/delete-check`, `delete` | `apps/admin/lib/dealers/dealer-studio-service.mjs` |
| Töm arkivet | `POST /admin-app/api/forge/studio/archive/delete-check`, `delete` | samma, regler i `apps/admin/lib/dealers/dealer-archive.mjs` |
| Material sparat hos en dealer | `POST /admin-app/api/forge/<dealer>/studio/materials/<id>/delete-check`, `delete` | samma |
| Sparat för en dealer som inte finns (föräldralös rad i `forge_dealers`) | `POST /admin-app/api/forge/<dealer>/studio/profile/delete-check`, `delete` | `apps/admin/lib/dealers/dealer-remains.mjs` |

Kontrollen svarar med `affects` (spelbord, bolag, publiceringar, scener, klipp, och för material de bolag som publiceras igen), `requires`, `keeps` (`journal`, `ledger`, `publicationHistory`) och en token över allt den läste, administrationens revision inräknad; en ändring efter kontrollen ger `studio_conflict`. `requires` stoppar bara när servern annars skulle peka på något som inte finns: ett publicerat spelbord som visar dealern eller miljön behöver dagens ersättare, standardmaterialvalet behöver sitt spelbord, sin scen och sitt bolag, och ett klipp som fortfarande är bundet eller publicerat behåller dagens regel. Ett aktivt material som ett publicerat spelbord visar (bolagets eller spelbordets val, scenens förval i ett påslaget lager, ett händelseklipp, detalj, lobbybild eller rörelse, och allt scenen har i andra spel än blackjack; en regel i `apps/admin/lib/material-shown.mjs` som även korten i Admins Material läser genom katalogen) ger `studio_material_published` (Ersätt först, Jakob 7 november 2026), och lobbymedia som en dealer visar ger `studio_material_in_dealer_lobby`. Ett material som bara är ett tillåtet val i ett aktivt bolags senaste publicering släpps i stället: bolaget publiceras igen utan det i samma transaktion som materialets `pending` (`affects.republish`, Jakob 11 november 2026), med journalpost och ny paketversion; de nya presentationerna förhandlas med runtime innan transaktionen öppnas. Kontrollen prövar ompubliceringen med spelinställningarnas egen regel (`retainedRoomPaused`, `retainedRoomGameMaterial`): ett pausat spelbord med publicerade inställningar vars scen har materialet ger `studio_material_table_paused` (öppna eller ta bort spelbordet först), och inställningar som inte kan byggas om ger `studio_material_table_settings`, så att ett pausat spelbord inte först godkänns och sedan nekas vid Bekräfta. Publiceringens egen prövning (till exempel arkiverat eller väntande material som finns kvar i bolagets senaste publicering) görs först vid Bekräfta; den ger då 409 och inget skrivs. Arkiverat material, och material som ingen senaste publicering har, tas bort utan ny publicering. Dealernas sparade scener (Forge-profilernas `studioVersions`) som pekar på materialet listas i `affects.archive` och tas bort i samma transaktion som materialets `pending`; en sparad scen som ensam bär Standardbordets uppmätta plats (filmbankens sha256) behålls i stället utan materialet; ett annat bords plats skyddar ingenting, och ett eget bord tar med sig de sparade scener och dealermaterial (`studioMaterials`) som bara bär dess plats, och kan den varken tas bort eller släppa materialet ger det `studio_material_in_archived_scene`. Därefter håller ingen Forge-profil kvar filens bytes, och profilen kan sparas igen. Papperskorgsläge, spelare, saldo, nycklar och publicerade versioner stoppar aldrig. Ledger, journal och publiceringshistorik raderas aldrig: ett borttaget spelbord lämnar en ny paketversion och en journalpost, ett borttaget bolag stängs och får `deletedAt` i livscykeln medan bolagsraden, journalen, paketen, spelarna och nycklarna blir kvar, och id återanvänds aldrig. Ett borttaget bolag kan inte återställas och visas inte i Admins listor. Mediebytes raderas bara genom referensgrinden nedan, när inget annat refererar dem. Papperskorgens arkivering och återställning är borttagna (grenarna `dealers/archive`, `dealers/retire` och `videos/archive` och Admin-ändpunkterna `material-trash`, `operator-lifecycle` och `room-lifecycle`, 8 november 2026); det som redan är arkiverat kan bara tas bort. Ta bort använder dealerns arkivering och avveckling internt (`changeDealerLifecycle`, `retireDealer`).

Uttryckligt beställd avveckling av original, som Astrid, följer [avvecklingsordningen nedan](#avveckling-av-produktdata-och-original) och uppdragets bevaringsgränser. Skydden som finns i koden ska återanvändas, inte byggas om:

- Revisions- och hashkontroll, objektlås och sekvensen `pending → radera Blob → deleted` med förnyad behörighetskontroll (`apps/admin/lib/studio-media-deletion.mjs`). Ett aktivt klipp arkiveras och får `pending` i samma transaktion; en öppen uppladdningsgrant (15 minuter från registreringen, ingen för rader utan registreringslogg) skjuter bara upp dess bytes, och varje ägarprov nedan stoppar borttagningen med sin egen kod även inom fönstret.
- `inspectMediaDeletion` (`packages/studio-registry/server/repository.mjs`) läser dokument, paket, alias, Forge-profiler och icke-avslutade Forge-jobb, sparade talrepliker och talpaketens metadata, och kontrollerar Neons runtimeindex. Saknade tabeller, fler sidor eller okända svar stoppar raderingen.
- Aktiva referenser, publicerade paket och andra ägares poster håller kvar bytes. För ett enskilt klipp stoppar de också borttagningen, eftersom spelbordet annars tappar sin uppspelning; aktiva uppladdningar skjuter bara upp städningen.
- En aktiv GPU-session, giltig tallease eller oavslutad helfilsbegäran i miljön stoppar radering konservativt, eftersom äldre talsessioner saknar exakta indatareferenser.
- Nya Forge-jobb kontrolleras atomiskt mot pending, deleted och arkiverad media under samma scopelås; ett sent providerutfall får aldrig återaktivera raderad media.

Astrids bevarade bankoriginal (`retainedBank`) och presentationsbank är borttagna ur
koden; en mediepost med `retainedBank` är ogiltig. Ny import i en annan arbetsyta får
inte kringgå ett befintligt `pending` eller `deleted`. Dealerns arkivering flyttar
projektets gemensamma grundloop (`idlePolicy`) bara när dess familj tillhör dealern;
andra dealers egna policies består. Återställning återaktiverar varken tal eller spelbord.
Deleted-poster ger inga bytes.

"Inte vald i utkastet" är inget raderingsbevis. Blob och SQL är ingen gemensam transaktion: avbrutna uppladdningar och pending-raderingar måste kunna återupptas. Regressionsprov finns i `apps/admin/test/dealers/dealer-lifecycle.test.mjs`, `apps/admin/test/dealers/dealer-forge.test.mjs`, `test/storage/studio-repository.mjs` och `test/speech/chat/speech-reply-repository.mjs`.

Materialets `material-replace-check`/`material-replace` tar antingen ett explicit
`replacementId` eller `useStandard: true`, aldrig båda. Standardläget löser
bordet/bakgrunden från den verifierade publicerade standardens förval; klienten
bestämmer inte ersättarens id. Planens token binder ersättaren, projektet,
administrationen och alla aktuella bolagspaket. Standardläget binder dessutom
standardreferensen, medierevisionerna, målens verifierade konfigurationshuvuden
och verkliga gamla pins. Samma kontroll
körs före bekräftelsens skrivning under scope-, bolags- och rumslås.
Saknad/ändrad standard, själversättning eller okänd pinproveniens nekar planen.
Standardens eget bolag får inte påverkas. Bolag med ett publicerat konfigurerat
grannspel utanför urvalet nekas också: paketets gemensamma presentationshash
skulle annars skapa en ny konfiguration för grannspelet. Delvis okänt rumsurval
nekas; standardläget vidgar aldrig målurvalet för att kringgå dessa spärrar.
`material-replacement.mjs` ersätter bara aktiva val.
Scenens **Ersätt med standard och radera** använder däremot
`scene-standard-retirement.mjs` och samma `resource-delete-check` / `resource-delete`
som katalograderingen, med explicit `useStandard: true`. Plan, namnbekräftelse och
skrivning har samma scope-, bolags- och rumslås. Dokument, nya bolagspaket och
nya konfigurationshuvuden skrivs i en transaktion. Ingen äldre paketrad,
konfiguration, pin, dealerpost eller mediefil ändras. Återställningsberoenden i
papperskorgen och gamla källpaket utan rumsbindning stoppar åtgärden; de raderas
inte för att göra bytet möjligt. Standardens eget bolag och
grannrum utanför urvalet skyddas. Runtime v38 förhandlas före åtgärden, och
aktuell åtkomst gäller även när låsta spel läser sitt gamla källpaket.

`resource-lifecycle-api.mjs` sparar projekt, nya paket och nya spelkonfigurationer
i samma transaktion. Originalet förblir aktivt i biblioteket för låsta spel;
arkiverade dealerutkast behålls. Ett bord får inte ärva originalets
kalibrering: dess egna tillåtna val och geometri måste redan finnas. Paketens
oförändrade dealer-/mediebank återanvänds. Tidigare paket, spelkonfigurationer,
betalningshistorik och Blobobjekt skrivs aldrig om. Nästa spelfönster hämtar
den nya konfigurationen; en pågående runda behåller sin låsta version och åtkomst
till originalet tills det tas bort. Ta bort (nedan) kräver inte att pågående
eller arkiverade spelfönster släpper materialet.
Levande projektval kopplas loss atomiskt. Frysta konfigurationer och paket
behålls; presentationen använder ett redan tillåtet, tillgängligt val i samma
scen eller ett tomt lager. En reservbordsgrafik behöver egen sparad geometri.
Behörighet, bolagsägare och färska revisions-/plantoken kontrolleras fortfarande.
Ersättning nekar berörda publicerade rouletterum tills deras säkra bytesgräns
har ett eget verifierat kontrakt.
Prov: `apps/admin/test/media/lifecycle/material-trash.test.mjs` och
`test/rooms/shared-room-access.mjs` och `test/blackjack/blackjack-table.mjs`.

Material tas bort med `POST /admin-app/api/layer-assets/delete-check`, som tar exakt
`{id, expectedRevision, pathname, sha256, size}` och visar scenerna som har
materialet och bolagen, publiceringarna och spelborden vars senaste publicering
har det. Apply tar samma tuple och kontrollens `planHash`, som binder även den
konsekvensen och administrationens revision: en ny publicering eller ett ändrat
spelbord efter kontrollen ger `studio_conflict`. Ett
aktivt material tas bort direkt; kopplingarna frikopplas i samma transaktion. Capabilitet **41**, `presentationRetirement:
'scoped-absence-v1'`, krävs före första skrivningen. Leverera alla läsare först.

Apply tar bort valet direkt och skriver en beständig `layerAssetDeletions`-post
med `pending`. Svaret `deleted: true, cleanupPending: true` betyder att
produktvalet är borta men filen ännu väntar. Admin visar detta. Blob är ingen
SQL-transaktion: exakt fysisk delete görs först efter ny behörighets- och
ägarprövning, därefter sätts `deleted`. Tombstonen hindrar återimport och
förfalskad återställning med samma ID, sökväg, hash och storlek.

Admins skal kör `POST /admin-app/api/layer-assets/cleanup` när en Admin-sida öppnas och
sedan varje minut medan något väntar och fliken syns (`CleanupRunner` i
`apps/admin/components/admin/pending-deletions.tsx`). Körningen läser bara det som väntar:
projektets `layerAssetDeletions` och klippens väntande rader (`listPendingMediaDeletions`,
aldrig hela medieregistret); utan något som väntar görs inget mer. Varje körning återprövar
högst två objekt per kö (material och klipp), med roterande urval och aktuell
administratörsbehörighet, och svarar med varje väntande material och, för de
prövade, vad som håller filen (`waitingFor`, `holders`). Material visar listan
**Väntar på att raderas** med orsaken och **Försök igen** (`{id}` prövar just den
filen). Ingen manuell upplåsning behövs. Stängd Admin betyder att fysisk städning
väntar tills en Admin-sida öppnas igen. Före 11 november gjorde inget detta: gamla
Admins bibliotek var de enda som anropade `rescan`, och de raderades 6 november,
så varje Ta bort på aktivt material (som alltid väntar en kvart) blev stående
`pending`. `POST …/videos/rescan` finns kvar för äldre flikar.

Uppladdningsgrants dräneras i 15 minuter innan bytes tas bort. Andra scopes,
mediaalias, bolagsmaterial, runtimekataloger och pågående Forge-/talägare kan
skjuta upp fysisk städning; okänd täckning gör samma sak. Egna frysta
frysta presentationer, utkast och rumspins är historiska bildval och låser varken
produktvalet eller filen, inte heller bolagets aktuella publicerade version (Q7);
kontrollen visar dem som konsekvens. Historik, spelbevis och pengajournaler raderas inte.
Samma scope-/objektlås och tombstones skyddar alla återimporterande skrivare.
Prov: `apps/admin/test/media/lifecycle/layer-asset-deletion.test.mjs`.

### Avveckla en dealer i Admin

Dealerns `delete-check` (avvecklingens och arkiveringens planer) läser det valda dealer-ID:t och aktuell
projektrevision. En ny tom dealer kräver varken administrationsdokument eller
register över aktiva spelfönster. Kontrollstegen gör inga runtime-readiness-
anrop; kapabilitet 41 krävs före apply. Auth, bolagsisolering, CAS och plantoken
gäller även när inga filer finns.

Utan uttrycklig ersättare tas dealern bort från produktvalen och visas inte
längre i pågående eller framtida spel. Spelbord, frysta konfigurationer och paket
skrivs inte om. En uttrycklig ersättare måste redan ingå i samma bolags
publicerade presentation och passa spelet. En annan bolagsdealer lånas aldrig.
Spelregler, insatsgränser, tider, kort och pengar förblir serverägda.

Ta bort på en aktiv dealer frikopplar den först i en transaktion, med ersättare
som ovan eller som dagens arkivering när inget publicerat spelbord visar den,
och tar sedan bort katalogposten och skriver pending på dess filer atomiskt.
I samma transaktion följer det som är dealerns med (`apps/admin/lib/dealers/dealer-remains.mjs`):
dess lobbymedia lämnar biblioteket och får `pending` i `layerAssetDeletions` (referensgrinden
raderar filerna som för annat material), och dess rad i `forge_dealers` töms (sparade scener,
dealermaterial och ankare). Raden blir kvar tom eftersom appens roll saknar DELETE på
`forge_dealers` (`ops/neon-studio/roles/01-grants.sql`); en tom rad pekar inte på något och
listas inte. Kontrollens token binder lobbymedians id och profilens revision. En rad vars
dealer redan saknas visas i Material under Används inte och töms där.
Kontrollen prövar det andra steget innan det första skrivs. Avbryts raderingen
mellan stegen står dealern kvar som katalogpost utan uppspelning, och nästa Ta
bort fortsätter därifrån. En dealer i den gamla papperskorgen tas bort på samma
sätt. Samma automatiska städning (cleanup ovan) raderar filerna;
providerfel återför inte dealern till valen. Andra dealers och främmande
byteägare behålls. Exakt oförändrad aktuell presentation kan följa med senare
rumsarkivering eller `branding` utan att de pensionerade filerna återaktiveras.
Nya eller ändrade referenser måste fortfarande finnas i dagens scoped register.

## Avveckling av produktdata och original

Uttryckligt beställd avveckling kan även omfatta original. Uppdragets aktuella
kandidater och bevaringsidentiteter står i [körplanen](../plans/organisation/KORPLAN-v2.md#data-och-medieavveckling),
inte i en gammal objektlista. Ta bort raderar källmedia bara genom
referensgrinden när inget annat refererar dem, och aldrig historik eller
plånboksjournal.

1. Frys miljö, scope, exakt kandidatlista, konsumenter och revisioner; kontrollera pågående jobb och andra agenters ägarskap. Följ `operator-store.mjs`, publicerade `operator_packages.rooms` och sparade publiceringar som aktiva spelbord eller låsta konfigurationer använder. Administrationsdokumentets gamla rumskopia är inte rumsregistret.
2. Följ dealerposter, `media_records`, registrerade filmprofiler, lager, `shared_table_configs` och deras heads/materialrevisioner. För tal behövs profiler, `moving_speech_bindings`, driftprofiler, bankkarta, journal, budget, reservationer och callbackbindningar. Följ körbara anrop; en textreferens eller ett tomt spelbord räcker inte.
3. Utred API-nycklar, partnerspelare, sessioner och bolagsbindningar före bolagsradering enligt [Partner-API-guiden](../games/partner-api.md#company-binding). Raderingen får inte lämna fungerande nycklar eller felbundna spelare.
4. Förbered verifierbar återställning enligt [ENVIRONMENT-RESTORATION](../operations/ENVIRONMENT-RESTORATION.md): Neon-underlag, aktuella revisioner och exakta Blob-URL:er/hashar. Privata data stannar utanför Git. Följ uppdragets mandat för särskilda databasingrepp och leverera kompatibla kodvägar före avveckling.
5. Ta bort eller koppla om referenser i rätt transaktion/revision. Lös aktiva beroenden hos konsumenten; radera inte kalibrering eller bevis för att kringgå en spärr. Den registerlagrade runtimekatalogen har ingen radvis skrivare i Git. `ops/neon-studio/runtime-media-import.mjs` och dess runner lägger bara till rader från repots mediefiler, med revisions- och planhashkontroll. En plan som skulle ta bort eller ändra en lagrad rad, rotalias eller JSON-text nekas med `studio_runtime_import_rows_would_be_removed` respektive `studio_runtime_import_rows_would_change`. Repots `media/` är inget fullständigt underlag: bara Neon bär till exempel site/runtime-raderna för lobby, webb och roulette, så mot produktionens katalog nekas importen. Att ta bort eller koppla om katalograder kräver ett eget granskat verktyg och mandat. Publicera bara paket/rum vars verkliga kontrakt ändras; gamla K04-testkataloger är ingen produktionsgrind.
6. Prova uppdragets bevarade produktflöden, behörighet och negativa åtkomstfall. Bekräfta att ingen klient eller aktivt jobb längre begär kandidaterna. Radera sedan exakt verifierade Blob-objekt; avvikelse från den frysta revisionen kräver nytt underlag, inte bred prefixradering.

Återgång återställer dokumenterade data- och medierevisioner utan att automatiskt
öppna spelbord eller aktivera tal. Behåll det driftkvitto som ett aktivt releasebeslut
behöver; avslutade körlistor hör till Git-historiken.

## Spegling av ett lager till återställningsmappen

`tools/blob-mirror.mjs` kopierar ett helt Blob-lager till en lokal mapp med ett SHA-256-kvitto per objekt. Lagret läses bara: listningen (samma API som `list()` i `@vercel/blob`, `x-api-version: 12`, alla cursorsidor) och en GET per objekt. Verktyget används för backupen i steg 2.1 i planen Ren produktion och för varje annan hemtagning av ett lager. Kör från huvudcheckouten; målet är återställningsmappen ([lokala mappar](../../START-HERE.md#lokala-mappar)) med en `README.md` som anger ägare, syfte och gallringsvillkor. Exemplen gäller det tidigare produktionslagret `croupier-media-private` (`store_AqwvebTbBHarOjvG`), som speglades i steg 2.1.

1. **Token.** Lagrets token finns i spelmotorns Render-miljö (`croupier-v3`, `srv-dbd6nfon74is73aiblf0`) som `BLOB_READ_WRITE_TOKEN`. Verktyget läser den med Renders REST-API (`GET https://api.render.com/v1/services/<srv-id>/env-vars`, sida för sida, med `RENDER_API_KEY` ur `.env.local`) och skriver den bara till den gitignorerade env-filen, under ett eget namn. Värdet visas aldrig. Svaren 429 och 5xx och ett tappat anrop försöks om upp till fyra gånger med paus (`Retry-After`, annars 2, 4 och 8 sekunder); ett felsvar läses aldrig utan stängs. En token till ett annat lager (`token_other_store`), en env-fil eller dess syskonfil `<fil>.tmp` som Git inte ignorerar (`env_file_not_ignored`; token skrivs först till `.tmp` och byter sedan namn) och ett befintligt namn med annat värde (`token_env_exists`, ersätts bara med `--replace`) nekas. `--replace` byter bara variabelns egen rad och behåller indrag, `export`, tomma rader och CRLF; en ersättning som skulle ändra någon annan variabel nekas (`token_env_replace_unsafe`):
   ```sh
   node tools/blob-mirror.mjs --save-token-from-render srv-dbd6nfon74is73aiblf0 --env-file .env.local --token-env BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE --expect-store store_AqwvebTbBHarOjvG
   ```
   Det egna namnet håller isär det gamla lagret och miljökontrollens `BLOB_READ_WRITE_TOKEN`, som följer main-miljöns aktuella lager.
   Övriga avbrott i det här steget (exit 2): `invalid_arguments`, `render_key_missing` och `render_key_invalid` (`RENDER_API_KEY` i env-filen), `render_transport_failed` (inget svar efter omförsöken), `render_unauthorized`, `render_http_failed`, `render_response_unreadable`, `render_variable_missing`, `render_variable_unreadable` och `token_invalid` (värdet är ingen Blob-token).
2. **Provkörning.** Listar och räknar, skriver inget:
   ```sh
   node tools/blob-mirror.mjs --env-file .env.local --token-env BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE --expect-store store_AqwvebTbBHarOjvG --target <återställningsmappen>/<datum>/ren-produktion/croupier-media-private --dry-run
   ```
   Sista raden är en JSON-sammanfattning med antal objekt, bytes, sidor och avvikelser.
3. **Spegling.** Samma kommando utan `--dry-run`, fyra hämtningar åt gången (`--concurrency 1`–`16`). Mappen får:
   - `objects/<pathname>`: objektens bytes med bevarad sökväg, hashade under nedladdningen. Varje objekt laddas först ned till en temporär fil i `.partial/` bredvid `objects/`, så att det temporära namnet aldrig kan vara ett annat objekts sökväg (lagret kan ha både `x` och `x.part`). Mappen tas bort när den är tom; en kvarlämnad fil där rapporteras som `untracked_file`.
   - `receipt.jsonl`: en rad per objekt med `pathname`, `url`, `size`, `uploadedAt`, `etag`, `sha256` och `path`, sorterad efter körningen.
   - `summary.json`: listade objekt och bytes, sidor, speglade objekt (hämtade, oförändrade och mappmarkörer), en ny listning efter kopieringen, kvittots SHA-256, `deviations` och `ok`.
   - `mirror.json`: vilket lager mappen speglar.

   Körningen kan återupptas. Ett objekt hämtas inte igen när kvittot redan har samma url, storlek och `uploadedAt` och den lokala filen har samma storlek och hash. Målet måste vara tomt eller en tidigare spegling av samma lager, får inte ligga i en Git-checkout och måste ha plats. Token skickas bara till lagrets egna värdar (`<lager>.private|public.blob.vercel-storage.com`), objekten hämtas okomprimerade (`accept-encoding: identity`) och omdirigeringar följs inte. Ett tappat anrop, 429 och 5xx försöks om upp till fyra gånger; ett lokalt skrivfel försöks inte om.

   Avbrott (exit 2; lagret ändras aldrig):
   - Argument och token: `invalid_arguments`, `env_file_unreadable`, `token_missing`, `token_invalid` (inte en läs-/skrivtoken för Blob), `token_other_store`.
   - Målet: `target_inside_checkout`, `target_unreadable`, `target_not_empty` (inte tomt och ingen spegling), `target_other_store`, `disk_space` (för lite ledigt utrymme för det som ska hämtas plus 256 MB), `receipt_would_shrink` (se nedan).
   - Listningen: `blob_unauthorized` (401/403, också vid en hämtning), `listing_http_failed` (annan status efter omförsöken; 0 betyder inget svar), `listing_too_many_pages` (fler än 1000 sidor), `listing_cursor_repeated`, `listing_incomplete` (`hasMore` utan cursor), `listing_duplicate_pathname`, `listing_unreadable`.
   - Skrivning: `receipt_write_failed` (kvittoraden kunde inte läggas till). Ett oväntat fel skrivs som `unexpected_error`.

   Avvikelser (exit 1, `ok: false`): `unsafe_pathname` (traversal eller ett namn Windows inte kan lagra), `pathname_case_collision`, `pathname_conflict` (en fil där ett annat objekt behöver en mapp), `folder_marker_with_bytes`, `unexpected_host`, `download_size_mismatch`, `download_failed` (felstatus eller avbruten överföring efter omförsöken), `object_vanished`, `write_failed` (lokalt filfel för ett objekt, till exempel full disk, nekad åtkomst eller för lång sökväg; resten kopieras), `store_changed` (lagret ändrades under kopieringen) och `untracked_file`. Exit 0 betyder att varje listat objekt finns med kvitto och att den andra listningen är lika. Kvittot har sökvägar och URL:er men ingen token.

   **En färdig backup kontrolleras bara med `--verify`.** En ny spegling mot samma mapp skriver om `receipt.jsonl` och `summary.json` efter den nya listningen. Har lagret sedan dess tappat objekt som kvittot har, skulle deras rader försvinna ur backupen; körningen (även `--dry-run`) nekas då med `receipt_would_shrink` innan något hämtas eller skrivs, med antalet och de första sökvägarna. Spegla ett ändrat lager till en ny mapp.
4. **Verifiera.** Läser bara lokalt: hashar om varje fil i kvittot och rapporterar ändrade (`changed`), saknade (`missing`) och okända filer (`untracked_file`), ett ändrat kvitto (`receipt_changed`), ett kvitto med annat antal rader än sammanfattningen (`receipt_count`) och en osäker sökväg i kvittot (`unsafe_pathname`). Exit 0 kräver dessutom `ok: true` i sammanfattningen. En mapp utan läsbar `mirror.json` och `summary.json` (`mirror_unreadable`) eller med en trasig kvittorad (`receipt_unreadable`) ger exit 2:
   ```sh
   node tools/blob-mirror.mjs --verify --target <återställningsmappen>/<datum>/ren-produktion/croupier-media-private
   ```

**Neon-snapshot av databasen.** Steg 2.1 tar också en manuell snapshot av produktionsgrenen (`croupier-production`, `wandering-hill-60561912`, grenen `br-flat-fog-b161a6r8`). Den omfattar grenens alla databaser, också `croupier_game`, och raderar inget. Snapshoten tas i Neon-konsolen (Backup & restore), med Neon MCP `create_snapshot` eller med API:t: `POST https://console.neon.tech/api/v2/projects/wandering-hill-60561912/branches/br-flat-fog-b161a6r8/snapshot?name=<namn>` med `Authorization: Bearer` och `NEON_API_KEY`, utan body. Svaret har `snapshot.id` och `operations`; vänta tills varje operation står som `finished` (`GET /api/v2/projects/<projekt>/operations/<id>`). Listan står under `GET /api/v2/projects/<projekt>/snapshots`. Manuella snapshots går bara att ta på rotgrenar. Gratisplanen tillåter en, betalplanerna hundra. `NEON_API_KEY` finns i dag inte i `.env.local`. Skriv snapshotens id, namn och tid i återställningsmappens README. Vill man jämföra innehållet senare tas en innehållshash per tabell med `node tools/db-snapshot.mjs --url-file <fil> --out <återställningsmappen>/<datum>/ren-produktion/croupier_game-s0.json` ([återställningsguiden](../operations/ENVIRONMENT-RESTORATION.md#neon-backup-och-restore)).

## Rörligt tal och talworkern

Flödet är OpenClaw-beslut → registrerad röst (TTS) → exakt PCM → vald och verifierad bildrutebank → läppsynk i dealerlagret. Workern väljer aldrig repliker, kort eller filmer, och förinspelade repliker spelar sin egen video och sitt eget ljud.

- Workern ligger i `services/moving-gpu-worker/` (versionslåst motor, modellhashar, bank- och sessionsvalidering). `moving-gpu-build.yml` bygger och provar imagen utan nät och GPU; `moving-gpu-publish.yml` publicerar.
- `services/game/speech/moving/moving-speech-transport.mjs` kräver en GHCR-image med SHA-256-digest och workerintyg för release, dealer, bank, session och accepterat RunPod-jobb innan första PCM skickas.
- Varje session binds till exakta bankoriginal, profilrevision, publicerat paket och eget jobb (Studio-migrering 013), med beständig budget.
- Senast dokumenterade talstatus är av; uppdraget är pausat (`CROUPIER_MOVING_SPEECH_ENABLED`, se [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md#driftväljarens-api)). Betalda prov följer uppdragets uttryckliga budget, och bara Jakob godkänner läppsynk.
- Bildruteplanen räknar hela ljudsamplingar: `floor((pcmBytes / 2 + 18000) / 1000)` rutor vid 24 fps, med 220 ms inledande och 530 ms avslutande tystnad. Vila använder alltid källruta 0.

## Var koden finns

| Del | Filer |
| --- | --- |
| Import och klassning | `apps/admin/lib/dealers/dealer-import-*.mjs`, `packages/presentation/contracts/video-intake.mjs`, `packages/presentation/contracts/schemas/video.schema.json` |
| Pose och utdelning | `packages/presentation/runtime/filmed-deal-sequence.mjs`, `services/game/presentation/filmed-deal-selection.mjs` |
| Register och radering | `packages/studio-registry/server/repository.mjs`, `apps/admin/lib/studio-media-deletion.mjs`, `apps/admin/lib/dealers/dealer-deletion.mjs`, `apps/admin/lib/dealers/dealer-lifecycle.mjs`, `apps/admin/lib/permanent-deletion-api.mjs` |
| Talrepliker | `packages/presentation/server/speech-reply-repository.mjs` |
| Import av färdigt runtimeindex | `ops/neon-studio/runtime-media-import-run.mjs` och `runtime-media-import.mjs`: verifierar färdigt index och scoped katalogrevision före Neon-import och lägger bara till rader; en plan som skulle ta bort eller ändra en lagrad rad nekas. Ingen Blob-uppladdning. Den avslutade massuppladdningens exporter är pensionerad; privata migrationskvitton behålls som bevis. |
| Rörligt tal | `services/moving-gpu-worker/`, `services/game/speech/moving/moving-speech-*.mjs`, `services/game/speech/generated/generated-speech-stream.mjs` |
| Spegling av ett lager | `tools/blob-mirror.mjs`: hela lagret till en lokal mapp med SHA-256-kvitto, återupptagbart, med `--verify` ([spegling](#spegling-av-ett-lager-till-återställningsmappen)) |

Radera inte tester för aktiva kontrakt för att deras namn innehåller Astrid eller Kevin. Medieoriginal, kalibrering och privata checkpoints är aldrig genererbara byggrester.
## Beständiga spärrar för katalogobjekt

Katalogens v1-kontrakt kan bära den valfria serverägda listan `runtimeObjectRetirements` för exakt identifierade `source`-, `runtime`- och `staging`-objekt. Tom lista utelämnas och ändrar inte äldre revisioner. `pending` och `deleted` blockerar samma exakta id, pathname, logiska sökvägar och alias i alla databasens scopes; tombstones räknas inte som aktiva mediareferenser.

Ordinarie katalogimport tar bara de fyra aktiva källdokumenten, bevarar målets spärrar och binder den effektiva revisionen i granskad CAS-plan. Register-, dokument-, paket- och utkastskrivning tar scope → gemensamt writerlås → sorterade objektlås och kontrollerar spärren även vid identisk import/replay. Komprimerad presentation/livscykel och legacy-JSON avkodas före kontrollen.

[Engångsrunnern](../../ops/neon-studio/runtime-object-retirement.mjs) har separata `planRuntimeObjectRetirement`, `markRuntimeObjectsPending` och `resumeRuntimeObjectRetirement`. Inläsning av modulen gör ingen I/O. Anroparen tillför pool, scope, validerad katalogförbild, exakt objektlista och store-id; inga produktidentiteter eller credentials finns i verktyget. Planen binder förbildens objekt/alias, aktuell katalogrevision och databasidentitet. Varje konsumentklass läses i en konsekvent `REPEATABLE READ READ ONLY`-snapshot utan scope-/writerlås, över alla scopes: kataloger, aktuella dokument, fullständigt avkodade paket och livscykler, utkast, rumskonfigurationer, material, registrerade medier samt relevanta Forge-/talägare. Bara aktuella paket/utkast och deras aktivt refererade äldre paket räknas: följ `sourcePackageRevision`, arkiverade spelbords återställningskällor, paketens bundna configversioner, aktuella rumshuvuden och motorns låsta configversioner. Orefererad paket-/utkast-/confighistorik är proveniens, inte aktiv konsument. Saknade aktivt refererade källor, otillgängliga relationer, gränsöverskridande inventering eller oavslutad talgenerering stoppar.

Före skrivning eller providersteg tas samma migration → scope → writer → sorterade objekt → speech-lås som tidigare. Ett kompakt SHA-256-bevis kontrollerar i ett SQL-anrop att samtliga granskade källors tupleversioner (`tableoid`, `ctid`, `xmin`), ledger och relations-/kolumnidentiteter är oförändrade. Även andra scopes och radering/återläggning upptäcks. Motorns rumsrad jämförs på just rum/configversion: vanliga handuppdateringar ändrar inte konsumentmängden. Vid drift släpps transaktionslåsen och hela inspektionen tas om på en ny snapshot, högst tre försök; fortsatt drift stoppar. Inga provideranrop återförsöks av denna mekanism. Full JSON-/paketavkodning sker utanför scopelåset; CAS och audit committar fortfarande tillsammans under låsen. Detta ändrar inga timeouter och bevisar inte en viss svarstid i produktion.

Valfria migrering 021 får saknas endast när både ledgerposten och samtliga tre materialtabeller saknas i samma transaktionssnapshot. Då är materialantalet noll. Partiellt schema, ledger/tabell-mismatch, okänd närvaro eller SQL-fel stoppar täckningsbeviset; installerat schema kontrolleras fortsatt av readiness.

En kvarvarande GPU-session kan räknas som en **bunden referensmängd**, utan påstående om providerterminalitet eller avslut, endast med fullständigt verifierade indata. Anroparen anger `boundSpeechBanks: [{environment, sessionId, manifest}]` med exakt privat Blob-tuple och en `readSpeechBankObject(object, {signal})` som återger `Uint8Array`. Före transaktionen kontrollerar verktyget manifestets och dess kvittos faktiska SHA-256/storlek (högst 128 KiB per JSON-objekt), kanoniskt source set, bankidentiteter och det granskade workerkontraktets release. Arkivet hämtas inte. Under samma konsumenttransaktion verifieras exakt hela mängden öppna sessioner, deras begäran, bundna projektrevision/profil och samtliga registrerade mediereferenser; extra eller saknade referenser nekas. Planens `speech` binder denna snapshot och det kontrollerade bankunderlaget i `planHash`. Pending, även replay, och resume före provideranrop samt deleted-markering återkontrollerar samma underlag med den olåsta inspektionen och korta låsta versionskontrollen ovan, inklusive miljösorterade `croupier:speech:<environment>`-lås. Ändrad holder/fence/endpoint/state eller någon tillagd/saknad session kräver ny bedömning. Okända workerreleaser/sessioner, levande leases, oavslutade fullfile-begäran och kandidatöverlapp stoppar fortsatt. Detta ersätter inte cutover/drain-grinden eller gör ett rekonstruerat gammalt kvitto till färskt inputbevis.

För en redan pending-markerad batch gör `replanPendingRuntimeObjectRetirement({expectedPlan: tidigarePlan, ...})` en uttrycklig ny bedömning. Exakt hela den ursprungliga batchen måste ha samma objektidentiteter och aktuella `planHash`, med minst en `pending`-post; redan `deleted` poster ingår fortsatt. Saknade poster, delmängder, annat objekt och en helt färdig batch nekas. Tombstones ligger kvar oförändrade medan alla konsumenter och färska bankbytes kontrolleras; versionsbeviset valideras under samma lås. Resultatet är endast ett planförslag med nytt `planHash`, `previousPlanHash` och aktuell katalogrevision. Anropa därefter `markRuntimeObjectsPending({expectedPlan: nyPlan, ...})`: `assertCutover` får `stage: 'replan'` och måste godkänna just det nya hashet. En ny full kontroll följs av atomisk CAS och audit som byter hela batchens aktuella `planHash`. Redan deleted-posters ursprungliga raderingstoken bevaras i `deletedPlanHash` vid första ombindning; det fältet, objektidentiteten, actor, requestedAt och deletedAt ändras aldrig vid följande ombindningar. Ny drift mellan förslag och CAS kräver ytterligare ombedömning från den senast committade planen; gamla tokens nekas. Först efter committed ombindning kan `resumeRuntimeObjectRetirement` använda den nya planen. Providerfrånvaro verifieras även för redan deleted-poster; återkomna objekt stoppas utan ny radering.

Ombedömning, ombindning och hela providerfasen använder samma pathname-bundna operationslås i sorterad ordning, före migration → Studio scope/writer → objekt → miljösorterade speech-lås. Operationslåsen är PostgreSQL sessionslås på en dedikerad, backendbunden direktanslutning; transaktionspoolning/PgBouncer stöds inte av runnerns poolport. Korta konsument-/CAS-transaktioner återanvänder samma klient, också med poolstorlek ett. Under provider-I/O hålls inga writer-/speech-lås eller öppna databastransaktioner. Medan backendanslutningen lever väntar en konkurrerande ombindning eller resume på operationslåsen. De släpps vid success, abort och fel; en anslutning med osäkert låsläge kasseras. Före låsanskaffning installeras vakter för klientens `error` och `end`. De kasserar anslutningen och avbryter den länkade signal som används av cutover, transaktioner och provider. Även en provider som ignorerar signalen och senare återger `head` följs då inte av `delete`. Signal- och klientlyssnare tas bort även vid fel; cleanup ersätter inte ursprungsfelet.

Operationslåsen hämtas i ett parametriserat SQL-anrop och släpps i ett andra, i omvänd ordning. Arrayens ordning bevarar JavaScript-sorteringen oberoende av databasens kollation. Befintlig `statement_timeout` gäller nu hela låsbatchen; `lock_timeout` gäller fortfarande varje väntat lås. Ett partiellt eller osäkert förvärv kasserar backendanslutningen. Upplåsning kräver exakt ett `true` per objekt, annars kasseras anslutningen. Objektens konsumentkontroller, CAS och providersteg är oförändrade.

**Blockerande anslutningsgrind:** anroparen måste verifiera att `pool.connect()` äger samma PostgreSQL-backend fram till `release()` och exponerar dess `error`/`end` via `on`/`removeListener`. Wrappers måste vidarebefordra dessa event och `release(discard)`; utan eventport nekar runnern. Samma JavaScript-klient eller databasnamn räcker inte. Ingen produkt-/CLI-pool är kopplad till retirement-runnern. Studios och katalogimportens vanliga poolskapare skickar däremot `CROUPIER_GAME_DATABASE_URL` oförändrad till `@neondatabase/serverless`; deras URL-kontroller accepterar även Neon `-pooler`. Dessa pooler är därför inte bevisat lämpliga för operationslåsen. Körningen är blockerad tills en separat, verifierad backendbunden direktanslutning finns; välj inte en pooled URL och ta inte bort `-pooler` automatiskt som ersättning för mål-/anslutningsverifiering.

**Blockerande recoverygrind efter osäkert provideranrop:** PostgreSQL släpper sessionslåsen när backendanslutningen försvinner. Ett redan skickat `delete` kan ändå fortsätta hos providern. En abortsignal, avslutad eller avvisad klientpromise, nytt databaslås eller en enstaka frånvarokontroll bevisar inte providerterminalitet. Anroparen måste behålla spärren mot ombindning och återupptagning tills samtliga tidigare runneranrop och skickade provideråtgärder är verifierat terminala/dränerade. Den betrodda `assertCutover`-adaptern måste neka medan detta är osäkert, även från andra processer och efter omstart; utan sådant recoverybevis får runnern inte köras. Kontroll sker innanför operationslåset före pending/rebind, resume och varje provider-/complete-steg. Förlust före complete lämnar pending; först efter verifierat drain får ny plan bindas eller frånvaro kontrolleras igen. Sessionslåset och signalen ger inte global exactly-once eller full serialisering över nätpartitioner.

Äldre deleted-poster utan `deletedPlanHash` är fortsatt giltiga och deras `planHash` är det ursprungliga raderingsbeviset. Pending-poster får inte innehålla fältet. Eftersom äldre läsare har en exakt nyckellista måste tolerant läsarkod först driftsättas, readiness för alla aktiva läsare verifieras och äldre läsare stängas ute innan den första ombindning som skriver det nya fältet får köras. Denna kodleverans ger inget mandat till livewrites eller providerdelete; separat versionscutover, färskt drainkvitto och explicit raderingsmandat krävs fortsatt.

**Driftgrind före första pending och varje återupptagning:** en betrodd, explicit `assertCutover({plan,stage,signal})` måste verifiera ett granskat kvitto och återge dess `receiptHash`, `planHash`, `storeId` och exakta `target`. Kvittot måste belägga kompatibla betjänande Render-/Vercelversioner, verklig dränering av gamla processer/fångade anrop, stoppade gamla exporter och inga andra skrivande databaser mot samma Blobstore. `READY`, ny katalog och godtycklig väntan bevisar inte detta. Adaptern måste neka ett utgånget eller återkallat kvitto vid varje anrop. Verktyget skapar inte detta driftbevis och har ingen permanent databasfråga per videorequest.

Providerporten injiceras separat: `verifyStore()` verifierar aktuellt store-id; `head(object)` returnerar exakt SHA-/storleks-/typverifierad providertuple eller `null` för direkt verifierad frånvaro; `delete(object)` raderar endast den exakta tuplen. En vanlig HEAD utan hashbevis räcker inte: adaptern behöver vid behov hämta och hasha bytes. Ingen port får använda eller radera lokal cache. Före provideranrop återläses committed pending med samma plan/identitet. Direkt frånvarokontroll följs av CAS till deleted; avbrott före complete lämnar pending och retry verifierar frånvaro igen. Redan materialiserade svar får nå EOF. Lokal cache och klientbytes återkallas inte. Äldre kod som inte förstår spärrfältet är ingen kompatibel rollback; import får aldrig tömma spärrlistan.
