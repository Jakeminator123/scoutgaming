# Dom: ögonen är Jakobs

**Slutsats.** Produkten vinner. Det är det enda trädet där mapparna bär Jakobs egna ord: en mapp per roll, fem numrerade studiosteg och ett spel per mapp. Det kan ändå inte byggas som det står. Driften har bättre lösningar för studion och ska fylla skalet. Gränserna har den bästa kontrollen men räknar rörelser på fel ställe och lägger nytt innehåll i Git.

Prövat mot scoutgaming `84e9bc44f` (koden är densamma som på `09a3002b`), casino `27cce132d` och games `ef1210e` med 34 rader i `git status`. Inga prov eller byggen är körda. Poängen är **Bedömning**.

## 1. Poäng

Skalan är 1 till 5. För Jakobs lins väger de två första raderna tyngst.

| | Produkten | Driften | Gränserna |
|---|---|---|---|
| Tydlighet | **4** Roller, steg och slag heter det Jakob säger. Avdrag: `innehall/visning` och `innehall/startpaket` är inte innehållsslag, och `grund/` har elva undermappar. | **3** `paket/` blandar plånbok, 3D, färger, jobbkö och inloggning. "Enheter", "verkstad" och "kanal" är drivarens ord, inte Jakobs. | **3** En docka bor i `innehall/dockor`, `lager/innehall`, `visning/docka`, `appar/studio/steg/docka` och `tjanster/dealerworker`. Tre mappar betyder "bord". |
| Följer besluten | **4** Rollval, fem steg, fyra lika filer per slag och neutrala id. Saknar fast plats för person och samtycke. | **4** Enda trädet med `innehall/personer` och med nivåerna som synliga filer. Schemats plats har inget rum för en andra rörelsestandard. | **3** Nytt bord och ny rörelse läggs in med fil i Git och ett kommando, trots att utvecklaren ska styra det i studion. |
| Flyttbarhet | **4** Flyttar bordets filer hela, får proven gröna och delar sedan. Rätt rader är utpekade. | **4** Samma delning, och hittar fler filer som måste skrivas om än de fyra i förutsättning 20. | **3** Flyttar saldot till en egen rad i samma steg som pengakoden byter språk och plats. |
| Kontrollerbara gränser | **4** Tio regler med maskin bakom varje. Formkontrollen `form.ts` vaktar just det Jakob bett om. | **3** Bra databasroller, men `innehall` läser spelets tider medan spelets klient läser `innehall`. Den ringen fångar ingen regel. | **4** En regelfil och en ren typprofil som är provade i liten skala. Ett datablad att hålla rätt och cirka 20 paketfiler. |
| Drift | **3** Fyra Next-appar, varav chefens har två sidor. Ligger spelservern nere kan ingen logga in. | **4** Tydlig följd när en enhet stannar. Eget Vercel-projekt för studion bygger på en kaka över två projekt som inte är provad. | **3** Ingen plats för riggen med riktig PostgreSQL, för den neutrala fixturen eller för bakningen. |
| Studion | **3** Bäst steg för steg, men samtycket saknar mapp och steg 3 bygger på en editor som inte gör det som påstås. | **4** Person, lätt variant, bakning, ankarkontroll och radering har plats. Dealerstolen saknas. | **2** Räknar ut poser i spelarens webbläsare. Det är uppmätt för långsamt. |
| **Summa** | **22** | **22** | **18** |

Produkten och driften får samma summa. Tydligheten avgör, eftersom namn är det Jakob ska leva med. Driftens styrkor går att flytta in i produktens träd; det omvända kräver att driften döps om helt.

## 2. Det största felet i varje förslag

**Produkten: samtycke och person har ingen ägare.**
- Trädet har nio mappar i `innehall/`, ingen för personer. Texten lägger samtycket i en tabell `innehall.underlag`, men regel 5 kräver att SQL står i en `lagring.ts`, och ingen sådan fil finns för underlaget.
- `datamodell.md` har tre tabeller för detta: `persons`, `person_consents` och `person_inputs`. De saknar plats i trädet. Full radering per person är ett beslut (förutsättning 19), så det är inte en detalj.
- Näst största felet: "Gör klippet i rörelseeditorn". Editorn kan inte göra klipp, se avsnitt 5.

