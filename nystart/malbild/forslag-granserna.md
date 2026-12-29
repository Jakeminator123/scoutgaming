# Förslag: gränserna

Förslaget är åtta mappar i roten, fyra slags kod och en regelfil, `granser.json`. Varje modul har en rad som säger vad den får importera och vilka tabeller den äger. Tio regler räcker, och varje regel fälls av en maskin: kompilatorn, ett kontrollskript eller databasen själv.

- **Ren** kod räknar och prövar, men kan inte nå nät, disk, klocka eller databas.
- **Lager** är den enda kod som talar med databas, fillager och slumpkälla.
- **Yta** är det som ritas i webbläsaren.
- **Start** är de sex körbara enheterna. De kopplar ihop resten, och ingen importerar dem.

Läst: scoutgaming `09a3002b` (koden är densamma på `84e9bc44`), casino `27cce132`, games `ef1210e7`. Sökvägar utan repo gäller scoutgaming.

## 1. Trädet

Spelet, innehållet och pengarna har var sin mapp i roten. Mappnamnen är svenska utan å, ä och ö.

```
scoutgaming/
├─ AGENTS.md                 reglerna i kort form; pekar på granser.json i stället för att räkna upp mappar
├─ README.md                 vad produkten är och hur den startas
├─ granser.json              FACIT: slag, tillåtna importer och ägda tabeller, en rad per modul
├─ package.json              npm-arbetsytor, en låsfil, Node- och TypeScript-version på ett ställe
├─ tsconfig.{ren,yta,server}.json   tre kompileringsprofiler, en per slags kod
├─ vercel.json               de fyra Vercel-tjänsterna och deras adresser
├─ .github/workflows/        ci.yml (checken CI) och grenvakt.yml (checken Foreign branch guard)
│
├─ kontrakt/                 REN. Orden som alla delar använder. Importerar ingenting.
│                            belopp, id, slump, bordsportar, bordskanal, behorighet, publicerat-spel, jobb
│
├─ spel/                     ett spel per mapp, samma inre form i varje
│  ├─ README.md              formen, och hur nästa spel läggs in (spel/roulette skapas när det byggs)
│  └─ blackjack/
│     ├─ package.json        två dörrar: ./server och ./klient
│     ├─ spel.ts             spelmodulen som spelservern registrerar
│     ├─ karna/              REN. Spelets regler, inget annat
│     │  ├─ karna.ts         ett steg i spelet: läge + kommando → nytt läge + händelser
│     │  ├─ runda.ts         händer, delning, försäkring, sidoinsatser, utbetalning
│     │  ├─ skoregler.ts     antal lekar, cut och reserv
│     │  └─ skobevis.ts      åtagande före första kortet, bevis efteråt
│     ├─ bord/               REN. Platser, insatser, tidsgränser och avräkning, bakom portar
│     │  ├─ koordinator.ts   kommandon och klockslag i en enhet med lås och kvitto
│     │  ├─ handelser.ts     vad som hände, utan klipp och utan repliker
│     │  ├─ tidsmodell.ts    fasta steg per händelse; visningen kan aldrig fälla ett kommando
│     │  └─ installning.ts   gränser, språk och tider ett publicerat spel får ha
│     ├─ rorelse/            REN. Spelhändelse → handling i rörelseschemat
│     │  ├─ handlingar.ts    listan över handlingar: ge kort till plats, vänd, dela, samla in
│     │  └─ valj-klipp.ts    handling + rörelseschema → klipp
│     ├─ klient/             YTA. Bordets vy, insatsrutor, knappar, anslutning
│     └─ prov/               karna/, bord/, klient/
│
├─ innehall/                 REN. Format och kontroll för studions innehåll. Sju slag, samma tre delar.
│  ├─ dockor/
│  │  ├─ format.ts           id, version, GLB-avtryck, rigg, längd, lätt spelvariant
│  │  ├─ kontroll.ts         leder, storlek, inbäddade texturer
│  │  └─ poster/             bara den neutrala grunddockan; personer ligger aldrig i Git
│  ├─ rigg/                  format.ts, kontroll.ts
│  │  └─ poster/             ledlista, ansiktsformer och handprofiler, delas med Python
│  ├─ bord/                  format.ts, kontroll.ts
│  │  └─ poster/             studiobord.1.json: form, filt, tryck, yta, sko, låda
│  ├─ bakgrunder/            format.ts, kontroll.ts
│  │  └─ poster/             en fil per rum med licens, källa, ljus och horisont
│  ├─ rorelser/              format.ts, kontroll.ts
│  │  └─ poster/             en fil per spår: ankare, längd, källa, rätt att använda
│  ├─ rorelsescheman/        format.ts, kontroll.ts
│  │  └─ poster/             blackjack.1.json: nivå 1–4 → handling → klipp
│  └─ konfigurationer/       format.ts, kontroll.ts; dealer + bord + bakgrund, sparas bara i databasen
│
├─ visning/                  YTA. Delas av studion och spelbordet, så att båda visar samma bild
│  ├─ scen/                  three.js: kamera, ljus, rum, bordsform, kort, marker, stol
│  ├─ docka/                 laddar en GLB och räknar ut poser ur rörelsespåren
│  └─ ui/                    casinos färger, typsnitt och gemensamma komponenter
│
├─ lager/                    LAGER. Varje mapp: index.ts, schema.sql, prov/, och ett eget databasschema
│  ├─ databas/               anslutning, transaktion, databasroller, migreringar; enda stället med pg
│  ├─ slump/                 den säkra slumpkällan; har inget databasschema
│  ├─ konton/                spelare, Scouts användare, tre slags sessioner, försökstak
│  ├─ bolag/                 bolag, medlemmar, roller, journal
│  ├─ planbok/               saldo, reservationer, journal, avräkning per runda; rapport.ts läser bara
│  ├─ spelbord/              rum, kvitton, klockslag, revisionskedja, utkorg
│  ├─ publicering/           scenversioner, spel, spelversioner, tilldelning, lobbyns lista
│  ├─ innehall/              innehållets rader i databasen och filer i Blob
│  └─ jobb/                  kön till dealerworkern
│
├─ appar/                    START, på Vercel
│  ├─ webb/                  spelaren: entré, lobby, inloggning, spelsida; ingen databas
│  ├─ kontor/                Scouts inloggning med rollval, chefens vyer, spelbolagets vyer
│  ├─ studio/                utvecklaren; steg/{input,docka,rorelser,scen,publicera}
│  └─ realtid/               bron för bordets websocket mellan webbläsaren och spelservern
│
├─ tjanster/                 START, på Render
│  ├─ spelserver/            enda processen som ändrar pengar; http/, bord/, drift/
│  └─ dealerworker/          ko/ och lattvariant/ i TypeScript, python/ med riggkedjan
│
└─ verktyg/                  granser.ts, innehall.ts, databas.ts, driftsatt.ts
```

