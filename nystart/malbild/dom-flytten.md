# Dom: går koden att flytta?

**Slutsats.** `forslag-driften.md` vinner, men inget av förslagen går att bygga som det står. Driften lägger inloggning, bolag, pengar och roller så att de stämmer bäst med datamodellen, och är ensam om att ha en plats för personer och samtycke. Ta gränserna mellan modulerna ur `forslag-granserna.md` och flyttordningen i etapp 4 ur `forslag-produkten.md`. Alla tre har glömt det delade bordets kanal och klient: cirka 4 200 rader i 19 filer med domen IN saknar egen rad i flyttabellerna.

Koden är läst på `09a3002b` (senare commits rör bara `nystart/`). Inga prov är körda. Poängen är **Bedömning**. `bord/` är kort för `services/game/games/blackjack/table/`, `rum/` för `services/game/shared-room/`.

## 1. Poäng

3 är godkänt utan mer. Min lins är flyttbarheten; de andra raderna är lästa med den i minnet.

| | Produkten | Driften | Gränserna |
|---|---|---|---|
| Tydlighet | **4** Sex rotmappar och en ordlista. Fyra Next-appar gör trädet större än produkten. | **3** Rätt men långt; `paket/` har tolv syskon utan ordning. | **3** Åtta rotmappar, och ordet bord i tre av dem (medges i dess avsnitt 7). |
| Följer besluten | **4** Alla följda. Editorn i steg 3 tros kunna göra nya klipp. | **4** Alla följda. Eget Vercel-projekt för studion är ett tillägg ingen bett om. | **3** Spelmappen har rätt form, men full radering per person har ingen ägare i trädet. |
| Flyttbarhet | **3** Bäst ordning och ensam om att se `bord/postgres-runtime.mjs:57`. Pengar och bord importerar varandra, och inloggningen blir kvar i motorn. | **4** Mest fullständig tabell och rätt om att fyra omskrivna filer är för få. Säger "ordagrant" om plånboken, där det inte går. | **3** Bäst skarvar tack vare `kontrakt/`. Missar `bord/postgres-runtime.mjs` och delar spelarraden mer än nödvändigt. |
| Kontrollerbara gränser | **3** Tio regler, men ingen regel om importer inne i `grund/`, där pengarna ligger. | **4** Nio regler, roller per enhet och containerns innehåll räknat ur importerna. Förbjuder inte att `paket/` importerar `spel/`. | **4** Regelfil och tre typprofiler, delvis provade. Den rena profilen fäller dagens kärna, se avsnitt 2. |
| Drift | **3** Fyra byggen, och ingen kan logga in som chef om spelservern står still. | **4** Säger vad som händer när varje enhet står still. Studions kaka över två projekt är oprovad. | **3** Sex enheter; lobby och inloggning hänger på spelservern. |
| Studion | **3** Fasta filer per slag, men person och samtycke göms under `dockor`. | **4** `innehall/personer`, lätt variant och bakning har egna platser, i rätt etapp. | **2** Poser räknas ut i spelarens webbläsare, och alla slag delar en tabell. |
| **Summa av 30** | **20** | **23** | **18** |

## 2. Prövade påståenden

Elva påståenden prövades mot koden. Fem håller och sex håller inte.

**Håller**
- Saldot ändras med `UPDATE` i fem filer (gränserna). Det är åtta ställen; alla utom `bord/postgres-wallet.mjs:63` ligger i kod som raderas eller skrivs om.
- `rum/shared-room-access.mjs` har elva importer från `packages/presentation` (driften), på rad 2 till 10, 13 och 14.
- Varje bordskommando tar två lås för hela databasen (driften): `rum/shared-room-service.mjs:240-258` och `packages/studio-registry/server/repository.mjs:88-89`. Ett tredje tas i `bord/postgres-store.mjs:166`.
- Blackjack syns i lagringen på rad 197, 239–252 och 319 (alla tre).
- Bordet läser sina regler genom en egen port, `latest` och `frozen` (produkten): `bord/postgres-store.mjs:254-262`.