**Driften: `paket/` är en diversehylla.**
- Tolv mappar vars enda gemensamma drag är "delad kod som inte är ett spel och inte ett innehållsslag" (förslagets egen rad 90). Dagens `packages/` växte på samma villkor.
- `enheter/webb` har både `app/` och `ytor/` för samma skärmar. Den som söker chefens sida måste välja mellan två mappar.
- `innehall/rorelsescheman/kontroll.ts` läser `spel/blackjack/bord/tider.ts` (steg 3 i "En ny rörelse"), medan regel 3 låter `spel/*/klient` läsa `innehall`. De två huvudmapparna beror då på varandra.

**Gränserna: rörelsen räknas ut i spelarens webbläsare.**
- `visning/docka` "räknar ut poser ur rörelsespåren", och avsnitt 4 säger att spåren "räknas om till personens mått vid uppspelning". Trädet har ingen plats för bakning; workern har bara `ko/`, `lattvariant/` och `python/`.
- `studio-kontrakt.md` 2.3 mätte 15,7 ms per bildruta för en persondocka på en stationär dator, av 16,7 ms som finns. En telefon är långsammare.
- Den lätta dockan saknar dessutom uppgifterna som räkningen behöver: `casino/studion/entre/verktyg/dealer.mjs:162` tömmer dem. Casinos egen spelvy mjukar mellan färdiga rutor (`studion/entre/scen.mjs:176-184`).
- Startposterna i Git är ett andra problem. De ger två sanningar, Git och databasen, och en post per rörelse med källa skulle skriva personnamn i ett publikt repo.

## 3. Luktar något kvarleva eller diversehylla?

| Mapp | Förslag | Dom |
|---|---|---|
| `paket/` | driften | Diversehylla. Tas inte med som begrepp. |
| `kontrakt/` i roten | gränserna | Riskabel. Belopp, slump, bordsportar, behörighet och jobb i samma mapp blir nästa `packages/shared`. Lägg varje kontrakt hos sin ägare. |
| `verktyg/` | alla | Den mapp som växte mest i dag: 31 498 rader med hookar och flöden (`ts-kedja-ci.md`, avsnitt 5). Sätt ett tak: bara filer som CI eller en utrullning startar. |
| `innehall/startpaket` | produkten | Hör inte hemma bland slagen. Startinnehållet ska ligga hos sitt slag. |
| `grund/` | produkten | Godkänd om varje undermapp äger en tabell eller en yttre tjänst. Annars blir den nästa `paket/`. |
| `LAS-MIG.md` i `spel/` | driften | Bra. Mallen för nästa spel ligger där nästa spel ska ligga. Ingen tom roulettemapp. |

## 4. Ta med

**Ur produkten**
- Mappskalet, de fem numrerade stegen, ordlistan, och regeln att samma namn gäller mapp, tabell och Blob-prefix.
- Formkontrollen: ett spel eller ett innehållsslag som saknar en del gör CI rött.
- Spelet och studion visar samma 3D-kod, och klienten väljer rörelsen, så att dealern aldrig kan stoppa ett utfall.
- Ordningen i studion: steg 4 och 5 först, med grunddockan.

**Ur driften**
- `innehall/personer` med samtycke, `dockor/latt.ts`, `rigg/baka.ts` och bakning när ett schema ändras.
- En databasroll per del som körs, och regeln att containern bara får det den når genom sina importer.
- Två fillager: ett privat för underlag och ett publikt för det spelaren ändå ser.
- Nya tjänster bredvid de gamla. `frysning.md` säger samma sak.
- `prov/` i roten med fixtur, PostgreSQL och en spelad hand.

**Ur gränserna**
- `granser.json` som facit: en rad per modul med tillåtna importer och ägda tabeller.
- Den rena typprofilen för spelkärnan, så att kompilatorn stoppar nät och klocka.
- `Aktor` som krav för bolagets data, och ett prov som loggar in som varje databasroll och kräver nej.
- `handlingar.ts` i spelet: listan över vad en dealer måste kunna.
- `visning/` som egen mapp i roten, med stolen i 3D-scenen.

**Ur underlagen**
- Fältet *krävs* per handling. Nivå 1 räcker inte för en hel runda: att vända det dolda kortet, dealerns kort 3 till 7 och insamlingen ligger i nivå 2 (`studio-kontrakt.md` 1.5).
- Skons bevis sparas som `json`, inte `jsonb`, annars blir äkta bevis ogiltiga (`datamodell.md` 1.4).
- Noll körda prov får inte vara grönt (`ts-kedja-ci.md`, avsnitt 4). De fyra proven som kräver att visningen stoppar pengar vänds (`skyddsnat.md` 2.1).

