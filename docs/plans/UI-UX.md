# UI/UX: kvarvarande fynd, målbild och PR-ordning

Status: plan, 3 november 2026; krympt 4 november mot `main` 2b1d100ec, efter att #924, #926, #927 och #930 mergats. Ägare: UI/UX-uppdraget (Claude), med `/admin` som eget fokus. Jakob bedömer utseende själv; ingen rad här påstår visuell acceptans. Reglerna R1–R10 och G1–G9, tokens och UI-kontrollen står bara i [designguiden](../design/README.md); planen hänvisar dit och kopierar dem inte. Orden följer [ordlistan](../TERMINOLOGI.md). Planen bär bara det som inte är gjort: begreppen, kvarvarande fynd, målbilden för PR 3, 4a och 8, PR-ordningen, frågorna och gränserna. Den raderas när PR 2–8 är mergade och reglerna står i guiden; leveranserna finns i PR:erna. Underlag: Johns designpaket (beslutsmatris 2026-10-07, N2-skissen), Jakobs Admin-målbild 2026-10-28 (inspiration, inte sten) och testgranskningen 2026-11-03 (privat underlag i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/testgranskning-1103/TESTGRANSKNING.md`).

## 1. Begrepp: Miljö, Material och versioner

**Miljö** är en versionerad, uppmätt uppsättning dealerversion + bakgrund + bord + stol + geometri (V3). **Material** är ett bibliotek där all uppladdning har V3-manifest eller serverns mätning. En parning är alltid dealerversion + bakgrund + bord + stol + geometri; en ändrad del ger en ny miljöversion, aldrig en ändrad gammal.

Fem versionsbegrepp finns: Dealer Studio-versionens `sequence`, materialets `assetVersion`, bolagets tilldelning (`packageRevision`), spelbordets publicering (journalen) och projektutkastets `revision`. De visas på tre ställen och ingen annanstans: Dealer › Miljö (dealerns versioner och deras material), Bolag › Versioner (vad varje publicerad tilldelning bar) och Spelbord › Historik (vad spelaren fick, med V3-kontrollens chip Uppmätt/Avvikelse/Ej verifierad per del).

## 2. Kvarvarande fynd

Läst på `main` 2b1d100ec. F3–F9 och F19 (dubblerad utseendeeditor, Publicera på sex ställen, två primära knappar i samma vy, tre menygrupper, dealernavets steg, gamla ord, klippkartans låda, Hjälpens egen tabell) rättas i #921 (PR 2, öppen). F12, F14, F15 och F16 är rättade i #924, #926 och #930; de tekniska ID:na i F18 står i Tekniska detaljer. Kvar:

| # | Fynd | Var | Rättas i |
| --- | --- | --- | --- |
| F1 | Två ställen bygger en scen: Dealer Studios V3-versioner (bakgrund, bord, stol) och Miljöer › Lager och placering (V2-lane). Kartans Sceneditor-panel tas bort i #921. | `dealer-studio-v3.tsx`, `environment-editor.tsx` | PR 3 |
| F2 | Två materialbibliotek: `layerAssets` (V2, roller background/table/illustration/background-audio) och `studioMaterials` (V3 med manifest, bara i Dealer Studio), med två uppladdningsvägar (`/api/layer-assets/upload`, `StudioMaterialIntake`). | `registered-material-library.tsx`, `studio-material-intake.tsx` | PR 3; serverflytten är Kevin-agentens (Q5) |
| F10 | Importassistenten (`?tool=import`), Lägg till klipp-panelen och drag-and-drop på kartan är tre ingångar för samma sak. | `clip-intake-panel.tsx`, `dealer-import-assistant.tsx` | Kevin-agenten, samordnas |
| F11 | Papperskorg på fyra sätt: dealers (lista på Dealers-sidan), material (filtret Arkiverat), bolag och spelbord (fliken Papperskorg), miljöer (ingen papperskorg, bara permanent radering). | `dealer-directory.tsx`, `scenes-page.tsx`, `companies-page.tsx` | PR 8 (3.3) |
| F13 | Fem komponentuppsättningar: Admins kit, partnerns `views/ui.tsx`, lobbyns och webbens `components/ui`, spelets råa CSS. #927 gav lobby och webb tokens och ljust läge men inget gemensamt kit i `packages/ui`; `lucide-react` är 0.544.0 i Studio och 0.454.0 i webben, Radix-paketen har olika versioner. | `packages/ui/`, respektive `package.json` | ingen PR planerad; nya beroenden kräver Jakobs ja |
| F17 | Mobilgeometrin indexeras per synlig plats, inte per box, så markörer och manuella kort glider från landningarna i alla 3-fönster utom 3–5. | `packages/presentation/runtime/game-overlay-layout.mjs` | dealerflödesagenten (G5) |
| F20 | "kommer senare" står kvar i Översiktens spelarkonton och i två förhandsvisningar ("Mobilvyn kommer senare"). | `admin-home.tsx`, `companies-page.tsx`, `dealer-hub.tsx` | PR 3 |
| F21 | Lobbykatalogen bär ingen Lobbybild eller Lobbyvideo per dealer, så dealerkortet visar platshållaren (#930) för alla utom de inbakade porträtten (G9). | `packages/operators/server/public-rooms.mjs` | dealerflödesagenten |

## 3. Målbild för det ogjorda

### 3.1 Miljö och Material (PR 3)

**Material** (`/admin/material`, egen sida i #921): filtren utökas till Bakgrund · Bordsgrafik · Stol · Lobbybild · Bakgrundsljud · Arkiverat. "Lägg till material" tar alltid V3:s krav (mått, bytes, manifest eller serverns mätning) och visar status per fil: Uppmätt (V3), Äldre (V2, utan manifest) och, tills PR 8, I papperskorgen. Skapa med AI är en knapp i samma sidhuvud, aldrig primär bredvid Lägg till. Varje kort visar var filen används (miljöer, spelbord, bolag). Q5 är beslutad: `layerAssets` flyttar in i V3-biblioteket på servern (Kevin-agenten) och UI:t byggs mot V3. Tills flytten är gjord listar sidan båda lagren med ursprungschip; uppladdning går till V3 när en dealer är vald och till `layerAssets` annars, med texten varför.

**Miljöer** (`/admin/scenes`): listan visar V3-miljöer per dealer först och V2-miljöerna (`project.lanes`) i ett eget avsnitt "Äldre miljöer" tills inget spelbord använder dem (Q4). En editor, "Lager och placering": `StudioCompositionPanel`/`CompositionPlacementEditor` behålls som renderare men öppnas från V3-versionen och fylls med dess uppmätta värden (manifestens `binding.transform`, kortspår ur filmad profil); handflyttning markeras som avsteg. Geometrin rörs inte (G5).

**Versioner och Historik**: #921 öppnar Bolag › Versioner med tilldelningen och journalens publiceringar. PR 3 lägger till parningen ur avsnitt 1: vad varje tilldelning bar (miljö, dealerversion, material, spelinställningar, vem och när) och, på spelbordets Historik, samma parning med V3-kontrollens chip. PAOW-verktyget flyttar till Felsökning under Versioner tills ersättaren bevisligen bevarar övriga medier. Ärliga tomlägen ersätter F20.

### 3.2 AI-knappar (PR 4a)

I dag har bakgrund och bordsgrafik Skapa med AI (OpenAI Responses `gpt-6.1-sol` som anropar bildverktyget med `gpt-image-2.5-sunburst`, `CROUPIER_AI_IMAGE_ENABLED=1`, dygnsgräns 12, ca 0,21 USD per bild). Serverdelen för resten ligger i #931 (PR 4b, öppen): renderare per roll i env, stolen med V3-manifest i generate-svaret och bakgrundsloopen (`start` → `collect`) till `motion-clip`. PR 4a bygger knapparna ovanpå:

- **Skapa med AI för stol** i Material och Dealer › Miljö; bytes och manifest laddas upp via det befintliga intaget (`POST /studio/api/forge/<dealer>/studio/materials`, roll `chair`). Ca 0,2 USD per prov.
- **Skapa bakgrundsloop** under Bakgrundsupplevelse: 5 s sömlöst klipp från vald bakgrund med Runway `gen4.5` image_to_video (12 credits/s, 0,60 USD per prov); svaret fyller effektens `clip`.
- Modell och pris syns i dialogen innan jobbet beställs; ingen generering utan Jakobs ja. Högst ett prov per modell under 1 USD. Veo och Kling bara som förslag (Q8).
- Egen biljettnyckel för bakgrundsloopens biljetter; #931 härleder den ur `RUNWAY_API_KEY`, godtagbart medan funktionen är av som standard.

Priser verifieras mot OpenAI:s pris- och modellsidor och `docs.dev.runwayml.com/guides/pricing/` före byte. Forge-prislistan ligger i `apps/studio/lib/dealers/` (utanför UI/UX, avsnitt 7) och lämnas till Kevin-agenten; underlaget står i #931:s PR-text under "Till Kevin-agenten: Forge-prislista".

### 3.3 Raderingsmodell (PR 8; gäller först när Jakob bekräftat Q7)

Exekutorns förval, inte beslut. Till dess står papperskorgen och de styrande texterna gäller som de är. Ett mönster för dealer, material, miljö, bolag, spelbord och klipp: **Ta bort** i objektets åtgärdsmeny → serverns `delete-check` visar konsekvensen (vilka spelbord, bolag, versioner) → `delete` → toast med **Ångra** i 24 h och en lista "Nyligen borttaget" längst ned på objektets hubbsida.

- **Spärrar.** `delete-check` behåller dagens serverspärrar: aktiva referenser, publicerade paket, andra ägares poster och aktiva uppladdningar, lästa av `inspectMediaDeletion` i `packages/studio-registry/server/repository.mjs` (anropad från `apps/studio/lib/studio-media-deletion.mjs`). Spärr B läggs till: pågående runda eller reservation och spelare med saldo stoppar borttagningen.
- **Historik raderas aldrig.** Ledger, journal och publiceringshistorik består; publicerade versioner och frysta paket ändras inte. ID:n återanvänds aldrig.
- **Inom fönstret** ändras bara registerstatus, aldrig mediebytes, och aktiva beroenden frikopplas atomiskt som i dag.
- **Efter fönstret** lämnar posten "Nyligen borttaget" och ligger kvar arkiverad med identitet och historik. Orefererat material (bakgrund, bordsgrafik, lobbybild, bakgrundsljud) går **automatiskt** vidare till kedjan `pending → radera Blob → deleted` med samma förnyade kontroller. Dealerklipp, tal och original raderas permanent bara som uttryckligt eget val.
- **Ångra** återställer posten men återöppnar inga spelbord och aktiverar inget tal: ett ångrat spelbord kommer tillbaka pausat, en ångrad dealer som utkast.
- Dealerns **Avveckla** (ersättare för berörda spelbord) förblir ett eget flöde eftersom det byter innehåll.

Det automatiska steget efter fönstret håller sig inte inom dagens regler; det **ändrar** dem, och därför gäller modellen först efter Jakobs ja till Q7. Dessa passager ändras i PR 8:

| Dokument och avsnitt | Regel i dag | Med modellen |
| --- | --- | --- |
| [AGENTS.md](../../AGENTS.md#data-media-och-avveckling), Data, media och avveckling: punkten "Ordinarie papperskorg/livscykel får inte radera historik eller källmedia som bieffekt" | ingen livscykel raderar källmedia | orefererat material raderas när ångra-fönstret löpt ut; historik, dealerklipp, tal och original som i dag. Punkten "Bevara godkända media, exakta identiteter och publiceringshistorik" är oförändrad: material i en publicerad version är refererat |
| [BLOB-NEON](../storage/BLOB-NEON.md#radering), Radering: inledningen ("Permanent radering är det sista steget för exakt valda, registrerade medier") och stycket "Materialpapperskorgen erbjuder **Radera permanent**" | permanent radering bara för exakt valda medier, som uttryckligt sista steg | även för orefererat material vars fönster löpt ut; spärrarna och kedjan `pending → Blob → deleted` oförändrade |
| [ENVIRONMENT-RESTORATION](../operations/ENVIRONMENT-RESTORATION.md#blob-och-media), Blob och media: "Original raderas inte som bieffekt av import eller papperskorg" | permanent radering sker sist, efter att originalbytes bevarats | material efter fönstret undantas uttryckligen, eller bevaras först där |

Ordet Papperskorg ersätts av Ångra och Nyligen borttaget i dessa passager (interna namn som `dealerTrash`, `layerAssetTrash` och `material-trash*` byts inte):

- `apps/studio/docs/README.md` (användarguiden): Menyn (raden Bolag och spelbord); Dealers (stycket om Papperskorg, Avveckla och radering i papperskorgen); Miljöer och material › Miljöer (Radera miljön, "miljöer har ingen papperskorg"); › Material (Flytta till papperskorgen, originalfilen i papperskorgen); Bolag och spelbord (fliken Papperskorg); › Ett bolag (bolagets papperskorg, Flytta bolaget till papperskorgen); Ta bort och återställa (Klipp, Dealers, Bolag, Spelbord, Material, Miljöer).
- `docs/storage/BLOB-NEON.md`: Lagringsgränsen ("materialpapperskorgen" bland publicerarna som bevarar); Radering (scenmallens Ersätt med standard: "Återställningsberoenden i papperskorgen"; "Materialpapperskorgen erbjuder Radera permanent"); Avveckla en dealer i Admin ("Permanent dealerradering tar bort identiteten ur papperskorgen").
- `docs/TERMINOLOGI.md`, Interna begrepp: raderna Papperskorg och Pensionera / avveckla, och stycket om pausat bolag ("det ligger inte i papperskorgen").
- Runtimekontraktet `docs/media/PRESENTATION-RUNTIME.md`: Medieidentitet (`deletion`, "papperskorg, bara för arkiverade poster"); Runtimekapabilitet (v42, "i papperskorgen"); Livscykel ("Dealer- och materialpapperskorgen kopplar loss levande val atomiskt").

## 4. Kontrollen

`tools/check-ui-rules.mjs [--json]` (från #927) varnar med `fil:rad` och fäller aldrig. Den läser R1 (primära knappar per komponent, flikgren och dialog), R2 (h-10 eller minst 40 px i `kit.tsx`, `tabs.tsx`, `partner-portal.css` och portalradens nivåväxlare i `studio.css`), R3 ("kommer snart", "kommer senare", "inte ansluten ännu" utanför kommentarer), R4 (fler än fem grupper eller en tom grupp i `adminNavigationGroups`), G1 (den riktiga `seatWindow` körd med syntetiska ögonblicksbilder) och G6 (villkor på `leaving` i raderna i `available()` som sätter `act` och `insurance`). Övriga regler läses inte. R7 läses av `tools/check-terminology.mjs` i #918 (öppen); registreringen i `tools/kretslopp-policy.json` gör orkestratorn. Detaljer i [guidens avsnitt Kontrollen](../design/README.md#kontrollen).

## 5. PR-ordning

| PR | Vad | Vem | Prov | GitHub-PR och läge 4 november |
| --- | --- | --- | --- | --- |
| 1 | Detta dokument, raden i `docs/README.md` och G5 i designguiden | UI/UX | dokumentkontroll | #914, öppen |
| 2 | Admin: fem grupper, Material och Konton som egna sidor med redirects, dealernavets flikar och steg, Spelets utseende bort och spelbordets flik Materialval, Bolag › Versioner, en primär per vy, Publicera samlat, kartans Sceneditor bort, gamla ord bort, Hjälp läser menyn (F3–F9, F19) | UI/UX | `apps/studio/test/admin/*`, `client/admin/lib/*.test.mjs`, `test/navigation`, browserprov i CI | #921, öppen |
| 3 | Miljö och Material med V3 först och V2 som Äldre, en editoringång, parning i Bolag › Versioner och Spelbord › Historik, ärliga tomlägen (3.1, F1, F2, F20); datamodellsteg enligt Q4/Q5 med Kevin-agenten | UI/UX | scenes-/companies-prov, `test/presentation/layout/*` oförändrade | inte påbörjad |
| 4a | AI-knappar (3.2): stol i Material och Miljö, Skapa bakgrundsloop, modell och pris före beställning; egen biljettnyckel för bakgrundsloopens biljetter (#931 härleder den ur `RUNWAY_API_KEY`, godtagbart medan funktionen är av som standard) | UI/UX | dialog- och sidprov | inte påbörjad; bygger på #931 |
| 4b | AI på servern: renderare per roll i env, stol med V3-manifest, image-to-video → `motion-clip` via Runway; högst ett prov per modell under 1 USD. Forge-prislistan lämnas till Kevin-agenten | UI/UX | `ai-background-api`-prov, env-register | #931, öppen |
| 5 | Partnerportalen enligt N2 | underagent A | `apps/studio/test/operators/partner-*`, access-prov | #926, mergad 2026-11-04 |
| 6a | Spelets överlägg, lobbyns dealerkort, startsidan (G6–G9 klientdel, F14, F16) | underagent B | `apps/web/test`, `test/rooms/shared-room-*`, browserprov | #930, mergad 2026-11-04 |
| 6b | `coordinator.mjs`: en lämnande spelares hand står direkt (G6) | underagent B | `test/blackjack/*` | #924, mergad 2026-11-04 |
| 7 | Tokens i lobby och webb, ljust läge, 40 px i Admins kit, `check-ui-rules.mjs`, designguiden | underagent C | `test/presentation/theme/ui-tokens.mjs`, `test/delivery/check-ui-rules.mjs` | #927, mergad 2026-11-04 |
| 8 | Raderingsmodellen (3.3); serverdelar med Kevin-agenten | UI/UX + Kevin-agenten | lifecycle-prov | inte påbörjad; väntar på Q7 |

Varje PR: egen worktree `.worktrees/<namn>` på `jakob/claude-<namn>`, hookar, riktade prov + Admin-klientens prov, `/code-review medium`, PR mot `main` som klar, ingen merge av uppdraget självt, inga moln- eller produktionsändringar. Skärmbilder åt Jakob läggs i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/ui-ux-1103/`.

## 6. Frågor till Jakob

Besvarade 4 november genom orkestratorn med Jakobs mandat, utom **Q7, som väntar på Jakob** (exekutorns förval: 24 h ångra, spärr B, ID:n återanvänds aldrig). Q8 fick nej till Veo och Kling (inga nya nycklar). Q1, Q6, Q9, Q11 och Q13 är levererade (ordlistan, #926, #930, designguiden) och strukna här.

| # | Fråga | Svar |
| --- | --- | --- |
| Q2 | Fem menygrupper (Översikt, Innehåll, Bolag, Konton, Scoutgaming)? | ja; #921 |
| Q3 | Material på `/admin/material` och Konton på `/admin/accounts`, gamla adresser omdirigerar? | ja; #921 |
| Q4 | V2-miljöer visas som Äldre tills spelborden flyttats till V3? Vem gör datasteget V3-version → spelbordets bindning? | Äldre tills flytt; Kevin-agenten |
| Q5 | Ett materiallager: `layerAssets` in i V3-biblioteket, manifest eller servermätning vid all uppladdning? | ja; PR 3 och Kevin-agenten |
| Q7 | Raderingsmodellen i 3.3: 24 h ångra i stället för papperskorg, spärr B, ID:n återanvänds aldrig, för alla sex objekttyper, med dagens serverspärrar och bevarad historik, och att orefererat material raderas permanent när fönstret löpt ut (ändrar AGENTS.md och lagringsguiden)? | **väntar på Jakob**; förval ja |
| Q8 | AI-prov med Runway gen4.5 (0,60 USD) och gpt-image-2.5 (0,2 USD)? Nya leverantörer? | Runway och OpenAI ja; Veo och Kling nej |
| Q10 | Skapa demo (`/admin/demo`) kvar som genväg från Översikt och Bolag? | ja |
| Q12 | Spelarkonton till gruppen Konton nu, med texten "alla bolag tills vidare"? | ja; #921 |

## 7. Gränser

Rörs inte av UI/UX-uppdraget: `apps/studio/lib/dealers/*` (där Forge-prislistan ligger) och `packages/presentation/*` (Kevin-agenten; `runtime/game-overlay-layout.mjs` är geometri enligt G5), geometrin enligt guidens G5 (dealerflödesagenten), regelkärnan (`round.mjs`, `core.mjs`), slump och saldo. Bordslogiken i `services/game/games/blackjack/table/coordinator.mjs` ändrades bara för G6 (#924). Ändringar i de övriga filerna beställs via orkestratorn. Markörernas utseende i `services/game/public/shared-room-view.mjs`, `shared-room-layout.mjs` (bara utseende och placering på punkter layouten ger) och `styles.css` är UI/UX:s. Redirectkartan i `admin-workspace-routes.mjs` utökas, aldrig krymps.