**Håller inte**
1. *Protokollet: det delade bordets kod har inga importer utanför IN.* `bord/coordinator.mjs:12` importerar `native-room-game-budget.mjs`, som har domen RADERA, och rad 13 en fil med domen OSAKER. `bord/postgres-runtime.mjs:2` drar in koordinatorn. Lagringen och plånboken är däremot rena.
2. *Gränserna: inget behöver klippas i spelkärnan.* `core.mjs:10` importerar `services/game/games/secure-random.mjs`. Den hämtar `randomBytes` och `randomUUID` (rad 6) och läser `process.env.NODE_ENV` (rad 42). Båda är förbjudna i den rena profilen. Spärren mot frö i produktion ligger just på rad 42 och måste flyttas till slumpens källa, inte försvinna.
3. *Gränserna: inget behöver klippas i transaktionen.* `repository.mjs:67-107` hänger på Studions omfång, två globala lås, rummens administration och Studions feltyper. Bara `postgres-transaction-context.mjs` är ren.
4. *Driften: plånboken flyttas ordagrant.* `bord/postgres-wallet.mjs:2` hämtar sina feltyper ur bordets `ports.mjs`, och `bord/postgres-store.mjs:5` hämtar plånboken. `paket/planbok` och `paket/bordsmotor` importerar då varandra. Samma cirkel uppstår i produktens `grund/`. Datamodellen byter dessutom decimaltal mot hela ören.
5. *Driften: `postgres-runtime.mjs` läggs i `paket/bordsmotor` utan anmärkning.* Filen har blackjacks koordinator som förval (rad 2 och 57), så paketet skulle importera spelet.
6. *Produkten: bytet till egna spelversioner kräver ingen ändring i koordinatorn.* Portarna räcker, men koordinatorn läser också `leadMs` och `cardMs` ur den frysta inställningen (`bord/coordinator.mjs:192`). De fälten finns inte i datamodellens `game_versions`.

## 3. Största felet i varje förslag

- **Produkten: spelservern får fortsätta vara navet.** Webben har ingen databas, så inloggning, registrering och lobby måste gå genom motorn. Det är de uppgifterna som gjort `services/game/server.mjs` till en knutfil på 1 313 rader. Datamodellen säger tvärtom att webben loggar in och att motorn bara läser sessionen (avsnitt 4 och 6). Försökstaken ligger i processens minne (`async-player-auth.mjs:67, 79`), och förslaget nämner det inte.
- **Driften: "nästan ordagrant" är för optimistiskt, och rolltabellen stoppar kommandona.** Spelservern får enligt tabellen bara läsa sessioner och konton. Men behörigheten prövas med `FOR SHARE` på konto och session (`services/game/storage/shared-command-auth.mjs:79, 84, 89`). PostgreSQL kräver då ändringsrätt på minst en kolumn. Datamodellen har lösningen: rätt på `last_seen_at` och `last_used_at`.
- **Gränserna: saldot bryts ut från spelarens status.** Dagens trigger vaktar saldo, valuta och status i samma rad (`ops/neon-game/008-shared-wallet.sql`, `shared_wallet_player_guard`). Förslaget säger självt att den känsligaste SQL-koden då skrivs om. Det behövs inte. Datamodellen låter `players` behålla alla tre och flyttar i stället inloggningen till `accounts`. Då kan triggrarna följa med i sak.

**Gemensamt fel.** Ingen flyttabell har en egen rad för dessa filer med domen IN:

| Filer | Rader | Vad som krävs |
|---|---:|---|
| `rum/`: `command`, `command-contract`, `upgrade`, `http`, `origins`, `entry` | 533 | Flyttas nästan rakt av till spelserverns kanal. |
| `rum/shared-room-channel.mjs` | 496 | Rensas från chatt, repliker och tal (rad 1–3), sedan flyttas den. |
| `rum/`: `access`, `service` | 810 | Skrivs på nytt. Bara driften säger det. |
| `shared-command-auth.mjs`, `presentation/postgres-receiver.mjs` | 178 | Den första till konton. Den andra faller om utkorgen utgår. |
| `services/game/public/shared-room-{app,client,command-client,controller,layout,shortcuts,view,waiting}.mjs` | 2 178 | Anslutning, kommando-id och kontroll flyttas; vyn skrivs om i casinos utseende. |