**Ur Jakobs senaste svar.** Rörelsestandarden är nivåerna, utan personnamn, och fler standarder kan komma. Inget träd har en plats för standard nummer två. Lägg nivåerna under `rorelsescheman/blackjack/standard-1/`. Minst nio av de 215 id:na i `games/spel/blackjack/rorelseschema.json` innehåller ett personnamn, till exempel `fler-<personnamn>-vila-1`, och ska döpas om vid intaget. Filen `rorelser/kallor.json` anger också "filmad-dealer-1" som typ och ska inte till det publika repot.

## 5. Påståenden som inte håller

| Påstående | Var | Vad koden säger |
|---|---|---|
| Rörelser görs i eller exporteras från casinos rörelseeditor | Förutsättning 19, produkten avsnitt 3 och 4, gränserna avsnitt 4 | Editorn lägger färdiga klipp efter varandra (`casino/dockan/rorelseeditor/README.md:3`). Det enda den sparar är namn, överlapp och en lista med klipp (`editor/app/api/serier/route.ts:10-14`). Driften och `studio-kontrakt.md` har rätt. |
| Dockstudion ändrar aldrig rörelser, alltså behövs bara ordning och intag | Driften, invändning 1 | README säger så (`casino/dockan/README.md:7`), men `dockan/editor/rorelse.ts:96-104` har justeringar av hand, armbåge och blick ovanpå rörelsen. Studion bör få dem också. |
| `settle (rad 365)` i raden om plånboken | Driften, avsnitt 6 | `postgres-wallet.mjs` har 144 rader. `settle` ligger i `coordinator.mjs:365`. Avräkningen skrivs alltså från spelets koordinator genom plånboken. |
| Sju databasprovfiler saknar `test()` | `skyddsnat.md`, avsnitt 4 | `test/operators/partner-team-postgres.mjs:247` har ett `test()`, som hoppas över utan inställning. Det gäller sex filer. Slutsatsen håller. |

Det här prövade jag och det höll: koordinatorns filmberoende (`coordinator.mjs:11-13`), återrullningen vid visningsfel (`:147-157`), blackjackdelarna i lagringen (`postgres-store.mjs:197, 239-251, 319`), revisionskedjans gemensamma lås (`:166`), de två globala låsen (`repository.mjs:88-89`), försökstaket i minnet (`async-player-auth.mjs:67, 79`), saldoskrivning i fem filer, elva importer från `packages/presentation` i `shared-room-access.mjs` och att repot är publikt.

## 6. Motsägelser som ledaren måste avgöra

| # | Fråga | Vem säger vad | Mitt förslag |
|---|---|---|---|
| 1 | Får Scouts spelare spela hos andra bolag? | Driften ja, `datamodell.md` nej med databasspärr, gränserna sparar båda bolagen, produkten frågar | Nej. Ett ja kräver att bord och avräkning bär två bolag. Jakob bör få frågan. |
| 2 | Vem loggar in spelaren? | Produkten och gränserna: spelservern. Driften och `datamodell.md`: webben | Webben. Spelservern läser bara sessionen och behöver aldrig se lösenord. |
| 3 | Databasens scheman | Produkten och gränserna: ett per mapp. `datamodell.md`: fem med engelska namn, där `play` blandar plånbok och bord | Ett schema per ägande mapp. De 44 tabellerna går att dela: konton 5, bolag 3, planbok 5, spelbord 9, publicering 3, innehåll 15, jobb 3, databas 1. |
| 4 | Var schemafilerna ligger | Gränserna: en `schema.sql` per modul. `datamodell.md`: en numrerad serie | En serie. Fördelade filer saknar ordning mellan sig. |
| 5 | Saldot | Gränserna: egen rad skild från spelaren. `datamodell.md`: saldot i `players`, inloggningen i `accounts` | Datamodellen. Då flyttas skyddet i `008-shared-wallet.sql` i sak. |
| 6 | Konfiguration eller scen | Produkten: konfiguration. Driften, `datamodell.md` och `studio-kontrakt.md`: scen | Scen överallt i kod och tabeller. Ordlistan säger: scen är Jakobs konfiguration av dealer, bord och bakgrund. |
| 7 | Utkorg och revisionskedja | Alla träd behåller utkorgen; `datamodell.md` tar bort den och gör en kedja per bord | Datamodellen, men som eget steg efter att de flyttade proven är gröna. |
| 8 | Databasroller | `datamodell.md`: webben skriver också studion. Driften och gränserna skiljer dem åt | Skilj dem åt. `frysning.md`, som räknar med en gemensam `_app`, rättas. |
| 9 | PostgreSQL i CI | `skyddsnat.md` 16, `ts-kedja-ci.md` 18 | 18, samma som produktionen enligt repots dokument. |
| 10 | Grenvakten | `ts-kedja-ci.md`: regeln direkt i flödet. `frysning.md`: skript och personlista flyttas | Direkt i flödet. Då faller inget när filer raderas. |

