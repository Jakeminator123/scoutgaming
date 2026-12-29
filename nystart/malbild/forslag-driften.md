# Förslag: trädet efter det som körs

Förslaget har fem körbara enheter, en mapp per enhet i `enheter/`. Allt annat är kod och data som enheterna läser. Vad som hamnar i vilken container står i enhetens `package.json` och kontrolleras av en maskin. Varje enhet har en egen databasroll, så databasen själv hindrar webben, studion och verkstaden från att röra pengar.

Sökvägar i dagens kod gäller scoutgaming på `09a3002b`, casino på `27cce132` och games på `ef1210e` om inget annat sägs. Mappnamn är på svenska utan å, ä och ö, så att de fungerar lika i Windows, Linux och Docker.

## 1. Trädet

Slutsats: `enheter/` är det som startas, `spel/` är ett spel per mapp, `innehall/` är ett innehållsslag per mapp, `paket/` är det delade och `databas/` är schemat. Repot är publikt, så filer med människor i (foton, film, dockor) ligger aldrig i Git. Git har formatet och startinnehållets beskrivning; själva filerna ligger i objektlagret med sha256.

```
scoutgaming/
├─ enheter/                          det som körs; en mapp = en container eller en Vercel-tjänst
│  ├─ webb/                          [Vercel, projekt scoutgaming] allt utom studion
│  │  ├─ app/                        sidor och API: inloggning, entré, lobby, bord, bolag, chef
│  │  ├─ ytor/                       skärmarnas komponenter: spelare, bolag, chef
│  │  └─ miljo.ts                    miljövariablernas namn; bygget stannar om någon saknas
│  ├─ kanal/                         [Vercel, projekt scoutgaming] enda dörren till spelservern
│  │  ├─ src/                        brygga för socket och kommandon, signerar varje anrop
│  │  └─ bygg.ts                     buntar till en enda .mjs-fil
│  ├─ studio/                        [Vercel, projekt scoutgaming-studio] utvecklarens yta
│  │  ├─ app/                        sidor och API under /studio
│  │  ├─ steg/                       underlag, docka, rorelser, scen, lagg-ut
│  │  └─ miljo.ts
│  ├─ spelserver/                    [Render, container] kort, slump, bord, pengar
│  │  ├─ Dockerfile
│  │  ├─ src/                        start, ingång, bordets kanal, avstängning, spellista
│  │  └─ miljo.ts
│  └─ verkstad/                      [Render, container] jobb: mäta, rigga, göra lätt, baka
│     ├─ Dockerfile                  Node, två Pythonmiljöer, FFmpeg och Blender
│     ├─ src/                        hämtar jobb, livstecken, filer in och ut, ett steg per fil
│     └─ python/                     riggkedjan från games; enda platsen för Python
├─ spel/                             ett spel per mapp, alltid samma delar
│  ├─ LAS-MIG.md                     mallen för ett nytt spel; roulette får sin mapp när det byggs
│  └─ blackjack/
│     ├─ spel.ts                     spelets kort: id, namn, antal platser, språk
│     ├─ profiler.ts                 gränsprofiler och marker
│     ├─ handelser.ts                det servern berättar för klienten; aldrig dolda kort
│     ├─ karna/                      regler utan databas, nät och klocka
│     │  ├─ steg.ts                  newGame, step och publicView
│     │  ├─ runda.ts                 en runda: giv, dela, dubbla, dealerns drag, utfall
│     │  ├─ skoregler.ts             antal lekar, cut och reserv
│     │  └─ skobevis.ts              åtagande före, bevis efter
│     ├─ bord/                       spelets del av det delade bordet, körs bara i spelservern
│     │  ├─ koordinator.ts           platser, insatser, runda, avräkning
│     │  ├─ tider.ts                 fast tid per händelse; ersätter filmens tidsbudget
│     │  └─ skoavslut.ts             kopplar skobeviset till revisionskedjan
│     ├─ klient/                     bordets yta i webbläsaren
│     │  ├─ Bord.tsx                 sju platser, insatser, knappar, nedräkning, paus
│     │  ├─ forbindelse.ts           återanslutning och kommando-id
│     │  └─ uppspelning.ts           händelse till klipp och kortens väg
│     └─ prov/                       regler, sko, samtidighet, dubbla kommandon
├─ innehall/                         studions innehåll; varje slag har format.ts, kontroll.ts, lager.ts
│  ├─ personer/                      steg 1: samtycke, foton, film, skanning, radering per person
│  │  ├─ format.ts                   vinklar, filtyper, storlekar
│  │  ├─ samtycke.ts                 utan sparat samtycke startar inget jobb
│  │  └─ lager.ts                    rader i databasen och nycklar i objektlagret
│  ├─ dockor/                        steg 2: riggade GLB-filer, original och lätt spelvariant
│  │  ├─ format.ts                   id, version, sha256, storlek, trianglar, längd
│  │  ├─ kontroll.ts                 spärr: rätt GLB, leder, former och högsta storlek
│  │  ├─ latt.ts                     gör spelvarianten
│  │  └─ lager.ts
│  ├─ rigg/                          skelettets standard och matematiken som ställer dockan
│  │  ├─ leder.json                  också mimik.json och handprofiler.json
│  │  ├─ figur/                      armar, händer, bordskontakt, poseOfFrame
│  │  └─ baka.ts                     räknar om en rörelse till en viss dockas leder
│  ├─ rorelser/                      steg 3: rörelsespår, ett spår per klipp
│  │  ├─ format.ts                   30 bilder/s, ankare i början och slutet
│  │  ├─ kontroll.ts                 stoppar en skarv som inte stämmer med ankaret
│  │  ├─ lager.ts
│  │  └─ start/                      bank.json: id, sha256 och ankare för startspåren
│  ├─ rorelsescheman/                steg 3: vilket klipp som spelas när, i nivå 1 till 4
│  │  ├─ format.ts                   nivå, händelse, klipp, plats i ordningen
│  │  ├─ kontroll.ts                 varje händelse har klipp och klippet ryms i spelets tid
│  │  ├─ lager.ts
│  │  └─ blackjack/                  niva-1.json till niva-4.json, startschemat
│  ├─ bord/                          steg 4: en form; val av filt, yta, sko och låda
│  │  ├─ format.ts
│  │  ├─ matt.ts                     bordets mått; enda kopian
│  │  ├─ lager.ts
│  │  └─ start/                      gratt-studiobord.json
│  ├─ bakgrunder/                    steg 4: 360-bilder med ljus, horisont, källa och licens
│  │  ├─ format.ts
│  │  ├─ kontroll.ts
│  │  ├─ lager.ts
│  │  └─ start/                      en fil per rum, åtta rum
│  └─ scener/                        steg 5: konfigurationen dealer + bord + bakgrund + schema
│     ├─ format.ts                   ett objekt, ett schemanummer
│     └─ lager.ts                    varje sparning är en ny låst version
├─ paket/                            delad kod som inte är ett spel och inte ett innehållsslag
│  ├─ kontrakt/                      tre smala format: spelhändelse, scen, publicerat spel
│  ├─ konton/                        inloggning, sessioner, roller, försöksspärr, skydd runt API-vägar
│  ├─ bolag/                         bolag, medlemmar, behörighet, journal
│  ├─ publicering/                   spel, spelversion, tilldelade scener, lobbyns katalog
│  ├─ planbok/                       saldo, reservation, avräkning, rapport per bolag och valuta
│  ├─ bordsmotor/                    lås, kvitto, revisionskedja, utkorg och klocka; samma för alla spel
│  ├─ slump/                         kryptografisk slump med kvitto
│  ├─ ingang/                        vägar och signatur som kanal och spelserver delar
│  ├─ jobb/                          kön: lägga, hämta, livstecken, betalt köp högst en gång
│  ├─ filer/                         objektlagret: nycklar, uppladdning, sha256
│  ├─ scen3d/                        three.js: kamera, ljus, golv, bord, docka, kort, marker
│  └─ utseende/                      färger, typsnitt med licens, knappar och paneler från casino
├─ databas/                          allt som rör databasens form
│  ├─ schema/                        numrerade SQL-filer, ett rent grundschema
│  ├─ roller/                        en fil per enhet: webb, studio, spelserver, verkstad, lasare
│  ├─ kod/                           anslutning och transaktion; enda stället som öppnar en
│  └─ installera.ts                  plan, kontrollsumma och bekräftelse; körs aldrig av en tjänst
├─ prov/                             det som inte hör till en enda mapp
│  ├─ fixtur.ts                      två påhittade bolag, ett spel, en scen; inga riktiga dealrar
│  ├─ postgres.ts                    startar riktig PostgreSQL med rollerna
│  └─ online.ts                      spelar en hand mot en utlagd miljö
├─ verktyg/                          körs av människor och CI, aldrig av produkten
│  ├─ granser.ts                     reglerna i avsnitt 2
│  ├─ rulla-ut.ts                    Render, låst till en commit
│  ├─ lage.ts                        vilken commit varje enhet kör
│  └─ las-in-startinnehall.ts        lägger in start/-filerna samma väg som studion
├─ .github/workflows/                ci.yml (checken CI) och foreign-branch-guard.yml
├─ package.json, package-lock.json   npm workspaces, en enda låsfil
├─ tsconfig.json                     bara TypeScript som Node kan köra direkt
├─ vercel.json                       projektet scoutgaming: webb och kanal
├─ render.yaml                       spelserver och verkstad
└─ AGENTS.md, README.md, DRIFT.md    regler, start, utrullning
```

