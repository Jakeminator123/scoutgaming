# Studions kontrakt: formaten och vägen till en spelbar dealer

**Slutsats.** Delarna finns, men jag har inte hittat något prov där hela kedjan har körts. Games kan göra en riggad docka och ge den hela rörelsebanken. Casino kan visa en lätt docka i webbläsaren. Jag har inte hittat något prov av dagens Games-export i Casinos lätta väg, och ingen mätning av en 3D-dealer på en telefon. Målbilden bör därför bygga på en enda regel: **tunga original i studion, frysta lätta filer till spelaren, och ett bakjobb i TypeScript emellan.**

Så läses texten:
- `games/`, `casino/` och `jakobo-nystart/` är repona under `C:/Users/jakem/dev/`. Läst vid commit `ef1210e` (games), `27cce132d` (casino) och `852af92` (jakobo-nystart).
- Games arbetskopia hade 32 ändrade eller nya filer som inte var committade. Radnummer där kan flytta sig.
- "Mätt" betyder att jag har läst talet ur filen eller kört en läsande mätning på den här datorn.
- Ordet *bakning* betyder att rörelsen räknas om till färdiga ledvridningar för en viss docka.
- Ett *ankare* är en bestämd kroppsställning där ett klipp får börja eller sluta, till exempel A1 (vila).

## 1. Formaten

**Slutsats.** Åtta format räcker. Alla följer samma regler, så att inget publicerat bord kan ändras i efterhand.

Gemensamma regler (förslag):
- **Id** är små bokstäver, siffror, bindestreck och understreck, högst 63 tecken. Games har redan regeln i `games/gemensamt/person.ts:8-11`.
- **Version** är ett heltal som bara ökar. En version som har använts ändras aldrig; en ändring ger en ny version.
- **Varje fil har sha256** i databasen. Den som läser filen kontrollerar summan.
- **Stora filer ligger i objektlagret, uppgifter om dem i databasen, och bara formatbeskrivningar i repot.**
- **Mått** är meter i bordets koordinater: filten är y = 0 och z pekar mot spelaren (`casino/standarden/table-live.ts`, filhuvudet).

| Format | Fil i objektlagret | I databasen | I repot |
|---|---|---|---|
| Person och samtycke | råfilm, bilder, samtyckesfil | person, samtycke, radering | – |
| Docka | tung GLB, lätt GLB med texturer | version, mått, sha256, status | – |
| Rigg | – | riggversion på dockan | ledlista, formlista, kontroll |
| Rörelse | källspår (JSON), bakad fil per docka | version, ankare, längd, ursprung, sha256 | – |
| Rörelseschema | – | versionerat schema per spel | format och kontroll |
| Bord | lätt GLB, texturer | version, tillåtna val | mått |
| Bakgrund | bild, eventuella lager | version, ljus, horisont, licens | – |
| Scenversion | – | hela raden | format och kontroll |

### 1.1 Person och samtycke
**Personen är den enda plats där biometriskt material hör hemma, och samtycket måste finnas före första filen.**
- Fält: id, visningsnamn, längd i cm, rollprofil, skapad av, skapad när.
- Samtycke: vem, vilken text och textversion, vilka ändamål, när, hur det gavs, fil med beviset, när det togs tillbaka.
- Källa: en rad per fil med typ (skanning, film, bild), sha256, storlek och vilket samtycke den bygger på.
- Underlagets gränser finns i `games/gemensamt/personunderlag.json`: högst 256 MiB per fil och fem huvudvinklar (0, ±25 och ±45 grader).
- **Finns inte i dag:** ett samtycke från personen. Fältet `medgivande` i `games/motor/forlagor/flode.py:367` gäller köpet hos Meshy, inte personen.
- **Finns inte i dag:** full radering. `raderat` i `games/studio/server/personkort.ts:5` är en papperskorg som döljer kortet och lämnar filerna kvar.
- Krav på radering: den ska följa kedjan källa → bilder → tung docka → lätt docka → bakade rörelser → uttag, också hos Meshy. Spelhistoriken behålls med id men utan ansikte.
- Bedömning: en publicerad scen med en raderad person måste stängas eller byta dealer vid nästa rundgräns. Det är det enda skälet att en fryst version får försvinna.

