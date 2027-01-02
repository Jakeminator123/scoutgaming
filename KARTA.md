# Kartan

Så hänger produkten ihop, för ägaren och för den som är ny i repot. Kartan säger vad som finns och var det bor. Reglerna står i [AGENTS.md](AGENTS.md), och varje mapp har en egen `LAS-MIG.md` med detaljerna.

**Så läser du diagrammen.** En hel ruta och en hel pil finns i dag. En streckad ruta eller pil, med ordet *planerat*, är inte byggd.

**Två ord som aldrig ska blandas ihop:**

- **Studion**, som ägaren också kallar **scenen**, är platsen där Scouts utvecklare ställer in och provar: dealer, bakgrund, bord och annat. Där spelas provhänder med fasta kort och utan pengar, och där går det att stanna upp.
- **Det utlagda spelet** är riktig blackjack som människor spelar. Där går klockan, och ingenting kan pausa en runda.

När studion lägger ut ett spel görs **en fryst kopia** av det som ställdes in: den frysta kopian av scenen som det utlagda spelet pekar på. Koden kallar den *låst scenversion*. Kartan säger *den frysta kopian*. Den ändras aldrig i efterhand. En ändring i studion blir en ny fryst kopia, och det utlagda spelet byter till den först vid nästa runda.

## 1. Hela kartan

### Studion: fem steg

```mermaid
flowchart LR
  s1["1 Input<br/>personer, samtycke,<br/>en ny dealer"] --> s2["2 Docka<br/>titta, bocka av,<br/>godkänn"]
  s2 --> s3["3 Rörelser<br/>kartan över allt<br/>dealern gör"]
  s3 --> s4["4 Grå studio<br/>sätt ihop och<br/>spela en provhand"]
  s4 --> s5["5 Lägg ut<br/>välj bolag,<br/>tryck en gång"]
```

Studion är en egen app som nås under `/studio` på webbens adress. Bara Scouts utvecklare kommer in. En dealer är antingen en **docka** i 3D eller en **filmad dealer**.

| Steg | Det här går att göra i dag | Inte byggt än |
|---|---|---|
| 1 Input | Lägga till en person och ta emot personens samtycke. Ta emot en färdig docka som fil. Skapa en ny filmdealer | Bygga en docka av bilder eller film |
| 2 Docka | Se dockan i ett rörelseprov, sätta tre bockar (ansikte, ögon, händer) och trycka *Godkänn dealern*. Då görs resten av dockans rörelser klara | Prova fler miner och jämföra med den förra dockan |
| 3 Rörelser | Se kartan över allt dealern gör i en runda, med ett kort för varje ruta. Välja *Förval*, *Variant* eller *Välj bort* för ett klipp, skriva ett direktiv (hur dealern ska göra) ladda upp en tagning (en inspelad film) och kapa den till klipp | Beställa ett klipp som saknas |
| 4 Grå studio | Välja dealer, bakgrund, bord, sko och slask, se resultatet direkt och spela en hel provhand | Välja en egen docka som är godkänd i steg 2. I dag är dockan den som följer med produkten |
| 5 Lägg ut | Välja bolag och trycka en gång. Scout får ett spel som öppnas direkt. Andra bolag får dealern, bakgrunden och bordet bland sina val | Lägga ut en filmad dealer. Det nekas tills klippens täckning prövas |

### Bakom studion

```mermaid
flowchart LR
  games["games<br/>eget repo"] -- "en färdig docka, som fil" --> studion["Studion"]
  studion -- "jobb, genom kön" --> worker["Dealerworkern<br/>hos Render"]
  worker <--> privat["Privat fillager"]
  studion -- "Lägg ut" --> kopia["Den frysta kopian"]
  publikt["Publikt fillager"] -- "filerna som kopian pekar på" --> kopia
  kopia --> spel["Det utlagda spelet"]
```

