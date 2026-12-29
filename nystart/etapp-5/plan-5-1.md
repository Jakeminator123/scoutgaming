# Förplan 5.1: format, scen i 3D och scenytan

**Slutsats:** tretton PR:er och tolv små förarbeten tar delen från ett tomt bord till en hel hand, med docka och med film, i samma scen. Bordet, dealern och korten behöver varken inloggning, databas eller etapp 4 och kan börja direkt. Utvecklaren ser allt på en sida, `/studio/4-gra-studio`, och valen följer med i adressen. Spelarens bord väntar inte på delen, eftersom förplan 5.2 bygger ett platt bord först. Filmformatet fungerar på dator (mätt). En riktig telefon återstår, innan filmkoden skrivs.

> **[dorrar-5.md](dorrar-5.md) gäller före den här planen.** Texten är rättad mot de tre andra förplanerna i etapp 5 och mot etapp 4:s `dorrar.md`, som den såg ut 29 december 2026 klockan 21.44.

| Tre saker att veta | |
|---|---|
| Beställt av etapp 4 och inlagt i dess förplaner | Händelser för delning, dubbling, titt och försäkring, och ett fast nummer per hand (steg 6). Slaget `filmklipp` och en publik adress för filer (steg 5). Värdet `public` i `studio.assets.store` (steg 1) |
| Bordet blir för långsamt med provtalen | En giv till sju platser tar 52 s med 4,0 s och 3,0 s. Förslag: 4,4 s och 1,28 s, som ger 24,9 s (räknat) |
| Kräver ägarens ja | Ett privat och ett publikt fillager i molnet, och paketet `@vercel/blob`. Till dess läser samma dörr ur en lokal mapp |

Inget är byggt eller kört i repot. Tal är **mätta**, **räknade** (ur filerna) eller **skattade**. Källor: casino, games (kopian), facit (gamla koden på `09a3002b`) och stommen. Vissa källfiler har personnamn i filnamnet; de skrivs om här och får nya namn. Rättad efter tre granskningar och efter filmprovet 29 december; `slut-5.json` säger vad som ändrades och varför.

**Namntvätt före första committen.** Repot är publikt och historiken skrivs inte om. Games figurmodell har ett verkligt förnamn på 27 rader i 5 filer, och casinos förlagor har samma sak i `sko-och-lada.ts`, `rum.json` och `scen.mjs` (mätt). I F5, F9, F10, 1, 2, 3a, 3b och 5a gäller därför samma ordning:

1. Tvätta kommentarer, prov, id:n och licenstexter innan den första committen.
2. Kör ledarens lokala namnlista, som ligger utanför Git, mot hela ändringen **och mot de bakade filerna**. 8 av 72 bakade klipp bär ett namn i sitt id (mätt i sidoprovet). Kravet är noll träffar.
3. Granskaren skriver i PR:en att det är gjort. Ingen maskin i repot kan pröva det, eftersom listan själv vore en läcka.

Ur `rum.json` följer bara bildens källa, licens, ljus och horisont med, aldrig leverantörens uppdragsnummer (`task`, `filmTask`).

## 1. Vad delen levererar, och vad ägaren kan se och klicka på

| Efter PR | Syns var | Det går att klicka på |
|---:|---|---|
| 1 | Provsidan, på datorn eller på telefonen i samma nät | Bordet i 3D. Byt filt. Välj bakgrund: **Grön**, **Studio** eller en egen färg |
| 2 | Provsidan | Den neutrala dealern står vid bordet. Välj en rörelse, spela, pausa, stega. Byt Dator, Telefon, Enkel |
| 2b | Provsidan | Kort som ligger, vänds och samlas in |
| 3b | `/studio/4-gra-studio` | Samma bord i studion. Välj bakgrund, bord, sko och slask. Casinos alla rum finns, åtta visas och resten under *Visa alla*. *Lägg till* en egen bild eller färg. Skicka länken, och den andre ser samma scen |
| 4 | Samma sida | Välj *Film*. *Prova egna filmklipp* från datorn, och se dem dela kort över bordet |
| 5a | Bolagets yta | Tre färdiga scener med olika rum och filt att välja mellan för ett spel |
| 5b, 5c | Studions steg 4 | Klicka ett kort, och dealern delar det. Se vad som saknas. Efter 5c också hand 3 och 4 |
| 6a, 6b | Samma sida | *Spela en hel hand*, med docka eller film. Klicka ett moment och byt klipp. Lyssna |
| 7 | Samma sida | *Prova egen docka*. Ett besked i klartext om filen duger. Eget bord, sko eller slask |
| 8 | Samma sida, och spelarens bord | Samma hand med en neutral filmdealer |

**Provsidan** ligger i `prov/klick`, utanför lagren. Den startas med ett kommando, byggs aldrig av Vercel och följer inte med till spelaren. Med `--telefon` går den att öppna från en telefon i samma nät. Den finns för att PR 1 och 2 annars skulle vänta på inloggning och databas utan skäl. Den ligger inte på webben, eftersom dockans 3D-fil inte får ligga i Git och det publika fillagret väntar på ägaren.

**Bilder i varje PR** är artefakter från CI-jobbet, inklistrade i beskrivningen. En `.png` i Git fälls av `verktyg/repo.ts`.

**Avgöranden**

| # | Val | Skäl |
|---:|---|---|
| 1 | Studions app, inloggning och femstegslista byggs av 5.0 (PR 4). Den här delen lägger in sidan för steg 4 och dess rutter | En ägare per fil. `scenytan.md` räknade skalet hit |
| 2 | Bordet blir **en** lätt 3D-fil, inte casinos bord som ritas av 998 rader kod | En väg i stället för två. Bara filtens färg och tryck hämtas ur `scenen/bord.ts`. Avviker från `scenytan.md` |
| 3 | `visning/scen3d` läser varken `spel` eller `visning/utseende`. Färger skickas in | Ingen ny syskonregel i `granser.json` |
| 4 | Databasändringen är en ny fil, `060`, inte en ändrad grundfil | Steg 1 låter grundfilen skrivas om till etapp 7, men då måste varje databas läggas in på nytt, också den i molnet. Steg 3 till 7 har numren 010 till 059, och steg 8 tar numren efter `040`. Ledaren delar ut numret |
| 5 | Provrundan räknas på servern i `spel/blackjack/spelbord/provhand.ts` | `karna` är stängd för andra paket, och det dolda kortet får inte nå webbläsaren ens i studion |
| 6 | Verktygen körs som kommandon på utvecklarens dator i etapp 5 | De blir jobb i etapp 6. Koden ligger redan på rätt plats |
| 7 | Täckning visas i **handlingar**, inte i klipp | De 87 klippen i standard-1 är omkring 69 olika handlingar, eftersom 17 är vilor (räknat, med bedömning av vad som är samma handling) |
| 8 | `cn` och `postcss` görs av 5.0 | 5.0 tar båda raderna |
| 9 | *Grön* och *Studio* är egna val och ligger först i listan. Alla 20 panorama i casino och de två byggda rummen tas in; åtta visas, resten under *Visa alla* | Ägaren bad om den gröna, studion och alla andra. Alla 20 har källa och licens i registret: 11 är fria (CC0) och 9 egna (räknat) |
| 10 | Fyra filtar, ett grönt bord, två skor, två slaskar. Stolen är ingen valrad förrän det finns två, och ljuset följer bakgrunden | Casino har fem skor och fem slaskar, men de målade syns rätt bara från en kamera. Ett val med ett svar är inget val |
| 11 | Valen ligger i adressen: dealerslag, bakgrund, bord, sko, slask och moment | En omladdning och en skickad länk ger samma scen, utan databas. Egna filer följer inte med, och sidan säger det |
| 12 | Startinnehållet läses in av dealerworkern med bara rollen `studio`. Konton, tilldelning och publicering görs av ett eget demokommando i `prov/klick` (5.2 PR 2b) | Dealerworkern ska enligt målbilden aldrig se konton, pengar eller spel, och koden följer med i containern i etapp 6 |

