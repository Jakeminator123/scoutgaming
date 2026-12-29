# Games efter kartan: vad som ändrats och vad det betyder

**Slutsats.** Vägen från input till dealer är densamma, men tre saker i målbilden måste ändras:
1. Viloställningen A1 är flyttad i kod, inte i spåren. Källfilerna räcker därför inte längre för att återskapa rörelserna.
2. Handprofilen har fått en egen version och kan väljas redan när riggningen startas.
3. GLB-exporten har fyra animationer, men fortfarande inga enskilda klipp.

Spelkameran i games är nu densamma som casinos mätkamera. Det tar bort en skillnad.

**Läst läge.** `C:/Users/jakem/dev/games`, jämfört med `ef1210e`.
- **Den nya versionen är `c6391317e78bf2b16e69d414e1fa98388f741383`,** committad 29 december 2026 kl. 17.39. Den rör 61 filer, +597/−208 rader. Arbetskatalogen är ren.
- Commiten är **inte pushad**: den finns bara på den här datorn.
- Jag läste ändringarna medan de var köade (17.33–17.39) och kontrollerade sedan omfång, ankare och tagningar mot commiten.
- Agentens egen provlogg från 17.38 visar 155 godkända Node-prov av 156, ett överhoppat, och godkänd filkontroll av de 175 klippen. Jag har inte kört proven.
- Ingen ny överlämning finns. `dokumentation/rorelser/OVERLAMNING.md` är oförändrad och delvis inaktuell (rad 14: 8 cm fotstöd).
- "Mätt" betyder att jag läst filen eller räknat med ett läsande skript. Radnummer gäller `c639131`.

## 1. Vad som har ändrats

| Del | Fil | Vad ändringen gör |
|---|---|---|
| **Input** | – | Inget i intag, mätning, bildurval eller Meshy-beställning är ändrat |
| **Personbygge** | `studio/personer/Handstorlek.tsx`, `Byggko.tsx`, `Personflode.tsx`, `app/personer/page.tsx` | Nytt val *Händer vid riggning*: Original (förval om riggen saknar profil), Kvinna eller Man |
| | `motor/handprofil.py:70` (`bygg_med_hander`), `studio/server/byggko.ts`, `app/api/personbygge/route.ts` | Ett jobb gör först grundriggen och sedan händerna. Originalet sparas alltid. Faller bara handsteget finns grundriggen kvar |
| **Rigg och handprofiler** | `gemensamt/rigg/handprofiler.json` | `version: 3`. Man: längd 174 → 162, bredd 94 → 89, tjocklek 37 → 35, finger 19 → 18 mm. Kvinna: längd 162 → 153 mm |
| | `motor/bygge/handform.py`, `motor/handprofil.py` | Versionen skrivs i GLB-filen (`asset.extras.handprofilVersion`), i kvittot och i id:t `hand-<profil>-v3-<hash>` |
| | `rorelser/rigg/bordskontakt.ts`, `dockan/kropp/figure-model.ts:751, 853-855` | Figurmodellen läser versionen. V3 följer spårets fingerriktning utan extra särning och får böja mer mot ett plant kort |
| | `rorelser/rigg/armbagslyft.ts:8-21` | Profilrevision 1 → 3. Fotstödet räknas från midjan: 0 cm vid 173 cm (var 8), 5,6 cm vid 166 cm |
| | `rorelser/rigg/individuell.ts:11`, `figure-model.ts:617-623, 972-980` | Handleden lyfts över sargen. Långa personer böjer knäna lika mycket genom hela tagningen |
| **Höjd i scenen** | `produktion/scenprofil.ts:20-28` | Stående dealer visas automatiskt inom 166–173 cm. `profilCm` bevarar utgångsmåttet när det begränsats. En provhöjd gäller exakt |
| **Kamera** | `produktion/dealerkamera.ts`, `studio/scen.ts` | Kameran som stod 3 m längre bak är borta. `dealerkamera` är nu `LIVE_CAMERA`: höjd 0,6175 m, lutning 18,13 grader, brännvidd 1290,3 |
| **Ljus** | `produktion/studioljus.ts` (`bordsbelysning`), ny `studio/prov/provljus.ts` | Samma ljus och skuggor i alla vyer med bord. Styrkorna är oförändrade |
| **Rörelser** | ny `rorelser/vilopos.ts` | När ett spår läses in flyttas händerna i A1 inåt: höger 7,1 cm och 14 grader, vänster 4,8 cm och 12 grader. Handlederna är 27,4 cm isär (var 38,0). Mätt: 65 av 215 spår och omkring 3 700 rutor påverkas. Pekningar har en egen övergångstid |
| | `rorelser/gester.ts:49-51` | Armbågen hålls närmare vilan vid pekning, så att de yttersta platserna ryms |
| **Nivåer** | `spel/blackjack/bas.ts:7-45` | Ny serie *Vilovarv*: 14 A1-slingor, 3 A1.2-slingor och två övergångar, 1 419 rutor (47,27 s). Den börjar och slutar i A1. Klippen är gamla; nivåerna och de 175 + 8 klippen är oförändrade |
| **Export** | `produktion/dealerglb.ts:11-12, 89`, `verktyg/dealer.ts` | Fjärde animationen *Vila* efter Level 1–3. Kvittot får `profilCm` |
| **Kvitton** | `app/api/grundfilm/route.ts`, `studio/server/grundfilm.ts`, `dealerfilm.ts:20` | Grundfilmer kräver rätt `viloversion` (2). Personfilmens `renderingsversion` 8 → 9 |
| **Dokument** | README, GAMES-ARKITEKTUR, GAMES-KONTRAKT, PERSONBYGGE, FILMMETOD, RORELSEBANK, RORELSESCHEMA | Beskriver samma ändringar |