- **Kön** är en lista i databasen över tunga jobb. Studion lägger jobben där, och **dealerworkern** gör dem ett i taget: tar emot och prövar en docka, gör dockans rörelser klara, läser en uppladdad tagning, gör en ren kopia av en bild och raderar en persons filer. Jobben som köper bilder och yta finns men är avstängda.
- **Det privata fillagret** har det som ingen spelare ska se: personers filer, original och tagningar. Dealerworkern läser och sparar där.
- **Det publika fillagret** har det som spelaren ändå ser: dockan som följer med produkten, hennes rörelser, rum, bord och den bild av en utlagd dealer som visas i lobbyn.
- **Lägg ut nekar** om något i det som ställdes in ligger i det privata lagret. Det hade aldrig nått spelaren, och en fryst kopia går inte att rätta.
- **Databasen** ligger hos Neon och har konton, bolag, pengar, rundor, spel och innehållets rader. Varje fil i lagren har en rad där.
- **En egen docka** kommer i dag in som en färdig fil i steg 1. Dockans rigg (skelettet) och rörelsepaketet kommer ur repot games men ägs här, se avsnitt 5.

### När någon spelar det utlagda spelet

```mermaid
flowchart LR
  bord["Spelbordet<br/>i spelarens webbläsare"] -- "ett tryck" --> webb["Webben<br/>hos Vercel"]
  webb -- "signerat" --> server["Spelservern<br/>hos Render"]
  server -- "pengar och rundor" --> db["Databasen<br/>hos Neon"]
  server -- "nytt läge" --> kanal["Realtidskanalen<br/>hos Vercel"]
  kanal -- "samma runda för alla vid bordet" --> bord
  kopia["Den frysta kopian<br/>och dess filer"] --> bord
  server -. "planerat" .-> sprites["Sprites 2<br/>planerat"]
  classDef planerat stroke-dasharray: 6 4
  class sprites planerat
```

- **Webben** har sidorna för spelare, spelbolag och Scouts chef. Den tar emot spelarens tryck och skickar dem vidare.
- **Spelservern** delar korten, kör bordets klocka och är den enda som ändrar ett saldo.
- **Realtidskanalen** är bordets öppna lina: en anslutning som står öppen, så att servern kan skicka nytt till webbläsaren utan att den frågar. Linan går bara åt ett håll. Webbläsaren kan inte skicka något på den.
- **Spelbordet** ritar kort, summor och knappar, och visar dealern ur den frysta kopian.
- **Sprites 2** ska bli dealerns personlighet, se avsnitt 3.

### Gränser som aldrig bryts

- **Pengar:** bara spelservern ändrar ett saldo, och bara genom plånboken (`grund/planbok`). Enda undantaget är startkrediten till en ny spelare.
- **Utfall:** servern avgör. En film, en rörelse eller en bild som saknas eller kommer sent ändrar aldrig utfall eller saldo och håller aldrig upp en runda.
- **Det dolda:** skon (korten som ännu inte är dragna) och dealerns dolda kort lämnar aldrig spelservern.
- **Bolagen:** ett bolag når aldrig ett annat bolags data.
- **Det utlagda:** det som är utlagt och fryst ändras aldrig i efterhand. En ändring blir en ny version.
- **Vägen in:** spelservern tar bara emot det som webben eller realtidskanalen har signerat.
- **Repot är publikt:** inga hemligheter, personnamn, dockor eller medier ligger i Git.

## 2. En runda blackjack, steg för steg

Det här avsnittet handlar bara om det utlagda spelet.

```mermaid
flowchart TD
  a["1 Spelaren trycker"] --> b["2 Webben signerar"]
  b --> c["3 Spelservern avgör och sparar"]
  c --> d["4 Realtidskanalen sänder<br/>läget och planen"]
  d --> e["5 Bordet ritas<br/>efter serverns klocka"]
  d --> f["6 Händelserna blir moment"]
  f --> g["7 Ett klipp för varje moment,<br/>ur den frysta kopian"]
  g --> h["8 Tidslinjen: dealern spelar klippen"]
```

