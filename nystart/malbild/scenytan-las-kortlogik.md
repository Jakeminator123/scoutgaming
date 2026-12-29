# Korten och klippens logik i casino

Läst i casino, commit 27cce132d. Radnummer gäller den commiten. "Person A–D" är de fyra klippregistren. Ursprung och rättighet är inte klarlagda.

## 1. Slutsats

- **Logiken är bra nog att bära över.** Kedjan spelhändelse → steg → väg → klipp är i stort sett ren kod och bryr sig inte om ifall dealern är film eller docka. Det är grunden för steg 4.
- **Filmtäckningen är den svaga delen.** Ingen av de fyra personerna har film för en hel runda: 0 av 60 provrundor gick obrutet. Ett läge utan rörelse måste därför finnas från första dagen.
- **"Korten" är inte en namngiven del i casino.** Det är ett kortlager som ritas under dealerfilmen, plus logiken som väljer klipp efter korten som delas. Närmaste yta är Scenens Kontrollplatta.
- **Filmdealern är låst till en kamera och ett bords mått.** Utseendet på bakgrund, filt, sko och slask kan bytas fritt. Placering och form kan inte bytas utan nya filer.
- **Den utökade logiken är till stor del påbörjad.** Av de tio reglerna i avsnitt 6 är åtta helt eller delvis byggda, två saknas helt.

## 2. Vad "korten" är

| Del | Vad det är | Fil och rad |
|---|---|---|
| Kortlagret | Kortets fyra hörn per bildruta. Kortet ritas först och dealerfilmen med alfa ovanpå. | studion/sidor/components/spelet/SpelView.tsx:302-359 |
| Klippvalet | Händelser blir steg mellan ankare, och stegen blir den billigaste kedjan av klipp. | filmen/spel/spelordnare.ts:202-263, filmen/spel/vagvaljare.ts:135-287 |
| Kontrollplattan | Rutnät plats 7–1 × kort 1–7. Man klickar kort, vägen emellan fylls i. | scenen/kontrollplatta.ts:119-206 |

- Valören kommer från spelmotorn, aldrig från filmen (domen/DOMAR.md:88). Korten är ett lager (DOMAR.md:154-159).
- Det dolda kortet skickas inte till klienten före vändningen (studion/server/spel-routes.ts:24-25).
- **Kontrollplattan är fröet till steg 4.** Den spelar klipp utan spelmotor. Den frågar servern om rader och väg (kontrollplatta.ts:247, 281).

## 3. Från spelhändelse till spelad bildruta

1. **Motorn** ger deal, reveal, turn, settle, speak och idle (spelmotorn/seats.ts:121-157).
2. **Tolkningen** lägger till det motorn inte säger:
   - titten (spelordnare.ts:97-105)
   - delningen, gissad ur två andra kort till samma plats (spelordnare.ts:124-125, 132-133)
   - den avgjorda försäkringen (spelordnare.ts:168-172)
3. **Ropen** är vad spelet begär, till exempel "GIV P4" kort 3 (spelordnare.ts:121-158). Dragnummer och kortplats läggs på i spel-routes.ts:370-377.
4. **Ordnaren** binder ropen till steg från det ankare där dealern står. Den lägger till vägen till skon och hem (spelordnare.ts:202-263).
5. **Schemat** ger vägarna: dockan/rorelsekatalog.json, läst av dockan/rorelseschema.ts:122-190. Ett steg som har klipp kostar 1, ett utan kostar 40.
6. **Väljaren** tar billigaste kedjan över (ankare, förra klippet) (vagvaljare.ts:135-287).
7. **Planen** blir delar med film, bildtakt, kortspår och markerspår (spel-routes.ts:385-552; typerna 197-198 och 257).
8. **Spelaren i webbläsaren** har två videoelement. Nästa klipp laddas i förväg (SpelView.tsx:512-523, 556-632).
9. **Kortet landar** när klippet är slut och ritas sedan som liggande kort (SpelView.tsx:459-464, 619-620).

### Ankare

| Ankare | Betydelse |
|---|---|
| A1, A1.2 | vila, avslappnad vila |
| A2.3 | handen vid skon |
| A2M | handbytet, kortet går från vänster till höger hand |
| A3PnCm | kort m hos plats n |
| A3PnHkCm | kort m i delad hand k |
| A3DCm | dealerns kort m |

Exempel, provkört: `REDO A1>A2.3`, `GIV A2.3>A2M`, `GIV A2M>A3P2C1`, `TILLBAKA A3P2C1>A2M`, `GIV A2M>A3P4C1`, `TILLBAKA A3P4C1>A2.3`.