Privat material: två personriggar har fått v3-händer och nya exporter med fyra animationer. Hela basen (nivå 1–3 och Extramaterial) är inspelad på nytt.

## 2. Påståenden som inte längre stämmer

**`inventering/krav-games-dealerkedja.md`**

| Rad | Står | Gäller nu |
|---|---|---|
| 5 | Läst på `ef1210e`, 7 ocommittade ändringar | `c639131`, inga ocommittade |
| 49, 117 | Dealer-GLB med tre animationer | Fyra. Raderna i filen är nu 18–97. Att enskilda klipp, varianter, Extramaterial, kort och bord saknas gäller fortfarande |
| 59 | `hand-<profil>-v2-<hash>` | `v3` för nya versioner; v1 och v2 finns kvar och kan läsas |
| 71 | Dealer-GLB 64–81 MB | De nya med Vila är 81,2 och 88,7 MB (mätt) |
| 88, 139 | Handstorlek väljs på en färdig rigg | Kan också väljas före riggningen |
| 111, 114 | Punkterna i spåret driver alla personer | Stämmer först efter `vilopos` för de 65 spåren |
| 115 | `armbagslyft.ts:15-22, 53-65` | Rad 13–21 och 52–64, med ny regel för fotstöd |
| 125–128 | Fyra steg för ett extra klipp | Ett steg till: ett klipp med A1 måste stå i `bank.json` med rätt avtryck, annars flyttas inte dess A1 |

**`malbild/studio-kontrakt.md`**

| Rad | Står | Gäller nu |
|---|---|---|
| 6–7 | `ef1210e` plus 32 ändrade filer | `c639131`, 61 filer |
| 47 | Dockans fält | Saknar använd scenhöjd, fotstöd och profilrevision. Alla tre styr bakningen |
| 49, 144 | Tung export högst 84,4 MB | 88,7 MB. Riggen utan rörelser är oförändrad |
| 56 | Handprofil: man eller kvinna, 1730 mm | Även en version som figurmodellen läser |
| 65 | Bakad fil = docka + rörelse + kod | Även scenhöjd och profilrevision |
| 120 | Meshy bara med simulerade svar | Gäller granskningen. En personrigg har ett riktigt köp bokfört: 12 + 12 + 40 krediter |
| 123 | Exporten tar med nivå 1–3 | De tre huvudtagningarna och Vila. Utanför ligger 42 fler-kort-klipp i nivå 1, 39 varianter i nivå 2 (även dealerns kort 4–7) och nivå 4 |
| 139 | `dealerglb.ts:6-7` hämtar från studion | Rad 7–8. Beroendet finns kvar |
| 169 | Lätta dockan saknar handprofil | Viktigare nu: `dealer.mjs:162` tar även bort versionen, så v3-händerna behandlas som en docka utan profil |
| 197 | 1 190 rader | 1 203 |
| 201 | Casinos bordsmått plus fältet `bakatM` | Ingen produktionskod sätter fältet. **Ta casinos fil oförändrad** |
| 209 | Games bank är källan | Banken plus `vilopos.ts`, se avsnitt 3 |
| 241, 246 | Varje ankare har en ställning enligt `bank.json` | Fortfarande en ställning (mätt för A1 och A1.2, före och efter). Men `bank.json` beskriver den gamla A1, inte den som visas |

Det som står fast: 215 spår, 8 950 rutor i manifestet, 45 leder plus hals, 57 ansiktsformer, Meshy-kostnaden, riggtiden på tre till fyra minuter (189 sekunder i rapporten, 222 i ett nyare kvitto) och att workern är Python.

## 3. Vad det betyder

**Formaten i `innehall/`** (förslag)

