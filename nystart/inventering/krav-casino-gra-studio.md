# Krav: den gråa studion och spelbordet i casino

Den gråa studion finns, men inte som en egen modul med det namnet. Den är dockstudion i three.js (`dockan/editor/`), och valet "Studiobord · grå bakgrund" i Spelet är en stillbild ur den.
En riggad GLB kan redan provas i dockstudion, och på webbens startsida delar två personmodeller i 3D kort vid ett lätt webbord.
Bakgrunder väljs bland 22 rum. Bord väljs bara som filt, yta och tillbehör, eftersom det finns en enda bordsform.
Ingenstans sparas dealer, bord och bakgrund tillsammans på servern, och ingen konfiguration publiceras som ett spel. Den delen måste skrivas ny i scoutgaming.

- **Läst version:** casino `main`, commit `27cce132dba884609510728f764db02db092a203` (2026-12-29 13:14). Ocommittade ändringar: 0, vid start och vid slut.
- **Metod:** kod, README, Git-träd, GLB-innehåll och bilder är lästa. Inga sidor har öppnats i webbläsare och inget har byggts eller testats.
- Sökvägar är relativa till `C:/Users/jakem/dev/casino`. Färdiggrad i procent är skattningar.

## 1. Den gråa studion

### Var den finns

| Variant | Var | Teknik | Dealer |
|---|---|---|---|
| Dockstudion (källan till utseendet) | `/studio/dockan/`; `dockan/editor/scen.ts:141` `byggScen`, `dockan/editor/rum.ts:70-155` | three.js 0.180, realtid | GLB |
| Spelbart 3D-bord i dockstudion | `/studio/spelet/?dealer=grund`; `studion/sidor/app/spelet/grundscen.ts:52`, `Grundbord.tsx` | samma `byggScen` | GLB, bara grunddockan |
| "Studiobord · grå bakgrund" i Spelet | `studion/sidor/components/spelet/SpelView.tsx:119-120, 250, 1176-1177`; adress `?forval=studio-gra` | stillbild, ingen 3D-ram | utskuren film (webm) |
| Rummet `studio` på webben | `studion/sidor/lib/webbscen.ts:7`, `studion/webb/Scen.tsx:84` | samma slags platta, inget rum | film, eller GLB i vila |

Stillbilden är `filmen/efterarbete/plattor/platta-bord-med-sko.png` (1728×972, 508 kB), serverad som `/api/spel/platta` (`studion/server/spel-routes.ts:53`). Syskon: `platta-bord-ensamt.png` och `malad/lada/platta-bord-utan-lada.png`.

### Hur den ser ut

- **Bakgrund och golv:** mörkgrått (cirka `#3d3d3f`) som tonar mjukt mot ett ljusare varmgrått golv, utan synlig golvkant eller vägg.
- **Bord:** halvmåne, mörkt gröngrå filt, brun läderreling, träsarg, sju platser med beige kortlinjer och insatsringar. Klar kortsko till höger, genomskinlig kortlåda till vänster.

| Del | Värde | Belägg |
|---|---|---|
| Kamera "spel" (kamera 4) | bild 1728×972, öga 0,6175 m över filten, 18,13° nedåt | `scen.ts:46-60`, `standarden/table-live.ts` (`LIVE_CAMERA`) |
| Övriga kameror | sida, topp, dealerplatsernas och spelarnas | `scen.ts:46-60`, `standarden/kameror.ts` |
| Bakgrund | linjär färg (0.05, 0.05, 0.055) | `rum.ts:70-81` |
| Golv | 20×20 m, linjär färg (0.18, 0.17, 0.16), roughness 0.8, tonas ut mellan 2,5 och 10 m | `rum.ts:39, 70-81` |
| Tonkurva och skuggor | AgX, PCFSoft, skuggkarta 4096 | `rum.ts:70-81` |
| Ljus (`GRUNDLJUS`) | himmel 0.5, omgivning 0.3, taklampa 11, nyckel 1.1, fyllnad 0.55, motljus 0.9, exponering 0.7 | `standarden/standard.ts:78-90` |
| Modeller | grunddocka, livebord, stol | `scen.ts:30-31` |