### Väljarens kostnader och förbud (vagvaljare.ts)

| Sak | Kostnad | Rad |
|---|---|---|
| Manuellt förval | 0 | 195-209 |
| Automatiskt förval / oklassat / variant | 1 / 10 / 20–35 | 195-209 |
| Kast | 100 | 195-209 |
| Fel kort i handen, slasken, filten | 4, 2, 1 | 122-126 |
| Lucka, alltså steg utan klipp | 100 000 | 135-287 |
| Olika ankarprofil, generation eller givfamilj i skarven | förbjudet | 87-95 |

- Ett steg som börjar och slutar i samma ankare måste också stämma i stadium, plats, riktning och lagt kort (spelordnare.ts:272-282).
- En lucka ger inte lov att byta ankarprofil (vagvaljare.ts:219-227).

### Vilan

- Spelet väntar alltid i A1, i varje fas (spelordnare.ts:295).
- Vilvalet: aldrig samma variant två gånger, aldrig två grundklipp i rad. Ren funktion (dockan/kropp/vilval.ts:56-64).
- Klienten har redan fem lägen: ledig, insats, val, slut och lång väntan (studion/sidor/lib/vilospel.ts:8-39). När en spelare väljer tillåts bara klipp A1>A1 (vilospel.ts:19, 92).
- En giv har företräde. Står dealern i den inre vilan spelas utgången först (vilospel.ts:85).
- Skarvar i vilan tonas över fyra rutor. Alla andra skarvar är hårda klipp (scenen/spellista.ts:136, 146-154).
- Slingan på skärmen spelas klart innan planen börjar (SpelView.tsx:682-684). Väntan före första kortet beror alltså på slingans längd.

## 4. Klippets och spårets format

**Klippet** är en rad i registret (lagret/filmregister.ts:161-170). Registret ligger i `dealrar/<person>/film/plats4.json`.

| Fält | Innehåll |
|---|---|
| skrivs | stadium och ankare, till exempel `GIV A2M>A3P4C1` |
| original, rutor, fps | källfilm, första och sista ruta, bildtakt |
| rorelse, dockrutor, dockfps, marke | dockans rörelse som filmen gjordes från |
| korten | "lager" (inget kort i filmen) eller "i bilden" |
| fore, efter | kort på filten, i handen och i slasken |
| ankarprofil, generation, bundenTill, val | vad klippet får skarvas mot, och förval |

- Två klipp i följd delar skarvens ruta. Första rutan i ett klipp visas därför aldrig (scenen/spellista.ts:102).
- `tagning.json` är receptet för dockans inspelning. Den är inte klippets kortspår.

**Kortspåret** är en genererad fil bredvid klippet, `….kortlager-<v>.kortspar.json`. Den ligger utanför Git (filmen/efterarbete/kortlagrets-filer.ts:12-26). En riktig fil är öppnad:

| Fält | Innehåll |
|---|---|
| rutor, bild, fps | 28, [3840, 2160], "24/1" |
| kort[] | `{ruta, lagen}` för varje ruta där kortet syns |
| lagen | flera lägen per ruta, för rörelseoskärpa; varje läge är 8 tal |
| 8 tal | fyra hörn som andelar av bildens bredd och höjd |
| vila | kortets slutläge i bilden, och i meter (c mitt, l längsriktning, n normal) |

- **Så vet spelet var kortet ritas:** rutans nummer slås upp i `kort[]`. Hörnen tas som de är (studion/sidor/lib/spelet.ts:128-135).
- Hörnen räknas i förväg ur dockans rörelse genom livekameran, inte ur filmens bild (filmen/efterarbete/kortlager.ts:52-55).
- Ett klipp utan rörelse får inget spår (kortlager.ts:19-21, 73-81).
- Filmen har ett hål där kortet syns. Den är WebM med alfa.
- Insamlingen har en egen fil med alla kortens väg (filmen/efterarbete/insamlingslager.ts:54, 185-209).
- Marker har ett spår i meter (studion/server/markerspar.ts).

**Följd för steg 4:** hörnen är bildkoordinater för en kamera i 16:9. En GLB-dealer behöver kortet i meter i stället. Fältet `vila` har redan den formen, och studion/server/kast.ts:10-18 räknar om en väg i rummet till bilden.

## 5. Vad logiken inte klarar i dag

