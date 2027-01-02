# Målbild för den nya scoutgaming

**Ägaren behöver bara läsa avsnitt 1, 2, 3, 5, 6, 8 och 14.** Resten är för den som bygger.

Skriven 29 december 2026. Dagens kod är läst på commit `09a3002b` och casino på `27cce132d`. **Games tas ur den första frysta kopian (`ef1210e`), som ägaren bestämde samma kväll.** *Ändrat 29 december sen natt: koden läses ur en ny fryst kopia på `4819a13`, och `material/` ur kopian på `ef1210e` (se protokollets Beslut).* Han arbetar vidare i games, och det som kommit efter kopian (`c639131` och senare) tas in som egna uppdrag när han säger till. Skillnaden står i [games-delta.md](malbild/games-delta.md). Radnummer i games gäller `c639131`, den version som lästes sist; där något bara finns i den står det utskrivet. Fyra saker är körda eller mätta: dagens skyddsprov på den gamla koden ([facit](facit/LAS-MIG.md)), en 3D-docka i en strypt webbläsare ([telefonprov](malbild/telefonprov.md)), räknetiden per bildruta för en tung docka ([studio-kontrakt](malbild/studio-kontrakt.md), avsnitt 2.3) och paketens dörrar i ett litet exempel ([ts-kedja-ci](malbild/ts-kedja-ci.md), avsnitt 2). Allt annat bygger på läsning. Fyra underlag har kommit till efter den första texten och är införda här: [scenytan](malbild/scenytan.md), [studio-och-kort](malbild/studio-och-kort.md), [klippmetoden](malbild/klippmetoden.md) och [scen-och-bolag](malbild/scen-och-bolag.md). Sökvägar utan annat repo gäller scoutgaming. `BJ/` betyder `services/game/games/blackjack/` och `ROOM/` betyder `services/game/shared-room/`. Radnumren gäller den gamla koden, som efter etapp 3 läses med `git show 09a3002b:<sökväg>`. **Bedömning** är ett eget omdöme och **skattning** ett tal som inte är mätt.

## 1. Slutsats

- **Det här byggs:** en blackjackplattform där spelaren möter en dealer i webbläsaren, i 3D eller som filmklipp (se tillägget sist i avsnitt 8), spelbolaget väljer dealer, bakgrund och bord och publicerar egna spel, chefen ser ekonomin och utvecklaren bygger dealrar och scener i en studio.
- **Trädet i en mening:** det man ser ligger i `ytor/`, det som kör utan sida i `tjanster/`, varje speltyp i `spel/`, varje slags innehåll i `innehall/`, 3D-koden i `visning/`, konton, pengar och databas i `grund/`, och proven och kontrollerna i `prov/` och `verktyg/`.
- **Det här bärs över:** spelreglerna, skon, slumpen, plånboken, det delade bordet, inloggningen och bolagsgränserna, tillsammans med sina prov. Den gamla filmkedjan, tal, AI-dealer, paketkedjan och solobordet raderas.
- **Störst risk:** ingen har mätt en 3D-dealer på en riktig telefon. Provet på en dator med strypt processor höll ([telefonprov.md](malbild/telefonprov.md)), men grafikkortet ströps inte, och där ligger risken kvar. En enkel telefon skattas till mellan 9 och 27 bilder per sekund med skugga, och behöver därför läget utan skugga. Faller telefonen ändras visningen och dockans format, men inte mapparna.
- **Inte med i första versionen:** bordsmusik, valutabyte, bolagens eget tema, API-nycklar, startlänkar och demolänkar, AI-gjorda bakgrunder mot betalning, roulette och previewmiljön. Spelarens val av bakgrund och bord är med igen (avsnitt 5). Att ett bolag skapar en egen dealer kommer senare, inte i etapp 5 (avsnitt 5).
- **Ägaren sa ja 29 december** till trädet i avsnitt 2 och de tio reglerna i avsnitt 4. Ett ja betyder också att etapp 3 tar bort all gammal kod från `main`: 2 764 filer, varav 500 bärs över till den nya strukturen i etapp 4 till 6. Allt finns kvar i historiken på `09a3002b` och i säkerhetskopian. Kostnader och raderingar i molnet får egna frågor när det är dags (avsnitt 11).

## 2. Trädet

Åtta rotmappar räcker, och varje sak har en enda plats. Trädet visar målet. En mapp skapas först när dess första riktiga fil finns.

```text
scoutgaming/
├─ ytor/                       Det man ser. Två Next-appar på Vercel.
│  ├─ webb/                    Spelarens, bolagets och chefens sidor
│  │  ├─ app/                  logga-in med rollval, (spelare) med entré, lobby och bord, spelbolag, chef
│  │  ├─ spelklienter.ts       En rad per speltyp
│  │  └─ miljo.ts              Inställningarna; appen vägrar starta om en saknas
│  └─ studio/                  Utvecklarens app, med två avdelningar
│     ├─ app/
│     │  ├─ (skapa-dealer)/    1-input och 2-docka
│     │  └─ (studion)/         3-rorelser, 4-gra-studio, 5-lagg-ut och bibliotek
│     └─ miljo.ts
├─ tjanster/                   Det som kör utan sida
│  ├─ spelserver/              Enda processen som ändrar saldo och avräkning
│  │  ├─ kanal/                Tar emot kommandon och skickar bordets läge
│  │  ├─ spellista.ts          En rad per speltyp
│  │  └─ start.ts              Start, hälsa, version och avstängning; Dockerfile ligger bredvid
│  ├─ realtidskanal/           Bordets öppna anslutning mellan webbläsaren och spelservern
│  ├─ dealerworker/            Gör dockor och bakar rörelser
│  │  ├─ jobb/                 Hämtar jobb, gör lätta dockor och bakar; TypeScript
│  │  └─ python/               Mätning och rigg; enda platsen för Python
│  ├─ sprites/                 Dealerns ord, röst, mun och egna klipp på en egen maskin; föreslår, avgör aldrig
│  └─ DRIFT.md                 Alla id:n i molnet, från etapp 8
├─ spel/                       Bara speltyper
│  ├─ LAS-MIG.md               Mallen för nästa speltyp
│  └─ blackjack/
│     ├─ kontrakt/             Orden som server och klient delar; ren kod
│     │  ├─ kommandon.ts  lage.ts  handelser.ts
│     │  ├─ granser.ts  tider.ts
│     │  └─ handlingar.ts      Vad en dealer måste kunna
│     ├─ karna/                regler.ts, runda.ts, sko.ts, skobevis.ts; ren kod
│     ├─ spelbord/             koordinator.ts, avrakning.ts, skoavslut.ts; når databasen bara genom portar
│     ├─ klient/               Spelbord.tsx, anslutning.ts, valj-rorelse.ts; ett eget npm-paket
│     └─ prov/
├─ innehall/                   Nio slag. Alla har format.ts, kontroll.ts, lagring.ts, prov/ och start/ vid behov.
│  ├─ personer/                Samtycke, underlag och full radering
│  ├─ dockor/                  Tung källa och två lätta varianter
│  │  └─ latt.ts               Gör den lätta dockan
│  ├─ rigg/                    leder.json, mimik.json, handprofiler.json
│  │  ├─ figur/                Figurmodellen från games
│  │  └─ baka.ts               Räknar om ett spår; dockan skickas in som fil och mått
│  ├─ rorelser/                Spår i bordets koordinater, med ursprung och rättighet
│  │  └─ harled.ts             Räknar fram kort 2 till 7 ur kort 1, med båda vägarna hem
│  ├─ rorelsescheman/
│  │  └─ blackjack/
│  │     └─ standard-1/        En fil per nivå: handlingar, ankare och fältet kravs
│  ├─ bord/
│  │  └─ matt.ts               Bordets mått; dessutom val av filt, yta, sko, låda och stol
│  ├─ bakgrunder/              Bild, ljus, horisont, källa och licens
│  ├─ filmklipp/               Filmklipp och kortspår, med släppruta, ursprung och rättighet
│  └─ scener/                  Dealer, bord, bakgrund och rörelseschema i låsta versioner
├─ visning/                    Används av både studion och spelet
│  ├─ klippvaljare/            Vilket klipp dealern spelar, och reservtrappan när det saknas; ren kod
│  ├─ scen3d/                  Kamera, ljus, uppspelning, kort och marker i three.js
│  └─ utseende/                Casinos färger, typsnitt och knappar
├─ grund/                      Varje mapp äger tabeller eller en yttre tjänst
│  ├─ konton/                  Inloggning, sessioner och försökstak
│  ├─ bolag/                   Bolag, medlemmar, behörighet och journal
│  ├─ planbok/                 Spelare, saldo, reservationer, avräkning och rapport
│  ├─ spelbord/                Bordets lagring, kvitton, klocka och revisionskedja; gäller alla speltyper
│  ├─ publicering/             Tilldelade scener, spel och spelversioner
│  ├─ jobb/                    Jobbkö och köp
│  ├─ slump/                   kalla.ts drar slumpen, kvitto.ts är ren
│  ├─ filer/                   Blob: ett privat och ett publikt lager
│  ├─ ingress/                 Signerad trafik mellan Vercel och Render
│  └─ databas/                 schema/ (en numrerad serie), roller/ och installera.ts
├─ prov/                       Prov som rör flera mappar
│  ├─ fixtur/                  Neutrala bolag, spelare, scener och spel
│  ├─ databas/                 Startar en riktig PostgreSQL 18 för proven
│  └─ hand/                    En hel hand genom kanalen
├─ verktyg/                    Bara det som CI eller en utrullning startar: granser, form, prov, utrullning
├─ granser.json                Vem som får läsa vem, och vem som äger varje tabell
├─ AGENTS.md  CLAUDE.md  README.md
├─ package.json  package-lock.json  vercel.json
└─ .github/workflows/          CI och Foreign branch guard
```

- Roten har dessutom de inställningsfiler som verktygen kräver på den platsen (avsnitt 9).
- Varje mapp på andra nivån är ett eget npm-paket med en `package.json`, som säger vilka filer andra får nå, och en kort `LAS-MIG.md`. Paketen heter efter sökvägen, till exempel `@scout/grund-planbok` (Bedömning). `spel/<speltyp>/klient` är ett eget paket, så att three och React aldrig följer med in i spelservern.
- `start/` är uppgifterna om det innehåll som läses in en gång i en tom databas. Filerna laddas upp till Blob från en dator och ligger aldrig i Git. I Blob har de samma mappnamn som innehållsslaget, till exempel `dockor/`.
- Utvecklarens app har två avdelningar med var sin meny: *Skapa dealer* (steg 1 och 2) och *Studion* (steg 3 till 5). De är två mappar i samma app, och adresserna ändras inte. Appen går att dela i två projekt senare.
- `bibliotek` i studion visar allt som är sparat: dockor, bord, bakgrunder, rörelser och scener. Roulette får sin mapp den dag det byggs, och `spel/LAS-MIG.md` visar formen.

## 3. Ordlista

Ett ord betyder samma sak i mappar, kod, databas och på skärmen. Tabellnamnen är engelska, eftersom de behålls som i [datamodellen](malbild/datamodell.md).

| Ord | Betyder | Tabell |
|---|---|---|
| **scen** | Ett färdigt paket: dealer, bord och bakgrund, med namn och bild, i en låst version. Allt annat är förval, också rörelseschemat. Bolaget väljer dealer, bakgrund och bord var för sig ur sina tilldelade scener, och scenen är förvalet. Det är scenen som ägaren kallar konfiguration. | `scenes`, `scene_versions` |
| **speltyp** | Blackjack, och senare till exempel roulette. En mapp i `spel/`. | kolumnen `kind` |
| **spel** | Det ett bolag har lagt ut i sin lobby. Ägaren kallar det också rum. | `games` |
| **spelbord** | Det delade bordet på servern, där spelare sitter och satsar. Ordet *bord* ensamt betyder möbeln: mått, filt och yta. | `tables`; möbeln är `table_designs` |
| **spelversion** | Det spelaren möter, fryst: en exakt scenversion, bolagets val av bakgrund och bord, språk, gränser och tider. En ny version gäller från nästa runda. Ändras scenen får varje spel som använder den en ny spelversion av sig självt och följer med vid nästa runda, utan att någon trycker en gång till. | `game_versions` |
| **docka** | Dealerns 3D-modell. Den tunga källan finns i studion och de lätta varianterna går till spelaren. | `dealers`, `dealer_versions` |
| **rigg** | Skelettet, ansiktsformerna och handprofilerna som alla dockor delar. | `rigs` |
| **rörelse** | Ett spår som visar hur händer, huvud och kort rör sig, i bordets koordinater. Det gäller alla dockor. | `motions`, `motion_versions` |
| **ankare** | En bestämd kroppsställning där en rörelse får börja eller sluta, till exempel vila. Två rörelser som möts i samma ankare passar ihop. | kolumnerna `start_anchor`, `end_anchor` |
| **bakning** | Ett jobb som räknar om en rörelse till färdiga ledvridningar för en viss docka. Då slipper spelarens telefon räkna. | `motion_bakes` |
| **rörelseschema** | Listan över vilka rörelser en dealer har i en viss speltyp. | `motion_schedules`, `motion_schedule_items` |
| **nivå** | Rörelsestandardens indelning, i dag 1 till 4. Den ordnar arbetet i studion. Fältet `kravs` avgör om dealern kan användas i ett spel. Nivå 1 till 3 i games är grunden; fler nivåer och klipp är öppet och ägarens att se över (avsnitt 8). | kolumnen `level` |
| **handling** | En sak speltypen ber dealern göra, till exempel "ge kort". Målet står i egna fält: plats, hand, kort och riktning. | kolumnen `action` |
| **stadium** | Skedet i rundan som en handling hör till, till exempel VILA, GIV eller AVSLUT. Stadiet är en egenskap hos handlingen och har ingen egen kolumn. | – |
| **klippkort** | En sak dealern gör, mellan två ankare, i ett stadium. I klippkortet ligger ett förval och noll eller flera varianter. *Kort* ensamt betyder spelkort. | – |
| **kartan** | Ytan i studions steg 3 som visar alla klippkort, stadium för stadium. Hål syns alltid. Den är samma för docka och film. | – |
| **beställning** | Ett eller flera jobb som gör klipp åt en dealer, med metod, kvalitet och ett högsta pris som godkänns före start. | `jobs`, `purchases` |
| **bolag** | Ett spelbolag. Scout är ett bolag bland de andra. | `operators` |
| **spelare** | En person med saldo. Spelaren tillhör exakt ett bolag. Scouts spelare får spela hos alla bolag, och ett annat bolags spelare spelar bara hos sitt eget. | `players` |
| **konto** | Det man loggar in med: Scout, bolag eller spelare. | `accounts` |
| **yta** och **tjänst** | En yta är sidor för en viss roll: spelare, bolag, chef eller utvecklare. En tjänst är ett program som kör utan sida. | – |
| **fixtur** och **facit** | Fixturen är de påhittade bolag, spelare och scener som proven använder. Facit är den gamla kodens sparade svar, som den nya koden jämförs med. | – |

Fyra ord till finns bara i avsnitten för den som bygger. En *port* är det smala gränssnitt som speltypen når databasen genom. *Utkorgen* är tabellerna där bordets händelser väntar på att skickas. *Revisionskedjan* är bordets journal, där varje rad låser raden före. *Ingressen* är den signerade vägen från Vercel till spelservern.

## 4. Gränser

Tio regler håller isär delarna. En maskin fäller brotten, så att ingen granskare behöver minnas reglerna. Det enda undantaget är personnamn i regel 10.