`enheter/studio/vercel.json` hör till projektet scoutgaming-studio. Prov ligger i en mapp `prov/` bredvid koden också i paketen och innehållsslagen; det är utelämnat ovan.

## 2. Gränser

Slutsats: nio regler, och ett enda skript, `verktyg/granser.ts`, kontrollerar dem i CI. Det bygger på läsaren av importer som redan finns i `tools/core-boundary.mjs:108-200`. Regeln om pengar håller dessutom databasen själv.

| # | Regel | Så kontrolleras den |
|---|---|---|
| 1 | En enhet importerar paket, spel och innehåll. Ingen importerar en enhet, och enheter importerar aldrig varandra. | `granser.ts` läser varje import. Ett paket som används måste stå i enhetens `package.json`. |
| 2 | `spel/*/karna` importerar bara sig själv, `paket/slump` och hashfunktionen i `node:crypto`. Inget nät, ingen klocka, ingen `Math.random`. | `granser.ts`, samma kontroll som i dag (`services/game/games/core-boundary.json`) men utan de fyra undantagen. |
| 3 | Ett spel importerar aldrig ett annat spel eller `innehall/`. Undantag: `klient/` får läsa schemats format. `klient/` importerar aldrig `karna/` eller `bord/`. | `granser.ts`. |
| 4 | Saldo ändras bara genom `paket/planbok`, och bara spelservern importerar den delen. Webben importerar bara plånbokens rapport. | `granser.ts`, och databasen: rollerna för webb, studio och verkstad saknar rätt att ändra saldo, journal och avräkning. |
| 5 | SQL står bara i filer som heter `lager.ts` och i `databas/`. En anslutning öppnas bara i `databas/kod`. | `granser.ts` söker efter `.query(` och `pg` utanför de filerna. |
| 6 | Varje API-väg i webb och studio skapas med `rutt(...)` ur `paket/konton`, som kräver roll, ursprung och storleksgräns. | `granser.ts` underkänner en `route.ts` som exporterar något annat. |
| 7 | Varje läsning och skrivning som rör ett bolag tar ett `Omfang` som första värde. Det kan bara skapas ur en prövad session. | TypeScript: typen är låst till `paket/bolag/omfang.ts`. Prov: `prov/fixtur.ts` har två bolag och varje lager provas med fel bolag. |
| 8 | Kod namnger aldrig en dealer, ett bord eller en bakgrund. | `granser.ts` läser alla id i `innehall/*/start/` och söker efter dem i `.ts` och `.tsx`. |
| 9 | Containerns innehåll är exakt det enheten når genom sina importer. Spelservern når aldrig `innehall/`, `scen3d`, `utseende`, `jobb` eller `filer`. | `granser.ts` räknar ut listan och jämför med `COPY` i Dockerfile och byggfiltret i `render.yaml`. |

