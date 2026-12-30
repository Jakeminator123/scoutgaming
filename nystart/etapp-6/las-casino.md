# Casinos studio och filmens efterarbete (läst för etapp 6)

## Slutsats

1. Casino har **ingen skärm** för att ladda upp en tagning, kapa den, frilägga eller göra kortspår. Allt det är kommandon. I 6.5 är skärmarna nya.
2. `kortfoljd.ts` (99 rader) räcker inte ensam för kort 2 till 7. Den räknar bara banor. Fingertopparna kommer ur `autogiv.ts` och själva flytten av handen görs i `hand.ts`. Målbilden nämner bara `kortfoljd.ts`.
3. Kedjan förutsätter **dockans rörelsefil**, kamera 4, 4K och casinos bord. En filmad person utan rörelsefil får inget kortspår.
4. Etapp 5 tar filmspelaren, klippvalet och bara räkningen i kortspåret. Friläggning, snitt och kort 2 till 7 ur film ligger kvar.
5. Bygg friläggning och mask som en ny, liten del. Flytta inte `lagg-pa-bord.ts` (1 339 rader). Målbildens underlag säger redan att den inte följer med.

Källa: casino `27cce132d` och förplanen för 5.1. **Mätt** = rader med `wc -l`. **Läst** = jag har läst det (ofta filhuvud, inte hela koden). **Antaget** står utskrivet. Inget är kört, inga medier är öppnade. `<d>` står för en dealers namn i en sökväg.

## 1. Skärmarna i casinos studio

Sökvägar under `studion/sidor/components/` om inget annat står. Menyn har grupperna Bygg, Material, Bord och Verktyg (`lib/verkstader.ts`).

| Skärm | Filer, rader (mätt) | Vad den gör (läst) | Etapp 5 tar | Kvar till etapp 6 |
|---|---|---|---|---|
| Skapa dealer | `skapa/` 526; `server/skapa-routes.ts` 404 | Person, bilder, mått, bygge, fyra etapper film och nästa steg som knapp eller kommando | Inget | 6.7: flödet som förlaga |
| Skanna, Spela in | `skanna/` 173 + `lib/skanning/`; `server/skanning-routes.ts` 598 | Webbkamera i femton steg; röstinspelning | Inget | 6.7: underlag. Röst ingår inte |
| Dockan (grå studion) | `dockan/editor/`: `editor.ts` 1 856, `rorelse.ts` 1 392 | Justera och spela in rörelser | `rum.ts` (155) till scenen, `glbprov.ts` (39) till *Prova egen docka* | 6.6: finlira |
| Klippkarta | `karta/` cirka 2 700; `Klippen.tsx` 405, `Vald.tsx` 532 | Rörelser, ankare, tagningar. *Klippen* väljer förval, variant eller bort | 5d och 5e bygger en ny läsande karta, utan casinofil som förlaga | 6.2: skrivbar. `Klippen.tsx` och `server/film-routes.ts` (297) är förlaga för valen (antaget lämpligt) |
| Beställningar | `calls/` 348 | **Läser bara**: pris, plan, liggare. Köp görs med kommando | Inget | 6.4 och 6.8: *Beställ* är ny |
| Granska | `proofs/` 1 053, `review/` 41 | Se och bedöma bilder och filmer | Inget | 6.5: godkänna ett snitt och en friläggning (ny, denna som förlaga) |
| Biblioteket | `bibliotek/` 411; `lagret/radera.ts` 520 | Vad som lagras och används; radera | Inget | 6.2 och 6.3: radering med spärr |
| Scenen | `scene-editor/` 293; `scenen/` | Bord, rum, ljus | Scenen, rum, sko och slask (PR 1, 3b) | Spara och lägga ut (6.1) finns inte här som casino gör det |
| Spelet | `spelet/` 2 170, varav `SpelView.tsx` 1 292 | Spela en giv | Förlaga för *Spela en hel hand* (6b) | Inget |

**Stegen i kedjan** (`dokument/kedjan.md`, läst som rubriker): rörelser, person, inspelning och set, dealer utan filmmodell, ankarbilder, film hos leverantören, register, klippning och efterarbete, scen, spel. Studion visar stegen. De tunga stegen körs i terminalen.