**Innehållets två ställen.** Git har formatet, kontrollen och Scouts gemensamma startposter. Databasen är facit när produkten kör, och filerna ligger i Blob under sitt sha256-avtryck. Repot är publikt (läst med `gh repo view`), så dockor av personer och rörelsespår får aldrig ligga i Git. En post kan alltså komma från Git eller från studion, men båda går genom samma `kontroll.ts` och hamnar i samma tabell.

## 2. Gränser

Tio regler räcker, och alla körs med ett kommando, `npm run kontroll`, som checken `CI` kör. Regel 1–3 är prövade i liten skala, se under tabellen.

| # | Regel | Så fäller maskinen ett brott |
|---|---|---|
| 1 | **Varje modul har en rad i `granser.json`, och importer går bara dit raden tillåter.** Cirklar är förbjudna. | `verktyg/granser.ts` läser alla importer. En mapp utan rad fäller också. |
| 2 | **Man går in genom dörren.** En modul nås bara via `exports` i sin `package.json`. En relativ import lämnar aldrig modulen. | `tsc` och Node vägrar en djup import. `granser.ts` tar de relativa. |
| 3 | **Ren kod kan inte nå omvärlden.** Inget nät, ingen miljövariabel, timer, klocka eller egen slump. | `tsconfig.ren.json` saknar typer för webbläsare och Node. En deklarationsfil släpper in exakt `createHash` och `structuredClone`. `granser.ts` stoppar `Date.now`, `new Date()` och `Math.random`. |
| 4 | **Databasen nås bara i `lager/`, och varje tabell har en ägare.** Schemat heter som modulen: `lager/planbok` äger `planbok.*`. | `pg` får stå i en enda `package.json`. `granser.ts` läser SQL-texten: schemanamn krävs, och främmande schema fäller. |
| 5 | **Pengar ändras bara av spelservern, genom `lager/planbok`.** Kontoret får bara `planbok/rapport`. | Importlistan, och databasrollerna: kontorets och studions roll saknar skrivrätt i `planbok`. Ett prov loggar in som varje roll och kräver nekat svar (42501). |
| 6 | **Behörighet prövas på ett ställe per app.** Varje rutt skapas med `skyddad('åtgärd', …)` eller `oppen('skäl', …)`. Funktioner som rör ett bolags data kräver en `Aktor`, som bara `lager/konton` och `lager/bolag` kan skapa. | `granser.ts` läser varje `route.ts`; `'use server'` är förbjudet. Åtgärden måste finnas i `kontrakt/behorighet.ts`. Utan `Aktor` kompilerar koden inte. Ett prov kör alla åtgärder mot alla roller och mot fel bolag. |
| 7 | **Spelarens webbläsare får aldrig serverlogik.** `klient/` och `appar/webb` når varken `karna/`, `bord/` eller `lager/`. | Importlistan. Ett prov kräver att ett dolt kort saknar valör i varje meddelande enligt `kontrakt/bordskanal.ts`. |
| 8 | **Innehåll är data.** Koden namnger aldrig en docka, ett bord, ett rum eller ett klipp. En sparad post ändras aldrig, den får en ny version. | `granser.ts` söker posternas id i koden. CI jämför med `main` och fäller en ändrad postfil. GLB, bild och film i Git fäller. |
| 9 | **Ett steg i studion och ett spel känner aldrig sitt syskon.** `steg/docka` importerar inte `steg/input`, `spel/roulette` inte `spel/blackjack`. | Importlistan. |
| 10 | **Körbara enheter ligger ytterst.** Ingen importerar `appar/` eller `tjanster/`. Miljövariabler läses i en fil per enhet, `miljo.ts`. Python finns bara i `tjanster/dealerworker/python`. | `granser.ts` söker `process.env` och filändelsen `.py`. |

