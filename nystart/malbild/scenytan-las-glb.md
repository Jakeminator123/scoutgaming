# Läs: GLB-dockan i scenen (glb)

Underlag för scenytan i steg 4. Läst 29 december 2026 i casino (`27cce132d`) och games (`ef1210e`). Inget har körts, byggts eller ändrats. Stycken märkta **Bedömning** är slutsatser, inte lästa fakta.

## Slutsats

- **Ja, en väljare och två slags uppspelare går.** Casino gör det redan på två ställen. Vid spelbordet väljer filmens ordnare steg åt grunddockan. I entrén byter samma omgång mellan film och 3D.
- **Ja, en utvecklare kan sätta in sin GLB och spela den.** Casino har provet lokalt ("Prova GLB"). Där väljs rörelserna i en lista, inte av spelet.
- **Rörelserna bor i banken, inte i filen.** Filen ger kropp och skelett. Dockornas egen animation är bara en vilopose, och den används inte när dockan delar kort.
- **Tolkningen håller, med en ändring.** "En GLB-docka med sina rörelser" bör vara "en GLB-docka som spelar bankens rörelser". Filens egna animationer är ett sidospår för prov.
- **Två nivåer behövs (Bedömning).** *Prova i scenen*: filen stannar i fliken, inget sparas. *Spara som docka*: vägen genom steg 1 och 2 med ursprung, rättighet, lätt docka och bakning.

## 1. Så spelas en GLB i dag

### Vad som finns i filerna (casino, mätt i GLB-huvudet)

| Fil | MB | Trianglar | Leder | Former | Animationer i filen |
|---|---|---|---|---|---|
| `dockan/bygge/modeller/docka/standarddocka_grund.glb` | 4,25 | 28 772 | 81 | 52 | 1: `sta_vila` |
| Två källdockor i samma mapp | 2,9 | 28 772 | 81 | 30 | 1: `sitt_vila` |
| `dealrar/<person>/docka/standarddocka_<person>.glb` | 4,24 | 28 772 | 81 | 52 | 1: `sta_vila` |
| `dockan/bygge/modeller/spelare/<spelare>-spelare.glb`, två filer | 26,9 och 43,8 | 100 000 | 64 | 16 | 4: blinkprov, ansiktsprov, spelarvila, stanna |
| Bordet `standardbord_live.glb` | 35,25 | 17 211 | – | – | 0 |
| Stolen `dealerstol.glb` | 5,92 | 60 458 | – | – | 0 |

- Rörelsebanken ligger bredvid: 568 filer, 46 MB JSON i `casino: dockan/rorelser/`.
- Ursprung och rättighet är inte klarlagda för dockor och rörelser.

### Casino: sex vägar

| Väg | Kod som laddar | Vad som spelas | Vem väljer nästa klipp |
|---|---|---|---|
| Dockans editor | `dockan/editor/scen.ts:141,166` via `loadFigure`, `dockan/kropp/figure-model.ts:344-350` | Bankens JSON, ruta för ruta. Filens animation används inte | Sekvens (`rorelse.ts:495`) eller ordnaren (`ordnare.ts:59`) |
| Prova GLB | `dockan/editor/mimikvisning.ts:113-137` | Bankens rörelser på filens eget skelett | Användaren, i en lista (`:36-50`) |
| Spelet med grunddockan | `studion/sidor/app/spelet/grundscen.ts:52` | Bankens JSON, räknad live | Spelet, genom filmens ordnare (`studion/server/grundspel.ts:14,20`) |
| Entrén, för besökare | `studion/entre/scen.mjs:82,165-203` | Lätt docka och bakad bank med 27 namngivna klipp | Spelet, i kod (`studion/entre/bord.mjs:109-133`) |
| Labbet | `studion/webb/modell.mjs:34-36` | **Filens egna animationer** med `AnimationMixer` | Användaren, en knapp per animation (`:58`) |
| Grannspelare | `dockan/editor/grannar.ts:20-29` | En egen animation, vald på exakt namn | Ingen, en slinga |