1. **Spelaren trycker,** till exempel på en mark, *Ta kort* eller *Stanna*. Varje tryck får ett eget nummer. Kommer inget svar skickas samma tryck igen med samma nummer, så att en insats aldrig läggs två gånger.
2. **Webben signerar.** Den sätter en stämpel på trycket som bara den och spelservern kan göra. Spelservern tar inte emot något utan stämpeln, och prövar sedan själv att spelaren är inloggad och får sitta vid bordet.
3. **Spelservern avgör och sparar.** Den drar korten ur skon, räknar vad som hände och sparar allt i databasen i ett enda steg: antingen sparas allt eller inget. Sedan gör den två saker att skicka ut:
   - **Läget:** det en spelare får se. Insatserna, korten som ligger, vems tur det är och spelarens eget saldo.
   - **Planen:** det som just hände, i den ordning dealern ska visa det, med en starttid och en sluttid på serverns klocka. Till exempel: ett kort till plats 3, ett kort till dealern, turen går till plats 5.
4. **Realtidskanalen sänder** läget och planen till alla som sitter vid bordet. Alla får samma runda och samma plan. Det egna saldot går bara till spelaren själv.
5. **Bordet ritas efter serverns klocka.** Ett kort syns när planen säger att det ska synas, turen öppnar på sin tid och utfallet visas när planen är slut. Det gäller vad dealern än gör, och också när ingen dealer visas alls.
6. **Händelserna blir moment.** Ett moment är en sak dealern ska göra: gå till skon, dra ett kort, ge det till plats 3, ta handen hem, peka på den vars tur det är. Ett kort är upp till tre moment. Koden står i `spel/blackjack/klient/moment.ts`.
7. **Ett klipp väljs för varje moment,** ur listan i den frysta kopian. Ett klipp kan täcka flera moment i följd, till exempel en hel giv. Koden står i `visning/klippvaljare` och `spel/blackjack/klient/valj-rorelse.ts`.
8. **Tidslinjen** säger när varje klipp börjar och hur fort det spelas, så att varje kort ligger senast när dess summa ska synas. Dealern får hela listan och spelar den. För en docka är klippen rörelser, för en filmad dealer filmklipp.

Steg 5 och steg 6 till 8 är skilda från varandra. Bordets kort, summor och knappar vet inte om att dealern finns, och ingenting i dealerns bild kan skickas tillbaka till servern.

I dag visar dealern givarna, vägarna emellan, pekningen och insamlingen av korten. När det dolda kortet vänds, när dealern tittar på det och när en hand delas byts kortet på sin tid utan hennes hand. Klipp för marker spelas inte än.

### Vem som bestämmer vad

| Vad | Vem bestämmer |
|---|---|
| Vilka kort som dras, utfallet och saldot | Spelservern |
| När ett kort, en tur och ett utfall får synas | Spelservern, med planens tider |
| Vilket klipp som visar det | Webbläsaren, ur den frysta kopian |
| Vilka klipp som finns att välja bland | Studion, när spelet läggs ut |

### Klockan går alltid

Ingenting kan pausa en runda i det utlagda spelet: inte ett klipp, inte ett svar från Sprites och inte en spelare som väntar. Allt som tiden driver är en klockhändelse hos spelservern, och den kommer när tiden är inne.

| Vad | Tid i dag | När tiden tar slut |
|---|---|---|
| Insatserna | 20 sekunder från den första insatsen | Fönstret stängs och rundan börjar med de insatser som ligger. Utan någon insats börjar ingen runda, och då väntar ingen |
| Dealerns del, alltså planen | En fast tid före korten och en fast tid för varje kort, i dag 4,7 och 2,5 sekunder | Bordet går vidare. Servern frågar aldrig om klippen hann spelas |
| Spelarens val | 15 sekunder från planens slut | Servern stannar på handen åt spelaren |
| Frågan om försäkring | 15 sekunder | Den som inte har svarat har sagt nej |
| Den som håller på att lämna bordet | Ingen | Handen stannar direkt när turen kommer till den |
| Utfallet | Planens slut | Pengarna bokförs och utfallet visas |

Tiderna kopieras till det utlagda spelet när det läggs ut, så att en pågående runda aldrig byter tid. Ett tryck som kommer efter tiden får ett nej.

Två saker heter paus men stannar ingen runda. En spelare som tar en egen paus från spelandet kan bara stanna på sin hand. Ett bolag som pausar sitt spel stänger bordet för nya rundor. I båda fallen spelas en runda som redan pågår klart och betalas.