**De fyra knutfilerna.** `operator-store.mjs` hamnar rätt i alla tre: delas i bolag och publicering. `server.mjs` får bara en egen rad i produktens flyttordning. `repository.mjs` lever vidare bara som transaktionen, men ingen säger det rakt ut. `studio-native-runtime.mjs` nämns inte i något förslag, fast 64 filer nämner den. Den ska upplösas: sessionen till `konton`, databasen till `databas/kod`, resten bort.

## 4. Det som ska tas med

- **Ur driften:** enheterna, en databasroll per enhet, `Omfang` som kräver prövad session, `innehall/personer`, `latt.ts` och `baka.ts` i etapp 5, två objektlager, och regeln att spelservern aldrig når studions filer.
- **Ur gränserna:** `kontrakt/` med bordets portar och feltyper, som bryter cirkeln mellan pengar och bord. Också `granser.json`, typprofilen för ren kod, `skyddad(...)` på varje rutt och tabellen över vad en agent behöver läsa.
- **Ur produkten:** ordlistan, facit genom att köra dagens databasprov på `09a3002b` först, ordningen databas, slump, pengar, konton, publicering, bord, och regeln "flytta filerna hela, få proven gröna, dela sedan".
- **Ur underlagen:** datamodellens `players` och `accounts`, låsordningen, kolumnrätten för `FOR SHARE`, skyddsnätets rigg som inte får hoppas över, `CI` med `if: always()`, och bakade rörelser till spelaren.
- **Ur koden:** en väg med fasta tider finns redan. `bord/coordinator.mjs:192` räknar `durationMs ?? cfg.leadMs + draws * cfg.cardMs`, och rad 150 hoppar över filmkontrollen när inställningen saknar filmmaterial. Filmen kan alltså klippas bort utan en ny tidsmodell: behåll den högra halvan.

## 5. Motsägelser mellan förslagen och underlagen

| # | Motsägelse | Så bör ledaren döma |
|---|---|---|
| 1 | Skyddsnätet (avsnitt 7) vill binda om prov medan solobordet finns och radera sist. Protokollet tömmer `main` i etapp 3, före etapp 4. | Kör jämförelsen i frysningens låsta klon på `09a3002b` och spara utfallen per frö som facit. |
| 2 | Datamodellen har fem scheman. Produkten och gränserna kräver ett schema per modul. | Behåll datamodellens fem. Ägaren skrivs per tabell i `granser.json`, inte i schemanamnet. |
| 3 | Gränserna lägger en `schema.sql` i varje lagermapp. Datamodellen kräver en numrerad filserie. | En serie i `databas/schema`; tabellerna pekar på varandra över modulerna. |
| 4 | Person, samtycke och underlag är tre tabeller. Bara driften har en mapp för dem. | `innehall/personer`. |
| 5 | Gränserna räknar ut poser i webbläsaren. Studiokontraktet mätte 12 till 16 ms per ruta på en dator. | Baka per docka. |
| 6 | Alla tre behåller utkorgen; datamodellen tar bort den. | Flytta med utkorgen kvar. Byt formen i en egen PR när proven är gröna. |
| 7 | Datamodellen byter den globala revisionskedjan mot en per bord. Gränserna flyttar den oförändrad, driften kallar bytet en ändring. | Byt per bord, också i en egen PR. `shoeClosingEvidence` kräver att första raden har `seq` 1 (`bord/audit-chain.mjs:35`), och det gäller även per bord. |
| 8 | `settlements` har ett bolag. Alla tre förslag vill spara både spelets och spelarens. | Fråga Jakob om Scouts spelare får spela hos andra bolag. Svaret avgör en nyckel i grundschemat. |
| 9 | Driften har fasta tider i kod, datamodellen har längder i rörelseschemat, skyddsnätet säger spelversionen. | Fasta tider i `spel/blackjack`, kopierade till spelversionen vid publicering. Klippen ska rymmas i dem. |
| 10 | Skyddsnätets fixtur nämner bara scener. Datamodellens nycklar kräver också rader för fil, rigg, dealer, bord, bakgrund och rörelseschema. | Fixturen lägger in en komplett scenkedja redan i etapp 4. |
| 11 | Gränserna bygger bordet (steg 4) före publiceringen (steg 5), men bordet öppnas bara om en spelversion finns (`bord/postgres-store.mjs:107-116`). | Publiceringen före bordet, som produkten har. |
| 12 | Frysningen räknar med en gemensam app-roll. Datamodellen och driften delar den. | Delade roller. |