## 2. Skärmar och format

### Skärmen `/studio/4-gra-studio`

En sida, sju platser. Varje del är en egen fil, så att två PR:er inte skriver i samma. PR 3b lägger alla sju, de fem sista tomma. **Synligt från början:** dealer, bakgrund, bord, sko, slask och en stor knapp, *Spela en hel hand*. Allt annat ligger hopfällt under *Visa mer*.

| Del | Det man ser | Synlig | Förlaga | Ny fil under `ytor/studio/app/4-gra-studio/` | PR |
|---|---|---|---|---|---:|
| Vänster: välj | Docka eller Film, bakgrund, bord, sko, slask. Allt förvalt. *Lägg till* vid bakgrund och bord | Ja | casino `scenen/nycklar.ts:144-156` | `valj.tsx`, `lagg-till.tsx` | 3b |
| Mitten: scenen | Samma kod som i spelet. Dator, Telefon, Enkel | Ja | casino `studion/webb/Scen.tsx` | `scen.tsx` | 3b |
| Nederst: spela | *Spela en hel hand*. Under *Visa mer*: tolv färdiga händer, stega, halv fart | Knappen | casino `studion/sidor/components/spelet/SpelView.tsx` | `spela.tsx` | 6b |
| Nederst: korten | Plats 7 till 1, kort 1 till 7, hand 1 till 4, dealerns kort, titta, dela, samla | Visa mer | casino `scenen/kontrollplatta.ts:119-206` | `korten.tsx` | 5b |
| Höger: rundan | Moment för moment, klippen som passar, *Förval* och *Välj bort*. Det som saknas under | Visa mer | casino `SpelView.tsx:1205-1258` | `rundan.tsx`, `tackning.tsx` | 6b, 5b |
| Ruta: egna filmklipp | Välj filer. Listan säger vad varje klipp är. Vad som saknas kommer med 5b | Knapp | casino `lagret/filmregister.ts:161-170` | `prova-film.tsx` | 4 |
| Ruta: egen docka | Ett av fyra besked | Knapp | casino `dockan/editor/glbprov.ts` | `prova-docka.tsx` | 7 |

- **Dealerslagen** står i en lista, `dealerslag.ts`, som 3b skapar med *Docka*. PR 4 lägger till *Film* i en egen fil och når scenen bara genom listan. `scen.tsx` ägs av 5b efter 3b.
- **Adressen** bär valen (`?dealer=&bakgrund=&bord=&sko=&slask=&moment=`). Ett okänt värde ger förvalet och en rad som säger det.

### Studions rutter i steg 4

| Väg | Skydd | Rätt | Tar emot | Dörr | PR |
|---|---|---|---|---|---:|
| `GET /studio/api/halsa` | `oppen`, läs | – | – | ingen | 5.0 PR 4 |
| `POST /studio/api/provrunda` | `skyddad` scout, utvecklare | `innehall.lasa` | En av de tolv händerna, eller en kortföljd ur en fast lista. Aldrig fri text | `spel-blackjack/spelbord/provhand`. Svaret byggs av `synligtLage` och `synligPresentation`, så att ett nytt fält aldrig kan bära det dolda kortet | 6a (dörren), 6b (rutten) |
| `GET /studio/api/fil/[id]` | samma | `innehall.lasa` | Filens id. Bara slaget *rörelse* lämnas ut | `lasFil`, det privata lagret, `filsvar` | 7. Spåren till *Prova egen docka* |

Provet *varje adress mot varje kontotyp* körs mot alla tre: spelare, bolag och ett konto med bara vyn Chef får nej. Publika filer har ingen rutt; de hämtas från filernas värd. Lokalt lämnar `prov/klick` ut mappen på en egen adress, så att ingen yta får en rutt som bara gäller på en utvecklares dator.

**Ord på skärmen**

| Skriv | Skriv inte |
|---|---|
| Prova egen docka (hjälptext: en fil som slutar på .glb) | GLB, rigg, mesh, UV |
| Det här saknas: *kort 5 till plats 2* | täckning 83 av 87, ankare, handling |
| Dockans armar passar inte våra rörelser. Den kan stå här, men inte dela | leder saknas, bind-pose |
| Dator, Telefon, Enkel | LOD, profil, trianglar |
| Provas bara här. Inget sparas | utkast, session |

Orden till höger läggs i den gemensamma ordlistan (`visning/utseende/ordlista.ts`, 5.0 PR 1), som ett prov läser.

Uppmätta tal (trianglar, storlek, bilder per sekund) ligger under *Mer om filen*, hopfällt.

**De fyra beskeden för en egen docka**

| Filen | Besked | Det händer |
|---|---|---|
| Standardens skelett | *Klar att dela kort* | Spelar hela handen |
| Annat skelett, egna animationer | *Kan röra sig, men inte dela kort* | Spelar sina egna animationer |
| Inget skelett | *Kan bara stå här* | Står stilla. Listar vad som saknas |
| Trasig, över 96 MB, eller hämtar från en annan adress | *Filen går inte att öppna* och skälet | Den förra dealern står kvar |

### Format i `innehall/`

Varje slag har samma inre form: `format.ts` (typer), `kontroll.ts` (rena prov), `lagring.ts` (databasen), `prov/`. Dörrar: `./format` och `./kontroll` får nå webbläsaren, `./lagring` aldrig. Format och kontroll för bord, bakgrund och scen kommer i F9, lagringen i 3a.