### 1.2 Docka
**En docka är alltid ett par: en tung källa som bara studion läser och en lätt variant som spelaren laddar.**
- Fält: id, person, version, riggversion, höjd, handprofil, sha256 för tung och lätt fil, inställningar för förenklingen, kodversion, status (utkast, granskad, godkänd, spärrad) och vem som godkände.
- Den lätta filen pekar på sin tunga källa med sha256. En ny tung version ger alltid en ny lätt.
- Mätt på tunga filer: riggen 56,5–76,5 MB och exporten med rörelser 67,4–84,4 MB. En persondocka har 340 675 trianglar, 114 leder, 57 ansiktsformer och bilder på 49,2 MB.
- Mätt på lätta filer i Casino: 5,24 MB och 159 273 trianglar för den största, 6,11 MB och 3,38 MB för de två andra.

### 1.3 Rigg
**Riggen är ett gemensamt kontrakt, inte en fil per person. Det är den som gör att samma rörelse passar alla dockor.**
- Ledlista: 45 leder plus hals (`games/gemensamt/rigg/leder.json`, version 1).
- Ansiktsformer: 51 gemensamma och 6 som hör till personen (`games/gemensamt/rigg/mimik.json`, version 1).
- Handprofil: man eller kvinna, med 1730 mm som referenslängd (`games/gemensamt/rigg/handprofiler.json`).
- Krav som ska kontrolleras vid intag: exakt en skinnad figur, unika lednamn, hel ledkedja, vikter som summerar till 1 och högst fyra leder per hörn. Kontrollen finns i `games/rorelser/rigg/glb.ts:85-201`.
- En ändrad ledlista är en ny riggversion och kräver att alla dockor kontrolleras och bakas om.

### 1.4 Rörelse (ett spår)
**Källan är ett spår i bordets koordinater, gemensamt för alla dealrar. Den bakade filen är en kopia per docka.**
- Källspårets uppgifter: id, version, bilder per sekund (30), antal rutor, startankare, slutankare, namngivna punkter (till exempel handbyte och "kortet ligger"), kort som läggs och tas, ursprung, rättighet och sha256.
- Varje ruta har axel, armbåge, handled och 21 handpunkter per arm, huvud, blickmål, ansikte och kortets läge. Typen finns i `games/rorelser/spar.ts`.
- Mätt: 215 spår, 13 754 rutor och 23,2 MB JSON. Banken listas i `games/rorelser/bank.json`.
- Bakad fil: dockversion + rörelseversion + kodversion → ledvridningar, ansikte och kortbana per ruta.
- Fältet **rättighet** är nytt och nödvändigt: omkring 159 av 215 spår bygger på en verklig dealers film (`games/rorelser/kallor.json`). Rätten att använda dem i skarp drift är inte klarlagd.

### 1.5 Rörelseschema
**Schemat säger vad ett spel kräver av en dealer. Det ska vara data, inte kod.**
- Fält: spel, spelversion, version, lista med handlingar.
- Handling: id, namn, nivå, plats, kortnummer, startankare, slutankare, kort som läggs och tas, krävs eller valfri, och en lista med tillåtna rörelser där en är förval.
- En dealer får användas i ett spel när varje handling som krävs har en bakad och godkänd rörelse.
- Grunden finns: `games/spel/blackjack/rorelseschema.json` har 215 handlingar i 12 grupper.
- Ordningen ligger däremot i kod: `games/spel/blackjack/level-1.ts:48-58`, `level-2.ts` och `level-3.ts:10-16`.

Blackjack med nivå 1 till 4. Klipp och rutor är räknade ur Games manifest `material/bas/grunddocka.json`:

| Nivå | Klipp | Rutor | Innehåll i dag | Krävs för en runda |
|---|---|---|---|---|
| 1 | 72 | 3 630 | vila, till och från skon, kort 1–7 till varje plats, dealerns två första | ja |
| 2 | 64 | 2 792 | dela par, vända dolda kortet, dealerns kort 3–7, samla in | delvis |
| 3 | 39 | 1 794 | peka, titta, försäkring, marker in och ut | nej, men väntat |
| 4 | 8 | 734 | sju korträttningar och en väntan (dagens Extramaterial) | nej |

