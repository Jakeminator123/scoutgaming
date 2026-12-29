# Kritik av målbilden: går den att bygga och kontrollera?

**Slutsats.** Trädet går att bygga, men inte med reglerna som de står. Åtta saker i [MALBILD.md](../MALBILD.md) är fel. Tre av dem stoppar arbetet: regel 3 släpper igenom klocka och slump, regel 9 gör varje PR i etapp 4 röd, och flyttplanen lägger filer i `grund/` som läser `spel/`. Åtta saker saknas och två är oklara.

Läst: målbilden, underlagen, `.github/workflows`, `vercel.json` och `package.json`-filerna i scoutgaming, casinos container och games på `c639131`. Ett enda prov är kört, i en tillfällig mapp: fynd 1. **Bedömning** är eget omdöme. "Rad" utan fil gäller MALBILD.md. `BJ/` betyder `services/game/games/blackjack/`.

## Fel

**1. Regel 3 stoppar varken klocka eller slump (rad 120).**
- Målbilden säger att en typprofil utan Node och webbläsare fäller brotten. Men `Date` och `Math` hör till själva språket.
- Provat med TypeScript 7.0.2, `lib: es2024` och `types: []`: `Date.now()`, `new Date()` och `Math.random()` gick igenom. Bara `fetch` och `structuredClone` föll.
- `forslag-granserna.md:106` har den andra halvan, att `granser.ts` stoppar just de tre. Den försvann i målbilden.
- **I stället:** "Typprofilen stoppar nät, filer och databas. `granser.ts` stoppar `Date`, `Math.random` och `crypto`. Stommen får ett prov per förbud."

**2. Regel 9 gör etapp 4 röd (rad 126 mot rad 15, 363 och 408).**
- `form.ts` fäller ett spel som saknar en del. `karna` kommer i steg 2, `spelbord` i steg 6 och `klient` först i etapp 5.
- Rad 15 säger samtidigt att en mapp skapas först när dess första riktiga fil finns.
- **I stället:** `granser.json` har en rad per spel och slag med `status: byggs` och de delar som väntar. `form.ts` kräver att listan stämmer åt båda håll. En rad med `byggs` får inte läggas i spellistan i produktion, och listan är tom efter etapp 6.

**3. Ett paket per spel drar in 3D-koden i spelservern (rad 88, 124 och 129).**
- `spel/blackjack` är ett npm-paket med både `karna` och `klient`. Klienten läser `visning/scen3d`, så paketets `package.json` måste räkna upp `visning`, three och React.
- Regel 8 säger att spelservern aldrig läser `visning`. Jämförelsen mellan `package.json` och `granser.json` (rad 129) kan då inte bli sann, och `npm ci` i containern installerar three.
- Casino har just det problemet: `casino: studion/docker/webb.Dockerfile:8` stryker three ur `package.json` före installationen.
- Regeln om containerns innehåll (`forslag-driften.md:141`) kom inte med. Vad `npm ci` kräver av arbetsytorna är okänt (`ts-kedja-ci.md:258`).
- **I stället:** `klient/` får en egen `package.json`. Raderna i `granser.json` gäller undermappar (`spel/blackjack/karna`), inte bara paket. Lägg till: "`granser.ts` räknar ut vad spelservern når och jämför med `COPY` i Dockerfile." Containern byggs som prov i första steget i etapp 4.

**4. Tre rader i flyttplanen bryter mot regel 1 (rad 385, 388 och 389).** Alla tre lägger kod i `grund/spelbord` som läser spelet.

| Rad | Fil | Läser |
|---:|---|---|
| 385 | `BJ/table/audit-chain.mjs:5` | `digest` ur `shoe-proof.mjs`, som flyttas till `karna/skobevis.ts` |
| 388 | `BJ/presentation/outbox-presentation.mjs:6, 8` | spelhändelserna och koordinatorn |
| 389 | `apps/admin/lib/shared-table-proof-readout.mjs:5-6` | `verifyShoe` och `shoeClosingEvidence` |

- **I stället:** 385: `digest` flyttas till `grund/slump/kvitto.ts`, som både kedjan och skobeviset läser. 388: tolkningen av raden går till `spel/blackjack/spelbord`, och mottagaren i `grund/spelbord` får den som argument. 389: läsningen av rader till `grund/spelbord`, prövningen till `spel/blackjack/spelbord`.

**5. Innehållsslagen läser varandra mer än målbilden säger, och två par blir cirklar (rad 129 och 247).**
- `rigg/baka.ts` räknar om ett spår till en viss docka och behöver dockans format. `dockor` läser riggens leder. Alltså rigg → dockor → rigg.
- Spårets typ hämtas i dag ur figurmodellen (`games: rorelser/spar.ts:1`), medan bakningen läser spåret. Alltså rigg → rorelser → rigg.
- `scener` måste läsa dockor, bord, bakgrunder och scheman, och `rorelsescheman` måste läsa rörelsernas ankare. Inget av det står bland de kända undantagen.
- Bakningen läser också spelet: `games: produktion/dealerglb.ts:5-6` och `produktion/grunddocka.ts:5-9`. Rad 247 nämner bara beroendet av studion.
- **I stället:** flytta `baka.ts` till `innehall/dockor/` och låt `rorelser/format.ts` äga spårets typ. Skriv ordningen: `bord` och `personer` → `rigg` och `rorelser` → `dockor` och `rorelsescheman` → `scener`, där var och en bara läser åt vänster. Listan över klipp skickas in till bakningen.

