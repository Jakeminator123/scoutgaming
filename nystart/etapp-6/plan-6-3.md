# Förplan: film och klipp (6.5 och 6.8)

Skriven 30 december 2026 mot `main` på `7aa5d8329`, den gamla koden på `09a3002b`, casino på `27cce132d` och games på `dbeffa6`. Bara läst: inget prov är kört och inget köpt.

**[dorrar-6.md](dorrar-6.md) går före den här planen där de skiljer sig.** Där står också läget 30 december och ledarens tjugo avgöranden (avsnitt 2).

**Så läses talen:** *mätt* är radräkning eller mätning i källan. *Räknat* är uträknat ur lästa tal. *Skattat* är min bedömning. **Läst** är öppnat av mig. **Antar** är inte prövat.

## Slutsats

- **6.5 är en kedja med fyra steg:** ladda upp en tagning, kapa den, gör spelarens film, räkna fram fler kort. Varje steg syns för sig och går att använda utan nästa.
- **Snitten kommer ur rörelserna, inte ur ett nummer.** En tagning är en följd av led ur rörelselistan. Ledens längder ger förslaget, bilden mäts runt varje snitt, och utvecklaren flyttar en ruta i taget. Byter ägaren nivåer eller klipp byts förslaget, inte koden.
- **Kortspåret kommer ur rörelsen och kameran, inte ur bilden.** Då behövs ingen hudfärg, ingen fast bildstorlek och inget fast antal kort. En tagning som inte följer en rörelse går att kapa, men dess givar nekas utan ett färdigt kortspår.
- **Originalet behålls tills du raderar det.** Ändras snitten eller rörelserna kapas samma tagning om utan ny film och utan nytt köp. *Radera tagningen* finns i 6.5-2, och är låst med klippens namn så länge något klipp använder den.
- **6.8 börjar med provet utan kostnad, och det byggs nu:** 6.8-1 går först i våg 0. Köpen kommer sist, efter 6.3 och 6.4, ett ja i taget.
- **GPU-workern och läppsynkkedjan rörs inte.** Friläggningen är vanlig räkning och FFmpeg i den nya dealerworkern. Ingen leverans här läser, ändrar eller stänger något i den kedjan.
- **Planen är större än målbildens tal.** 17 PR:er och omkring 8 010 rader med prov (skattat), mot 4 600 till 4 950 i målbilden (skattat där). Skillnaden är förarbetena: databasen, formatet, FFmpeg, friläggningens räkning och en påhittad leverantör att prova mot.

| Del | PR:er som syns | Rader (skattat) | Förarbeten | Rader (skattat) | Målbilden (skattat) |
|---|---:|---:|---:|---:|---:|
| 6.5 Film | 6 | 3 220 | 5 | 2 270 | 3 100 |
| 6.8 Prov, ankarbilder, köp | 4 | 1 860 | 2 | 660 | 1 500, och en del av 350 |
| **Summa** | **10** | **5 080** | **7** | **2 930** | **4 600 till 4 950** |

## 1. Vad delen levererar

**När 6.5 är klar** kan en utvecklare gå från en film på sin dator till klipp i kartan, utan kod:

| Steg | Ägaren ser och klickar |
|---|---|
| 1. *Ladda upp en tagning* | Väljer dealer och drar in filmen. Saknar dealern person frågar sidan *Syns en verklig person?*, med *Ja* som förval. Följden är ifylld om filmen gjordes ur en beställning, annars väljer han vad dealern gör, i ordning, ur kartans klippkort. Sidan säger längd, storlek och takt, och nekar i klartext det som inte går |
| 2. *Kapa* | Filmen som en remsa med ett streck vid varje ankare. Under varje streck: rutan före och efter, och hur mycket bilden hoppar. *En ruta bakåt*, *En ruta framåt*, *Spela skarven*. Grönt, gult eller rött per snitt. *Radera tagningen* ligger under *Mer* |
| 3. *Gör klippen* | Klippen kommer in i kartan som *Ny, inte granskad*, frilagda, framför dealerns egen bakgrund och bord. *Godkänn*, *Underkänn*, *Gör om* |
| 4. *Kort i handen* | Spelets kort följer handen i filmen. Ett kryss visar var kortet ligger. Rätt landningsruta går att peka ut |
| 5. *Räkna fram fler kort* | Alla kort som går att räkna fram ur det filmade, bredvid varandra. Störst flytt först. Det som flyttas för långt visas som *Behöver egen film* |

**När 6.8 är klar** kan han dessutom:

- se **samma giv i gammal och ny version av games** bredvid varandra, stega båda samtidigt och läsa avståndet mellan hand och kort ruta för ruta (gratis, lokalt)
- godkänna **ankarbilder** i en vy där bilden och dockans ruta växlar med ett klick
- läsa en **tagningsplan** med kortens direktiv, pris, högsta pris och vad som är kvar av dagens tak, allt i USD, och trycka ja per beställning. Klippen som redan finns köps inte igen
- få hem filmen som en vanlig tagning. Den går samma väg som en uppladdad: kapa, granska, räkna fram fler kort.

**Få val:** friläggningen har inga reglage. Blir den fel finns *Gör om* och *Underkänn*, och mätvärdena ligger hopfällda under *Mer om filen*.

### Om ägaren byter nivåer eller klipp

Allt nedan är data om inget annat står. Inga antal, id:n eller filtyper står i kod eller prov.