| Nr | Regel | Varför | Så fälls ett brott |
|---|---|---|---|
| 1 | Läsriktningen är `ytor` och `tjanster` → `spel` → `visning` → `innehall` → `grund`, utan cirklar. `innehall` läser aldrig `spel`, och `grund/planbok` läser aldrig `grund/spelbord`. | En ändring påverkar bara det som ligger ovanför. I dag hämtar plånboken sina fel från bordet, som i sin tur hämtar plånboken (`BJ/table/postgres-wallet.mjs:2`, `BJ/table/postgres-store.mjs:5`). | `verktyg/granser.ts` läser alla importer och jämför med `granser.json`. |
| 2 | Man når en annan mapp bara genom dess dörr, alltså det som dess `package.json` släpper ut. | Insidan går att ändra utan att andra går sönder. | Node och typkontrollen nekar andra filer när paketet importeras vid namn, provat i liten skala ([ts-kedja-ci](malbild/ts-kedja-ci.md)). `verktyg/granser.ts` fäller varje relativ import som lämnar paketet. |
| 3 | `spel/*/karna` och `spel/*/kontrakt` är ren kod utan nät, klocka, databas, miljövariabler eller egen slump. | Samma frö ska alltid ge samma runda. | En egen typprofil utan typer för Node och webbläsare stoppar nät, filer och databas. `Date` och `Math` hör till språket och går igenom den, så `granser.ts` stoppar klockan och `Math.random`. Bara `createHash` och `structuredClone` släpps in. |
| 4 | Varje tabell har en ägande mapp, och bara ägaren skriver i den. En annan mapp får läsa den om `granser.json` säger det. SQL finns bara i `grund/`, `innehall/*/lagring.ts` och `prov/`. | Två delar ändrar inte samma rad på olika sätt. | Tabellnamn skrivs alltid ut med schema (`play.tables`) och sätts aldrig ihop i koden, som i dag (`BJ/table/postgres-store.mjs:99`). Kontrollen jämför dem med `granser.json`. Undantag: `prov/` och databasfunktionerna i avsnitt 7: fem som kör med ägarens rätt, och den som skapar det första Scout-kontot. |
| 5 | Bara spelservern ändrar saldo och avräkning, och bara med kod ur `grund/planbok`. Enda undantaget är startkrediten till en ny spelare (avsnitt 7). | I dag ändras saldot i fem filer (underlaget finns i historiken). | Databasen nekar alla andra roller. Ett prov loggar in som varje roll och kräver nej. |
| 6 | Varje rutt, och varje kommando i spelserverns kanal, är antingen `skyddad()` eller `oppen()`. Båda ligger i `grund/konton`. Bolagets data kräver en prövad aktör. | Ett glömt skydd ska synas direkt. | `verktyg/form.ts` fäller en rutt utan något av de två orden. Den fäller också `'use server'`, som annars ger en öppen adress som ingen ser. Ett prov per läsväg visar att fel bolag får nej. |
| 7 | Webbläsaren får aldrig med `karna`, `spelbord`, `lagring`, plånbok eller databas. Figurmodellen med alla sina hjälpfiler (`innehall/rigg/figur`) och bakningen (`innehall/rigg/baka.ts`) når aldrig spelarens webb eller bordets klient. Ett dolt kort lämnar aldrig servern. | Skon och det dolda kortet är hemliga tills de visas. | Importkontrollen följer allt som en klientfil drar in. För figurmodellen och bakningen följs all kod i `ytor/webb` och `spel/*/klient`, också den som bara servern kör. Ett prov läser det som skickas till spelaren. |
| 8 | Visningen kan aldrig stoppa ett utfall. Spelservern läser varken `visning` eller `innehall`. | I dag rullar ett filmfel tillbaka hela rundan (`BJ/table/coordinator.mjs:147-157`). | Importkontrollen, och ett prov där rörelsevalet kastar fel medan saldo, journal och kvitto blir desamma. |
| 9 | Alla speltyper har samma delar, och det har alla innehållsslag också. Syskon läser inte varandra, om inte `granser.json` säger det. | Nästa dealer eller speltyp görs på samma sätt som den förra. | `verktyg/form.ts` fäller en mapp som saknar en del. Under bygget står de delar som väntar i `granser.json`. Listan måste stämma åt båda håll och vara tom efter etapp 6. |
| 10 | Innehåll är data. Inga dockor, spår, medier eller personnamn i Git. Python finns bara i `tjanster/dealerworker/python`. | Repot är publikt, och ansikten ska gå att radera helt. | Ett prov nekar filtyper och stora filer. Det nekar också all JSON i `innehall/` utom en kort lista, eftersom ett spår är JSON på bara cirka 0,1 MB. Namn kan ingen maskin fälla utan en namnlista, och den får inte ligga i Git; där behövs granskaren. |

- **Inne i `innehall/`** läser ett slag bara dem som står före det i ordningen: 1 `bord`, `bakgrunder` och `personer`; 2 `rorelser`; 3 `rigg`; 4 `dockor` och `rorelsescheman`; 5 `filmklipp`; 6 `scener`. `rorelser/format.ts` äger spårets form, som i dag hämtas ur figurmodellen (`games: rorelser/spar.ts:1`). `rigg/baka.ts` läser aldrig `dockor`, utan får dockans fil och mått som argument, som i dag (`games: produktion/dealerglb.ts:18`).
- **Inne i `grund/`** (Bedömning) får alla läsa `databas`. `bolag` och `planbok` läser `konton`, `publicering` läser `bolag`, och `spelbord` läser `planbok`, `publicering` och `slump`. `slump`, `filer`, `ingress` och `jobb` läser inga andra.
- **Så möts speltyp, innehåll och publicering:** appen i `ytor/` hämtar gränser, tider och handlingar ur speltypens kontrakt, låter `innehall/scener/kontroll.ts` pröva scenen mot dem och lämnar svaret till `grund/publicering`. Allt sker i en transaktion. Därför behöver varken `innehall` eller `grund` läsa `spel`.
- **En sanning.** Raderna i `granser.json` gäller undermappar, till exempel `spel/blackjack/karna`. Paketens beroenden i `package.json` jämförs med dem. `granser.ts` räknar också ut allt som spelservern når och jämför med vad dess Dockerfile kopierar in.

## 5. Var produkten bor

Varje del av produkten har en mapp som bär den. Logiken ligger i `grund/`, `spel/` och `innehall/`, och sidorna i `ytor/` visar den.

| Del | Sidan eller programmet | Logiken bakom | Läget i dag |
|---|---|---|---|
| Rollvalet | `ytor/webb/app/logga-in` | `grund/konton` | Finns inte; alla Scout-konton hamnar på `/admin` (`apps/admin/lib/studio-login-client.mjs:46`). Ett Scout-konto väljer Chef eller Utvecklare efter inloggningen, bolagets konto kommer till bolagets yta och spelaren till lobbyn. |
| Chefens översikt | `ytor/webb/app/chef` | `grund/planbok` (rapport), `grund/bolag`, `grund/publicering` | Byggs ny ur avräkningen. För en vald period visas insats, utbetalning, resultat, rundor och aktiva spelare, per bolag och valuta. Siffrorna räknas på det bolag som äger spelet, och det syns hur stor del som kommer från Scouts spelare. Valutor läggs aldrig ihop. Chefen ser också bolagens spel och kan öppna, pausa och ta bort dem, men inte ändra dem. Chefens lista över tilldelade scener visar och tar bort; den är inget eget steg på vägen till ett spel. Listan har *Lägg till* tills studions steg 5 finns (etapp 6): utan knappen kan inget nytt bolag publicera i etapp 5. |
| Utvecklarens app: Skapa dealer och Studion | `ytor/studio/app/1-input` till `5-lagg-ut` | `innehall/*`, `grund/jobb`, `grund/publicering` | Byggs ny ur games och casinos grå studio, som två avdelningar i samma app: *Skapa dealer* (steg 1 och 2) och *Studion* (steg 3 till 5). I steg 5 trycker utvecklaren *Lägg ut* en gång. Hos Scout öppnas ett spel direkt, och hos andra bolag hamnar scenen i deras lista. |
| Bolagets yta | `ytor/webb/app/spelbolag` | `grund/bolag`, `grund/publicering`, `grund/planbok` (rapport) | Bolaget väljer dealer, bakgrund och bord var för sig, med bild, och trycker *Publicera*. Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras. Valen räknas ur de scener som bolaget har tilldelats. Namn, språk och gräns är ifyllda. Kortet visar märket *3D* eller *Film*. Bolagets valuta visas inte som val så länge allt är demokrediter. Bolaget ser sina spel, sin rapport och sitt team. Rollen `admin` publicerar, pausar och sköter teamet, och `member` läser (Bedömning). |
| Entré och lobby | `ytor/webb/app/(spelare)` | `grund/publicering` (lobbyns lista) | Den gemensamma adressen är Scouts lobby. Den visar alla aktiva bolags öppna spel, och den som registrerar sig där blir Scouts spelare och får spela hos alla bolag (ägarens beslut). Varje bolag har också en egen lobbyadress. Den som registrerar sig där blir bolagets spelare och ser och spelar bara bolagets spel. Vem som helst får titta, men den som ska spela loggar in. Dagens tre steg, bolag, rum och dealer (`apps/admin/client/lobby/components/header.tsx:22`), blir två i Scouts lobby, bolag och spelbord, och ett på bolagets egen adress (Bedömning). |
| Spelbordets klient | `spel/blackjack/klient`, visad av `ytor/webb` | `spel/blackjack/kontrakt`, `visning/klippvaljare`, `visning/scen3d` | Anslutning och kommandon flyttas. Vyn skrivs om med casinos utseende. |
| Spelservern | `tjanster/spelserver` | `spel/blackjack/{karna,spelbord}`, `grund/spelbord` | Dagens startfil är en knut på 1 313 rader (`services/game/server.mjs`). |
| Plånbok och avräkning | – | `grund/planbok` | Flyttas nästan som den är (`BJ/table/postgres-wallet.mjs`). |
| Bolag och behörighet | – | `grund/bolag`, `grund/konton` | Policyn finns (`packages/studio-access/server/partner-access-policy.mjs`). |
| Publicering | Studions steg 5 och bolagets yta | `grund/publicering` | Frysta paket ersätts av rader i databasen. Båda ytorna publicerar med samma funktion. Utvecklarens vy har rätten att tilldela scener, och tilldelningen följer av *Lägg ut*. Chefens vy behåller rätten `scen.tilldela`, för *Lägg till* (till etapp 6) och för återkallandet. |
| Realtidskanalen | `tjanster/realtidskanal` | `grund/ingress` | Ligger i dag tillsammans med talet (`apps/speech/service.mjs`, `vercel.json:74`). |
| Dealerworkern | `tjanster/dealerworker` | `grund/jobb`, `innehall/{dockor,rigg}` | Byggs ny i etapp 6. |

- **Så går ett kommando (Bedömning, som i dag):** kommandot går som ett vanligt anrop genom webben till spelservern (`packages/navigation/server/platform-routing.mjs:36`), och bordets nya läge kommer genom realtidskanalen.
- **När något står still:** står spelservern still går det fortfarande att logga in, läsa ekonomin och arbeta i studion, eftersom webben själv loggar in kontona. Står dealerworkern still väntar bara nya dockor.
- **Scen, bolag och spel följer sex regler** (ledarens avgörande, [scen-och-bolag](malbild/scen-och-bolag.md); regel 3 och 5 fick ny lydelse efter ägarens svar 30 december). Tre av dem syns i tabellen ovan. De tre andra:
  - **En ändrad scen följer med av sig själv.** Alla spel som använder scenen får den vid nästa runda, och ingen trycker en gång till. När scenen läggs ut igen skriver samma transaktion en ny spelversion för varje spel som använder den: en kopia av spelets version med den nya scenversionen, där bolagets egna val (bakgrund, bord, namn, språk och gränser) följer med oförändrade. Det finns ett undantag (ledarens avgörande 30 december): kräver en ny film en annan form på bordet byts bolagets bord till scenens. Bolaget ser det på spelkortet, och valet sparas och kommer tillbaka när formen passar igen. Spelversionen är fortfarande fryst och pekar på en exakt scenversion, så det går alltid att se vilken scenversion en runda spelades med. Ett spel kan därför gå från 3D till film utan att bolaget har tryckt; bolaget ser märket på kortet. En återkallad scen stoppar bara nya val: publiceringen nekar en dealer, en bakgrund eller ett bord som bara finns i återkallade scener, men ett spel som redan använder dem fortsätter och kan få nya versioner.
  - **Spelaren byter bakgrund och bord i spelets meny,** bland det som finns i de scener som spelets bolag har tilldelats. Förvalet är det bolaget valde för spelet. Dealern är bordets och byts aldrig där. Valet sparas i webbläsaren, inte i profilen, så spelarens val behöver ingen ny kolumn. Finns det sparade valet inte hos bolaget visas bolagets val. Med filmdealer går bara bord i samma form att välja. Det byggs i 5.2 PR 6b, omkring 350 rader med prov (skattning), utan ny tabell.
  - **Inga versioner, id:n eller filnamn syns** för bolaget, chefen eller spelaren. Adressen bildas ur namnet, och ordet *version* står i listan över ord som inte får synas.
- **Senare, inte i etapp 5:** bolaget ska kunna skapa en egen dealer. *Skapa dealer* i Studion öppnas då för bolagets utvecklare. En egen dealer blir en scen som bara det bolaget är tilldelat, så de sex reglerna ändras inte.
- **Skons bevis lämnas ut av spelservern (Bedömning).** Webbens databasroll får inte läsa skon eller journalen, och den gränsen ska vara kvar ([datamodellen](malbild/datamodell.md), avsnitt 4).

## 6. Lägga till något nytt

En ny speltyp är kod, och det är också en ny handling, en ny bordsform och en ny rörelsestandard. Allt annat är data och görs i studion utan kodändring.

**En ny speltyp, till exempel roulette**
1. Skapa `spel/roulette/kontrakt/` först, så att server och klient kan byggas samtidigt.
2. Skapa `karna/`, `spelbord/`, `klient/` och `prov/` efter `spel/LAS-MIG.md`.
3. Skapa `innehall/rorelsescheman/roulette/standard-1/` och, om speltypen har ett annat bord, en ny bordsform i `innehall/bord/`.
4. Lägg en rad i `tjanster/spelserver/spellista.ts`, en i `ytor/webb/spelklienter.ts` och speltypens rader i `granser.json`.

**En ny dealer**
1. Steg 1, i *Skapa dealer*: lägg in personen, spara samtycket och ladda upp skanningen av huvudet, film eller bilder och annan media. Rader skapas i `persons`, `person_consents`, `person_inputs` och `assets`.
2. Steg 2: ett jobb bygger dockan. Tung docka och två lätta varianter läggs i Blob, och raden i `dealer_versions` väntar på granskning. Före godkännandet körs ett kort rörelseprov: dockan vilar, ger ett kort och går hem.
3. En namngiven person godkänner ansikte, händer och ögon. Den godkända raden i `dealer_versions` är det som lämnas över till *Studion*, och först då går dealern att välja i en scen. Ingen fil skapas i Git.
4. Rörelserna bakas i *Studion*, efter valet av klipp (ägarens ja 30 december). Bakningen körs som jobb från Studion, inte i games. Den har ett eget nummer, så en ny bakning ändrar inte dockan.

**En färdig docka, eller en filmdealer utan docka**
- **Ta emot en färdig docka:** Studion väntar inte på *Skapa dealer*. En docka som är byggd i games tas emot genom en egen dörr, som kontrollerar filen och säger vad som saknas. Det som lämnas är filen ur games steg 1, inte exporten ur games steg 2. De lätta varianterna görs innan raden skrivs.
- **Filmdealer utan docka:** namn, person och samtycke räcker. Klippen läggs in i *Studion*.
- En docka eller film av en person tas inte emot förrän samtycke och full radering finns. Den neutrala dockan får komma före.

**En ny rörelse**
1. Steg 3 i studion: ladda upp ett spår i games format, eller justera hand, armbåge och blick på en rörelse som finns. Det justerade sparas som en ny variant, och originalet ligger kvar.
2. Ange handling, mål (plats, hand och kort), nivå, ursprung och rättighet. Kontrollen kräver att spåret börjar och slutar i ett känt ankare. Rörelsen föreslår själv sitt klippkort på kartan. Handlingen måste finnas; en ny handling är kod i `spel/<speltyp>/kontrakt/handlingar.ts`, där också stadiet står.
3. Rörelsen bakas för varje docka och granskas. Ett schema går alltid att utöka med fler rörelser och klipp, och fler rörelser går alltid att baka. Det ger en ny version av schemat eller bakningen och en ny scenversion: *Lägg ut* gör det av sig självt, ingen ser versionerna, och spelen följer med vid nästa runda. Det som en utlagd scen redan pekar på ändras aldrig i efterhand (avsnitt 8, "Det låsta är fast").

**Ny scen, nytt bord, ny bakgrund och ny standard**
- **Scen och spel:** en scen är ett färdigt paket: dealer, bord och bakgrund, med namn och bild. I steg 4 är dealern redan vald. Välj bord och bakgrund och spara utkastet. Allt annat är förval: rörelseschemat visas inte som val förrän det finns två, och sko och slask ligger under *Fler val*. Ljuset följer bakgrunden. I steg 5 trycker utvecklaren *Lägg ut* en gång och väljer ett eller flera bolag, med Scout förvalt. Låsning och tilldelning sker av sig själva. Hos Scout öppnas ett spel direkt, och hos andra bolag hamnar scenen i deras lista. Där väljer bolaget dealer, bakgrund och bord var för sig, med scenen som förval, och trycker *Publicera*.
- **Bord:** ett nytt utseende på samma form laddas upp i biblioteket och blir en rad i `table_designs`. En ny form är nya mått i `innehall/bord/matt.ts`. Då måste rörelserna göras om, så den är ett eget uppdrag.
- **Bakgrund:** ladda upp bilden i biblioteket och ange ljus, horisont, källa och licens. Den blir en rad i `backgrounds`. Utan licens kan den sparas men inte publiceras.
- **Rörelsestandard:** skapa `innehall/rorelsescheman/blackjack/standard-2/`, och låt provet i `spel/blackjack/prov` visa att den täcker alla handlingar som krävs. Scener med standard-1 påverkas inte.

## 7. Databasen

Etapp 4 slutar med 47 tabeller i fem scheman, mot dagens 83 i tre. Antalet ändras under bygget:

| Etapp 4 | Tabeller | Vad som händer |
|---|---:|---|
| Steg 1 | 49 | Grundschemat: 46 som blir kvar och tre utkorgstabeller, som `grund/spelbord` äger |
| Steg 5 | 50 | `studio.upload_permits` kommer till |
| Steg 8 | 47 | Utkorgen tas bort |

Därtill finns en vy, `studio.scene_files`. Scenytans tabeller i avsnitt 8 kommer i etapp 5 och räknas inte här. `granser.json` ger varje tabell en ägare, och ett prov jämför listan med databasen. Kolumner, nycklar och spärrar står i [datamodell.md](malbild/datamodell.md). Tabellen här gäller i stället för datamodellens lista över roller.

| Grupp | Tabeller | Schema | Ägande mapp | Vem skriver | Vem mer läser |
|---|---:|---|---|---|---|
| Konton och sessioner | 5 | `identity` | `grund/konton` | webb | spelserver och studio: id, namn, roll, status och session, aldrig lösenord |
| Bolag, medlemmar, journal | 3 | `identity` | `grund/bolag` | webb; studion skriver journal genom samma funktion | spelserver: bolagets status; studio: namn och status |
| Spelare, plånbok, avräkning | 5 | `play` | `grund/planbok` | spelserver | webb: saldo, historik och rapport |
| Bord, rundor, skor, kvitton, kedja, paus | 9 | `play` | `grund/spelbord` | spelserver | webb: bara öppna kolumner om bordet, aldrig `state`, sko eller kedja |
| Tilldelning, spel, spelets adresser, spelversion | 4 | `publish` | `grund/publicering` | webb och studio genom samma funktion | spelserver |
| Filregister, uppladdningens tillstånd | 2 | `studio` | `grund/filer` | studio, dealerworker | webb: bara filer i låsta scener, genom vyn `studio.scene_files` |
| Studions innehåll | 15 | `studio` | `innehall/<slag>` | studio; dealerworker lägger till dockor och bakade rörelser | webb: scener med status och rättigheter, aldrig personer, samtycken eller underlag. spelserver: vilken dealer en fryst spelversion visar (fyra kolumner i scenversionen), och ingenting annat i schemat |
| Jobb, köp, köptak | 3 | `studio` | `grund/jobb` | studio köar, dealerworker uppdaterar | – |
| Schemats version | 1 | `ops` | `grund/databas` | migrator | alla |

**Rollerna** är `migrator`, `spelserver`, `webb`, `studio`, `dealerworker` och `lasning`. `migrator` äger schemat och används aldrig av en tjänst. `lasning` är för felsökning och ser bara schemats version, spel, avräkning och journal. Studion ser aldrig spelare eller saldon, och dealerworkern ser varken konton, pengar eller spel.

**Fem databasfunktioner** i `grund/databas` kör med ägarens rätt. De är de enda undantagen från rollerna, och ett prov har en lista över dem.

| Funktion | Kommer i | Körs av | Vad den gör |
|---|---|---|---|
| Skapa spelare | steg 3, `010` | webb | Ger alltid samma startkredit, så webben kan aldrig välja ett belopp. |
| Spelarens status | steg 3, `011` | webb | Spärrar, öppnar eller stänger en spelare. |
| Bordets rad | steg 6, `040` | ingen roll, bara en trigger på `publish.games` | Skapar bordet när spelet får sin första version. Webben får aldrig skriva i `play`, och spelservern får inte skapa ett bord. |
| Radera en person | etapp 6 | dealerworker | Pausar först alla spel som visar dockan (`paused_by` är då `erasure`) och tömmer namn och fri text när filerna är borta. Raderna ligger kvar, eftersom versionerna är fasta och spelhistoriken pekar på dem (datamodellens fråga 3). |
| Äldre spelversioner i bruk | etapp 6 | studio | Tar en lista av spel och säger vilka äldre spelversioner som ett bord eller en öppen runda fortfarande använder. Svaret är bara spel och version, så studion får aldrig läsa `play` (ledarens avgörande 30 december). |

En sjätte funktion skapar det första Scout-kontot. Bara installationen kör den, som `migrator`, så den behöver ingen lånad rätt. `installera.ts` anropar den en enda gång, och finns det redan ett konto ändrar den ingenting (ledarens avgörande 29 december, efter stommens granskning).

**Bordets adress** (`/<bolag>/<spel>/<namn>`) når aldrig spelservern. Bordssidan i `ytor/webb` slår upp spelet i `publish.game_addresses`, hämtar bordets id och ansluter med det. Spelservern behöver därför inte känna till adressens form, och den skickas inte heller in till `grund/ingress`, som flyttlistan säger om `platform-routing.mjs`.

**Ändringar mot datamodell.md**

| Ändring | Skäl |
|---|---|
| En roll per del som kör, i stället för en gemensam för webb och studio | Ett fel i studion når varken konton eller spelarnas pengar. |
| Ny tabell `motion_bakes` (namnet är Bedömning): docka, rörelse, handprofil, använd scenhöjd, fotstöd, profilrevision, kodversion och fil. `scene_versions` pekar på bakningens version. | Varje docka får egna bakade rörelser, och en publicerad scen byter aldrig bakning i efterhand. |
| Det en låst scenversion pekar på är fast, också raderna i dess rörelseschema och i dess bakning. Databasfil `003` (egen PR) nekar en ny rad i ett schema eller en bakning som en scenversion redan pekar på. Fler rörelser, klipp eller bakningar ger en ny version av schemat eller bakningen och en ny scenversion. | Luckan fanns: nya rader gick att lägga i ett schema eller en bakning som en låst scenversion pekar på. Att scheman växer är inte hindrat: *Lägg ut* gör den nya versionen av sig självt (avsnitt 8, "Det låsta är fast"). |
| `publish.game_versions` får två kolumner som får vara tomma, `background_id` och `table_design_id`, i databasfil `032` (etapp 4 steg 5 del D). Tomt betyder scenens egen. `scene_id` och `scene_version` står kvar och bär dealern, rörelseschemat och placeringen. Ingen ny tabell. I etapp 6 kommer en tredje kolumn: bolagets eget bord, när scenens används i stället (6.1-F3). | Bolaget väljer dealer, bakgrund och bord var för sig (regel 3 i avsnitt 5). Dörren som publicerar prövar att bakgrunden och bordet finns i en scen som bolaget är tilldelat och som inte är återkallad, och bordets form på samma sätt som för spelarens val. |
| Etapp 6 har åtta databasfiler, bland dem beställning, person, klippval och bolagets bord ([dorrar-6](etapp-6/dorrar-6.md), avsnitt 4). | Studions jobb, samtycke, radering, klippval och film behöver egna tabeller. Ledaren delar ut numren vid merge. |
| Ny tabell `publish.game_addresses`: spelets nuvarande och tidigare adresser. Kolumnen `games.address` utgår. | Ett gammalt bordsnamn hålls reserverat, och spelet kan ta tillbaka det. |
| `publish.games.currency`: spelets valuta, som aldrig ändras | En spelare sätter sig bara vid spel i sin egen valuta. |
| Vyn `studio.scene_files`: filerna i en låst scenversion, aldrig underlaget | Webben behöver scenens filer men får inte läsa `studio.assets`. |
| Ny tabell `studio.upload_permits` (`031`, etapp 4 steg 5): vad en uppladdning får innehålla och hur länge tillståndet gäller | En fil som laddas upp prövas mot det som tillståndet sa. |
| Två lätta varianter på `dealer_versions`, för dator och telefon | Datamodellen har bara en (`play_asset_id`). |
| Stol i `scene_versions` (pekar på `assets`) och fältet `kravs` på schemats rader | Båda saknas i datamodellen. |
| `scene_versions.camera` och `motion_schedules.timing` utgår | Kameran är en konstant i `innehall/bord/matt.ts`. Tiderna bor i speltypens kontrakt. |
| En rörelse med rättigheten `unclear` får publiceras så länge alla spel går på demokrediter, och bolaget ser märkningen. `blocked` publiceras aldrig, och skarp drift kräver `cleared`. | Datamodellen stoppar `unclear` helt. Då kan ingen dealer visas innan rättigheterna är bedömda. |
| `lead_ms` och `card_ms` i `game_versions` | Koordinatorn räknar bordets tid ur dem (`BJ/table/coordinator.mjs:192`). |
| Ankarets version på rörelsen. På dockan: handprofil med version, utgångslängd, använd scenhöjd, fotstöd och profilrevision. | Bakade rörelser gäller bara för just den kombinationen ([games-delta](malbild/games-delta.md), avsnitt 3). |
| Spelarens och spelets bolag i var sin kolumn på `settlements` och `table_members`, utan krav på att de är lika. Tillträdet prövas på servern: spelarens bolag är spelets bolag eller Scout, båda bolagen är aktiva, och spelet går i spelarens valuta (Bedömning). I den nya låsordningen tar kommandot delat lås på båda bolagen, sorterade på id, före bord och spelare. | Ägaren: Scouts spelare ska kunna spela vid andra bolags bord. Datamodellen band avräkningen till ett enda bolag. Valutabyte är inte med, så en spelare sätter sig bara vid spel i sin egen valuta. |
| `scene_versions.light` utgår. Baslinjen på `main` har ingen sådan kolumn. | Ljuset står bara på bakgrunden, så scenen kan aldrig säga något annat än sin bakgrund. |
| En återkallad scen (`operator_scenes.revoked_at`) stoppar bara nya val: publiceringen nekar en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. Ett spel som redan använder dem kan få nya versioner. | Annars låser en återkallelse tyst spelets gräns och språk. |
| Målet för en rörelse i egna kolumner på `motions` och `motion_schedule_items`: plats, hand, kort och riktning. `action` är bara handlingen. Schemats rader får också förval, variant eller bortvald, hur ofta, beskrivning, stämning och *får styras utifrån*. `motion_versions` och `film_clips` får *gjord ur* och *handbytets ruta*, och `film_clips` får metod, kvalitet och granskning. En variant får sitt slutord i ett eget fält; var fältet bor är inte bestämt. Fälten kommer i databasfil `060` (5.1 F6) och ger ingen ny tabell. Beställningens nummer på `film_clips` kommer i etapp 6. | Kartan och beställningen läser fälten ([studio-och-kort](malbild/studio-och-kort.md), avsnitt 4). Ett framräknat kort säger vilket klipp det är gjort ur ([klippmetoden](malbild/klippmetoden.md)). |

**Fyra luckor som motläsarna hittade.** Bedömning: alla fyra ska in i grundschemat.
- `games` behöver en egen begäransnyckel, så att två klick på Skapa ger ett spel.
- Ett gammalt bordsnamn ska hållas reserverat, som i dag (`ops/neon-studio/028-operator-table-addresses.sql`).
- Ett bolag behöver ett läge för borttaget, och varje scenversion en stillbild till lobbyn.
- En fil i Blob får raderas när inget spel använder den, och en avbruten radering ska gå att återuppta. Raderna som pekar på filen är fasta och ligger kvar, så regeln kan inte vara att ingen rad pekar på den. En gemensam spärr i `grund/publicering` gäller både när ett klipp raderas och när ett spel läggs ut eller öppnas igen. Ett pausat spel, och ett bord som spelar klart en äldre version, räknas som användning. Ett klipp som en låst scenversion använder raderas inte. Det dras tillbaka: det väljs inte längre i nya versioner, och filen tas bort först när inget spel använder en scenversion som pekar på det (ledarens avgörande 30 december). En scen med ett raderat klipp märks som ofullständig och kan inte läggas ut.

**Ordningen.** Grundschemat är en enda serie i `grund/databas/schema/`. Det får skrivas om fram till etapp 7, och därefter läggs bara nya filer till. Hela ören på saldo och journal, en revisionskedja per bord, borttagen utkorg och den nya låsordningen görs i fyra egna PR:er efter att de flyttade proven är gröna. Fram till dess har schemat dagens form på de fyra punkterna. Den nya tabellen `settlements` har hela ören från början. Att delat radlås räcker med rätt på en enda kolumn är inte provat; rollprovet visar det tidigt i etapp 4.

## 8. Studion

Alla delar finns, men ingen har kört hela vägen från underlag till en dealer i ett spel. Regeln är: tunga original i studion, låsta lätta filer till spelaren och ett bakjobb emellan. Utvecklarens app har två avdelningar, som ägaren har sagt ja till: *Skapa dealer* svarar på hur dealern ser ut, och *Studion* på vad dealern kan göra och var. *Studion* ändrar aldrig person eller samtycke, men prövar samtycket före varje beställning som gäller en person. Formaten i detalj står i [studio-kontrakt.md](malbild/studio-kontrakt.md), och avdelningarna, kartan och beställningen i [studio-och-kort.md](malbild/studio-och-kort.md).

| Format | I Git | I databasen | I Blob |
|---|---|---|---|
| Person | formatet | person, samtycke, underlag | film, bilder, samtyckesfil (privat lager) |
| Docka | formatet | version, mått, handprofil, granskning | tung GLB (privat), två lätta GLB (publikt) |
| Rigg | ledlista, ansiktsformer, handprofiler med egen version, figurmodell | riggversion | – |
| Rörelse | formatet och kontrollen | ankare, längd, ursprung, rättighet | källspår (privat), bakad fil per docka (publikt) |
| Rörelseschema | handlingar, ankare, nivå 1 till 4 och `kravs` | vilket klipp som fyller varje handling, i versioner | – |
| Bord | mått och format | utseenden | lätt GLB, stol, texturer |
| Bakgrund | formatet | ljus, horisont, källa, licens | bild |
| Scen | formatet | låsta versioner av docka, bakning, bord, stol, bakgrund och schema. Ljuset läses från bakgrunden. | stillbild |

**Vägen från input till spelbar dealer**

| Avdelning | Steg | Utvecklaren gör | Finns i dag | Oprovat | Måste skrivas |
|---|---|---|---|---|---|
| **Skapa dealer** | 1. Input | Lämnar underlag på ett av tre sätt: skannar huvudet med webbkamera, laddar upp film, eller laddar upp bilder och annan media. Kroppen genereras. Eller skapar en filmdealer utan docka. Bara Scouts utvecklare gör det här. | Mätning i `games: motor/` och kort per person i `games: studio/personer/` | En ny fysisk skanning | Samtycke, uppladdning, mätning som jobb och full radering |
| | 2. Docka och rigg | Startar bygget, ser rörelseprovet och godkänner ansikte, händer och ögon | Kedjan har byggt dockor på Windows ([studio-kontrakt](malbild/studio-kontrakt.md), avsnitt 2) | Linux, Blender 5.3 och MediaPipe i en container | Jobb med låsta versioner, kvitto och köpspärr. Handprofilen är ett frivilligt delsteg med eget kvitto. Ingen bakning här. |
| | 2b. Lätt docka | Inget, den görs av sig själv | `casino: studion/entre/verktyg/dealer.mjs` | Personernas dockor från games, och en riktig telefon | Skrivet: två varianter i TypeScript, `innehall/dockor/latt.ts` (5.1 F10, inne) |
| *Överlämning* | – | Godkänner dockan, eller tar emot en färdig docka | Tabellen `dealer_versions` och filen ur games steg 1 | En docka ur games saknar granskare, och handprofilens godkännande är inte klart | *Ta emot en färdig docka*, med kontroll i dörren. Saknas handprofilen får dockan visas stilla men inte dela, och scenen går inte att låsa. Beskedet säger vad som saknas. |
| **Studion** | 3. Rörelser | Öppnar kartan. Väljer klipp, metod och kvalitet, och beställer det som saknas. Justerar händer, armbågar och blick | Ägarens rörelsepaket ur games, intaget med en lista (5.1 F14). Casinos 83 rörelser till hand 3 och 4 tas inte in (se "Ingen grunddocka tas från casino" nedan) | Bakade rörelser på en person ur games | Schema som data, kartan, beställning, justering och bakning till en fil per klipp. Dagens bakning ger en lång animation per nivå (`games: produktion/dealerglb.ts:35-90`) och saknar dealerns kort 4 till 7. |
| | 4. Grå studio | Ser dealern som förval och väljer bord och bakgrund. Spelar en hel hand med docka eller film | `casino: dockan/editor/`, för en lokal användare | Delat utseende mellan studion och spelet | Scenytan (5.1). Val som sparas som utkast till en scen |
| | 5. Lägg ut | Trycker *Lägg ut* en gång och väljer ett eller flera bolag, med Scout förvalt | Finns inte | – | Låsning och tilldelning som sker av sig själva, kontroll av allt som krävs, och ett spel hos Scout |