- **Nivå 1 räcker inte för att spela en hel runda.** Att vända dealerns dolda kort (`vand-eget`), dealerns kort 3–7 och insamlingen ligger i nivå 2.
- Förslag: schemat märker varje handling med *krävs*. Då blir minsta spelbara dealer nivå 1 plus 15 klipp ur nivå 2: `vand-eget`, DC3–DC7 och nio för insamling. Delning av par följer om bordets regler tillåter det.
- **Serverns regel:** en rörelse får aldrig avslöja ett dolt kort. Servern skickar handlingens id, och valet mellan varianter får inte bero på något som spelaren inte får veta.

### 1.6 Bord
**Bordets form är låst, eftersom rörelserna är mätta mot den. Bara utseendet är valbart.**
- Mått: filtens djup 0,714 m, bredd 1,459 m, radie 0,7295 m och 65 mm reling. Skon, lådan, sju platser och alla kortlägen finns i samma fil, `casino/standarden/table-live.ts`.
- Kameran hör till måtten: höjd 0,6175 m och lutning 18,13 grader (`table-live.ts:31`).
- Fält: id, formversion, version, lätt GLB, val för filt, yta, sko och låda, sha256.
- Dagens val: filt grön, blå, vinröd eller svart (`casino/scenen/nycklar.ts:145`), sko och låda på rad 155–156.
- Mätt: källfilen är 35,3 MB, den lätta 0,72 MB. Dealerstolen är 5,9 MB och saknar lätt variant.
- En ny bordsform är en ny *formversion*. Då måste rörelserna göras om eller riktas om, och det är inget val i studion.

### 1.7 Bakgrund
**En bakgrund är en bild runt bordet med eget ljus, inte en 3D-modell.**
- Fält: id, namn, version, fil, storlek, sha256, licens, upphov, exponering, vridning, horisont, ljus och eventuella lager för rörligt ljus.
- Formatet finns i `casino/scenen/rum.json`. Exempel: Takvåningen är 4096 × 2048 bildpunkter och 211 317 byte.
- De åtta rummen på webben räknas upp i `casino/studion/sidor/lib/webbscen.ts:5-8`, och därtill finns den grå studion.
- Licens är ett obligatoriskt fält. Utan licens får bakgrunden inte publiceras.

### 1.8 Scenversion
**Scenversionen är det bolaget väljer och det spelaren ser. Den är en rad i databasen med bara fasta versioner i.**
- Fält: id, version, dockversion, bordsversion med valt utseende, bakgrundsversion, ljus, kamera, stol, rörelseschemats version, bakningens version, skapad av och status.
- Ljus: ett grundljus och rummets eget ljus. Förvalet är grå studio (`casino/standarden/standard.ts:78-90`).
- Kamera: spelkameran är låst, eftersom kort och händer är mätta därifrån. Studion får ha fler kameror.
- Publicerat spel pekar på scenversion, spel och spelversion. En pågående runda behåller sin scenversion.
- Kontroll före publicering: alla filer finns med rätt sha256, dockan klarar spelets schema, licens och samtycke gäller och den lätta filen håller telefonens gräns.

## 2. Vägen från input till spelbar dealer

**Slutsats.** Steg 1–4 finns i Python och har körts lokalt. Steg 5–7 finns som skript i tre repon och måste bli ett jobb. Steg 8–9 finns bara delvis.

| Steg | Kod i dag | Läge |
|---|---|---|
| 1. Input: skanning, film eller bilder | `games/studio/`, `games/motor/` (mätning med MediaPipe och OpenCV) | Körd lokalt. Kameraserie provad med 15 färdiga bilder, inte med en ny fysisk skanning |
| 2. Kropp från bilder (Meshy, kostar per anrop) | `games/motor/forlagor/flode.py` | Granskningen 29 december använde simulerade svar |
| 3. Rigg i åtta steg med frysta versioner | `games/motor/person.py:12-23`, `games/motor/bygg.py` | Körd på Windows, ca 189 sekunder. Linux är oprovat |
| 4. Mänsklig granskning av ansikte och händer | `bygg.py` markerar bygget som "granska" | Finns som status, inte som flöde med ansvarig |
| 5. Bakning av rörelser | `games/produktion/dealerglb.ts:16-95` | Fungerar. Tar med nivå 1–3, men inte nivå 4 eller korten |
| 6. Lätt docka | `casino/studion/entre/verktyg/dealer.mjs` | Fungerar för casinos tre lätta modeller. Oprovad med dagens Games-export |
| 7. Packade rörelser | `casino/studion/entre/verktyg/rorelser.mjs` | Fungerar för 27 klipp. Kräver jakobo-nystart |
| 8. Grå studion: bord, bakgrund, spara | `casino/dockan/editor/`, `casino/studion/sidor/` | Finns för en lokal användare, inte med konton och databas |
| 9. Spel vid delat bord | `casino/studion/entre/scen.mjs`, `bord.mjs` | Ett smakprov med en spelare. Delat bord måste skrivas |