| Slag | Vad formatet säger | Förlaga | Ny plats | PR |
|---|---|---|---|---:|
| Bord | **Måtten**: sju platser, kortens lägen för hand 1 till 4, kort 8 och senare, dealerns rad till tolv kort, skons mynning, slaskens ficka, kamera. Utseende: filt, tryck, trä. Tillbehör: sko, slask, stol | **Kortens platser:** games `spel/blackjack/placering.ts` och `kortlagen.ts` för hand 1 och 2, och dealerns rad i `spel/blackjack/level-2.ts:47-57`. **Inte** `LIVE.cards` i games `rorelser/rigg/standarden/table-live.ts`: det är casinos platser. Hand 3 och 4 räknas om med casinos sökregel (casino `standarden/table-live.ts:430-496`). **Övriga mått:** games `table-live.ts` (566), casino `scenen/geometri.ts` (254), `sko-och-lada.ts` (802) | `innehall/bord/{format,matt,kontroll,lagring}.ts` | F9, 3a |
| Bakgrunder | Slag: färg, studio, rum, platt bild. Källa och licens krävs för en bild | casino `scenen/rum.json`, `rum.ts` (398) | `innehall/bakgrunder/` | F9, 3a |
| Personer | Namn bara i databasen. Startinnehållet har ingen person | datamodellen | `innehall/personer/` | 5a |
| Rigg | Leder, mimik, handprofiler i JSON. Figurmodellen och bakningen som egna dörrar: `./figur`, `./baka` | games `rorelser/rigg/`, `telefonprov/games/baka.ts` | `innehall/rigg/` | F5, F10 |
| Rörelser | Spår ruta för ruta, ankare vid start och slut med version, släppruta | games `rorelser/`, `bank.json` (215 spår, 13 754 rutor, räknat) | `innehall/rorelser/` | F10, 5a |
| Dockor | Original, två lätta varianter, bakade rörelser. Uppmätta gränser: 100 000 trianglar, bilder 2048, 3 MB | casino `studion/entre/verktyg/dealer.mjs` (167), games `produktion/dealerglb.ts` (95) | `innehall/dockor/`, `./latt` | F10, 5a |
| Rörelsescheman | Vägen för varje handling, som TypeScript. Typen `Moment`. Täckning som en funktion | games `spel/blackjack/rorelseschema.json` (215 rader, räknat), casino `dockan/rorelseschema.ts` (266) | `innehall/rorelsescheman/`, `blackjack/standard-1.ts` | F6, 5a |
| **Filmklipp** (nytt slag) | Klipp med ankare, släppruta, kortspår med fyra hörn per ruta, utsnitt, rättighet. Aldrig kortets valör | casino `lagret/filmregister.ts` (1 200, bara fälten) | `innehall/filmklipp/` | 4 |
| Scener | Dealerslag (docka, film eller **stillbild**), bord, bakgrund, sko, slask, stol, ljus, stillbild. `provaScen` | casino `scenen/nycklar.ts` (334) | `innehall/scener/` | F9, F7, 3a, 5a |

**Filerna**

| Fil | Innehåll | Lager |
|---|---|---|
| Lätt docka | GLB, bilder i WebP, meshopt | Publikt |
| Bakad rörelse | Egen liten fil per docka och rörelse: ledernas vridning, kortets läge, mimik. 422 byte per ruta packad (mätt) | Publikt |
| Filmklipp | MP4, bilden överst och masken under, 24 bilder/s, högst 8 704 makroblock, till exempel 1152 × 960 för bilden (filen 1152 × 1920). 0,43 MB per klipp (mätt), alltså omkring 37 MB för 87 klipp (räknat) | Publikt |
| Kortspår | Fyra hörn per ruta och kortets dragnummer | Publikt |
| Original och tung docka | – | Privat |

Den bakade filen packas i bakningen och packas upp med webbläsarens egen funktion. Valet bekräftas med en mätning i F10.

### `visning/scen3d`

| Fil | Gör | Förlaga (rader, räknat) | PR |
|---|---|---|---:|
| `scen.ts` | Scen, kamera, ljus, tre lägen, tappad grafik | casino `studion/entre/scen.mjs` (359), `scenen/scen.ts` (702) | 1 |
| `bord.ts`, `bakgrund.ts`, `studio.ts` | Bordet med filt, bakgrundens fyra slag, den grå studion | casino `scenen/bord.ts` (delar av 998), `rum.ts` (398), `dockan/editor/rum.ts` (155) | 1 |
| `platser.ts` | Punkt på bordet till punkt på skärmen | casino `scenen/geometri.ts` | 1 |
| `dockspelare.ts` | Bakade rörelser, mjuk övergång, vila | casino `studion/entre/scen.mjs` | 2 |
| `kortlager.ts` | Kort, baksidor, marker, vändning. Under filmen, i 3D vid dockan | casino `studion/sidor/lib/{spelbild,kortvila}.ts` (135 + 24) | 2b |
| `tillbehor.ts` | Sko, slask, stol | casino `scenen/sko-och-lada.ts` | 3b |
| `filmspelare.ts` | Två videoelement, mask, övertoning, väktare på 3 s | casino `studion/entre/giv.mjs` (59), `scenen/film.ts` (593) | 4 |
| `valjare.ts`, `trappa.ts` | Klipp för en väg. Saknas ett: närmaste variant, kast, kortet lagt direkt | casino `filmen/spel/{vagvaljare,serieval,viloschema}.ts` (287 + 28 + 28), `studion/server/kast.ts` (35), `dockan/kropp/vilval.ts` (64) | 6a |
| `ljud.ts` | Kortljud, av från start | casino `studion/sidor/lib/spelljud.ts` (62) | 6b |

**Tre regler för filmspelaren, ur filmprovet på dator (mätta):**

| Regel | Skäl |
|---|---|
| Hämta nästa klipp tidigt, men ställ fram det omkring 0,75 s före skarven | Då blev skarven 42 ms, en vanlig ruta. En sekund före eller tidigare gav oftast omkring 260 ms |
| Rita allt en gång innan filmen startar, också ett kort | Annars stod filmen still 279 till 997 ms när det första kortet syntes, vid strypt processor |
| Utsnitt eller stående bild, aldrig hel bild | Hel bild ligger över 8 704 makroblock, som en telefon inte måste klara |

### I `spel/blackjack`

| Fil | Gör | Förlaga | PR |
|---|---|---|---:|
| `kontrakt/handlingar.ts` | Listan över dealerns handlingar, och vilka som krävs | casino `dockan/rorelsekatalog.json` | F6 |
| `kontrakt/hand.ts` | Handens summa, flyttad ur `karna` så att klienten får läsa den | etapp 4 steg 2 | F6 |
| `kontrakt/tider.ts` | Provtalen byts mot räknade | se avsnitt 6 | F8 |
| `klient/valj-rorelse.ts`, `moment.ts`, `vilosignal.ts` | Händelser till moment, variant, komma ikapp, när dealern vilar | casino `filmen/spel/spelordnare.ts` (437), ordningen i `studion/server/spel-routes.ts:385-552` | 6a |
| `spelbord/provhand.ts`, med egen dörr `./provhand` | En färdig kortföljd genom riktiga regler, med det dolda kortet borttaget. Egen dörr, så att studion slipper koordinatorn och planboken | ny | 6a |

## 3. Rad för rad ur flyttlistan

Flyttlistan har fyra rader för etapp 5 steg 1 (räknat). Alla har en ägare.