| Ägaren | Det som händer | Kod som ändras | Film som redan finns |
|---|---|---|---|
| Lägger till ett klipp | Ett nytt hål i kartan. Det går att välja i en tagnings följd | Ingen | Orörd |
| Tar bort ett klipp | Klippkortet försvinner ur det som krävs | Ingen | Ligger kvar, märkt *Används inte*. Låsta scener spelar den |
| Delar en giv i fler led, eller slår ihop led | Nya snitt föreslås ur de nya längderna | Ingen | Kan kapas om ur originalet, utan kostnad |
| Flyttar klipp mellan nivåer | Filtret och ordningen i kartan ändras | Ingen. Databasens gräns 1 till 4 tas bort i 6.2-F1 och blir *minst 1* | Orörd |
| Byter namn på eller lägger till ett ankare | Nya ändar i följden. En ny ankarbild behövs före ett köp | Ingen. Namnet är fri text i databasen | Orörd |
| Ändrar posen i ett ankare | Ankarversionen ändras, eftersom den räknas ur innehållet | Ingen | Möter bara klipp med den gamla versionen. Sidan listar vad som behöver filmas om |
| Gör om en rörelse mellan samma ankare | Klippet märks *Följer en äldre rörelse*. Ett planerat köp på den gamla nekas | Ingen | Spelar vidare |
| Flyttar kortplatserna | Kortspår och framräknade kort räknas om | Ingen | Det filmade första kortet ligger fel. Räkna fram det ur filmen om flytten ryms, annars filma om |
| Byter bildtakt, bildstorlek eller utsnitt | Läses per klipp | Ingen för hela tal. En takt med decimaler avrundas till närmaste hela, ruta för ruta | Orörd |
| Lämnar en ny filtyp | Läses om FFmpeg kan den | En rad i `FILTYPER` (`grund/filer/format.ts`) om typen inte står där | Orörd |
| Byter spelarens filmformat | Ett nytt värde för genomskinlighet, och klippen görs om ur originalen | Filmspelaren (5.1) och ett kodningssteg | Går att göra om, utan kostnad |
| Ger dealern något nytt att göra | Går att filma och kapa direkt | En rad i `HANDLINGAR` i `spel/blackjack` innan spelet kan använda den | Orörd |
| Byter kamera eller bordets form | Ny filmdealerversion | Ingen | Allt måste filmas om. Databasen nekar att de blandas |

**Så visas det att planen tål det:** två påhittade smålistor av helt olika form körs genom samma prov. Den ena har få hela givar. Den andra har kapade led, andra ankarnamn, fler kort, annan takt, annan bildstorlek och annan filtyp. Ett eget prov läser alla ankarnamn och nycklar ur den riktiga listan och fäller filmkoden om något av dem står utskrivet i den.

**Tre saker är fasta i databasen**, och de ändras bara med en databasfil: metoden (fyra värden), hur ett klipp är härlett (*flyttat kort* eller *baklänges*) och att bildtakten är ett helt tal.

## 2. Skärmar, jobb och format

Skärmarna är nya: casino har ingen skärm för att ladda upp, kapa eller frilägga (läst). Förlagan gäller räkningen bakom.

### Skärmar

| Vad | Förlaga | Ny plats |
|---|---|---|
| *Tagningar*: listan per dealer, och uppladdningen | `Filmottagning` ur 6.3-F5. Ingen skärm att utgå från för listan | `ytor/studio/app/(studion)/3-rorelser/tagning/` |
| *Kapa*: remsan, strecken, rutan före och efter | games `produktion/klipp.ts` (kartan och dess kontroll) | `.../tagning/[id]/snitt.tsx` |
| *Radera tagningen*, med klippen som kom ur den | [studio-och-kort](../malbild/studio-och-kort.md), avsnitt 4 | `.../tagning/[id]/radera.tsx` |
| *Spela skarven* | 5.1 `visning/scen3d/filmspelare.ts` | `.../tagning/[id]/skarv.tsx` |
| Granskning av nya klipp | casino `studion/sidor/vyer/proofs` och `review` | `3-rorelser/granska-klipp.tsx` ur 6.2-1. Här läggs *Gör om* till |
| *Räkna fram fler kort*: rutnätet | games, vyn *Film från C1* | `.../tagning/[id]/kort.tsx` |
| Gammal och ny bredvid varandra | – | `prov/klick/sidan/jamfor.ts` |
| *Ankarbilder*: bild och docka växlar | casino `filmen/inspelning/setbilder.ts` | `.../3-rorelser/ankarbilder/` |
| *Tagningsplan* med pris och ja | casino `studion/sidor/vyer/calls` | `.../3-rorelser/bestall-film/` |

Mapparna under `(studion)/3-rorelser` följer 5.0 PR 4 och 5.1 PR 5d. Rutterna ligger under `/studio/api`, är `skyddad()` och kräver `innehall.skriva`, och köpet `jobb.kopa`. **Säkerhetsregeln för 3D och film är en rad per sida:** 6.5-2 lägger den på `tagning/[id]` och 6.8-2 på `ankarbilder`, med ett klickprov med tom konsol för var och en.

### Jobb i dealerworkern

Varje jobb är en funktion som tar en mapp in och ger en mapp ut. Den går därför att köra som kommando och prova utan kö och databas.