### Hur en dealer placeras

- **GLB i dockstudion:** `loadFigure(url | ArrayBuffer, …)` skalar och ställer figuren (`dockan/kropp/figure-model.ts:344`). `bytFigur(namn, fil, längd)` byter modell i drift och provar en ruta först (`scen.ts:347`).
- **Prov av egen GLB:** knappen "Prova GLB" eller `/studio/dockan/?glb=1`. `lasProvfil` kräver GLB v2 med inbäddade resurser och kör `modellensFel` (`dockan/editor/glbprov.ts:5-26`). Filen stannar i fliken och sparas inte.
- **Krav på riggen** (`standarden/rigg.ts:5-17, 60-75`): Hips, Spine, Neck eller neck, Head, armar, händer, ben, fötter, 5×3 fingerleder per hand, `JOINTS_0` och `WEIGHTS_0`. Ansiktsformer (ARKit) är valfria.
- **Rörelser:** JSON ruta för ruta i 30 bilder/s, räknade på grunddockan (`dockan/rorelser/`, 568 poster, 46 MB). Ankare: A1 vila, A2.3 skon, A3 kortläge.
- **Film:** personens klipp skärs ut ur grön bakgrund och ritas över bord och rum. Så fungerar det spelbara bordet på webben.

### 3D-dealern på webbens startsida (viktigt fynd)

- `studion/entre/` har två riktiga personmodeller i 3D som spelar: Paow (Paulina V4) vid blackjack och Astrid vid baccarat (`studion/entre/README.md`).
- Blackjack visar film som förval. Knappen "Film | 3D" byter till modellen från nästa hand.
- `studion/entre/verktyg/rorelser.mjs` räknar om 27 av grunddockans klipp till en annan persons skelett. Det kräver `pipeline/roller/dealer/las-modell.mjs` i repot jakobo-nystart.
- `studion/entre/verktyg/bord.mjs` gör livebordet lätt: från 35,3 MB till cirka 0,7 MB (borttagna demokort, WebP, meshopt).
- En färdig person är cirka 5,2 MB modell och 3,4 MB rörelser (`scenen/media/entre/levande/`).
- Begränsning: en spelare, platserna 3–5, regler i webbläsaren. Bordet är ett smakprov, inte kopplat till serverns spel.

## 2. Val av bord och bakgrund

### Bord

- **En form:** `dockan/bygge/modeller/bord/standardbord_live.glb` (35,3 MB, cirka 17 200 trianglar, 11 texturer). Måtten står i `standarden/table-live.ts`. Scenen bygger samma form i kod (`scenen/bord.ts`).
- `?bord=<namn>` läser `standardbord_<namn>.glb` (`scen.ts:413`), men inget annat bord finns.
- "Bord" i gränssnittet betyder därför utseende (`scenen/nycklar.ts:105-178`):

| Val | Alternativ |
|---|---|
| Filtfärg `felt` | green, blue, vin, svart |
| Tryck på filten `cloth` | print, runway, runway-2, runway-3 |
| Yta `surface` | painted, photo, natur, skannat, skannat-2 (förval) med flera |
| Fot och storlek | column eller legs; `tableSize` 0,9–1,4 |
| Sko och låda | verklig, rok, frost, malad, docka |
| Logotyp | text, högst 28 tecken |

### Bakgrund

- 20 rum i `scenen/rum.json` och två byggda i kod (`salong`, `hall`, `scenen/nycklar.ts:37`).
- Varje post har id, etikett, fil, storlek, sha256, licens, källa, ljus och horisont. Ett nytt rum är en bild och en post.
- Bilderna är 360° JPG i Git under `scenen/media/rooms/` (hela mappen 38,4 MB).

| Grupp | Id (fil under `scenen/media/rooms/`, MB) |
|---|---|
| huvudval | malat-rum (0,29, förval), monaco-natt (0,46), spelhalan (0,33), venedig (1,20), takvaning (0,21), brasrum (0,40), akvarium (0,23) |
| kasino | panorama (0,57), saloon (1,67), spelhalan-sv (0,27) |
| stad | la (0,23), venedig-tom (1,19) |
| natur | skog (2,89), tradgard (1,38), dimskog (2,30) |
| salonger | entre (1,40), sallskap (1,56), bankett (0,99), balsal (1,61), foaje (1,16) |

