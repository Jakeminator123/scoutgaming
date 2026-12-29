# Kritik av målbilden mot underlagen

**Slutsats.** Trädet och tabellerna går ihop: alla 45 tabeller har en ägande mapp, och riggen och fixturen kommer före den första flytten. Men målbilden kan inte följas som den står i etapp 5 och på fyra ställen i databasen. Jag har 23 fynd: 5 fel, 15 luckor och 3 oklara. De sex första bör rättas innan Jakob läser.

Läst 29 december 2026: `MALBILD.md` (radnummer nedan utan filnamn), alla underlag i `malbild/`, de tre domarna, `tomning.md`, scoutgaming på `09a3002b` och games på `c639131`. Inga prov är körda. `BJ/` betyder `services/game/games/blackjack/`.

## Fynd i fallande allvar

### 1. Fel: etapp 5 visar en docka innan samtycke, radering och studio finns
- Rad 407 och 410 kräver en docka från games, publicerad i en scen, i etapp 5. Rad 412 säger att samtycke och full radering är klara först i etapp 6.
- Games dockor bygger, utom grunddockan, på bilder av personer, och inget samtycke är sparat (`studio-kontrakt.md:40`). `datamodell.md:97` kräver samtycke före varje byggsteg.
- Målbilden säger inte heller vilka dockor, bord och bakgrunder som läggs in från början, eller hur. Blob och databasen är tomma, och studions steg 4 och 5 kommer i etapp 6. Protokollet har svaret (`PROTOKOLL.md:90`): grå studiobordet, dealerstolen och åtta rum. `dom-jakob.md:58` säger "med grunddockan".
- **Förslag:** etapp 5 använder bara den neutrala grunddockan. Skriv en rad om startinnehållet, vilket kommando som lägger in det och att ingen docka av en person laddas upp före etapp 6.

### 2. Lucka: ett personnamn följer med underlagen till det publika repot
- Regel 10 (rad 127) förbjuder personnamn i Git. Målbilden länkar till fyra rader som namnger en verklig dealer: `studio-kontrakt.md:66, 274`, `forslag-produkten.md:182` och `dom-jakob.md:79`. Fyra filer i `nystart/inventering/` på `main` har redan namnet.
- **Förslag:** byt till "en verklig dealer" före commit, rätta de fyra filerna på `main` och säg i avsnitt 11 att historiken har kvar namnet.

### 3. Lucka: ingen säger var bordets fasta tider kommer ifrån
- Rad 208 och 468 kopierar `lead_ms` och `card_ms` från spelets kontrakt. I dag räknas båda fram ur de filmade klippens längd (`packages/presentation/server/native-room-game-material.mjs:172-174`), som raderas.
- Formeln `leadMs + draws * cardMs` (`BJ/table/coordinator.mjs:192`) räknar bara dragna kort. Att vända det dolda kortet, dela och samla in får ingen egen tid. Games givklipp är 1,67 till 2,93 s och insamlingen 6,27 s (räknat ur `games: rorelser/bank.json`).
- `dom-flytten.md:78` kräver att klippen ryms i tiderna. Det är varken infört eller avvisat.
- **Förslag:** tiderna mäts ur standard-1 i början av etapp 5, och `rorelsescheman/kontroll.ts` nekar ett schema vars klipp är längre. Skriv vilken tid vändning, delning och insamling får.

### 4. Lucka: ingen roll får göra den fulla raderingen
- Rad 250 säger att spel pausas när en person raderas. Enligt rad 192 skriver webben spelen och studion bara tilldelningen, och enligt rad 198 ser dealerworkern inga spel.
- `datamodell.md:215` löser det med en tredje databasfunktion. Målbilden nämner bara två (rad 198, 465). `paused_by` tillåter bara scout eller operator (`datamodell.md:77`).
- **Förslag:** lägg till funktionen, vem som kör den, ett tredje pausskäl och att de bakade filerna ingår.

### 5. Fel: låsen byts i fel steg och den nya låsordningen saknas
- Rad 401 lovar tre PR:er med en ändring i varje, men lägger också in att de globala låsen faller. Det är en fjärde ändring. Ett av låsen (`repository.mjs:88-89`) ligger i kod som rad 360 skriver om redan i steg 1.
- Rad 371 gör den gamla låsordningen till facit. `datamodell.md:188-197` har en ny ordning med bolagslås och säger att prov måste skrivas om. Målbilden nämner varken ordningen eller proven.
- **Förslag:** behåll låsen i steg 1 till 7. Gör en fjärde egen PR med den nya ordningen och de omskrivna proven.