| Fall | Vad som händer | Fil och rad |
|---|---|---|
| Steg utan klipp | Hoppas över utan tid. Kortet landar direkt och dealern hoppar. | SpelView.tsx:601-632 |
| Skarv som inte möts efter en lucka | Spelas ändå, som hårt klipp. `obrutna` räknar felen men används bara i prov. | studion/sidor/lib/spelet.ts:176-197 |
| Kort 8+ | Går att spela, men läggs ovanpå kort 7 med kort 7:s klipp. | spelordnare.ts:26-27, 79-84 |
| Delning | Logiken finns, upp till fyra händer. Klipp saknas nästan helt: 7 av 21 steg hos en person. | spelordnare.ts:18-21 |
| **Filmen begränsar reglerna** | Hos en av personerna får spelaren bara dela till två händer, för att filmerna slutar där. Motorn tillåter fyra. | spel-routes.ts:311-315, 398-400 |
| Delad hand i uppgörelsen | Två förluster på samma plats ger två likadana rop utan handnummer. | spelordnare.ts:147-152 |
| Försäkring | Hela flödet finns i logiken, 0 av 15 steg har klipp. | spelordnare.ts:22-25, 141-143 |
| Dubbling | Ingen händelse, inget rop, ingen rörelse. Ser ut som ett vanligt kort 3. | spelmotorn/round.ts:251-256 |
| Dubblingens marker | Ritas bara som grafik ovanpå insatsen. | studion/sidor/lib/spelmarker.ts:36-40 |
| Sidoinsatser | Räknas i motorn, inget rop. | spelmotorn/round.ts:164-189 |
| Lika | Ingen gest. | spelordnare.ts:150 |
| Insamling | Ett klipp för hela bordet, först när rundan är slut. Sprucken hand tas inte in direkt. | spelordnare.ts:156, spel-routes.ts:475 |
| Flera platser | En kö, en dealer, en sak i taget. Högst genväg: handen går direkt till nästa kort. | spelordnare.ts:259-261 |
| Tempo | Ingen tidsbudget. Filmens längd styr allt. | inget fält i Speldel, spel-routes.ts:197-198 |
| När valet öppnas | Först när hela planen är slut, även vägen hem. `oppnarVid` kan öppna tidigare men används bara i prov. | SpelView.tsx:1046, 1060; spelet.ts:157-165 |

- Spelaren kan hoppa över resten av filmen. Då landar korten direkt (SpelView.tsx:799-809).
- Kommer nästa svar medan en plan spelas läggs det i kö (SpelView.tsx:693-712).

### Mätt täckning

Körd med repots egna läsande funktioner. 409 steg krävs och 36 är genvägar (filmen/spel/spelsteg.ts:310-339).

| Register | Klipp | Krävda steg med klipp | Provrundor, steg med film | Hela rundor |
|---|---|---|---|---|
| Person A | 43 | 26 av 409 (6 %) | 0 %, inga utskurna filer på datorn | 0 av 60 |
| Person B | 263 | 146 av 409 (36 %) | 0 %, inga utskurna filer på datorn | 0 av 60 |
| Person C | 40 | 41 av 409 (10 %) | 1478 av 2946 (50 %) | 0 av 60 |
| Person D | 28 | 18 av 409 (4 %) | 951 av 2946 (32 %) | 0 av 60 |

- Schemat är komplett: inget rop i de 60 rundorna saknade väg.
- Provet räknar inte premiumseriens specialkod. Person C ser därför bättre ut i det riktiga Spelet än i tabellen.
- En WebM-fil är i snitt 2–3,3 MB och som mest 11,7 MB (mätt på 154 filer).

## 6. Förslag: utökad logik i tio regler

