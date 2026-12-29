# Casinos studio: vad den är och vad som kan bäras över

Läst i casino, commit `27cce132d`. Sökvägar står från repots rot. `SV` = `studion/sidor/components/spelet/SpelView.tsx`, `SR` = `studion/server/spel-routes.ts`, `KR` = `studion/server/klipp-routes.ts`.

## Slutsats

- **Det mesta av ytan finns redan i casino, men i fyra skilda delar.** Ingen av dem spelar en egen GLB genom en hel giv.
- **Bäst att bygga på är formatet, inte sidorna.** Tre former räcker långt: `Scenval` (valen), `Spelplan` med `Speldel` (klippen i ordning) och `Kortlager` (kortets hörn per ruta).
- **Den stora spelsidan ska inte flyttas hel.** `SV` är 1 292 rader och blandar uppspelning, insatser, nätfrågor och två utseenden. Spelaren inuti den är värd att lyfta ut.
- **Regel 8 bryts på ett ställe och hotas på ett till.** Filmens tillgång styr om en spelare får dela, och ett fel i planen kan stoppa svaret på ett drag som redan är gjort.

| De fyra delarna | Bakgrund, bord, sko, slask | Filmklipp i spel | GLB |
|---|---|---|---|
| Scenen (lokal) | Ja, i 3D, var för sig | Spellistor, inte en spelad giv | Nej |
| Spelet (lokalt) | Ett sparat utseende i taget | Ja, hel runda | Bara grunddockan, på en egen sida |
| Scen och Filmbord (webben) | Ja, som bilder, var för sig | Ja, hel runda | Egen GLB, bara i vila |
| Laboratoriet (webben) | Nej | Nej | Valfri GLB med sina egna animationer |

## 1. Vad studion är, sida för sida

Studion är en byggd webbsida under `/studio/`. En egen server på den egna datorn lämnar ut den (`studion/server/server.ts:1-7`). Menyn står i `studion/sidor/lib/verkstader.ts:3-28`.

| Sida | Se, välja, spela | Källa |
|---|---|---|
| Start | Det som väntar på beslut, och kedjan | `studion/README.md:147-149` |
| Skapa dealer | Personer, bilder, 3D-bygge, nästa steg | `studion/README.md:161-174` |
| Skanna, Spela in | Kamera och mikrofon. Utanför menyn | `studion/README.md:175-189` |
| Dockan | Dockans editor i en ram, med egen server | `studion/README.md:194-196` |
| Klippkarta | Rörelser per nod, täckning, val av klipp | `studion/README.md:197-217` |
| Spela nivå 1–4 | Grunddockan spelar varje nivå från kamera 4 | `studion/README.md:205-207` |
| Beställningar | Priser och anrop. Bara läsning | `studion/README.md:218-222` |
| Granska, Beslut | Prov och frågor till ägaren | `studion/README.md:223-229`, `284-285` |
| **Scenen** | 3D-bordet i en ram. Rum, bord, ljus, dealer, sekvens | `studion/README.md:230-241` |
| **Spelet** | Gemensamt blackjackbord med filmdealer eller grunddocka | `studion/README.md:254-272` |
| Biblioteket | Allt lagrat material, radering | `studion/README.md:281-283` |
| Signalatlasen, Prata, Mått, Spegla | Kontrollverktyg | `studion/sidor/lib/verkstader.ts:15-18` |
| Avatarstudion | Lokal visning: personer, lobby, Scenen och Spelet i ett annat skal | `studion/sidor/components/visningen/Avatarstudion.tsx:28-30`, `65-66` |

Webben är en egen app med inloggning och roller (`studion/webb/navigation.ts:13-18`). Den har fem vyer som rör scenytan: Scen, Filmbord, Privatbord, Klippkarta och Laboratorium.

## 2. Hur saker väljs

### Person
- Spelet har en meny över alla filmregister. Värdet är `dealer/kamera`, och ett byte ger ett nytt bord (`SV:1173-1174`).
- Adressen kan också välja, med `?dealer`, `?kamera` och `?klass` (`SV:768-780`).
- Webben har en lista i tre grupper: spelbara filmer, egna 3D-modeller, egna skanningar (`studion/webb/Scen.tsx:160-171`).