## 2. Från grön film till spelarens format

| Del | Filer, rader (mätt) | Vad den gör | Etapp 5 tar | Kvar till etapp 6 |
|---|---|---|---|---|
| Tagning och snitt | `filmen/setfilm.ts` 889 | Spelar in dockans film, skriver anropet, sparar original och klipprader. Snitten räknas ur dockans rutantal | Inget. F15 kapar paketets filmer, en annan källa | 6.5 och 6.8. Förslag till snitt för en **filmad person** finns inte i det jag läst |
| Register | `lagret/filmregister.ts` 1 200 | Original, klipp, ankare, val; prövar och skriver under lås | Bara fälten (4b, fil `060`) | Tagningstabell, snitt i studion (6.5) |
| Klippning | `filmen/klipp.ts` 1 149 | Skär ur originalet, kör efterarbetet steg för steg med en nyckel per steg, gör baklängesklipp | Inget | 6.4 och 6.5: idén med nyckel per steg blir jobb. Koden skrivs om (antaget) |
| Skära på hyrd maskin | `filmen/skarning/` (tre filer; `klipp-runpod.ts` 763) | Samma klippning på hyrd GPU | Inget | Inget. Dealerworkern tar rollen. GPU- och läppsynkkedjan i produkten rörs inte |
| Friläggning | `efterarbete/lagg-pa-bord.ts` 1 339 | Grön film till VP9 med alfa; skugga som halvgenomskinligt svart; spärr mot hål; skriver också kortspår och kortlager | **Följer inte med.** 4a har en egen grön nyckel vid uppspelning, kalibrerad mot paketets skarvbilder | 6.5: ny |
| Spärr mot dubblettrutor | `dubbletter.ts` 46, `kvarlamnat-vitt.ts` 54 | Fäller en kodning som hackar; mäter kvarliggande kort | Inget | 6.5: ta `dubbletter.ts` som prov |
| Färg och takt | `filmton.ts` 126, `fargpass.ts` 86, `filmlager.py` 161, `i-dockans-takt.ts` 127, `inspelning/ankarfarg.ts` 115 | En fast ton per klipp; filmen i dockans takt | Inget | 6.8, bara för köpt film |
| Kort i köpt film | `utan-liggande-kort.py` 1 604, `utan-filmens-kort.py` 942, `tom-slask.py` 413, `manschett.py` 64 | Tar bort kort som filmmodellen ritat på filt och i slask; mäter mörk ärm | Inget | **Bör vänta.** Rättar fel i en viss leverantörs film. Tas in först om köpt film visar samma fel |

**Formatet skiljer sig.** Casino lämnar WebM med alfa. Spelarens format är MP4 med bilden överst och masken under, 24 bilder/s (5.1 avsnitt 2). Steget alfa till mask finns inte i casinos kedja (läst i filhuvuden) och måste skrivas.

**Återanvändbart ur friläggningen:** grönhetsmåttet (`lagg-pa-bord.ts`, ungefär rad 214 till 232), skuggan som kvot mot rent grönt och spärren mot hål. Kommentarerna beskriver svåra fall (skugga i armhålan, grönt sken på mörkt tyg) som bör bli prov, utan personnamn.

## 3. Kortspåret

| Del | Filer, rader (mätt) | Vad den gör | Etapp 5 tar | Kvar till etapp 6 |
|---|---|---|---|---|
| Kortlagret | `kortlager.ts` 219, `kortlagrets-filer.ts` 55 | Hål där filmens kort låg, och kortets fyra hörn per ruta. Valören ritas av spelet | **Bara räkningen** till `innehall/filmklipp/kortspar.ts` (4b). Inga startade program | 6.5: det som startar program, och hålet i masken |
| Insamlingen | `insamlingslager.ts` 235 | Väg per ruta ur dockans rörelse, så att bara korten på bordet samlas in | Räkningen (4b) | 6.5 bara om insamling ska filmas utan kort |
| Markerspår | `studion/server/markerspar.ts` 91 | Räknar markernas spår | Binds om enligt `scenytan.md`; inte i 5.1:s tabell (antaget uppskjutet) | Kontrollera mot 5.1 |