| # | Regel | Halvvägs i dag |
|---|---|---|
| 1 | **En plan, två spelare.** Planen talar om handlingar och ankare. Filmspelaren och GLB-spelaren läser samma plan. | Rop, steg och ankare är neutrala. Bara `Speldel` är bunden till film. |
| 2 | **Aldrig ett hål.** Trappa: rätt klipp → samma giv omriktad till annan plats → kortet läggs utan rörelse på fast tid medan dealern vilar. | Omriktning finns i filmen/efterarbete/kortfoljd.ts och kast.ts. Fast tid saknas. |
| 3 | **Dealern hoppar aldrig.** Ett klipp spelas bara från ankaret där dealern står. Annars tonas det till vila och kortet läggs enligt regel 2. | `obrutna` räknar det, `tonas` tonar bara i vilan. |
| 4 | **Kort 8+ får egen plats.** Förskjutet förbi kort 7 så att det syns. Kort 7:s klipp får bära det bara om slutläget flyttas med. | Klippvalet finns, platsen saknas. |
| 5 | **Motorn säger allt själv.** Delning, titt, avgjord försäkring och dubbling blir egna händelser, med handnummer i uppgörelsen. | Tre av fyra gissas i spelordnare.ts. |
| 6 | **Dubbling är en egen handling:** insats upp, ett kort, handen klar. | Saknas helt, bara markergrafik. |
| 7 | **Vila per fas.** Lugna slingor i valet, och varje slinga har en väg hem som ryms i `lead_ms`. | vilospel.ts har faserna. Tidsgränsen och märket "lugn" saknas. |
| 8 | **Tidsbudget per handling.** Klipp som är för långa får högre kostnad i väljaren eller genväg. | Genvägarna finns. Väljaren känner inte till tid. |
| 9 | **Bilden begränsar aldrig reglerna.** Ta bort filmgränsen för delning. | Saknas. Dagens kod gör tvärtom för en person. |
| 10 | **Extra klipp bara när allt annat är på plats.** Högst ett per runda, mellan två klipp i gemensamt ankare. | `medInfall` och `valjMedInfall` (spelordnare.ts:407-437). |

- **Ordning:** 1, 2, 3 och 9 först. Utan dem kan steg 4 inte visa en hel runda med film.
- **Vid publicering:** visa täckningen per handling i stället för att stoppa. `spelstegAv` och spelgranskning.ts är förlagan.

### Mot nystartens krav

| Krav | Läge i casino | Vad som fattas |
|---|---|---|
| 11, väg tillbaka till grundvila | Ja. Utgången från inre vilan krävs (vilospel.ts:64-67). | kontroll i rörelseschemat |
| 11, tillbaka före nästa handling | Delvis. Slingan spelas klart, men utan tidsgräns. | jämför med `lead_ms` |
| 11, lugna slingor i valet | Delvis. Bara A1>A1. Kaffe väljs bort på namnet (vilospel.ts:93). | ett fält "lugn", inte namnregler |
| 11, inte samma två gånger | Ja (vilval.ts:56-64), utom när läget väljer bara grundklippet. | prov |
| 12, kort 8+ till slutet | Rundan går klart, men korten 7, 8 och 9 ligger på samma plats. | regel 2 och 4, prov med tolv kort |

### Mot målbildens nivåer (avsnitt 8)

- Nivå 1 och 2 motsvarar stadierna VILA, REDO, GIV, TILLBAKA, DELNING, DEALERNS TUR och insamlingen.
- Nivå 3 motsvarar SPELARENS TUR, titten, FÖRSÄKRING och markerna. Nivå 4 motsvarar infallen.
- `kravs` på handlingen är rätt. Casinos fel är att kravet i praktiken ligger på filmen.
- **Nivåerna bör även gälla filmdealern, men som mätning.** Som spärr skulle ingen av de fyra klara nivå 1 i dag (skattning ur tabellen ovan).

## 7. Prövning av ledarens tolkning

- **Håller:** steg 4 som en yta, och två slag av dealer i samma scen.
- **Håller med förbehåll:** bakgrund, bord, sko och slask väljs var för sig. Med GLB-dealer är det fritt. Med filmdealer är bara utseendet fritt, inte läge eller form.
  - Förslag: varje filmdealer bär ett fält för kamera och bordsmått. Ytan visar bara bord som passar.
- **Håller delvis:** att hämta uppspelningen från casino. Logiken går att hämta. Casino har två spelare, en i Spelet (SpelView.tsx) och en i Scenen (scenen/film.ts:363). De har olika regler för skarvar. Bygg en.
- **Bör sägas högt:** "korten" ligger under filmen, inte över. Allt som ska synas framför dealern kräver ett eget lager.
- **Regel 8 i målbilden** bryts av casinos filmgräns. Den koden ska inte följa med.

### Minsta version av ytan

1. Kontrollplattans rutnät, som bygger en plan ur klickade kort.
2. En spelare som tar planen och ett fält dealertyp: filmklipp eller docka.
3. Trappan i regel 2, så att varje kort alltid syns.
4. En lista bredvid: vilka steg som saknar klipp, i klartext. Orden finns redan (vagvaljare.ts:258-284).

## 8. Filer värda att bära över

Sökvägar i casino. "Bind om" betyder samma logik med nya typer och källor.