| Dagens fil (rader) | Ny fil | Sätt | PR | Not |
|---|---|---|---:|---|
| `packages/shared/image-signature.mjs` (99) | `grund/filer/bildform.ts`, med egen ren dörr `./bildform` | Flytta | 3a | Används av *Lägg till* i webbläsaren och av startinnehållet. SVG nekas (KRAV 3). JPEG och sidor över 4096 nekas i dag (rad 80-84); gränserna vidgas för rummens bilder |
| `packages/studio-registry/server/runtime-object-lifecycle.mjs` (30) | `grund/filer/pekare.ts` | Skriv om | 3a | Raden låses när en ny pekare sparas, och en raderad fil nekas. Raderingsjobbet kommer i etapp 6 steg 3 |
| `packages/presentation/contracts/dealer-identity.mjs` (39) | `innehall/dockor/kontroll.ts` | Skriv om | 5a | Namnlistorna utgår. Kvar: fast form och reserverade namn. Databasen hindrar återbruk |
| `apps/admin/client/lobby/lib/utils.ts` (6) | `visning/utseende/klassnamn.ts` | Skriv om ur casino `cn.ts` | 5.0 PR 1 | Görs av 5.0, inte här |

**Rader på andra steg som möter den här delen**

| Dagens fil | Ägare | Gräns |
|---|---|---|
| `apps/web/postcss.config.mjs` | 5.0 | – |
| `packages/presentation/runtime/game-overlay-layout.mjs` | 5.2 PR 3 | Tryckytorna där. Punkten på skärmen kommer ur `visning/scen3d/platser.ts` |

**Ur games och casino, utanför flyttlistan**

| Källa | Ny fil | Sätt | PR |
|---|---|---|---:|
| games `rorelser/rigg/{glb,bordskontakt,armbagslyft,fingergrepp,individuell}.ts` (182, 220, 75, 46, 94) och `rorelser/rigg/dockan/kropp/{figure-model,doll,hand-rule,hand-pose,armbage,korttumboj,fingertopp}.ts` (1 179, 207, 187, 5, 67, 60, 36) | `innehall/rigg/`, `innehall/rigg/figur/` | Flytta med prov, efter namntvätten. Måtten läses ur `innehall/bord/matt` i stället för två egna kopior | F5 |
| games `rorelser/rigg/dockan/kropp/persondockor.ts` (9) | – | Följer inte med. Listan är nycklad på person | – |
| games `spel/blackjack/rorelseschema.json` | `innehall/rorelsescheman/blackjack/standard-1.ts` | Skriv om till TypeScript. Nio id:n har ett personnamn och får nya | 5a |
| games `produktion/dealerglb.ts` | `innehall/dockor/latt.ts` | Bind om. Klipplistan skickas in, en fil per rörelse. Får ett läge för docka: `person:true` är inskrivet i dag, och utan ändring går den neutrala dockan inte att baka (provat) | F10 |
| casino `studion/entre/verktyg/dealer.mjs` | `innehall/dockor/latt.ts` | Bind om. Tre antaganden bort: första delen är kroppen (rad 25), halsen hittas på höjden (38), källbilden är 8192 (59). Saknade bilder får inte krascha | F10 |
| casino `studion/entre/verktyg/bord.mjs` (25) | `tjanster/dealerworker/jobb/latt-bord.ts` | Bind om | 1 |
| `telefonprov/games/baka.ts` | `innehall/rigg/baka.ts` | Bind om. Handen mot bordet räknas i bakningen, också mellan rutorna: dealerns första kort har handen 8,9 mm under filten mellan ruta 5 och 6 (mätt) och rättas här | F10 |
| casino, 83 rörelser till hand 3 och 4 (`lyft-grund-…`) | `innehall/rorelser`, genom `jobb/intag.ts` | Nya namn, prov av ankaren, sedan databas och fillager. Aldrig Git | 5c |
| casino, 20 panorama och två byggda rum | `innehall/bakgrunder`, genom `jobb/startinnehall/bakgrunder.ts` | Källa och licens följer med, omskrivna utan namn. En rad i sidan säger om något rum saknas och varför | 3a |
| casino `filmen/efterarbete/{kortlager,insamlingslager}.ts` | `innehall/filmklipp/kortspar.ts` | Bind om. Bara räkningen, inga startade program | 4 |
| casino `filmen/spel/{spelgranskning,spelsteg}.ts` (424) | `innehall/rorelsescheman/kontroll.ts` | Skriv om | 5a |

## 4. Dörrar

### Från etapp 4

| Paket | Används | PR |
|---|---|---:|
| `@scout/grund-konton` | `skyddad(app, { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa', sok }, gor)`, `provaSida` genom 5.0:s `sida.ts`, `filsvar` | 3b, 7 |
| `@scout/grund-filer/format` | `Slag` med `filmklipp`, `Filpost` med `store: 'blob' \| 'public'`, `publikAdress(sokvag, vard)`, `filsokvag`, `provaFilpost`, `STORSTA_FIL` | 3a |
| `@scout/grund-filer` | `skapaPrivatLager(val)`, `skapaPubliktLager(val).spara(post, innehall)`, `registreraFil(tx, fil)`, `lasFil(db, id)`. Etapp 4 tar emot en klient för lagret. **Den lokala klienten** (`grund/filer/lokal.ts`, en mapp i stället för molnet, med prov) skrivs i 3a | 3a |
| `@scout/grund-publicering` | Bara typen `Scenprov`, i `innehall/scener/kontroll.ts`. Startinnehållet tilldelar inget och loggar inte in; det gör demokommandot (5.2 PR 2b) | 3a, 5a |
| `@scout/grund-databas` | `Tx`, `Las`, `transaktion(pool, arbete, { lage })`, `skapaPool({ adress })`. Startinnehållet använder bara rollen `studio` | 3a |
| `@scout/spel-blackjack/kontrakt/lage` | `Kort`, `Atgard`, `Hand`, `Spelvy` | 5a |
| `@scout/spel-blackjack/kontrakt/handelser` | `Handelse`, `HandNr`, `Presentation`, `synligPresentation` | 6a |
| `prov/databas`, `prov/fixtur` | `nyProvdatabas(t)`, `laggInFixtur(pool)`: två neutrala scener med två versioner var, Scout och två bolag | F7, 3a |

**Beställningen till etapp 4 är inlagd.**

| Nr | Steg | Vad | Så står det nu |
|---:|---:|---|---|
| B3 | 6 | Delning, dubbling, titt och försäkring | `Handelse` har `split`, `double`, `insurance` och `peek` |
| B4 | 6 | Ett fast nummer per hand | `handNr` 1 till 4 i händelserna och på varje hand i läget (`Bordshand`), så att den som ansluter sent också får det |
| S1 | 5 | Slaget `filmklipp` | Finns i `Slag` |
| S2 | 5 | Publik eller privat, och adressen | `Filpost.store` och `publikAdress(sokvag, vard)`. Databasens spärr får `public` i steg 1 |
| S3 | 6 | Spelarens drag heter `Atgard` | Finns i `kontrakt/lage` |
| S4 | 2 | Provet av bordets tider | Ingen beställning. Provet i steg 2 säger själv att etapp 5 byter raden. F8 gör det: ingen rörelse spelas fortare än 1,5 gånger |

### Från andra delar i etapp 5

