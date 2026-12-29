# Läsning: casinos scen, bord, sko, slask och bakgrunder

Läst i casino vid commit 27cce132d. Alla sökvägar är i casino om inget annat står. "Slask" är lådan för använda kort; i koden heter den `box`, `lada` och `kassering`.

## Slutsats

- **Utseendet är redan utbytbart, måtten är det inte.** Rum, filt, yta, sko och slask väljs var för sig med nycklar (`scenen/nycklar.ts` 105–178). Kamera, dealerkant, skons och slaskens plats och alla kortplatser är ett enda låst måttpaket (`standarden/table-live.ts` 244–296).
- **En scen med både film och GLB-dealer finns redan, men inte i "scenen".** Entrén ritar en GLB-dealer med rörelser och en frilagd film vid samma 3D-bord (`studion/entre/scen.mjs` 133–215, 309–327). Det är den närmaste förlagan till ytan.
- **"Scenen" själv spelar bara film.** Den har filmlager och en dörr för föremål, `addProp` (`scenen/scen.ts` 197, 697). En GLB-dealer kan sannolikt gå in den vägen (slutsats ur koden, inte provad).
- **Bakgrund kan bytas på fyra skilda vägar i dag.** Det bör bli ett register med ett fält för slag.
- **Den gröna bakgrunden och den grå studion är inte rum i scenen.** De finns i dockans editor och som en färdig platta i spelvyn. De behöver bli ett eget slag: platt färg eller studio.
- **En sko eller slask med annan form är den farligaste ändringen.** Den flyttar kortplatser och bryter filmklippens friläggning. Nytt material på samma form är ofarligt.

## 1. Vad är scenen, och hur byts delarna?

Scenen är en three.js-vy genom livebordets filmkamera. `createScene` bygger allt (`scenen/scen.ts` 177). Valen ligger i `SceneState` (26–69) med förval i `DEFAULTS` (79–103). Ett sparat utseende är bara skillnaderna mot förvalen (`scenen/utseenden.ts` 117–126).

| Del | Var den byggs | Hur den byts i dag | Utbytbar utan kod? |
|---|---|---|---|
| Kamera | `scenen/geometri.ts` 40–48 ur standarden | Vrid, zooma, flytta: nycklar 167–173. Själva filmkameran byts inte | Nej, låst |
| Ljus | `scenen/scen.ts` 193–208 (grundljus, eget ljus, en skugglampa) | Nycklar 129–142. Rummets mätta ljus läggs på bord och dealer, `scen.ts` 519–545 | Ja |
| Bakgrund | `scenen/rum.ts` 41–158 och `scenen/rum.json` | Nyckeln `room`, rad 107 | Ja: bild plus post i registret |
| Bordets form | `scenen/bord.ts`, i kod ur `LIVE` (34) | Bara `tableSize` 0,9–1,4 på prov (rad 150) | Nej |
| Bordets yta | `scenen/bord.ts` 16 (färger), 182–198 (skannade material) | `felt`, `surface`, `cloth`, `marks`, `logo`: rad 144–148 | Delvis: nytt material är en rad i kod plus filer |
| Sko | `scenen/sko-och-lada.ts` 118 | Nyckeln `shoe`, rad 155: fem utseenden | Nej, ny sko är kod |
| Slask | samma fil | Nyckeln `box`, rad 156: samma fem utseenden, valt för sig | Nej, ny slask är kod |
| Kort | Filmens kort ritas på en duk 1920×1080 under filmen, `scen.ts` 213–223 och 678–688 | `setCards(draw)` från sidan som visar scenen | Ja, kortbilder är data |
| Marker | `scenen/marker.ts` 1–24, som föremål i 3D | Sidan säger vilka högar som visas | Ja |
| Dealer | Två filmlager, `scenen/film.ts` 234–284 | `players.load(lista)`, `film.ts` 521 | Bara film |

Detaljer som styr hur ytan bör byggas:

- **Ritordning:** rum, sedan djupet rensat (`scen.ts` 480), sedan bord och föremål, sist filmen. Filmen har ritordning 5 och 6 och ritas alltid över allt (`film.ts` 249, 256). Skons plast har 4 (`sko-och-lada.ts` 162).
- **Ett föremål** är `{group, build, tick?, apply?, light?}` (`scen.ts` 230–235). Sko, slask och marker går redan in så.
- **Sko och slask väljs per rum.** Ett rumsbyte tar fram rummets eget par (`scen.ts` 669; på webben `studion/sidor/lib/webbscen.ts` 64–68).
- **Okänt rum** blir den byggda salongen i stället för ett fel (`scen.ts` 320). Det passar regeln att visningen inte får stoppa ett utfall.
- **En trasig film** hoppas över och meddelas (`film.ts` 463), en som inte svarar efter 15 sekunder (434–438).

### Fyra vägar till samma bord

| Väg | Vad den är | Film | GLB-dealer | Byte av bakgrund |
|---|---|---|---|---|
| Scenen | `scenen/scen.ts`, full 3D | Ja | Nej | `rum.json` |
| Spelvyn | `studion/sidor/components/spelet/bordsscen.ts` 72–127, platt 2D-bild från kamera 4 | Ja, egen duk överst (`SpelView.tsx` 1122–1123) | Inte sett i det lästa | `RUM` i `studion/sidor/lib/webbscen.ts` 5–8 |
| Dockans editor | `dockan/editor/scen.ts` 141, `dockan/editor/rum.ts` | Filmar ut, spelar inte in i bilden | Ja | Studio, grönt eller ett rums ljus |
| Entrén | `studion/entre/scen.mjs` 62 | Ja, 309–327 | Ja, 133–215 | `bytRum`, rad 127 |

- Spelvyn kan visa scenen i en iframe under filmen (`SpelView.tsx` 1120) eller en färdig studioplatta (rad 120, 250, 1177). Kort och film ligger då ändå i egna lager.
- `Scenval` på webben har redan fältet `typ: "film" | "modell" | "skanning"` (`webbscen.ts` 41). Valet mellan två slag av dealer finns alltså som begrepp.
- **Beställarens "studio" är grå bakgrund runt samma bord.** I spelvyn är den en bild (`studion/server/spel-routes.ts` 53), i editorn riktiga lampor och ett golv (`dockan/editor/rum.ts` 39–81).

## 2. Låsta mått och koordinater

Världen: meter, x åt bildens höger, y = 0 på filten, z mot spelaren, kameran rakt över origo (`standarden/table-live.ts` 15–17). Entrén har samma nollplan och riktningar (`studion/entre/scen.mjs` 3, 11).

| Lås | Värde | Rad i `table-live.ts` | Varför låst |
|---|---|---|---|
| Kamera 4 | brännvidd 1290,3 px, lutning 18,13°, rullning −0,16°, höjd 0,6175 m, bild 1728×972 | 31 | Alla filmer är sedda härifrån |
| Dealerkant | z = −1,5375 | 246 | Filmens stående yta står här (`film.ts` 282) |
| Filt | radie 0,7295, djup 0,714, bredd vid kanten 1,459 | 247 | Kortplatserna måste rymmas |
| Reling och hylla | bredd 0,065, 0,021 över filten | 248–249 | Film och armar möter kanten |
| Sko | fot i tre hörn, längd 0,274, bredd 0,103, höjd 0,117 bak och 0,061 fram | 250–254 | Handen drar kortet i frontens fönster |
| Klar bit framför skon | fyra hörn | 255 | Hinder för kortplatser |
| Slask | fot i tre hörn, 0,076 × 0,093, höjd 0,1575 | 256 | Handen lägger kort i den |
| Insatsmärken | sju punkter | 259 | Kort måste gå fria |
| Filt över golv | 1,05 m | 295 | Dockans ben och stol |
| Kort | 63 × 88 mm | `standarden/space.ts` | Riktigt kort |

**Kedjan som gör måtten farliga att röra:**

1. Kortplatserna räknas ut när modulen laddas (`table-live.ts` 389–426).
2. Regeln väjer för skon, den klara biten, slasken och skärkortet (331–336, 357–362). Den väjer också för armen vid skon (360) och insatsringarna (361).
3. Flyttas skon flyttas alltså kortplatser. Inspelade klipp och rörelser pekar då på de gamla.
4. Får ett kort ingen plats kastar modulen ett fel (421). Då startar inget som läser filen.