### Alla vid bordet ser samma klipp

Valet av klipp är ren räkning: samma uppgifter in ger samma svar ut, i varje webbläsare.

- **Slumpen är inte slumpad på stället.** När ett moment har flera varianter att välja bland räknas ett tal fram ur det utlagda spelets version, rundans id, sändningens nummer (varje plan från servern har ett löpnummer) och momentets nummer i planen. Alla vid bordet har samma fyra värden.
- **Aldrig ur klockan,** och aldrig ur vilka filer som har hunnit hämtas. Då hade två skärmar sett olika klipp. Aldrig heller ur ett kort, ett belopp, ett saldo eller ett namn.
- **Valet görs alltid för hela planen från början.** Den som kommer sent får samma klipp som de andra. En docka ställs på rätt bild i rörelsen, och en filmad dealer börjar på nästa hela klipp.
- **En variant** väljs oftare eller mer sällan efter vad som sattes i studion (*Ofta*, *Ibland*, *Sällan*), och samma variant kommer aldrig två gånger i rad.

Det som ändå kan skilja mellan två skärmar är hur mycket som visas: en fil som inte kom fram, en spelare som har bett om mindre rörelse, eller en flik som var dold. Korten, summorna och utfallet är alltid desamma.

### När dealern inte har något att göra: vilan

Koden i `vilosignal.ts` säger när dealern vilar och varför: mellan rundorna, medan marker läggs, medan en spelare väljer, när rundan är klar, och när inget har hänt på 30 sekunder.

- **Dockan** spelar då en vila, ett varv i taget. Mellan rundorna får vilan variera, med en slump som räknas ur insatsfönstrets id och serverns klocka i luckor om tio sekunder, så att den också är lika för alla. Medan någon satsar eller väljer står hon i sin vanliga vila, så att inget drar blicken från bordet.
- **En filmad dealer** har ingen vila som rör sig än. Hon står på sista bilden i det klipp som senast spelades.

### När tiden inte räcker eller ett klipp saknas: trappan

Bordet väntar aldrig. Dealern tar i stället ett steg ner i en trappa:

1. **Klippet spelas:** förvalet eller en variant av det.
2. **Ont om tid:** klippen spelas fortare, högst en och en halv gång så fort.
3. **Räcker inte det** utgår något: först det längsta som en runda går att spela utan, sedan det längsta kortet.
4. **Kortet kastas.** Ett kort utan klipp glider från skon till sin plats på 0,6 sekunder, medan dockan står still. Så blir det också när filen till ett klipp inte kom fram.
5. **Kortet läggs direkt** på sin tid, när inte heller kastet hinner.

En filmad dealer har inget kast. Saknas klippet, eller hinner det inte, läggs kortet på sin tid utan hennes hand.

Dockan väntar högst 1,5 sekunder på filer som är på väg, och ingen dealer väntar förbi planens första kort. Går dealerns bild inte att visa alls ritas bordet utan dealer, och spelet går som vanligt.

### Var kön av klipp finns i dag

**Kön ligger i spelarens webbläsare, inte på servern.** Spelservern vet ingenting om klipp: `granser.json` förbjuder den att läsa koden för både innehållet och visningen.

- **Det som ligger i kön** är klippen för den plan som servern senast skickade, i ordning, med starttid och fart för vart och ett och vilket kort det lägger. Det räcker fram till att nästa spelare ska välja, eller till rundans slut.
- **Kön räknas om för varje ny plan.** Vad som kommer efter spelarens val vet ingen förrän valet är gjort.
- **Dockan** får hela listan och spelar den. **Den filmade dealern** har dessutom en kö för själva filmerna, i `visning/scen3d/filmspelare.ts`: en uppspelare visar medan en annan laddar nästa klipp, och bytet sker i skarven.
- **Filerna hämtas i förväg,** fyra åt gången, med planens egna först.

Det som inte finns än:

- Ingen kö på servern, och ingen kö som sträcker sig över flera planer.
- Ingen utanför webbläsaren kan se kön eller lägga något i den.
- Ingen uppgift går tillbaka om vad en skärm faktiskt hann visa.
- Inga klipp där dealern talar.