| Från | Vad | PR |
|---|---|---:|
| 5.0 PR 4 | `ytor/studio` med eget projekt, proxy, `sida.ts`, `sidor.ts`, `miljo.ts`, `studioadress`, och raden i `prov/klick` som startar studion | 3b |
| 5.0 PR 1 | Knapp, valkort, fält, skal, ordlistan | 3b |
| 5.0 PR 6a, 6b | Segment och flikar (6a). Dialog och rullista (6b) | 3b |
| 5.0 `csp.ts` | På sidan för steg 4 och på spelarens bord: `'wasm-unsafe-eval'` för 3D-filens avkodare, `blob:` för bild, media och hämtning, det publika lagrets värd för bild, media och hämtning | 3b |
| 5.2 PR 0: `klient/klocka.ts`, `klient/regler.ts` | När ett kort får synas. Markstaplar | 6a |

### Det den här delen ger

```ts
// @scout/visning-scen3d. Samma form för docka och film.
skapaUppspelare(val: { element: HTMLElement; scen: Bordsscen; niva: 'telefon' | 'enkel' | 'dator';
  farger: Scenfarger; fel(orsak: string): void }): Uppspelare
type Uppspelare = {
  klar: Promise<void>;                                             // bord och bakgrund syns
  forbered(klipp: string, avbryt?: AbortSignal): Promise<void>;
  spela(klipp: string, val: { fran?: string; fart?: number; ruta?(n: number): void; klart(): void; fel(orsak: string): void }): void;
  kort(ruta: number): readonly Kortlage[];                         // alltid fyra hörn
  lagg(bord: Bordsbild): void;                                     // liggande kort och marker, direkt på plats
  vidPlatser(cb: (platser: readonly Platspunkt[]) => void): () => void;
  avbryt(): void; paus(pa: boolean): void; stang(): void;
};

// @scout/innehall-scener
//   ./format    Bordsscen: dealerslag, filadresser, stillbild, bordets mått. Aldrig person, underlag eller rättighet
//   ./lagring   lasPublikScen(db: Las, sceneId, version): Promise<Bordsscen | null>
//               lasScenval(db: Las, sceneIds: readonly string[]): Promise<readonly
//                 { sceneId; version; namn; slag: 'docka' | 'film' | 'stillbild'; stillbild: string | null; rattighet }[]>
//                 En tom lista ger ett tomt svar. Bolagets sida får bara anropa den här.
//               lasAllaScener(db: Las): samma form, alla scener. Bara för chefens sidor.
//               lasScenunderlag(db: Las, sceneId, version): Promise<Scenunderlag>
//   ./kontroll  provaScen(underlag: Scenunderlag, krav: { handlingar; tider }): Scenprov & { brister: readonly string[] }

// @scout/innehall-rorelsescheman/format
//   Moment: { nr; handling; fran: Ankare; till: Ankare; tidigast; klar; kort?: { shoeDraw: number } }
//   shoeDraw och inte serial: händelserna bär bara dragnumret, och det dolda kortet har inget serial förrän det vänds
// @scout/spel-blackjack-klient/valj-rorelse
//   momentUr(presentation: Presentation, lage: Bordslage): readonly Moment[]
```

| Mottagare | Får | Från PR |
|---|---|---:|
| 5.3 PR 1 (bolagets lista) | `lasScenval` | F7 |
| 5.3 PR 1, 2 (chefens lista) | `lasAllaScener` | F7 |
| 5.2 PR 3 (bordssidan) | `lasPublikScen`, stillbild | F7 |
| 5.2 PR 2b (demospelet i lobbyn) | En låst scen av slaget *stillbild*: bord, bakgrundsfärg och ingen dealer i rörelse, och `provaScen` för det slaget | 3a |
| 5.3 PR 3a (publicera) | `lasScenunderlag`, `provaScen`, och **tre låsta scener** med samma docka men olika rum och filt | 5a |
| 5.2 PR 6 (dockan vid bordet) | `skapaUppspelare`, `valj-rorelse.ts`, startdockan | 6a |
| 5.2 PR 7 (filmen vid bordet) | Den neutrala filmdealern, som fjärde scen | 8 |

### Ställen där planerna skilde sig

| Fråga | Avgörande här |
|---|---|
| 5.2 väntar sig `kontrakt/handlingar` från etapp 4 | Steg 2 lämnar filen till etapp 5. Den kommer i F6. Spelarens drag är `Atgard` i `kontrakt/lage` |
| Vem skapar paketet `spel/blackjack/klient` | F6 lägger ett paket med `package.json`, `tsconfig.json`, `LAS-MIG.md` och `index.ts` med dörrens typer, och tar bort raden i `vantar`. Utan en kodfil faller typkontrollen med TS18003 (mätt). Sedan lägger 5.1 och 5.2 bara egna filer |
| 5.2 har en fil, `valj-rorelse.ts`, för fyra saker | Samma dörr, delad i tre filer. `klocka.ts` och `regler.ts` är 5.2:s |
| Tre planer startar webbläsarprovet | Ett paket, `prov/klick`. F3 skapar det med beroendet, provsidan och provdockan, F12 lägger CI-jobbet, 5.0 PR 2b lägger till webb, databas och fördelaren, 5.0 PR 4 studion och 5.2 PR 1 spelserver och kanal |
| 5.2 lämnade uppmätta tider till etapp 6 (rättat där) | Förvalet i kontraktet byts i F8. Egna tider per scen lämnas till etapp 6 |

### Ändringar i trädet, databasen och granser.json

| Var | Ändring |
|---|---|
| Trädet | Nionde slaget `innehall/filmklipp`, på plats 5. `scener` blir plats 6 |
| `granser.json`, `mappar` | `"innehall/filmklipp"` får läsa de sju slagen före sig |
| `granser.json`, `tabeller` | Fyra nya rader med ägare. `innehall/scener` får läsa dem, och vyn `studio.scene_files`, som i dag bara `grund/publicering` får läsa. `innehall/filmklipp` får läsa `studio.dealers`, `studio.motion_versions`, `studio.motion_schedules` |
| `granser.json`, nytt fält | `"aldrig_i_klient": { "spel/*/klient": ["innehall/rigg/figur", "innehall/rigg/baka.ts"], "ytor/webb": ["innehall/rigg/figur", "innehall/rigg/baka.ts"] }`. Studion får räkna rörelser i fliken, spelaren aldrig. Kontrollen följer hela kedjan. `verktyg/granser.ts` besöker varje fil en gång med den första klienten, så varje klientgrupp måste följas för sig. Provet har två klienter som når samma delade fil |
| `granser.json`, `aldrig_i_webblasaren` | Tre nya rader, var och en i den PR som skapar filen: `innehall/dockor/latt.ts` och `sharp` (F10), `grund/filer/pekare.ts` (3a) |
| `granser.json`, `tjanster/dealerworker` | `laser_aldrig`: `grund/konton`, `grund/bolag`, `grund/planbok`, `grund/publicering`, `grund/spelbord`, `spel/*/spelbord`. Typen `Scenprov` kommer genom `innehall/scener/kontroll`. I F4 |
| `granser.json`, `vantar` | F4 lägger en rad per del som inte är byggd, en på varje textrad och sorterade. Varje PR stryker bara sina egna |
| Databasen, fil `060` | Tabellerna `film_dealer_versions`, `film_clips`, `film_dealer_clips` och `table_props`. `dealers.kind`. `table_designs` får pekare till filen och tappar `shoe` och `drawer`. `backgrounds` får slag, färg och **en mindre bild för telefon**. `scene_versions` får dealerslag, filmdealer, sko och slask, och nekar allt utom exakt ett dealerslag. **Tredje slaget, *stillbild*:** dealer, bakning, schema och stol är tomma, och stillbilden får saknas tills fillagret finns. I grundfilen är alla fem obligatoriska (läst), så lobbyn hade annars väntat på dockan. Vyn `studio.scene_files` får de nya filerna: film, kortspår, sko, slask, bordets 3D-fil och telefonens bakgrund. Webben har ingen annan väg till en fil |
| Antal tabeller | 50 blir 54, och 51 när steg 8 tagit bort utkorgens tre (räknat: 49 i grundfilen, en i steg 5, fyra här). `scenytan.md` skrev 45 till 49, före `publish.game_addresses`, utkorgen och `studio.upload_permits` |
| Rättigheter i databasen | Webben läser filmklipp och tillbehör i publicerade scener, aldrig personen |