| Jobb | Gör | Förlaga | Ny plats |
|---|---|---|---|
| `las-tagning` | Läser takt, storlek och antal rutor. Mäter det gröna över hela tagningen. Sparar tagningen, det första förslaget till snitt och stillbilder runt varje snitt, med en rad i `film_take_stills` per bild | games `produktion/klipp.ts` (`lasFilm`), casino `lagg-pa-bord.ts` (mätningen av rent grönt) | `tjanster/dealerworker/jobb/las-tagning.ts` |
| `kapa-tagning` | Skär vid exakta rutor, frilägger, gör masken, räknar kortspåret, kodar en gång och sparar klippen | casino `filmen/klipp.ts` (`skarMedFfmpeg`), `lagg-pa-bord.ts` | `.../jobb/kapa-tagning.ts` |
| `rakna-kort` | Flyttar handen och gör film och kortspår för varje mål | games `verktyg/film/efterarbete.py`, casino `hand.ts` i en dealers mapp under `filmen/giv` | `.../jobb/rakna-kort.ts` |
| `gor-ankarbild` | Beställer en ankarbild ur referensbilderna och dockans ruta | casino `filmen/inspelning/setbilder.ts` | `.../jobb/gor-ankarbild.ts` |
| `kop-tagning` | Beställer filmen, hämtar hem den och lägger in den som en tagning | casino `filmen/setfilm.ts`, `runway-api.ts` | `.../jobb/kop-tagning.ts` |
| Start av FFmpeg | Rutor in och ut genom rör, tidsgräns, inga hemligheter till programmet | gamla `services/studio-worker/kinds/snabblage.mjs` rad 173 till 233 och 304 till 359 | `tjanster/dealerworker/steg.ts`, som startar vilket program som helst, och `film/ffmpeg.ts` ovanpå den |
| Filmtjänstens klient | Skicka, hämta och radera, genom gränssnittet i 6.4-F5 | casino `filmen/runway-api.ts` | `tjanster/dealerworker/leverantor/film.ts` |

### Format och räkning (ren kod, inget program startas)

| Vad | Förlaga | Ny plats |
|---|---|---|
| Tagning, led och snitt. `foreslaSnitt`, `provaSnitt`, `lageMotListan` | games `produktion/klipp.ts`, listans `skarvar` | `innehall/filmklipp/tagning.ts` |
| Friläggning, hålspärr och mask | casino `lagg-pa-bord.ts` (idéerna), games `frilagg()` | `innehall/filmklipp/frilagg.ts` |
| Kortspår ur rörelsen | 5.1 PR 4b `innehall/filmklipp/kortspar.ts`, games `studio/server/filmplan.ts` | Samma fil, en ny funktion |
| Kortet följer fingret till ett nytt mål | casino `filmen/efterarbete/kortfoljd.ts` | `innehall/filmklipp/kortfoljd.ts` |
| Handen flyttas i bilden | games `flytta()` | `innehall/filmklipp/flytta-hand.ts` |
| Hopp vid snittet, och kodning som hackar | casino `ankaravstand.ts`, `dubbletter.ts` | `innehall/filmklipp/matning.ts` |
| Tagningsplanen | casino `filmen/planering/tagningsplan.ts` | `innehall/filmklipp/tagningsplan.ts` |
| Ankarbilden och när den är för gammal | casino `filmen/planering/ankarprov.ts` | `innehall/filmklipp/ankarbild.ts` |

**Fyra avgöranden om räkningen:**

1. **TypeScript, inte Python.** Friläggningen och handflytten är ren räkning på bildpunkter. Då behöver delen bara FFmpeg, provas utan program och väntar inte på workerns Pythonmiljö. Farten är inte mätt.
2. **Tiden har knutar.** Varje led bär par av dockans ruta och filmens ruta: start, landning och slut, och fler om det behövs. Mellan knutarna går tiden jämnt. Samma tanke finns i games efterarbete, som låser start, landning och slut oavsett filmens takt.
3. **Snitten sparas i versioner.** Workerns förslag är version 1, utvecklarens ändring nästa. Klippet pekar på den version det kapades ur.
4. **Samma utsnitt för alla klipp ur en tagning.** Annars hoppar dealern i sidled mellan klippen. Storleken väljs ur spelarens tak: 1152 × 960 med masken under blir 8 640 av 8 704 makroblock, hel 1080p blir 16 200 (räknat).

**Kort som syns i filmen, eller inte.** Tagningen säger vilket. En person bör filmas utan kort: då ligger spelets kort under handen, som i games. En köpt film brukar visa kortet: då blir ytan där filmens kort syns ett hål i masken, inom det område som rörelsen pekar ut, och spelets kort syns där.

## 3. Rader ur flyttlistan

**Ingen rad i flyttlistan hör bara hit** (0 av 7 i avsnittet för etapp 6, steg 3, mätt). En rad delas med 6.4 och 6.7, och byggs en gång här:

| Dagens fil | Ny plats | Sätt | Rader |
|---|---|---|---:|
| `services/studio-worker/kinds/snabblage.mjs` | `tjanster/dealerworker/steg.ts` (6.5-F1). 6.4-3 och 6.7-1 använder samma fil | Skriv om | 117 av 389 är facit (räknat ur noten) |

De andra sex raderna är kön och workern och går med 6.4. Den gamla filen raderas inte här: den gamla snabbkedjan startar sina steg genom den (läst), och strykningen i den gamla kön väntar på ägarens ord. GPU-workern och läppsynkkedjan rörs inte.

**Ur casino och games, utanför flyttlistan:**