## 3. Sprites 2: dealerns personlighet

**Det mesta i det här avsnittet är planerat och inte byggt.** Det som finns i mappen `tjanster/sprites` är kontraktet (bordsbilden, samtalet och glömskan) och en tjänst som svarar själv med lokala repliker på svenska och engelska, utan AI-modell, och som minns en spelare i 30 dagar på sin disk. Platserna för tal, mun och klipp är tomma. Spelservern kan skicka bordsbilden och föra spelarens begäran om att bli glömd vidare, genom en kö i databasen som tål en omstart. Båda är avstängda tills tjänsten är utrullad och `SPRITES_ADRESS` är satt. I dag finns ingen chatt vid bordet och inget tal.

Sprites 2 är en maskin hos Fly.io med egen disk. Den ska bli dealerns personlighet. Den ersätter tjänsten OpenClaw från det gamla repot, som var ett lager ovanpå automatiken: den skrev chattsvar och önskade tysta vilo- och reaktionsklipp, men valde aldrig givklipp och rörde aldrig utfall eller saldo.

```mermaid
flowchart LR
  server["Spelservern<br/>avgör"] --> auto["Automatiken<br/>i webbläsaren visar"]
  server -. "det dörren visar, och spelarens fråga" .-> sprites["Sprites 2<br/>planerat"]
  sprites -. "svar och önskad stämning" .-> server
  sprites -. "färdiga filer: ljud, mun, talklipp" .-> auto
  sprites -.-> ai["AI-modell<br/>skriver svaret"]
  sprites -.-> rost["ElevenLabs<br/>gör rösten"]
  sprites -.-> mun["RunPod<br/>ritar munnen"]
  classDef planerat stroke-dasharray: 6 4
  class sprites,ai,rost,mun planerat
```

### Tre roller

1. **Spelservern avgör** kort, utfall och pengar.
2. **Automatiken i webbläsaren** visar det som hände, med klipp ur den frysta kopian. Det är avsnitt 2.
3. **Sprites är personligheten ovanpå.** Den svarar i chatten, talar, och kan önska en stämning.

En söm för önskan finns redan i koden, men inget är kopplat till den:

- `spel/blackjack/kontrakt/onskan.ts` har fyra stämningar: lugn, glad, lekfull och allvarlig.
- `valj-rorelse.ts` tar en önskan som ett frivilligt värde. En variant som i studions steg 3 är märkt *Får styras* och har den önskade stämningen väljs då fyra gånger så ofta.
- Ingen väg in finns. Studion säger om märket att det inte går att använda än.
- För att alla vid bordet ska se samma klipp måste önskan nå varje webbläsare tillsammans med planen. Den måste alltså gå genom spelservern, och kontraktet ändras först.

### Hur ser Sprites vilka klipp som spelas och står på tur?

Förslaget: Sprites räknar fram samma plan som webbläsarna. Klippvalet är ren kod, och slumpen räknas ur värden som alla har. Ingen ny kö behövs.

För att det ska stämma behöver Sprites samma uppgifter som en webbläsare:

| Sprites behöver | Finns i dag |
|---|---|
| Planen från servern: händelserna, start- och sluttiden, det utlagda spelets version, sändningens nummer och insatsfönstrets id | Ja, men den skickas bara till dem som sitter vid bordet. En väg till Sprites ska byggas |
| Bordet så som det syns: rundans id, korten som har visats, spelarnas visningsnamn, saldon och insatser, och en kort historik | Ja. Sprites får ett eget urval, `Bordsbild` i [kontraktet](tjanster/sprites/kontrakt.ts), som spelservern skickar när `SPRITES_ADRESS` är satt. Det är avstängt i dag |
| Klipplistan i den frysta kopian | Ja, men bara webben läser den i dag. Spelservern får inte läsa innehållet, så listan behöver en egen väg |
| Samma kod som webbläsarna kör | Koden finns, men Sprites får inte läsa den. `granser.json` nekar `tjanster/sprites` att läsa `spel`, `visning`, `innehall` och `grund`. Ska förslaget byggas måste det lösas först |
| Samma önskan, när en sådan gäller | Nej, se ovan |