- **Ursprung:** Poly Haven (CC0) för natur, salonger, saloon och Venedig. Panorama, la, monaco-natt och spelhålan är AI-genererade. Ljusrummen (takvåning, brasrum, akvarium) är gjorda med skript.
- Webben använder nio val, inklusive `studio` (`studion/sidor/lib/webbscen.ts:5-8`). Rummen räknas om till WebP i kamera 4 vid bygget (`skript/spelwebb.ts:57-107`).

### Sparade konfigurationer

| Var | Format | Lagring | Dealern med? |
|---|---|---|---|
| Lokala Scenen | `{schemaVersion, name, label, about, state, updatedAt}`, bara skillnaden mot `DEFAULTS` (`scenen/utseenden.ts:12, 117-126`) | fil i Git, `scenen/utseenden/<namn>.json`, 9 finns, högst 100 egna | Nej, den är ett ord i adressen (`scenen/nycklar.ts:268-271`) |
| Webben | `Scenval {rekvisita, rum, bord, intervall, blur, exposure, dust, smoke, typ, id}` (`webbscen.ts:38-42`) | `localStorage` per konto (`studion/webb/page.tsx:76-82`) | Ja |
| Delad länk | samma val i `#spela?…` (`webbscen.ts:102-113`) | adressen | Ja, bara filmdealer |
| Prototypen `visningen/` | `{dealer, rum, duk}` (`visningen/lib/scen.ts`) | `localStorage` | Ja, demodata |

- `Scenval` ligger närmast det Jakob beskriver: dealer, bord och bakgrund i ett objekt, med validering i `lasScen` (`webbscen.ts:75-91`).
- Den lokala sparfunktionen har revision med If-Match (428 och 409) och atomisk skrivning (`scenen/spara-utseende.ts`). Mönstret är värt att återanvända.
- `studio-gra` är en konstant i `SpelView.tsx`, inte en sparad konfiguration.

## 3. Från studio till spel

**Svar: ingen publicering finns.** Utseendet väljs för hand i varje webbläsare.

- **Lokalt:** "Till Spelet" skickar `?forval=<utseende>&dealer=<dealer>` (`studion/sidor/components/scene-editor/SceneView.tsx:143-147`). Spelet minns utseendet i `localStorage` (`SpelView.tsx:211`).
- **Det lokala spelbordet:** ett gemensamt bord i serverns minne, startsaldo 1000, platserna 1, 4 och 7 (`studion/server/spel-bordet.ts`). Saldon försvinner vid omstart.
- **3D-bordet med grunddockan:** `POST /api/spel/grund`, insats 10, högst 32 rundor i minnet, bara lokal server (`studion/server/grundspel.ts`).
- **Molnet:** Postgres har `casino_spelval (dealer, paket, namn, spelbara, prov)` (`studion/docker/moln/dealer.mjs:25-32`). Det som aktiveras är ett filmpaket per dealer, för hand med `skript/dealerjobb.mjs --aktivera-granskad <sha256>`. Ingen tabell har bord eller bakgrund.
- `studion/webb/README.md:141-142` säger själv att ingen gemensam inställning ändrar en annan besökares bord.
- **Lobbyn är hårdkodad:** blackjack öppet, roulette och baccarat stängda (`studion/webb/Lobby.tsx:11-15`).
- **Egen 3D-dealer på webben:** ger bara ett privat övningsbord där dealern står i vila (`studion/webb/Privatbord.tsx`, `Scen.tsx:148`).
- **Spelbolagets variant** finns som idé i `visningen/components/borden-vy.tsx:3-5`: lägg en dealer på ett ledigt bord, status Live, Byggs eller Ledigt. Borden är påhittade och inget sparas.

## 4. Blackjackbordets utseende