- Måtten är preliminära och mätta på en film genom en kamera (10–13). Angiven osäkerhet: 5 % på brännvidden, 2–3 cm på höjden, 0,3° på lutningen (24–27).

## 3. Hur filmen hänger ihop med scenen

| Steg | Vad som händer | Var |
|---|---|---|
| Underlag | Grön bakgrund RGB 2, 168, 63 och grön filt 26, 198, 80 | `filmen/ankarstandard.json` |
| Dockans gröna läge | Bord och bakgrund i `0x00b140`, kortrygg gul, slasken valbar | `dockan/editor/scen.ts` 80, `dockan/editor/rum.ts` 113–131 |
| Friläggning | Det gröna mäts i varje ruta, på filten och i bakgrunden var för sig | `filmen/efterarbete/lagg-pa-bord.ts` 77–79 |
| Skugga | Sparas som halvgenomskinlig svart, så att den faller på vårt bord | samma fil 39–43, 80–83 |
| Skons område | Bara hand, ärm och draget kort tas ur filmen; skon och slasken är scenens | samma fil 33–38, 44–47 |
| Spärr | Hål inne i dealern ger fel och ingen utfil | samma fil 60–64 |
| Resultat | WebM med VP9 och alfa, 24 bilder per sekund | samma fil 39–42; `standarden/space.ts` |

**I scenen**

- Filmen projiceras från filmkameran på två ytor: filten och ett stående plan vid dealerkanten (`scenen/geometri.ts` 131–138, `scenen/film.ts` 254, 282).
- Scenen gör ingen friläggning. Filmen måste redan ha alfa (`film.ts` 1–9).
- Bilden måste ha kamerans form inom 0,5 % (`film.ts` 39). Annan form spelas men rapporteras (353–354, 462).
- Kortet ritas under filmen i samma bildplan, så fingrar och skugga hamnar ovanpå (`film.ts` 198–202).
- **Vrida och zooma är exakt. Flytta kameran är bara ungefärligt** (`film.ts` 1–9; `nycklar.ts` 159, 170). Filmen är platt.

**Ljus i båda riktningar**

- Grundljuset är dockstudions lampor (`standarden/standard.ts` 78–90; nyckel `baseLight`, rad 129).
- Rummet tonar dealern: `dealerRoom`, `backLight`, `wrap` (nycklar 135, 138, 139; `film.ts` 43–130, 211–229).
- Dealern kan i stället tona rummet: `roomFromDealer` (nyckel 140; `film.ts` 143–179).
- Bordet tar rummets ljus och en skugglampa: `tableRoom` (nyckel 133; `scen.ts` 540–545).
- Rummets ljus är uträknat ur bilden och bär bildens kontrollsumma. Ljus från en annan bild underkänns (`scenen/manifest.ts` 23–29).

**Vad det betyder för en GLB-dealer (slutsatser, inte provade)**

- Den skyms av skon på riktigt, eftersom den har djup. Den tål också andra kameravinklar.
- `dealerRoom`, `wrap`, `backLight` och dealerns skugga läser filmbilden. En GLB ska i stället ta samma lampor som bordet.
- Skuggkartan ritas bara om vid ändring och två gånger i sekunden (`scen.ts` 198–203). En rörlig dealer kräver ny skugga i varje bild.
- Material på föremål måste gå genom `scen.lit`, annars missar de skärpa och skugga (`scen.ts` 696).
- Entrén har en handkontroll som lyfter en underarm som går genom duken (`studion/entre/scen.mjs` 22–59). Den är värd att ta med.
- Entrén läser kortets läge ur rörelsen, ruta för ruta (204–208). Filmen har kortets hörn i bildpunkter. Samma kortlogik behöver alltså två källor för kortets läge.

## 4. Vad som finns

### Bakgrunder