- **Inga fasta antal.** Nivå 1 till 3 i games är grunden (ägaren 30 december). Fler nivåer och klipp är öppet: vilka de blir och hur de sätts samman ser ägaren över. Logiken som ger omkring hälften fler klipp ur redan filmade klipp ska vara med; det är härledningen i 5.1 F13 (se "Klippmetoden" nedan). Planer och prov räknar därför mot den intagna listan, inte mot ett utskrivet tal. Listan är sedan 30 december gjord ur ägarens rörelsepaket (5.1 F14, [rorelsepaketet](etapp-5/rorelsepaketet.md)). Talen i det här avsnittet gäller games vid frysningen, före paketet.
- **Nivåerna i standard-1:** 1 är vila, skon, kort 1 till 7 till varje plats och dealerns två första kort (72 klipp). Vilans 17 slingor står som en egen grupp i schemat men räknas här. 2 är att dela par, vända det dolda kortet, dealerns kort 3 till 7 och insamlingen (64). 3 är att peka, titta, försäkring och marker (39). 4 är extra klipp (8, dagens Extramaterial). Ett extra klipp får läggas mellan två andra när det börjar och slutar i deras gemensamma ankare.
- **Nivå 1 räcker inte för en runda.** Det behövs också delar av nivå 2: vända det dolda kortet, dealerns kort 3 till 7 och insamlingen. I rörelsepaketet räcker det för de provrundor som är räknade, när nivå 1 är hela dess mapp, både klipp och returer. Hur många klipp det blir räknas ur listan (5.1 F15). Speltypens `kontrakt/handlingar.ts` äger kravet, och fältet `kravs` gäller handlingen och inte det enskilda klippet. Ett prov visar att standard-1 täcker allt.
- **Bordets tider kommer ur rörelserna.** I den gamla koden räknades de ur filmklipp (`packages/presentation/server/native-room-game-material.mjs:172-174`). Sedan 30 december räknas de ur rörelsepaketets lista (5.1 F8, inne) och står i `kontrakt/tider.ts`: `card_ms` är 2 500 och rymmer den längsta given från skon till skon, och `lead_ms` är 4 700 och rymmer den längsta av vägen till skon, vändningen och delningen. Etapp 4 byggdes med provtal. Insamlingen (8,8 s, räknat i games `4819a13`) går medan resultatet visas och nästa insats öppnar (Bedömning). `rorelsescheman/kontroll.ts` nekar ett klipp som är för långt. Överlapp, där nästa kort dras på hemvägen, är ett snabbspår och inget krav. Förslaget om högst 25 sekunder för ett fullt bord gäller dealrar med överlapp, och utan överlapp tar rörelserna för ett fullt bord omkring 34 sekunder medan bordet väntar 44,7 (räknat).
- **Klippmetoden (ledarens avgörande, [klippmetoden](malbild/klippmetoden.md)).** Nivå 1 till 3 i games är grunden, och dockans rörelser kommer ur ägarens rörelsepaket (hans ord 30 december). Paketet har egna rörelser för korten till hand 1 och 2, och från varje givet kort tre vägar hem: till handbytet, till skon och till vilan. Inget av det behöver räknas fram för dockan. Dockan spelar varje rörelse i 3D först. För köpt film ger tre bilder av personen ankarbilderna. De var tretton före paketet, som har 96 skarvposer (räknat vid intaget), och antalet räknas om när köpet planeras (6.8). Hela sekvenser filmas och kapas vid ankarna. Första kortet per plats filmas, och kort 2 till 7 räknas fram ur filmen. Delning filmas för sig. Härledningen som ägaren bad om 30 december är 5.1 F13 (`innehall/rorelser/harled.ts`, inne): ett kort räknas fram ur ett annat, med båda vägarna hem, och marker in är marker ut baklänges. För dockan behövs den för det paketet saknar, först hand 3 och 4 (fråga 13). Räkningen att 87 av standardens 161 klipp (54 %) räknas fram gäller games vid frysningen, före paketet. Skrivsättet för ett klipp står bland de besvarade frågorna i avsnitt 14. Stadiet TILLBAKA och klipp som slutar vid kortet står kvar tills ägaren har svarat på fråga 7. Fyra saker är märkta som inte lästa i metoden och står kvar så: delning, hand 2 kort 2 och nivå 3:s gester i köpt film, och insamling av delade händer i games.
- **Köpt, genererad film är en metod bland andra.** Ägaren 30 december: något förbud har aldrig funnits. Fälten för metod läggs in nu. Varje köp kostar pengar och kräver ägarens ja när det är dags, med skattad kostnad. Köpet byggs sist i etapp 6, efter samtycke och full radering. Skarvprovet är T1 och T2, det första som köps (omkring 508 krediter i 1080p, skattning), och resten köps efter det. Före första köpet provas samma giv på person A:s docka i gammal och ny version av games, lokalt och utan kostnad.
- **Ingen grunddocka tas från casino (ägarens svar 30 december).** Dockan och rörelserna kommer ur games, nivå 1 till 3. Ur casino tas utseendet, bordet med kameran och platsernas ringar, och filmspelaren. Kortens lägen för hand 1 och 2 kommer ur games (5.1 F9). Casinos 83 rörelser till hand 3 och 4 är gjorda på casinos grunddocka och tas därför inte in: om givarna dit räknas fram med `harled.ts` eller kommer i ett senare paket är fråga 13, och hur delningen till hand 3 och 4 får sin rörelse är inte avgjort. Till dess gäller reservtrappan. Kvar att prova: handledens väg bär den gamla grunddockans mått. Det provas lokalt och utan kostnad före första köpet (först i 6.8).
- **En figurmodell, en rigg och ett bordsmått.** Figuren och riggen kom ur games och ägs sedan intaget av taggen `scoutgaming-2` här, i `innehall/rigg` (ägarens beslut 2 januari, se [införandets plan](inforandet/PLAN.md)). Casinos bordsmått är oförändrade (`casino: standarden/table-live.ts`). Bakningen i games läser i dag kod ur både spelets och studions mapp (`games: produktion/dealerglb.ts:5-8`; i säkerhetskopian rad 5 till 7, där spelets kod nås genom `grunddocka.ts`). Det vänds vid flytten: listan över klipp skickas in. Den nyare games skalar alla dealrar till mellan 166 och 173 cm (`games: produktion/scenprofil.ts`, bara i `c639131`). Formatet har därför både utgångslängd och använd längd från början, och studion visar dem bredvid varandra.
- **Rörelser räknas aldrig ut hos spelaren.** En ruta tog 12 till 16 ms på en stationär dator, av de 16,7 ms som finns ([studio-kontrakt](malbild/studio-kontrakt.md), avsnitt 2.3). Spelaren laddar färdigbakade klipp, ett i taget, med de som krävs först. Bakningen görs på den tunga dockan, eftersom den lätta saknar det som handprofilen behöver. Handens kontakt med filten räknas också in där ([telefonprov.md](malbild/telefonprov.md)).
- **Vercel kör aldrig Python.** I games mäter webbsidan själv med Python (`games: app/api/underlag/route.ts:16-32`). Här är mätning, bildurval, kropp, rigg och händer jobb i dealerworkern. Bakning och lätt docka är TypeScript i samma tjänst.
- **Allt som ändrar en rörelse räknas in i spåren en gång, vid intaget.** I säkerhetskopian ändras tempo och kortbana i kod när spåret läses (`gester.ts`, `kortbana.ts`). Den nyare games flyttar dessutom händernas vila i kod (`games: rorelser/vilopos.ts:25`, bara i `c639131`), och det gäller 65 av 215 spår. Ingen sådan kod följer med: spåret som sparas är det som visas. Varje ankare får en version, som räknas ur innehållet och inte sätts för hand, och ett klipp får bara möta ett klipp med samma version. Den nya vilan kan därför tas in senare som en ny version utan att formatet ändras. Äldre bakade klipp, även casinos, används inte.
- **Gränser för telefonens docka (Bedömning ur telefonprovet):** högst 100 000 trianglar, en färgbild på 2048 gånger 2048 punkter och 3 MB. Publiceringen nekar en docka över gränsen. Visningen har två lägen från början, *telefon* och *enkel* utan skuggor och med lägre upplösning, och byter efter uppmätt bildtid. Startar inte 3D alls fortsätter spelet med kort på bordet och en stillbild av dealern.
- **Det låsta är fast (ledarens avgörande 30 december, efter den externa granskningen).** Det en låst scenversion pekar på ändras aldrig, inte heller raderna i dess rörelseschema och i dess bakning: databasen nekar en ny rad i ett schema eller en bakning som en scenversion redan pekar på (avsnitt 7). Att scheman växer är inte hindrat. Den som vill ha fler rörelser eller klipp i ett schema, eller baka fler rörelser, får en ny version av schemat eller bakningen och en ny scenversion. *Lägg ut* gör det av sig självt, ingen ser versionerna, och spelen följer med vid nästa runda. Samma sak gäller film: en låst scenversion pekar på en fast uppsättning klipp, och ett nytt klipp eller en ny variant ger en ny version under huven (krav på databasfil `060`, 5.1 F6). Varianter som slumpas, eller väljs av en regissör utifrån, väljs bland den låsta versionens klipp.
- **Full radering går före låsta versioner.** Raderas en person helt pausas de spel som visar dealern. Underlag, dockor, bakade filer, filmklipp och originaltagningar tas bort, och det som ligger hos leverantörerna: Meshy och den som har gjort film. En publik fil för en dealer med person får en livslängd på en timme, och talet skrivs i samtyckets text (ledarens avgörande 30 december, inte mätt). Tas en dealer bara ur listan fortsätter publicerade spel (Bedömning).
- **Standarden är neutral.** I `games: spel/blackjack/rorelseschema.json` står ett personnamn i 9 av 215 id:n och i 148 av 215 värden i fältet `standard`, och i `rorelser/bank.json` på 148 rader. Intaget av rörelsepaketet skriver därför inga id:n och filnamn alls: nyckeln är filens avtryck. Ett lokalt prov med en namnlista utanför Git kräver noll träffar. Filen med källor (`games: rorelser/kallor.json`) går inte in i repot.
- **Scenytan (tillägg efter ägarens besked 29 december, sent).** Det här avsnittet är skrivet för en dealer i 3D. Ägaren vill att steg 4 också spelar filmklipp, satta ihop efter kortens logik som i casino i dag, och att utvecklaren kan sätta in sin GLB i samma scen. Scenen får därför ett fält som säger vilket slag av dealer den har, filmklipp eller docka, och den publicerade scenversionen avgör vilket spelaren möter. Båda slagen går på samma spelhändelser, samma kortlogik, samma rörelseschema och samma ankare; bara uppspelaren och filerna skiljer. Bakgrund och bord väljs var för sig, och sko och slask ligger under *Fler val*. Filmklippens format, kortlagret och väljaren hämtas ur casino (`casino: filmen/spel/spelordnare.ts`, `filmen/spel/vagvaljare.ts`, `studion/sidor/components/spelet/SpelView.tsx`, `scenen/`). Underlaget är [malbild/scenytan.md](malbild/scenytan.md): ytan, de två uppspelarna bakom ett gränssnitt, kortens femton regler, formaten, vad som läggs i Blob och hur regel 8 hålls, så att visningen aldrig stoppar ett utfall. Det ändrar tre saker som förs in i början av etapp 5: trädet får mappen `innehall/filmklipp`, databasen får fyra tabeller till (47 blir 51, räknat från det etapp 4 slutar med) och `granser.json` får ett förbud per klient, så att koden bakom *Prova GLB* aldrig når spelaren. Stommen och kärnan ändras inte. Etapp 4 steg 6 ger händelserna för delning, titt, dubbling och försäkring och handens nummer sin form.
- **Rörelsernas ursprung i tre led (ägaren 29 december, sent).** Rörelserna är bearbetade data på en egen docka. Målet är att inga ursprungliga filmsekvenser, röster, igenkännliga utseenden eller personliga ansiktsuttryck återges. Formatet för en rörelse håller därför isär tre led: referensmaterialet, de bearbetade rörelsedata och det egna slutresultatet. Ursprunget sparas för spårbarhet men ligger aldrig i Git. Det bromsar inte bygget; kommersiella rättigheter bedöms för sig inför skarp publicering.

## 9. TypeScript, bygge och CI

Kedjan är liten: npm med en låsfil, TypeScript som Node kör direkt, och två arbetsflöden på GitHub. Skälen står i [ts-kedja-ci.md](malbild/ts-kedja-ci.md).

**Kedjan:** Node 24.22.3, npm 11.19.1, TypeScript 7.0.2, Next 16.4.6, React 19.3.0, three 0.180.0, Tailwind 4.3.3 (Bedömning), Oxlint 1.100.0 och Nodes egen provkörare. Stilfilen ligger i `visning/utseende` och pekar ut varje delad mapp med `@source`. Annars byggs sidan utan fel men ser trasig ut, så ett prov i etapp 5 letar efter en känd klass i den byggda filen. Ett prov flyttas med sin kod, ses grönt och skrivs sedan om till TypeScript i samma PR. Ett paket med React har egna typinställningar (`tsconfig.json` och skriptet `typer`) och står i rotens `exclude`; `visning/utseende` är mönstret.

| Del som kör | Var | Hur den byggs | Hur den rullas ut |
|---|---|---|---|
| `ytor/webb` | Vercel, projektet `scoutgaming` | `next build` | Av sig själv från `main` |
| `ytor/studio` | Vercel, det egna projektet `scoutgaming-studio`. Adressen är `/studio`: webben skickar allt under den vidare. | `next build` | Av sig själv från `main` |
| `tjanster/realtidskanal` | Vercel, webbens projekt, under `/shared-room/*` | Vercel läser `start.ts` och gör själv JavaScript av den och av paketen den importerar. Ingången måste finnas före bygget, så en buntad fil går inte att peka ut. Bunten med esbuild är CI:s prov och reservväg. Provat med ett förhandsbygge 29 december. | Av sig själv från `main` |
| `tjanster/spelserver` | Render. Tjänsten heter `spelserver`, är en web service och körs sedan 31 december | Container med en enda process; Node kör `start.ts` direkt | För hand, låst till en commit på `main` |
| `tjanster/dealerworker` | Render, tjänsten `dealerworker`, som körs sedan 1 januari | Container med Node, två Python-miljöer och Blender | För hand, låst till en commit |
| Databasen | Neon, PostgreSQL 18 | `grund/databas/installera.ts` visar planen och kör efter bekräftelse | För hand |

**CI på varje PR.** Målet är under fem minuter (skattning). Inget jobb läser några hemligheter, eftersom repot är publikt.
- `kod`: typkontroll, Oxlint, gränser, form, filstorlek och snabba prov.
- `databas` från etapp 4, i samma PR som provdatabasen: proven mot en riktig PostgreSQL 18 som `prov/databas` själv startar, med TLS, riktiga roller och omstart. GitHubs maskin har version 16 i dag (`.github/workflows/croupier.yml:266`), så version 18 måste installeras först.
- `bygg` från etapp 3 och `spelserver` från etapp 4, steg 7: bygger apparna och containern och frågar hälsoadressen. Från etapp 5 går ett webbläsarprov från entrén till en spelad runda (Bedömning), och i etapp 6 kommer Pythonproven.
- `CI`: slutjobbet, med `if: always()`. Ett jobb som föll, avbröts eller hoppades över gör det rött. Det gör också noll körda prov, räknat per jobb och per mapp som har en `prov/`-del.
- `Foreign branch guard` ligger i ett eget flöde med regeln direkt i filen: PR:en kommer från samma repo, från ägarens konto och från en gren `jakob/*`. Det kör `pull_request_target` utan att hämta PR:ens kod, som i dag, så att en PR inte kan ändra regeln som prövar den. Ett prov i `verktyg/` kör villkoret med rätt gren, fel gren och fel konto. GitHub spärrar sedan 29 december `pull_request_target` i publika repon. En Actions-policy i repot släpper fram just den filen och den händelsen (ägaren sa ja 29 december); utan den startar vakten inte. Den nya vakten körs första gången i PR:en efter stommen, eftersom flödet läses från `main`, och den går därför inte att prova mot en provgren. Är den trasig då kan ingen PR laga den. Då rättar ägaren själv, som ägare av grenskyddet; en agent går aldrig förbi en check. Inga flöden körs på schema.
- GitGuardian ligger utanför de två checkarna. Den är ingen obligatorisk check och stoppar ingen merge, och ägaren har sagt att den kopplas bort (30 december). Den fäller också kod utan hemligheter: två tilldelningar efter varandra till `username` och `password`, och en nyckel `password` med en variabel som värde. Blir den röd läser ledaren raden och mergar om det inte är en riktig hemlighet. Kvar som skydd finns GitHubs hemlighetsskanning med push-spärr och `verktyg/repo.ts`.

**Stommens första innehåll.** De här filerna gör en tom stomme grön:

| Fil | Till för |
|---|---|
| `package.json`, `package-lock.json` | Låsta versioner, arbetsytor och kommandona `typer`, `lint`, `prov` och `kontroll` |
| `tsconfig.bas.json`, `tsconfig.json`, `oxlint.config.ts` | Typregler och lintregler; `nystart/` undantas |
| `granser.json`, `verktyg/granser.ts`, `verktyg/form.ts` och deras prov | Reglerna i avsnitt 4, med ett prov per förbud. Importläsaren utgår från `tools/core-boundary.mjs:108-206`. |
| `verktyg/prov.ts`, `verktyg/repo.test.ts` | Provkommandot som vägrar noll prov; filstorlek, filtyper (även `.glb`), länkar och förbud mot ny JavaScript. `nystart/` undantas. |
| `.github/workflows/ci.yml`, `.github/workflows/foreign-branch-guard.yml` | De två obligatoriska checkarna, med samma namn som i dag |
| `ytor/webb/` med en enda sida, `tjanster/realtidskanal/` med en hälsofråga, och `vercel.json` | En enkel sida på den publika adressen, och ett tidigt prov av låsfilen i roten och ingången `start.ts`. Bara `main` byggs, utom ett förhandsbygge före merge. |
| `AGENTS.md`, `CLAUDE.md`, `README.md` | Reglerna på en sida, en hänvisning dit, och trädet med startkommandon |
| `.githooks/pre-commit`, `.gitignore`, `.gitattributes`, `.cursorignore` | Snabb lokal kontroll, radslut och skydd mot att nycklar och byggen följer med. Hooken skrivs ny. `.gitguardian.yaml` raderas: den är tom, och GitGuardian styrs i tjänsten. |
| `nystart/`, med driftregistret `nystart/drift.md` | Protokollet och alla id:n i molnet, till etapp 8 |

Stommen är klar när ett avsiktligt typfel, en förbjuden import och en provfil med felstavat filslut, så att mappens prov inte hittas, var för sig gör `CI` rött på en provgren.

**Nya AGENTS.md** ryms på en sida och säger: arbeta i en mapp och läs dess `LAS-MIG.md`, `granser.json` och AGENTS.md. Ett nytt beroende går in i en egen PR. Ledaren delar ut nummer på migreringar. Ett ändrat kontrakt går in före koden som använder det. Pengar ändras bara i `grund/planbok` och bara av spelservern. Varje rutt är `skyddad()` eller `oppen()`. Inga personnamn, dockor eller spår i Git. Arbetskopior ligger utanför projektmappen. En PR går mot `main` från `jakob/*`, med en granskning per PR och aldrig förbi checkarna.

## 10. Skyddsnätet

Slutdomarna bär över 144 provfiler och 16 fixturfiler. Av proven flyttas 25, 118 binds om och 1 skrivs om. Övriga prov raderas som filer, och de krav de bar skrivs i nya prov. Sättet och platsen per fil står i [flyttlistan](flyttlista/LISTA.md). Raderingskontrollen fann 20 krav till i filer som raderas; de står i [KRAV.md](slutdomar/KRAV.md), med platsen där provet ska skrivas.

**Ägarens kvalitetskrav (29 december, sent).** Tre prov ska finnas innan en scen med filmklipp eller GLB läggs ut:

| Krav | Prov | Plats |
|---|---|---|
| Film och GLB går på samma rörelseschema | Provet är delat. Samma schema och samma rad av spelhändelser ger samma moment för film och GLB. Färdiga moment körs genom båda uppspelarna, och båda får ett klipp för varje handling som krävs | Händelserna i `spel/blackjack/klient/prov`, uppspelarna i `visning/scen3d/prov`. Regel 1 låter inte `visning` läsa `spel`, och inte `innehall` läsa `visning`. |
| Omsplit till fyra händer per spelarplats | En runda där en plats delar tre gånger: reglerna (dagens gräns är fyra händer, `BJ/round.mjs:28`), avräkningen och visningen av fyra händer på en plats | `spel/blackjack/prov`, `spel/blackjack/klient` |
| En rörelse som saknas påverkar aldrig utfall eller saldo | Klippväljaren kastar fel eller hittar inget klipp mitt i en runda, och saldo, journal och kvitto blir ändå desamma (regel 8) | `spel/blackjack/prov`, `prov/hand` |

Tabellen nedan är skyddsnätets egen räkning, gjord före slutdomarna, och visar var kraven hör hemma. Av de 739 provfiler som skyddsnätet räknade bar 189 ett krav: 63 skulle flyttas, 70 bindas om och 56 bli krav i nya prov. Tabellen visar 170 av dem. De andra 19 raderas som filer, men deras krav skrivs in i nya prov, bland annat för publicering, isolering och radering. Alla krav, med rad i dagens kod, står i [skyddsnat.md](malbild/skyddsnat.md), och de 19 i dess avsnitt 5.

| Del | Flytta | Bind om | Skriv nytt | Ny plats |
|---|---:|---:|---:|---|
| Regler, sko, slump och bord | 14 | 8 | 1 | `spel/blackjack/prov`, `grund/{slump,spelbord}` |
| Rum och realtid | 12 | 16 | 0 | `tjanster/spelserver`, `spel/blackjack/klient` |
| Konto, inloggning och behörighet | 18 | 15 | 2 | `grund/konton` |
| Bolag | 8 | 7 | 5 | `grund/{bolag,publicering}` |
| Övrig Admin och lobby | 8 | 10 | 19 | `ytor/webb` |
| Spelarens webb | 0 | 5 | 3 | `ytor/webb` |
| Drift | 1 | 6 | 2 | `tjanster/`, `grund/ingress` |
| Databas | 2 | 3 | 4 | `grund/databas` |
| Jobbkö | 0 | 0 | 1 | `grund/jobb` |

- Slutdomarna, som är sättet per fil i [flyttlistan](flyttlista/LISTA.md), säger *bind om* för de flesta prov som tabellen säger *flytta* om, eftersom de skriver mot dagens tabeller eller läser filer som raderas. Arbetet är alltså större än tabellen visar, och där de säger olika gäller slutdomarna.
- Ytterligare nitton beteenden har inget användbart prov och får nya. De som rör pengar och utfall skrivs först. Dit hör regeln att en nettoförlust aldrig firas som vinst.
- Tre prov till är nya (Bedömning). Två kommer från motläsarna: spel går bara hos aktiva bolag, och ett resultat visas aldrig innan det är sant. Det tredje följer av ägarens beslut: Scouts spelare släpps in hos ett annat bolag och avräknas med båda bolagen sparade, medan ett annat bolags spelare får nej.
- De starkaste databasproven ser gröna ut utan att pröva något, eftersom filerna saknar `test()`. De skrivs om till vanliga prov när de flyttas.
- Facit hittade ett krav som aldrig har provats: att en stängd spelare inte kan öppnas igen. Fallet hoppas alltid över i CI och faller när det körs (`test/storage/postgres-persistence.mjs:318`). Det skrivs nytt i etapp 4, steg 3.

**Innan den första koden flyttas ska fyra saker finnas:**
1. **Facit.** Klart ([facit/](facit/LAS-MIG.md)): 200 provfiler är körda på `09a3002b` och alla är gröna, också de sju databasfilerna genom sina riktiga startprogram. 82 körningar med fasta frön gav samma utfall två gånger och är sparade per frö. Det är inte provat att proven faller när skyddet tas bort.
2. **Grundschemat.** Provdatabasen och produktionen läser samma filer.
3. **Den neutrala fixturen** med Scout, Bolag A, Bolag B och ett avstängt bolag, konton och medlemskap, två spelare per bolag, två valutor och en fast klocka. Den har två scener i två versioner med hela kedjan (fil, rigg, dealer, bord, bakgrund och rörelseschema) och tilldelning, ett öppet spel i två versioner, ett pausat och ett borttaget.
4. **Provdatabasen** med riktig PostgreSQL 18, omstart, en dödad process och två spelservrar samtidigt. Den ersätter dagens fyra startprogram. Saknas databasen faller provet.

Varje prov av pengar, samtidighet och bolagsgränser ska ses falla en gång, genom att skyddet tas bort för en stund.

## 11. Drift

Den gamla produkten är avstängd och går inte att starta igen, så det finns ingen sajt att skydda. Varje etapp rullas därför ut och provas på den riktiga adressen. Kvittot på tömningen står i [tomning.md](tomning.md). Den ersätter [frysning.md](malbild/frysning.md) där de säger olika.

**Ägaren den 1 januari 2027:** ledaren frågar inte om det som är självklart. Inställningar, utrullningar av det som ligger på `main` och prov mot det som är utrullat gör ledaren själv och säger till efteråt. Ja krävs för radering, köp, riktiga utgående mejl, filer med en verklig person och en ny resurs som kostar pengar. Där tabellen nedan säger att en senare ändring kräver nytt ja gäller det här i stället. **Samma kväll gav han ledaren befogenhet att göra all radering i etapp 7,** utan ja per resurs. GPU-kedjan är undantagen.

| Resurs | Läge nu | Vad som händer | Kräver ägarens ja |
|---|---|---|---|
| Vercel, projektet `scoutgaming` | Webben och realtidskanalen. Inloggning och spel fungerar: en hand är spelad på den publika adressen efter raderingen 1 januari | Bygger `main` vid varje merge. Den gamla adressen `croupier-lab-ui.vercel.app` är borta | Nej |
| Vercel, ett eget projekt för studion | Skapat 1 januari och byggs från `main`. Webben skickar `/studio` dit | Studion kan aldrig läsa webbens nycklar till pengar och konton. | Har ägarens ja (29 december och 1 januari) |
| Vercel, projektet `scoutgaming-preview` med egen domän, och Git-grenen `preview` med egen regelsamling | Raderade 1 januari | Inget kvar att göra | – |
| Neon `scoutgaming-nystart` | Produktens databas, `scoutgaming`, sedan 31 december. 26 databasfiler är körda | Nya databasfiler på `main` kör ledaren och säger till efteråt. Databasen döps inte om. Roller skapas med SQL, aldrig i Neons konsol, som gör dem till höga användare. | Ja för en fil som tar bort data |
| Neon `croupier-production` | Raderat 1 januari, läst tomt först. Rollerna försvann med projektet | Inget kvar att göra | – |
| Neon `scoutgaming-preview` | Raderat 1 januari, läst tomt först | Inget kvar att göra | – |
| Blob | Två lager sedan 1 januari, `scoutgaming-privat` och `scoutgaming-publikt`, i Frankfurt. De tre gamla är raderade samma dag, lästa tomma först | Studion och dealerworkern använder de två | Har ägarens ja (29 december och 1 januari) |
| Spelservern på Render | Körs sedan 31 december, som en web service med namnet `spelserver`. Senast utrullad 2 januari, och prövar bokföringen en gång i timmen | Rullas ut för hand från `main` | Har ägarens ja (30 december). Utrullningar och inställningar gör ledaren själv och säger till efteråt (1 januari). |
| Dealerworkern på Render | Körs sedan 1 januari, som en bakgrundstjänst med disk på 5 GB. Omkring 26 USD i månaden (skattat ur listpriset) | Rullas ut för hand från `main` | Har ägarens ja (1 januari) |
| Resend, som skickar mejl | Koden är inne (5.0 PR 3b). Nyckeln läses ur `MEJL_NYCKEL`, och annars under sitt gamla namn, där den står kvar i Vercel. Avsändaren läses bara ur `MEJL_AVSANDARE`, som är satt i produktionen | Mejl från `grund/konton` skickas därifrån. Inget nytt konto skapas. Nyckelns gamla namn står kvar, för värdet går inte att flytta. Det gamla avsändarnamnet togs bort 2 januari. Mejlet är påslaget sedan #1620, och ett riktigt provbrev gick iväg samma dag. | Nyckeln är ägarens. Ja för riktiga utgående mejl |
| Render `croupier-v3`, `scoutgaming-studio-worker` och `scoutgaming-preview-engine` | Raderade: workern 31 december, de två andra 1 januari. Inställningarna är sparade krypterade hos ledaren | Inget kvar att göra | – |
| Render `croupier-lab-director` och `croupier-lab-openclaw` | Raderade 2 januari, med sina diskar (se [driftregistret](drift.md)). Inställningarna är sparade krypterade hos ledaren | Inget kvar att göra | – |
| GPU-platserna hos RunPod, och deras image på GitHub (40,8 GB) | Platserna vilar utan kostnad. Paketets kostnad är inte kontrollerad | Behålls tills ägaren säger annat: han vill hålla `moving-gpu-worker` uppe (29 december). Hela GPU-kedjan står kvar: platserna, mallarna, imagen och nycklarna, och provplatsen för munrörelser. Minst en mall pekade på den raderade `croupier-v3`, så adressen måste bytas innan talet kan gå igen. Tre av imagens sex versioner används också av ett labb eller ett annat konto och rörs inte förrän de andra har slutat använda dem | Ja, för varje radering |
| Meshy, som gör kroppen i studions steg 2 | Används av games | Egen nyckel i dealerworkern i etapp 6, med köptak. Ett köp har kostat 64 krediter. | Ja, för nyckeln och för köp upp till taket |
| Hemligheter i GitHub, Vercel och Render | GitHub har inga. I Vercel `scoutgaming` står mejlnyckelns gamla namn och GPU-kedjans två kvar, och sedan 2 januari åter nycklarna hos OpenAI, ElevenLabs, Cartesia och Runway. Labbtjänsternas försvann med tjänsterna 2 januari | Mejlnyckelns gamla namn står kvar med flit: webben läser den där. GPU-kedjans står kvar. Nycklarna hos OpenAI, ElevenLabs, Cartesia och Runway återanvänds och återkallas inte (ägaren, 2 januari). Ingen kod läser dem än: en tjänst får nyckeln, under det namn koden läser, först när en leverans behöver den. | Nej |

- **Driftregistret skrivs i stommens PR,** före raderingen. Det tar med scoutgamings egna tjänster, projekt, lager, GPU-platser och databasgrenar. Allt annat på samma konton tillhör andra projekt och får aldrig röras. Det räknas inte upp, eftersom repot är publikt. Listan i [frysning.md](malbild/frysning.md) avsnitt 3 är inte komplett: motläsarna fann en GPU-plats och flera Neon-uppgifter till.
- **Stommens PR** ska komma från en gren `jakob/*`, eftersom den gamla grenvakten prövar den. Den mergas med `gh pr merge --merge --match-head-commit <sha>`, eftersom dagens merge-verktyg kräver den gamla CI:n.
- **Säkerhetskopior:** en återställning av databasen är provad 1 januari, före riktiga spelare som planerat. En gren ur databasen, 13 minuter bakåt i tiden, hade allt utom den hand som spelades emellan. Neon sparar 24 timmars historik för projektet, så en återställning når ett dygn bakåt. Längre historik är en inställning som kan kosta, och den är inte ändrad.

## 12. Etapperna 3 till 8

Skyddet kommer först, sedan kärnan, sedan det man ser. Varje etapp slutar med något som går att prova på den riktiga adressen.

**Gjort vid sidan av:** *telefonprovet* (en lätt, bakad docka i en webbläsare med telefonens skärm och strypt processor; en riktig telefon är kvar) och *facit* (dagens skyddsprov körda på den gamla koden, alla gröna). Telefonprovet läste games på `c639131`. Det bakade en gång till efter den commiten och fick exakt samma fil. Ingenting är bakat ur säkerhetskopian (`ef1210e`), som intaget utgår från; det görs först i etapp 5.

**Etapp 3, stommen.** En PR raderar allt gammalt och lägger in filerna i avsnitt 9. Inget flyttas. De 16 filer som [flyttlistan](flyttlista/LISTA.md) lägger i etapp 3 är facit för stommens egna filer.
- Före merge: driftregistret är skrivet, slutdomarna är klara, facit är sparat, båda checkarna är gröna och ett isolerat prov på Vercel har byggt stommen utan att röra den publika adressen (ägaren 29 december).
- Klart när: www visar den enkla sidan, en liten prov-PR får båda checkarna gröna och inget schemalagt flöde startar nästa natt.
- **Slutliga domar** för de 2 764 filerna på `09a3002b` (listan finns i historiken): 2 264 raderas och 500 bärs över. Av de 500 flyttas 84, 263 binds om och 153 skrivs om; 144 av dem är provfiler och 16 fixturer till proven. Ingen fil är osäker. Varje område har en slutdom och en fristående motläsare, som ändrade 15 filer. Ledaren ändrade 3 domar och bytte sätt på 1 fil.
- **Importkontrollen** (skriptet och utfallet finns i historiken): ingen av de 84 filer som flyttas oförändrade läser en fil som raderas. 315 filer som raderas läses av en fil som bärs över, i 667 importer. Läsarna är 120 filer som binds om och 69 som skrivs om, och där byts importen när filen tas in. 274 relativa importer gick inte att följa med maskin: 217 står i filer som raderas, 55 i filer som binds om och 2 i filer som skrivs om, ingen i en fil som flyttas. De 57 i filer som bärs över löses när filen tas in.
- **Raderingskontrollen** (skriptet och utfallet finns i historiken): efter slutdomarna var 780 av de 2 264 raderingsdomarna prövade var för sig, och 1 484 vilade bara på ett gruppbeslut. Alla 1 484 öppnades sedan, i 26 omgångar. Läsarna fällde 22 raderingar, och två domare avgjorde dem: ingen fil ska in, 2 raderingar håller som de är, och 20 filer bar ett krav som inte fanns någon annanstans. Kraven står i [KRAV.md](slutdomar/KRAV.md) och skrivs som nya prov när platsen byggs.
- **Flyttlistan** ([LISTA.md](flyttlista/LISTA.md)): var och en av de 500 filerna står exakt en gång, med ny plats, etapp och steg. Kontrollen fann 59 importer som på de nya platserna går åt fel håll enligt avsnitt 4, och 37 där en fil tas in före det den läser. Alla står i filer som binds om eller skrivs om, och importen byts när filen tas in. Det som agenterna inte kunde avgöra står i [NOTER.md](flyttlista/NOTER.md).
- Stommen raderar alla 2 764 filerna. De 500 hämtas ur historiken när deras steg kommer, så ingenting ligger kvar i trädet och väntar.