## 7. Sammanvägt träd

```text
scoutgaming/
├─ ytor/                     Det man ser. Två Next-appar.
│  ├─ webb/app/              logga-in (rollval), (spelare), spelbolag, chef: en mapp per roll, allt för rollen inuti
│  └─ studio/app/            1-input, 2-docka, 3-rorelser, 4-gra-studio, 5-lagg-ut, bibliotek
├─ spel/                     Bara speltyper. LAS-MIG.md är mallen; roulette får sin mapp när det byggs.
│  └─ blackjack/
│     ├─ karna/              regler, runda, sko, skobevis; ren kod
│     ├─ spelbord/           koordinator, fasta tider, skoavslut
│     ├─ klient/             det spelaren ser och trycker på
│     ├─ kontrakt/           kommandon, händelser, gränser, handlingar (vad en dealer måste kunna)
│     └─ prov/
├─ innehall/                 Åtta slag. Alla har format.ts, kontroll.ts, lagring.ts och start/ vid behov.
│  ├─ personer/              samtycke, underlag, full radering
│  ├─ dockor/                tung källa och lätt variant (latt.ts)
│  ├─ rigg/                  leder, mimik, handprofiler, figurmodell, baka.ts
│  ├─ rorelser/              spår och ankare, med ursprung och rättighet
│  ├─ rorelsescheman/        blackjack/standard-1/niva-1 till niva-4, fältet krävs
│  ├─ bord/                  mått, filt, yta, sko, låda, dealerstol
│  ├─ bakgrunder/            rum med ljus, horisont, källa, licens
│  └─ scener/                dealer + bord + bakgrund + schema, låsta versioner
├─ visning/                  scen3d/ och utseende/; samma bild i studion och spelet
├─ grund/                    Varje mapp äger en tabell eller en yttre tjänst, annars får den inte finnas.
│  ├─ konton/ bolag/ planbok/ spelbord/ publicering/ jobb/
│  ├─ databas/               schema (en numrerad serie), roller, anslutning
│  └─ slump/ filer/ ingress/
├─ tjanster/
│  ├─ spelserver/            enda processen som ändrar pengar
│  ├─ realtidskanal/         bordets socket
│  └─ dealerworker/          jobb och bakning i TypeScript, python/ för mätning och rigg
├─ prov/                     neutral fixtur, riktig PostgreSQL, två motorer, en hand i webbläsaren
├─ verktyg/                  granser.ts, form.ts, utrullning; bara det CI eller en utrullning startar
├─ granser.json              tillåtna importer och ägda tabeller, en rad per modul
└─ README.md, AGENTS.md, CLAUDE.md, package.json, package-lock.json, vercel.json, .github/
```

- **Riktning:** `ytor` och `tjanster` → `spel` → `visning` → `innehall` → `grund`. `innehall` läser aldrig `spel`; kontrollen av ett schema får spelets handlingar och tider som argument.
- **Två Next-appar i stället för fyra (Bedömning).** Rollerna syns lika tydligt som mappar, inloggningen sätter kakan på ett ställe och bygget blir hälften. Priset är att ett fel i chefens vy kan stoppa en utrullning för spelarna. Studion stannar i samma Vercel-projekt, som i dag, där `/studio` redan går till en egen tjänst (`vercel.json`).
- **Första provet:** en docka från games, lätt och bakad, på en riktig enkel telefon. Faller det ändras `visning/`, klienten och workern, men inte mapparna.