Så här ser regelfilen ut:

```json
{
  "kontrakt":            { "slag": "ren",   "importerar": [] },
  "spel/*/karna":        { "slag": "ren",   "importerar": ["kontrakt"] },
  "spel/*/bord":         { "slag": "ren",   "importerar": ["kontrakt", "./karna"] },
  "spel/*/klient":       { "slag": "yta",   "importerar": ["kontrakt", "innehall", "visning/*", "./rorelse"] },
  "lager/planbok":       { "slag": "lager", "importerar": ["kontrakt", "lager/databas"], "schema": "planbok" },
  "lager/spelbord":      { "slag": "lager", "importerar": ["kontrakt", "lager/databas", "lager/planbok"], "schema": "spelbord" },
  "appar/webb":          { "slag": "start", "importerar": ["kontrakt", "visning/*", "spel/*/klient"] }
}
```

**Varför reglerna behövs, mätt i dagens kod.** Saldot ändras med `UPDATE` i fem filer: `postgres-wallet.mjs:63`, `postgres-native-table.mjs:31`, `roulette/storage.mjs:37`, `server.mjs:266` och `async-partner-api.mjs:87`. SQL i `apps/`, `packages/` och `services/game/` nämner 46 tabeller med schemanamn, och 24 av dem står i mer än en fil (prov borträknade). `process.env` läses i 144 filer, verktygen inräknade.

**Vad jag har provat** i en tillfällig mapp, med Node 24.22.3 och TypeScript 5.9.3:

- Den rena profilen fällde `fetch`, `process`, `setTimeout`, `document` och `randomBytes`. Den fällde också en ren fil som importerade en servermodul.
- En djup import förbi `exports` fälldes av både Node (`ERR_PACKAGE_PATH_NOT_EXPORTED`) och `tsc` (TS2307).
- Lexern i `tools/core-boundary.mjs:108-206` läste alla 1 146 TypeScript-filer i casino och games: 7 181 importer, 0 oläsbara. Ordet `type` i typimporter måste tas bort först. Den blir grunden till `granser.ts`, så inget nytt verktyg behövs.
- Inte provat: samma sak med TypeScript 7.0.2, som scoutgaming låser i dag.