| Del | Hur det ser ut och fungerar | Fil |
|---|---|---|
| Kort på filmbordet | ritas i fyra hörn ruta för ruta efter filmens kortspår, i dealerns ljus och med skugga | `studion/sidor/lib/spelbild.ts`, `SpelView.tsx` |
| Kort på 3D-bordet | följer handen ur rörelsefilens `card`, böjs och läggs | `dockan/editor/scen.ts`, `kort-ytor.ts` |
| Ordning på rörelser | regelmotorns händelser blir klipp i följd | `filmen/spel/spelordnare.ts`; enklare variant i `studion/entre/bord.mjs` |
| Kortbilder | atlas 4095×2200, 13×5 rutor, CC0, egen baksida | `dockan/bygge/modeller/bord/kort/kortatlas.png` |
| Kort i grundspelet | ritas på canvas med Arial och serif, skiljer sig från atlasen | `grundscen.ts:11-38` |
| Marker i 3D | 5 röd `#992e3b`, 25 grön `#2c6656`, 100 svart `#17191d`, 500 lila `#65487f`, 1000 blå `#24577e`, inlägg `#edce39` | `scenen/marker.ts` |
| Marker på webben | faller 85 mm på 230 ms med studs | `studion/sidor/lib/markerduk.ts`, `spelmarker.ts` |
| Filtfärger på webben | smaragd `#057451`, safir `#23568e`, vin `#90374b`, grafit `#404653` | `webbscen.ts:9-10` |
| Webbens stil | nästan svart `#060607`, lime `#d6ff3a`, glasreglage i helbild | `studion/webb/bordet.css`, `lobby.css` |
| Lokala studions stil | grafit `#0f1012`, mässing `#d9b96a`, Segoe UI Variable | `studion/sidor/app/globals.css:61-91` |
| Typsnitt på webben | Space Grotesk, Inter, JetBrains Mono, Big Shoulders (OFL, woff2) | `studion/sidor/app/visningen/fonts/` |
| Ljud | görs i webbläsaren, inga ljudfiler | `studion/sidor/lib/spelljud.ts` |

- Komponenterna ligger i `studion/sidor/components/spelet/` (Helbordet, Bordet, Konsolen, Platserna).
- Regelmotorn i `spelmotorn/` kommer från scoutgaming (`spelmotorn/ursprung.json`). Använd scoutgamings egen; flytta inte tillbaka kopian.

## 5. Teknik och skick

- **Ramverk:** Next.js 16.4.6, React 19.3.0, Tailwind 4.3.3, Radix, three 0.180.0, MediaPipe, sharp. Node 24.22.3 eller senare i 24-serien.
- **Kommandon:** `npm start` (port 4319), `npm test`, `npm --prefix studion/sidor run build` (statisk export), `node skript/vercel.ts` (webben), `npm run entre` (fristående startsida).
- **Drift:** webben på Vercel, server och Blender-arbetare på Render (`render.yaml`), privata filer i Vercel Blob.
- **Git:** 2 662 filer, 1 178 MB i arbetsträdet och 1,81 GiB packad historik.

| Mapp | MB | | Filtyp | MB |
|---|---|---|---|---|
| dealrar | 574,5 | | mp4 | 490,6 |
| dockan | 228,9 | | png | 307,0 |
| filmen | 203,2 | | glb (8 filer) | 126,1 |
| scenen | 154,6 | | jpg | 98,1 |
| övrigt | cirka 16 | | json, webp, övrigt | resten |

| Del | Läge | Färdiggrad (skattning) |
|---|---|---|
| Dockstudion med GLB-prov | klar som lokalt verktyg | 85 % |
| Scenen med rum och sparade utseenden | klar lokalt | 85 % |
| Filmbordet med Paow på webben | klart; övriga dealrar har ofullständiga klipp | 80 % |
| 3D-dealer som delar kort, startsidan | fungerar enligt kod och README, ett smakprov | 60 % |
| Spelbart 3D-bord med grunddockan | lokalt, fast insats, en docka | 50 % |
| Egen GLB hela vägen till spelbord | bara vila på privat bord | 20 % |
| Publicera dealer, bord och bakgrund som spel | saknas | 0–5 % |
| Spelbolagets enklare vy | klickbar skiss | 10 % |