- **Prova GLB är närmast önskemålet.** Man släpper filen på editorn (`dockan/editor/editor.ts:66-80`). Den nya kroppen provas i en ruta innan den gamla tas bort (`dockan/editor/scen.ts:347-368`). En fil i taget (`mimikvisning.ts:138-141`).
- **Labbet är ensamt om att spela en främmande fils animationer.** Det saknar bord och kort. Den första animationen startar själv.
- **Entréns lätta docka har inga animationer kvar.** De tas bort i `studion/entre/verktyg/dealer.mjs:19-22`, och ett prov vaktar det (`studion/tester/entre.test.ts:167`).

### Games

| Del | Kod | Vad den gör |
|---|---|---|
| Studions visning | `studio/Modell.tsx:79`, `studio/scen.ts:104-111` | Hämtar `rigg.glb` och laddar med samma slags figurmodell |
| Per ruta | `studio/scen.ts:154-179` | Lägger kroppen efter JSON-spåret. Filens animationer används inte |
| Nästa klipp | `studio/Spelare.tsx:345-351`, `studio/grund/tidslinje.ts:13-32` | Användaren eller en färdig serie. Ingen väljare som drivs av spelet hittad |
| Bakad GLB | `produktion/dealerglb.ts:35-90` | Skriver rörelserna in i filen som `Level 1` till `Level 3` |
| Prov av den bakade | `tester/dealerglb.test.ts:46-58` | Spelar med `AnimationMixer` och jämför med figurmodellen |

- Den bakade filen har tre långa animationer: 515, 1 214 och 1 781 rutor (`tester/dealerglb.test.ts:16`). Den saknar klippgränser och kort.
- Den kan därför inte svara på "dela kort 2 till plats 4". Det behövs en fil per klipp.
- Bakningen tar bara emot färdiga grundpersoner (`produktion/dealerglb.ts:22-25`).
- `AnimationMixer` finns bara i provet i games. Ingen sida spelar den bakade filen.

## 2. "Sätt in din GLB": krav, kontroll och utfall

### Krav på filen

| Krav | Gräns | Kod |
|---|---|---|
| Behållare | En fil, allt inbäddat, inga externa adresser | games `rorelser/rigg/glb.ts:18-35`; casino `studion/webb/modell.mjs:10-16` |
| Skelett | 45 namngivna leder och hals, i rätt kedja | games `gemensamt/rigg/leder.json`, `rorelser/rigg/glb.ts:88-154`; casino `standarden/rigg.ts:5-8` |
| Namn på leder | Unika. Games tar bort prefixet `mixamorig`, casino gör det inte | games `rorelser/rigg/glb.ts:90` |
| Hud | Högst 4 vikter per hörn, summa 1 | games `rorelser/rigg/glb.ts:38-84` |
| Lösa delar | Games kräver hud på alla delar. Casino tar den största kroppen | games `:112-117`; casino `figure-model.ts:355` |
| Fingrar | Tre leder per finger | casino `figure-model.ts:390-392` |
| Skala | Vilken som helst om längden är rimlig: över 0 och högst 300 cm | casino `figure-model.ts:415-439` |
| Längd | Ur filen, angiven, eller 173 cm | casino `figure-model.ts:144-147,394`; games `gemensamt/hojd.ts` |
| Mimik | 51 gemensamma former. Saknade former stoppar inte provet, de räknas upp | casino `standarden/rigg.ts:13-19`, `dockan/editor/glbprov.ts:28-39` |
| Animationernas namn | **Inget krav**, eftersom de inte används | – |
| Storlek, prov | 96 MB i labbet | casino `studion/webb/modell.mjs:7` |
| Storlek, telefon | 100 000 trianglar, 2048 × 2048, 3 MB. Gäller vid publicering | `nystart/MALBILD.md:269` |

### Vad maskinen kan kontrollera

| Kontroll | När | Finns i dag |
|---|---|---|
| Behållare, inbäddning, storlek | Före uppspelning | Ja, båda repona |
| Leder, namn, kedjor, vikter | Före uppspelning | Ja, games är strängast |
| Längd och trianglar | Före uppspelning | Ja, i figurmodellen |
| Former som finns och som verkligen flyttar hörn | Före uppspelning | Ja, casino `personen/person3d.ts:56-69` |
| Läppsynk, armbågsband och ögonens styrning | Före uppspelning | Ja, casino `personen/person3d.ts:82-90` |
| Hela riggen mot standarden, med rapport | Som jobb eller i terminalen | Ja, casino `personen/riggprov.ts` med `--krav` |
| Hela banken på filen, avstånd vid handleden | Som jobb | Ja, games `verktyg/prova-glb.ts` |
| Bildstorlek och antal bilder | Före publicering | Inte sett som spärr |
| Händer under filten, kort genom hand | Som jobb | Inte sett som samlad spärr |