| Källa | Sätt | Rader i källan (mätt) | Kvar i nytt (skattat) | Vad som binds om |
|---|---|---:|---:|---|
| casino `efterarbete/kortfoljd.ts` | Bind om | 99 | 110 | Tre lås bort: högst sju mål, kortets nummer som plats i listan, och returen på åtta fasta rutor. Målen får egna nycklar, och returen räknas i sekunder |
| casino `efterarbete/lagg-pa-bord.ts` | Skriv om, bara idéerna | 1 339 | 260 | Bordet, dockans fil, kameran och 4K bort. Kvar: grönt mätt mot tagningens rena gröna, skugga som kvot, hålspärr och mått som följer bildbredden |
| casino `efterarbete/ankaravstand.ts`, `dubbletter.ts` | Flytta | 67 | 70 | – |
| casino `efterarbete/autogiv.ts` | Tas inte med | 84 | 0 | Söker hudfärg i en fast 4K-bild. Rörelsen ger samma svar |
| casino `filmen/klipp.ts` | Skriv om | 1 149 | 80 | Bara skärningen vid exakta rutor. Vägen baklänges finns i `harled.ts` |
| casino `planering/tagningsplan.ts`, `ankarprov.ts` | Skriv om | 503 | 260 | Bågarna kommer ur F15:s graf. Pris, minsta längd och antal mellanbilder kommer in som argument |
| casino `inspelning/setbilder.ts`, `ankarbilder.ts` | Skriv om | 185 | 120 | Ankarna ur listan, inte ur en fast mapp |
| casino `runway-api.ts`, `setfilm.ts` | Skriv om | 1 641 | 260 | Bara anropen. Liggaren och fullmakten blir `purchases` och `purchase_limits` (6.4) |
| games `verktyg/film/efterarbete.py` | Skriv om i TypeScript | 288 | 150 | `flytta()`, `frilagg()` och tidens knutar. `dealerarm()` tas inte med (omkring 80 rader, räknat): fasta mått för en enda bild |
| games `studio/server/filmplan.ts` | Bind om | 79 | 90 | Målen ur `harled.flyttaKort`, projektionen ur `innehall/bord/geometri` |
| games `produktion/klipp.ts` | Skriv om | 140 | 90 | Kartan blir snittversioner i databasen |
| gamla `snabblage/lib/ankare.mjs` | Skriv om | 336 | 110 | Bara toningen mot ankaret och spärren för fel pose |

Ur casinos `filmen/efterarbete` väntar städningen av filmmodellens påhittade kort (`utan-liggande-kort.py`, `utan-filmens-kort.py`, `tom-slask.py`, 2 959 rader, mätt). Ett påhittat kort betyder omtagning. Ingen docka, rörelse eller film tas från casino.

## 4. Databasen

**Två databasfiler, *tagningar* och *ankarbilder*. Ledaren delar ut numren när PR:en är nästa att merga.** Ingen egen låsklass behövs: där en dealer måste låsas används dealerlåset ur 6.1.

### Filen *tagningar* (6.5-F3)

| Tabell | Kolumner | Regler |
|---|---|---|
| `studio.film_takes`, en per film | `id`, dealern (slaget film), `order_id` (tomt för en uppladdad), `camera`, `table_shape`, `method` och `quality` (samma värden som `film_clips`), `original_asset_id`, `processed_asset_id` (dockans film, tom om den saknas), `frames`, `fps`, `width`, `height`, `cards` (syns eller syns inte), `measured` jsonb (det rena gröna), `created_by`, `created_at`, `removed_at` och `removed_by` | Fast efter första skrivningen, utom de två sista som fylls en gång |
| `studio.film_take_stills`, en per stillbild runt ett snitt | `take_id`, `frame`, `asset_id`. Nyckel: tagningen och rutan | Bilderna är privata och kan visa ett ansikte. De har dealerns person, går med i spärren *person följer dealer*, i vyn `dealer_files` och i raderingens lista |
| `studio.film_take_cuts`, en rad per version av snitten | `take_id`, `version`, `cuts` jsonb, `created_by`, `created_at`. Nyckel: tagningen och versionen | Fast. Formatet står i `innehall/filmklipp/tagning.ts` och prövas när raden skrivs och när jobbet läser den. Högst 200 000 tecken |
| `studio.film_clips`, nya kolumner | `take_id`, `cut_version`, `cut_position`. Alla tre eller ingen | Främmande nyckel till snittversionen. Tomt för klipp som kommit in på annat sätt |

- **Snitten är jsonb** därför att formatet ska kunna ändras utan databasfil. Allt som måste stämma prövas ändå när klippet skrivs: rörelse med version, rutorna, dealern och platsen har redan nycklar i `film_clips`.
- **Vakten `film_clip_files_apart` utökas:** en tagnings original och dockfilm räknas som underlag också innan något klipp är kapat, så att originalet aldrig kan bli spelarens film.
- **Beställningens nummer** på klippet finns från 6.4-F1, och på tagningen från den här filen.
- **6.4-3 (*Docka filmad*) skriver samma tabeller.** Det finns ett snittformat för uppladdad film, dockans film och köpt film.

### Filen *ankarbilder* (6.8-F1)

| Tabell | Kolumner | Regler |
|---|---|---|
| `studio.film_anchor_images` | Dealern, `anchor`, `anchor_version`, målet (`seat`, `hand`, `card`, `direction`, tomma när ankaret inte har något mål), `camera`, `light`, rörelse med version och ruta, `dock_asset_id`, `image_asset_id`, jobbet, granskning med vem och när | Fast utom granskningen. Bilden är privat |
| `studio.purchases` | Ändras inte här. `dealer_id`, och att `person_id` får vara tom när dealern saknar person, kommer med 6.4-F1 | Så går skarvprovet att köpa på en dealer utan verklig person |

### Rättigheter per roll

| Roll | `film_takes` och `film_take_stills` | `film_take_cuts` | `film_clips` | `film_anchor_images` |
|---|---|---|---|---|
| `studio` | Läsa. Fylla `removed_at` och `removed_by` | Läsa, lägga till | Som i dag: läsa, lägga till, granska | Läsa, granska |
| `dealerworker` | Läsa, lägga till | Läsa, lägga till | Läsa, **lägga till** utom rättighet, anmärkning och granskning | Läsa, lägga till utom granskning |
| `webb` | Inget | Inget | Som i dag. De tre nya kolumnerna syns inte | Inget |
| `spelserver` | Inget | Inget | Inget | Inget |