Vad varje databasroll får göra:

| Roll | Skriver | Läser | Får inte |
|---|---|---|---|
| spelserver | saldo, journal, bord, revision, utkorg, avräkning | sessioner, bolag, spelversioner | ändra konton, bolag eller publicerade versioner |
| webb | konton, sessioner, bolag, medlemmar, spel, spelversioner | saldo, avräkning, scener | ändra saldo eller avräkning |
| studio | personer, innehåll, scener, spel, spelversioner, jobb | konton och sessioner | se spelare eller saldon |
| verkstad | jobbens läge och innehållets filposter | personer, innehåll | se konton, spelare eller bolag |

- I dag delar motorn och Admin en enda app-roll (`ops/neon-game/roles/matrix.mjs:14-18`). Då skyddar bara koden pengarna.
- Webben måste kunna skapa en spelare. Startsaldot 1 000 sätts av databasen: rollen får skriva namn och bolag men inte kolumnen saldo, och en trigger skriver startraden i journalen. I dag gör motorn det (`services/game/server.mjs:245-253`).

## 3. Var produkten bor

Slutsats: spelaren, bolaget och chefen bor i webben, utvecklaren i studion. Inga pengar rör sig utanför spelservern.

| Del | Var | Hur det fungerar |
|---|---|---|
| Rollvalet | `enheter/webb/app/scout/` | En inloggning, sedan valet Chef (`/chef`) eller Utvecklare (`/studio`). Valet är en adress, inte en roll i kontot. Samma kaka gäller i båda, eftersom webben skickar `/studio` vidare till studioprojektet på samma domän. |
| Chefens översikt | `enheter/webb/app/chef/` | Resultat, insats, rundor och spelare per bolag och valuta. Läser avräkningen genom `paket/planbok`. Öppna, pausa och ta bort ett spel genom `paket/publicering`. |
| Studio 1: input | `enheter/studio/steg/underlag/` | Skanning av huvudet, film eller bilder. Filerna laddas upp direkt till privat objektlager; de är för stora för en webbfunktion (upp till 256 MB i games). Slaget är `innehall/personer`. |
| Studio 2: docka och rigg | `enheter/studio/steg/docka/` | Lägger ett jobb. Verkstaden mäter, köper yta hos Meshy efter godkänt pris, riggar och gör spelvarianten. Människan godkänner bilderna och resultatet. |
| Studio 3: rörelser | `enheter/studio/steg/rorelser/` | Väljer schema, lägger in extra klipp mellan två ankare och ser skarven. Verkstaden bakar klippen för dockan. |
| Studio 4: grå studion | `enheter/studio/steg/scen/` | `paket/scen3d` med dockan som förval, och val av bord och bakgrund. |
| Studio 5: spara och lägg ut | `enheter/studio/steg/lagg-ut/` | Sparar en låst scenversion, tilldelar den till bolag och publicerar ett spel. |
| Spelbolagets yta | `enheter/webb/app/bolag/` | Mina spel, skapa, publicera, pausa, rapport och team. Samma publiceringsfunktion som studion, med mindre behörighet. |
| Entré och lobby | `enheter/webb/app/(spelare)/` | Katalogen kommer ur `paket/publicering`. Ett bolag har också en egen adress; den som skapar konto där blir bolagets spelare. |
| Spelbordets klient | `spel/blackjack/klient/`, visas på webbens bordssida | Ritar 3D med `paket/scen3d`. Hämtar docka, klipp, bord och rum direkt från det publika objektlagret. |
| Spelservern | `enheter/spelserver/` | Fyra adresser: socket för bordet, kommando till bordet, påfyllning, och hälsa med version. |
| Plånbok och avräkning | `paket/planbok/`, körs i spelservern | En avräkningsrad per spelare och runda i samma transaktion som utbetalningen, med spelets bolag och spelarens bolag. |
| Bolag och behörighet | `paket/bolag/` och `paket/konton/` | Körs i webb och studio. Spelservern prövar sessionen och spelets läge på nytt efter lås, vid varje kommando. |
| Publicering av spel | `paket/publicering/` | En transaktion: ny spelversion, ny pekare och en journalrad, under bolagslås. Spelservern läser den nya versionen när nästa runda öppnas. Inget anrop går från webben till motorn. |
| Realtidskanalen | `enheter/kanal/` | Samma brygga som `apps/speech` och `packages/server-transport`, utan talets tre vägar. Den tar också bordets kommandon, som i dag går genom webbappen. Då vet webben inget om motorns adress eller hemlighet. |
| Python-workern | `enheter/verkstad/` | Kön och filerna sköts i TypeScript. Python startas som ett eget program per steg och ser varken databasen eller några nycklar. |