**Etapp 4, kärnan.** Stegen är 1 databas och provdatabas, 2 slump och spelkärna, 3 plånbok, 4 konton och bolag, 5 publicering, 6 spelbord, 7 kanal och 8 egna PR:er. *Flytta* betyder samma kod på ny plats, *bind om* samma beteende med nya kopplingar, och *skriv om* att den gamla koden bara är facit. Sättet följer slutdomarna och står per fil i [flyttlistan](flyttlista/LISTA.md). Avviker en rad här med ett skäl gäller raden, och besluten i avsnitt 14 går alltid först.

| Steg | Del | Dagens sökväg | Ny plats | Sätt |
|---:|---|---|---|---|
| 1 | Grundschemat | `ops/neon-game/{product-schema,006-player-profile,008-shared-wallet,009-shared-blackjack,010-presentation-receiver,014-player-operator}.sql`, `ops/neon-studio/{005-operators,025-studio-jobs}.sql` | `grund/databas/schema/` | skriv om; triggrarna i 008 följer med i sak, och 010 ger mottagarens tabell till steg 8 |
| 1 | Fixtur och provdatabas | `test/fixtures/pglite-pool.mjs`, `tools/{run-engine-qa,run-shared-table-qa,run-room-game-config-qa,studio-isolated-qa}.mjs` | `prov/{fixtur,databas}` | bind om de två första, skriv om `run-shared-table-qa`; kraven i de två sista körs här |
| 1 | Roller och installation | `ops/neon-game/roles/`, `ops/neon-studio/roles/`, `ops/neon-game/migrations.mjs`, `packages/storage/server/postgres-store.mjs` | `grund/databas/{roller,installera.ts}` | skriv om; `installera.ts` skapar också det första Scout-kontot, en enda gång |
| 1 | Transaktionen och databaspoolens tryck | `packages/storage/server/postgres-transaction-context.mjs`; rad 60–107 i `packages/studio-registry/server/repository.mjs`; `services/game/storage/{postgres-store,pool-pressure}.mjs` | `grund/databas` | flytta, skriv om, bind om, flytta; låsen på rad 88–89 i `repository.mjs` är kvar till steg 8 |
| 2 | Slumpen | `packages/game-rng/index.mjs`, `services/game/games/secure-random.mjs`; `digest` i `BJ/shoe-proof.mjs:9` | `grund/slump/{kvitto,kalla}.ts` | flytta och dela. `journaledDraw`, `RandomPortError`, `rngReceipt` och `digest` går till `kvitto.ts`, som inte läser `process.env`. Spärren mot frö i produktion (rad 42) följer `kalla.ts`. |
| 2 | Regler och runda | `BJ/core.mjs`, `BJ/round.mjs`, `packages/shared/blackjack-shoe-rules.mjs` | `spel/blackjack/karna/{regler,runda,sko}.ts` | flytta; slumpen skickas redan in, och importen på rad 10 i `core.mjs` pekas mot `kvitto.ts` |
| 2 | Skobeviset | `BJ/shoe-proof.mjs` | `spel/blackjack/karna/skobevis.ts` | flytta; `digest` läses ur `grund/slump/kvitto.ts`, som även revisionskedjan läser |
| 2 | Gränser och tider | `packages/presentation/contracts/room-game-config.mjs:1-14` | `spel/blackjack/kontrakt/{granser,tider}.ts` | bind om; `lead_ms` och `card_ms` finns inte i filen. De fick provtal i etapp 4 och räknade tal i 5.1 F8 |
| 3 | Saldo, reservation, journal | `BJ/table/postgres-wallet.mjs`; `WalletDenied` och `ledgerKey` ur `BJ/table/ports.mjs` | `grund/planbok` | bind om; egna feltyper i stället för bordets (rad 2 och 5). Koordinatorn importerar dem härifrån, annars blir "för lite saldo" ett internt fel (`BJ/table/coordinator.mjs:881-882`). Ett prov per nekat fall. |
| 3 | Avräkningen | `services/game/storage/async-player-results.mjs` | `grund/planbok` | skriv om till rader i `settlements`, i hela ören från början |
| 3 | Spelarens konto och bolag | `packages/storage/server/{player-administration,player-operator}.mjs`, `services/game/studio/studio-game-commands.mjs` | `grund/planbok` och databasfunktionerna | skriv om. `apps/admin/lib/studio-game-authority.mjs` och `packages/shared/studio-game-command.mjs` raderas, eftersom databasfunktionerna ersätter de signerade kommandona. |
| 3 | Historik och bolagets rapport | `services/game/player/player-history.mjs`, `apps/admin/lib/partner-game-readout.mjs` | `grund/planbok` | bind om; beloppen läses ur `settlements` |
| 4 | Spelarens inloggning | `services/game/storage/async-player-auth.mjs`, `services/game/public/player-account-rules.mjs` | `grund/konton` | bind om den första, flytta den andra; försökstaket (rad 67 och 79 i den första) flyttas till databasen |
| 4 | Prövning under lås | `services/game/storage/shared-command-auth.mjs` | `grund/konton` | skriv om; låsordningen och omläsningen är facit |
| 4 | Scouts inloggning och roller | `packages/studio-access/{studio-native-auth,studio-access-policy,account-role,studio-scope,display-name}.mjs`, `packages/studio-access/server/{bo-auth-epoch,craig-identity}.mjs`, `apps/admin/lib/studio-admin-accounts.mjs` | `grund/konton` | skriv om, utom `display-name` som flyttas och `studio-admin-accounts` som binds om; en session är en rad. Epok, roller och felkoder följer med. |
| 4 | Namn, lösenord, mejl, ursprung | `packages/studio-access/server/account-credentials.mjs`, `apps/admin/lib/{studio-native-auth-actions,studio-native-request,studio-native-mail}.mjs` | `grund/konton` | bind om |
| 4 | Admins startfil | `apps/admin/lib/studio-native-runtime.mjs` | `grund/konton`, `grund/databas` | upplöses; resten skrivs inte igen |
| 4 | Behörighet och journalens handlingar | `packages/studio-access/server/partner-access-policy.mjs`, `apps/admin/lib/{partner-workspace-access,operator-audit-context}.mjs`, `packages/operators/server/operator-audit-actions.mjs` | `grund/bolag` | bind om; den sista skrivs om |
| 4 | Bolagets session | `apps/admin/lib/partner-session.mjs` | `grund/konton`, `grund/bolag` | skriv om |
| 4 | Bolag, team, journal, bolagets adress | `packages/operators/server/operator-store.mjs`, `apps/admin/lib/{partner-team-api,operator-accounts,operator-admin-api}.mjs`, `packages/navigation/{operator-slug,operator-entry}.mjs` | `grund/bolag` | skriv om den första, bind om de tre i `apps/admin/lib`, flytta de två sista |
| 4 | Spelarens profil | `services/game/player/{player-profile,player-surface}.mjs` | `grund/konton` | bind om |
| 5 | Spel och spelversion | `packages/operators/server/{operator-store,operator-portal-store}.mjs`, `apps/admin/lib/{partner-table-api,partner-assignment}.mjs` | `grund/publicering` | skriv om; kraven U1 till U7 i skyddsnätet är facit |
| 5 | Lobbyns lista och spelbordets adress | `packages/operators/server/public-rooms.mjs`, `services/game/operators/{public-operators,public-operator-rooms,table-address-api}.mjs`, `packages/navigation/table-address.mjs`, `packages/shared/table-address-name.mjs` | `grund/publicering` | skriv om `public-rooms` och `table-address-api`, bind om `public-operators` och `public-operator-rooms`, flytta de två sista |
| 5 | Filer med behörighet | `packages/studio-registry/server/{blob-reader,private-media-contract,private-media-revalidation}.mjs` | `grund/filer` | bind om, bind om, flytta |
| 6 | Portar och fel | `BJ/table/ports.mjs` | `grund/spelbord` | bind om; plånbokens fel och nyckel är redan i `grund/planbok` |
| 6 | Lagringen | `BJ/table/postgres-store.mjs` | `grund/spelbord` | bind om; skornas SQL (rad 239–252) stannar här bakom porten. Bara urvalet på rad 197 och tidskontrollen på rad 319 går till `spel/blackjack/spelbord`. |
| 6 | Klocka och körning | `BJ/table/postgres-runtime.mjs` | `grund/spelbord` | bind om; koordinatorn som förval (rad 2 och 57) tas bort |
| 6 | Revisionskedjan | `BJ/table/audit-chain.mjs` | `grund/spelbord`; `shoeClosingEvidence` (rad 32) och `SHOE_RESERVE_POLICY` (rad 6) till `spel/blackjack/spelbord` | bind om; `digest` ur `kvitto.ts`, och ett prov att gammal och ny kod ger samma hash |
| 6 | Koordinatorn | `BJ/table/coordinator.mjs` | `spel/blackjack/spelbord/koordinator.ts` | bind om; klipp rad 11–13, 147–165, 172–191, 195–200, anropet på 216 och `acknowledgeDealerPlayback` (449–469, 968). Rad 192 blir `cfg.leadMs + draws * cfg.cardMs`. |
| 6 | Spelhändelserna | `services/game/presentation/partner-presentation.mjs` | `spel/blackjack/kontrakt/handelser.ts` | bind om |
| 6 | Utkorg och mottagare | `BJ/presentation/{outbox-presentation,postgres-receiver}.mjs` | översättaren till `spel/blackjack/spelbord`, mottagaren till `grund/spelbord` | bind om; mottagaren får översättaren som argument, och filmdelen (rad 7 och 28–31 i den första) klipps. Tas bort i en egen PR i steg 8. |
| 6 | Skobeviset för chef och bolag | `apps/admin/lib/shared-table-proof-readout.mjs` | läsningen i `grund/spelbord`, prövningen i `spel/blackjack/spelbord`, rutten i `tjanster/spelserver` | skriv om; webben får inte läsa skon |
| 7 | Kommandon och återanslutning | `ROOM/{shared-room-command,shared-room-command-contract}.mjs`, `packages/presentation/contracts/shared-room-replay.mjs` | den första till `tjanster/spelserver/kanal`, de andra till `spel/blackjack/kontrakt` | bind om den första (kravet på blackjack, rad 118), flytta de andra |
| 7 | Dörrvakt och adresser | `ROOM/shared-room-{upgrade,http,origins}.mjs` | `tjanster/spelserver/kanal` | bind om |
| 7 | Bordets kanal | `ROOM/shared-room-channel.mjs` | `tjanster/spelserver/kanal`; formen och urvalet av vad spelaren får se (rad 52 och 68, `projectSharedRoomSnapshot`) till `spel/blackjack/kontrakt/{lage,handelser}.ts` | bind om; chatt och tal (rad 1–3) bort. Kanalen når urvalet genom `spellista.ts`, och provet av det dolda kortet följer med. |
| 7 | Tillträde till bordet | `ROOM/shared-room-access.mjs`, `services/game/access/partner-operator.mjs` | `tjanster/spelserver/kanal`, `grund/bolag` | skriv om; spelarens bolag är spelets bolag eller Scout, båda är aktiva och valutan är densamma |
| 7 | Bordets tjänst | `ROOM/shared-room-service.mjs` | `tjanster/spelserver/kanal` | skriv om; ett fel i svaret får inte längre rulla tillbaka rundan (rad 245–246) |
| 7 | Ingången per bord | `ROOM/shared-room-entry.mjs` | bordssidan i `ytor/webb` | ersätts; kravet att servern väljer bordet följer med |
| 7 | Startfilen | `services/game/server.mjs` | `tjanster/spelserver/start.ts` | skriv om till en enda process, som svarar med sin commit och kärnans avtryck (`coreSha`) |
| 7 | Avstängning och uppkoppling | `services/game/graceful-shutdown.mjs`, `services/game/http/game-upgrade-dispatcher.mjs` | `tjanster/spelserver` | flytta, bind om |
| 7 | Realtidskanalen | `apps/speech/{server,service}.mjs`, `packages/server-transport/` | `tjanster/realtidskanal`, `grund/ingress` | flytta `server.mjs` och `server-transport/configuration.mjs`, bind om resten; talets vägar bort i samma PR på alla ställen som läser dem |
| 7 | Container, ingress och inställningar | `ops/cloud/{gateway,vercel-ingress,access-check,container-entry,start,process-group,config,child-diagnostics}.mjs`, `ops/cloud/Dockerfile.game`; `backendPlatformPath` och `platformBackendHeaders` ur `packages/navigation/server/platform-routing.mjs` | `grund/ingress`, `tjanster/spelserver` | bind om signaturkontrollen och vägarna; av `process-group` behålls bara `closeGateway`. Inställningar, loggfilter och image skrivs om. |
| 8 | Hela ören på saldo och journal, kedja per bord, utkorgen bort, ny låsordning | det som flyttades i 1, 3 och 6 | samma mappar | fyra PR:er, en ändring i varje. Kedjans lås (`BJ/table/postgres-store.mjs:166`) faller med kedjan. Den fjärde tar bort de globala låsen (samma fil rad 160 och `repository.mjs:88-89`), inför ordningen i [datamodellen](malbild/datamodell.md) avsnitt 3, med båda bolagen i första steget när spelarens och spelets bolag är olika, och skriver om låsproven (Bedömning). |

- De fyra prov som kräver att visningen rullar tillbaka rundan (`test/blackjack/blackjack-table.mjs:306, 321, 333, 1037`) vänds i samma PR som koordinatorn.
- Klart när: ett skript spelar en hel hand mot den nya spelservern på Render, handen finns kvar efter en omstart, och alla prov av pengar, samtidighet och bolagsgränser är gröna. Webbens sidor finns inte än. Skriptet använder därför koden i `grund/` med rollerna `webb` och `studio`, skapar ett provbolag med konto, scen och spel, signerar sina anrop själv och stänger bolaget efteråt (Bedömning).

**Etapp 5, ytorna.**
1. Först återläses säkerhetskopian av games (`ef1210e`) till en egen arbetsmapp, och games egna prov körs där. Sedan bakas en docka ur kopian, eftersom det aldrig har gjorts på den versionen. Ingen arbetar i själva kopian. Spåren kommer sedan 30 december ur ägarens rörelsepaket, som ligger utanför Git (5.1 F14). Koden läses sedan 29 december ur en nyare fryst kopia (`4819a13`). Sedan byggs formaten i `innehall/` och `visning/scen3d`, lätt docka och bakning, mätta på telefon. Bakningen körs som ett kommando på utvecklarens dator tills dealerworkern finns (Bedömning).
   - Ett kommando läser in startinnehållet: den neutrala dockan ur games (ingen grunddocka tas från casino), casinos grå studiobord och dealerstol, de åtta rummen, standard-1 och en scen som tilldelas Scout och ett provbolag. Ett rum läses bara in om dess källa och licens är kända; det är inte kontrollerat för alla åtta. Ingen docka av en verklig person laddas upp före etapp 6.
2. Spelarens webb: inloggning, entré, lobby och spelbordets klient. I `services/game/public/` binds `shared-room-{client,controller,layout}.mjs`, `blackjack-entry.mjs` och `presentation-startup.mjs` om, `shared-room-{command-client,shortcuts,waiting}.mjs` och `abort-signals.mjs` flyttas, och `shared-room-{app,view}.mjs` skrivs om, alla till `spel/blackjack/klient`. Av `packages/navigation/` går bara omdirigeringen mellan sidor till `ytor/webb`; resten flyttades i etapp 4.
3. Bolagets yta, sedan chefens översikt. Facit för bolagets yta är `apps/admin/components/{partner,portal}/` och `apps/admin/lib/{partner-data,partner-table-api}.mjs`, och för chefens `apps/admin/components/admin/` (med `lib/economy-journal.mjs`) och `apps/admin/app/admin/`. Sättet per fil står i [flyttlistan](flyttlista/LISTA.md).
- Tre tillägg från underlagen: kartan byggs för läsning och uppspelning i 5.1 (PR 5d och 5e) och blir skrivbar i etapp 6, regeln för kort 2 till 7 är en egen leverans före F10 (5.1 F13), och spelarens val av bakgrund och bord är en egen PR, 5.2 PR 6b. Efter ägarens svar 30 december får *Nytt spel* dessutom tre rader med bilder, dealer, bakgrund och bord: en liten uppföljning efter led 5.0 [6a, F2, 6b], som byggs med att bolaget väljer en scen.
- Klart när: ett bolag väljer dealer, bakgrund och bord och publicerar ett spel, en spelare spelar en hand mot den neutrala dockan i 3D på dator och telefon, chefen ser rätt belopp per valuta, och spelet går att spela med 3D-filen blockerad.