### Klipp
- Ingen väljer klipp under spelet. Ordningen är: händelse → rop → steg genom ankare → klipp per sträcka (`SR:385-410`, `dokument/kedjan.md:260-263`).
- I förväg märks varje klipp `forval`, `variant` eller `bort` i Klippkartan (`studion/server/film-routes.ts:17-19`).
- Utan märkning väljer reglerna, och sidan visar om förvalet är automatiskt eller eget (`studion/sidor/lib/klippval.ts:40-42`).
- Vilan styrs för sig: grundklipp, vikt, intervall och en regel per signal (`studion/sidor/lib/vilospel.ts:8-20`).
- Vägen som spelades, med det som saknas, visas under bilden i Spelet (`SV:1230-1258`). Den vyn är nyttig för en utvecklare.

### Utseende, bakgrund, bord, sko och slask

| | Scenen (lokal, 3D) | Webben (bilder) |
|---|---|---|
| Bakgrund | Två byggda rum (`scenen/nycklar.ts:37`) och 20 poster i `scenen/rum.json` (räknade) | Nio rum (`studion/sidor/lib/webbscen.ts:5-8`) |
| Bord | Fyra dukar (`scenen/nycklar.ts:144`) | Fyra filtfärger (`studion/sidor/lib/webbscen.ts:9-10`) |
| Sko och låda | Två separata val (`scenen/nycklar.ts:155-156`) | Två separata val, fem utseenden (`studion/sidor/lib/webbscen.ts:26`, `studion/webb/Scen.tsx:194-199`) |
| Form | Nycklar som avviker från grunden | Ett fast objekt, `Scenval` |

- **`Scenval` är den bästa förebilden.** Den har rum, bord, sko och låda, ljus och effekter, och ett fält `typ` med `film`, `modell` eller `skanning` (`studion/sidor/lib/webbscen.ts:38-42`). Det är samma fält som målbilden vill ha.
- Skons och lådans val sparas per rum, inte per scen (`studion/sidor/lib/webbscen.ts:37-39`, `64-68`). Det bör förenklas.
- **Webbens bord är en bild, inte ett 3D-bord.** Konturerna är ritade för hand i en plåt på 1728 × 972 bildpunkter (`studion/sidor/components/spelet/bordsscen.ts:7-16`). Ett bord med annan form kräver nya konturer.
- Studiobakgrunden finns: "Studiobord · grå bakgrund" (`SV:1177`).
- Den gröna duken finns i ett panorama som följer med (`studion/README.md:253`). Blågrön, grå och studiobord går att byta bakom samma film i Nodkartan (`studion/README.md:251`).
- En ny bakgrund är i dag en ny post i en fil i repot. Jag hittade ingen uppladdning av bakgrunder i det jag läste.

## 3. Vad som sparas, och var

| Vad | Form | Plats | Källa |
|---|---|---|---|
| Utseende | JSON: namn, etikett, text, bara avvikande nycklar. Högst 16 kB, högst 100 egna | `scenen/utseenden/<namn>.json` | `scenen/utseenden.ts:12-21`, `113-126` |
| Klippval | `val` per klipp i registret | `filmen/bibliotek/<person>/<kamera>.json` | `studion/server/film-routes.ts:1`, `17-19` |
| Klipp och spellistor | WebM med genomskinlighet, `.spellista.json` | `filmen/klipp/<person>/<kamera>/` eller personens egen mapp | `dokument/kedjan.md:238-239` |
| Kortlager | Film med hål för kortet, och hörnen per ruta | Bredvid klippet | `KR:450-461` |
| Bord, saldon, samtal | Objekt i minnet, försvinner vid omstart | Ingen disk | `SR:287`, `studion/README.md:465` |
| Webbens scen | `Scenval` som JSON per konto | Webbläsaren | `studion/sidor/lib/webbscen.ts:47`, `studion/webb/page.tsx:76-83` |
| Dealer, insats, utseende, regi, vila | Enkla nycklar | Webbläsaren | `studion/sidor/lib/dealerval.ts:5`, `SV:93`, `166`, `247`, `studion/sidor/lib/vilospel.ts:22` |