| Slag | Antal | Format | Storlek |
|---|---|---|---|
| 360°-bilder i `scenen/rum.json` | 20 | JPEG 2:1; 18 är 4096×2048, två är 1774×887 | 0,2–2,9 MB |
| Byggda rum i kod | 2 (`salong`, `hall`) | three.js, `scenen/rum.ts` 41, `scenen/spelhall.ts` | inga bilder lästa |
| Ljusrum, en lampa per lager | 3 (takvåning, brasrum, akvarium) | WebP: plattan 1728×972, varvet 2560×1280, plus JSON | 13–14 filer per rum på 11–127 kB |
| Levande delar över en 360°-bild | 6 filmer i 5 rum | MP4, `rum.ts` 149–156 | 0,1–2,1 MB |
| Platta rumsbilder på webben | 8 plus `studio` | WebP, `webbscen.ts` 5–8, byggs av `skript/spelwebb.ts` 57–92 | inte mätt |
| Entréns rum | 2 plus en ritad studiovägg | WebP 2048×1024 | 39 och 77 kB |
| Enfärgat grönt eller studio | 2 | Färg och lampor i `dockan/editor/rum.ts` 70–81 | ingen fil |

- Elva av 360°-bilderna är foton märkta CC0. Nio är genererade eller egna och märkta "ingen tredjepartslicens". Fälten är `kind`, `author`, `licence`, `sha256` och `bytes`.

### Bord

| Vad | Var | Storlek |
|---|---|---|
| Bordet i kod | `scenen/bord.ts`, 998 rader | ingen modell |
| Bordet som GLB, byggt i Blender ur samma mått | `dockan/bygge/modeller/bord/standardbord_live.glb` | 35,3 MB |
| Lätt GLB till entrén, utan demokort | `scenen/media/entre/levande/bord.json` plus tio WebP | 165 kB plus cirka 0,54 MB |
| Filtfärger | fyra i scenen (`bord.ts` 16), fyra på webben (`webbscen.ts` 9–10), fyra i entrén (`scen.mjs` 13–18) | tre skilda listor |
| Ytor | åtta (`nycklar.ts` 148), varav två skannade (`bord.ts` 182–198) | texturer upp till 9,6 MB styck |
| Bordet som platta | två PNG i `filmen/efterarbete/plattor/`, tre i `plattor/malad/` | 1728×972 |

Det finns alltså **en enda bordsform**. Resten är yta.

### Skor och slaskar

| Utseende | Vad det är | Gäller från |
|---|---|---|
| `verklig`, `rok`, `frost` | Byggda i kod ur `LIVE`; bara materialet skiljer (`sko-och-lada.ts` 239, 373) | Alla vinklar |
| `docka` | Läst ur bordets GLB: noder `sko_*` och `kassering_*` (45, 96–106) | Alla vinklar |
| `malad` | Två bilder: sko 527×280 (152 kB), slask 234×274 (42 kB) på fast plats (670–680) | Bara kamera 4 |

- Samma fem finns som 2D-ark på webben (`webbscen.ts` 29–34). Testet kräver att alla 25 par går att visa (`scenen/tester/skon.test.ts` 36).

## 5. Så läggs något nytt in utan att kort och händer hamnar fel

**Grundregel:** måttpaketet äger alla platser. Ett tillägg får ändra hur en sak ser ut, inte var den står.

### Ny bakgrund

Så går det till i dag (`scenen/README.md` 306–312, `scenen/rum.ts` 108–116):

1. JPEG 2:1 i en av fem fasta mappar, med samma namn som id.
2. Post i `rum.json`: storlek, kontrollsumma, upphov, licens, horisont, oskärpa, exponering, vridning.
3. Servern räknar ut ljuset ur bilden (`scenen/farska.ts` 1–14).

- **Risken är låg.** Inget i ett rum får stå framför bordet (`rum.ts` 7), så kort och händer påverkas inte.
- Horisonten är det som syns när den är fel. Den får justeras ±20° (`nycklar.ts` 41).
- **En bild med målat bord i** är ett annat slag. Bordet måste då tas bort och bilden läggas genom kamera 4 (`filmen/efterarbete/rum-till-scenen.py`).
- **Hinder att ta bort:** mapparna är hårdkodade (`rum.ts` 111), rummens filmer ligger i kod (149–156) och webben har en egen lista (`webbscen.ts` 5–8).

### Nytt bord

| Ändring | Krav | Påverkar klipp? |
|---|---|---|
| Ny färg, nytt tryck, nytt material | Rad i `FELTS` eller `SCANS`, tre texturer, licens i `material.json` | Nej |
| Ny GLB med samma form | Noden `bord_filt` för höjden (`dockan/editor/rum.ts` 90–106). Filtens kant, reling och hylla enligt `LIVE`. Markeringar kontrolleras mot `LIVE.cards` i mm (126) | Nej, om måtten håller |
| Större filt (`tableSize`) | Dealerkant och tryck står kvar (`scenen/bord.ts` 21–24) | Nej |
| Ny form eller flyttad kant | Nytt måttpaket och ny formversion | **Ja, alla klipp och rörelser görs om** |