Uppgifterna om steg 1–3 kommer från `games/dokumentation/drift/GRANSKNING-20261229.md`. Jag har inte kört om dem.

### 2.1 Det som måste skrivas
1. Intag med samtycke, uppladdning till objektlagret och full radering.
2. Ett jobb per docka som gör steg 5–7 i följd och skriver ett kvitto med alla versioner.
3. Lätt docka i TypeScript med inställningar per docka. Dagens skript har tre antaganden som inte får följa med: att färgbilden är 8192 bildpunkter bred (`dealer.mjs:59`), att allt ovanför y = 0,55 är hals eller bröst (rad 38) och att figurens första del är kroppen (rad 25).
4. Intag av rörelser utan kodändring (avsnitt 4).
5. Uppspelning vid delat bord, styrd av serverns händelser, med sju platser.
6. En spärr: presentationen får aldrig stoppa eller ändra ett utfall. Om dockan inte laddar fortsätter spelet med kort på bordet.

`bakaDealer` hämtar i dag kod från studions mapp (`dealerglb.ts:6-7`). Det beroendet måste vändas, så att studion använder paketet och inte tvärtom.

### 2.2 Hur dockan blir lätt nog för en telefon
**Casinos väg löser nedladdningen. Den löser troligen inte grafikminnet på en enkel telefon.**

| | Tung (persondocka i games) | Lätt i dag (casino) | Förslag till telefon |
|---|---|---|---|
| Modell att ladda | 84,4 MB med rörelser | 5,24 MB | högst 4 MB (skattning) |
| Trianglar | 340 675 | 159 273 | 60 000–100 000 (skattning) |
| Färgbild | 8192² | 4096² | 2048² |
| Grafikminne för bilder | ca 537 MB (räknat) | ca 117 MB (räknat) | ca 30–45 MB (skattning) |
| Rörelser | 10,3 MB | 3,36 MB, 1,15 MB med brotli | se 2.3 |

- Så blir modellen lätt: rörelserna tas bort, 26 ansiktsformer behålls (`dealer.mjs:12`), kroppen behåller 12 procent av trianglarna, handen 90, halsen 45 och huvudet 92 (rad 42). Bilderna packas om till WebP.
- WebP gör filen liten men inte grafikminnet. Där räknas bilden uppackad. En mindre bild eller ett grafikkomprimerat format krävs, och det senare är oprovat här.
- Förslag: två lätta varianter, *telefon* och *dator*, ur samma tunga källa. Studion visar båda före godkännande.
- Bedömning: **första provet i nästa etapp bör vara en Games-docka på en riktig enkel telefon**, med mätt bildtakt, minne och laddtid. Allt annat i studion vilar på det svaret.

### 2.3 Lägen i bordets koordinater eller bakade ledvridningar
**Förslag: båda, på var sin plats. Källan sparas som lägen, och spelaren får bakade ledvridningar.**

| | Lägen i bordets koordinater | Bakade ledvridningar |
|---|---|---|
| Var | objektlagret och studion | spelarens webbläsare |
| Antal kopior | en för alla dealrar | en per docka |
| Kostnad vid visning | hela armen, handen och hudkontakten räknas per ruta | nästan ingen |
| Ny docka | inget att göra | bakas om i ett jobb |

Skälen:
- **Räknetiden är mätt.** En ruta med Games figurmodell tog i mitten (median) 15,7 ms för en persondocka och 12,3 ms för en annan. Provet var ett enda givklipp i Node på den här datorn. De långsammaste rutorna tog 51 respektive 35 ms. En bild vid 60 bilder per sekund får ta 16,7 ms, och då är ingenting ritat än. Grunddockan, som är lättare, tog 3,4 ms. En telefon är långsammare än datorn.
- **Den lätta dockan saknar det figurmodellen behöver.** `dealer.mjs:162` tömmer uppgifterna om armbågar och handprofil.
- **Bakade rutor i webbläsaren är redan visat** i `casino/studion/entre/scen.mjs:180`, som mjukar mellan två rutor.
- **Korten behåller bordets koordinater** även i den bakade filen (`rorelser.mjs:30` och `:41`). De hamnar alltså rätt även om dockan byts.