- **Maskinen kan inte bedöma** likhet, hur handen ser ut, blicken eller om rörelsen känns naturlig. Det kräver ett öga.
- **Kontrollera den tunga filen, inte den lätta (Bedömning).** Games läser vikterna direkt ur filens buffertar. En meshopt-packad fil faller troligen där. Inte kört.
- **Välj games-kontrollen som intag, men mildra den i provet (Bedömning).** Lösa delar utan hud, som smycken, kan ge en varning i *Prova* och ett nej i *Spara*.

### Vad som händer med olika filer

| Filen | I dag | Förslag för scenytan (Bedömning) |
|---|---|---|
| A. Rigg enligt standarden | Spelar hela banken i Prova GLB | Dealer i scenen. Får kort, plats och spelets val |
| B. Rigg som inte passar, med egna animationer | Editorn: fel "The model has no bone …" (`figure-model.ts:352`). Labbet: spelar animationen | Visas vid bordet och spelar egna animationer som gäst. Delar inte kort |
| C. Rigg som inte passar, utan animationer | Fel i editorn, stilla i labbet | Stilla figur, lista över saknade leder |
| D. Ingen rigg | "GLB:n saknar skelett" (games `glb.ts:18-35`), stilla i labbet | Stilla figur, knapp till rigg i steg 2 |
| E. Trasig fil eller extern adress | Nekas | Nekas med orsak. Förra dealern står kvar |

- **Varför B inte kan dela kort:** filen säger inte var kortet är eller i vilken ruta det släpps. Bankens rörelser bär det, ruta för ruta.
- En senare väg för B är att utvecklaren kopplar egna animationer till handlingar och anger släppruta och ankare. Det är dyrare och bör inte ingå i första versionen (Bedömning).
- **Varje ny fil prövas innan den gamla tas bort.** Mönstret finns i `casino: dockan/editor/scen.ts:347-368`.

### Flödet för utvecklaren (Bedömning)

1. Släpp filen i scenen. Webbläsaren kontrollerar och svarar A till E.
2. Vid A: välj plats, eller låt spelet dela. Bakgrund, bord, sko och slask ligger kvar.
3. Växla mellan full visning och telefonläge för att se skillnaden.
4. Tryck *Spara som docka*. Då krävs ursprung, rättighet och samtycke, och jobben för lätt docka och bakning startar.

- Filen lämnar inte webbläsaren förrän i punkt 4. Så fungerar Prova GLB i casino också (`dockan/editor/glbprov.ts:5-26`).
- En publicerad scen får aldrig peka på en fil som bara provats.

## 3. En väljare och två uppspelare

**Svar: ja.** Tre bevis i casino:

| Bevis | Kod | Vad det visar |
|---|---|---|
| Spelet med grunddockan | `studion/server/grundspel.ts:8,14,20,33` | `ordnare` ur `filmen/spel/spelordnare.ts` ger stegen. `variant` översätter varje steg till en fil i dockans bank |
| Entrén | `studion/entre/bord.mjs:2,23,30,37-47` | Samma omgång och samma kö. `tillFilm` översätter dockans steg till filmklipp |
| Reserv under spel | `studion/entre/sida.mjs:434`, `studion/entre/bord.mjs:67` | Fastnar filmen avbryts omgången och 3D tar över |

- **Dockans vila väljer redan filmens vila.** `studion/sidor/components/spelet/SpelView.tsx:65` hämtar `nastaVila` ur `dockan/kropp/vilval.ts:56`.
- **Klippen delar språk.** Filmklippen bär `skrivs`, `korten` och namnet på dockans `rorelse` (`lagret/filmregister.ts:161-170`). Ankarna är desamma.

### Vad som är gemensamt och vad som skiljer