| Format | Ändring |
|---|---|
| **Rörelse** | **Räkna in den nya A1 i spåren en gång vid flytten.** De 65 spåren får nytt avtryck och ny version, och `vilopos.ts` följer inte med som kod. Annars ligger halva rörelsen i data och halva i kod, och ett nytt klipp kan flyttas två gånger eller inte alls. Spara de gamla avtrycken som ursprung. Samma sak bör göras med `gester.ts`, som `studio-kontrakt.md:228` redan föreslår |
| **Rörelseschema** | Inför *ankarversion*: ett klipp får bara möta ett klipp med samma version av ankaret. Lägg till en vilogrupp per standard: 14 slingor i A1, 3 i A1.2 och två övergångar. De 17 slingorna räknas redan i nivå 1 och ska inte räknas två gånger |
| **Rigg** | Ge handprofilen egen version, skild från ledlistans. Äldre profiler måste kunna läsas så länge en docka använder dem. I en ren start räcker v3 (Bedömning) |
| **Docka** | Lägg till profilens namn och version, grundriggens id, utgångslängd, använd scenhöjd, fotstöd och profilrevision. Bakade rörelser gäller bara den kombinationen |
| **Scen** | Spelkameran är en konstant i bordets mått och ligger på ett ställe, inte i varje scenversion. Ljus och skuggor hör till scenen, aldrig till dockan |

**Vägen från input till spelbar dealer**
- Ordningen är oförändrad. Handprofilen blir ett frivilligt delsteg i riggjobbet, med eget kvitto och eget omtag.
- Bakningen behöver fortfarande en fil per klipp. Animationen *Vila* är bra för granskning, men spelet måste kunna välja en enskild slinga och avbryta den.
- Minsta spelbara dealer går inte att ta ur exporten: dealerns kort 4–7 finns inte i den.
- Jämna ut längden medvetet. Alla dealrar mellan 166 och 173 cm är ett formval som skalar hela kroppen. Studion bör visa både utgångslängd och använd längd.
- Baka på den tunga dockan. Den lätta saknar uppgifterna som v3-händerna behöver.
- Allt som bakats tidigare, även casinos packade klipp, har den gamla A1 och kan inte blandas med nya klipp.
- **Låt versionen räknas ur innehållet, inte sättas för hand.** Belägg: 17.33 ändrades viloställningens kod utan att `viloversion` höjdes från 2. I basen från 17.27 rörde sig den lediga handen upp till 7 cm i marker- och pekklipp, i den från 17.36 står den still, och båda kvittona säger version 2.

**Före flytten, i ordning**
1. Målbilden låser `c639131` i stället för `ef1210e`. Commiten bör pushas, annars finns den i ett enda exemplar.
2. Kör games egna prov på den commiten. Jag har bara sett en Node-logg, ingen ny Pythonlogg efter 16.30.
3. Ta en ny kopia av `material/`. Kopian på D: heter `Games-20261229-ef1210e` och är från cirka 16.06. Den saknar v3-riggarna och den nya basen (sökt, inga träffar).
4. Räkna om kartan bara för filerna i avsnitt 1. Domarna i `games.json` behöver inte ändras; texten "tre animationer" på rad 182 och 514 gör det.

## 4. Det jag inte kunde avgöra

- Om fler ändringar kommer. Jakob säger att games är klart för tillfället, och commiten stämmer med det.
- Om den nya A1, kameran och höjdintervallet är godkända av Jakob med ögonen. Jag hittade inget sådant besked i koden eller dokumenten.
- Om händerna fortfarande träffar korten med casinos lätta docka. Ingen v3-docka är provad där.
- Hur räknetiden per bildruta påverkas. Talen i `studio-kontrakt.md:168` är från före den slutliga koden.
- Om 5,6 cm fotstöd och knäböjning håller för fler kroppar. Regeln bygger på en skattning, 58,5 % av längden, från provriggarna.

## 5. Tillägg från ledaren, 29 december kväll

- **Målbilden tar games ur kopian på D: (`ef1210e`), inte ur `c639131`.** Det bestämde Jakob efter att den här filen skrevs. Avsnitt 1 till 3 är alltså listan över det som tas in senare, som egna uppdrag.
- `c639131` är nu pushad till games `main`. Punkten om att den bara finns på en dator gäller inte längre.
- Games-agenten uppger samma kväll att ännu en ändring finns, `56bb5f3`, med rättade handleder och tummar. Den ligger lokalt i en egen arbetskopia och är inte pushad. Vi har inte läst den.
- Samma besked säger att riggningen kan placera fingerleder fel på en ny person. Det är ett skäl till att studions steg 2 kräver att en människa godkänner händerna, och till att ledernas lägen bör prövas av en kontroll innan dockan får bakas (Bedömning).