## 4. Lägga till något nytt

Slutsats: ett nytt spel är kod i en ny mapp. En ny dealer, bakgrund eller rörelse är rader och filer genom studion, utan kod och utan ny utrullning.

**Ett nytt spel (roulette).**
1. Skapa `spel/roulette/` med `package.json`, `spel.ts`, `profiler.ts`, `handelser.ts`, `karna/`, `bord/koordinator.ts`, `bord/tider.ts`, `klient/Bord.tsx` och `prov/`. `granser.ts` underkänner en spelmapp som saknar en del.
2. Lägg en rad i `enheter/spelserver/src/spellista.ts` och en i `enheter/webb/ytor/spelare/spellista.ts`.
3. Lägg till bordets form: `innehall/bord/former/roulette.ts` med mått. Då flyttas blackjackens mått från `matt.ts` till `innehall/bord/former/blackjack.ts`.
4. Lägg till `innehall/rorelsescheman/roulette/niva-1.json` och spela in eller räkna fram rörelserna mot de nya måtten.
5. Ny SQL behövs bara om spelet sparar något som `paket/bordsmotor` inte har. Dagens lagring är nästan spelneutral: blackjack syns i platsernas insatser, skon och tidskontrollen (`postgres-store.mjs:197, 239-251, 319`).