Två saker måste följa med:
- *Handen mot filten.* Mellan två bakade rutor kan handen skära filten. Casino rättar det i webbläsaren (`handkontakt`, `scen.mjs:25`). Kostnaden på telefon är inte mätt.
- *Den tunga dockan ska bakas, inte den lätta.* Lederna är desamma, så resultatet kan läggas på den lätta. Det måste bevisas genom att jämföra händerna mot korten i några rutor.

Storleken avgör hur mycket som laddas. Talen är skattningar, räknade på Casinos 1 438 byte per ruta:

| Laddning | Rutor | Som i dag | Utan armbågens hjälpleder |
|---|---|---|---|
| Nivå 1 | 3 630 | 5,2 MB | 1,9 MB |
| Nivå 2 | 2 792 | 4,0 MB | 1,4 MB |
| Nivå 3 | 1 794 | 2,6 MB | 0,9 MB |
| Nivå 4 | 734 | 1,1 MB | 0,4 MB |
| Allt | 8 950 | 12,9 MB | 4,6 MB |

- Förslag: ladda de klipp som krävs först och hämta resten i bakgrunden. En fil per klipp, inte en stor bank.
- 46 av den lätta modellens leder är hjälpleder för armbågen. De kan räknas ur armens egna vridningar i webbläsaren. Det är oprovat.
- Brotli ovanpå minskade den lätta modellens fil till en tredjedel (mätt).

## 3. Två kopior av rigg, figurmodell och bordsmått

**Slutsats.** Games kopia av rigg och figurmodell blir den enda. Casinos bordsmått blir de enda. En tredje kopia i jakobo-nystart försvinner när bakningen flyttar in.

| Del | Games | Casino | Skillnad | Behåll |
|---|---|---|---|---|
| Figurmodell (`figure-model.ts`) | 1 190 rader | 1 052 rader | Games har individuell hållning, fotplan, fri handled och bordskontakt. Casino skalar stora händer (rad 152) | Games |
| Armbåge och hand (`armbage.ts`, `hand-pose.ts`) | armbågen har 31 rader mer | handen har 112 rader mer | Games har utbyggd böjning och vridning, men bara den handkod som används | Games |
| Personlista (`persondockor.ts`) | tom | en persons mått i kod | mått hör till databasen | ingen |
| Ledlista (`standarden/rigg.ts`) | läser JSON | listan i kod | samma innehåll | Games JSON |
| Bordsmått (`standarden/table-live.ts`) | ett extra fält, `bakatM` | – | alla mått lika | Casino plus fältet |
| `space.ts`, `doll.ts`, `fingertopp.ts`, `hand-rule.ts`, `korttumboj.ts` och grunddockan (4,25 MB) | – | – | byte för byte lika | en kopia |
| Figurmodellen i `jakobo-nystart/beroenden/casino-rigg` | – | – | skiljer +337/−53 rader mot Casinos | ingen |

**Rörelserna finns också i två versioner, och de är inte lika.** Jag jämförde rutorna i Games bank med `casino/dockan/rorelser/lyft-grund-<id>.json`:
- 15 av 215 spår är lika, 109 skiljer sig och 91 finns inte under det namnet i Casino.
- Av de 109 har 27 olika längd, och 75 har armlägen som skiljer mer än 0,5 mm någonstans.
- Skälet har jag inte utrett. Games hämtade sin bank från en bestämd äldre commit (`games/rorelser/kallor.json`).
- Förslag: Games bank är källan, eftersom den har sha256 per spår och samma ställning vid varje ankare. Casinos bakade filer för de tre lätta modellerna tas inte med, utan görs om.

Följder av valet:
- Med Games regel ändras aldrig handens storlek. Casinos dockor kan därför få en annan handställning än i dag.
- Jakobo-nystart dämpar blick och sned mimik (`pipeline/roller/dealer/las-modell.mjs` med `blick.mjs`). Det försvinner med bytet. Ögonen bör därför granskas på varje docka, och dämpningen skrivas in om det behövs.
- Bedömning: placera figurmodell, ledlista och bakning i ett paket och bordsmåtten i ett annat. Bordsmåtten får inte känna till figuren, eftersom spelet behöver måtten men inte figurmodellen.