Workern får lägga till klipp för att de ska komma in även om fliken stängs. Mönstret finns redan för `dealer_versions`. Rätten ges i 6.4-F1, inte här. Klippets rad på kartan (klippvalen) skriver bara studion.

### Lås och transaktioner

| Fall | Så går det till |
|---|---|
| Klipp ur en tagning | En transaktion per tagning, i READ COMMITTED. Alla klipp i den delar original och dockfilm, så fillåsen i `film_clip_files_apart` kan inte korsas (läst i triggern, inte provat). Klipp ur två tagningar läggs aldrig i samma transaktion |
| Två trycker *Kapa* samtidigt | Snittversionens nyckel nekar den andra: *Någon hann före. Läs om.* |
| Två klick på samma knapp | Beställningsnyckeln i `grund/jobb` (6.4) ger ett jobb |
| Jobbet har tappats, avbrutits eller personen har raderats | Raderna skrivs i samma transaktion som frågan om jobbet fortfarande är workerns och personen är aktiv (krav 6 och 9 i `KRAV.md`) |
| Filen är sparad men raden föll | Filen har redan en rad i `assets`, så städningen hittar den (krav 13) |
| *Radera tagningen* | Under dealerlåset. Nekas med klippens namn så länge ett klipp som inte är raderat pekar på tagningen. Annars begärs original, dockfilm och stillbilder bort, och dealerworkerns städning (6.3-F4) tar dem |

**Radering av en person:** spelarens film ligger i det publika lagret och kan aldrig bära personens id, eftersom databasen nekar det. Raderingen i 6.3 går därför från personen till dealern genom vyerna `studio.dealer_files` och `studio.person_files` (6.3-F1). Båda filerna lägger till sina tabeller i vyn `dealer_files` och i raderingens lista, och ett prov fäller en ny tabell med dealer och fil som saknas där. Kolumnen `measured` och snitten bär bara tal.

## 5. Dörrarna

### Finns eller är planerade

| Paket | Funktion | Används till | Läge |
|---|---|---|---|
| `grund-filer` | `bestallTillstand`, `hamtaNyckel`, `lasTillstand`, `provaUppladdning`, `slutforUppladdning` | Uppladdningen, högst 1 GiB och 15 minuter | Finns |
| `grund-filer` | `registreraFil`, `skapaPrivatLager().medProvadFil`, `.spara`, `.lamnaUt` (också delar av filen), `skapaPubliktLager().spara` | Workerns filer, och filmen i studion | Finns |
| `grund-konton` | `skyddad(app, krav, gor)`, rätterna `innehall.skriva` och `jobb.kopa` | Rutterna | Finns |
| `innehall-rorelser/harled` | `flyttaKort(kalla, mal, matt)`, `baklanges(kalla, ny)` | Fler kort ur film | Finns |
| `innehall-bord/geometri`, `/platser`, `/matt` | `tillBild(punkt, kamera)`, `kortHorn(lage)`, `kortplats(id)`, `PLATSVERSION`, `MATT` | Projektionen | Finns |
| `innehall-rorelser` | Listan och `lasSpar` (5.1 F14), graf, vägar och täckning (5.1 F15) | Snitt, spår och tagningsplan | Finns |
| `innehall-filmklipp` | `format`, `kontroll`, `kortspar`, `lagring` (5.1 PR 4b och 5a) | Klippets format och inläggning | Planerat |
| `visning-scen3d` | Filmspelaren med mask (5.1 PR 4a och 4b) | Förhandsvisning och skarven | Planerat |

### Saknas

| Paket | Förslag | Vem bygger |
|---|---|---|
| `grund/jobb` | `bestall(tx, …)` och `koa(tx, …)` med nyckel, mål och personbevis. `klart(tx, hamtat, utfall)` i samma transaktion som raderna i avsnitt 4 nekar ett jobb som inte längre är workerns | 6.4-F2 |
| `grund/jobb` | `planera({ leverantor, recept })`, `godkannKop(tx, { bestallning, plan, dealerId, person, kontoId, nu })` och `kopLage(db, …)`: prislista per leverantör med datum, och vad som är kvar av dagens tak | 6.4-F5 |
| `innehall/personer` | `kravPerson(tx, { personId, andamal, nu })`, före beställningen och när jobbet startar. Ändamålet *skicka till en leverantör* byggs i 6.4-5 | 6.3-F3 |
| `tjanster/dealerworker` | Raderingen anropar `radera` hos varje leverantör | Gränssnittet i 6.4-F5, filmtjänsten i 6.8-F2 |
| `visning/utseende` | `Prisruta` och `Jamfor` | 6.7-F1 |
| `innehall/rorelser` | Listan säger vilka filmer som är serier och var de skarvar | Finns i listan (5.1 F14) |
| `/studio/api/fil/[id]` | Slaget *filmklipp* får lämnas ut till en utvecklare, i dag bara *rörelse* | 6.3-F5 |
| 6.4 *Docka filmad* | Dockans film av en hel följd, i kamerans hela bild | 6.4-3. Behövs bara för köpt film |
| Referensbilderna | De tre godkända bilderna i överlämningen | 6.3 |

**Exakta rutor visas som stillbilder från workern.** En vanlig video i webbläsaren stannar inte säkert på en viss ruta (antar), så remsan och rutan före och efter snittet är bilder.

## 6. Prov

### Utan webbläsare