**6. Regel 10 fångar inte rörelsespår (rad 127).**
- Provet nekar "filtyper och stora filer", och målbilden säger att bara namn slinker förbi.
- Spåren är JSON: 215 spår på 23,2 MB (`studio-kontrakt.md`, 1.4), alltså cirka 0,1 MB styck. Filtypen är tillåten och gränsen är 1 MB.
- **I stället:** "Provet nekar också JSON i `innehall/`, utom en kort lista (`leder.json`, `mimik.json`, `handprofiler.json` och nivåfilerna), och varje fil med fältet för rutornas lägen." Ett litet konstgjort spår till proven står på listan.

**7. CI-jobbet `databas` har ingen etapp (rad 269).**
- `bygg` börjar i etapp 3 och `spelserver` i etapp 4, men om `databas` sägs inget. Riggen och schemat kommer i etapp 4 (rad 357–359).
- Noll körda prov är rött (rad 271). Finns jobbet i stommen blir stommens egen PR röd.
- **I stället:** "`databas` från etapp 4, i samma PR som riggen. Stommens CI har `kod`, `bygg` och `CI`."

**8. Beviset "en tom provmapp gör CI rött" går inte att köra (rad 288).**
- Git sparar inte tomma mappar (`ts-kedja-ci.md:218`). Stommen har dessutom egna prov i `verktyg/`, så summan blir aldrig noll.
- Samma sak döljer en trasig flytt senare: försvinner planbokens alla prov är summan fortfarande stor.
- **I stället:** `verktyg/prov.ts` räknar prov per jobb och per mapp som har en `prov/`-del i `granser.json`. Beviset i stommen: ett provfilsnamn stavas fel, och `CI` blir rött.

## Luckor

**9. Ingen säger hur spelets krav når innehållet och publiceringen (rad 118, 379 och 468).**
- Regel 1 förbjuder `innehall` och `grund` att läsa spelet. Ledarens lösning, att kraven skickas in som argument, står inte i målbilden.
- Koden har beroendet i dag: `apps/admin/lib/partner-assignment.mjs:14` och `partner-table-api.mjs:13` läser gränserna, som flyttas till `spel/blackjack/kontrakt`. Båda ska till `grund/publicering`.
- Publiceringen behöver också veta om scenen är hel, licensierad och godkänd. Det vet `innehall/scener`, som `grund` inte får läsa.
- **I stället:** "Appen i `ytor/` hämtar gränser, tider och handlingar ur spelets kontrakt, låter `innehall/scener/kontroll.ts` pröva scenen och lämnar resultatet till `grund/publicering`. Allt sker i en transaktion." Provet att standard-1 täcker spelets handlingar ligger i `spel/blackjack/prov`.

**10. Grenvaktens utlösare och nödutgång saknas (rad 272).**
- Dagens vakt kör `pull_request_target` (`.github/workflows/foreign-branch-guard.yml:10`), så att en PR inte kan ändra regeln som prövar den. Med vanlig `pull_request` försvinner skyddet.
- Följden är att stommens PR bara prövas av den gamla vakten. Den nya körs första gången i nästa PR. Är den trasig kan ingen PR laga den, och AGENTS.md förbjuder att gå förbi checkarna (rad 290).
- **I stället:** ange `pull_request_target` utan checkout. Pröva villkoret i ett prov i `verktyg/` med tre fall: rätt gren, fel gren, fel konto. Skriv att Jakob får merga förbi checken en gång om den nya vakten är trasig.

**11. Regel 4 går inte att läsa ut ur koden som den står (rad 121).**
- Tabellerna heter `tables`, `games`, `rounds`, `jobs` och `scenes`. Det är vanliga ord i kod.
- Dagens lagring bygger dessutom namnet: `${schema}.shared_table_rooms` (`BJ/table/postgres-store.mjs:99`). `forslag-granserna.md:107` krävde utskrivet schemanamn.
- Det står inte om regeln gäller läsning. Lobbyn och chefens rapport läser tabeller från flera ägare.
- `prov/fixtur` måste skriva en hel scenkedja med SQL men är inte undantagen.
- **I stället:** "Tabellnamn skrivs alltid ut med schema (`play.tables`), aldrig ihopsatt. Bara ägaren skriver. En annan mapp får läsa om `granser.json` säger det. `prov/` och `grund/databas` är undantagna."