**Vad en agent behöver läsa.** Regeln är: din mapp, dess rad i `granser.json` och `kontrakt/`.

| Uppgift | Mapp | Behöver inte läsas |
|---|---|---|
| Ändra en blackjackregel | `spel/blackjack/karna` | bord, databas, klient |
| Ändra hur insatsen ser ut | `spel/blackjack/klient` | servern |
| Ändra hur ett uttag bokförs | `lager/planbok` | spelets regler |
| Lägga till en siffra hos chefen | `appar/kontor` och `lager/planbok/rapport.ts` | spelservern, studion |
| Bygga om bildvalet i studion | `appar/studio/steg/input` | de fyra andra stegen |

## 3. Var produkten bor

Varje del av produkten har en ägare. Spelaren, kontoret och studion är tre appar, så att en ändring i studion inte kan nå ett pågående spel.

| Del | Plats | Lager den använder |
|---|---|---|
| Rollvalet | `appar/kontor/app/(scout)/logga-in` och valet Chef eller Utvecklare direkt efter. Valet är en adress, `/chef` eller `/studio`, inte en roll på kontot. | konton |
| Chefens översikt | `appar/kontor/app/(scout)/chef`: resultat per bolag och valuta, spel, team. Knappar: öppna, pausa, ta bort. | planbok/rapport, bolag, publicering |
| Studio 1, input | `appar/studio/steg/input`: kamera, film eller bilder, samtycke, bildval | jobb, innehall |
| Studio 2, docka | `appar/studio/steg/docka`: pris och godkännande, rigg, granskning, lätt variant | jobb, innehall |
| Studio 3, rörelser | `appar/studio/steg/rorelser`: nivå 1–4, lägga in extra klipp, se skarven | innehall |
| Studio 4, grå studion | `appar/studio/steg/scen`: dockan som förval, bord och bakgrund, ritad av `visning/scen` | innehall |
| Studio 5, lägg ut | `appar/studio/steg/publicera`: spara konfigurationen, välj bolag, namn, språk och gräns | publicering |
| Spelbolagets yta | `appar/kontor/app/(bolag)`: egen inloggning, mina spel, rapport, team | konton, bolag, publicering, planbok/rapport |
| Entré och lobby | `appar/webb/app`: `/` och `/lobby`; listan hämtas från spelservern | inget |
| Spelbordets klient | `spel/blackjack/klient`, visad av spelsidan i `appar/webb` | inget |
| Spelservern | `tjanster/spelserver`: `http/` för spelarens rutter, `bord/` för kanalen och klockan | alla utom jobb |
| Plånbok och avräkning | `lager/planbok`. Avräkningen skrivs i samma transaktion som utbetalningen. | – |
| Bolag och behörighet | `lager/bolag` för medlemmar och roller, `kontrakt/behorighet.ts` för kartan åtgärd → rätt | – |
| Publicering av spel | `lager/publicering`: en funktion som både studion och bolaget anropar | bolag, innehall |
| Realtidskanalen | `appar/realtid`, med meddelandena i `kontrakt/bordskanal.ts` | inget |
| Python-workern | `tjanster/dealerworker/python`. Den får en mapp med indata och lämnar en mapp med filer och kvitto. | inget; TypeScript-delen `ko/` når jobb och innehall |

**Konfiguration och scenversion är samma sak:** `innehall/konfigurationer` äger formatet, och raden sparas i `publicering.scenversioner`.

## 4. Lägga till något nytt

Ett nytt spel är kod. En ny dealer, bakgrund eller rörelse är data, och ett nytt bord är data så länge bordsformen är densamma.

**Ett nytt spel, roulette**