**En ny dealer.** Inga filer i Git.
1. Studion skapar personen och sparar samtycket.
2. Underlaget laddas upp och mäts. Utvecklaren väljer bilder och godkänner priset.
3. Verkstaden gör yta, rigg, spelvariant och bakade klipp. Varje resultat blir en fil med sha256 och en rad under dockans version.
4. Utvecklaren godkänner och sätter dockan i en scen.

**Ett nytt bord.** I första versionen är ett bord ett val av filt, yta, sko och låda.
1. Välj i studion och spara. Det blir en ny rad i samma format som `innehall/bord/start/gratt-studiobord.json`.
2. En ny ytbild laddas upp på samma sätt som en bakgrund.
3. En ny form är kodarbete: en fil i `innehall/bord/former/` och nya eller omräknade rörelser.

**En ny bakgrund.**
1. Ladda upp en 360-bild och fyll i namn, källa och licens.
2. `innehall/bakgrunder/kontroll.ts` prövar mått och storlek. Verkstaden räknar fram ljuset och gör en lätt version.
3. Bakgrunden går att välja i steg 4.

**En ny rörelse i ett rörelseschema.**
1. Ladda upp ett spår (`rorelse.json`) i steg 3.
2. `innehall/rorelser/kontroll.ts` jämför första och sista posen med ankarna. Stämmer de inte stoppas filen.
3. Välj nivå, händelse och plats i ordningen. `innehall/rorelsescheman/kontroll.ts` prövar att klippet ryms i tiden i `spel/blackjack/bord/tider.ts`.
4. Spara: en ny schemaversion. Verkstaden bakar det nya klippet för varje docka som använder schemat. Docka och rigg görs inte om.
5. Lägg schemat i en ny scenversion och publicera. Pågående rundor behåller den gamla.

## 5. Bygge och drift

Slutsats: fem byggda enheter i fyra utrullningar. Webb och kanal rullas ut tillsammans, eftersom de delar domän. Studion får ett eget Vercel-projekt, så att den mest ändrade koden aldrig kan stoppa en rättning för spelarna.