| Prov | Fäller när |
|---|---|
| Varje serie i listan: de föreslagna snitten är samma intervall som listans skarvar. Antalet räknas ur listan | Snitten räknas fel, eller ett nytt paket har en form som koden inte klarar |
| De två påhittade smålistorna, genom hela kedjan. Finliret i 6.6 och frysningen i 6.2 kör samma två listor | Något är låst till dagens nivåer, antal, takt eller storlek |
| *Radera tagningen*: låst medan ett klipp använder den, sedan är original, dockfilm och stillbilder borta | En fel uppladdad film blir kvar |
| Inget ankarnamn och ingen nyckel ur listan står utskriven i filmkoden | Någon skriver in ett klipp |
| `lageMotListan`: passar, äldre rörelse, annat ankare, utan plats | Ett nytt paket gör gammal film osynlig eller fel |
| Friläggningen på ritade bilder: hud, grönt sken på mörkt tyg, skugga, hål mitt i kroppen, grönt plagg | Dealern får hål eller grön kant |
| Kortspåret: rörelsens hörn genom kameran, med knutar, i två takter | Kortet glider ur handen |
| Kort ur film: landar på platsens fyra hörn, följer fingret till släppet, nekar för lång flytt | Kortet hoppar eller landar fel |
| FFmpeg på en ritad film: rätt första och sista ruta, rätt antal, masken under bilden, inga upprepade rutor, inget ljud och inga platsuppgifter i filen | Klippet är en ruta fel eller hackar |
| Databasen: rättigheterna, vakten för original, två samtidiga snitt, klippen i en transaktion | Fel roll skriver, eller underlag blir spelarens film |
| Köpet mot en påhittad leverantör: okänt svar, avbrott, dubbelt klick, ändrad rörelse, för lågt tak, indraget samtycke | Något köps två gånger eller utan rätt |

### Kräver webbläsare

| Prov | Var |
|---|---|
| Ladda upp, flytta ett snitt, gör klippen, godkänn. Filmen ritas av provet, ingen media i Git | CI, om FFmpeg finns där (6.5-F1) |
| Klippet är genomskinligt där masken är svart, och kortet ligger under fingret | CI |
| Skarven mellan två klipp spelar utan svart ruta | CI, och för hand på en iPhone och en enkel Android |
| Gammal och ny giv i takt | CI med två ritade filmer |

### Bara mot en yttre tjänst

| Prov | Kostar |
|---|---|
| Stor fil till det privata lagret, och spola i den | 0 |
| Minne och tid för friläggningen på workerns plan | Ingår i 6.4:s tjänst |
| Filmtjänstens pris, bildtakt, längd och radering | Första riktiga köpet |

### Skyddsprov som följer med

| Ur | Det som måste hålla |
|---|---|
| gamla `snabb-ankare.test.mjs` | Toningen är hel i ankaret och noll en bit in. Kortets landningsruta tonas aldrig. Fel pose tonas inte. En kodare som dör ger ett fel, inte en väntan utan slut |
| gamla `snabb-gron-enhet.test.mjs` | En grön yta inne i figuren lämnas orörd. Ett grönt plagg fäller spärren i stället för att bli hål |
| gamla `snabblage.test.mjs` (inte öppnad) | Programmet får inga hemligheter, dör i tid och håller sig inom minnet. Delas med 6.4 |
| casino `lagg-pa-bord.test.ts`, `snittet.test.ts`, `dubbletter.test.ts`, två av fyra i `kortfoljd.test.ts` | Bara det gröna blir genomskinligt. Klippet är originalets rutor. En stoppad körning lämnar ingen halv fil. De två andra i `kortfoljd.test.ts` läser en viss dealers filer och följer inte med |
| casino `tagningsplan.test.ts`, `ankarprov.test.ts` | Billigaste planen, samma svar för samma indata, minsta längd betalas, och ett ändrat ankare nekar köpet |
| games `filmplan.test.ts` | Ingenting av ett släppt kort blir kvar på filten. Skrivs om med påhittade listor, eftersom provet i games hoppas över utan den lokala banken |
| `slutdomar/KRAV.md` | Krav 2, 4, 6, 9, 13 och 19 i 6.5. Krav 7, 8 och 15 i 6.8, där kön äger dem |

## 7. Leveranser i ordning

Alla radtal är skattade och räknar med prov.

### Förarbeten, syns inte

| PR | Innehåll | Väntar på | Samtidigt med | Rader |
|---|---|---|---|---:|
| 6.5-F1 | Programstarten `steg.ts` för alla program, FFmpeg i `film/ffmpeg.ts`, och installationen i CI. Ett program i CI är inget nytt beroende i `AGENTS.md`:s mening (ledarens avgörande 16 i [dorrar-6.md](dorrar-6.md)), så PR:en delas inte: versionen låses, PR-texten nämner programmet och granskaren prövar raden. PR:er som ändrar `ci.yml` går in en i taget. I containern läggs FFmpeg av 6.4-F4 | Inget | Allt | 300 |
| 6.5-F2 | Tagningens format, snitten, knutarna och `lageMotListan` | 5.1 F14, 4b | F4, F5 | 480 |
| 6.5-F3 | Databasfilen *tagningar* med stillbilderna, rättigheterna och raderna i `granser.json`. Ändrat kontrakt | F2, 6.3-F1, 6.4-F1, 5.1 PR 5a | F4, F5 | 450 |
| 6.5-F4 | Friläggningens räkning | 5.1 PR 4b | F2, F5 | 520 |
| 6.5-F5 | Kort ur film, räkningen | 5.1 PR 4b och F14 | F2, F4 | 520 |
| 6.8-F1 | Databasfilen *ankarbilder*. Ändrat kontrakt | 6.3-F1, 6.4-F1 | 6.8-3 | 180 |
| 6.8-F2 (inne) | Filmtjänstens klient och en påhittad tjänst att prova mot | 6.8-F1, 6.4-F5 | 6.8-3 | 480 |