1. Skapa `spel/roulette/` med `package.json`, `spel.ts`, `karna/`, `bord/`, `rorelse/`, `klient/` och `prov/`. `granser.json` behöver ingen ny rad, eftersom raderna gäller `spel/*`.
2. Skriv reglerna och deras prov i `karna/`. Slumpen kommer in genom porten i `kontrakt/slump.ts`.
3. Skriv bordet mot samma portar som blackjack. Rum, kvitton, plånbok, avräkning och rapporter finns redan. Inga nya tabeller behövs, eftersom bordets läge sparas som JSON per rum.
4. Lägg bordsformen med hjulet i `visning/scen/former/` och en post i `innehall/bord/poster/`.
5. Lägg `innehall/rorelsescheman/poster/roulette.1.json` och de nya rörelserna.
6. Registrera spelet med en rad i `tjanster/spelserver/spel.ts` och en rad i `appar/webb/spel.ts`.

**En ny dealer.** Inga filer i Git. Allt görs i studion.

1. Input skapar en rad i `jobb` och privata filer i Blob, med sparat samtycke.
2. Dealerworkern bygger ytan, riggen och den lätta varianten. `innehall/dockor/kontroll.ts` prövar resultatet.
3. En godkänd docka blir en rad i `innehall.poster` med version och avtryck. Samma rörelseschema gäller direkt, eftersom spåren ligger i bordets koordinater och räknas om till personens mått vid uppspelning (games `rorelser/rigg/dockan/kropp/figure-model.ts`).
4. Full radering per person tar raden och alla filer den pekar på.

**Ett nytt bord.** Ett nytt utseende är en post: `innehall/bord/poster/<id>.1.json` med filt, tryck, yta, sko och låda. Kör sedan `npm run innehall -- las-in`, som prövar posten, laddar upp texturerna och skapar raden. En ny bordsform är något annat: kod i `visning/scen/former/` och nya eller omräknade rörelser.

**En ny bakgrund.** En post, `innehall/bakgrunder/poster/<id>.1.json`, med licens, källa, ljus och horisont, och en bild som läses in med samma kommando. Fälten kommer från casinos `scenen/rum.json`. Uppladdning i studion ger samma rad.

**En ny rörelse i ett rörelseschema**

1. Exportera spåret från casinos rörelseeditor. `npm run innehall -- las-in rorelse <fil>` skapar `innehall/rorelser/poster/<id>.1.json` och lägger spåret i Blob.
2. Skapa nästa version av schemat, till exempel `blackjack.2.json`, med klippet på rätt nivå. Dagens Extramaterial är nivå 4.
3. `kontroll.ts` fäller om klippets start- eller slutpose skiljer sig från grannens ankare. Games har samma spärr i `spel/blackjack/level-3.ts:31-33`.
4. Publicerade spel behåller version 1. En ny konfiguration väljer version 2.
5. Kod ändras bara om dealern ska göra något helt nytt. Då får `spel/blackjack/rorelse/handlingar.ts` en rad, och ett prov kräver att schemat täcker den.

## 5. Bygge och drift

Det blir sex körbara enheter: fyra på Vercel, som i dag, och två på Render. TypeScript körs direkt av Node på Render och byggs på Vercel.

| Enhet | Var | Så körs TypeScript | Databasroll och vad den får ändra |
|---|---|---|---|
| `appar/webb` | Vercel, Next | Next bygger | ingen databas |
| `appar/kontor` | Vercel, Next | Next bygger | `kontor`: konton, bolag, publicering |
| `appar/studio` | Vercel, Next | Next bygger | `studio`: publicering, innehall, jobb |
| `appar/realtid` | Vercel, Node-tjänst | paketeras till en fil med esbuild | ingen databas |
| `tjanster/spelserver` | Render, Docker | Node kör `.ts` direkt, inget byggsteg | `spelserver`: konton, planbok, spelbord |
| `tjanster/dealerworker` | Render, Docker | Node kör `.ts`, Python 3.13 bredvid | `dealerworker`: jobb, innehall |

Migreringar körs med en egen roll från `verktyg/databas.ts`. Ingen enhet ändrar schemat vid start.