**Etapp 6, studion.** Ordningen är scen och publicering (steg 4 och 5), sedan rörelser (steg 3), sedan dealerworkern med docka och input (steg 2 och 1). Samtycke och full radering är klara före den första uppladdningen. Förplanen är [PLAN-6](etapp-6/PLAN-6.md), och vågorna och kedjorna står i [dorrar-6](etapp-6/dorrar-6.md), avsnitt 5. Facit för kön är `services/studio-worker/lib/queue.mjs`, `packages/studio-registry/server/studio-jobs-contract.mjs` och `apps/admin/lib/studio-jobs-store.mjs`: ett betalt jobb startas bara en gång, och två klick ger ett jobb.

| Nr | Leverans | PR:er | Rader (skattat) |
|---:|---|---:|---:|
| 6.1 | Spara, låsa och lägga ut en scen. *Lägg ut* tilldelar och låser av sig självt. Läggs scenen ut igen skriver samma transaktion en ny spelversion för varje spel som använder den, så att spelen följer med vid nästa runda. En återkallad scen stoppar bara nya val. Chefens *Lägg till* tas bort när *Lägg ut* finns. Bakgrunder och bord läggs till i biblioteket. | 10 | 5 950 |
| 6.2 | Kartan blir skrivbar: förval, välj bort, skriv direktiv på kortet, dra klipp och radera, med den gemensamma spärren mot att ett spel använder klippet. Ett klipp som en låst scenversion använder raderas inte utan dras tillbaka. Valen följer med ett nytt rörelsepaket. | 8 | 5 750 |
| 6.3 | Samtycke och full radering. Sedan *Ta emot en färdig docka* och filmdealer utan docka. Referensbilderna ingår i överlämningen. | 10 | 7 600 |
| 6.4 | Jobb: lätta varianter, bakning, film av dockan, punktbeställning och variant, med ett gemensamt beställningsnummer. | 10 | 8 150 |
| 6.5 | Ladda upp en tagning och kapa den vid ankarna. Grön film till spelarens format: friläggning, mask och kortspår. Kort 2 till 7 räknas fram ur film med casinos efterarbete. Där ingår `kortfoljd.ts`, som därför följer med. | 11 | 5 490 |
| 6.6 | Finlira: justera händer, armbågar och blick. | 6 | 3 550 |
| 6.7 | Skapa dealer: skelett av en färdig 3D-yta först, sedan underlag och köp. Studions första sida och att ta bort en dealer hör också hit. Den klickbara visningen (6.7-0) går i våg 0. | 18 | 10 050 |
| 6.8 | Först ett prov utan kostnad: samma giv på person A:s docka i gammal och ny version av games, bredvid varandra, lokalt. Sedan ankarbilder och köp av genererad film, med tabeller för ankarbild och tagning. Varje köp kräver ägarens ja, med skattad kostnad, och kommer efter samtycke och full radering. Skarvprovet T1 och T2 är det första som köps. | 6 | 2 520 |
| – | Senare, efter 6.8: bolaget skapar en egen dealer. *Skapa dealer* öppnas då för bolagets utvecklare, och dealern blir en scen som bara det bolaget är tilldelat (avsnitt 5). | – | – |

- **Omfånget är 79 PR:er och omkring 49 600 rader med prov (skattat).** 44 av dem syns för ägaren, och 35 är förarbeten. I summan ingår 500 rader för rättningar. Flyttad Python, omkring 8 350 rader (mätt), ligger utanför. Det är 2,8 gånger det tal som stod här förut, omkring 17 900 rader (skattat). Av 6.8 kan allt utom 6.8-1 vänta utan att något annat stannar. Därefter kommer varianter vid en händelse, och regissören utifrån.
- **Fyra stopp är hela i sig.** Talen räknas från början av etappen, och raderna är skattade:

| Stopp | Vad ägaren kan göra | PR:er | Rader |
|---|---|---:|---:|
| A. *Lägg ut* | Sätta ihop en scen, spara den och lägga ut den till Scout och bolagen | 5 | 3 950 |
| B. Minsta versionen | Också lämna in en färdig docka, välja, skriva direktiv och radera på kartan, ta bort en dealer och radera en person helt | 32 | 22 200 |
| C. Allt utan köp | Också beställa klipp och varianter, ladda upp film, finlira och bygga en dealer | 72 | 45 520 |
| D. Allt | Också köpa bilder, yta och film | 79 | 49 560 |

- **B saknar tre saker som ägaren har bett om:** beställa ett klipp, varianter och bygga en dealer. De byggs direkt efter B och stryks bara av ägaren. En dealer på film kommer i stopp C.
- **Vågen 0 väntar inte på etapp 4 och 5:** 18 PR:er, omkring 9 700 rader (skattat). Först går de två som syns för ägaren: 6.8-1 (rörelseprovet) och 6.7-0 (den klickbara visningen av studion).
- **Regissören utifrån (ledarens avgörande 30 december).** Det är en dörr, vare sig Sprites 2 eller OpenClaw sitter bakom den. Den som sitter där är dealerns personlighet i chatten: den minns spelare, ser det dörren visar (spelarens visningsnamn, saldo och bordets läge så som spelarna ser det), väljer ibland variant av ett klipp och väljer repliker. Den väljer bara bland varianterna och replikerna i den låsta scenversionen. Den påverkar aldrig utfall eller saldo och ser aldrig skon. En regissör som saknas eller är långsam försenar aldrig rundan: förvalet är en slumpad variant. I etapp 5 byggs bara sömmen: valet av variant är en funktion med slumpen som förval. Dörren och minnet byggs efter etapp 6, och då avgörs vilken tjänst som sitter bakom.
- **Sprites 2 sitter bakom dörren (ägarens besked och ledarens avgörande 2 januari).** Tjänsten heter Sprites och bor i en enda mapp, `tjanster/sprites`. Den äger sitt eget på maskinens disk: AI:n som svarar i chatten, rösten, munnen, en egen bank av talklipp, cache och minne. Den får därmed säga egna meningar och spela egna talklipp i vilan, som ett lager ovanpå den låsta scenversionen, som den aldrig ändrar. Bara spelservern frågar den, och den når aldrig databasen. Ägaren avgjorde samma dag vad dörren visar: spelarnas visningsnamn, saldon och insatser vid bordet, korten som har visats och en kort historik (högst tio avgjorda händer per spelare, och sittningens summa). Allt är läsrätt. Minnet knyts till bolag, dealer och spelarens referens, raderas 30 dagar efter spelarens senaste besök hos dealern och går att radera tidigare: spelaren ber själv om det med kommandot `glom` i spelserverns kanal, för en dealer eller helt, och spelservern för begäran vidare tills Sprites har svarat. Ett svar i chatten kommer som text först, sedan ljud och sist mun, och en sen del hoppas över. Formerna står i [kontraktet](../tjanster/sprites/kontrakt.ts). Spelservern skickar bordsbilden och glömskan när `SPRITES_ADRESS` är satt, och båda är avstängda tills tjänsten är utrullad. Resten av avgörandet från 30 december står kvar: Sprites påverkar aldrig utfall eller saldo, ser aldrig skon, det dolda kortet eller ett kort som inte har visats, och rundan väntar aldrig.
- Klart när: en utvecklare går från underlag till ett utlagt spel utan att ändra kod, ett bolag kan publicera ett eget spel med samma scen, och en person har raderats helt på prov.

**Etapp 7, drift.** De gamla tjänsterna, lagren och hemligheterna raderas (GPU-workern och nycklarna till RunPod står kvar tills vidare), och en återställning av databasen provas. Steget *databasen döps om* är struket: produkten fick 31 december en ny databas som redan heter `scoutgaming`, och den gamla är raderad.
- **Läget 2 januari:** etappen är klar. De två sista tjänsterna, `croupier-lab-director` och `croupier-lab-openclaw`, är raderade, mejlets gamla avsändarnamn är borttaget och de fyra raderna i koden är inne. Nycklarna hos fyra leverantörer återanvänds och återkallas inte (ägaren, 2 januari). Återställningen är provad och en hand är spelad online efter raderingen. Rad för rad står det i [protokollet](PROTOKOLL.md), under Etapper, 7.
- Klart när: en hand är spelad online efter raderingen och ingen gammal tjänst kostar något, utom GPU-workern, som ägaren behåller.

**Etapp 8, slutstädning.** Driftregistret flyttas till `tjanster/DRIFT.md`, `nystart/` raderas och undantagen i kontrollerna tas bort.
- Klart när: `verktyg/` inte har några undantag kvar och README beskriver trädet som det blev.

## 13. Risker

Den största risken är telefonen, och den prövas först. Sannolikhet och följd är skattningar från 1 till 5.

| Nr | Risk | Sannolikhet | Följd | Det här görs |
|---|---|---:|---:|---|
| 1 | En 3D-dealer är för tung för en vanlig telefon | 3 | 5 | En dator med strypt processor klarade 60 bilder per sekund, men grafikkortet ströps inte ([telefonprov.md](malbild/telefonprov.md)). En enkel telefon skattas till 9 till 27 bilder per sekund med skugga och över 30 utan. En riktig telefon provas före spelbordets klient. Reserven är läget utan skuggor och med lägre upplösning, och sist en stillbild av dealern. |
| 2 | Rörelser och filmklipp används i skarp drift innan de kommersiella rättigheterna är bedömda. Det gäller cirka 159 av 215 spår. | 2 | 5 | Ursprunget sparas i tre led: referensmaterial, bearbetade rörelsedata och eget slutresultat (avsnitt 8). Bedömningen görs för sig inför skarp publicering och bromsar inte bygget (ägaren 29 december). Tills dess är allt demokrediter. |
| 3 | Pengakoden ändras mer än planerat: tabellnamn, kolumner och ören | 3 | 5 | Facit först, en ändring per PR, riktig PostgreSQL på varje PR och prov som setts falla. |
| 4 | Kedjan docka, lätt docka och bakade rörelser håller inte ihop. Händer och kort hamnar fel. Riggningen kan dessutom placera fingerleder fel på en ny person ([games-delta](malbild/games-delta.md), avsnitt 5). | 3 | 4 | En docka körs hela vägen i början av etapp 5, och händerna jämförs med den tunga. I studions steg 2 prövar en kontroll ledernas lägen, och en människa godkänner händerna innan dockan bakas. |
| 5 | Ett skyddat beteende raderas utan att någon märker det | 3 | 4 | Importkontrollen, motläsningen av slutdomarna, raderingskontrollen som öppnade varje fil som raderas genom ett gruppbeslut, och kravlistorna i skyddsnätet och [KRAV.md](slutdomar/KRAV.md). |
| 6 | Vercel hittar inte låsfilen i roten, eller tar inte emot realtidskanalen | 1 | 3 | Avklarad 29 december: förhandsbygget byggde båda tjänsterna, och efter mergen visar den publika adressen sidan och hälsosvaret har rätt commit. |
| 7 | Riggkedjan fungerar inte på Linux: Blender, MediaPipe och två Python-miljöer | 4 | 3 | Containern byggs som ett eget prov redan under etapp 5. Tills dess görs dockor lokalt. |
| 8 | Ansikten hamnar i det publika repot, eller går inte att radera | 2 | 5 | Privat lager, spärr mot filtyper, samtycke före uppladdning och radering som eget prov. |
| 9 | Games ändras medan vi flyttar. Ändringen efter kopian rörde 61 filer: ny viloställning, nya handprofiler och en fjärde animation. | 4 | 3 | Intaget låses till säkerhetskopian (`ef1210e`). Formaten har redan fälten som den nyare versionen behöver, och det ägaren gör efter kopian tas in som egna uppdrag. Kopian saknar alltså dagens sista ändringar tills han säger till. *Sedan 29 december sen natt läses koden ur `4819a13`. Sedan 30 december kommer rörelserna ur ägarens rörelsepaket, som tas in på nytt med ett kommando.* |

## 14. Beslut

Ägarens beslut går först, sedan ledarens. Säger ägaren annat ändras målbilden. Hela listan står i [PROTOKOLL.md](PROTOKOLL.md); där protokollet säger något annat gäller det här avsnittet.

**Ägarens beslut**
- Scoutgaming är huvudplattformen; casino och games är källor. Allt arbete går till `main`.
- Inloggningen väljer chef eller utvecklare. Studion bygger en dealer i fem steg. Bolaget har en enklare yta, där det loggar in och publicerar ett spel för sina spelare.
- Kopplingsschemat kommer från scoutgaming (databaser, mejl och tjänsternas kopplingar) och utseendet från casino. Navigeringen för den som är inloggad ritas nytt och efterliknar inte gamla admin (ägaren 31 december). TypeScript är standard.
- Tal och AI-dealer är inte med, och scoutgamings gamla filmkedja raderas. Filmklipp kommer tillbaka på casinos sätt, i scenytan (se sista punkten). Solobordet raderas och delat bord är enda flödet. Blackjack byggs först.
- En speltyp per mapp och ett innehållsslag per mapp, alla med samma inre form. Trettonkort och sten, sax, påse tas in som `spel/tretton` och `spel/sten` efter första handen (ägaren 31 december).
- Nästan alla prov och hela CI görs om. Alla regler skrivs om från grunden.
- Rörelsestandarden är nivåerna. Den är neutral till namnet, och fler standarder kan komma.
- Ny, tom databas. Neon och Blob är tömda. Helt nya resurser för databas, lagring och spelserver får skapas i stället för de gamla, och ledaren säger till före (ägaren 31 december). Inga arbetskopior i projektmappen.
- Scouts spelare får spela vid andra bolags bord.
- Bara ägaren ändrar `main` i nuläget.
- Games tas ur säkerhetskopian. Det ägaren förbättrar i games efter den läggs in senare. *Ändrat 29 december sen natt: han pekade på games för den bästa logiken om klippen, och koden läses nu ur en ny fryst kopia på `4819a13`. `material/` läses ur säkerhetskopian.*
- Ja till trädet i avsnitt 2 och de tio reglerna i avsnitt 4 (29 december, sent).
- Steg 4 i studion blir en yta som binder ihop casinos studio med scenen. Där väljs bakgrunder (även den gröna och studions), bord, sko och slask. Där spelas filmklipp som sätts ihop efter kortens logik, som byggs ut, och där kan utvecklaren sätta in sin GLB och spela den. Ledaren har fria händer i utformningen. Ägarens ord och ledarens tolkning står i [protokollet](PROTOKOLL.md).
- Den publicerade scenversionen avgör om spelaren möter film eller GLB. Båda går på samma spelhändelser, kortlogik, rörelseschema och ankare.
- Rörelsernas ursprung sparas för spårbarhet i tre led: referensmaterial, bearbetade rörelsedata och eget slutresultat. Kommersiella rättigheter bedöms för sig inför skarp publicering.
- Git-historiken skrivs inte om i det här skedet. Den nya namnstandarden gäller framåt.
- Tre kvalitetskrav gäller scenen (avsnitt 10), och ett isolerat prov på Vercel görs före stommens merge.
- Kopplingen mellan bakgrund, bord, dealer och bolag ska bli mycket lättare än i det gamla repot, som var "en väldigt bökig, krånglig, svårförstådd och ointuitiv lösning". "Det går att göra tusen gånger lättare, och jag hoppas att du försöker se till att det blir mycket lättare." Ledarens sex regler står i [scen-och-bolag](malbild/scen-och-bolag.md).
- Utvecklarens app har två avdelningar, *Skapa dealer* och *Studion*: "Jag gillar dina förslag med en app med två avdelningar!"
- Nivå 1 till 3 i games är grunden (30 december). Fler nivåer och klipp, och hur de sätts samman, ser han över: "i stort sett" blir det de fyra nivåerna, "men med lite avvikelser". Logiken som ger omkring hälften fler klipp ur redan filmade klipp ska vara med.
- Bolaget väljer i början dealer, bakgrund och bord, kanske några småval. Inom kort ska bolaget också kunna skapa en egen dealer (30 december).
- Kostnaden för tjänsterna på Render är "inga problem så länge saker blir bra" (30 december). Ledarens tillämpning: spelservern har hans ja, som täcker tjänsten, dess miljövariabler och den första utrullningen. Orden gäller Render i stort, också dealerworkern, men att skapa den kräver hans ja då.
- Mejl finns troligen redan, genom Resend. Det är inte läst mot tjänsten.
- Granskningen behöver inte ha tre kritiker på allt (30 december).
- `moving-gpu-worker` raderas inte. Ledarens tolkning är att hela GPU-kedjan står kvar, också provplatsen för munrörelser, tills han säger annat (avsnitt 11). Han sa 30 december att nedstängningen av det som talet använder är pausad tills han säger till. Pausen gäller bara den kedjan.
- Nivå 1 till 3 lämnades 30 december som ett rörelsepaket ur games: filmer, skarvposer och rörelsespår. Rörelsefilerna kommer att ändras mycket framöver. Ledarens tillämpning: paketet tas in med ett kommando, utan fasta antal, och i Git ligger bara en lista och ett kvitto ([rorelsepaketet](etapp-5/rorelsepaketet.md)).