**Gräns:** spåret kommer ur rörelsefilen för dockan, i den version filmen gjordes efter, inte ur filmens bildpunkter (`kortlager.ts`, `scenytan.md`: utan rörelse går det inte att räkna). Etapp 6 måste därför antingen kräva att en tagning följer en rörelse, eller ta emot ett färdigt spår. **Avgörande:** kräv rörelse i 6.5. Skäl: casino har ingen spårning ur bild att flytta, och filmad person kan spela efter dockans film.

## 4. Kort 2 till 7 ur film

| Led | Fil, rader (mätt) | Vad det gör | Bundet till (läst) |
|---|---|---|---|
| 1. Banor | `efterarbete/kortfoljd.ts` 99; prov `tester/kortfoljd.test.ts` 104 | In: kortspår för kort 1, fingertopp per ruta, upp till sju mål. Ut: hörn per kort och ruta, och handens förflyttning. Nekar över `maxFlyttPx` | Ren räkning, inget bord eller kamera. Mål skickas in |
| 2. Fingertoppar och mål | `efterarbete/autogiv.ts` 84 | Hittar landningen, söker handen på färg, bygger trappan med sju mål, anger masken längs ärmen | 3840 × 2160, casinos bord och kamera, kortets mått, gräns 145 bildpunkter, **tröskel för hudfärg** |
| 3. Flytta handen | `giv/<d>-k4/hand.ts` 74 | Förskjuter handen i bilden, tonar längs ärmen, räknar om skuggan | 4K och fasta utsnitt för kamera 4 |
| 4. Serie | `giv/serie.ts` 144, `giv/fran-c1.ts` 28 | Ett frilagt kort 1 till sju visningsfilmer och sju spellager, med kvitto | Registret och klippens namn |
| 5. Snabbretur | `giv/<d>-k4/fordrag.py` 137, `egna.py` 139, `manschett.ts` 132, `studiolager.py` 75 | Fördrag, dealerns egna kort, ärmskydd | En enda dealers material |

| Led | Förslag för 6.5 | Skäl |
|---|---|---|
| 1 | Flytta med sitt prov | Ren, provad, beslutad |
| 2 | Skriv om. Målen ur `innehall/bord` och takten ur rörelselistan | Casinos trappa gäller inte: etapp 5 tar kortens platser ur games (F9) |
| 3 | Bind om: utsnitten räknas ur fingertoppen och bildens storlek | `hand.ts` tar redan en punkt i stället för ett platsnummer |
| 4 | Skriv om som jobb. Läs antal kort och rörelser ur listan | Antal och filtyper får inte låsas |
| 5 | Ta inte in | Personbundet. Överlapp har en egen väg i 5.1 |

Räkningen i games, `harled.ts` (5.1 F13), ger kort 2 till 7 för docka. Casinos väg gäller bara film med kortet i bilden. De två ska dela mål (kortens platser), inte kod.

## 5. Risker och det jag inte vet

| Risk eller lucka | Sannolikhet (skattning, 1–5) | Påverkan (1–5) | Vad som görs |
|---|---:|---:|---|
| Sökningen efter fingertoppen missar andra hudtoner, handskar eller ljus | 4 | 4 | Studion får visa punkten och låta utvecklaren flytta den per ruta |
| Flytten syns på kläder med mönster, eller vid långa flyttar | 3 | 3 | Visa alla sju bredvid varandra före godkännande |
| Kort 4 till 7 och hand 2 är inte visade i film (klippmetoden, avsnitt 7) | 3 | 3 | Första provet i 6.5 görs där flytten är störst |
| Skattningen 600 rader för casinos efterarbete i 6.5 håller inte om friläggningen räknas in | 3 | 3 | Skatta friläggning och mask som egen rad |
| `lagg-pa-bord.ts`, `klipp.ts`, `setfilm.ts`, `utan-*.py` är inte lästa i sin helhet | – | – | Läs innan PR:en för friläggningen skrivs |

**Namn:** flera filer, mappar, kommentarer och id:n i kedjan bär personnamn. Allt som flyttas tvättas före första committen (samma ordning som 5.1).