Telefonens bakgrundsbild är ny jämfört med `scenytan.md`. En bild på 4096 × 2048 tar omkring 43 MB grafikminne, en på 2048 × 1024 omkring 11 MB (räknat).

## 5. Prov

**Utan webbläsare**

| Prov | Plats | Så kan det falla |
|---|---|---|
| Måtten finns på ett ställe. 7 platser × 4 händer: inga kort över varandra, dealern med tolv kort får plats (KRAV 12) | `innehall/bord/prov` | Grannar som båda delar till fyra. Känd risk, se avsnitt 7 |
| Varje slags kontroll: en giltig post och en per fel | Slagets egen `prov/` | Fel som släpps igenom |
| Bilder: SVG nekas, plats och kamera i bilden tas bort (KRAV 3, 4) | `grund/filer/prov` | Position kvar i en egen bild |
| Bakningen på **provdockan**: inga skarvar, ingen hand under filten, också mellan rutorna | `innehall/rigg/prov` | I telefonprovet gick handen under i 224 av 524 poser före rättning och 1 efter (mätt) |
| Täckning: varje handling som krävs har en väg i standard-1 | `spel/blackjack/prov` | Ett steg utan rörelse |
| Alla 124 kortplatser (räknat) mot en påhittad uppspelare: rätt väg, rätt hörn, inget kastar | `spel/blackjack/klient/prov` | En plats utan väg |
| Samma händelser genom en påhittad docka och en påhittad film ger samma moment | `spel/blackjack/klient/prov` | Dealerslaget påverkar ordningen |
| Färdiga moment genom båda uppspelarna | `visning/scen3d/prov` | Uppspelarna skiljer sig |
| En hel hand med alla klipp borttagna går klart | `spel/blackjack/klient/prov` | Bilden stoppar utfallet (regel 8) |
| Provrundans svar innehåller aldrig det dolda kortet. Klippvalet är lika för två olika dolda kort | `spel/blackjack/prov`, `klient/prov` | Kortet läcker (regel 7) |
| `provaScen`: en scen per brist | `innehall/scener/prov` | Bolaget kan lägga ut en ofärdig scen |
| `lasScenval` med en tom lista ger ett tomt svar | `innehall/scener/prov` | Ett bolag ser andras scener |
| En påhittad klient når figurmodellen eller bakningen genom en delad fil och ska fällas. Dealerworkern läser konton och ska fällas | `verktyg/granser.test.ts` | Förbuden fungerar inte |
| `060` mot tom databas och mot en från etapp 4 | `prov/databas` | Körd fil ändrad, eller två dealerslag i en scen |
| Ingen media, ingen fil över 1 MB i Git | `verktyg/repo.test.ts` | – |

Målbildens rad om kvalitetskravet lägger provet av samma händelser i `visning/scen3d/prov`. Den mappen får inte läsa `spel` (regel 1), så raden rättas i F4.

**Vad proven har att visa.** CI får aldrig en riktig docka: `repo.ts` nekar 3D-filer och bilder i Git, och CI läser inga hemligheter. F3 skriver därför en liten **provdocka** i kod när provet startar, med standardens leder, ett bord och tre provspår. Filmen är ett ritat test som webbläsaren kodar själv.

| Bara på utvecklarens dator, med ett kommando | Talen står i PR:en |
|---|---:|
| Den riktiga dockan: bakningen högst 0,1 mm från figurmodellen, 100 000 trianglar, bilder 2048, 3 MB | F10, 2 |
| Alla spår i standard-1 och de 83 rörelserna: ankare och hand mot filt | 5a, 5c |

**Med webbläsare i CI.** Datorerna där saknar grafikkort. Proven kontrollerar logik och bild, aldrig fart. En lätt scen gav 1 till 4 bilder/s utan grafikkort (mätt). **Tak för hela webbläsarjobbet: 5 minuter, och det faller om taket spräcks.** Alla 124 platser i egen takt hade tagit 9,1 minuter (räknat), och jobbets gräns är 10.

| Prov | PR |
|---|---:|
| Bordet ritas. Varje filt ger olika färg på en känd punkt | 1 |
| Provdockan står rätt, en rörelse går klart, kortet hamnar på sin plats | 2 |
| Välj, byt, ladda om, öppna länken i ett nytt fönster: valen är kvar, den egna filen är borta och sidan säger det. Tangentbord och 320 px | 3b |
| Filmen är genomskinlig där masken är svart | 4 |
| `play()` nekas, filen är trasig, fliken är dold: kortet ligger ändå | 4, 6b |
| Klicka plats 1, 4 och 7 och hoppa till sista rutan. Inget fel i konsolen, inget blockerat | 5b |
| Hel hand med docka och med film. Samma kort på samma plats i slutet | 6b |
| De fyra beskeden för en egen docka | 7 |

Webbläsaren är datorns installerade Chrome, eftersom den fria varianten saknar H.264 (känt, inte provat här). Till F12 är inne körs proven i PR 1, 2 och 2b på utvecklarens dator.

**På en riktig telefon** (iPhone och en enkel Android)

| Prov | Godkänt när | Före |
|---|---|---|
| A: film med mask, två videoelement, bakgrund, bord och kort i 20 s. Sidan är klar; ägaren öppnar den på en iPhone och en enkel Android | Genomskinlig, utan svart blink, högst 2 % tappade rutor, skarv högst 200 ms, första bilden inom 3 s | PR 4 |
| Dockan i Telefon och Enkel | Minst 30 bilder/s i Enkel. Klarar den inte det visas stillbild | PR 5a |
| En hel hand, 10 minuter | Ingen omstart, ingen tydlig värme, minnet stabilt | 5.2 PR 6 |
| Filmdealern med strömsparläge på | Spelar, eller lägger korten direkt | PR 8 |