| Enhet | Byggs och körs | Så körs TypeScript | Rullas ut | Om den står still |
|---|---|---|---|---|
| webb | Vercel, projekt scoutgaming, Next.js | Next kompilerar | av sig själv från `main`, efter etapp 7 | Ingen kan logga in eller öppna ett bord. |
| kanal | Vercel, projekt scoutgaming, Node | esbuild gör en `.mjs` | med webben | Borden når inte motorn. Pågående runda avslutas av servern. |
| studio | Vercel, projekt scoutgaming-studio, Next.js | Next kompilerar | av sig själv från `main` | Spelet påverkas inte. |
| spelserver | Render, egen Dockerfile, reporoten som kontext | Node kör `.ts` direkt, inget byggsteg | för hand, låst till en commit | Inget spel. Lobby, chef och bolag fungerar. |
| verkstad | Render, egen Dockerfile, bakgrundstjänst utan öppen port | Node kör `.ts` direkt och startar Python | för hand | Nya dockor väntar i kön. Allt annat fungerar. |

**Pakethanterare: npm med workspaces och en låsfil.** I dag har varje app sin egen låsfil. Alla tre repona använder redan npm. npm länkar paketen, och det krävs: jag provade med Node 24.22.3 att ett länkat TypeScript-paket körs direkt, medan samma paket kopierat in i `node_modules` stoppas med `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. Provet gjordes utan installation, med en handgjord länk.

**Vad det kräver av koden:** inga `enum` och ingen annan syntax som Node inte kan ta bort. `tsconfig.json` stoppar det. `.tsx` körs bara genom Next, så `klient/` provas i webben och logiken där hålls i `.ts`. Mönstret är beprövat: casino startar sin server på Render med `node studion/docker/server.ts` (`studion/docker/Dockerfile:44`), och games provar allt med `node --test` på `.ts`-filer.

**Lager:**
- En ny PostgreSQL-databas hos Neon. Schemat läggs in med `databas/installera.ts` före kod som behöver det. Ingen tjänst ändrar schemat.
- Två objektlager. Det privata har foton, film, original och arbetsfiler. Det publika har bara det spelaren ändå ser: spelvariant, bakade klipp, bord och rum, namngivna efter sha256. Då behöver varken spelservern eller webben skicka vidare media. När en person raderas tas objekten bort i båda lagren.

**Ordning vid en ändring som rör flera:** schema som bara lägger till, sedan spelserver, sedan webb och studio. Gamla kolumner tas bort i nästa omgång. `verktyg/lage.ts` visar vilken commit varje enhet kör.

**CI** är ett jobb med namnet `CI`: installation, typkontroll, `granser.ts`, prov, databasprov mot riktig PostgreSQL och bygge av webb och studio. Containrarna byggs när något i deras innehåll har ändrats. `Foreign branch guard` är ett eget litet flöde.

**Byt till nya tjänster bredvid de gamla.** Bedömning: skapa nya Render-tjänster i stället för att peka om `croupier-v3`. Den frysta produktionen kan då stå kvar tills en hand är spelad i den nya, och återgången är att peka tillbaka domänen. Det kostar dubbel motor under etapp 7.

**Okänt:**
- Om Vercels tjänsteläge klarar npm workspaces med en låsfil i roten. Dagens paket länkas med `file:` (`apps/web/package.json`). Provas i etapp 3.
- Hur Blender 5.3 installeras i imagen. Koden kräver just 5.3 (`games/motor/bygge/lokalt.py:45`), och casino tar Debians paket.
- Hur mycket minne riggningen kräver. Dagens två arbetare har 2 GB.
- Versionerna av Next och TypeScript. I dag 16.4.5 och 7.0.2 i scoutgaming, 16.4.6 och 5 i casino och games. De låses i etapp 3.
- Om inloggningskakan och stora svar fungerar när webben skickar `/studio` vidare till ett annat Vercel-projekt. Det är inte provat. Provas i etapp 3, innan rollvalet byggs.
- Priset för en extra Render-tjänst och ett extra Vercel-projekt.

## 6. Från dagens kod

Slutsats: kärnan, lagringen och plånboken flyttas nästan ordagrant och skrivs om till TypeScript på vägen. Koordinatorn och spelarinloggningen är rena i importgrafen men behöver varsin rättning.

| I dag | Ny plats | Att tänka på |
|---|---|---|
| `services/game/games/blackjack/core.mjs`, `round.mjs`, `shoe-proof.mjs` | `spel/blackjack/karna/` | Ordagrant. |
| `packages/shared/blackjack-shoe-rules.mjs` | `spel/blackjack/karna/skoregler.ts` | Ordagrant; ingår i skobeviset. |
| `packages/game-rng/index.mjs`, `services/game/games/secure-random.mjs` | `paket/slump/` | Ordagrant. |
| `services/game/games/blackjack/table/ports.mjs`, `postgres-store.mjs`, `postgres-runtime.mjs` | `paket/bordsmotor/` | Tre blackjackdelar i lagringen lämnas till spelet (rad 197, 239–251, 319). |
| `.../table/audit-chain.mjs` | kedjan till `paket/bordsmotor/`, `shoeClosingEvidence` till `spel/blackjack/bord/skoavslut.ts` | Delas i två. |
| `.../table/coordinator.mjs` | `spel/blackjack/bord/koordinator.ts` och `tider.ts` | Rad 11–13 hämtar filmens tider. `publicPresentation` och `present` (från rad 143 och 170) skrivs om mot fasta tider. Visningen får aldrig fälla ett kommando. |
| `.../table/postgres-wallet.mjs`, `ops/neon-game/008-shared-wallet.sql` | `paket/planbok/lager.ts`, `databas/schema/003-planbok.sql` | Ordagrant. Avräkningstabellen är ny och skrivs i `settle` (rad 365). |
| `ops/neon-game/009-shared-blackjack.sql` | `databas/schema/004-bord.sql` | Konfigurationstabellerna ersätts av spelversionen. |
| `packages/storage/server/postgres-transaction-context.mjs` och `transaction` i `packages/studio-registry/server/repository.mjs:67-106` | `databas/kod/transaktion.ts` | De två låsen för hela databasen (rad 88–89) följer inte med; varje bordskommando tar båda i dag (`shared-room-service.mjs:240-258`). Ett tredje, revisionskedjans (`postgres-store.mjs:166`), gör att alla bord ändå väntar på varandra. Bedömning: en kedja per bord tar bort det, men det är en ändring och ingen ren flytt. |
| `services/game/storage/async-player-auth.mjs` | `paket/konton/spelare.ts` | Partnernycklar utgår. Försöksspärren ligger i minnet (rad 67 och 79) och måste till databasen, eftersom webben kör i flera kopior. |
| `packages/studio-access/server/account-credentials.mjs` samt `studio-native-auth.mjs`, `account-role.mjs` och `studio-access-policy.mjs` i `packages/studio-access/` | `paket/konton/` | Plats för fler roller behålls. |
| `createStudioLoginRateLimit` i `apps/admin/lib/studio-native-auth-actions.mjs:49` | `paket/konton/forsok.ts` | Används av alla tre inloggningar. |
| `packages/studio-access/server/partner-access-policy.mjs` | `paket/bolag/behorighet.ts` | Ordagrant, med ny behörighet: skapa spel. |
| `ops/neon-studio/005-operators.sql` och bolagsdelen av `packages/operators/server/operator-store.mjs` | `databas/schema/002-bolag.sql`, `paket/bolag/lager.ts` | SQL flyttas, koden skrivs på nytt. |
| `packages/presentation/contracts/room-game-config.mjs:5-10` | `spel/blackjack/profiler.ts` | Bara profilerna och tiderna. |
| `apps/speech/`, `packages/server-transport/` | `enheter/kanal/`, `paket/ingang/` | Talets tre vägar tas bort. Vidareskick av kommandon är ny kod, cirka 100 rader (skattning). |

**Etapp 4, i den här ordningen:**
1. `databas/schema`, `databas/roller`, `prov/fixtur.ts` och `prov/postgres.ts`. Utan dem kan inget prövas.
2. `paket/slump` och `spel/blackjack/karna`.
3. `databas/kod`, `paket/planbok`, `paket/bordsmotor`.
4. `spel/blackjack/bord` med de nya tiderna.
5. `paket/konton` och `paket/bolag`, sedan `paket/publicering`.
6. `paket/ingang`, `enheter/spelserver`, `enheter/kanal`. En hand spelas lokalt genom kanalen, utan yta.

**Etapp 5:**
1. `paket/utseende`, inloggning och rollval.
2. Formaten i `innehall/`, `paket/scen3d`, `latt.ts` och `baka.ts`. De behövs redan här, eftersom bordet annars saknar dealer. Grunddockan (4,25 MB, 28 772 trianglar) är en neutral första dealer.
3. Entré, lobby och `spel/blackjack/klient`. Prova på en riktig telefon innan nästa steg.
4. Spelbolagets yta, sedan chefens översikt.

**Etapp 6:**
1. `paket/jobb`, `paket/filer` och `enheter/verkstad`. Börja med att bygga imagen och rigga en känd person i Linux.
2. Studions steg 4 och 5 först, med grunddockan. Då går hela vägen från scen till publicerat spel tidigt.
3. Steg 1, 2 och 3.

## 7. Svagheter

Slutsats: den största risken är verkstaden, sedan den gemensamma databasen, sedan spelarens första laddning.

1. **Verkstaden är tung och oprovad i molnet.** Den behöver Node, FFmpeg, Blender 5.3 och två Pythonmiljöer med olika versioner av numpy och OpenCV (`games/requirements.txt`, `games/motor/bygge/requirements.txt`). Casino har redan sett den MediaPipe-version som games låser, 1.2.2, krascha i Renders byggmiljö och bytte till 0.10.35 (`casino/studion/docker/Dockerfile:23-26`). Kostnad: imagen kan ta mer arbete än resten av etapp 6 om Blender eller MediaPipe krånglar; hur mycket är okänt tills den har byggts en gång. Nödväg: arbetaren behöver bara kön och objektlagret, så samma kod kan köras på Jakobs stationära dator tills imagen håller.
2. **Fyra enheter delar en databas, och schemat är deras avtal.** Det tar bort anrop mellan tjänsterna, men en ändrad kolumn kan röra alla fyra. Kostnad: varje ändring som tar bort något görs i två utrullningar, och ordningen i avsnitt 5 måste följas. Rollerna begränsar skadan men lägger till en fil att hålla rätt per enhet.
3. **Bakade klipp per docka ger mycket data.** Casinos startsida laddar en person på cirka 5 MB och 27 klipp på 3,4 MB (1 743 bildrutor). Hela banken i games är 215 spår och 13 754 bildrutor, alltså cirka 27 MB per docka i samma format, eller 14 MB packat (skattning). Kostnad: klienten måste hämta nivå 1 först och resten under spelet, och varje ny rörelse ger ett jobb per docka. Vinsten är att telefonen slipper räkna ut armar och händer själv.

## 8. Invändningar

Slutsats: två förutsättningar stämmer inte med koden, och en saknar en regel.

1. **Nummer 19: casinos rörelseeditor gör inga nya rörelser.** Den lägger färdiga klipp efter varandra och sparar listan (`casino/dockan/rorelseeditor/README.md`, `editor/app/api/serier/route.ts`). Editorn i dockstudion "spelar rörelserna som de är och ändrar dem aldrig"; nya görs med `dockan/verktyg/lyft-till-docka.ts` ur uppmätt film (`casino/dockan/README.md:7`). Förslag: studion får editorns sätt att ordna klipp och ett intag för färdiga spår. Nya spår görs tills vidare i casino. Att göra nya rörelser i studion är ett eget arbete som inte ryms i etapp 6.
2. **Nummer 20: fyra filer är för få.** Också `services/game/shared-room/shared-room-access.mjs` (elva importer från `packages/presentation`), `shared-room-service.mjs` (tal, film och Director), `apps/admin/lib/partner-session.mjs` och presentationsdelen av `coordinator.mjs` måste skrivas på nytt. Etapp 4 är därför större än inventeringen antyder.
3. **Nummer 16 och 18 tillsammans lämnar en lucka.** Utan startlänkar behöver ett bolag ett annat sätt att få egna spelare. Jag har ritat en egen adress per bolag där kontot skapas. Det behöver också sägas om Scouts spelare får spela i andra bolags spel. Jag har antagit ja, och att bolagets spelare bara spelar hos bolaget.

Nummer 7 är inte fel, men kanalen är ett extra hopp som klipper varje anslutning efter 590 sekunder (`packages/server-transport/socket-core.mjs:68-76`). Vercels dokumentation visar numera socket direkt i en Next-app. Går det med samma skydd kan kanalen slås ihop med webben i etapp 7, och då är enheterna fyra.