## 4. Extra klipp längs vägen

**Slutsats.** Inget verktyg i dag låter en utvecklare lägga in en ny rörelse utan kod. Casinos rörelseeditor ordnar färdiga klipp men skapar inga. Kontrollerna av ankare är däremot bra och kan föras över.

### 4.1 Vad som finns
- **Casinos rörelseeditor** (`casino/dockan/rorelseeditor/editor/`) visar *filmer* av klipp från en mapp på datorn. Den lägger dem i följd, hittar brutna skarvar (`lib/tidslinje.ts:47`), skjuter in övergångar ur en fast lista med fem klipp (rad 8 och 72) och sparar ordningen som JSON (`lib/disk.ts:31`).
- Den kan inte ändra en kroppsställning, ta emot en ny rörelse, visa 3D eller visa en annan person.
- **Casinos dockstudio** kan justera en färdig rörelse. En justering flyttar en hand, en armbåge eller blicken under en bestämd tid och ligger ovanpå rörelsen utan att ändra den (`casino/dockan/editor/rorelse.ts:96-104`).
- **Helt nya rörelser** har gjorts med Python-skript eller lyfts ur film med skripten i `casino/dockan/verktyg/`. Det är utvecklararbete per rörelse.

### 4.2 Vad som krävs
1. **Ordningen blir data.** Listorna i `level-1.ts`, `level-2.ts` och `level-3.ts` ersätts av schemat i avsnitt 1.5. De sju korträttningarna och väntan i nivå 4 blir vanliga rader i samma schema.
2. **Tempot blir data.** Klipp som i dag kortas eller riktas om i kod (`games/rorelser/gester.ts`, `kortbana.ts`) sparas som färdiga spår med egen version.
3. **Ett intag för rörelser.** Utvecklaren laddar upp ett spår eller sparar en justering från dockstudion, och anger namn, spel, handling, nivå, ursprung och rättighet.
4. **Automatisk kontroll** (4.3). Underkända klipp sparas som utkast med en begriplig förklaring.
5. **Bakning per docka** och granskning i grå studion på minst en lång och en kort docka.
6. **Godkännande** ger en ny schemaversion. Publicerade bord påverkas först när en ny scenversion läggs ut.

Bedömning: första versionen bör klara två källor, uppladdat spår och justerad rörelse. Det täcker rättningar, väntan och varianter. En editor där en rörelse ritas från grunden är ett eget projekt och bör inte ingå i stommen.

### 4.3 Hur ankarkontrollen bevaras
Två lager behövs, eftersom de fångar olika fel:

| Lager | Vad det jämför | Finns i dag |
|---|---|---|
| Källspåret | Hela ställningen i första och sista rutan måste vara exakt lika för samma ankare | `games/produktion/grunddocka.ts:59-68`, `games/spel/blackjack/schema.ts:117` |
| Varje docka | Händer, leder och ansikte får skilja högst 2 mm, 1 grad och 0,05 mot dockans låsta ankare | `casino/dockan/ankarlaset.ts:40` |

- Regeln vid intag: ett klipp måste börja och sluta i ett känt ankare. Ett nytt ankare skapas för sig, av en utvecklare.
- Systemet får aldrig jämna ut en skarv i tysthet. Webbläsarens mjuka övergång är ett skydd vid avbrott, inte en lagning.
- I Games bank har varje ankare i dag exakt en ställning (kontrollerat i `bank.json`). Det läget ska behållas.
- Övriga kontroller: 30 bilder per sekund, oförändrad armlängd, inga ryck, kort som läggs exakt i bordets kortlägen, och rätt armbågslyft vid ankaret. Mycket finns i `casino/dockan/rorelseeditor/verktyg/kontroll.py` och skrivs om till TypeScript.

## 5. Python, TypeScript och webbläsare

**Slutsats.** Python behövs fram till den färdiga tunga dockan. Allt därefter kan vara TypeScript. Webbläsaren räknar aldrig fram något som sparas som sanning.