- **Sparandet av utseenden är välgjort.** Varje fält kontrolleras mot en katalog. En version måste stämma innan något skrivs över, annars blir svaret 409 eller 428 (`scenen/spara-utseende.ts:51-60`). Samma regel passar en databasrad.
- Webbens scen sparas aldrig på servern. Därför finns ingen gemensam scen för andra besökare (`studion/webb/README.md:141-142`).
- En delningslänk finns, bara för filmdealer. Privata modeller delas aldrig (`studion/sidor/lib/webbscen.ts:101-113`).

## 4. Hur Spelet spelas

### Frågorna till servern

| När | Fråga | Källa |
|---|---|---|
| Sidan öppnas | `GET api/spel`: bordet och vilan | `studion/sidor/lib/spelet.ts:76-77`, `SV:782-797` |
| Varje sekund, var 15:e när fliken är dold | `GET` med bord, version och ändringsnummer. Svar: inget nytt, eller dragen i ordning | `SV:726-749`, `SR:666-679` |
| Insats ändras | `POST`, 250 ms efter sista marken | `SV:881-885` |
| Dela ut, val, försäkring, samla | `POST` med bord och version. Gammal version ger 409 | `SV:752-765`, `SR:703-704` |
| En gång | Bordsplåten och kortbladet | `SV:430-433`, `SR:53` |

### Svaret
- `Spelsvar`: läget, planen, kortplatsernas och ringarnas hörn i bilden, sällskapet och ljuset (`SR:264-271`).
- `Spelplan`: rop, steg, ankare, delar, slinga för väntan och det som saknas (`SR:257`).
- `Speldel`: ett klipp för en eller flera sträckor, med film, bildtakt, startruta, kortlager, marker och insamling (`SR:197-198`).
- `Kortlager`: `{film, lagen, vila}`. `lagen` ger kortets fyra hörn per ruta (`SR:59`).
- Ett dolt kort lämnar inte servern. Sidan får bara dess dragnummer (`SR:166-168`). Det passar regel 7.

### Det sidan ritar själv
1. Bakgrunden: webbens bild, Scenen i en ram bakom, eller bordsplåten (`SV:307-309`).
2. Liggande kort med skugga, i en egen sparad duk (`SV:311-322`).
3. Korten under insamlingen, längs klippets spår (`SV:323-340`).
4. Kortet som är på väg, i filmens hål (`SV:341-345`). Valören hålls dold tills kortet vänds (`studion/sidor/lib/spelet.ts:126-135`).
5. Markerna, och överst filmen med rummets ljus (`SV:348-358`).

Rutans nummer räknas ur filmens egen tid (`SV:565-572`). Två filmelement turas om, och nästa klipp laddas i förväg. Utan det frös bilden 50–220 ms i varje skarv (`SV:505-523`). Skarvar som inte passar tonas (`SV:577-581`).

### Så tåls det som saknas
- En sträcka utan klipp hoppas över, och kortet läggs ändå (`SV:610`).
- Ett filmfel räknas som att klippet är slut (`SV:561-562`).
- Hoppa över spelar inget mer och visar slutläget (`SV:799-809`).
- Sidan kan alltså inte stoppa ett utfall. Det är rätt beteende att bära över.

### Där regel 8 inte håller i dag
- **Filmen begränsar spelet.** För en person sätts en högsta gräns på två händer, eftersom klippen inte räcker till fler (`SR:398-400`). Gränsen tar bort valet Dela (`SR:311-315`, `323`) och nekar draget (`SR:718-719`).
- **Planen räknas i samma fråga som draget.** Motorn gör draget först (`SR:706-723`), sedan räknas planen utan skydd (`SR:730`, `344-349`). Följdsats, inte provkörd: ett fel i planen ger inget svar på ett drag som redan gäller.
- **Rättningen:** spelservern svarar med händelserna. Planen räknas efteråt i visningen, eller hos en egen tjänst. Saknas klipp visas bara korten.