Filmen på dator (mätt i Edge): 0 av omkring 490 rutor tappade, skarv 42 till 43 ms, första bilden efter 0,9 till 1,1 s.

Dockan på dator: 82 302 trianglar, 2,13 MB, 74 bilder/s på en dator med sex gånger strypt processor. Grafikkortet var inte strypt. En enkel telefon är **skattad** till 9 till 27 bilder/s med skugga och över 30 utan.

## 6. Leveranser i ordning

**Förarbeten. De syns inte, men reglerna kräver dem för sig.** Ledaren tar dem.

| | Innehåll | Skäl |
|---|---|---|
| A | Telefonprovet av film, utanför repot. Klart på dator, återstår på två telefoner | Faller formatet på telefon väljs ett annat innan koden i PR 4 skrivs |
| F1 | `three` med typer | Nytt beroende går för sig |
| F2 | `@gltf-transform/*`, `meshoptimizer`, `sharp`. Bara för verktygen, utom avkodaren | Samma |
| F3 | Paketet `prov/klick` med `playwright-core`, provsidan och provdockan i kod. `verktyg/prov.ts` hoppar över mappen när den körs utan mapp, annars kör jobbet `kod` webbläsarproven utan startad app | Delas med 5.0, 5.2 och 5.3 |
| F4 | `granser.json`: nionde slaget, förbuden per klient och för dealerworkern med prov, och `vantar`. Kräver inget av etapp 4 | Ett ändrat kontrakt går in före koden |
| F9 | Måtten: format och kontroll för bord, bakgrund och scen, `innehall/bord/matt.ts` (600 rader, skattat). Kortplatser heter alltid med hand, till exempel `P2H1C1`, också för hand 1 (underlaget om studion och korten, ägarens skrivsätt). Kortens platser tas ur games `placering.ts`, `kortlagen.ts` och `level-2.ts:47-57`, inte ur `LIVE.cards`. Hand 3 och 4 räknas om med casinos sökregel, annars krockar 13 av 83 lägen (räknat, underlaget om klippmetoden). Prov: talen står utskrivna, och inget kort ligger på ett annat. Ägaren arbetar vidare i games, och nivåerna och kortplatserna är inte låsta (29 december): talen ska gå att ta in på nytt ur games utan att koden skrivs om. Efter F4 | Både bordet och figurmodellen läser måtten. Då går PR 1 och F5 samtidigt |
| F5 | Figurmodellen flyttad ur games med sina prov, namntvättad, utan nytt beteende. Efter F9 | Omkring 2 400 rader utan prov (räknat) som annars gömmer det nya. Flyttad kod räknas inte mot gränsen på 1 500 rader |
| F10 | Bakningen: `innehall/rigg/baka.ts`, `innehall/dockor/latt.ts` och en första rörelse hela vägen (900 rader, skattat). Efter F5 och F2 | Verktygen granskas för sig, inte ihop med dockspelaren |
| F12 | CI-jobbet för webbläsarprov, med taket 5 minuter. Slutjobbet `CI` kräver det. Efter F3 och jobbet `databas` i etapp 4 steg 1 | Två PR:er ska inte skriva i `ci.yml` samtidigt |
| F6 | Databasfil `060` med tabellraderna i `granser.json`, `handlingar.ts`, `hand.ts`, typen `Moment`, klientpaketet med `index.ts`. Efter etapp 4 steg 1 och 2 | Som F4 |
| F7 | Scenlistan: `innehall/scener/lagring.ts` med `lasScenval`, `lasAllaScener` och `lasPublikScen`, provad mot fixturens två scener som rollen `webb`. Efter F9 och F6 | Bolagets lista (5.3 PR 1) och bordssidan (5.2 PR 3) skulle annars vänta på hela studiosidan |
| F8 | Bordets tider: `kontrakt/tider.ts` och det omskrivna provet, inget annat. Efter PR 2 och etapp 4 steg 2 | Ett ändrat kontrakt går in för sig, och före 5.3 PR 3a, som fryser tiderna i varje utlagt spel |
| F11 | `@vercel/blob`. Efter ägarens ja och etapp 4 steg 5 | Nytt beroende går för sig. Behövs bara i molnet |

**Leveranser**

| PR | Namn | Innehåll | Kräver | Rader (skattat) |
|---:|---|---|---|---:|
| 1 | Bordet | Scenens grund, lätt bord, *Grön*, *Studio* och färg, provsidan | F1, F2, F3, F9 | 1 200 |
| 2 | Dealern | Dockspelaren, tre lägen, uppmätta tal på den riktiga dockan | 1, F10 | 1 100 |
| 2b | Korten | Kortlagret: kort, baksida, vändning, insamling | 1 | 400 |
| 3a | Lagringen | Lagring för bord, bakgrunder och scener, `bildform`, `pekare`, den lokala filklienten, startinnehållet med rollen `studio`, alla rum, en låst scen av slaget *stillbild*. Syns inte i sig | F7, etapp 4 steg 5 | 1 100 |
| 3b | Grå studion | Sidan i studion med sju platser, valen i adressen, rum, sko, slask, *Lägg till* | 1, 3a, 5.0 PR 4 | 1 000 |
| 4 | Filmen | Formatet för filmklipp, filmspelaren, *Prova egna filmklipp* | 2b, 3b, A | 1 500 |
| 5a | Scenerna | standard-1, resten av lagringen, `provaScen` för docka, tre låsta scener | 2, 3a | 1 200 |
| 5b | Klicka ett kort | Rutnätet och det som saknas | 2b, 3b, 5a | 900 |
| 5c | Hand 3 och 4 | Intaget av 83 rörelser | 5a | 400 |
| 6a | Ordningen | Händelser till moment, klippval, reservtrappa, provrundans dörr. Syns på provsidan: en inspelad hand spelas | 2b, 5a, F8, 5.2 PR 0, etapp 4 steg 6 | 1 200 |
| 6b | En hel hand | *Spela en hel hand* i studion, högerspalten, ljud, provrundans rutt | 4, 5b, 6a, och `synligtLage` och `synligPresentation` ur etapp 4 steg 7 del A (ren kod, väntar inte på spelservern) | 700 |
| 7 | Egen docka | *Prova egen docka* med fyra besked. Eget bord, sko och slask | 5b (hela handen: 6b) | 1 100 |
| 8 | Filma dockan | Kommandot som filmar den neutrala dockan med mask, först fem klipp. Neutral filmdealer och låst filmscen | 4, 6a | 1 000 |

Summa omkring 12 800 rader med prov, utöver förarbetena (skattat).

**Samtidigt**

| När | Vad |
|---|---|
| Direkt, medan etapp 4 byggs | A och F1 till F4, F9, sedan 1 och F5 på en gång, F10, 2 och 2b. Filmspelaren i PR 4 kan skrivas mot provsidan |
| Efter etapp 4 steg 1 och 2 | F6, F7, F8, F12 |
| Efter etapp 4 steg 5 | 3a, sedan 5a och 5c. Inget av dem väntar på inloggningen |
| Efter 5.0 PR 4 | 3b, sedan 4 och 5b på en gång, och 7 |
| Efter etapp 4 steg 6 | 6a, sedan 6b och 8, och 5.2 PR 6 |