Två saker i koden att känna till:

- **En del av räkningen saknar dörr.** Klippvalet och tidslinjen går att läsa utifrån. Men de sista stegen ligger i filer som bara bordets klient når: vilka rörelser som inte väljs än, hur filmklippen blir rader, och valet av vila. De behöver öppnas för Sprites, annars räknar den en annan plan än webbläsarna.
- **Sprites ser planen, inte skärmen.** Den vet vilka klipp som valdes, när de ska börja, när planen är slut och när dealern vilar. Den vet inte om en viss skärm fick ett kast i stället för klippet. Den vet inte heller vad som kommer efter spelarens val, förrän servern har skickat nästa plan.

### När får dealern tala?

I vilan: medan bordet väntar på en spelares val, och mellan rundorna. Ett svar får ett talfönster: en tid räknad från frågan, högst 30 sekunder, då det senast får börja sägas. En ny runda kastar inte svaret. Kommer ett kort under tiden viker talet, aldrig kortet.

Det stämmer med hur koden redan gör med allt annat i bilden: korten läggs av klockan på serverns tider, och en ny plan ersätter dockans vila direkt. Den filmade dealern har ingen rörlig vila i dag, så för henne blir talklippen den första.

### Hur kommer munnen in i klippet, och ska Sprites äga en egen klippbank?

En ritad mun (läppsynk, som görs hos RunPod) passar bara de filmrutor den gjordes för. Den går alltså inte att lägga på vilket klipp som helst. Därför föreslås att Sprites äger en egen liten bank av **talklipp** för varje dealer, på sin egen disk: dealern i vila, vänd mot spelaren, gjorda för att tala över.

Ett svar kommer i delar, och ingen del väntar på nästa:

1. Texten skickas direkt.
2. Texten blir ljud hos ElevenLabs.
3. Munnen ritas för ett av talklippen, och webbläsaren spelar talklippet med munnen och ljudet.

En del som kommer för sent hoppas över. Det som redan har kommit står kvar.

- **Samma svar görs bara en gång.** Röstcachen (det sparade ljudet) har texten och rösten som nyckel. Muncachen har talklippet och ljudet.
- **Givklippen och den frysta kopian äger Sprites inte.** Den läser bara listan.
- **Dockan i 3D behöver ingen ritad mun.** Hennes mun ska räknas ur ljudet i webbläsaren. Dockans ansikte har redan former för munnen, men räkningen ur ljud är inte byggd.

Så här är mappen tänkt, med en undermapp för varje sak som Sprites äger. Det kan ändras medan den byggs:

| Undermapp | Äger |
|---|---|
| `chatt` | AI-modellen som skriver dealerns svar |
| `tal` | Rösten och röstcachen |
| `mun` | Munnen och muncachen |
| `klipp` | Talklippen |
| `minne` | Det dealern minns |

### Gränser för Sprites

- **Bara spelservern frågar Sprites.** Webbläsaren får hämta färdiga filer, aldrig fråga.
- **Sprites ser aldrig skon, det dolda kortet eller ett kort som inte har visats.** Den ser spelarnas saldon men kan aldrig ändra dem.
- **Ett svar, ett ljud, en mun eller ett klipp som saknas eller är sent** ändrar aldrig utfall eller saldo och håller aldrig upp en runda. Då är dealern tyst, och rundan går vidare.
- **Det som är utlagt och fryst ändras aldrig.** Talet är ett lager ovanpå.
- **Filerna på disken ligger aldrig i Git.**
- **Allt som kostar väntar på ägarens ja:** maskinen, AI-modellen, rösten och munnen.

Ordningen att bygga: mappen och grundstrukturen, fasta svar och en chattruta vid bordet, AI-modellen, rösten, munnen och sist talklippen.

## 4. Klippens väg

Ett klipp görs i förväg, aldrig medan någon spelar. Det utlagda spelet väljer bara bland klippen i den frysta kopian.

### Dockan: från underlag till spelat klipp