## 5. Egen GLB: vad som finns

| Del | Vad den gör | Gräns |
|---|---|---|
| `studion/webb/Labb.tsx`, `studion/webb/modell.mjs` | Öppnar en GLB från datorn och listar dess egna animationer (`Labb.tsx:26-30`, `modell.mjs:35`, `58`). Filen stannar i webbläsaren | Högst 96 MB (`modell.mjs:7`). Inga adresser i filen tillåts (`modell.mjs:11-16`). Inget bord, inga kort |
| `studion/sidor/components/visningen/Dealer3d.tsx` | Ställer en GLB vid bordet, från filmkameran, med rummets ljus (`:26-33`, `:49-59`) | Bara vila (`:23-25`). Kräver rätt skelett (`:79`) |
| `studion/webb/Privatbord.tsx` | Blackjack mot den figuren, motorn i webbläsaren (`:32-45`) | Korten visas som skyltar. Figuren delar inte ut (`studion/webb/README.md:148-150`) |
| `studion/sidor/app/spelet/Grundbord.tsx`, `grundscen.ts` | Hel runda i 3D med kort i handen (`grundscen.ts:109-126`, `:95`) | Dockans namn är fast i koden (`grundscen.ts:52`). En spelare, en plats |

- **Film och docka delar redan ordningen.** Grunddockans server använder samma ordnare som filmbordet och gör stegen till rörelsefiler (`studion/server/grundspel.ts:14-20`, `33-43`).
- **En GLB utan rätt skelett kan bara spela sina egna animationer.** Givens rörelser är egna JSON-filer, inte en del av GLB-filen (`grundscen.ts:43-48`). Ytan behöver därför två lägen: "egna animationer" och "hel giv".
- **Det som saknas** är att byta den fasta dockan i `grundscen.ts:52` mot en vald GLB, med kontroll av skelettet före start.

## 6. Värt att behålla i gränssnittet

- Scenens tre flikar Rum, Bord och Effekter, med direkt förhandsbild från samma kamera som spelet (`studion/webb/Scen.tsx:117-121`, `174-206`).
- En enda dealerlista med film och 3D sida vid sida (`studion/webb/Scen.tsx:160-171`).
- Regivyn: vad spelet ropade, vilken väg det blev och vilka klipp som saknas (`SV:1230-1258`). Märket "steg utan klipp" ligger också på bilden (`SV:1205-1209`).
- Att frysa en exakt ruta med `?stanna=<del>:<ruta>` (`SV:131-138`, `570`).
- Bordets lager: ringar, summor och utfall i andelar av bilden, utan egna regler (`studion/sidor/components/spelet/Bordet.tsx:3-8`).
- Helbordets docka med tangenter, saldo och drag (`studion/sidor/components/spelet/Helbordet.tsx:70-122`).
- Spara, Spara som, antal ändringar och varning när något inte är sparat (`studion/sidor/components/scene-editor/SceneView.tsx:162-183`).
- Hastighet och "Till nästa val" för dockan (`Grundbord.tsx:89-94`).

### Bundet till en lokal användare eller en lokal disk
- Servern svarar bara på den egna datorn, och varje adress är en fil i repot (`studion/README.md:91-93`, `122-130`).
- Skrivning tillåts för att frågan kommer från en egen sida, inte för att någon är inloggad (`studion/README.md:132-138`).
- Mappen servern står i är roten för all läsning (`SR:596`, `KR:615`).
- Ett enda bord för alla, i en variabel (`SR:287`). Frågorna köas en i taget (`SR:299-300`).
- Scenen och Spelet pratar med 3D-sidan genom att läsa ett objekt i ramens fönster, med omfrågning (`SceneView.tsx:27-44`, `87-97`, `SV:401-417`). Det ska bli en vanlig komponent.
- Särregler för person A ligger mitt i spelservern och klippservern (`SR:387-400`, `KR:588-609`, `618-629`). De får inte följa med.
- Webbens klipp hämtas redan från privat Blob på webben (`studion/README.md:203`). Spelservern har en liten form för det: register, `redo`, `version` och `hander` (`SR:563`). Den är en bra förlaga, utom `hander`, som är filmgränsen i regel 8.