### 6. Lucka: rollen webb och studio är delad, men rättigheterna är inte skrivna
- Rad 200 pekar på `datamodell.md`, vars matris har en gemensam `web` (rad 209). Där får motorn dessutom läsa scener och rörelselängder (rad 208), vilket regel 8 (rad 125) säger att den inte gör.
- Tre frågor saknar svar: får studion läsa konton och sessioner för inloggningen, hur ser webben att licens och samtycke gäller vid publicering, och vem får läsa `person_consents`?
- **Förslag:** en ny matris, en rad per roll och tabellgrupp, i avsnitt 7.

### 7. Lucka: en publicerad scen låser inte sin bakade rörelse
- `studio-kontrakt.md:107` lägger bakningens version i scenversionen. Rad 205 och 207 gör det inte. Bakas en docka om med ny kod är det oklart vilken fil ett publicerat spel visar.
- Rad 209 tar med handprofilens version och scenhöjden. `games-delta.md:62` säger att fotstöd och profilrevision också styr bakningen.
- Regeln att baka på den tunga dockan (`games-delta.md:94`, `studio-kontrakt.md:175`) står inte alls. Den lätta saknar uppgifterna.
- **Förslag:** bakningens version i `scene_versions`, alla fyra fälten i nyckeln och en rad om den tunga dockan.

### 8. Fel: 19 provfiler med krav räknas som borta
- Rad 294 säger att kraven i 170 filer bärs över och att resten försvinner. `skyddsnat.md:218, 245-249` säger att ytterligare 19 filer har krav som ska in i nya prov, bland annat publicering, isolering och radering av filer. De 19 är inte samma sak som de nitton beteendena på rad 309.
- **Förslag:** "189 filer bär krav: 63 flyttas, 70 binds om och 56 blir krav i nya prov."

### 9. Lucka: det första Scout-kontot kan inte skapas
- Databasen är tom, och grundschemat lägger bara in bolaget Scout (`datamodell.md:39`). `frysning.md:176, 198` skapar första kontot med ett tillfälligt par av inställningar. Målbilden nämner inget sätt.
- **Förslag:** ett steg i `installera.ts` som skapar första kontot en gång, i etapp 4 steg 4.

### 10. Lucka: bolagets roller är inte avgjorda
- `skyddsnat.md:87` lämnar frågan till målbilden. Krav U5 säger att en läsare i bolaget inte får publicera. `datamodell.md:40` har rollerna admin och member. Målbilden säger inget, fast den gör U1 till U7 till facit (rad 379).
- **Förslag:** skriv vad admin och member får göra, och låt member motsvara läsare.

### 11. Fel: dagens bakning ger inte klipp
- Rad 242 och 247 låter som att bakningen finns och bara ska flyttas. `games: produktion/dealerglb.ts:35-90` gör en animation per nivå, fyra i allt. Dealerns kort 4 till 7, som krävs, finns inte i exporten (`games-delta.md:92`).
- Rad 249 räknar in viloställningen i spåren. Samma sak gäller `gester.ts` och `kortbana.ts`, som ändrar tempo och läge i kod (`studio-kontrakt.md:228`, `games-delta.md:83`). De nämns inte.
- **Förslag:** skriv "bakning per klipp" i kolumnen Måste skrivas, och att tempo och kortbana räknas in vid samma intag.

### 12. Lucka: input kräver Python, men det står inte
- I games mäter webbsidan direkt med Python när filen laddas upp (`games: app/api/underlag/route.ts:16-32`, upp till 15 minuter). På Vercel går det inte. Rad 165 och 239 nämner inget jobb i steg 1.
- **Förslag:** en rad under tabellen: mätning, bildurval, kropp, rigg och händer är jobb i dealerworkern; bakning och lätt docka är TypeScript i samma tjänst; Vercel kör aldrig Python.

### 13. Lucka: Meshy saknas helt
- Steg 2 köper kroppen hos Meshy (`studio-kontrakt.md:120`), och full radering ska gälla även där (rad 42 i samma fil). Ordet finns inte i målbilden, varken som tjänst, kostnad eller nyckel.
- **Förslag:** en rad i avsnitt 11 med Jakobs ja för köp, och Meshy i raderingen.

### 14. Oklart: tre ställen säger vad en dealer måste kunna
- `kontrakt/handlingar.ts` (rad 42), filerna `niva-1` till `niva-4` i Git (rad 57) och raderna i databasen (rad 207, 230) har alla uppgiften. Rad 180 säger att ett nytt schema görs utan kodändring.
- Fältet `kravs` per rad är också tvetydigt när en handling har flera klipp (`studio-kontrakt.md:71`).
- **Förslag:** spelets `handlingar.ts` äger kravet, Git har startversionen, databasen gäller sedan. `kravs` gäller handlingen.

### 15. Lucka: publiceringen får inte läsa det den ska pröva
- `grund/publicering` ska pröva gränser och scen, men regel 1 (rad 118) förbjuder den att läsa `spel` och `innehall`. `dom-agenterna.md:27` påpekar det. Ledarens avgörande A har lösningen, att krav skickas in som argument, men meningen saknas.
- **Förslag:** "Ytan hämtar spelets krav och scenens läge och skickar in dem som argument."