```mermaid
flowchart LR
  a["1 Rörelsepaketet<br/>ur games"] --> b["2 Listan tas in<br/>med ett kvitto"]
  b --> c["3 Rörelserna bakas<br/>för dockan"]
  c --> d["4 Val i studion<br/>förval, variant, välj bort"]
  d --> e["5 Lägg ut<br/>den frysta kopian"]
  e --> f["6 Spelas<br/>klippväljaren väljer"]
```

1. **Underlaget** är ett paket med rörelser som görs i repot games.
2. **Listan över paketets klipp** tas in i det här repot, med ett kvitto som säger vilken version det var. Själva filerna ligger i fillagret, aldrig i Git.
3. **Rörelserna bakas:** de räknas om för just den dockan, så att spelarens telefon slipper räkna. För en egen docka gör dealerworkern det, när dockan har godkänts i steg 2.
4. **I studions steg 3** väljs vad som är förval, vad som är variant och vad som är bortvalt.
5. **Lägg ut** gör den frysta kopian, med raderna som säger vilken fil som gör vad.
6. **I det utlagda spelet** väljer klippväljaren bland dem, se avsnitt 2.

Dockans rörelser granskas inte en och en. Det är dockan som godkänns, i steg 2, och det sker före den stora bakningen.

### Filmad dealer: vägen är inte hel än

```mermaid
flowchart LR
  a["1 En tagning filmas<br/>och laddas upp"] --> b["2 Tagningen läses<br/>mått, bilder, snitt"]
  b -.-> c["3 Kapas till klipp<br/>planerat"]
  c -.-> d["4 Godkänn eller<br/>Underkänn"]
  d -.-> e["5 Lägg ut<br/>planerat för film"]
  e -.-> f["6 Spelas"]
  classDef planerat stroke-dasharray: 6 4
  class c,e planerat
```

- **Tanken** är att ett kort per plats filmas och att de andra korten till samma plats räknas fram ur det. Dealerns egna kort filmas alla.
- **Byggt:** att ladda upp en tagning och få den läst, att flytta strecken där filmen ska delas, att kapa tagningen till klipp, att godkänna eller underkänna ett filmklipp i steg 3, och att prova egna filmklipp direkt från datorn i steg 4.
- **Byggt i det utlagda spelets kod:** en filmad dealer spelas med samma plan och samma tider som dockan.
- **Inte byggt:** att lägga ut en filmad dealer.

### Efterarbetet: vad som är inne

Med *räkningen* menas den rena koden under `innehall/`. Med *jobbet* menas att dealerworkern kan göra det på riktigt.

| Steg | Räkningen | Jobbet | I studion |
|---|---|---|---|
| Baka dockans rörelser | Inne | Inne, `baka-rorelser` | Inne, steg 2 |
| Läsa en tagning | Inne | Inne, `las-tagning` | Inne, steg 3 |
| Kapa tagningen till klipp | Inne | Inne, `kapa-tagning` | Inne, steg 3 |
| Flytta landningen, och filmens eget kort | Inne | Saknas | Saknas |
| Fler kort ur en filmad giv | Inne | Saknas | Saknas |
| Mjuk skarv mellan två klipp | Inne | Saknas | Saknas |
| Räkna fram en rörelse som saknas åt dockan | Inne | Saknas | Saknas, knappen *Beställ* finns inte |

### Bra att veta

- **Hand 3 och 4,** som bara kommer efter flera delningar, har egna rörelser för korten. Själva delningen gör dealern bara i studion, och bara av den senaste handen: för de andra saknas rörelsen än. Vid spelbordet byter kortet plats utan dealerns hand vid varje delning, också den till hand 2 (se avsnitt 2).
- **Var filerna ligger.** Original, tagningar och det dealerworkern bakar ligger i det privata lagret. Det spelaren hämtar ligger i det publika. Dit kommer den medföljande dockans rörelser när startinnehållet laddas upp, och det görs för hand.
- **Tal ovanpå film** hör till Sprites, se avsnitt 3. Inget av det är byggt.

## 5. Mappar och repon

### Mapparna i scoutgaming

Ett repo är en samling kod med sin historia. Det här repot har en mapp för varje sak, och `granser.json` säger vem som får läsa vem.