- **Pakethanterare:** npm med arbetsytor och en låsfil i roten. I dag finns sex låsfiler. Casino och games använder också npm.
- **Node:** 24. Scoutgaming låser 24.22.2, casino och games 24.22.3. Roten får en enda version.
- **TypeScript:** 7.0.2 som i dag, med bara sådan syntax som går att ta bort. `enum` fungerar inte när Node kör filen direkt; det är provat.
- **Direktkörning fungerar bara genom länkar.** Node vägrar köra `.ts` som ligger kopierad i `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, provat). `apps/speech/.npmrc` har `install-links=true`, alltså kopior. Därför paketeras `realtid`, och spelserverns bild får inte ärva den inställningen.
- **Next och kod utanför appens mapp:** casino gör det redan i Next 16.4.6 med `turbopack.root` (`studion/sidor/next.config.ts`). Jag har inte byggt det.
- **Spelserverns bild** kopierar bara `kontrakt/`, `innehall/`, `spel/`, `lager/` och `tjanster/spelserver/`. Sökvägen till dagens Dockerfile står i Renders panel, enligt `luckor.json`, och måste ändras för hand i etapp 7.
- **Python behöver två miljöer i samma bild:** `requirements.txt` låser numpy 2.5.4 och `motor/bygge/requirements.txt` numpy 2.4.4.
- **CI:** ett jobb som heter `CI` kör gränser, tre typprofiler, prov och pengaprov mot riktig PostgreSQL. `Foreign branch guard` blir en egen liten fil utan beroende till resten av trädet.

**Okänt:** om Vercels `services` installerar från en gemensam låsfil i roten; om riggkedjan med Blender 5.3 går på Linux; hur stor Render-tjänst dealerworkern kräver; hur scenen går i en telefon; om dockans filer ska hämtas direkt från Blob eller genom spelservern. De två första provas med tomma skal i etapp 3 respektive före etapp 6.

## 6. Från dagens kod

Kärnan kan flyttas nästan som den är, men fyra av de sex delarna har en koppling som måste klippas först. Jag hittade kopplingarna när jag läste filerna.

| Del | Dagens plats | Ny plats | Klipps före flytten |
|---|---|---|---|
| Spelkärnan | `services/game/games/blackjack/{core,round,shoe-proof}.mjs`, `packages/shared/blackjack-shoe-rules.mjs` | `spel/blackjack/karna/` | inget |
| Slumpen | `packages/game-rng/index.mjs`, `services/game/games/secure-random.mjs` | källan till `lager/slump/`, port och kvitto till `kontrakt/slump.ts` | filen delas, så att den rena delen bara använder `createHash` |
| Bordets logik | `services/game/games/blackjack/table/{coordinator,ports}.mjs` | `spel/blackjack/bord/` och `kontrakt/bordsportar.ts` | raderna 11–13 i `coordinator.mjs` hämtar filmbudget och uppspelning; tiden på rad 192 ersätts av `tidsmodell.ts` |
| Bordets lagring | `table/{postgres-store,audit-chain}.mjs`, `ops/neon-game/009-shared-blackjack.sql` | `lager/spelbord/` | `postgres-store.mjs:197` läser blackjackens platser och insatser, `:319` låser tiderna, och `audit-chain.mjs:5-6` importerar skobeviset |
| Plånboken | `table/postgres-wallet.mjs`, `ops/neon-game/008-shared-wallet.sql` | `lager/planbok/` | saldot ligger i spelarraden, som kontona också skriver i; det blir en egen rad |
| Spelarinloggningen | `services/game/storage/async-player-auth.mjs` | `lager/konton/spelare.ts` | partnernycklarna (rad 5) går bort; kontoreglerna hämtas ur klientmappen (rad 7) och flyttas till `kontrakt/`; försökstaken på raderna 67 och 79 ligger i processens minne och flyttas till databasen |
| Behörighetspolicyn | `packages/studio-access/server/partner-access-policy.mjs`, `studio-access-policy.mjs` | `kontrakt/behorighet.ts` | inget |
| Bolag och medlemskap | `ops/neon-studio/005-operators.sql`, `006-operator-audit.sql`; medlemsdelen av `operator-store.mjs` | `lager/bolag/` | skrivs om; publiceringen följer inte med |
| Transaktionen | `packages/storage/server/postgres-transaction-context.mjs`, `repository.mjs:67-107` | `lager/databas/` | inget |
| Realtidskanalen | `apps/speech/`, `packages/server-transport/` | `appar/realtid/` | talets tre adresser går bort |

**Etapp 4, kärnan**

1. `granser.ts`, de tre profilerna och `kontrakt/`. Kontrollerna finns före koden de vaktar.
2. `spel/blackjack/karna` och slumpen, med prov för regler, delning, sidoinsatser och skobevis.
3. `lager/databas`, ett rent grundschema per modul, databasrollerna och en neutral fixtur för bolag, spel och konfiguration.
4. `lager/planbok`, sedan `lager/spelbord` och `spel/blackjack/bord`. Provet med två överlappande motorer, `test/rooms/shared-room-overlap.mjs`, ska vara grönt här.
5. `lager/konton`, `lager/bolag` och `lager/publicering`.
6. `tjanster/spelserver` och `appar/realtid`. Etappen är klar när ett skript spelar en hel hand genom kanalen, utan gränssnitt.

**Etapp 5, ytorna**

1. `innehall/` med formaten för docka, bord, bakgrund och konfiguration, och `visning/` med den neutrala grunddockan.
2. **Mätning i telefon innan bordet byggs klart.** Fungerar inte 3D där ska vi veta det nu.
3. `appar/webb` med entré, lobby, inloggning och `spel/blackjack/klient`.
4. `appar/kontor`: spelbolagets vyer, sedan chefens.

**Etapp 6, studion**

1. Steg 4 och 5 först, med grunddockan. Då finns hela vägen från konfiguration till spel.
2. Steg 3 med rörelseschemat, nivå 1–4 och extra klipp.
3. `tjanster/dealerworker`, sedan steg 2 och steg 1.

## 7. Svagheter

De tre största svagheterna är priset för hårda gränser.

1. **Pengarna får en ny tabellgräns.** I dag vaktar databasens triggrar saldo, status och reservationer i samma rad (`008-shared-wallet.sql`, `shared_wallet_player_guard`). När plånboken blir en egen rad måste en spärrad eller stängd spelare stängas på två ställen i samma transaktion. Priset är att den känsligaste SQL-koden skrivs om i stället för att flyttas, och att pengaproven måste köras om mot riktig PostgreSQL. Reservvägen är att låta saldot ligga kvar i spelarraden; då delar två moduler en tabell och regel 4 får sitt första undantag.
2. **Gränsvakten är egen kod.** `granser.ts` blir några hundra rader (skattning) som vi själva måste hålla rätt. Den läser text, så SQL som byggs ihop av bitar kan slinka förbi. Databasrollerna fångar skrivningar som slinker förbi, men inte en läsning som rollen redan får göra. Det blir också cirka 20 små `package.json` (skattning).
3. **Vissa ändringar går genom tre eller fyra mappar.** Ett nytt val när man publicerar ett spel rör `kontrakt/`, `lager/publicering/` och två appar. Agenten slipper läsa resten, men diffen blir bredare. Det andra spelet kostar också extra: anslutningen i klienten och cirka hälften av koordinatorn (skattning) är gemensam bordslogik som ligger i `spel/blackjack` tills roulette byggs. **Bedömning:** det är rätt ordning, eftersom en gemensam del ritad efter ett enda spel brukar bli fel.

Två mindre svagheter finns också. Revisionskedjan har ett globalt lås (`postgres-store.mjs:166`), så alla bord skriver i kö. Det flyttas med oförändrat och blir ett tak om många bolag spelar samtidigt.

Tre mappar har ordet bord i namnet: `spel/blackjack/bord` är bordets logik, `innehall/bord` är hur bordet ser ut och `lager/spelbord` är det som sparas. Orden behöver stå i `README.md`.

## 8. Invändningar

Ingen förutsättning är fel. Två behöver ett tillägg.

- **Nummer 11 och 12 krockar med etappordningen.** Spelbordet byggs i etapp 5 och ska visa dealern i 3D, men dockan och scenen kommer i etapp 6. `innehall/`, `visning/` och den neutrala grunddockan (4,1 MB) måste in först i etapp 5, tillsammans med mätningen i telefon.
- **Nummer 16 säger inte vems resultatet är.** När en spelare i Scouts lobby sätter sig vid ett bolags bord finns två bolag: spelarens och spelets. Mitt förslag är att avräkningen sparar båda och att chefens översikt räknar på spelets bolag.
