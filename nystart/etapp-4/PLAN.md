# Etapp 4, steg 3 till 7: samlad plan

**Slutsats: planerna går att bygga efter, och 62 % av etappen ligger på `main`.** Dörrarna mellan stegen passar ihop i typkontrollen. Kritiken hittade 33 fel: 32 är åtgärdade i planerna och ett är avvisat. Steg 1, steg 2, steg 3, konton i steg 4, filerna i steg 5 och steg 7 del 0a, B och C är inne, med alla ändringar ur `dorrar.md`, avsnitt 6. Inget stoppar: bolagen och spelbordet byggs i arbetskopior.

- Detaljerna står i [dorrar.md](dorrar.md) och `plan-3.md` till `plan-7.md`. Säger de olika gäller `dorrar.md`. Svaret på varje fynd står i `slut.json`.
- Kvittona från de byggda stegen ligger i `steg-1/`, `steg-2/`, `steg-3/`, `steg-4-konton/`, `steg-5-filer/` och `steg-7-a/`.

## Läget 30 december 2026

| Steg | Vikt | Läge |
|---|---:|---|
| **1 Databasen** | 15 | På `main` (#1344). Jobbet `databas` har körts i GitHub Actions och är grönt. |
| **2 Spelkärnan** | 15 | På `main` (#1352). |
| **7 del 0a, B och C** (signering, realtidskanal och `verktyg/utrullning.ts`) | 4 av 10 | På `main` (#1349). |
| **5 start, A och B** (filerna, `grund/filer`) | 5 av 15 | På `main` (#1356). |
| **3 Plånboken** (`grund/planbok`) | 15 | På `main` (#1364). |
| **4 del 0 och A till C** (konton, `grund/konton`) | 8 av 15 | På `main` (#1359). |
| **4 del D och E** (bolagen) | 7 av 15 | Byggs i en arbetskopia. |
| Resten av **5** (publiceringen, del C till F) | 10 av 15 | Efter bolagen. |
| **6 Spelbordet** | 15 | Del 0, A till D och F byggs mot minneslagret i en arbetskopia. Proven som behöver ett utlagt spel, och stegets PR, väntar på publiceringen. |
| Resten av **7** | 6 av 10 | Inte påbörjat. |

- **62 % av etapp 4 ligger på `main`** (skattning): steg 1, steg 2, steg 3, 8 av steg 4:s 15 (konton), 5 av steg 5:s 15 (filerna) och 4 av steg 7:s 10. Vikterna är en skattning av arbetsmängd.
- **Ordningen in i `main` blev:** `ws` (#1346), steg 7 del 0a, B och C (#1349), steg 1 (#1344), steg 2 (#1352), filerna i steg 5 (#1356), konton i steg 4 (#1359), databasfil `003` (#1361) och steg 3 (#1364).
- **En röd hemlighetskontroll stoppar inte längre en merge.** Ägaren 30 december: "Koppla bort gitguardian". GitGuardian är ingen obligatorisk check. Blir den röd läser ledaren raden och mergar om det inte är en riktig hemlighet. Kvar som skydd: GitHubs hemlighetsskanning med push-spärr och `verktyg/repo.ts`. Det som fälldes i steg 1 var kod utan hemligheter: två tilldelningar till `username` och `password` efter varandra, och en nyckel `password` med en variabel som värde.

**En extern granskning 30 december gav arbetet 8,5 av 10 och fem punkter.**

| Punkt | Utfall |
|---|---|
| Installationen på Vercel | Utrullningen av #1349 föll: webbens `npm ci` tömde `node_modules` efter kanalens installation. #1351 gav båda tjänsterna i `vercel.json`, `webb` och `realtidskanal`, samma `installCommand` och är kontrollerad mot Vercel efter merge: utrullningen är grön och `/shared-room/halsa` visar rätt commit. En formregel i `verktyg/form.ts` vaktar att de två installationerna är lika (#1360). |
| En runda får inte peka på ett annat bords sko | Låg redan i steg 1 (#1344). `rounds_shoe`, `table_audit_round`, `table_audit_shoe`, `ledger_round` och `settlements_round` är sammansatta främmande nycklar som bär bordet, med negativa prov i `grund/databas/prov/schema-bord.test.ts` och `schema-planbok.test.ts`. |
| Det låsta ska vara fast | Luckan fanns: nya rader gick att lägga i ett rörelseschema eller en bakning som en låst scenversion pekar på. Den är stängd i databasfil `003` (#1361). Numren 001–009 är steg 1:s, och `003` är utdelad. Ett schema växer fortfarande, genom en ny version (`dorrar.md`, 2.9). |
| 3D-provet satte storlek och pixeltäthet varje bildruta | Rättat (#1360): storlek och pixeltäthet sätts bara när ytan ändras (`prov/klick/sida/ritmatt.ts`). Hör till etapp 5. |
| Databas-PR:en | Synkad med `main` och mergad med alla prov gröna. |

## Stegen

| Steg | Delar som går samtidigt | Filer ur flyttlistan | Gamla provfall → tas in | Nya prov | Väntar på |
|---|---|---:|---|---|---|
| **3 Plånboken** | Öppning, sedan A plånbok, B konto, C läsning, D kontroll | 12 | 67 → 27 | 31 nekade fall och 12 krav till | Steg 1 |
| **4 Konton och bolag** | Start, sedan A–C konton, D–E bolag | 73 | 327 → 195, och 13 ur två filer utan `test()` | 35 krav | Steg 1. Steg 3 för två prov. |
| **5 Filer och publicering** | Start, sedan A–B filer, C–F publicering | 34 | ungefär 81 → 68 | 30 krav | Filer: steg 1. Publicering: steg 4. |
| **6 Spelbordet** | Start, sedan A lager, B körning, C händelser, D koordinator, E databasprov, F skobevis | 27 | 215 → 200, och 7 från tidigare steg | 32 krav, ungefär 160 fall (skattning) | Steg 1 till 5 |
| **7 Kanal och tjänster** | 0a, B ingress, C realtidskanal. Sedan 0b, A, D, E, F | 66 | 365 → 237 | 17 krav | 0a, B och C: steg 1. Resten: steg 6. |
| **Summa** | | **212** | **ungefär 1 055 → 747** | | |

Fall som inte tas in är strukna med skäl, täcks av ett nytt prov eller hör till en senare etapp. Varje plan har listan. Alla 64 nummer i skyddsnätet har en ägare eller ett skäl till att de väntar (`dorrar.md`, avsnitt 7).

## Byggordningen

| Omgång | Byggs samtidigt | Börjar när |
|---|---|---|
| Inne | Steg 1, steg 2, steg 3, steg 4 konton, steg 5 filer och steg 7: ingressen, realtidskanalen, `utrullning.ts` | På `main` |
| B | Steg 4 bolag, sedan steg 5 publicering. Bredvid: steg 6 mot minneslagret. | Bolagen och steg 6 byggs nu i arbetskopior. Läggs om på `main` före sin PR. |
| C | Steg 6 mot databasen. Bredvid: steg 7 del A. | Steg 3 och publiceringen är inne |
| D | Steg 7: spelservern, avbilden och en hel hand genom kanalen | Steg 6 är inne |

- **In i `main`:** inne är steg 7 del 0a, B och C, steg 1, steg 2, steg 3, 4 konton och 5 filer. Kvar, i tur och ordning: 4 bolag, 5 publicering, 6, resten av 7, 8.
- **Gemensamma filer** (`granser.json`, låsfilen, rollfilen, baslinjen) skrivs bara av ledaren. SQL-filen och raderna som hör till den går in i samma commit. Enda undantaget är steg 7 del E, som är ensam då.
- **Granskas av någon annan än den som skrev:** steg 3 del A och B, steg 4 `aktor`, `skydd`, `forsok` och `krav`, steg 6 del A och D, steg 7 `tilltrade`.
- **En granskare är förvalet i körfilen.** Utan argumentet `granskare` kör `etapp-4-steg.mjs` en. Pengar och behörighet får två: `granskare: ['granser', 'beteende']`. En tom lista eller ett okänt id stoppar körningen innan något byggs.

## Lämnat mellan stegen

Det här har ett bygge eller en granskning lämnat till ett senare steg. Varje rad stryks när den är gjord.

| Från | Till | Vad |
|---|---|---|
| Steg 3 | Steg 6 | Tillträdet till ett bord prövar spelarens valuta mot spelets före första insatsen, med ett prov som faller utan prövningen. |
| Steg 3 | Steg 6 | Alla spelare i en runda avräknas i samma transaktion, och bokföringen kontrolleras efter varje databasprov. |
| Steg 3 | Etapp 7 | `insats_utan_avrakning` syns i bordets senaste runda först när någon annan i rundan är avräknad, när nästa runda drar sin första insats eller efter ett dygn. Larmet ställs efter det. |
| Steg 4 konton | Steg 4 bolag | Rollen `chief` har rätten `konto.bjud_in` fast bara `admin` går att bjuda in. En roll ska aldrig ha en rätt den inte kan använda. |
| Steg 4 konton | Steg 4 bolag | En stulen session kan fördröja sin egen återkallelse (allvar 2). Mäts igen när bolagens kommandon finns. |
| Steg 4 konton | Etapp 5 (5.0 PR 2) | `klientadress` ger plattformens egen adress, aldrig första värdet i en rå `x-forwarded-for`. |
| Steg 4 konton | Etapp 5 (5.0 PR 3b) | `begarNyttLosenord` svarar långsammare när kontot finns, eftersom svaret väntar på mejlet (allvar 2). |
| Steg 4 konton | Steg 6 och 7 | `lasOmAktor` anropas inte efter en sparpunkt i samma transaktion. Steg 7 städar gamla rader i `identity.sessions`. |
| Steg 5 filer | Steg 5 publicering | `provaScen` körs efter skrivningen, i samma transaktion. En enda part delar ut `bake_version`. |
| Databasfil `003` | Egen lapp | En fil som en låst scen visar kan falla ur `studio.scene_files`. Installationsplanen upptäcker inte en borttagen trigger för `scene_locks_*`. |
| Databasfil `003` | Etapp 5 F6 | En scen av slaget stillbild har tomt schema och tom bakning, och det ska gå ihop med låsen. |

## De fem största riskerna

Skattningar, 1 till 5.

| # | Risk | Sannolikhet | Påverkan | Skydd |
|---:|---|---:|---:|---|
| 1 | Pengakoden byter allt på en gång: ören, id:n, tabeller och utbetalning. Ett missat ställe ger fel med faktor hundra. | 3 | 5 | 200 inspelade rundor ur den gamla koden spelas om. Bokföringen kontrolleras efter varje databasprov. |
| 2 | Spelaren får ett fel fast insatsen är lagd, och klienten lägger den en gång till. | 3 | 5 | Samma `commandId` ger det sparade svaret. Provet finns i steg 7, och kravet på klienten går till etapp 5. |
| 3 | En rutt glömmer att pröva vem som frågar. Då kan ett annat bolags pengar synas. | 3 | 5 | Läsningarna kräver ett bevis som bara prövningen ger. En skrivning utan omläsning rullas tillbaka. En ny funktion utan nekat prov fäller provet. |
| 4 | Det globala låset finns kvar till steg 8 och döljer att ett finare lås saknas. | 4 | 4 | Proven av lås körs också utan det globala låset och ska ses falla. |
| 5 | Steg 3, 4 och 5 började byggas mot steg 1:s arbetskopia, innan steg 1 var inne. Det som byggs kan skilja sig från `main`. | 2 | 3 | Varje gren läggs om på `main` före sin PR, och `npm run kontroll` körs om på den riktiga sammanslagningen. |

## Det ledaren måste avgöra

| # | Fråga | Förslag | Senast |
|---:|---|---|---|
| 1 | När frågas ägaren om nya miljövariabler i Vercel? Spelservern på Render och fillagren har hans ja, se Avgjort. | En gång, om allt som är kvar. Steg 3 till 7 väntar inte på svaret. | Före första riktiga uppladdningen och före steg 8 |
| 2 | Hur får publiceringens dörr veta dealerns slag och bordets form? Den ska pröva samma villkor som spelarens val har (regel 5). Baslinjen har inget fält för film, och publiceringen läser inte `studio.table_designs`. | `Scenprov` bär det, som det redan bär scenens godkännande. | Före steg 5 del D |

**Avgjort**

- De 16 ändringarna i steg 1 och de fyra i steg 2 är gjorda och ligger på `main`. Den sextonde, ljuset på scenversionen, togs bort ur baslinjen innan steg 1 gick in (`dorrar.md`, avsnitt 6).
- **Spelservern på Render har ägarens ja** (30 december). Det täcker tjänsten, dess miljövariabler och den första utrullningen, som en åtgärd. Ledaren säger till innan den görs, i steg 7. Senare ändringar kräver nytt ja. Tjänsten heter `spelserver` och är en web service.
- **Fillagren har ägarens ja** (29 december): ett privat och ett publikt. De skapas när leveransen behöver dem, och ledaren säger till då.
- **Mejl går troligen genom Resend** (enligt ägaren, inte läst mot tjänsten). Inget nytt konto.
- **Beroendet `ws` har version 8.23.4**, inte planens 8.22.0, som har en känd sårbarhet. Det är inne på `main`.
- **Scen och bolag** har sex regler från 30 december: en scen är ett färdigt paket, utvecklaren lägger ut till ett eller flera bolag, bolaget väljer dealer, bakgrund och bord var för sig, en återkallad scen stoppar bara nya val, och en ändrad scen följer med vid nästa runda. Bolagets val av bakgrund och bord är två kolumner i databasfil `032`, i steg 5 del D. Det som rör etapp 4 står i `dorrar.md`, 2.9.
- **En ändrad scen ger en ny spelversion per spel** som använder den, skriven av *Lägg ut* i etapp 6. Inga dörrar i etapp 4 ändras (`dorrar.md`, 2.9).
- **`spelserver` har ingen rätt på `publish.game_addresses`.** Rollfilen och matrisen på `main` ger den inte, och steg 1:s prov låser det. Läser spelservern adressen i steg 6 läggs rätten till, med skälet i matrisen.
- **Fixturens två stillbilder ligger i det publika lagret** på `main`, så lobbyns prov i steg 5 del F får en stillbild.
- **Bolaget får läsa skobeviset för sina egna bord** (ledaren 29 december), genom ytan `operator` i kanalens krav. Det byggs i etapp 5 (5.3 PR 7), med ett prov att ett annat bolags bord nekas. Etapp 4 bygger rutten för chefen.
- **Påfyllningen av demokronor behåller dagens regel i etapp 4** (ledaren 29 december). En gräns på antalet tas upp med ägaren när bordet går att spela.

**Ledaren gör också:** starten för varje steg, databasfil `003`, och en avstämning mot skyddsnätet före varje merge.