**12. Riktningen inne i `grund/` är inte bestämd (rad 129).**
- Tio mappar, men bara ett förbud: planbok läser inte spelbord. Där ligger pengar och inloggning, och `konton` och `bolag` byggs i samma steg och behöver varandra (rad 376).
- **I stället:** skriv ut listan. Förslag (Bedömning): alla får läsa `databas`; `bolag` → `konton`; `planbok` → `konton`; `publicering` → `bolag`; `spelbord` → `planbok`, `publicering` och `slump`. `slump`, `filer`, `ingress` och `jobb` läser inga andra än `databas`.

**13. Regel 2 går att gå runt med en relativ import (rad 119).**
- `exports` gäller bara när man importerar paketet vid namn. `../../grund/planbok/saldo.ts` prövas inte av Node eller typkontrollen.
- **I stället:** "`granser.ts` fäller varje relativ import som lämnar paketet." Ange också hur paketen heter, till exempel `@scout/grund-planbok`, eftersom regeln bygger på namnet.

**14. `skyddad()` och `oppen()` har ingen plats i trädet (rad 123).**
- Webben, studion och spelservern behöver dem alla. Det står inte heller om sidor och serverfunktioner (`'use server'`) räknas som rutter. En serverfunktion är en öppen adress som `form.ts` inte ser.
- **I stället:** båda ligger i `grund/konton`. Regeln gäller varje `route.ts` och varje kommando i spelserverns kanal. `'use server'` är förbjudet, som i `forslag-granserna.md:109`. Sidor läser bara data genom funktioner som kräver en prövad aktör.

**15. Delad kod utanför appen tappar sin stil (rad 64 och 257).**
- Webben och casinos sidor använder Tailwind 4, som söker klassnamn från appens mapp. `visning/utseende` och `spel/blackjack/klient` ligger utanför. Då byggs sidan utan fel men ser trasig ut.
- Admin pekar redan ut sin källa för hand (`apps/admin/components/admin/tool-css/globals.css:12, 17`). Målbilden nämner inte Tailwind.
- **I stället:** säg om Tailwind är med. I så fall: "`visning/utseende` har stilfilen med en `@source` per delad mapp", och ett prov i etapp 5 som letar efter en känd klass i den byggda filen.

**16. Full radering saknar väg i databasen (rad 198 och 250).**
- En raderad person ska pausa spelen som visar dockan. Raden i `games` skrivs bara av webben, och varken studion eller dealerworkern har rätt till den.
- Datamodellen har en tredje databasfunktion för radering (`datamodell.md:215`), men målbilden nämner bara två.
- **I stället:** lägg till den tredje funktionen. Den pausar spelen, och bara dealerworkern får köra den.

## Oklart

**17. Vercel prövas för sent (rad 262, 283 och 432).**
- Realtidskanalen "buntas till en fil" står som fakta. I dag pekar tjänsten på en incheckad fil, `server.mjs` (`vercel.json`), och bygget gör bara `node --check` (`apps/speech/package.json`). En ingång som skapas av bygget är oprövad, och filen får inte checkas in enligt förbudet mot JavaScript.
- `dom-agenterna.md`, avsnitt 5, ville pröva det i etapp 3. Målbilden ger det till sista steget i etapp 4.
- Bara `main` byggs på Vercel, så låsfilen i roten prövas först efter merge.
- Reserven "en låsfil per app" går inte ihop med arbetsytor i roten.
- **I stället:** stommen har en liten `tjanster/realtidskanal` som bara svarar på en hälsofråga. Före merge görs ett förhandsbygge från grenen. Reserven blir: installationskommandot körs från roten.

**18. Slutprovet i etapp 4 saknar ingång (rad 404).**
- Skriptet ska spela en hand på Render. Spelservern tar bara emot trafik som är signerad av webben (`ops/cloud/vercel-ingress.mjs:11-13`), och inloggning och publicering får sidor först i etapp 5.
- Det står inte vem som skapar kontot, spelet och scenkedjan i den riktiga databasen, eller hur de tas bort.
- **I stället:** antingen läggs webbens rutter för inloggning och kommando in i etapp 4, eller så säger målbilden att skriptet kör `grund/konton` och signerar själv, med ett provbolag som raderas efteråt.

## Mindre

- Stommens prov förbjuder ny JavaScript och kontrollerar länkar, men `nystart/` undantas bara från typ- och lintregler (rad 279). Mappen har tre `.mjs`-filer. Skriv att undantaget gäller också `verktyg/repo.test.ts`.

## Det här höll

Sexton påståenden prövades och höll. De viktigaste: stommens PR klarar den gamla grenvakten, eftersom den läser sina filer från `main`. Kravet på namnen `CI` och `Foreign branch guard` är rätt beskrivet. Raderna i `coordinator.mjs` (11–13, 147–157, 192) stämmer, liksom cirkeln mellan plånbok och bord. Tabellerna blir 45. Next kan kompilera kod utanför appens mapp, som casino gör med `turbopack.root`. Alla länkar i `nystart/` leder till en fil.