| Del | Gemensam | Bara film | Bara docka |
|---|---|---|---|
| Händelse till steg | `spelordnare.ts:121,178` | – | – |
| Steg till klipp | Ankare och handling | `vagvaljare.ts:135`: modell, upplösning, generation, bunden till ett klipp | `studion/server/signalatlas.ts:67-93` `variant` |
| Skarven | Klippet börjar där det förra slutade | Två videoelement, tona på 0,12 s (`giv.mjs:19-24,40`) | Mjuk övergång när ankaret inte stämmer (`scen.mjs:187-189`) |
| Kortet | När det släpps | I bilden eller som eget lager | Följer handen ruta för ruta |
| Vägen till handbytet | – | Eget klipp eller inget | Valet av kast styr även steget före (`grundspel.ts:35-38`) |

### Var gränsen bör gå (Bedömning)

- **Väljaren svarar med handlingar**, inte med filer. Exempel: `giv, plats 4, kort 2, från A2.3 till A3P4C2`.
- **Varje dealer har en katalog**: handling, klipp, längd, start- och slutankare, släppruta. Film och docka har samma huvud.
- **Filmens extra krav blir ett filter** i filmens katalog, inte villkor i väljaren.
- **Uppspelaren har ett kontrakt**, efter `studion/entre/giv.mjs:38,53-58`:

```ts
interface Uppspelare {
  forbered(klipp: string): Promise<void>;
  spela(klipp: string, vid: { ruta(n: number): void; klart(): void; fel(orsak: string): void }): void;
  avbryt(): void;
  paus(pa: boolean): void;
  stang(): void;
}
```

- **Saknas ett klipp** svarar katalogen "saknas". Utfallet står redan fast på servern, och kortet läggs ändå på bordet.
- **Provfilen (fall A) är en tredje indata, inte en tredje uppspelare.** Den spelar banken live med figurmodellen. Publicerade dockor spelar bakade klipp. Kontraktet är detsamma.
- **Entréns `tillFilm` ska inte kopieras.** Den hoppar över byte och pek som saknar film (`bord.mjs:46`). Luckan ska synas i katalogen.

## 4. Vad målbilden redan säger

| Regel i målbilden | Rad | Gäller scenytan? |
|---|---|---|
| Rörelser räknas aldrig ut hos spelaren, 12 till 16 ms per ruta | 266 | Nej i studion på dator, ja i allt som publiceras |
| Bakning på den tunga dockan, en fil per klipp | 258, 266 | Ja, för sparade dockor. Inte för provfilen |
| Lätt docka i två varianter | 257 | Ja, efter *Spara som docka* |
| 100 000 trianglar, 2048 × 2048, 3 MB | 269 | Vid publicering i steg 5. I steg 4 som varning |
| Lägen telefon och enkel, stillbild som reserv | 269 | Ja, som växel i förhandsvisningen |
| En figurmodell (games), en rigg, casinos bordsmått | 265 | Ja |
| Allt som ändrar en rörelse räknas in i spåret vid intaget | 268 | Ja. Ytan spelar spåret som det är |
| Visningen kan aldrig stoppa ett utfall | 136 | Ja, även film och provfil |
| Inga dockor, spår eller personnamn i Git | 138 | Ja. Provfilen sparas inte alls |
| Tillägget om scenytan | 272 | Ja, det är den här ytan |

- Telefonens grafikkort är omätt. 9 till 27 bilder per sekund är målbildens skattning (rad 12).
- Persondocka och vänt kort är inte prövade i telefonprovet (`nystart/malbild/telefonprov.md:87-88`).
- Entréns lätta docka räknar handkontakten per ruta (`casino: studion/entre/scen.mjs:25-59`). Den ska in i bakningen, som telefonprovet säger (rad 6).

### Där jag säger emot eller vill skärpa

- **Fältet "slag av dealer" bör ha två värden i en publicerad scen**: film och docka. Provfilen är ett läge i studion, aldrig ett värde i scenen.
- **Låt spelets händelser driva ytan från start.** En lista med klipp räcker för rörelseschemat, men inte för att visa om dealern fungerar.
- **Film och docka behöver var sin kontroll mot kamera och bord.** Entréns film stämmer bara från en kamera (`casino: studion/entre/sida.mjs:412-415`). En fri kamera kräver docka. Utan genomskinlighet följer bakgrund och bord med i filmbilden.
- **Bind inte steg 4 till att filmkedjan är klar.** Dockans väg räcker för kontraktet. Filmen är nästa uppspelare.

## Filer värda att bära över