### Det som syns

| Nr | PR | Ägaren ser | Väntar på | Samtidigt med | Rader |
|---:|---|---|---|---|---:|
| 1 | **6.8-1 Gammalt och nytt games** | Samma giv två gånger, bredvid varandra, med avståndet mellan hand och kort per ruta. Lokalt, utan kostnad | Inget. `prov/klick` är inne. **Får börja nu, först av allt** | Allt | 320 |
| 2 | 6.5-1 Ladda upp en tagning | Filmen i studion med längd, takt och remsa | 6.5-F1, F2, F3. 6.3-F5 (uppladdningen), 6.3-5 (en filmdealer att välja), 6.3-2 (`Jobbrad`), 6.4-F3 (workern, lokalt). **För film av en verklig person: grinden i 6.3**, som servern håller | 6.5-F4, F5 | 620 |
| 3 | 6.5-2 Kapa vid ankarna | Strecken, hoppet, *Spela skarven* och *Radera tagningen*. Säkerhetsregeln för film på sidan | 6.5-1, 6.3-F4 | 6.5-F4, F5 | 720 |
| 4 | 6.5-3 Spelarens film | Frilagda klipp i kartan, att godkänna eller göra om | 6.5-2, F4, 6.2-1 | 6.8-3 | 640 |
| 5 | 6.5-4 Kortet i handen | Spelets kort följer handen i filmen | 6.5-3, F5 | 6.5-6 | 420 |
| 6 | 6.5-5 Räkna fram fler kort | Rutnätet med alla mål, störst flytt först | 6.5-4 | 6.5-6 | 520 |
| 7 | 6.5-6 Mjuk skarv | Ändarna tonas mot ankaret när hoppet är litet, annars nekas klippet | 6.5-3 | 6.5-4, 6.5-5 | 300 |
| 8 | 6.8-2 Ankarbilder | Bild och docka växlar. Godkänn varje bild | 6.8-F2, 6.4-5, 6.3-2, 6.3-3 (referensbilder), ägarens ja | 6.8-3 | 560 |
| 9 | 6.8-3 Tagningsplanen (inne) | Vilka tagningar som behövs, kortens direktiv, sekunder och pris i USD. Ingen köpknapp än | 6.5-F2, 6.7-F1 (`Prisruta`), 5.1 F15, 5.0 PR 4 | 6.5-3 och framåt | 560 |
| 10 | 6.8-4 Köpet | Ja per beställning. Filmen kommer in som en tagning | 6.8-2, 6.8-3, 6.5-1, 6.4-3 (dockans film) | – | 420 |

- **Längsta kedjan i delen:** 6.5-F2 → F3 → 6.5-1 → 6.5-2 → 6.5-3 → 6.5-4 → 6.5-5. Hela etappens kedjor står i `dorrar-6.md`.
- **En filmad verklig person** kräver grinden i 6.3 redan i 6.5-1: en påhittad person ska först vara raderad i molnet. Före den tar servern bara emot film där ingen verklig person syns.
- **Före 6.4** går jobben att köra som kommandon. Räkningen och filmerna kan alltså granskas innan kön finns, men sidorna väntar på den.
- **Skarvprovet är ingen PR.** Det är den första beställningen efter 6.8-4: två tagningar som tillsammans ger första kortet till varje plats (T1 och T2 vid frysningen). Vilka de är räknas ur listan som gäller den dagen.
- **Kan strykas utan att annat faller, i ordning:** 6.5-6, 6.5-5 (korten tonas då fram), hela 6.8 utom provet utan kostnad.
- **Ingen film köps medan ägaren gör om rörelserna.** 6.8-3 visar priset ändå, och 6.5 behöver inget köp.

**Kvar ur 6.8-F2 och 6.8-3.** Dörrarnas signaturer står i [6.8-F2:s plan](6-3/6.8-F2/plan.md), *Till ledaren*:

| Vad | Behövs i |
|---|---|
| En dörr i `innehall/personer` som säger om en fil är samtyckets bevis. Till dess nekas varje fil av slaget `personer` hos en leverantör, också personens egna bilder | Innan en persons egna bilder skickas |
| Två dörrar i `grund/jobb` som reder ut ett oklart köp genom att leta | 6.4-5 |
| Två dörrar i `grund/jobb` för raderingen av ett köp | 6.8-2 |
| Den riktiga filmtjänsten måste gå att fråga på köpets referens. Det är inte prövat | Före 6.8-2 |
| Avgör om bara slutlig kvalitet räknas som filmat. I dag räknas också ett klipp i provkvalitet | Före 6.8-4 |
| Priset per sekund lästes i november 2026 och läses om | Före första köpet |

**Provet utan kostnad, steg för steg:** games filmar samma giv på person A:s docka i den gamla och den nya versionen, på egna datorn. Provsidan får två filmer och två spår från en lokal mapp. Inget laddas upp och inget sparas. Frågan är om handledens väg, som bär den gamla grunddockans mått, håller på en annan kropp. Säger mätningen nej rättas rörelserna före första köpet.

## 8. Kostnader och ändringar i molnet

En kredit är 0,01 USD. Priserna är lästa i casino: 28,2 krediter per sekund i 1080p, 65,8 i 4K, minst tre sekunder per köp.