| Mapp | Äger | Körs |
|---|---|---|
| `ytor/webb` | Sidorna för spelare, spelbolag och Scouts chef. Skickar spelarens tryck vidare | Hos Vercel, av varje merge till `main` |
| `ytor/studio` | Studion, steg 1 till 5 | Hos Vercel som ett eget projekt, av varje merge till `main` |
| `tjanster/spelserver` | Tar emot tryck, kör bordens klocka och är den enda som ändrar ett saldo | Hos Render, rullas ut för hand |
| `tjanster/realtidskanal` | Bordets öppna lina mellan webbläsaren och spelservern | Hos Vercel, tillsammans med webben |
| `tjanster/dealerworker` | Studions tunga jobb, och raderingen av en persons filer | Hos Render, rullas ut för hand |
| `tjanster/sprites` | Kontraktet och en tjänst med lokala repliker och minne. Resten är planerat, se avsnitt 3 | *Planerat:* hos Fly.io |
| `spel/blackjack` | Reglerna, orden som server och klient delar, bordet på servern och bordets klient | I spelservern och i webbläsaren |
| `innehall/` | Personer, dockor, rigg, rörelser, rörelsescheman, filmklipp, bord, bakgrunder och scener | I studion och i dealerworkern |
| `visning/` | Klippväljaren, 3D-bilden och utseendet | I webbläsaren |
| `visning/salong`, `visning/uppslag` | 3D-rummet bakom sidorna: bordet, en platshållare till dealer, korten och roulettehjulet. Och ramen som en sida ställer sin text i | I webbläsaren |
| `visning/ovningsspel` | Övningsspelen på startsidan, se nedan. **Inte** den riktiga motorn | I webbläsaren |
| `grund/` | Konton, bolag, plånbok, spelbord, publicering, slump, filer, jobb, signaturen (`ingress`) och databasen | Där de behövs |
| `prov/` | Prov som rör flera mappar | I CI, den automatiska kontrollen av varje ändring |
| `verktyg/` | Kontrollerna, och det som en utrullning startar | I CI och för hand |
| `nystart/` | Planerna och kvittona för ombygget | Körs inte. Raderas när ombygget är klart |

En merge är när en ändring går in i huvudgrenen `main`.

### Övningsspelen och det riktiga spelet

På startsidan går det att prova fyra spel utan konto. De är en liten egen motor som aldrig blandas med den riktiga:

| | Övningsspelen | Det utlagda spelet |
|---|---|---|
| Koden | `visning/ovningsspel` | `spel/blackjack` |
| Spel | Blackjack, roulette, baccarat och trekortspoker | Blackjack |
| Vem avgör | Webbläsaren | Spelservern |
| Pengar | Låtsasmarker som försvinner när sidan laddas om | Saldot i plånboken |
| Vem får läsa koden | Bara `ytor/webb` | Spelservern, och klienten det som är tänkt för den |

`granser.json` fäller den som försöker läsa den ena från den andra. Båda kan ritas av samma 3D-rum, för rummet vet inga regler: den som spelar säger vilket kort som ska ligga var.

### Tre repon

```mermaid
flowchart LR
  games["games<br/>docka, byggkedja och rörelsepaket"] -- "tas in med ett kvitto" --> sg["scoutgaming<br/>produkten"]
  casino["casino<br/>labb för utseende och film"] -- "förlaga" --> sg
```

- **scoutgaming** är produkten: webben, studion, spelet, pengarna och driften. Allt som körs byggs här.
- **games** är där dockans rigg och rörelsepaketet gjordes. Båda ägs av scoutgaming sedan versionen `scoutgaming-2`, och riggens kod ändras här. Ett nytt rörelsepaket kan fortfarande komma därifrån: det tas in med ett kommando, och ett kvitto i repot säger vilken version. Byggkedjan i Python, som gör en persons docka, är en låst kopia ur games.
- **casino** är ett labb för utseende, 3D och film. Kod skrivs om här med casino som förlaga, och rummen och bordens filtar kommer därifrån.
- **Inget anrop och inget paket går mellan repona.** Det som ändras i games eller casino når därför inte produkten förrän det tas in på nytt.
- **Planerat:** att games och casino får en tagg, ett namn på en viss version, som scoutgaming läser.
