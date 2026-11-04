# UI/UX: inventering, regler och målbild

Status: plan, 3 november 2026; PR-läge, paketversioner, geometrigränsen och raderingsmodellen rättade 4 november mot `main` db14eb796. Ägare: UI/UX-uppdraget (Claude), med `/admin` som eget fokus; `/partner`, lobby, startsida och spelets överlägg delegeras per PR. Jakob bedömer utseende själv; ingen rad här påstår visuell acceptans. Orden följer [ordlistan](../TERMINOLOGI.md), repots enda: Bolag, Spelbord, Miljö, Dealer, Material, Publicerad version, Konto/Spelare. Där planen och ordlistan skiljer sig vinner ordlistan; ett dåligt ord ändras där, inte här. Underlag: Johns designpaket (beslutsmatris 2026-10-07, N2-skissen), Jakobs Admin-målbild 2026-10-28 (inspiration, inte sten), kod på `main` 9e5319754 och testgranskningen 2026-11-03 (privat underlag i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/testgranskning-1103/TESTGRANSKNING.md`, gruppen multiplayer). Dokumentet raderas när reglerna står i designguiden (avsnitt 8) och PR:erna är mergade.

## 1. Regler som allt mäts mot

Johns regler (chef med designansvar) och Jakobs tillägg, i den ordning kontrollerna i avsnitt 8 läser dem.

| # | Regel | Källa |
| --- | --- | --- |
| R1 | En primär lime-knapp per vy. Allt annat är sekundärt eller ghost. Dialoger och sidopaneler räknas som egna vyer. | John, regel 2 |
| R2 | Nivåväxlare, chips och flikar är 40 px höga; klickytor minst 40 px på touch. | John, regel 10 |
| R3 | Visa inget som inte fungerar: ingen attrapp, ingen "kommer snart"-siffra, inga sökfält utan sökning. Ärliga tomma tillstånd säger vad som saknas och vad som gör att det kommer. | John; Jakobs målbild regel 3 |
| R4 | Sidomeny i fem grupper, mörk i båda lägena, lime markerar vald post. | John |
| R5 | Lime/ink-paletten ur `packages/ui/tokens.css`; ljust och mörkt läge via klassen `light` på `<html>`, aldrig efter OS. Kontrast minst 4,5:1 för text, 3:1 för markeringar. | John; tokens.css |
| R6 | En gemensam sidmall: eyebrow → titel (+ statuschip) → intro → åtgärder till höger → flikrad → tyst notis. Alla ytor på samma mall. | John |
| R7 | Sju begrepp i UI med ordlistans ord: bordets bild heter **Bordsgrafik** (inte "bord", som förväxlas med Spelbord), `illustration` heter **Lobbybild**, spelbordets egna val heter **Materialval**. Gamla ord bort: lane, sammansättning, scen, scenmall, paket, miljöbild, utseende, branding, rum/spelrum, Croupier. | Ordlistan |
| R8 | Samma komponenter, olika navigation, egen serverkontroll per nivå. En dold meny är ingen behörighet. | Jakobs målbild regel 2 |
| R9 | Destruktiva åtgärder beskriver konsekvensen före och kan ångras efter (raderingsmodellen i 4.8). | AGENTS.md; Jakobs förval |
| R10 | Tangentbord, synligt fokus (`--sg-mark`), status som förstås utan färg, `prefers-reduced-motion`. | client/README |

Spelvyn `/game` (Jakob 3 november via orkestratorn):

| # | Regel |
| --- | --- |
| G1 | Stående telefon visar exakt tre platser (fönstret `[2,3,4]` eller `[4,5,6]`, centrerat på aktiv hand, vald plats eller egen första plats). Bordet beskärs utanför bilden: ingen synlig bordsfot eller underkant. |
| G2 | Liggande telefon visar den breda desktop-vyn med sju platser. |
| G3 | Överlägg för marker, chatt och övriga knappar fungerar i båda lägena och täcker aldrig kort, landningar eller dealerns händer. |
| G4 | Ingen zoom och ingen kamera per plats (Jakob 2026-10-28). |
| G5 | Geometrin ägs av dealerflödesagenten: landningar och boxindexering i `packages/presentation/runtime/game-overlay-layout.mjs`, `services/game/public/card-presentation/`, `services/game/public/local-presentation.mjs`, placeringseditorn `apps/studio/components/blackjack-scene-placement-editor.tsx` och mobilgeometrin (F17) i dealerflödets fas 2 (kedjan #920 → #928). UI/UX ändrar utseende, layout, knappar och chatt, inte geometri. Markörernas utseende får UI/UX röra: `services/game/public/shared-room-view.mjs` (ritar platsmarkör och insatsruta, `.seat-shared-join`), `services/game/public/shared-room-layout.mjs` (bara hur markörerna placeras på punkter layouten redan ger) och `services/game/public/styles.css`, som #930 gör. |
| G6 | En knapp visas bara när servern tillåter handlingen. En spelare som lämnar (`leaving`) eller är frånvarande får inga Hit/Stand/försäkringsknappar, och bordet väntar inte ut `actionMs` för den handen: servern avslutar handen direkt (automatisk Stå), klienten döljer knapparna. |
| G7 | Varje box har två tydligt olika markörer på bordet: en **platsmarkör** (ledig · vald · ta plats) och en **insatsruta** där markerna läggs, under kortens landningspunkt. Insatsrutans punkt är geometri (box-indexerad, per format; dealerflödesagenten äger den); UI/UX ritar markörerna och flyttar insatsläggningen till rutan. Markerraden/dockan kan finnas kvar för valören, men placeringen sker på bordet. |
| G8 | Överlägget är responsivt mot vyns bredd **och** höjd: markörer skalar med vyn och trängs inte, markerraden täcker aldrig platsetiketterna, knapparna (Ångra, Dubbla, Upprepa, Alla egna, Rensa) får plats utan att krocka. Mobilens treboxfönster är ett eget läge, inte en krympt desktop. |
| G9 | Lobbykortet för en dealer visar dealerns automatiska **Lobbybild** och **Lobbyvideo** (dealerflödesagenten skapar dem) och en ärlig platshållare tills de finns, aldrig en lånad eller påhittad bild. |

## 2. Inventering: vad finns i dag

Läst i kod på `main` 9e5319754. "Dubblett" och "regelbrott" pekar på avsnitt 3.

### 2.1 Admin `/admin` (apps/studio/client/admin)

Skal: sidomeny (`studio-sidebar.tsx`, 248 px, ikoner vid ≤900 px, dold vid ≤600 px med en `<select>` "Sida"), portalrad "Scoutgaming Admin / Sida" med Sök (Ctrl K, `command.tsx`) och nivåväxlaren 1 Admin · 2 Partnerportalen · 3 Lobbyn, temaväxlare och Logga ut i menyfoten. Menyn (`packages/navigation/admin-navigation.mjs`) har **tre** grupper:

| Grupp | Menyval | Adress | Innehåll |
| --- | --- | --- | --- |
| (överst) | Översikt | `/admin` | Statistikrutor, "Väntar på dig", bolag och spelbord, "Börja med" (Nytt spelbord primär, Lägg till klipp, Tilldela innehåll, Ny dealer, Skapa demo), dealers, spelhändelser (diagram) |
| Innehåll | Dealers | `/admin/dealers`, `/admin/dealers/{id}` | Dealerlista (kort med Giv/Tal/Vila-mätare, Papperskorg) och dealernav med stegen Skapa → Lägg till klipp → Klipp per fack → Röst och tal → Tilldela och flikarna **Studio** (Dealer Studio V3: versioner av dealerunderlag + bakgrund/bord/stol med V3-manifest) · **Klippkarta** (react-flow-karta med panelerna Klipp, Körregel, Lägg till klipp, Röst & tal, Inställningar, Sceneditor) · **Röst och tal** (Taldrift, Svarsbibliotek, Dialogtest) · **Landningar** (filmad profil, provspel) · **Används av** · **Inställningar** (Redo för spel, arkivera, radera) |
| Innehåll | Miljöer och material | `/admin/scenes?tab=miljoer\|material` | Miljöer = V2-sammansättningar (`project.lanes`) som kort; en miljös editor med korten Lager och placering (`StudioCompositionPanel` + `CompositionPlacementEditor` + `BlackjackScenePlacementEditor`), Miljöbild, Används av, Radera miljön. Material = `layerAssets` med filtren Bakgrund · Bordsgrafik · Arkiverat, uppladdning, Skapa med AI, ersätt, papperskorg |
| Bolag | Bolag och spelbord | `/admin/companies`, `/admin/companies/{id}`, `/admin/rooms/{id}` | Flikar Bolag · Alla spelbord · Papperskorg; bolagsnav med flikarna **Spelets utseende** (utseendeeditor per spel + Standard för nya spel) · **Spel** (spelbord, startadresser, papperskorg) · **Team** · **Inställningar** (Avancerad tilldelning i ett `<details>`, livscykel, journal); spelbordsnav med Utseende · Dealer · Spelinställningar · Tillgänglighet · Bolagets val · Historik och Publicera ovanför flikarna |
| Scoutgaming | System | `/admin/system?flik=…` | Drift · AI-agenter (OpenAI-nyckel, agentmodeller) · Scoutgamings personal · Spelarkonton (+ ekonomi) · Integration (API-nycklar per bolag) · Beroenden; Intern lobby i sidhuvudet |
| Scoutgaming | Hjälp | `/admin/guide` | Menyn, vem får ändra vad, orden, dealerflödet, teknisk tabell över läsningar |
| (dold) | Skapa demo | `/admin/demo` | Stegvis demo: bolag, spelbord, dealer, nyckel, demokrediter |

Redirects: `admin-workspace-routes.mjs` landar alla gamla `/control/*`- och `/admin/*`-adresser på rätt nav och flik. De behålls.

Byggt på: Tailwind 4 + kitet (`kit.tsx`, `hub.tsx`, `page-header.tsx`, `tabs.tsx`, `dialog.tsx`, `data-table.tsx`, `menu.tsx`, `form.tsx`, `chart.tsx`), Radix, lucide, recharts, react-flow. Återanvända Studio-moduler (`admin-workspace-tool`, `dealer-import-*`, `studio-*`-klasser i `studio.css`, 631 rader) har egna, äldre stilar.

### 2.2 Partnerportalen `/partner` (apps/studio/components/partner)

`/partner`: bolagslista (`partner-workspace.tsx`, egen CSS-modul). `/partner/{bolag}/…` (`partner-operator-workspace.jsx`): mörk sidomeny med bolagets namn, "Tilldelning version N" och materialsammanfattning, Sök (⌘K), menyn **Översikt · Spelbord · Spelare · Ekonomi · Team · Integration · Hjälp och kontakt** (`partner-navigation.mjs`; posten döljs när rollen saknar behörigheten och servern svarar 403-kort på direktadress), språk (sv/en) och tema i en inställningsmeny. Spelbord: kort med scenbild, editorn `PartnerAppearanceLoader` (Utkast → Granska → Publicera), "Bolagets standard", historik ur journalen. Översikt och Ekonomi läser verkliga siffror (rundor, insatser, netto per valuta) eller ärligt tomläge. Spelare: ärligt tomläge tills spelare knyts till bolag. Egna primitiver i `views/ui.tsx` + `partner-portal.css` (26 kB), tokens ur `tokens.css`, brytpunkter 1600/1180/980/760 px.

### 2.3 Lobby `/lobby` (apps/studio/client/lobby)

Egen React-app: Header med stegen Bolag → Spelbord → Dealer (scrollspy), Hero, Operators, Rooms, Dealers, How it works, Footer, "Selection ticket" som följer valet, `DealerKeyFilter`. Egen Tailwind-palett i `app/globals.css` (`--scout-*`), läser inte `tokens.css`; mörk enbart; mobilhook `use-mobile`.

### 2.4 Startsida `/` och spelarsidor (apps/web)

`/`: landningssida med hero "Välj ditt bord. Live blackjack och roulette." (men bara blackjack går att starta), knapparna Välj bolag (→ `/lobby`) och Se videon (öppnar en mp4), dekorativa effekter (`landing/*`: card-stream, light-trails, perspective-floor, "fantasy mode" vid hover). `SiteNav`: Scout Gaming (extern länk till scoutgaminggroup.com), Blackjack "Ny" (→ `/lobby`), Om oss (`/about`), knapp Välj bolag. `/play/profil`, `/play/historik`, `/player-login`: spelarens konto. Egen palett (`--scout-*`), Next 16.4.1 / React 19.3.0 / Tailwind 4.3.3 sedan #910 (mergad 2026-11-03, d235e7b90), lucide 0.454 mot Studios 0.544.

### 2.5 Spelet `/game` (services/game/public)

`index.html` + `blackjack-entry.html`: scen (`#scene`, `#dealer`, `#dealer-hands`, `#tableimg`, `#dealer-cards`, `#seats`), HUD överst (`#game-title`, `#table-profile`, `#limits`, `#clock`, ljud, chatt), handlingar (`#actions`, `#insurance`, `#deal-now`), HUD nederst (`#wallet`, `#balance`, `#total-bet`, `#last-win`, `#add-funds`), markerrad (`#chips`, ångra, dubbla, max), `#all-sides`, `#clear-btn`, `#pitboss`, `#supervisor`, dealerväljare i spelet (`#dealer-picker`, `dealer-version-switcher.mjs`), kassa (`#cashier` med fält för kortnummer/utgång/CVC förifyllda med testkort). Delat bord: `shared-room-controller.mjs` (vad som är tillåtet), `shared-room-view.mjs`, `shared-room-presentation.mjs`, `game-overlay-layout.mjs` (geometri: 7 platser desktop, 3-fönster mobil). CSS: `styles.css` (83 kB), `local-presentation.css`, `environment.css`, `blackjack-entry.css`.

## 3. Dubbletter och regelbrott

| # | Fynd | Var | Regel |
| --- | --- | --- | --- |
| F1 | Tre ställen bygger en scen: Dealers › Studio (V3-versioner med bakgrund/bord/stol), Miljöer › Lager och placering (V2-lane), Klippkarta › panelen Sceneditor (samma V2-panel inuti kartans låda). | `dealer-studio-v3.tsx`, `environment-editor.tsx`, `connected-clip-map.tsx:446` | R7, Jakobs editorbeslut |
| F2 | Två materialbibliotek: `layerAssets` (V2, roller background/table/illustration/background-audio, Material-fliken) och `studioMaterials` (V3, background/table/chair med manifest, bara i Dealer Studio). Två uppladdningsvägar (`/api/layer-assets/upload`, `StudioMaterialIntake`). | `registered-material-library.tsx`, `studio-material-intake.tsx` | R7 |
| F3 | Bolag › **Spelets utseende** är spelbordets Utseende-flik med en spelväljare, alltså samma editor på två adresser. | `companies-page.tsx:167-175` | R1, dubblett |
| F4 | Publicera finns på sex ställen: Spelbord (ovanför flikar), Bolag › Inställningar › Avancerad tilldelning › Publicera, Publicera igen (Felsökning), Publicera PAOWs viloklipp (Tillgänglighet › Felsökning), Publicera sparad placering (Klippkarta › Scen & lager › Avancerat), Miljö › "Publicera i spelbordet". | `registered-studio.tsx`, `scene-publication.tsx`, `environment-editor.tsx` | R1 |
| F5 | Två primära lime-knappar i samma vy: Bolag › Spelets utseende har Nytt spel (primär) i kortets huvud och editorns Publicera (primär) i samma vy. (Miljöer gör rätt: Ny miljö blir sekundär när Spara utkast är primär.) | `companies-page.tsx:167-173` | R1 |
| F6 | Menyn har tre grupper, inte fem; begreppen Spelare/Konto och Publicerad version saknar synlig hemvist (Spelarkonton är flik 4 under System, versioner står i ett `<details>` under Bolag › Inställningar). | `admin-navigation.mjs` | R4, R7 |
| F7 | Dealernavets flik heter **Studio** och stegraden saknar Miljö och Publicera, fast Jakobs flöde är Skapa dealer → Klipp → Röst/persona → Miljö → Spelbord → Publicera. Landningar (geometri) ligger utanför Miljö. | `admin-navigation.mjs:16-22`, `dealer-hub.tsx` | Jakobs krav |
| F8 | Gamla ord i UI: "Sceneditor", "Scen & lager", "Gemensam miljö", "Standardlager", "Miljöbild" (ska vara Lobbybild), "Utseende"/"Spelets utseende" (ska vara Materialval), "lane"/"Spellane-id" i Tekniska detaljer, "Mobile Phone Lane"-etiketter mappas i `control-flow.mjs`. | `connected-clip-map.tsx`, `studio-composition-panel.tsx`, `companies-page.tsx:167,227`, `admin-navigation.mjs:41` | R7 |
| F9 | Klippkartans låda (`studio-drawer`) rymmer sju olika paneler med egen CSS-värld (`studio-*`, 300 rader) vid sidan av kitet; Röst & tal visas både som panel i kartan och som flik med Taldrift/Svarsbibliotek/Dialogtest under den. | `connected-clip-map.tsx`, `studio.css`, `dealer-hub.tsx:79-84` | R6 |
| F10 | Importassistenten (`?tool=import`), Lägg till klipp-panelen och drag-and-drop på kartan är tre ingångar för samma sak. | `clip-intake-panel.tsx`, `dealer-import-assistant.tsx` | dubblett (Kevin-agentens område, samordnas) |
| F11 | Papperskorg på fyra olika sätt: dealers (Arkivera/Avveckla/Radera permanent + lista på Dealers-sidan), material (filtret Arkiverat), bolag och spelbord (fliken Papperskorg + kort på bolagets Spel-flik), miljöer (ingen papperskorg, bara permanent radering). | `dealer-directory.tsx`, `scenes-page.tsx`, `companies-page.tsx` | R9 |
| F12 | Partnerportalens meny avviker från Johns N2-skiss: saknar **Dealers**, kallar Rapporter **Ekonomi**; `/partner` (bolagslistan) har eget skal och egen CSS-modul. | `partner-navigation.mjs`, `partner-workspace.tsx` | R6, Johns skiss |
| F13 | Fem olika komponentuppsättningar: Admins kit, partnerns `ui.tsx`, lobbyns `components/ui`, webbens `components/ui`, spelets råa CSS. Lobby och startsida läser inte `tokens.css` och har inget ljust läge. | se 2.1–2.5 | R5, R6 |
| F14 | Startsidan lovar roulette i rubriken, länkar "Se videon" till en mp4 och "Scout Gaming" till en extern sajt; "Blackjack · Ny" är en etikett utan betydelse för spelaren. | `apps/web/app/page.tsx`, `site-nav.tsx` | R3 |
| F15 | Spelet visar Hit/Stand/försäkring för en spelare som lämnar eller är frånvarande; servern nekar allt utom `leave` (`LEAVING`, även Stå) och väntar ändå hela `actionMs` på handen. Klienten kan bara dölja knapparna; väntan tas bort på servern. | `shared-room-controller.mjs:64`, `coordinator.mjs:457,490` | G6 (bekräftat fynd) |
| F16 | Spelets kassa har förifyllda kortfält (4111 1111…) och knappen "+ ADD FUNDS"; dealerväljaren och versionsväxlaren ligger i spelarens vy. Oklart vad som är demo, vad som är personalverktyg och vad spelaren ska se. | `index.html:88,106-129`, `dealer-picker.mjs` | R3 (fråga Q9) |
| F17 | Mobilgeometrin indexeras per synlig plats, inte per box, så markörer och manuella kort glider från landningarna i alla 3-fönster utom 3–5 (dealerflödesagentens område, G5). | `packages/presentation/runtime/game-overlay-layout.mjs:52` | G1, G5 |
| F18 | Tekniska ID:n i vanlig text: "Spellane-id", "Miljö-id", "Lagringsmapp dealers/<id>/", "Standard V3", "dealerrevision". De hör i Tekniska detaljer, med ord ur ordlistan. | `companies-page.tsx:227`, `dealer-hub.tsx:49`, `dealer-studio-v3.tsx:120,163` | R7 |
| F19 | Hjälp (`/admin/guide`) länkar till GitHub-sidor för guide och ordlista; `admin-help.tsx` hårdkodar en tabell med läsningar som åldras. | `admin-help.tsx` | R3 |
| F20 | Tomma tillstånd är ärliga på de flesta sidor, men "Mobilvyn kommer senare" står i två förhandsvisningar och Översiktens "per bolag kommer senare". | `dealer-hub.tsx:118`, `companies-page.tsx:372`, `admin-home.tsx:85` | R3 |

Det som fungerar och behålls: redirectkartan, kitet och sidmallen i Admin, Nytt spelbord på ett steg, Översiktens "Väntar på dig", räknarna i menyn, partnerns behörighetsstyrda meny och 403-kort, ärliga tomlägen i Spelare/Rapporter, Sök (Ctrl K) i Admin och portalen, raderingskontrollerna på servern (`delete-check`/`delete`, `retire-check`/`retire`).

## 4. Målbild per yta

### 4.1 Admin: meny i fem grupper

| Grupp | Menyval | Adress | Vad |
| --- | --- | --- | --- |
| Översikt | Översikt | `/admin` | Som i dag; "Börja med" får en primär knapp (Nytt spelbord) och övriga som länkar |
| Innehåll | Dealers | `/admin/dealers` | Dealernavet (4.2) |
| Innehåll | Miljöer | `/admin/scenes` | Miljöer (4.3), listan och en editor |
| Innehåll | Material | `/admin/material` (ny adress; `/admin/scenes?tab=material` omdirigerar) | Ett bibliotek (4.3) |
| Bolag | Bolag och spelbord | `/admin/companies` | Bolag · Spelbord; bolagsnav och spelbordsnav (4.4). Fliken Papperskorg finns kvar tills PR 8 ersätter den med Nyligen borttaget (4.8) |
| Konton | Konton | `/admin/accounts` (ny; `/admin/system?flik=spelare\|personal` omdirigerar) | Spelare (alla bolag tills steg F) · Scoutgamings personal |
| Scoutgaming | System | `/admin/system` | Drift · AI-agenter · Integration · Beroenden; Intern lobby i sidhuvudet |
| Scoutgaming | Hjälp | `/admin/guide` | Menyn, orden, flödet; läser `admin-navigation.mjs` i stället för en egen tabell |

Räknarna behålls (Dealers: saknar klipp; Bolag: inte spelbara) och får en tredje: Material som saknar V3-manifest. Översikt räknas som första gruppen (Johns skal den 7 oktober gjorde så); fråga Q2 bekräftar.

### 4.2 Dealers-navet: hela dealerflödet på ett ställe

Stegraden blir Jakobs flöde och varje steg har ett verkligt klart-läge:

| Steg | Klart när | Leder till |
| --- | --- | --- |
| 1 Skapa dealer | dealern finns | Dealers › Skapa dealer |
| 2 Klipp | giv och vila är fulla (`dealerCoverage`) | fliken Klipp |
| 3 Röst och persona | talfacken har standardtagning och röstprofil finns | fliken Röst och persona |
| 4 Miljö | minst en sparad V3-version med dealerversion, bakgrund, bord, stol och geometri som passerar kontrollen | fliken Miljö |
| 5 Spelbord | ett spelbord använder miljön | Bolag › Nytt spelbord med dealern förvald |
| 6 Publicera | spelbordet är publicerat med den versionen | spelbordets Publicera |

Flikar: **Klipp** (kartan; panelerna Klipp/Körregel/Lägg till klipp i lådan; Sceneditor-panelen tas bort) · **Röst och persona** (talformuläret, Svarsbibliotek, Dialogtest, Taldrift; inte längre dubblerat som kartpanel) · **Miljö** (V3-versionerna i dag under Studio, med Landningar som sektion "Geometri", materialvalen bakgrund/bord/stol, Skapa med AI, en knapp "Öppna i Lager och placering") · **Används av** · **Inställningar** (Redo för spel, Arkivera/Avveckla/Ta bort). Tekniska ID:n bara i Tekniska detaljer. En primär knapp per flik: Klipp → Lägg till klipp; Miljö → Spara ny version; Röst → Spara.

### 4.3 Miljö och Material: ett bibliotek, en editor

**Material** (`/admin/material`): ett bibliotek med filtren Bakgrund · Bordsgrafik · Stol · Lobbybild · Bakgrundsljud · Arkiverat, ett "Lägg till material" som alltid tar V3:s krav (mått, bytes, manifest eller serverns mätning) och visar status per fil: Uppmätt (V3), Äldre (V2, utan manifest) och, tills PR 8 ersätter den med Nyligen borttaget (4.8), I papperskorgen. Skapa med AI är en knapp i samma sidhuvud, aldrig primär bredvid Lägg till. Varje kort visar var filen används (miljöer, spelbord, bolag). Kravet på ett lager (Q5, beslutat): `layerAssets` flyttar in i V3-biblioteket på servern (Kevin-agentens område) och all uppladdning kräver manifest eller servermätning; UI:t byggs mot V3-biblioteket. Tills flytten är gjord listar sidan båda lagren med ursprungschip; uppladdning går till V3-lagret när en dealer är vald och till `layerAssets` annars, med texten varför.

**Miljö** = versionerad, uppmätt uppsättning dealerversion + bakgrund + bord + stol + geometri (V3). Listan på `/admin/scenes` visar V3-miljöer per dealer först och V2-miljöerna (`project.lanes`) i ett eget avsnitt "Äldre miljöer" tills inget spelbord använder dem. **En** editor, "Lager och placering": dagens `StudioCompositionPanel`/`CompositionPlacementEditor` behålls som renderare men öppnas från V3-versionen och fylls med dess uppmätta värden (manifestens `binding.transform`, kortspår ur filmad profil); handflyttning blir ett avsteg som markeras. Kartans Sceneditor-panel tas bort och länkar hit. Geometrin (`BlackjackScenePlacementEditor` i `apps/studio/components/blackjack-scene-placement-editor.tsx`, `game-overlay-layout.mjs`) rörs inte (G5).

### 4.4 Bolag och Spelbord: en editor, tydliga versioner

Bolagsnav: **Spelbord** (lista, Nytt spelbord primär, startadresser; papperskorgen ersätts i PR 8 av Nyligen borttaget, 4.8) · **Team** · **Versioner** (ny: varje publicerad version av tilldelningen med vad den bar: miljö, dealerversion, material, spelinställningar, vem och när; "Publicera igen" bara här under Felsökning) · **Inställningar** (bolag, livscykel, journal, standard för nya spel). Fliken Spelets utseende tas bort; spelbordets materialval ändras på spelbordet. Spelbordsnav: **Materialval** (ordlistans ord för bakgrund, bordsgrafik och dealer på just detta spelbord; adressen `flik=utseende` behålls) · Dealer · Spelinställningar · Tillgänglighet · Bolagets val · **Historik** (publicerade versioner för just detta spelbord med parningen dealerversion/material/miljö och V3-kontrollens chip). Publicera: en knapp ovanför flikarna på spelbordet, en under Bolag › Versioner; PAOW-verktyget flyttar till Felsökning under Versioner tills ersättaren bevisligen bevarar övriga medier.

### 4.5 Partnerportalen (delegeras, PR 5)

Menyn efter Johns N2-skiss: Översikt · Spelbord · **Dealers** (läsvy: tilldelade dealers, status, förhandsvisning, "Begär annan dealer") · Spelare · **Rapporter** (dagens Ekonomi; namnbyte kräver Q6) · Team · Integration · Hjälp. `/partner` (bolagslistan) får samma skal och sidmall som bolagsvyn. `views/ui.tsx` konvergerar mot Admins kit (PR 7). Alla tomma tillstånd ärliga; chips och flikar 40 px; 390/768/desktop.

### 4.6 Lobby, startsida och spelarsidor (delegeras, PR 6)

Startsidan säger vad som finns (blackjack; roulette när den är publicerad), en primär knapp (Välj bolag), video och extern länk under sekundärt. Lobby och startsida läser `tokens.css` och får ljust/mörkt läge via samma `sg-theme`. Header, footer och spelarsidorna (`/play/profil`, `/play/historik`, `/player-login`) på samma sidmall. Mobil först: stegen Bolag → Spelbord → Dealer ska gå att klara med en hand. Dealerkortet i lobbyn (G9) läser dealerns Lobbybild och Lobbyvideo ur den publicerade versionen (`dealer-portraits.mjs`, `dealers-section.tsx`) och visar en platshållare med dealerns namn tills de finns; `client/lobby/public/images/dealers/*.jpg` försvinner när alla dealers har egna.

### 4.7 Spelet: överlägg och mobil (delegeras, PR 6, geometri undantagen)

G1–G9 ovan. Konkret: (a) F15 rättas på två sidor och i två PR:er: servern (`coordinator.mjs`, bordslogik utanför regelkärnan; Jakobs ja finns, egen liten PR med egna coordinator-prov) avslutar en lämnande eller frånvarande spelares händer direkt med automatisk Stå så att ingen `actionMs` väntas ut; klienten (`shared-room-controller.mjs:64`, klient-PR:en) ger `act` och `insurance` bara när `!player.leaving` och vyn säger "Dina händer står; du lämnar efter rundan"; (b) G7: två markörer per box ritas av `shared-room-view.mjs` med utseendet i `styles.css`, båda på punkter layouten redan ger: platsmarkören på boxens kortlandning och insatsrutan på layoutens `seat.bet`-punkt (eller under korten), med förskjutningen `seatPlaceOffset` i `shared-room-layout.mjs` räknad ur samma layout, så att markerna läggs på bordet; dockan behåller valören (#930); (c) G8: överlägget läses om mot vyns bredd och höjd (CSS-variabler för skala, inte fasta pixlar), HUD, platsetiketter och knapprad får egna zoner som aldrig överlappar; stående telefon: HUD och markerrad i två rader under de tre platserna, chatt som ark; liggande: desktop-layouten; (d) dealerväljare, versionsväxlare och kassa bakom personal-/demoflagga (Q9); (e) kontrast och fokus på knappar enligt R5/R10; (f) inga ändringar i `game-overlay-layout.mjs`, `card-presentation/`, `local-presentation.mjs` eller placeringseditorn; behövs en ny eller flyttad punkt beställs den av dealerflödesagenten.

### 4.8 Raderingsmodell (exekutorns förval, Jakob bekräftar i Q7)

Ett mönster för dealer, material, miljö, bolag, spelbord och klipp: **Ta bort** i objektets åtgärdsmeny → serverns `delete-check` visar konsekvensen (vilka spelbord, bolag, versioner) → `delete` → toast med **Ångra** i 24 h och en lista "Nyligen borttaget" längst ned på objektets hubb-sida. Förvalet är 24 h ångra i stället för papperskorg; det ändrar vad användaren ser, inte vad som bevaras. Modellen håller sig inom [AGENTS.md](../../AGENTS.md#data-media-och-avveckling) och [lagringsguidens radering](../storage/BLOB-NEON.md#radering):

- **Spärrar.** `delete-check` behåller dagens serverspärrar: aktiva referenser, publicerade paket, andra ägares poster och aktiva uppladdningar, läst av `inspectMediaDeletion` i `packages/studio-registry/server/repository.mjs` (anropad från `apps/studio/lib/studio-media-deletion.mjs`). Spärr B läggs till: pågående runda eller reservation och spelare med saldo stoppar borttagningen.
- **Historik raderas aldrig.** Ledger, journal och publiceringshistorik består; publicerade versioner och frysta paket ändras inte. ID:n återanvänds aldrig.
- **Borttagning är arkivering.** Inom fönstret ändras bara registerstatus, aldrig mediebytes, och aktiva beroenden frikopplas atomiskt som i dag.
- **Efter fönstret.** Posten lämnar "Nyligen borttaget" och ligger kvar arkiverad med identitet och historik. Bara orefererat material går vidare till den befintliga kedjan `pending → radera Blob → deleted`, med samma förnyade kontroller. Permanent radering av källmedia (dealerklipp, tal, original) förblir ett uttryckligt eget val, aldrig en bieffekt av att fönstret löper ut.
- **Ångra** återställer posten men återöppnar inga spelbord och aktiverar inget tal: ett ångrat spelbord kommer tillbaka pausat och öppnas under Tillgänglighet, en ångrad dealer kommer tillbaka som utkast.
- Dealerns **Avveckla** (ersättare för berörda spelbord) förblir ett eget flöde eftersom det byter innehåll, inte bara tar bort.

Papperskorgarna (F11) och ordet Papperskorg i 4.1, 4.3 och 4.4 ersätts i PR 8. Samma PR ändrar de styrande texterna så att de beskriver ångra-fönstret och inget annat:

| Dokument | Rader och avsnitt | Ändring |
| --- | --- | --- |
| `AGENTS.md`, Data, media och avveckling | rad 66 | "papperskorg/livscykel" blir "borttagning med ångra/livscykel"; regeln i övrigt oförändrad. Rad 69 (bevara godkända media, identiteter, publiceringshistorik) oförändrad |
| `docs/storage/BLOB-NEON.md`, Radering | rad 166, 168, 174–178; rad 206 och 229 (material); rad 272 (dealer); omnämnandet "materialpapperskorgen" på rad 17 | arkivering beskrivs som borttagning med 24 h ångra; spärrarna på rad 170 och kedjan `pending → Blob → deleted` oförändrade |
| `docs/TERMINOLOGI.md` | rad 146 (Papperskorg), rad 148 (Pensionera / avveckla) | Papperskorg ersätts av "Nyligen borttaget (24 h ångra)"; ett ångrat spelbord kommer tillbaka pausat; mediefiler bevaras tills permanent radering väljs |
| `apps/studio/docs/README.md` (användarguiden) | rad 20 (menytabellen), 104, 356, 569 och avsnittet Ta bort och återställa (rad 710–739) | Papperskorg-flikar och listor ersätts av Ångra och Nyligen borttaget per objekttyp; Radera permanent beskrivs som eget uttryckligt steg |

## 5. UI-paket: in och ut

#910 är mergad 2026-11-03 (d235e7b90) och alla appar står på samma nivå på `main`: `apps/web` Next 16.4.1 / React 19.3.0 / Tailwind 4.3.3 / TypeScript 7.0.2, `apps/studio` Next 16.4.1 / React 19.3.0 / TypeScript 7.0.2, `apps/studio/client` React 19.3.0 / Tailwind 4.3.3 / TypeScript 7.0.2 (läst i respektive `package.json` på `main` db14eb796). Det som skiljer är ikon- och primitivpaketen nedan. Inga nya tunga beroenden utan Jakobs ja.

| Paket | I dag | Förslag | Varför |
| --- | --- | --- | --- |
| `lucide-react` | 0.544 (studio, client), 0.454 (web) | en version i alla tre, samma som Studio | samma ikon ser likadan ut på alla ytor |
| `@radix-ui/react-*` | åtta separata paket i client, fyra i studio, ett i web, olika versioner | samma versioner överallt; överväg samlingspaketet `radix-ui` när versionerna är lika | en källa för primitiver (dialog, meny, flikar, select, tooltip) |
| `cmdk`, `sonner` | bara studio (partnerportalen) | även Admin-klienten i stället för egen `command.tsx`/`toast.tsx` när kitet delas | en palett och en toast |
| `recharts` | 3.10 i studio och client | behåll | diagrammen i Översikt och Rapporter |
| `@xyflow/react` | client (klippkartan) | behåll, bara i Klipp | tung men bär kartan |
| `tailwindcss` | 4.3.3 i client och web sedan #910; `tw-animate-css` 1.3.3 i båda | behåll; `tw-animate-css` tas bort om ingen klass används | en byggkedja |
| `class-variance-authority`, `clsx`, `tailwind-merge` | client, studio, web | behåll som kitets grund | små, redan i bruk |
| Formulär | egna fält (`form.tsx`), inga bibliotek | ingen ändring; inget react-hook-form/zod utan Jakobs ja | formulären är små |
| Tabeller | egen `data-table.tsx` | behåll | täcker sortering, filter, tomläge |
| `@d-id/client-sdk` | studio | följ konsumenterna; talkedjan är pausad | bort om ingen aktiv konsument |
| Gemensamt kit | fem uppsättningar (F13) | `packages/ui/` får kitet (knapp, chip, flikar, dialog, kort, tomläge, sidmall) som Admin, partner, lobby och webb importerar; tokens redan där | R6 |

## 6. AI: modeller i dag och förslag

Vad som används i dag, läst i kod:

| Knapp | Leverantör och modell | Var | Kostnad (ungefär) |
| --- | --- | --- | --- |
| Skapa med AI: bakgrund | OpenAI Responses API: `gpt-6.1-sol` (resonemang `xhigh`) skriver prompten och anropar bildverktyget med renderaren `gpt-image-2.5-sunburst`; 1920×1088 → beskärs till 1920×1080; 1–3 förslag; `CROUPIER_AI_IMAGE_ENABLED=1`, dygnsgräns 12 | Material › Bakgrund; Dealer Studio; Spelbord › Utseende (länk) | ca 0,21 USD per bild i hög kvalitet |
| Skapa med AI: bord | samma kedja med `action: edit` mot en SVG-mall ritad efter dealerns filmade landningar; servern skär ut bordets silhuett och ritar rutorna | Material › Bordsgrafik; Dealer Studio | som ovan |
| Stol | ingen AI-väg; bara uppladdning med V3-manifest | Dealer Studio | – |
| Bakgrundsanimation | ingen modell: procedurella effekter (`light-glow`, `light-variation`, `dust`, `daylight`) och `motion-clip` = ett eget uppladdat videoklipp | Miljö › Lager och placering › Bakgrundsupplevelse | – |
| Skapa material (Dealer Forge) | Runway: `gen4_image` (stillbilder 5–8 credits), `wan3` image_to_video (10–20 credits/s), `gen4_turbo` (5 credits/s, 720p vila/reaktioner), `gwm1_avatars` (läppsynkat tal); priser kontrollerade 2026-10-12 | `dealer-forge-service.mjs`; ingen Admin-knapp monterar generering i dag | 1 credit = 0,01 USD |

Förslag bakom samma knappar (en provgenerering per modell om den kostar under 1 USD, annars bara koppling och förslag):

| Behov | Förslag | Kostnad per prov | Vad som krävs |
| --- | --- | --- | --- |
| Bakgrund och bord | behåll `gpt-image-2.5` (enligt tredjepartslistor i november 2026 OpenAI:s aktuella bildmodell; 1.5 och 1 Mini uppges pensioneras 1 december 2026); lyft renderaren till en miljövariabel per roll så Jakob kan byta utan kod | ca 0,2 USD | ingen ny nyckel |
| Stol | samma kedja som bordet: en SVG-mall för stolens plats bakom dealern ur den filmade profilen, `action: edit`, manifest skrivs av servern | ca 0,2 USD | ny mall i `filmed-table-template.mjs`-stil |
| Bakgrundsanimation | generera ett 5 s sömlöst loopande klipp från den valda bakgrundsbilden (första = sista bildruta) och registrera det som `motion-clip`: först Runway `gen4.5` image_to_video (12 credits/s, klient och nyckel finns), som alternativ Google Veo 3.1 Fast (0,15 USD/s) eller Kling 3.0 (0,07 USD/s) om Jakob vill ha en andra leverantör | 0,60 USD (Runway), 0,75 USD (Veo), 0,35 USD (Kling) | Runway: bara kod; Veo/Kling: ny nyckel och miljövariabel (Q8) |
| Dealer Forge | uppdatera prislistan (gen4.5 finns, gen4_turbo kvar) och visa modell och pris i dialogen innan jobbet beställs; ingen ny generering utan Jakobs ja | – | prisverifiering mot docs.dev.runwayml.com |

Källor att verifiera före byte: OpenAI:s pris- och modellsidor, `docs.dev.runwayml.com/guides/pricing/`, Googles Veo-dokumentation. Tredjepartslistor från november 2026 är underlag, inte kvitto: [GPT Image-översikt](https://en.wikipedia.org/wiki/GPT_Image), [OpenAI-bildpriser](https://costgoat.com/pricing/openai-images), [Runway Gen-4.5](https://www.therundown.ai/tools/runway-gen-4-5), [Runway API-priser](https://www.eesel.ai/blog/runway-ai-pricing), [image-to-video-jämförelse](https://fal.ai/learn/tools/best-image-to-video-apis-2026), [Arena-leaderboard](https://arena.ai/leaderboard/video/image-to-video).

## 7. Versioner och parning

Fem versionsbegrepp finns: Dealer Studio-versionens `sequence`, materialets `assetVersion`, bolagets tilldelning (`packageRevision`), spelbordets publicering (journalen) och projektutkastets `revision`. Målbilden visar dem på tre ställen och ingen annanstans: Dealer › Miljö (dealerns versioner och deras material), Bolag › Versioner (vad varje publicerad tilldelning bar), Spelbord › Historik (vad spelaren fick, med V3-kontrollens chip Uppmätt/Avvikelse/Ej verifierad per del). En parning är alltid dealerversion + bakgrund + bord + stol + geometri; en ändrad del ger en ny miljöversion, aldrig en ändrad gammal.

## 8. Kretslopp: läsande kontroll för UI-reglerna

Reglerna i avsnitt 1 flyttar till designguiden `docs/design/README.md`, som kommer med PR 7 (#927, öppen); tills den är mergad är detta dokument registret. En läsande kontroll, `tools/check-ui-rules.mjs --json` (också i #927), varnar (aldrig fel) med `file:line` när en vy bryter mot en regel. Den registreras genom orkestratorn i kretsloppsagentens `tools/kretslopp-policy.json` och körs av `tools/check-all.mjs` (kretsloppets PR #918, öppen 4 november; tills den är mergad körs kontrollen för hand). Kontrollen varnar och låser inte: AGENTS.md förbjuder planer att låsa menyantal och layout, så gränserna nedan är Johns regler som varningar, inte prov som fäller.

| Regel | Vad kontrollen läser |
| --- | --- |
| R1 | fler än en `variant:'primary'`/`variant="primary"` per vy, där en vy är sidans eller flikens JSX-gren (`tab==='…'`-grenar och dialoger räknas var för sig), inte per fil |
| R2 | chips, flikar och nivåväxlare utan `h-10`/40 px i kit, tabs och partner-CSS |
| R3 | texterna "kommer snart", "kommer senare", "inte ansluten ännu" i synlig text |
| R4 | fler än fem grupper i `adminNavigationGroups` eller en grupp utan länkar (antalet under fem styrs av Q2, inte av kontrollen) |
| R7 | gamla ord: delegeras till kretsloppsagentens kommande `tools/check-terminology.mjs` (#918) i stället för en egen lista |
| G1 | `seatWindow` i `services/game/public/shared-room-layout.mjs` ger inte exakt tre platser på mobil; `index.html` har överlägg som saknas i en tillåtelselista |
| G6 | `available()` i `shared-room-controller.mjs` ger `act` eller `insurance` utan villkor på `leaving` |

## 9. PR-ordning

| PR | Vad | Vem | Prov | GitHub-PR och läge 4 november |
| --- | --- | --- | --- | --- |
| 1 | Detta dokument + rad i `docs/README.md` | UI/UX | dokumentkontroll | #914, öppen |
| 2 | Admin: fem grupper, Material och Konton som egna sidor med redirects, dealernavets flikar och steg (4.2), Spelets utseende bort och spelbordets flik döpt Materialval, Bolag › Versioner, en primär per vy, Publicera-knapparna samlade, klippkartans Sceneditor-panel bort (en editor under Miljöer), gamla ord bort ur Admin-texter, Hjälp läser menyn. Från `main`. | UI/UX | `apps/studio/test/admin/*`, `client/admin/lib/*.test.mjs`, `test/navigation`, browserprov i CI | #921, öppen |
| 3 | Admin: Miljö/Material-sidorna (4.3) med V3 först och V2 som Äldre, en editoringång, Bolag › Versioner och Spelbord › Historik med parning (4.4, 7), ärliga tomlägen (F20). Datamodellsteg enligt Q4/Q5 görs av/med Kevin-agenten. | UI/UX | scenes-/companies-prov, `test/presentation/layout/*` oförändrade | inte påbörjad |
| 4a | AI, Admin-knappar (6): Skapa med AI för stol i Material och Miljö, "Skapa bakgrundsloop" bakom bakgrundsupplevelsen, modell och pris synliga före beställning; egen biljettnyckel för bakgrundsloopens biljetter (#931 härleder den ur `RUNWAY_API_KEY`, godtagbart medan funktionen är av som standard) | UI/UX | dialog- och sidprov | inte påbörjad |
| 4b | AI, server (6): renderare per roll i env, stolmall i `filmed-table-template.mjs`-stil, image-to-video → `motion-clip` via Runway-klienten, Forge-prislista; högst ett prov per modell under 1 USD (Runway-loop 0,60 USD, stol 0,20 USD; Veo/Kling bara som förslag) | UI/UX | `ai-background-api`-prov, env-register | inte påbörjad |
| 5 | Partnerportalen enligt N2 (4.5) | underagent A (Opus, hög) | `apps/studio/test/operators/partner-*`, access-prov | #926, mergad 2026-11-04 |
| 6a | Klient: lobby (G9-kortet), startsida, spelarsidor och spelets överlägg (4.6, 4.7 utom servern): G1–G5, G7, G8, F15:s klientdel, F16 bakom flagga. Från `main`. | underagent B (Opus, extra hög) | `apps/web/test`, `test/rooms/shared-room-*`, browserprov | #930, öppen |
| 6b | Server: `coordinator.mjs` avslutar en lämnande/frånvarande spelares händer med automatisk Stå (G6, Jakobs ja), egna coordinator-prov för `LEAVING`; rör inte pengar | underagent B eller UI/UX, egen liten PR | `test/blackjack/*` | #924, mergad 2026-11-04 |
| 7 | Gemensamt kit i `packages/ui`, tokens i lobby/webb, ljust/mörkt, tillgänglighet, 40 px, `check-ui-rules.mjs` (8) | underagent C (Opus, hög) | `test/presentation/theme/ui-tokens.mjs`, kit-prov, browserprov kontrast | #927, öppen; bär designguiden `docs/design/README.md` och `tools/check-ui-rules.mjs` |
| 8 | Raderingsmodellen (4.8) efter Q7; serverdelar samordnas med Kevin-agenten | UI/UX + Kevin-agent | lifecycle-prov | inte påbörjad; väntar på Jakobs bekräftelse av Q7 |

Varje PR: egen worktree `.worktrees/<namn>` på `jakob/claude-<namn>`, hookar, riktade prov + Admin-klientens prov, `/code-review medium`, PR mot `main` som klar, ingen merge av uppdraget själv, inga moln- eller produktionsändringar. Skärmbilder åt Jakob läggs i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/ui-ux-1103/`.

## 10. Frågor till Jakob

Besvarade 4 november genom orkestratorn med Jakobs mandat: förvalen nedan gäller, med två tillägg: Q8 nej till Veo och Kling (inga nya nycklar, bara förslag) och G6:s serverändring i `coordinator.mjs` är godkänd som egen liten PR med egna prov.

| # | Fråga | Förval om inget svar |
| --- | --- | --- |
| Q1 | Får `illustration` heta **Lobbybild** i UI? Besvarad av ordlistan (`docs/TERMINOLOGI.md`, Material): Lobbybild. | ja |
| Q2 | Fem grupper som i 4.1 (Översikt, Innehåll, Bolag, Konton, Scoutgaming)? Eller behåll dagens tre och tolka Johns regel som högst fem? | fem enligt 4.1 |
| Q3 | Material på egen adress `/admin/material` och Konton på `/admin/accounts` (gamla adresser omdirigerar)? | ja |
| Q4 | V2-miljöer (`project.lanes`): visas som Äldre miljöer tills spelborden flyttats till V3, eller tas bort nu? Vem gör datamodellsteget V3-version → spelbordets bindning (Kevin-agenten)? | Äldre tills flytt; Kevin-agenten äger datasteget |
| Q5 | Ett materiallager: flytta `layerAssets` in i V3-biblioteket (server, Kevin-agentens område) och kräva manifest eller servermätning vid all uppladdning? | ja, i PR 3/Kevin |
| Q6 | Partnerportalen: lägga till Dealers som läsvy och döpa Ekonomi till Rapporter, enligt Johns skiss? | ja till båda |
| Q7 | Raderingsmodellen i 4.8: 24 h ångra i stället för papperskorg, spärr B, ID:n återanvänds aldrig, för alla sex objekttyper, med dagens serverspärrar och bevarad historik? | ja (exekutorns förval, Jakob bekräftar) |
| Q8 | AI-prov: ett bakgrundsloopklipp med Runway gen4.5 (0,60 USD), en stol med gpt-image-2.5 (0,2 USD)? Nya leverantörer (Veo, Kling) med nya nycklar? | Runway och OpenAI ja; nya leverantörer nej |
| Q9 | I spelet: dealerväljare, versionsväxlare och kassan med kortfält, ska de bara visas för personal/demo, eller tas bort ur spelarens vy? | bara personal/demo |
| Q10 | Skapa demo (`/admin/demo`) behålls som genväg från Översikt och Bolag? | ja |
| Q11 | Startsidan: är den en marknadssida för bolag eller spelarens ingång? Ska "Se videon" och den externa Scout Gaming-länken vara kvar? | spelarens ingång; video och extern länk sekundära |
| Q12 | Spelarkonton till gruppen Konton nu, eller vänta till steg F (spelare per bolag)? | nu, med texten "alla bolag tills vidare" |
| Q13 | Designguide på `docs/design/README.md` som hem för reglerna och kretsloppskontrollen? | ja; guiden kommer med #927 |

## 11. Gränser

Rörs inte av UI/UX-uppdraget: `apps/studio/lib/dealers/*`, `packages/presentation/*` (Kevin-agenten; klippassning v44, tyst gestklipp, uppladdningsassistenten), geometrin enligt G5 (dealerflödesagenten: `packages/presentation/runtime/game-overlay-layout.mjs`, `services/game/public/card-presentation/`, `services/game/public/local-presentation.mjs`, `apps/studio/components/blackjack-scene-placement-editor.tsx`, mobilgeometrin i dealerflödets fas 2), regelkärnan (`round.mjs`, `core.mjs`), slump, saldo. Bordslogiken i `services/game/games/blackjack/table/coordinator.mjs` är utanför regelkärnan men ändras bara för G6 och bara med orkestratorns ja. Ändringar i de övriga filerna beställs via orkestratorn. Platsmarkörens och insatsrutans utseende i `shared-room-view.mjs`, `shared-room-layout.mjs` (bara utseende och placering på punkter layouten redan ger) och `styles.css` är UI/UX:s. Redirectkartan i `admin-workspace-routes.mjs` utökas, aldrig krymps.