Plattorna i `filmen/efterarbete/plattor/` måste göras om när bordet eller rummet ändras (`lagg-pa-bord.ts` 70–75).

### Ny sko eller slask

| Krav | Sko | Slask |
|---|---|---|
| Fot | Hörn inom 0,5 mm (`skon.test.ts` 61–80) | Hörn inom 4 mm (93–101) |
| Höjd | 0,117 bak, 0,061 fram | 0,1575 |
| Kort | Nästa kort ligger där `liveShoeCard` säger (`table-live.ts` 551–556) | Ett kort ska rymmas plant |
| Noder i GLB | `sko_*` | `kassering_*` |
| Målad bild | Egen utskärning och ruta, bara kamera 4 (`sko-till-scenen.py`) | Samma |

- **Film är strängare än GLB.** Klippen har tomt där den gamla skon stod (`lagg-pa-bord.ts` 44–47; `film.ts` 246–248). En lägre eller smalare sko kan visa ett hål i ärmen, och en högre hamnar bakom handen (slutsats ur koden).
- **GLB-dealern** klarar annan form så länge kortets fönster och slaskens öppning ligger kvar (slutsats, inte provad).

### Förslag till ytan

1. **En scen, ett måttpaket.** Ta `table-live.ts` som `innehall/bord/matt.ts`. Allt annat läser därifrån.
2. **Fyra register med samma huvud:** id, namn, version, fil, storlek, kontrollsumma, licens och upphov.
   - Bakgrund får `slag`: `farg`, `studio`, `panorama`, `ljusrum`, `platta`.
   - Bord, sko och slask får `formversion`. Den måste stämma med klippets eller rörelsens.
   - Sko och slask får `vinklar`: `alla` eller `kamera4`.
3. **En kontroll vid inläggning** som läser GLB-filen och jämför fot, höjd och nodnamn med måttpaketet. Testerna i `skon.test.ts` och måttkollen i `dockan/editor/rum.ts` 126–130 är förlagan.
4. **Dealern som utbytbar del** med två slag bakom samma gränssnitt: ladda, spela steg, var är kortet nu, städa.
5. **Ett läge för utveckling:** lägg in egen GLB, tänd hjälplinjer (nyckel `guides`, 177) och se film och GLB mot samma kortplatser.
6. **Lås fri kamera när dealern är film.** Vridning är tillåten, flytt är det inte. Med GLB är båda tillåtna.

### Mot ledarens tolkning och målbilden

- **Håller:** ytan kan vara den grå studion med valbara delar. Bakgrund, bord, sko och slask är redan skilda val.
- **Behöver ändras:** studio-kontraktet (nystart: `malbild/studio-kontrakt.md` 1.6) räknar sko och låda som val på bordet. De bör bli egna register.
- **Behöver ändras:** bakgrundsformatet (1.7) beskriver en bild runt bordet. Grönt, studio och ljusrum ryms inte utan ett fält för slag.
- **Bör sägas rakt ut:** de fyra valen är fria till utseendet, inte till formen. Annars väntar sig en utvecklare att en större sko bara fungerar.

## Filer värda att bära över