| Fil | Vad den gör | Rader | Dom |
|---|---|---|---|
| games `rorelser/rigg/glb.ts` | Intagskontroll av behållare, leder och hud | 182 | Flytta |
| games `gemensamt/rigg/leder.json` | Ledlistan | 54 | Flytta |
| games `rorelser/rigg/dockan/kropp/figure-model.ts` | Lägger bankens rörelser på en rigg | 1 179 | Flytta |
| games `verktyg/prova-glb.ts` | Provar hela banken på en GLB | 70 | Bind om till intagsprov |
| games `produktion/dealerglb.ts` | Bakar rörelser till GLB | 95 | Bind om, en fil per klipp |
| games `tester/dealerglb.test.ts` | Jämför bakning med figurmodell | 62 | Bind om, med egen provfil |
| games `studio/scen.ts`, `studio/Modell.tsx` | Studions 3D-scen | 186, 152 | Skriv om, dela kropp, bord och bakgrund |
| casino `dockan/editor/glbprov.ts` | Läser provfilen, räknar saknad mimik | 39 | Bind om mot games kontroll |
| casino `dockan/editor/mimikvisning.ts` | Sidan bakom Prova GLB | 248 | Skriv om som panel, behåll mönstret |
| casino `dockan/editor/scen.ts` | `bytFigur`, rad 347-368 | 448 | Bind om den delen |
| casino `studion/webb/modell.mjs` | Spelar filens egna animationer och städar | 60 | Bind om, för fall B till D |
| casino `studion/server/grundspel.ts` | Filmens ordnare driver dockan | 92 | Bind om, förebild för väljaren |
| casino `studion/sidor/app/spelet/grundscen.ts` | Spelar stegen live med rätt kortvalör | 128 | Bind om till dockans uppspelare |
| casino `filmen/spel/spelordnare.ts` | Händelser till steg | 437 | Bind om, gemensam väljare |
| casino `filmen/spel/vagvaljare.ts` | Billigaste kedjan av klipp | 287 | Bind om, filmkraven i ett filter |
| casino `dockan/kropp/vilval.ts` | Väljer vila | 64 | Flytta |
| casino `dockan/kropp/svans.ts` | Vägen efter varje kort | 55 | Bind om |
| casino `dockan/editor/ordnare.ts` | Dockans egen ordnare | 243 | Bär inte över, läs som facit. Två ordnare glider isär |
| casino `studion/entre/giv.mjs` | Filmuppspelare med litet kontrakt | 59 | Bind om |
| casino `studion/entre/scen.mjs` | `stall` spelar bakade klipp | 359 | Bind om den delen, utan `handkontakt` |
| casino `studion/entre/bord.mjs` | Kö, avbrott och byte film/3D | 150 | Skriv om, reglerna ligger inbakade |
| casino `studion/entre/verktyg/dealer.mjs` | Gör den lätta dockan | 167 | Skriv om i TypeScript |
| casino `studion/entre/verktyg/rorelser.mjs` | Bakar 27 klipp med släppruta | 48 | Skriv om, beror på ett externt repo |
| casino `personen/person3d.ts` | `mimikfel` och `modellensFormaga` | 383 | Bind om de två |
| casino `personen/riggmatning.ts`, `riggprov.ts` | Mäter riggen, skriver rapport | 119, 130 | Bind om mätningen, skriv om rapporten |

Domarna är bedömningar. Filerna är inte provkörda i en ny stomme.

## Inte läst eller inte prövat

- **Inte läst:** de tunga persondockorna utanför Git, hela `SpelView.tsx`, `personen/riggmatning.ts` i sin helhet, `dockan/editor/skarvar.ts`, och games `studio/moten.ts`.
- **Delvis läst:** `dockan/verktyg/titta.ts` (huvudet), `studion/entre/sida.mjs` (utdrag), `personen/riggprov.ts` (nästan hela).
- **Inte prövat:** en persondocka från games genom casinos lätta väg, en främmande GLB i spelet, egna animationer ihop med kort, bildtid på en riktig telefon.
- **Inte prövat:** om games hudkontroll nekar en packad fil. Slutsatsen kommer ur koden.
- **Rättigheter:** ursprung och rättighet är inte klarlagda. Det ska stå i dockans post innan den kan publiceras.