## 7. Filer värda att bära över

Rader är alla rader i filen. "Flytta" = i stort sett som den är. "Bind om" = behåll logiken, byt importer, namn eller källa. "Skriv om" = använd som förlaga.

| Fil | Vad den gör | Rader | Dom |
|---|---|---:|---|
| `studion/sidor/lib/spelbild.ts` | Ritar kort och skugga i fyra hörn | 135 | Flytta |
| `studion/sidor/lib/kortvila.ts` | Var ett kort ligger efter klippet | 24 | Flytta |
| `studion/sidor/lib/markerduk.ts` | Markerna ritade i bilden | 157 | Bind om (bordsmåtten) |
| `studion/sidor/lib/spelljud.ts` | Ljud för kort och marker | 62 | Flytta |
| `studion/sidor/components/spelet/marker.tsx` | Markernas valörer och utseende | 19 | Bind om (valörerna ligger i `spelmarker.ts`) |
| `studion/sidor/components/ui/` | Byggklossar för knappar, val och dialoger | 1 221 | Flytta de som behövs |
| `studion/webb/modell.mjs` | Säker inläsning av en GLB och dess animationer | 60 | Bind om (till TypeScript) |
| `studion/webb/Labb.tsx` | Sidan runt den inläsningen | 38 | Bind om |
| `studion/sidor/lib/webbscen.ts` | Scenens val, kontroll och delningslänk | 124 | Bind om |
| `studion/sidor/lib/spelfilm.ts` | Filmen i WebGL med ljus och skarvtoning | 173 | Bind om |
| `scenen/fargshader.ts` | Färgkoden som filmlagret använder | 49 | Bind om |
| `scenen/spellista.ts` | Klipplistans form, startruta och skarvar. Inga importer | 308 | Bind om |
| `studion/sidor/lib/spelet.ts` | Kort per ruta, insamling, framspolning. Nätdelen byts | 266 | Bind om |
| `studion/sidor/lib/spelmarker.ts` | Markernas lager i 3D och i bild | 177 | Bind om |
| `studion/sidor/lib/vilospel.ts` | Vilans val och regler | 177 | Bind om |
| `dockan/kropp/vilval.ts` | Slumpen mellan vilor | 64 | Bind om |
| `studion/sidor/components/spelet/Bordet.tsx` | Ringar, summor och utfall över bilden | 148 | Bind om |
| `studion/sidor/components/spelet/Helbordet.tsx` | Spelets hela glasyta | 237 | Bind om |
| `studion/sidor/components/spelet/Konsolen.tsx` | Enklare spelkonsol för studion | 145 | Bind om |
| `studion/sidor/components/spelet/bordsscen.ts` | Rum, duk, sko och låda som bilder | 145 | Bind om |
| `studion/sidor/lib/ljusrum.ts`, `ljusrum-vy.ts` | Rummets ljus på dealer och kort | 196 + 324 | Bind om |
| `studion/sidor/components/visningen/Dealer3d.tsx` | Egen GLB vid bordet, i vila | 88 | Bind om |
| `studion/sidor/app/spelet/grundscen.ts` | Dockans hela giv med spelets kort | 128 | Bind om (dockan blir ett val) |
| `studion/server/grundspel.ts` | Stegen översatta till rörelsefiler | 92 | Bind om (utan minne och fasta filnamn) |
| `filmen/spel/spelordnare.ts` | Händelser till steg genom ankare | 437 | Bind om |
| `filmen/spel/vagvaljare.ts` | Klipp per sträcka, varianter och skarvar | 287 | Bind om |
| `scenen/utseenden.ts`, `spara-utseende.ts` | Utseendets kontroll och versionsskydd | 160 + 88 | Bind om (rad i databasen) |
| `studion/sidor/components/player/` (tre filer) | Rutexakt granskning av en film | 543 + 128 + 96 | Bind om, om granskning ska ingå |
| `studion/webb/Scen.tsx` | Scenens valpanel och förhandsbild | 210 | Skriv om med samma upplägg |
| `studion/sidor/components/spelet/SpelView.tsx` | Hela spelsidan | 1 292 | Skriv om. Lyft ut `rita`, `visa`, `forbered`, `nasta`, `landa` (`SV:302-359`, `459-640`) till en egen spelare |
| `studion/sidor/components/scene-editor/SceneView.tsx` | Scenen i en ram | 223 | Skriv om utan ram |
| `studion/server/spel-routes.ts` | Bord, plan och bildmått i en fil | 738 | Skriv om. Dela i plan (ren kod) och bildmått |
| `studion/server/klipp-routes.ts` | Register och klipp ur mappar | 674 | Skriv om mot databas och Blob |
| `lagret/filmregister.ts` | Klippregistrets regler och filläsning | 1 200 | Skriv om. Vägväljaren använder dess rena delar (`filmen/spel/vagvaljare.ts:27`) |