**Ledarens avgöranden**

| Fråga | Val | Vem sa annat |
|---|---|---|
| Vilket träd, och rotmappar för `paket` eller `kontrakt`? | Produktens skal med ägarens ord, driftens lösningar och gränsernas kontroll. Varje kontrakt ligger hos sin ägare, inte i roten. | Två av tre domare satte driften först; driften, gränserna och dom-flytten ville ha en rotmapp |
| Måste Scout godkänna bolagets spel? | Nej. Scout tilldelar scenen genom *Lägg ut*, bolaget publicerar direkt, och Scout kan pausa (`paused_by`). Det är ledarens förval. | Ägaren sa delvis annat 10 november och kan ändra det |
| Hur kopplas scen, bolag och spel? | Sex regler ([scen-och-bolag](malbild/scen-och-bolag.md)): scenen är ett färdigt paket, utvecklaren trycker *Lägg ut* en gång, bolaget väljer dealer, bakgrund och bord var för sig och trycker *Publicera*, spelen följer scenen vid nästa runda, spelaren byter bakgrund och bord själv, och inga versioner, id:n eller filnamn syns. | Planerna: tilldelning som eget steg hos chefen, ett tryck per spel när scenen ändras, och spelarens val uppskjutet. Reglernas första lydelse 30 december lät bolaget välja en hel scen; ägaren svarade samma dag att bolaget väljer dealer, bakgrund och bord. |
| Hur når en ändrad scen spelen? | När scenen läggs ut igen skriver samma transaktion en ny spelversion för varje spel som använder den, med bolagets egna val oförändrade, utom bordet när en ny film kräver en annan form (avsnitt 5). Det byggs i etapp 6 tillsammans med *Lägg ut*, och inga dörrar i etapp 4 ändras. Undantag 30 december: 6.1-F3 låter publiceringens dörr öppna ett nytt spel och lägger till en kolumn för bolagets eget bord. | Frågan stod öppen i förplanen för etapp 4 ([dorrar](etapp-4/dorrar.md), avsnitt 2.9) |
| Får ett schema eller en bakning som en låst scen pekar på få nya rader? | Nej. Det låsta är fast, och fler rörelser eller klipp ger en ny version under huven (avsnitt 8). | Den externa granskningen 30 december fann luckan |
| Hur stor är etapp 6, och var går det att stanna? | 79 PR:er och omkring 49 600 rader (skattat), med fyra stopp (avsnitt 12) | Målbilden: omkring 17 900 rader och inga stopp |
| Hur många Next-appar? | Två: webb och studio. Studion får ett eget Vercel-projekt och har två avdelningar i samma app. | Produkten ville ha fyra. Målbilden sa först samma projekt som webben. |
| Hur tillverkas klippen? | Med [klippmetoden](malbild/klippmetoden.md) (avsnitt 8). Inga fasta antal: planer och prov räknar mot den intagna listan. Överlapp är inget krav. | Planerna skrev ut 69 handlingar, 72 klippkort, 183 klipp och 124 kortplatser som bestämda. Scenytan satte högst 25 sekunder för alla dealrar. |
| Följer `kortfoljd.ts` med från casino? | Ja. 6.5 behöver den för att räkna fram kort 2 till 7 ur film. | Scenytan: nej |
| Hur många granskare per PR? | En är förval. Två används för pengar och behörighet. | Körfilerna hade tre |
| Scen eller konfiguration? | Scen i kod och tabeller | Produkten |
| Databasens scheman och roller? | Datamodellens fem scheman, med ägaren per tabell i `granser.json`. En roll per del som kör. | Produkten, gränserna och ägardomen: ett schema per mapp. Frysningen och datamodellen: en gemensam roll. |
| Var skrivs vem som läser vem? | `granser.json`, som jämförs med paketen | dom-agenterna ville bara ha paketens egna filer |
| Var ligger saldot? | På spelarraden, som i dag | Gränserna |
| Vem loggar in spelaren? | Webben. Spelservern läser bara sessionen. | Produkten, gränserna |
| Vad betyder det att Scouts spelare får spela hos andra bolag? | Scouts lobby visar alla bolags spel. Ett annat bolags spelare spelar bara hos sitt eget bolag. Avräkningen sparar båda bolagen, rapporten räknas på spelets bolag, och spelet måste gå i spelarens valuta. | Utkastet byggde för nej; ägaren sa ja |
| Spärr mellan chef och utvecklare? | Ingen. Det är ett konto med två vyer. | – |
| Hur skapar och spärrar webben en spelare? | Med två databasfunktioner, som i datamodellen | Skyddsnätet (I8): signerade kommandon till motorn |
| PostgreSQL i CI, och grenvakten? | Version 18, startad av `prov/databas`. Grenvaktens regel står direkt i flödet, utan hjälpfiler. | Skyddsnätet: 16. TypeScript-underlaget: en tjänstecontainer. Frysningen: hjälpfiler. |
| Utkorg, kedja, ören och låsordning? | Flytta först, byt sedan i fyra egna PR:er | Datamodellen ville byta direkt |
| Var bor bordets tider? | I speltypens kontrakt, kopierade till spelversionen vid publicering | Datamodellen: i rörelseschemat |
| Var räknas rörelsen ut? | Bakas per docka i dealerworkern | Gränserna: i spelarens webbläsare |
| Var kommer nya rörelser ifrån? | Uppladdade spår och justeringar i studion | Protokollet: casinos rörelseeditor, som bara ordnar färdiga klipp (`casino: dockan/rorelseeditor/README.md:3`) |
| Var ligger studion, och skrivs riggkedjan om till TypeScript? | I scoutgaming, som egen app med två avdelningar. Cirka 14 000 rader Python är kvar, bara i dealerworkern. | Ägaren talade om en egen mapp eller ett delvis eget repo |
| Frysa produktionen till etapp 7? | Nej, allt är tömt. Varje etapp provas på den riktiga adressen. | Protokollet, frysningen |
| När kommer dockan in? | Lätt docka och bakning i etapp 5, dealerworkern i etapp 6 | Protokollet: allt i etapp 6 |

**Frågor till ägaren.** Ingen av dem stoppar arbetet. Förvalet byggs tills han svarar. Listan står bara här: protokollet länkar hit och har ingen egen kopia. Fråga 1 till 6 är besvarade 30 december, fråga 18 är avgjord 31 december och fråga 20 är besvarad 1 januari. De står i tabellen nedan. De öppna frågorna behåller sina nummer, och det är de numren som de andra dokumenten pekar på.

7. Får stadiet TILLBAKA och klipp som slutar vid kortet strykas? Det ändrar hans beslut 2 december. Rörelsepaketet som han lämnade 30 december använder båda: ställningar där kortet just har lagts, och tre vägar hem därifrån. *Förval: de står kvar tills han har svarat.*
8. Bytet till den nyare kopian av games (`4819a13`) är ledarens tolkning av hans ord om var logiken finns. Är den rätt? *Förval: koden läses ur `4819a13`.*
9. Resten av telefonprovet: de två mindre formaten, 3D-proven och en enkel Android är inte mätta ([sidoprovet](etapp-5/sidoprov/telefon-resultat.md)). *Förval: bygget går vidare på det som är mätt.*
10. Ska GitHub få en regelsamling där bara ägaren uppdaterar `main`? *Förval: ingenting ändras tills han har svarat.*
11. Kan nästa rörelsepaket bära handling, mål, nivå och vad ett klipp är gjort ur som fält, och neutrala id:n? I dag läses de ur namnen. *Förval: en tabell i intaget följer paketets namn.*
12. Koden som byggde rörelsepaketet finns inte i någon fryst kopia av games. Fryser han games en gång till med den, eller ska paketet bära kortplatser och kamera som fält? *Förval: figurmodellen tas in på games `dbeffa6`, som paketet anger som sitt ursprung, och ett paket med flyttade kortplatser väntar utanför `main`.*
13. Marker, försäkringsmarker och hand 3 och 4 saknades i rörelsepaketet. *Avgjort 2 januari för hand 3 och 4: rörelserna kom med games-taggen `scoutgaming-2` och är inne (5.1 PR 5c). För marker och försäkringsmarker gäller reservtrappan, där dealern står kvar och eget lager visar resten.*
14. Ska paketets filmer, frilagda och omkodade, kunna visas för spelare, eller är de förlaga tills scoutgaming filmar dockan själv (5.1 PR 8)? *Förval: förlaga.*
15. Efter stopp B i etapp 6 (avsnitt 12), stanna eller fortsätta? *Förval: fortsätta med att beställa klipp, varianter och att bygga en dealer.*
16. Krävs en fil som bevis för en persons samtycke? *Förval: ja, till exempel ett foto av ett undertecknat papper.*
17. Vem får säga ja till köp i studion? *Förval: bara ägarens eget konto.*
18. Får bolagens spelnamn bytas om de bär namnet på en person som raderas? *Avgjord 31 december: ja, alla spel och utan kryssruta, se tabellen nedan.*
19. Får handmått ur två filmade förlagor användas? Rätten är oklar. *Förval: ja, och måtten byts utan ny kod om svaret är nej.*
20. Får dealerworkern skapas i molnet, för 25 till 85 USD i månaden (skattat)? Först när den finns och en påhittad person har raderats där tas en verklig persons filer emot. *Besvarad 1 januari: ja, se tabellen nedan.*

**Besvarade frågor**

| Fråga | Svar |
|---|---|
| Får rörelserna användas innan rättigheterna är klarlagda? | 29 december: de används under bygget, ursprunget sparas i tre led, och kommersiella rättigheter bedöms för sig inför skarp publicering. |
| Ska Director och OpenClaw stängas nu i stället för i etapp 7? | 29 december: ägaren har pausat dem. |
| Möter spelaren film eller GLB? | 29 december: den publicerade scenversionen avgör. |
| Räcker en app med två avdelningar, eller ska det vara två skilda projekt? | 30 december: en app. "Jag gillar dina förslag med en app med två avdelningar!" |
| Får spelservern skapas på Render, med ny månadskostnad? | 30 december: ja, "inga problem så länge saker blir bra". Ja:et täcker tjänsten, dess miljövariabler och den första utrullningen, som en åtgärd. Senare ändringar kräver nytt ja. |
| Behövs ett nytt konto hos en mejltjänst? | Nej. Mejl går troligen genom Resend. Det är inte läst mot tjänsten. |
| Fråga 1: vilka nivåer och grundklipp ska in från games? | 30 december: nivå 1 till 3, kanske de resterande eller andra klipp. Vilka de blir och hur de sätts samman ser ägaren över. Logiken som ger omkring hälften fler klipp ur redan filmade klipp ska vara med. Följd: nivå 1 till 3 i games är grunden, härledningen är leveransen 5.1 F13 (`harled.ts`), och planer och prov har inga fasta antal. |
| Fråga 2: ska köpt, genererad film finnas som metod? | 30 december: något förbud har aldrig funnits. Följd: köpt film är en metod bland andra. Varje köp kostar pengar och kräver ägarens ja när det är dags, med skattad kostnad. |
| Fråga 3: är skrivsättet för den läsbara raden rätt? | 30 december: ledaren bestämmer. Ägarens förslag: stadium, ingångsankare, placering, utgångsankare och vid behov bindestreck och ord, till exempel "-tappa-kort". Ledarens avgörande: `<STADIUM> <ingångsankare>-<placering>-<utgångsankare>[-<ord>]`. Grundklipp: `GIV A2.3-P2H1C1-A2.3`. Variant: `GIV A2.3-P2H1C1-A2.3-tappa-kort`. Snabbspåret med överlapp: `GIV A2M-P2H1C1-A2M`. Utan slutord är klippet grundklippet. Ordet är små bokstäver a–z, siffror och bindestreck, utan å, ä och ö. Strängen räknas ur klippets fält och skrivs aldrig för hand. Den är ett namn för människor, inte en nyckel. |
| Fråga 4: ska bakningen av rörelser flytta till Studion? | 30 december: ja. Bakningen körs som jobb från Studion, inte i games. |
| Fråga 5: vad är Sprites 2? | 30 december: den kan komma att ta över, och blir då mycket lik det OpenClaw var: en personlighet för dealern som man chattar med, som minns spelare, ser saldon, ibland väljer variant av ett klipp och väljer repliker. Följd: en dörr för en regissör utifrån. I etapp 5 byggs bara sömmen, och dörren och minnet byggs efter etapp 6 (avsnitt 12). |
| Fråga 6: ska ett bolag kunna sätta ihop en egen kombination av dealer, bakgrund och bord? | 30 december: ja. I början väljer bolaget dealer, bakgrund och bord, kanske några småval. Inom kort ska bolaget också kunna skapa en egen dealer. Följd: regel 3 och 5 har ny lydelse (avsnitt 5). |
| Fråga 18: får bolagens spelnamn bytas när en person raderas? | 31 december: ja. Följd: raderingen byter alltid namn och adress på varje spel som visar eller har visat personen, hos alla bolag och utan kryssruta (ledarens avgörande, databasfil `068`). |
| Fråga 20: får dealerworkern skapas i molnet? | 1 januari: ja. Den körs sedan samma dag, för omkring 26 USD i månaden (skattat ur listpriset). En verklig persons filer tas emot först när en påhittad person har raderats där. |
| Får de gamla resurserna raderas i etapp 7 utan ett ja per resurs? | 1 januari: ja, all radering i etappen. GPU-kedjan är undantagen. |
| Ägarens egen lapp: behövs casinos grunddocka? | 30 december: har inte games rörelsefiler som ger de flesta rörelserna billigare? Följd: ingen grunddocka tas från casino (avsnitt 8). |

**Ledarens förval.** Fem frågor fanns bara i underlagen. Ledaren har avgjort dem som förval, och de är inga frågor till ägaren. Han kan ändra dem.

| Fråga | Underlag | Förval |
|---|---|---|
| Är visningen snygg nog, och vad är fulast? | [studio-och-kort](malbild/studio-och-kort.md), avsnitt 9 | Som i underlaget: chefens sidor väntar tills ägaren har sett visningen, och allt annat byggs. |
| Ska ett klipp gå att radera medan ett spel använder det? | [studio-och-kort](malbild/studio-och-kort.md), avsnitt 9 | Nej. Ett klipp som en låst scenversion använder raderas inte. Det dras tillbaka: det väljs inte längre i nya versioner, och filen tas bort först när inget spel använder en scenversion som pekar på det. |
| Ska korten ligga som i games? | [klippmetoden](malbild/klippmetoden.md), avsnitt 11 | Som i underlaget: ja. Bordet, kameran och ringarna är casinos. |
| 1080p eller 4K? | [klippmetoden](malbild/klippmetoden.md), avsnitt 11 | 1080p. Skarvprovet T1 och T2 köps först, i 1080p (omkring 508 krediter, skattning). |
| Betyder "ny uppsättning" alla kort på platsen, den delade handen eller nästa dealer? | [klippmetoden](malbild/klippmetoden.md), avsnitt 11 | Som i underlaget: alla tre ([klippmetoden](malbild/klippmetoden.md), avsnitt 7). |

**Svar på den utomstående granskarens tre punkter**

| Punkt | Svar |
|---|---|
| Raderingsdomar som kom genom gruppbeslut ska kontrolleras före radering | Gjort, i två steg. De fristående motläsarna prövade 444 filer i stickprov. 50 höll inte fullt ut, vilket gav 15 ändrade domar och 47 ändrade sätt. Då var ändå 1 484 av de 2 264 raderingsdomarna bara gruppbeslut. Raderingskontrollen öppnade därför var och en av de 1 484. Ingen fil behövde bäras över, men 20 bar ett krav som bara fanns där; de står i [KRAV.md](slutdomar/KRAV.md). En maskin har dessutom läst alla importer: ingen fil som flyttas oförändrad läser en fil som raderas, och de 315 raderade filer som har en läsare är listade med läsarens sätt; listan finns i historiken (avsnitt 12, etapp 3). |
| Det delade bordets beroende av filmens tidsberäkning ska lösas innan filmkedjan försvinner | Koordinatorns läsning av filmbudgeten klipps (`BJ/table/coordinator.mjs:11-13`), och bordets tid räknas ur två tal i spelversionen (rad 192). Talen var provtal i etapp 4 och är räknade ur rörelserna sedan 5.1 F8 (avsnitt 8 och etapp 4, steg 2 och 6). |
| Frysningen ska provas, och en fungerande återgång behållas | Överspelat. Ägaren lät tömma databasen och lagren 29 december, så den gamla produkten går inte att starta och det finns inget bygge att frysa ([tomning.md](tomning.md)). Koden går att återställa från `09a3002b` och säkerhetskopian, men inte datat. |