| Fil | Vad den gör | Rader | Förslag |
|---|---|---|---|
| `standarden/table-live.ts` | Kamera, bord, sko, slask, kortplatser | 565 | Flytta, men byt personnyckade delar (266–293) mot neutrala |
| `standarden/space.ts` | Kortets mått, vektorer, bildtakt | 45 | Flytta |
| `standarden/standard.ts` | Grundljus, upplösningar, standard | 156 | Flytta |
| `scenen/geometri.ts` | Bildpunkt till bord och tillbaka | 254 | Flytta |
| `scenen/film.ts` | Filmlager och kö av klipp utan synlig skarv | 593 | Flytta; dela i ljus, lager och kö |
| `scenen/bord.ts` | Bordet i kod, ytor, tryck | 998 | Bind om: färger och material till register |
| `scenen/sko-och-lada.ts` | Sko och slask, fem utseenden | 802 | Bind om: dela i sko och slask, målade rutor till register |
| `scenen/rum.ts` och `rum.json` | Rum, register, kontroll | 398 och 1127 | Bind om: fria mappar, filmer i registret, fält för slag |
| `scenen/scen.ts` | Sätter ihop allt | 702 | Skriv om med samma ordning; dealern som utbytbar del |
| `scenen/nycklar.ts` | Alla val med gränser | 334 | Bind om: ta bort utgångna nycklar och prov |
| `scenen/utseenden.ts` | Sparade utseenden som skillnader | 160 | Bind om till databasen |
| `scenen/manifest.ts`, `rumsljus.ts`, `farska.ts` | Mätt ljus per rum, giltighet | 56, 315, 64 | Flytta; kör mätningen vid uppladdning |
| `scenen/ljus.ts`, `lins.ts`, `fargshader.ts` | Skugga, lins, färg i filmen | 143, 121, 49 | Flytta |
| `scenen/marker.ts`, `bordskontakt.ts` | Marker i 3D, höjd på bordet | 280, 49 | Flytta |
| `studion/entre/scen.mjs` | GLB-dealer, rörelser, handkontroll, filmplan | 359 | Skriv om: ta 22–59, 133–215 och 309–316, lämna effekterna |
| `studion/entre/verktyg/bord.mjs` | Gör tung bords-GLB lätt | 25 | Flytta |
| `dockan/editor/rum.ts` | Studioljus, grönt läge, kontroll av bords-GLB | 155 | Flytta: källan till slagen `studio` och `farg` |
| `dockan/bygge/bygg_bord.py` | Bygger bordets GLB ur måtten | 578 | Flytta som verktyg utanför appen |
| `filmen/efterarbete/lagg-pa-bord.ts` | Friläggning till alfa | 1339 | Flytta som verktyg; behövs bara för nya klipp |
| `filmen/efterarbete/rum-till-scenen.py`, `sko-till-scenen.py` | Målad bild till rum, sko eller slask | 540, 286 | Lämna tills behovet finns |
| `bordsscen.ts`, `ljusbord.ts` i spelvyn | Platt 2D-väg | 145, 125 | Lämna, eller ersätt med färdig platta ur scenen |
| `malad-vy.ts`, `spelhall.ts`, `rumsbyte.ts`, `rok.ts`, `slitage.ts`, `mugghallare.ts` | Effekter och ett särskilt rum | 336, 513, 124, 55, 239, 203 | Lämna i första versionen |
| `kontrollplatta.ts`, `sida.ts` | Panel och sida utan ramverk | 501, 553 | Skriv om i studions gränssnitt |

Filer som inte ska följa med orört: sparade utseenden och modeller som är döpta efter personer. För filmer och rörelser gäller att ursprung och rättighet är inte klarlagda.

## Inte läst eller delvis läst

- **Delvis läst:** `scenen/bord.ts` (främst rad 1–271), `scenen/sko-och-lada.ts`, `scenen/rum.ts` (1–240), `lagg-pa-bord.ts` (1–230), `bygg_bord.py` (1–75 och funktionsnamn), `SpelView.tsx`, `table-live.ts` (delade händer och försäkring bara översiktligt).
- **Inte läst i detalj, bara via README eller filhuvud:** `ljus.ts`, `lins.ts`, `rumsljus.ts`, `dealerns-ljus.ts`, `marker.ts`, `mugghallare.ts`, `slitage.ts`, `spelhall.ts`, `rumsbyte.ts`, `rok.ts`, `malad-vy.ts`, `spellista.ts`, `kontrollplatta.ts`, `sida.ts`, `material.json`.
- **Inte läst:** `studion/webb/Scen.tsx` utöver en sökträff, `ljusrum-vy.ts`, rörelseformatet hos dockan, de flesta tester i `scenen/tester/`.
- **Inte jämfört:** games egen version av `table-live.ts`. Kontraktet säger att den har ett extra fält, `bakatM`. Det måste redas ut innan måttpaketet låses.
- **Inte kört:** ingen server, inget test, ingen bild. Påståenden om hur en GLB-dealer beter sig i scenen är slutsatser ur koden.