**Bär inte över:** `studion/server/spel-bordet.ts` (382 rader; nystarten har egen kärna och planbok), `studion/server/premium.ts` (370; en persons paket), `studion/server/adresser.ts` och `server.ts` (705 tillsammans; den lokala diskens dörr).

De två filerna med regler, `spelordnare.ts` och `vagvaljare.ts`, är de som mest liknar "korten". De drar med sig rörelseschemat och filmregistret (`spelordnare.ts:32-35`, `vagvaljare.ts:27-29`). Det beroendet måste brytas först.

## 8. Vad det betyder för den nya ytan (bedömning)

1. **En scen, sju val:** bakgrund, bord, duk, sko, slask, ljus och dealer. Dealern har ett slag: film eller docka.
2. **En ordnare, två spelare.** Händelserna blir samma steg för båda. Filmspelaren tar `Speldel`, dockspelaren tar rörelsefiler.
3. **Ett snitt räcker mellan dem:** ladda, spela steg, hoppa över, säg till när kortet har landat. Det är en skattning att det täcker allt; markerna i dealerns hand och insamlingen är inte prövade mot snittet.
4. **Film låser kameran.** Klippet stämmer bara från filmkameran (`dokument/kedjan.md:256`). Fri kamera kan bara erbjudas för dockan.
5. **Film låser också bordets mått.** Korten ritas i hörn som är räknade för filmens kamera (`SR:267`). Byt gärna duk och färg, men inte bordets form, för en filmdealer.
6. **Egen GLB i utvecklarläge** kan börja lokalt i webbläsaren, som i Laboratoriet. Då behövs varken uppladdning eller databas i första steget.

## 9. Inte läst, och osäkert

- **Inte läst:** 3D-sidans egen kod (`scenen/sida.ts`, `scen.ts`, `film.ts`, `kontrollplatta.ts`), dockans `byggScen` i `dockan/editor/scen.ts`, `studion/webb/Personbibliotek.tsx` utom enstaka rader, `studion/docker/moln/`, klippningen i `filmen/klipp.ts`, resten av `components/karta/` utom sökträffar.
- **Bara delvis läst:** `spelordnare.ts`, `vagvaljare.ts` och `spellista.ts` (importer och utåtriktade namn), `FilmPlayer.tsx` (rad 1–95), `lagret/filmregister.ts` (importer). Domarna för dem bygger på det.
- **Skattade domar:** `markerduk.ts`, `spelljud.ts`, `kortvila.ts`, `ljusrum*.ts` och `spelmarker.ts` är bedömda efter importer och användning, inte rad för rad.
- **Inte provkört:** inget är startat. Uppgifter om tider och frysningar kommer från casinos egna kommentarer.
- **Filmer och rörelser:** ursprung och rättighet är inte klarlagda.