| Fil | Vad den gör | Rader | Dom |
|---|---|---|---|
| filmen/spel/spelordnare.ts | händelser till rop och steg, infall | 437 | bind om, dela i tre |
| filmen/spel/vagvaljare.ts | billigaste klippkedjan, skarvregler | 287 | bind om |
| dockan/rorelseschema.ts | ankare, kanter, vägar | 266 | flytta |
| dockan/kropp/vilval.ts | val av nästa vilklipp | 64 | flytta oförändrad |
| studion/sidor/lib/vilospel.ts | vila per fas, väg in och ut | 177 | bind om, bort med namnregler |
| filmen/spel/serieval.ts, viloschema.ts | takt och vilans vägar | 28 + 28 | bind om |
| studion/sidor/lib/spelet.ts | kort per ruta, landning, `oppnarVid`, `obrutna` | 266 | bind om |
| studion/sidor/lib/spelbild.ts | ritar kort och skugga | 135 | flytta |
| studion/sidor/lib/kortvila.ts | var kortet ligger efter klippet | 24 | flytta, ny regel för kort 8+ |
| studion/sidor/lib/spelmarker.ts | markerstaplar i uppgörelsen | 177 | bind om |
| studion/server/markerspar.ts | markernas väg i meter | 91 | bind om |
| studion/server/kast.ts | riktar om ett kast | 35 | bind om |
| filmen/efterarbete/kortfoljd.ts | en giv till sju landningar | 99 | flytta |
| filmen/efterarbete/kortlagrets-filer.ts | namn och version på kortspår | 55 | bind om |
| filmen/efterarbete/kortlager.ts | räknar fram kortspår | 219 | bind om takten, resten är byggverktyg |
| filmen/efterarbete/insamlingslager.ts | kortens väg i insamlingen | 235 | bind om `kortensSpar` |
| dockan/editor/insamlingsvagen.ts | dockans väg i insamlingen | 219 | bind om, innehållet inte läst |
| dockan/editor/kortlage.ts | var korten är i en docksekvens | 75 | bind om, för GLB-dealern |
| scenen/spellista.ts | skarv, övertoning, första rutan | 308 | bind om, bort med filnamnsregler (273-308) |
| scenen/kontrollplatta.ts | klicka kort, få en väg | 501 | skriv om ytan, flytta 119-206 |
| scenen/film.ts | filmkö i 3D-scenen | 593 | bind om |
| studion/server/spel-routes.ts | bygger planen | 738 | skriv om, behåll ordningen i `planAv` |
| studion/sidor/components/spelet/SpelView.tsx | sidan och filmspelaren | 1292 | skriv om, bryt ut spelaren (459-712) |
| filmen/spel/spelgranskning.ts, spelsteg.ts | mäter täckning | 119 + 305 | skriv om som prov och rapport |
| studion/server/premium.ts | specialkod för en person | 370 | inte flytta, gör idén till data |
| standarden/table-live.ts | bordets mått och kortplatser | 565 | målbilden flyttar den redan |

- Proven för ordnaren, väljaren, infallen, kortföljden, insamlingen, kortvilan, vilvalet och `oppnarVid` bör följa med sina filer.
- Målplatser enligt målbilden: valet i spel/blackjack/klient, ankare och schema i innehall/rorelsescheman, uppspelningen i visning/scen3d. Kortspår och filmer ska inte till Git.

## 9. Inte läst

- casino: scenen/film.ts efter rad 414, kontrollplatta.ts 355-501, SpelView.tsx utanför uppspelningen (främst 960-1292).
- casino: filmregister.ts utom 76-206, premium.ts bara delvis, vilospel.ts 150-177.
- casino: skriptet som lägger kort på bordet, utom skrivningen av kortspåret. Skripten som tvättar bort kort ur film.
- casino: spelfilm.ts, spelets bordskod på servern, provens innehåll utom det grep visade.
- games-kopian: inte läst för den här frågan.
- Inget är provat i webbläsare. Beteendet är läst ur koden, utom ordnaren och täckningen som kördes torrt.

## 10. Osäkert

- Om personerna A och B har utskurna filer på annan plats än den här datorn.
- Hur mycket premiumseriens kod höjer täckningen. Den är inte mätt.
- Hur en omriktad giv ser ut för ögat vid stora flytt. DOMAR.md:99-100 säger att den inte räknas som äkta variant.
- Om filmdealern tål ett bord med samma mått men annan form på kanten. Alfan är skuren mot dagens bord (skattning).