## 6. Ordning för etapp 4 till 6

**Etapp 4**
1. Facit: dagens databasprov och fuzz i den låsta klonen, utanför `main`.
2. `databas/`, rigg med riktig PostgreSQL och neutral fixtur med hel scenkedja.
3. `kontrakt/`, `slump`, `karna`. Spärren mot frö i produktion flyttas till slumpens källa.
4. `planbok`, sedan `konton` och `bolag`, sedan `publicering`.
5. `spelbord` och koordinatorn: klipp rad 11–13 och vänd de fyra presentationsproven i samma PR.
6. Kanalen: `access` och `service` nya, resten av `rum/` flyttas. Spelserver och realtid. En hand spelas av ett skript.
7. Egna PR:er: hela ören, kedja per bord, utkorgen bort. Grundschemat får skrivas om fram till etapp 7.

**Etapp 5:** formaten i `innehall/`, `scen3d`, lätt docka och bakning, mätning på en riktig telefon, sedan spelarens webb, bolaget och chefen. Protokollet lägger dockan i etapp 6; alla tre arkitekter säger att den måste in tidigare, och de har rätt.

**Etapp 6:** scen och publicering först, sedan rörelser, sedan dealerworkern med docka och input. Bygg workerns Linux-avbild som eget prov redan under etapp 5.

## 7. Sammanvägt träd

```text
scoutgaming/
├─ appar/                    Vercel, ett projekt tills kakan över två är provad
│  ├─ webb/                  inloggning med rollval, entré, lobby, bordssida, bolag, chef
│  ├─ studio/                steg/{input,docka,rorelser,scen,lagg-ut}
│  └─ realtid/               socketbryggan till spelservern
├─ tjanster/                 Render, rullas ut för hand på låst commit
│  ├─ spelserver/            start, kanal/ (ur shared-room), klocka, spel.ts; inga regler
│  └─ dealerworker/          jobb i TypeScript, python/ med riggkedjan
├─ spel/blackjack/           roulette får samma form
│  ├─ karna/                 regler, runda, sko, skobevis; ren kod
│  ├─ bord/                  koordinator, tider, skoavslut, gränsprofiler; bara portar
│  ├─ rorelse/               spelhändelse till handling
│  ├─ klient/                anslutning, kommando-id, vy, uppspelning
│  └─ prov/
├─ innehall/                 format, kontroll och lager per slag; filerna ligger i Blob
│  ├─ personer/              samtycke, underlag, full radering
│  ├─ dockor/                tung och lätt variant
│  ├─ rigg/                  leder.json, mimik.json, handprofiler.json, figur, bakning
│  ├─ rorelser/
│  ├─ rorelsescheman/
│  ├─ bord/                  mått och val
│  ├─ bakgrunder/
│  └─ scener/                dealer, bord, bakgrund och schema i låsta versioner
├─ kontrakt/                 bordets portar och fel, slumpport, belopp, kanal, behörighet
├─ paket/
│  ├─ konton/                inloggning, sessioner, försökstak, prövning under lås
│  ├─ bolag/                 medlemmar, journal, Omfang
│  ├─ publicering/           tilldelning, spel, spelversion, lobbyns katalog
│  ├─ planbok/               saldo och status, reservation, journal, avräkning, rapport
│  ├─ spelbord/              lagring, kvitton, kedja, klocka; importerar aldrig spel/
│  ├─ slump/  ingang/  jobb/  filer/
│  └─ scen3d/  utseende/
├─ databas/                  schema/ (en numrerad serie), roller/, kod/, installera.ts
├─ prov/                     fixtur, PostgreSQL-rigg, prov online
├─ verktyg/                  granser.ts, utrullning, startinnehåll
└─ granser.json              tillåtna importer och tabellägare per modul
```