| Var | Vad | Varför |
|---|---|---|
| **Python-worker** | mätning av bilder och film, urval av huvudvinklar, beställning hos Meshy, kropp, mun, handprofil, viktning och slutkontroll av riggen | bygger på MediaPipe, OpenCV, numpy, scipy och Blender; 13 694 rader i `games/motor` |
| **TypeScript-jobb (Node)** | intagskontroll av GLB, bakning, lätt docka, lätt bord och stol, kontroll av ankare och schema, kvitton | koden finns redan som TypeScript eller JavaScript och delas med studion |
| **TypeScript i webbappen** | konton, samtycke, databas, publicering, utlämning av filer | samma regler som resten av plattformen |
| **Webbläsaren i studion** | kamera, uppladdning, grå studion, visning av tung och lätt docka, justering av klipp | kräver bild och hand på musen |
| **Webbläsaren hos spelaren** | lätt docka, bakade rörelser, kort och marker | ingen figurmodell, ingen tung fil |

Gränsen mot Python-workern (förslag):
- **In:** jobb-id, personversion, filer med sha256, inställningar. **Ut:** en GLB, mätrapport, bilder för granskning och kvitto. Workern känner inte till spel, bolag eller publicering.
- Kön ska behålla kraven från dagens system: ett jobb hämtas av en worker i taget, ett avbrutet jobb kan tas om, och ett betalt anrop görs högst en gång.
- Workern behöver två Python-miljöer, eftersom mätningen och bygget kräver olika versioner av numpy och OpenCV. Den behöver också Blender, och Node för ett anrop till `games/motor/forlagor/forenkla.mjs`.
- Bedömning: TypeScript-jobbet bör vara en egen process, inte en del av webbappen. En bakning läser filer på 60–85 MB.

## 6. Risker och det som är obevisat

I fallande ordning. Risken är min skattning, 1 till 5.

| Nr | Risk | Poäng | Så prövas den |
|---|---|---|---|
| 1 | En 3D-dealer är för tung för en enkel telefon. Jag har inte hittat någon mätning | 5 | Lätt Games-docka med nivå 1 på en riktig telefon före annat studioarbete |
| 2 | Rätten till rörelserna från en verklig dealers film är oklar. Den gäller ca 159 av 215 spår och grunden i nivå 1–3 | 5 | Jakob avgör; annars måste ersättningsrörelser göras |
| 3 | Kedjan Games-docka → lätt docka → bakade rörelser är oprovad som helhet | 4 | En persondocka genom hela vägen; jämför händer och kort mot den tunga |
| 4 | Samtycke och full radering saknas, fast materialet är ansikten | 4 | Bygg före den första uppladdningen i nya systemet |
| 5 | Nya rörelser går inte att göra utan utvecklarskript | 4 | Bestäm att version ett tar uppladdade spår och justeringar |
| 6 | Riggkedjan har bara körts på Windows med lokal Blender | 3 | En färdig person genom workern på Linux; jämför mått och leder |
| 7 | Händer och ögon kan se fel ut trots godkända mått | 3 | Mänsklig granskning med fasta kameror och namngiven godkännare |
| 8 | Sju platser, delning och marker samtidigt är oprovat i webbläsaren | 3 | Ett delat bord med full nivå 1–3 och uppspelad runda |
| 9 | Games ändras varje dag, även i handprofil och kamera | 3 | Frys en commit att hämta från och ta senare ändringar som egna uppdrag |

Okänt efter min läsning: Meshys pris per docka, bildtakt på telefon, riggkedjans tid på en server och varför rörelsebankerna skiljer sig åt.

## Invändningar

1. **Förutsättning 19 stämmer inte om rörelseeditorn.** Där står att nya rörelser och extra klipp kommer från Casinos rörelseeditor. Den ordnar filmer av färdiga klipp och kan inte skapa eller ändra en rörelse. Förslag på ny lydelse: "Nya klipp kommer in som uppladdade spår eller som justerade rörelser från dockstudion. Editorns ordnare och skarvkontroll återanvänds."
2. **Nivåerna kan inte vara gränsen för vad en dealer måste kunna.** Nivå 1 saknar att vända det dolda kortet, dealerns kort 3–7 och insamlingen. Behåll nivåerna som indelning i studion, men låt fältet *krävs* i schemat avgöra om dealern är spelbar.
3. **"Full radering per person" är nytt arbete.** Games har en papperskorg, och inget samtycke sparas. Raderingen måste också få bryta regeln att publicerade scenversioner aldrig ändras.