| Nr | Vad | När | Belopp | Ja |
|---:|---|---|---|---|
| 1 | De två databasfilerna och rättigheterna i molnets databas | Med 6.5-F3 och 6.8-F1 | 0 USD | Nej, ledaren kör dem och säger till efteråt (ägaren 31 december) |
| 2 | Dealerworkern med FFmpeg | 6.4 frågar. Här krävs bara att FFmpeg ingår | Ingår i 6.4 | 6.4:s ja |
| 3 | Lagring av original och klipp | Från 6.5-1 | Under 1 USD i månaden (skattat, priset inte läst) | Täcks av lagrets ja (antar) |
| 4 | Filmtjänstens nyckel i dealerworkern | Före 6.8-2 | 0 USD | Ja |
| 5 | Tak per köp och per dygn | Samtidigt som nyckeln | Förslag 300 och 700 krediter tills skarvprovet är bedömt. Taket gäller filmtjänsten: varje leverantör har sin egen rad (läst). Ett köp är en tagning | Ja |
| 6 | Ankarbilder för skarvprovet: vilan, skon och en per plats | 6.8-2 klar | 54 till 117 krediter, omkring 1 USD (räknat ur läst pris och dagens nio bilder) | Ja |
| 7 | **Skarvprovet**, två tagningar i 1080p | Efter 6.8-4 | 508 krediter, omkring 5 USD (skattat) | Ja |
| 8 | Samma tre sekunder i 1080p och 4K, om ägaren vill jämföra | Före nr 7 | 283 krediter, omkring 3 USD (räknat) | Ja |
| 9 | Omtagning av en giv, tre sekunder | Vid behov | 85 krediter, omkring 1 USD (räknat) | Ja, varje gång |
| 10 | En hel dealer | Efter bedömt skarvprov | 4 500 till 5 600 krediter, 45 till 56 USD (skattat på frysningens lista) | Ja per beställning. Nytt pris när listan har ändrats |

- **6.5 kostar inga krediter.** En filmad person och en filmad docka kostar 0 per klipp.
- **Radering hos filmtjänsten** måste vara prövad i nr 6, med svaret sparat, innan en verklig person skickas dit. Skarvprovet görs därför på en dealer utan verklig person.
- **På skärmen står USD först**, krediterna i liten text.
- **GPU-tjänsterna** ingår inte i någon rad.

## 9. Risker, och det som väntar

| Risk | Sannolikhet | Påverkan | Åtgärd |
|---|---:|---:|---|
| Köpt film följer inte dockans hand, så kortet glider ur fingrarna | 4 | 4 | Knutarna och krysset i 6.5-4. Skarvprovet är den riktiga frågan. Räcker det inte behövs spårning i bilden, som är ny kod |
| Nya klipp hoppar mot de gamla i samma ankare | 4 | 4 | Hoppet mäts innan klippet görs. Samma tagning när det går. Mjuk skarv |
| Friläggningen klarar inte hår, mörkt tyg och skugga | 3 | 4 | Rent grönt mäts över hela tagningen. Granskning framför dealerns egen bakgrund. Prov med ritade svåra fall |
| Ägaren gör om rörelserna efter att film är köpt | 4 | 3 | Inget köp innan listan står stilla. Originalet behålls och kapas om |
| Handen ser sned ut på de kort som flyttas längst | 3 | 3 | Störst flytt granskas först. Över gränsen: egen film. Gränsen sätts med riktiga filmer |
| Dealerns egna kort går inte att räkna fram, eftersom armen går framför kroppen | 4 | 2 | Visas som *Behöver egen film*. Det gör en köpt dealer dyrare |
| Planen är 62 till 74 % större än målbildens tal (räknat på skattningar) | 3 | 3 | Varje steg går att använda för sig. Strykordningen i avsnitt 7 |
| 6.3 eller 6.4 blir sena | 3 | 4 | Förarbetena, provet utan kostnad och tagningsplanens räkning väntar inte på dem |
| Räkning i TypeScript blir långsam för en lång tagning | 2 | 2 | Mäts i 6.5-F4. Räkningen är ett eget lager och går att byta |
| En telefon filmar i ojämn takt | 4 | 2 | Nekas i klartext i 6.5-1, med rådet att exportera i fast takt |
| Filmspelarens format faller på telefon | 2 | 4 | Telefonprov A före 5.1 PR 4b. Klippen görs om ur originalen |
| En persons film blir kvar i det publika lagret efter radering | 2 | 5 | Listan och provet i avsnitt 4. Raderingen läser också den publika adressen innan den är klar |
| Ett köp görs två gånger efter ett nätfel | 2 | 4 | Ett försök, okänt läge räknas mot taket med högsta pris och skickas aldrig om |

**Lämnas till efter etapp 6:**

- Städning av kort som filmmodellen hittar på, och spårning av kortet ur bilden när rörelse saknas.
- Omräkning av film med ojämn takt.
- Kortet framför kroppen för dealerns egna givar, och delning till hand 3 och 4 i film.
- 4K hela vägen, och färgpass mellan tagningar om det inte visar sig behövas.
- Bolagets egen dealer, och regissören utifrån. Klippen bär redan beskrivning, stämning och om de får styras, och sömmen byggs i 5.1 PR 6a.

**Avgjort här, prövas av ledaren:**

| Beslut | Skäl |
|---|---|
| Tabellen för tagning kommer i 6.5, inte i 6.8 | Uppladdningen behöver den |
| `kortfoljd.ts` binds om, flyttas inte rakt av | Den låser sju mål, kortens numrering och en fast retur |
| Förvalet för en filmdealer är *Ladda upp en tagning* | En filmdealer har ingen docka att filma |
| Egna klipp ligger i databasen ovanpå paketets lista | Ett nytt paket ersätter hela listan och får aldrig ta bort film |
| Provet utan kostnad byggs först av allt | Det väntar inte på något, och svaret behövs innan rörelserna görs om |