## 6. Förslag

### Ta in

| Vad | Filer | Kommentar |
|---|---|---|
| Studions 3D-kärna | `dockan/editor/{scen,rum,kort-ytor,stol,rorelse,glbprov}.ts` med beroenden, `dockan/kropp/`, `standarden/` | kedjan är cirka 36 filer och 7 200 rader |
| Lätt bord och omräkning av rörelser | `studion/entre/verktyg/{bord,dealer,rorelser,dela}.mjs`, `scenen/media/entre/levande/bord*` och `kort.webp` | bästa vägen till telefon |
| Spelvy i 3D | `studion/entre/{bord,scen}.mjs` som förlaga, `grundscen.ts`, `Grundbord.tsx` | välj en av de två, inte båda |
| Modeller | `standarddocka_grund.glb` (4,3 MB), `standardbord_live.glb` (källa), `dealerstol.glb` (5,9 MB) | lägg tunga källor i objektlagring |
| Rörelser | urvalet på 27 klipp i `rorelser.mjs`, därefter fler platser | inte alla 568 |
| Bakgrunder | `scenen/rum.json` och webbens åtta rum | behåll fälten för licens och sha256 |
| Mönster för konfiguration | `studion/sidor/lib/webbscen.ts`, `scenen/{utseenden,spara-utseende}.ts` | |
| Utseende | `studion/webb/bordet.css`, typsnitten, `studion/sidor/lib/{markerduk,spelmarker,spelljud}.ts`, `kortatlas.png` | |
| Förlaga för spelbolaget | `visningen/components/borden-vy.tsx` | bara idén och layouten |

### Skriv om

1. **Ett konfigurationsobjekt:** schemaversion, dealer-id och GLB-version (sha256), bord (form, filt, tryck, sko, låda), bakgrund-id, ljus och kamera, ägare.
2. **Lagring:** scoutgamings databas i stället för filer i Git och `localStorage`. Behåll revisionskontrollen.
3. **Publicering:** utkast och låst publicerad version, som skapar eller uppdaterar ett spel eller rum. Lobbyn läser registret i stället för `BORDEN`.
4. **`byggScen`:** ta val som argument. Idag läses de ur `location.search`.
5. **Bakgrund i 3D-studion:** dockstudion kan bara låna rummets ljus (`?ljus=`), inte visa rummet. Rummet måste kopplas in.
6. **Spelservern:** skild från filmregister, lager och personer (`grundspel.ts` drar idag in 86 filer). Lägg till flera spelare, valfria insatser och vald GLB.
7. **Intag från games:** registrera GLB med `modellensFel` som spärr, gör en lätt webbversion och räkna om rörelserna till skelettet automatiskt.
8. **Spelbolagets vy:** samma objekt med färre val (dealer, filt, bakgrund) och behörighet per bolag.

### Ta inte med

- `dealrar/`, `filmen/` (utom `spel/spelordnare.ts` som förlaga), `personen/`, `lagret/`, `live-bj/`, `domen/`, `ankarschema/`.
- Studions produktionssidor (Karta, Granska, Beslut, Beställningar, Spegla, Skanna), `studion/docker/moln/` och `studion/entre/joey/`.
- Modeller av verkliga personer utan eget ja: `jakob-spelare.glb`, `malik-spelare.glb` samt Paows och Astrids webbmodeller. Deras ja gäller casinos startsida.
- `scenen/media/kamera`, och `scenen/media/materials` (54,6 MB) tills ytvalen behövs.

### Oklart

- **Jakob behöver bekräfta** att "den gråa studion" är dockstudion i 3D och inte bara stillbilden. De har samma utseende.
- **Bordsval:** räcker filt, yta och tillbehör? En ny bordsform kräver nya mått och rörelser.
- **Oprovat:** om GLB från games klarar ledkravet, om `?person=` fungerar i det spelbara grundbordet, och hur scenen går på telefon.
- **Beroende:** omräkningen av rörelser ligger delvis i jakobo-nystart, som inte ingick i läsningen.