Längsta kedjan till dockan vid spelarens bord: F4 → F9 → F5 → F10 → 2 → 5a → 6a → 5.2 PR 6. De fem första väntar inte på etapp 4.

**Så krockar de inte**

| Delad fil | Regel |
|---|---|
| `page.tsx` i steg 4 | PR 3b lägger sju platser. Varje PR fyller sin egen fil |
| `startinnehall.ts` | En fil per slag i `jobb/startinnehall/`. PR 3a skapar listan |
| `visning/scen3d/index.ts` | Dörren `skapaUppspelare` finns från PR 1 med bara bordet. Docka och film kopplas in på var sin rad |
| `granser.json` | Nya rader bara i F4 och F6, och de namngivna raderna i `aldrig_i_webblasaren`. En byggare får stryka sin egen rad i `vantar`. Krockar två går den sista in med båda strukna |
| `package-lock.json` | Den som mergar sist kör om låsfilen |

**Bordets tider, räknade ur games rörelser.** Budget = väntan + antal kort × tid per kort.

| Händelse | Rörelsernas egen tid | Provtal 4,0 och 3,0 s | Förslag 4,4 och 1,28 s | Fart |
|---|---:|---:|---:|---:|
| Giv, 1 plats | 9,5 s | 16,0 s | 9,5 s | 1,00 |
| Giv, 3 platser | 16,5 s | 28,0 s | 14,6 s | 1,13 |
| Giv, 7 platser | 29,8 s | 52,0 s | 24,9 s | 1,20 |
| Ett kort till | 4,4 s | 7,0 s | 5,7 s | 0,77 |
| Delning och två kort | 9,1 s | 10,0 s | 7,0 s | 1,31 |
| Vändning och fem dealerkort | 15,5 s | 19,0 s | 10,8 s | 1,44 |

Talen byts i F8, före 5.3 PR 3a. Ett spel som läggs ut före bytet behåller 52 s för en full giv tills någon publicerar om det. Ser 1,44 konstigt ut när hela handen går att titta på (6b) höjs tiden per kort, inte farten, i ännu en liten PR.

**Klart när**

| Krav | PR |
|---|---:|
| Samma kort ger samma moment med docka och film | 6a |
| Rundan går klart med alla klipp borttagna | 6a |
| Två grannar delar till fyra händer, och inget liggande kort byter plats | 5c, 6a |
| Samma hand går med film vid spelarens bord | 8 och 5.2 PR 7 |

**Kan strykas utan att etappen faller, i den här ordningen:** ljudet i 6b, eget bord, sko och slask i PR 7, stega och halv fart. **Bara ägaren kan stryka** *Prova egna filmklipp* (PR 4), *Prova egen docka* (PR 7) och filmdealern (PR 8), eftersom han bad om dem.

## 7. Risker, och det som lämnas till etapp 6

Sannolikhet (S) och påverkan (P) 1 till 5, **skattat**.

| Risk | S | P | Vad planen gör |
|---|---:|---:|---|
| Etapp 4 steg 6 byggs utan delning, dubbling, titt, försäkring och handnummer, fast förplanen har dem | 2 | 4 | Ledaren jämför dörren innan steg 6 går in. PR 1 till 5c går ändå |
| Filmdealern saknar klipp för många handlingar | 4 | 4 | Trappan lägger kortet ändå. Startdealern filmas av dockan, som har allt |
| Telefonens grafik räcker inte | 3 | 5 | Läget Enkel, sedan stillbild. Provas efter PR 2, inte sist |
| Film med mask eller två videor fungerar inte på iPhone | 3 | 5 | Prov A före PR 4. Faller det väljs ett annat format. *Prova egna filmklipp* byggs ändå, eftersom studion körs på en dator. Dockan bär etappen |
| Kort för hand 3 och 4 överlappar grannens | 4 | 3 | Räknas i F9. Går det inte blir korten mindre vid delning |
| Kedjan från games docka till bakad fil har bara körts i sidoprovet, i en egen kopia med fyra ändrade uttryck (72 klipp, mätt) | 2 | 4 | Första steget i F10 är en rörelse hela vägen |
| De 83 rörelserna passar inte games ankare | 3 | 3 | Kontrollen säger vilka. De får kast till dess |
| Rörelser i upp till 1,44 gånger farten ser stressade ut | 3 | 3 | Titta i 6b. Talen kan justeras i en liten PR |
| Säkerhetshuvudena eller fillagrets regler stoppar film i 3D | 3 | 3 | Provas mot det riktiga lagret så fort F11 är inne |
| Ja till fillagren dröjer | 3 | 3 | Lokal mapp bakom samma dörr. På webben syns bord och kort utan docka till dess |
| Ett personnamn hamnar i det publika repot, i en kommentar eller ett id | 3 | 5 | Namntvätten före första committen, namnlistan mot hela ändringen, granskaren intygar. Repoprovet nekar media |
| Två dealers rörelser ligger till grund för 148 av 215 spår, och för dockans mått (mätt), och rättigheterna är oklara | 4 | 3 | Märket sitter på scenen. Publiceringen spärrar skarp drift, och chefen och utvecklaren ser varför |
| Kortens framsidor har en annan licens än väntat | 2 | 3 | Licens per fil läses före PR 2b. Reserv: egna ritade kort |
| Webbläsarprovet blir långsamt utan grafikkort | 3 | 2 | Tak 5 minuter, liten yta, ingen fart mäts, 124 platser i Node |

**Lämnas till etapp 6**

| Vad | Skäl |
|---|---|
| Spara, ångra, låsa och lägga ut i studion (KRAV 20) | Etapp 5 sparar inget i steg 4. Valen följer med i adressen |
| *Lägg till* i biblioteket, uppladdning, *Bygg som docka* | Kräver jobb och molnlager |
| Förarbete före `skyddad`:s transaktion, och de tre gamla fallen i `studio-admin-api` (rad 285, 302, 316) | Etapp 4 lämnar dem till "den första uppladdningen". Etapp 5 laddar inte upp något: *Prova egen docka* och *Prova egna filmklipp* stannar i webbläsaren |
| Film och dockor av personer | Kräver samtycke och full radering |
| Verktygen som jobb i dealerworkern | Körs som kommandon till dess |
| Jobbet som raderar filer | Etapp 6 steg 3 |
| Resten av casinos skor och slaskar, och val av stol | De målade syns rätt bara från en kamera, och det finns en stol |
| Egna tider per scen | Förvalet räcker |

**Inte kontrollerat:** bildernas licens mot originalen (registret har källa och licens för alla 20), om det publika lagret svarar rätt på delhämtning av video, och hur en riktig telefon klarar scenen. Sidoprovet för games är klart: den neutrala dockan går att baka och spela, och hela nivå 1 blev 0,85 MB med 81 leder (mätt). Tre av telefonprovets sju klipp kommer från en annan version av games, så klipp ur de två får inte blandas. Sidoprovet för film är klart på dator: riktig telefon, ljud, sju platser och mer än tre kort är inte provade.