### 16. Oklart: regel 4 stämmer inte med databasfunktionen
- Rad 121 ger varje tabell en ägare. Funktionen som skapar en spelare skriver konto, inloggningsnamn, spelare och startkredit (`datamodell.md:214`), alltså två mappars tabeller. Rad 368 lägger den på "`grund/planbok` och databasfunktionerna".
- **Förslag:** säg om regeln gäller skrivning eller också läsning, och ge funktionerna en fast plats och ägare.

### 17. Lucka: webbläsarprovet har fallit bort
- `skyddsnat.md:214` vill ha ett prov från entré till spelad runda på varje PR, och `dom-jakob.md:139` har det i trädet. Rad 79 och 267-271 har bara en hand genom kanalen. Det är inte avvisat i avsnitt 14.
- **Förslag:** lägg in det i CI från etapp 5, eller avvisa det med skäl.

### 18. Lucka: driftlistan saknar fyra saker
- Vercel-projektet `scoutgaming-preview` med egen domän (`START-HERE.md:69`), Git-grenen `preview` med egen regelsamling (rad 68 där), GPU-imagen på GitHub, 40,8 GB (`frysning.md:118`), och diskarna till de pausade och körande Render-tjänsterna, 6,75 USD i månaden (`frysning.md:120`).
- **Förslag:** en rad för var och en i avsnitt 11.

### 19. Fel: hela ören används innan de införs
- Rad 369 läser belopp i ören i steg 3. Rad 218 och 401 inför ören i steg 8. Rad 367 skriver `settlements` i steg 3 utan att säga vilken enhet som gäller till dess.
- **Förslag:** nya `settlements` har hela ören från början, och rad 369 läser därifrån. Saldo och journal byter i steg 8.

### 20. Lucka: fixturen och riggen är mindre än underlaget kräver
- Rad 315 saknar konton och medlemskap, spel i två versioner, ett pausat och ett borttaget spel, två versioner per scen, tilldelning och fast klocka (`skyddsnat.md:178-187`). Utan två spelversioner går det inte att pröva att en runda behåller sina regler.
- Rad 358 nämner två av fyra riggar. `tools/run-room-game-config-qa.mjs` och `tools/studio-isolated-qa.mjs` saknas (`skyddsnat.md:201-202`).
- **Förslag:** ta in listan och de två riggarna.

### 21. Lucka: ändringstabellen mot datamodellen är inte hel
- `scene_versions.camera` ska bort, eftersom kameran är en konstant i bordets mått (`games-delta.md:87`). `motion_schedules.timing` ska bort, eftersom tiderna bor i spelet (rad 468). Stolen (rad 207) saknar uppgift om vad kolumnen pekar på.
- **Förslag:** tre rader till i tabellen på rad 202-210.

### 22. Lucka: tre regler ur frysningen gäller fortfarande men saknas
- Databasroller skapas med SQL, aldrig i Neons konsol, som gör dem till höga användare (`frysning.md:188`). Nya CI läser inga hemligheter (rad 73 och 169 där). Etapp 4 är tillfället att avgöra prefixet `CROUPIER_` och listan över inställningar (rad 171-182 där).
- **Förslag:** en punkt var i avsnitt 9 och 11.

### 23. Oklart: små punkter ur domarna utan svar
- Jämförelsen mellan importer, `COPY` i Dockerfile och byggfilter (`dom-agenterna.md:49`), samma namn i Blob som i mappen (`dom-jakob.md:55`, avgörande A) och kärnans avtryck `coreSha` (`ts-kedja-ci.md:91`) är varken införda eller avvisade.
- Rad 184 räknar inte de tre utkorgstabeller som finns kvar till steg 8 (rad 388), så de saknar rad i `granser.json`.

## Prövat och höll (29)

- **Databas:** summan 45, en mapp per tabellgrupp, två bolagskolumner med spärr går ihop med invarianterna, rad 192 och 147-157 i koordinatorn, låsen på rad 166 och 88-89, transaktionen på rad 60-107.
- **Games:** `c639131` är senaste commit och ren, 215 spår, 65 med A1, `vilopos.ts:25`, `dealerglb.ts:7-8`, Blender 5.3, 72 plus 15 klipp, räknetiden.
- **Skyddsnät:** summorna 63, 70 och 37, nitton beteenden, fyra prov som vänds, facit först, schema, fixtur och rigg före flytten, PostgreSQL 16 i dag.
- **Drift:** båda Neon-projekten, de tre Blob-lagren, `croupier-v3` pausad, 32 USD, GPU-platserna i vila.
- **Domarna:** alla 19 filer i kanalen och klienten har en plats, och cirkeln mellan plånbok och bord är bruten.
