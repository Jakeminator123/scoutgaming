# UI/UX: kvarvarande arbete och öppna beslut

Status: plan, 3 november 2026; krympt 4 november mot `main` 2b1d100ec. Ägare: UI/UX-uppdraget (Claude), med `/admin` som eget fokus. Jakob bedömer utseende själv; ingen rad här påstår visuell acceptans. Reglerna R1–R10 och G1–G9, tokens och UI-kontrollen står bara i [designguiden](../design/README.md). Orden följer [ordlistan](../TERMINOLOGI.md). Planen bär bara kvarvarande arbete (PR 3, 4a, 4c och 8) och Jakobs öppna beslut; det levererade står i PR:erna. Den raderas när PR 2–8 är mergade. Underlag: Johns designpaket (beslutsmatris 2026-10-07, N2-skissen), Jakobs Admin-målbild 2026-10-28 (inspiration, inte sten) och testgranskningen 2026-11-03 (privat underlag i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/testgranskning-1103/TESTGRANSKNING.md`).

## 1. Begrepp: Miljö, Material och versioner

**Miljö** är en versionerad, uppmätt uppsättning dealerversion + bakgrund + bord + stol + geometri (V3), kallad parning. En ändrad del ger en ny miljöversion, aldrig en ändrad gammal. **Material** är ett bibliotek där all uppladdning har V3-manifest eller serverns mätning.

Fem versionsbegrepp finns: Dealer Studio-versionens `sequence`, materialets `assetVersion`, bolagets tilldelning (`packageRevision`), spelbordets publicering (journalen) och projektutkastets `revision`. De visas bara på tre ställen: Dealer › Miljö (dealerns versioner och deras material), Bolag › Versioner (vad varje publicerad tilldelning bar) och Spelbord › Historik (vad spelaren fick, med V3-kontrollens chip Uppmätt/Avvikelse/Ej verifierad per del).

## 2. Kvarvarande fynd

Läst på `main` 2b1d100ec. F3–F9 och F19 rättas i #921 (PR 2, öppen). Lämnade till andra ägare: F10 (tre ingångar för klippimport, Kevin-agenten), F17 och F21 (mobilgeometrin och lobbykatalogens Lobbybild, dealerflödesagenten) och F13 (fem komponentuppsättningar; ingen PR, nya beroenden kräver Jakobs ja). Kvar i planen:

| # | Fynd | Var | Rättas i |
| --- | --- | --- | --- |
| F1 | Två ställen bygger en scen: Dealer Studios V3-versioner och Miljöer › Lager och placering (V2-lane). | `dealer-studio-v3.tsx`, `environment-editor.tsx` | PR 3 |
| F2 | Två materialbibliotek och två uppladdningsvägar: `layerAssets` (V2, `/api/layer-assets/upload`) och `studioMaterials` (V3 med manifest, `StudioMaterialIntake`, bara i Dealer Studio). | `registered-material-library.tsx`, `studio-material-intake.tsx` | PR 3; serverflytten är Kevin-agentens (Q5) |
| F11 | Papperskorg på fyra sätt: dealers (lista), material (filtret Arkiverat), bolag och spelbord (fliken Papperskorg), miljöer (bara permanent radering). | `dealer-directory.tsx`, `scenes-page.tsx`, `companies-page.tsx` | PR 8 (3.3) |
| F20 | "kommer senare" står kvar i Admin. | `admin-home.tsx`, `companies-page.tsx`, `dealer-hub.tsx`, `admin-help.tsx`, `connected-economy.tsx`, `demo-builder.tsx` | PR 3 |

## 3. Målbild för det ogjorda

### 3.1 Miljö och Material (PR 3)

**Material** (`/admin/material`, egen sida i #921): filtren Bakgrund · Bordsgrafik · Stol · Lobbybild · Bakgrundsljud · Arkiverat. "Lägg till material" tar alltid V3:s krav (mått, bytes, manifest eller serverns mätning) och visar status per fil: Uppmätt (V3) eller Äldre (V2, utan manifest). Skapa med AI är en sekundär knapp i samma sidhuvud. Varje kort visar var filen används (miljöer, spelbord, bolag). Tills Kevin-agenten flyttat `layerAssets` in i V3-biblioteket (Q5) listar sidan båda lagren med ursprungschip; uppladdning går till V3 när en dealer är vald och till `layerAssets` annars, med texten varför.

**Miljöer** (`/admin/scenes`): V3-miljöer per dealer först, V2-miljöerna (`project.lanes`) i avsnittet "Äldre miljöer" tills inget spelbord använder dem (Q4). En editor, "Lager och placering": `StudioCompositionPanel` och `CompositionPlacementEditor` öppnas från V3-versionen och fylls med dess uppmätta värden (manifestens `binding.transform`, kortspår ur filmad profil); handflyttning markeras som avsteg i panelen. Geometrin och placeringseditorn `blackjack-scene-placement-editor.tsx` rörs inte (G5); behövs en ändring där beställs den av dealerflödesagenten via orkestratorn.

**Versioner och Historik**: PR 3 lägger till parningen i Bolag › Versioner (från #921) och i Spelbord › Historik, med V3-kontrollens chip. Ärliga tomlägen ersätter F20. Datasteget V3-version → spelbordets bindning är Kevin-agentens egen server-PR (Q4); PR 3 är bara klient.

### 3.2 AI-knappar (PR 4a) och biljettnyckeln (PR 4c)

Servern för stol och bakgrundsloop ligger i #931 (PR 4b, öppen): stolen med V3-manifest i generate-svaret och bakgrundsloopen (`start` → `collect`) till `motion-clip`, med modellerna i Runways API under samma `RUNWAY_API_KEY` (Kling 3.0, Veo 3.1, `gen4.5`, `gen4_turbo`; priser och loopprovet i #931:s PR-text). Loopen är av utan `CROUPIER_AI_MOTION_ENABLED=1`, har ingen standardmodell och kräver `CROUPIER_AI_MOTION_MODEL` när den är på.

**PR 4a, bara klient** (knappar och dialog, ingen server- eller env-ändring):

- **Skapa med AI för stol** i Material och Dealer › Miljö; bytes och manifest laddas upp via det befintliga intaget (`POST /studio/api/forge/<dealer>/studio/materials`, roll `chair`).
- **Skapa bakgrundsloop** i bakgrundsupplevelsen; svaret fyller effektens `clip`.
- Dialogen visar modell och pris från servern innan jobbet beställs. Osatt modell (`missing_model`) eller avstängd funktion visas som ärligt tomläge, inte som knapp.

**PR 4c, bara server**: en egen hemlighet för bakgrundsloopens biljetter i stället för nyckeln som #931 härleder ur `RUNWAY_API_KEY` (byts Runway-nyckeln slutar öppna biljetter gälla). Variabeln förs in i [ENVIRONMENT-VARIABLES.md](../operations/ENVIRONMENT-VARIABLES.md) och `docs/environment-variables.json` i samma leverans. Behövs innan loopen slås på i någon miljö.

Betalda prov följer Q8. Forge-prislistan i `apps/studio/lib/dealers/` är Kevin-agentens; underlaget står i #931:s PR-text.

### 3.3 Raderingsmodell (PR 8; väntar på Q7)

**Vad dagens kod gör med material** (bakgrund, bordsgrafik, lobbybild, bakgrundsljud; `apps/studio/lib/layer-asset-deletion.mjs`, [BLOB-NEON › Radering](../storage/BLOB-NEON.md#radering)):

- Referenser spärrar inte borttagningen av valet, inte ens för aktivt material: egna kopplingar frikopplas i samma transaktion och en tombstone (`layerAssetDeletions`, `pending`) hindrar återimport.
- Bytes i Blob väntar så länge något av detta finns: en uppladdningsgrant (15 minuter), ett annat scopes dokument, utkast eller paket, ett mediaalias eller bolagsmaterial, eller en aktiv referens från Forge-profiler och oavslutade Forge-jobb, talrepliker, talpaket, rörligt tal eller runtimekataloger. Ofullständig täckning skjuter också upp.
- **Inte skyddat:** bolagets egna frysta paket, utkast och rumspins. Koden hoppar uttryckligen över dem ("historiska bildval", rad 57–65), och uppspelningen filtrerar bort det raderade valet. En bakgrund som bolagets publicerade version bär kan alltså tas bort i dag, och dess bytes raderas när ingen av spärrarna ovan finns.

Dealermedia (`apps/studio/lib/studio-media-deletion.mjs`) är strängare: publicerade paket spärrar, utom bolagets egna paket när en hel dealer raderas ur papperskorgen.

**Modellen om Jakob säger ja till Q7.** Ett mönster för dealer, material, miljö, bolag, spelbord och klipp: **Ta bort** i objektets åtgärdsmeny → serverns `delete-check` visar konsekvensen (spelbord, bolag, versioner) → `delete` → toast med **Ångra** i 24 h och listan "Nyligen borttaget" på objektets hubbsida.

- Spärrarna ovan behålls. Spärr B läggs till: pågående runda eller reservation och spelare med saldo stoppar borttagningen. Med Q7 (b) spärrar också material i bolagets aktuella publicerade version.
- Ledger, journal och publiceringshistorik raderas aldrig; ID:n återanvänds aldrig. Inom fönstret ändras bara registerstatus, aldrig bytes.
- Efter fönstret går orefererat material automatiskt till kedjan `pending → radera Blob → deleted` med samma förnyade kontroller. Dealerklipp, tal och original raderas bara som uttryckligt eget val.
- Ångra återöppnar inga spelbord och aktiverar inget tal: ett ångrat spelbord kommer tillbaka pausat, en ångrad dealer som utkast. Dealerns **Avveckla** förblir ett eget flöde.

PR 8 levereras som server-PR (spärrarna, fönstret, den automatiska raderingen; med Kevin-agenten) och därefter klient-PR, och ändrar dessa regler i samma leverans som servern:

| Dokument och passage | I dag | Ändras av |
| --- | --- | --- |
| [AGENTS.md](../../AGENTS.md#data-media-och-avveckling): "Ordinarie papperskorg/livscykel får inte radera historik eller källmedia som bieffekt" | ingen livscykel raderar källmedia som bieffekt | (a): orefererat material raderas när fönstret löpt ut |
| [BLOB-NEON › Radering](../storage/BLOB-NEON.md#radering): inledningen ("Permanent radering är det sista steget för exakt valda, registrerade medier") och "Materialpapperskorgen erbjuder **Radera permanent**" | permanent radering bara för exakt valda medier | (a): även orefererat material efter fönstret |
| BLOB-NEON › Radering: "Egna frysta presentationspaket, utkast och rumspins är historiska bildval och låser inte produktvalet eller filen" | egna versioner låser inte | (b): aktuell publicerad version låser; äldre som i dag |
| [ENVIRONMENT-RESTORATION › Blob och media](../operations/ENVIRONMENT-RESTORATION.md#blob-och-media): "Original raderas inte som bieffekt av import eller papperskorg" | permanent radering sist, efter att originalbytes bevarats | (a): material efter fönstret undantas uttryckligen eller bevaras först |

AGENTS.md:s punkt "Bevara godkända media, exakta identiteter och publiceringshistorik" hindrar inte i dag att bytes för material i egna publicerade versioner raderas; (b) ändrar det bara för aktuell version. Ordet Papperskorg ersätts av Ångra och Nyligen borttaget i användarguiden, BLOB-NEON, ordlistan, designguidens R9 och `docs/media/PRESENTATION-RUNTIME.md` (`git grep -n -i papperskorg -- docs apps/studio/docs`); interna namn som `dealerTrash`, `layerAssetTrash` och `material-trash*` byts inte.

## 4. PR-ordning

| PR | Vad | Vem | GitHub-PR och läge 4 november |
| --- | --- | --- | --- |
| 1 | Denna plan och designguidens G5/R9 | UI/UX | #914, öppen |
| 2 | Admins meny, sidor, flikar och ord (F3–F9, F19) | UI/UX | #921, öppen |
| 3 | Miljö och Material, en editoringång, parning i Versioner och Historik, tomlägen (3.1, F1, F2, F20); bara klient | UI/UX | inte påbörjad |
| 4a | Knappar och dialog för stol och bakgrundsloop (3.2); bara klient | UI/UX | inte påbörjad; bygger på #931 |
| 4b | AI på servern: stol, bakgrundsloop | UI/UX | #931, öppen |
| 4c | Egen hemlighet för bakgrundsloopens biljetter, med env-registret (3.2); bara server | UI/UX | inte påbörjad; bygger på #931 |
| 5 | Partnerportalen | underagent A | #926, mergad |
| 6a | Spelets överlägg, lobbyns dealerkort, startsidan | underagent B | #930, mergad |
| 6b | En lämnande spelares hand står direkt (G6) | underagent B | #924, mergad |
| 7 | Tokens, ljust läge, `check-ui-rules.mjs`, designguiden | underagent C | #927, mergad |
| 8 | Raderingsmodellen (3.3): server-PR, sedan klient-PR | UI/UX + Kevin-agenten | inte påbörjad; väntar på Q7 |

Varje PR: egen worktree `.worktrees/<namn>` på `jakob/claude-<namn>`, klient och server i skilda PR:er, hookar, riktade prov + Admin-klientens prov, `/code-review medium` utan fork, PR mot `main` som klar, ingen merge av uppdraget självt, inga moln- eller produktionsändringar. Skärmbilder åt Jakob läggs i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/ui-ux-1103/`.

## 5. Beslut

**Q7 besvarad av Jakob 2026-11-04** och ersätter modellen i 3.3 där de skiljer sig:

- **(a) Nej till papperskorg, Ångra-fönster och avveckling som eget flöde.** Radering är ett steg för alla sex objekttyper: **Ta bort** → en dialog visar konsekvensen (vilka spelbord, bolag och versioner som påverkas) → **Bekräfta** → objektet är borta, och dess bytes raderas när inget annat refererar dem. Förval för PR 8: spelbord som använde det borttagna pausas och visar ett ärligt tomt tillstånd tills ett nytt val publicerats. Ledger, journal och publiceringshistorik raderas fortfarande aldrig, och ID:n återanvänds aldrig. PR 8 ändrar AGENTS.md, BLOB-NEON och ENVIRONMENT-RESTORATION enligt tabellen nedan i samma leverans.
- **(b) Ingen spärr** för material i bolagets aktuella publicerade version; dialogen visar konsekvensen i stället.

Beslutat 4 november genom orkestratorn med Jakobs mandat:

| # | Fråga | Svar |
| --- | --- | --- |
| Q4 | V2-miljöer som Äldre tills spelborden flyttats till V3; vem gör datasteget? | Äldre tills flytt; Kevin-agenten |
| Q5 | Ett materiallager: `layerAssets` in i V3-biblioteket? | ja; PR 3 och Kevin-agenten |
| Q8 | AI-leverantörer och prov | Runway (alla modeller via Runways nyckel, även Kling 3.0 och Veo 3.1) och OpenAI ja; nya leverantörsnycklar nej. `gen4.5` är provad (0,60 USD i #931) och loopar inte; ett prov med Kling 3.0 eller Veo 3.1 under 0,50 USD är godkänt men inte kört. Ingen standardmodell förrän en modell bevisat att den loopar; `CROUPIER_AI_MOTION_MODEL` krävs när loopen är på |

Q2, Q3 och Q12 levereras i #921; Q1, Q6, Q9, Q10, Q11 och Q13 är levererade eller kräver inget arbete.

## 6. Gränser

Rörs inte av UI/UX-uppdraget: `apps/studio/lib/dealers/*` och `packages/presentation/*` utom geometrifilerna i guidens G5 (Kevin-agenten), geometrin enligt G5 (dealerflödesagenten), regelkärnan (`round.mjs`, `core.mjs`), slump och saldo. Ändringar där beställs via orkestratorn. Redirectkartan i `admin-workspace-routes.mjs` utökas, aldrig krymps.
