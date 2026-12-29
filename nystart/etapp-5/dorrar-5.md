# Etapp 5: ytornas behov mot kärnans dörrar

**Slutsats.** Etapp 4 täcker nästan allt. Ytorna använder 130 funktioner och typer ur kärnan (räknat): 115 finns, 6 är beställda av steg 1 och 2, 6 behöver en ändring och 3 saknas. Det blir elva små beställningar till steg 2 till 7 (del 2). Ingen kräver en ny tabell. Planerna är rättade efter tre granskningar. 15 av 54 PR:er kan börja nu, och 24 av de 36 som syns behöver varken spelbordet eller spelservern (räknat, del 4).

| | |
|---|---|
| Gäller före | `plan-5-0.md` till `plan-5-3.md` i samma mapp |
| Stämt mot | [etapp 4:s dörrar](../etapp-4/dorrar.md), 29 december 2026 klockan 21.44, och koden för steg 1 och 2 klockan 21.20 |
| Så här | Läst och jämfört. Varje namn i del 1 är sökt i etapp 4:s `dorrar.md` med ett skript. Inget är byggt eller kört |
| Tal | **Räknat** ur planerna om inget annat står. Inga tal här är mätta i drift |

Förkortningar: 5.0 är sidkarta, inloggning och utseende. 5.1 är scenen och studions steg 4. 5.2 är spelarens webb och bordets klient. 5.3 är bolagets och chefens yta. Paketen skrivs utan `@scout/`.

## 1. Varje anrop från en yta till kärnan

| Läge | Betyder | Antal |
|---|---|---:|
| Finns | Står med samma namn i etapp 4:s `dorrar.md` | 115 |
| Beställd | Etapp 4 har själv skickat den till steg 1 eller 2. Den fanns inte i koden klockan 21.20 | 6 |
| Finns, ska ändras | Dörren finns men räcker inte | 6 |
| **Saknas** | Ingen plan i etapp 4 har den | 3 |
| Byggs i etapp 5 | Etapp 4 lämnar den hit med flit | 3 filer |

**Läsbeviset.** Allt som visar pengar eller namn på spelare tar `(tx, bevis, …)`. Beviset kommer ur `bolagBakom`, `kravBehorighet` eller `egetBevis` och dör med sin transaktion. En källa som läses i en egen transaktion hämtar därför ett eget bevis.

| Paket och dörr | Funktion eller typ | Yta | PR | Steg i etapp 4 | Läge | Not |
|---|---|---|---|---|---|---|
| `grund-databas` | `skapaPool`, `provaAdress`, `kravSchema` | Webben, Studion | 5.0 PR 2, 4, 5.1 PR 3a | 1 | Finns | Bara i `miljo.ts` och startinnehållet |
| `grund-databas` | `transaktion` | Alla | 5.0 PR 2, 5.1 PR 3a, 5.2 PR 3, 5.3 PR 1 | 1 | Finns | Öppna sidor, startinnehållet och varje källa som får saknas. Skyddade rutter får sin ur `skyddad` |
| `grund-databas` | `Tx`, `Las`, `SakertFel`, `Lasbevis` | Alla | Alla | 1 | Beställd | Etapp 4:s `dorrar.md`, avsnitt 6, punkt 1, 2 och 10 |
| `grund-konton` | `skapaApp` | Webben, Studion | 5.0 PR 2, 4 | 4 | Finns, ska ändras | `sidor` ska ta platshållare (rad 4 i del 2) |
| `grund-konton` | `provaSida` | Alla skyddade sidor | 5.0 PR 2 | 4 | Finns, ska ändras | `vy` och `ratt` ska vara obligatoriska för Scout (rad 5 i del 2) |
| `grund-konton` | `skyddad`, `oppen`, `svar` | Alla rutter | 5.0 PR 3a och framåt | 4 | Finns | – |
| `grund-konton` | `filsvar` | Studion | 5.1 PR 7 | 4 | Finns | – |
| `grund-konton` | `loggaIn`, `loggaUt` | Webben | 5.0 PR 3a, 5.2 PR 2, 5 | 4 | Finns | – |
| `grund-konton` | `begarNyttLosenord`, `skapaMejl` | Webben | 5.0 PR 3b, 5.3 PR 2 | 4 | Finns | – |
| `grund-konton` | `registreraSpelare` | Spelaren | 5.0 PR 5, 5.2 PR 2b | 4 | Finns | – |
| `grund-konton` | `lasEgenProfil`, `sparaProfil`, `egetBevis` | Spelaren | 5.2 PR 2, 3, 5, 7 | 4 | Finns | `egetBevis` ger rätten till de egna pengarna |
| `grund-konton` | `kontonamn` | Chefen | 5.3 PR 5, 6 | 4 | Finns | Samma bevis som listan den hör till |
| `grund-konton` | `sokSpelare`, `lasScoutkonton`, `bjudInScout`, `skickaOm`, `taBortScout`, `sattSpelarlosenord`, `lasOmAktor` | Chefen | 5.3 PR 5 | 4 | Finns | – |
| `grund-konton/regler` | `vyerFor`, `LOSENORD`, `kontobrist`, `Sprak`, `Yta`, `Vy` | Webben | 5.0 PR 3a, 5 | 4 | Finns | Ren kod, når webbläsaren |
| `grund-bolag` | `valjLosenord` | Webben | 5.0 PR 2b, 3b | 4 | Finns | – |
| `grund-bolag` | `minaBolag` | Webben, Bolaget | 5.0 PR 3a, 5.3 PR 1 | 4 | Finns | – |
| `grund-bolag` | `hittaBolag` | Spelaren | 5.0 PR 5, 5.2 PR 2 | 4 | Finns | – |
| `grund-bolag` | `lasBolag` | Spelaren | 5.2 PR 3, 7 | 4 | Finns | – |
| `grund-bolag` | `bolagBakom` | Bolaget | 5.3 PR 1 | 4 | Finns | Bara i `medBolag`. Ger bolaget och beviset |
| `grund-bolag` | `kravBehorighet` | Chefen | 5.3 PR 1, 4, 5, 6 | 4 | Finns | `null` är alla bolag |
| `grund-bolag` | `lasTeam`, `bjudIn`, `bytMedlemsroll`, `sattMedlemslage` | Bolaget, Chefen | 5.0 PR 2b, 5.3 PR 2 | 4 | Finns | – |
| `grund-bolag` | `lasBolagen`, `skapaBolag` | Chefen | 5.0 PR 2b, 5.3 PR 1, 2 | 4 | Finns | – |
| `grund-bolag` | `andraBolag`, `sattBolagslage`, `lasJournal` | Chefen | 5.3 PR 6 | 4 | Finns | – |
| `grund-bolag` | `provaSpelartilltrade` | Spelaren | 5.2 PR 3, 7 | 7 | Finns | – |
| `grund-bolag/slug` | `arBolagsslug` | Webben, Spelaren | 5.0 PR 2, 5.2 PR 2 | 4 | Finns | Ren kod |
| `grund-bolag/slug` | `UPPTAGNA` | Webben | 5.0 PR 2 | 4 | Finns, ska ändras | Ordet `visning` saknas (rad 6 i del 2) |
| `grund-bolag/behorighet` | `VYNS_RATT`, `bolagsrollHarRatt` | Bolaget | 5.3 PR 1 | 4 | Finns | Ren kod |
| `grund-planbok/konto` | `skapaSpelare` | Spelaren | 5.0 PR 5, 5.2 PR 2b | 3 | Finns | Skickas in i `registreraSpelare` |
| `grund-planbok/konto` | `sattSpelarstatus` | Chefen | 5.3 PR 5 | 3 | Finns | `lasOmAktor` efteråt |
| `grund-planbok/rapport` | `spelarkonto` | Spelaren | 5.2 PR 2, 3, 5, 7 | 3 | **Saknas** | Rad 3 i del 2. `hamtaSpelare` ligger i dörren som är stängd för ytorna |
| `grund-planbok/rapport` | `spelarhistorik` | Spelaren | 5.2 PR 5 | 3 | Finns | Summor och senaste rundan |
| `grund-planbok/rapport` | `spelarrundor` | Spelaren | 5.2 PR 5 | 3 | **Saknas** | Rad 2 i del 2 |
| `grund-planbok/rapport` | `bolagsrapport` | Bolaget, Chefen | 5.3 PR 1, 4 | 3 | Finns | – |
| `grund-planbok/rapport` | `chefsrapport`, `aktivaSpelare`, `spelarlista`, `antalSpelare`, `pengajournal` | Chefen | 5.3 PR 1, 4, 5, 6 | 3 | Finns | – |
| `grund-publicering` | `lasBolagslista`, `lasBolagslobby` | Spelaren | 5.2 PR 2 | 5 | Finns | – |
| `grund-publicering` | `slaUppAdress`, `lasSpelstart` | Spelaren | 5.2 PR 3 | 5 | Finns | – |
| `grund-publicering` | `lasAktuellVersion` | Spelaren | 5.2 PR 3, 7 | 5 | Finns | Läget till tillträdet |
| `grund-publicering` | `lasSpelversion` | Spelaren | 5.2 PR 7 | 5 | Finns | Scenens rutt, efter tillträdet |
| `grund-publicering` | `lasBolagetsSpel` | Bolaget | 5.3 PR 1 | 5 | Finns | – |
| `grund-publicering` | `skapaSpel`, `bytNamn`, `publiceraVersion` | Bolaget, demokommandot | 5.2 PR 2b, 5.3 PR 3a, 3b | 5 | Finns | – |
| `grund-publicering` | `sattLage` | Bolaget, Chefen, demokommandot | 5.2 PR 2b, 5.3 PR 3a, 3b, 6 | 5 | Finns | – |
| `grund-publicering` | `lasChefensSpel`, `provaBorttagning`, `taBortSpel` | Chefen | 5.3 PR 1, 6 | 5 | Finns | – |
| `grund-publicering` | `provaBolagsborttagning`, `taBortBolagMedSpel` | Chefen | 5.3 PR 6 | 5 | Finns | Ytan läser aldrig `grund-bolag/borttagning` |
| `grund-publicering` | `tilldelaScen` | Chefen, demokommandot | 5.2 PR 2b, 5.3 PR 2 | 5 | Finns | Aldrig dealerworkern |
| `grund-publicering` | `aterkallaScen`, `lasTilldelade` | Chefen, Bolaget | 5.3 PR 2, 3a | 5 | Finns | – |
| `grund-publicering` | `Scenprov`, `Regelprov` | Studion, Bolaget | 5.1 PR 3a, 5a, 5.3 PR 3a | 5 | Finns | Typer. `provaScen` och `provaRegler` ger dem |
| `grund-publicering` | `lasSpelnamn` | Bolaget, Chefen, Spelaren | 5.2 PR 5, 5.3 PR 4 | 5 | **Saknas** | Rad 7 i del 2 |
| `grund-publicering/adress` | `speladress`, `lasSpeladress` | Webben, Spelaren, Bolaget | 5.0 PR 3a, 5.2 PR 2, 5.3 PR 1 | 5 | Finns | Ren kod |
| `grund-publicering/lobbyform` | `provaBolagslista`, `provaBolagslobby` | Spelaren | 5.2 PR 2 | 5 | Finns | Ren kod |
| `grund-filer/format` | `publikAdress` | Spelaren, Bolaget, Studion | 5.1 PR 3a, 5.2 PR 2, 5.3 PR 1 | 5 | Finns | Spärren på `studio.assets.store` beställd av steg 1 |
| `grund-filer/format` | `Slag`, `Filpost`, `filsokvag`, `provaFilpost`, `STORSTA_FIL` | Studion | 5.1 PR 3a | 5 | Finns | – |
| `grund-filer` | `skapaPrivatLager`, `skapaPubliktLager`, `registreraFil`, `lasFil` | Studion | 5.1 PR 3a, 7 | 5 | Finns | – |
| `grund-spelbord/uppslag` | `lasBordForSpel` | Spelaren, Chefen | 5.2 PR 3, 5.3 PR 7 | 6 | Finns | Den enda dörr till spelbordet som ytorna får läsa |
| `grund-ingress` | `lasIngress`, `signera`, `signeradVag` | Webben, Chefen | 5.0 PR 2, 5.3 PR 7 | 7 del B | Finns | Bara `proxy.ts`, driften och kortleken |
| `spel-blackjack/kontrakt/lage` | `Kort`, `Hand`, `Atgard`, `Spelvy` | Bordets klient, Studion | 5.2 PR 0, 5.1 PR 5a | 2 | Finns | Typer |
| `spel-blackjack/kontrakt/lage` | `Bordslage`, `Bordshand`, `HandNr` | Bordets klient, Studion | 5.2 PR 0, 5.1 PR 6a | 6 del 0 | Finns | Typer |
| `spel-blackjack/kontrakt/lage` | `synligtLage` | Bordets klient, Studion | 5.2 PR 3, 5.1 PR 6b | 7 | Finns | Också provrundans svar |
| `spel-blackjack/kontrakt/tider` | `ROOM_GAME_TIMERS`, `RORELSETIDER` | Bordets klient, Studion | 5.2 PR 0, 5.1 F8 | 2 | Finns | F8 byter provtalen |
| `spel-blackjack/kontrakt/handelser` | `Handelse`, `Presentation` | Bordets klient, Studion | 5.1 PR 6a | 6 | Finns | Typer |
| `spel-blackjack/kontrakt/handelser` | `synligPresentation` | Bordets klient, Studion | 5.2 PR 3, 5.1 PR 6b | 7 | Finns | – |
| `spel-blackjack/kontrakt/kommandon` | `Bordskommando` | Bordets klient | 5.2 PR 0 | 6 del 0 | Finns | Typ |
| `spel-blackjack/kontrakt/kommandon` | `synligtSvar`, `FELKODER`, `Stangningsskal` | Bordets klient | 5.2 PR 3, 4a | 7 | Finns | – |
| `spel-blackjack/kontrakt/ateranslutning` | `reconnectPresentation` | Bordets klient | 5.2 PR 3 | 6 del 0 | Finns | – |
| `spel-blackjack/kontrakt/granser`, `/tider` | `spelgranser`, `speltider` | Bolaget | 5.3 PR 3a | 2 | Beställd | Etapp 4:s `dorrar.md`, avsnitt 6. Ytan läser bara gränserna, för att visa dem |
| `spel-blackjack/kontrakt/gransnivaer` | `roomLimitProfiles` | Bolaget | 5.3 PR 3a | 2 | Finns, ska ändras | Namnen *Låg*, *Mellan*, *Hög* (rad 1 i del 2) |
| `spel-blackjack/kontrakt/skoredovisning` | `tolkaSkoredovisning` | Chefen, och bolaget för egna bord (ledarens avgörande 29 december) | 5.3 PR 7 | 7 | Finns, ska ändras | Listan över skor saknas (rad 10 i del 2) |
| `spel-blackjack/spelbord` | `provaRegler` | Bolaget, demokommandot | 5.2 PR 2b, 5.3 PR 3a | 6 | Finns, ska ändras | Bara på servern. Ska in tidigare (rad 8 i del 2) |
| `spel-blackjack/kontrakt/handlingar`, `/hand` | två filer | Bordets klient, Bolaget, Studion | 5.1 F6 | – | Byggs i etapp 5 | Listan över dealerns handlingar, och handens summa |
| `spel-blackjack/spelbord/provhand` | en fil | Studion | 5.1 PR 6a | – | Byggs i etapp 5 | Provrundan |

**En sak att lösa i steg 7.** Studions provrunda (5.1 PR 6b) kör sitt svar genom `synligtLage` och `synligPresentation`, som skrivs i steg 7 del A. Den delen är ren kod och får gå in direkt efter steg 6 del 0. Då väntar provrundan inte på spelservern.

**Över nätet**

| Anrop | Yta | PR | Steg | Läge |
|---|---|---|---|---|
| `POST /api/shared-room/<bord>/command` | Bordets klient | 5.2 PR 4a | 7 | Finns |
| `GET /shared-room/<bord>` med uppgradering | Bordets klient | 5.2 PR 3 | 7 | Finns |
| `GET /api/shared-room/<bord>/skobevis?sko=<id>` | Chefen, och bolaget för egna bord | 5.3 PR 7 | 7 | Finns för en sko. Listan **saknas** (rad 10 i del 2) |
| `GET /halsa` hos spelservern | Chefen, *Drift* | 5.3 PR 7 | 7 | Finns |
| `GET /shared-room/halsa` hos kanalen | Chefen, *Drift* | 5.3 PR 7 | – | Finns redan i stommen |

**Lagren håller.** Inget anrop går uppåt eller mellan syskon. Ytorna läser aldrig `grund-planbok`, `grund-spelbord` eller `grund-konton/kanal`; etapp 4:s regel `dorrar` fäller det. Studion läser aldrig `grund/planbok` eller `grund/ingress`. Dealerworkern läser inget av konton, bolag, pengar, publicering eller spel. Bordets klient läser bara `kontrakt/*`, `visning/*` och `innehall/*/format`, aldrig `grund`.

## 2. Det som saknas i etapp 4, och vilket steg som bör ta det

Sorterat efter steg. Ingen rad kräver en ny tabell, ett nytt nummer eller en ny rättighet i databasen.

| # | Steg | Vad | Varför | Senast | Om det inte görs |
|---:|---:|---|---|---|---|
| 1 | 2 | Nivåerna heter *Låg*, *Mellan* och *Hög* i `kontrakt/gransnivaer.ts`, i stället för *Casual*, *Privé* och *High*. En rad i `prov/granser.test.ts` | Bolaget ska välja utan främmande ord | Innan steg 2 slås ihop | 5.3 PR 3a skriver namnen i `texter/spelbolag/nytt.ts` |
| 2 | 3 | `spelarrundor(tx: Tx, bevis: Lasbevis, u?: { antal?: number; fore?: { vid: Date; rundaId: string } }): Promise<readonly { rundaId; spelId; insats; ater; netto; valuta; vid }[]>` i `./rapport`, nyast först | `spelarhistorik` ger summor och den senaste rundan, ingen lista. Index och läsrätt finns redan (läst) | Innan 5.2 PR 5 | *Historik* visar summorna och senaste rundan |
| 3 | 3 | **`spelarkonto(tx: Tx, bevis: Lasbevis): Promise<{ id; bolagId; valuta; saldo; status } \| null>`** i `./rapport`, med spelarens eget bevis | Etapp 4 stängde plånbokens huvuddörr för ytorna, och `hamtaSpelare` ligger där. `spelarlista` kräver chefens rätt | Innan 5.2 PR 2 | **Bordssidan kan inte pröva tillträdet**, och huvudet visar inget saldo. Går inte att kringgå |
| 4 | 4 | `sidor` i `skapaApp` tar sökvägar med platshållare: `/spelbolag/[bolag]/spel/[spel]` | 10 av webbens 26 riktiga sidor har en (räknat). Typen säger bara `vag: string` | Steg 4 del 0 | `provaSida` kan inte para ihop adressen med sin rad, och varje sådan sida behöver ett undantag |
| 5 | 4 | **`vy: Vy \| 'valfri'` och `ratt: Ratt` obligatoriska för ytan `scout` i `provaSida`**, som i `Krav` | Glöms vyn släpps ett konto med bara Utvecklare in till chefens ekonomi, och ingen grind larmar | Steg 4 del B | 5.0 gör det i `skyddadSida` i stället. Dörren är då fortfarande öppen för den som går förbi den |
| 6 | 4 | Ordet `visning` i `UPPTAGNA` | Annars kan ett bolag ta visningens adress | Steg 4 del D | Visningen flyttar till `/logga-in/visning` |
| 7 | 5 | `lasSpelnamn(tx: Tx, bevis: Lasbevis, gameIds: readonly string[]): Promise<ReadonlyMap<string, string>>`, också för borttagna spel | Rapporten och historiken bär bara spelets id, och listorna visar inte borttagna spel | Innan 5.3 PR 4 | Raden säger *Borttaget spel*. Pengarna stämmer ändå |
| 8 | 6 | **`provaRegler` och kontraktets typer (del 0) som en egen liten PR, först i steg 6** | Utan `Regelprov` kan inget spel publiceras. `provaRegler` behöver bara steg 2 och typen ur steg 5, men står i del D | Direkt efter steg 5 | Demospelet (5.2 PR 2b), *Nytt spel* (5.3 PR 3a) och klientens rena filer (5.2 PR 0) väntar på hela steg 6 |
| 9 | 6 | Databasfilen `040` ger också bord åt spel som redan är utlagda | Triggern skapar bordet bara när ett spel får sin första version (läst). Demospelet läggs ut före `040` | Steg 6 del A | Demospelet läggs ut på nytt |
| 10 | 6 och 7 | Svaret från skobevisrutten: `Skobevissvar = { skor: readonly { skoId; commitment; oppnad; stangd }[]; vald: Skoredovisning \| null }`. Utan `?sko=` är `vald` `null`. `tolkaSkoredovisning` prövar hela svaret | Rutten kräver en skos id, och bara spelservern får läsa skorna. Gamla svaret hade listan, och `lasSkounderlag` läser den redan | Typen i steg 6 del 0, rutten i steg 7 del D | *Kontrollera kortleken* stryks ur 5.3 PR 7 |
| 11 | 7 | Del B (`grund/ingress`) direkt efter steg 1, och del A (`synligtLage` och de andra rena prövningarna) direkt efter steg 6 del 0. Etapp 4 tillåter båda | Inloggningen (5.0 PR 2) behöver bara del B. Provrundan i studion (5.1 PR 6b) behöver bara del A | Se vågorna i del 4 | 5.0 PR 2 och allt efter den väntar på spelservern |

**Redan beställt av etapp 4 självt. Ledaren kontrollerar att det kommer med.**

| Steg | Vad | Vem väntar |
|---:|---|---|
| 1 | `Tx`, `Las`, `SakertFel` och `Lasbevis` | Alla |
| 1 | `studio.assets.store` tar värdet `public` (`001-baslinje.sql` rad 136) | 5.1 PR 3a |
| 1 | Rollen `studio` får läsa `locale` på `identity.accounts` | 5.0 PR 4. Utan den kan studion inte pröva en session |
| 2 | `spelgranser(niva)` och `speltider()` i hela ören | `provaRegler` |

## 3. Motsägelser mellan planerna, och hur de är lösta

Planen i sista kolumnen är rättad. Rad 31 till 38 kom ur granskningen.

### Samma skärm eller fil i två planer

| # | Sak | Planerna sa | Valt | Rättad |
|---:|---|---|---|---|
| 1 | Spelarens fem sidor | 5.0 PR 5 gör tomma ramar, 5.2 skapar dem | Den PR i 5.2 som fyller sidan skapar den. 5.0 PR 5 är bara registreringen | 5.0, 5.2 |
| 2 | Spelarens texter och språkvalet | 5.0 PR 5, men 5.2 PR 2 behöver dem före | 5.0 PR 2 skapar mappen och typen, varje sida sin fil | 5.0, 5.2 |
| 3 | `/studio/4-gra-studio` | 5.0 PR 4 och 5.1 | 5.0 PR 4 lägger en enkel sida med *Kommer*. 5.1 PR 3b byter den | 5.0, 5.1 |
| 4 | Beloppens format | Tre egna: 5.0, 5.2 och 5.3 | En fil, `visning/utseende/belopp.ts`, i 5.0 PR 1 | 5.0, 5.2, 5.3 |
| 5 | `skicka.ts` | 5.0 och 5.3 PR 1 | `delar/skicka.ts` skapas av 5.0 PR 3a. Alla formulär använder den | 5.0, 5.3 |
| 6 | Texter för felkoder | 5.0 och 5.3 PR 1 i samma fil | En fil per område i `texter/fel/`. Bordets koder står i `klient/texter.ts` | 5.0, 5.3 |
| 7 | `partner-words.mjs` i flyttlistan | Både 5.0 och 5.3 | 5.3 PR 1 | 5.0 |
| 8 | `spelkort.tsx` | Lobbyns kort i 5.2, bolagets i 5.3 | Lobbyns behåller namnet i `delar/`. Bolagets heter `bolagsspel.tsx` | 5.3 |
| 9 | Provet som klickar | 5.0, 5.1 och 5.2 startar var sitt | Ett paket, `prov/klick`. 5.1 F3 skapar det, 5.0 PR 2b lägger till webb, databas och fördelare, 5.0 PR 4 studion, 5.2 PR 1 spelserver och kanal | 5.0, 5.1, 5.2, 5.3 |
| 10 | Klientens rena filer | 5.2, men 5.1 PR 6a behöver dem före | Förarbetet 5.2 PR 0 | 5.1, 5.2 |
| 11 | Scenlistan | 5.1, men 5.2 PR 3 och 5.3 PR 1 behöver bara läsningen | Förarbetet 5.1 F7 | 5.1, 5.2, 5.3 |
| 12 | `klient/valj-rorelse.ts` | 5.1 och 5.2 | 5.1 PR 6a skriver tre filer: `valj-rorelse`, `moment`, `vilosignal` | 5.2 |
| 13 | Handens summa | Klienten i 5.2 och `kontrakt/hand.ts` i 5.1 | Bara `kontrakt/hand.ts` (5.1 F6) | 5.2 |
| 14 | Säkerhetshuvudena | Var plan skrev sin lista | Behoven står samlade i `visning/utseende/csp.ts`, som val per sida | 5.0 |
| 15 | Rutten för en ny scen | 5.2 hade en funktion men ingen rutt | `GET /api/spelare/scen`, byggd av 5.2 PR 7, med samma prövning som bordssidan | 5.0, 5.2 |

### Olika namn på samma sak

| # | Sak | Planerna sa | Valt | Rättad |
|---:|---|---|---|---|
| 16 | Adressens del för ett spel | `[id]` och `[spel]` | `spel/[spel]` | 5.0 |
| 17 | Bordets adress | `bordsadress` och `speladress` | `speladress` ur `grund-publicering/adress` | 5.2 |
| 18 | Resultatet på skärmen | *Netto* och *Resultat* | *Resultat*. `netto` finns bara i koden | 5.2 |
| 19 | Spel eller spelbord | Båda orden | Avsiktligt: spelaren ser *spelbord*, bolaget och chefen ser *spel* | 5.0 |
| 20 | Kortets nummer i ett moment | `serial` och `shoeDraw` | `shoeDraw`. Det dolda kortet har inget `serial` | 5.1 |
| 21 | Klientens prov | `spel/blackjack/prov/klient-*` och klientens egen mapp | `spel/blackjack/klient/prov/`, så som grinden räknar prov | 5.2 |
| 22 | Kärnans namn | `oppnaPool`, `iTransaktion`, `Kommando`, `Kontokod` | `skapaPool`, `transaktion`, `Bordskommando`, `SpelarkontoKod`, som i etapp 4 | 5.0, 5.1, 5.2, 5.3 |

### Olika svar på samma fråga

| # | Sak | Planerna sa | Valt | Rättad |
|---:|---|---|---|---|
| 23 | Text när ett spel är pausat | 5.2 säger *pausat*, etapp 4 ger samma svar för okänt, pausat och borttaget | En text för alla tre. Bara den som sitter vid bordet får skälet, genom kanalen | 5.2 |
| 24 | Bordets tider | 5.1 byter dem mitt i en stor PR, 5.2 lämnar dem till etapp 6 | En egen liten PR, 5.1 F8, före det första spelet som bolaget lägger ut. Bara egna tider per scen väntar | 5.1, 5.2, 5.3 |
| 25 | Vilken webbläsare proven kör | Den fria varianten i 5.2 och 5.3, installerad Chrome i 5.1 | Installerad Chrome. Den fria saknar H.264 (känt, inte provat här) | 5.2, 5.3 |
| 26 | Antal tabeller | 46 till 50 i 5.1 | 50 till 54, och 51 efter steg 8 | 5.1 |
| 27 | Vad *Nytt spel* väntar på | Bara scenen och lobbyn | Också `provaRegler` ur steg 6, som därför ska in först | 5.3 |
| 28 | Startkommandots inloggning | Två anslutningar i dealerworkern | Startinnehållet kör bara rollen `studio` och loggar inte in | 5.1 |
| 29 | Vad som finns i lobbyn innan bolaget kan publicera | Ingenting på webben | Demokommandot i `prov/klick` (5.2 PR 2b) lägger ut två spel genom de vanliga dörrarna | 5.1, 5.2, 5.3 |
| 30 | Provrundan i studion | Genom `./spelbord`, som drar in hela koordinatorn | Egen dörr, `./spelbord/provhand` | 5.1 |
| 31 | Var studion bor hos Vercel | Målbilden: samma projekt som webben. 5.0: okänt om miljövariabler delas | Eget projekt. Tjänster i samma projekt delar miljövariabler (Vercels dokumentation) | 5.0, 5.1 |
| 32 | Scener, konton och tilldelning i startinnehållet | Dealerworkern gjorde allt, fast den aldrig får se konton | Delat: innehållet i dealerworkern, resten i demokommandot | 5.1, 5.2 |
| 33 | Hur ett bolag tas bort | 5.3 beskrev en egen väg över tre paket | Etapp 4:s två dörrar i publiceringen | 5.3 |
| 34 | Vem skickar gränser och tider | Ytan skickade in talen | `provaRegler` hämtar dem själv. Ytan skickar nivåns namn | 5.3 |
| 35 | Scenlistan för bolag och chef | En dörr där `null` gav alla scener | Två dörrar, `lasScenval` och `lasAllaScener` | 5.1, 5.3 |
| 36 | Uppgifter som får saknas | Läses i samma ögonblicksbild som prövningen | Egen transaktion och eget läsbevis per källa. Ett databasfel förgiftar hela sin transaktion (läst) | 5.0, 5.2, 5.3 |
| 37 | Skydd i `layout.tsx` | 5.3 läste sessionen i två layouter | Ingen layout läser uppgifter. Skalet får dem av sidan | 5.0, 5.3 |
| 38 | Första uppladdningen, och förarbetet före `skyddad` | Etapp 4 lägger det i etapp 5, steg 1 | Etapp 5 laddar inte upp något. Det och de tre gamla fallen flyttar till etapp 6 | 5.1 |

### Filer som flera PR:er rör

| Fil | Vem skriver |
|---|---|
| `ytor/webb/sidor.ts` | 5.0 PR 2 skapar. Varje PR lägger till sina egna rader och stryker sitt exempel under `/visning` |
| `texter/<yta>/<sida>.ts` | En fil per sida. Ingen samlingsfil |
| Provet av adresser och kontotyper | Samlar in `sidor.ts` och en fil `rutt.ts` bredvid varje rutt. Ingen gemensam tabell |
| `granser.json` | Ledaren: 5.1 F4 och F6, och raderna för `ytor/*` i 5.0 PR 2 och 4. En byggare får stryka sin egen rad i `vantar` och lägga den namngivna raden i `aldrig_i_webblasaren`. Aldrig samtidigt som del 0 i ett steg i etapp 4 |
| `package-lock.json` | Den som går in sist kör `npm install` på nytt. Beroenden kommer bara i 5.0 F1 och F2 och 5.1 F1, F2, F3 och F11 |
| `verktyg/form.ts` | 5.0 PR 2, efter etapp 4 steg 4 |
| `.github/workflows/ci.yml` | 5.1 F12, efter jobbet `databas` i steg 1 |
| `spel/blackjack/package.json`, `prov/dorr.test.ts` | 5.1 F6 (`handlingar`, `hand`) och 5.1 PR 6a (`provhand`). Alltid samma commit |
| `kontrakt/tider.ts` | Bara 5.1 F8 |
| Databasfilen `060`, `03-rattigheter.sql`, `matris.ts`, fixturens rader | 5.1 F6. Ledaren delar ut numret. Fixturen ändras bara av ledaren |
| `spel/blackjack/klient/` | 5.1 F6 skapar paketet med en `index.ts`. 5.2 äger allt utom de tre filerna i rad 12 |
| `app/chef/bolag/[bolag]/page.tsx` | 5.3 PR 1 lägger tre tomma sektioner. PR 2, 4 och 6 fyller var sin |
| `4-gra-studio/page.tsx` | 5.1 PR 3b lägger sju platser. Varje PR fyller sin egen fil |

## 4. Byggordningen

### Vad som går när

| Våg | Kräver av etapp 4 | Går in | Det ägaren ser |
|---|---|---|---|
| 1. Nu | Inget | 5.0 F1, PR 1, PR 6a, F2, PR 6b. 5.1 A, F1 till F4, F9, sedan PR 1 och F5, F10, PR 2 och PR 2b | Entrén och `/visning` på webben. Bordet och dealern på provsidan |
| 2 | Steg 1 och 2 | 5.1 F6, F7, F8, F12 | Inget nytt |
| 3 | Steg 4 och steg 7 del B | 5.0 PR 2, sedan PR 2b | 404-sidan. Provkontona finns |
| 4 | Steg 3 och 5 | **5.0 PR 3a, sedan PR 4**, före allt annat i vågen. Bredvid: 5.2 PR 2 och 5.1 PR 3a | Inloggning, rollval och studions fem steg. Lobbyn |
| 4, forts. | – | 5.0 PR 3b och PR 5. 5.3 PR 1, sedan PR 2, 4 och 5, och PR 6 efter 2. 5.2 PR 5. 5.1 PR 3b och PR 5a, sedan PR 4, 5b och 5c, och PR 7 | Chefens och bolagets sidor. Bord, bakgrunder och film i studion |
| 5 | Steg 6 del 0 med `provaRegler` | 5.2 PR 0 och PR 2b. 5.3 PR 3a, sedan 3b | Demospel i lobbyn. Bolaget lägger ut ett eget |
| 6 | Steg 6, och steg 7 del A | 5.1 PR 6a, sedan PR 6b och PR 8 | En hel hand i studion, med docka och med film |
| 7 | Steg 7 | 5.2 PR 1, PR 3, **PR 4a: första handen**. Sedan PR 4b och PR 6, sedan PR 7. Sist 5.3 PR 7 | Spela själv, först platt, sedan med docka och film |

Räknat: 54 PR:er, varav 36 syns och 18 är förarbeten. Omkring 41 000 rader med prov, varav 2 400 är flyttad kod (skattat). Telefonprovet (5.1 A) ligger utanför repot. De fyra som bara lägger in beroenden (5.0 F1 och F2, 5.1 F1 och F2) kan gå in som en. Då blir det 51.

| Behöver av etapp 4 | PR:er som syns |
|---|---:|
| Inget | 6 |
| Steg 1 till 5 och steg 7 del B | 18 |
| Också `provaRegler` | 3 |
| Också hela steg 6 | 3 |
| Också hela steg 7 | 6 |

### Kod som kan skrivas mot typer och påhittade svar före sin våg

Den slås inte ihop med `main` förrän dörren finns.

| Vad | Skrivs mot | Går in med |
|---|---|---|
| `sidor.ts`, `tillbaka.ts`, `csp.ts`, texter på två språk | Typerna `Yta` och `Vy` | 5.0 PR 2 och 3a |
| Filmspelaren | Provsidan och ett ritat test | 5.1 PR 4 |
| `avbryt`, `genvagar`, `vanta` | Inget | 5.2 PR 0 |
| `klocka`, `regler`, `netto`, `kommandon` | `Bordslage` och `Bordskommando`, som de står i etapp 4:s `dorrar.md` | 5.2 PR 0 |
| `bordsvy.ts` och det platta bordet | En inspelad runda | 5.2 PR 3 |
| Rapportens räkning, `spelval.ts`, `vantar.ts` | Svaren från `bolagsrapport` och `chefsrapport` | 5.3 PR 3a och 4 |
| Formuläret *Nytt spel* | Fixturens två scener | 5.3 PR 3a |

### Längsta kedjorna

Räknat efter våg 1, med förarbetena.

| Mål | Kedja | PR:er i rad |
|---|---|---:|
| Demospel i lobbyn | 5.1 F6 → F7 → PR 3a → 5.2 PR 2b | 4 |
| Bolaget lägger ut ett spel | 5.0 PR 2 → 2b → 3a → 5.3 PR 1 → 3a | 5 |
| Första handen, utan 3D | 5.0 PR 2 → 2b → 3a → 5.2 PR 1 → 3 → 4a | 6 |
| Dockan delar vid spelarens bord | Samma, och 5.2 PR 6 | 7 |
| Filmen delar vid spelarens bord | Samma, och 5.2 PR 7 | 8 |

- **5.0 PR 2, 2b och 3a är flaskhalsen.** 24 PR:er väntar på inloggningen (räknat). Den bör ha en egen byggare och gå före allt annat i sin våg.
- **Steg 7 i etapp 4 styr första handen**, inte ytorna. 27 av de 36 synliga leveranserna går in utan de stora delarna av steg 6 och 7, och 30 utan steg 7.
- Lobbyn (5.2 PR 2) är den första sidan med riktiga uppgifter ur databasen. Den kräver ingen inloggning.

### Det som väntar på ägaren

| Vad | Stoppar | Till dess |
|---|---|---|
| Databasen i molnet med det nya schemat, och dess adress i webbens Vercel-projekt | Allt med uppgifter på webben, från 5.0 PR 2 | Entrén och visningen fungerar. Allt annat går lokalt |
| Ja till studion som eget Vercel-projekt | Studion på webben (5.0 PR 4) | Kortet *Utvecklare* säger *Kommer* på webben |
| Ja till att köra provkontona och demokommandot mot molnet | Att han själv kan logga in och spela på webben (5.0 PR 3a, 5.2 PR 2b) | Går lokalt med ett kommando |
| Ja till två fillager, ett privat och ett publikt, och paketet `@vercel/blob` (5.1 F11) | Att rum, docka och film syns på webben | En lokal mapp bakom samma dörr |
| Spelservern på Render, med en månadskostnad | Första handen på webben (5.2 PR 4a) | Går lokalt |
| Konto hos en mejlleverantör | Att bjuda in riktiga personer och ge ett nytt lösenord (5.0 PR 3b, 5.3 PR 2) | Provkontona. *Inbjudan är sparad, men mejlet gick inte iväg* |
| En riktig iPhone och en enkel Android | 5.1 PR 4 och 5a, 5.2 PR 4a och 6 | – |

**Director och OpenClaw:** inget anrop i de fyra planerna går till någon av dem. Ägaren pausade båda den 29 december (enligt driftregistret). Vad de var, och vad som gäller om talet kommer tillbaka, står i förplan 5.3, avsnitt 7.

## 5. Osäkert

| Sak | Varför |
|---|---|
| Etapp 4 kan ändra ett namn när stegen byggs | Bara steg 1 och 2 har kod, och filen ändrades två gånger medan planerna rättades. Ledaren kör om jämförelsen i del 1 innan 5.0 PR 2 och innan 5.2 PR 0 |
| Om film med mask går på telefon | Provet är klart på dator, och på en iPhone i det största formatet: bilden är genomskinlig och filmen startar själv ([sidoprov/telefon-resultat.md](sidoprov/telefon-resultat.md)). Kvar att mäta: de två mindre formaten och en enkel Android. Faller det väljs ett annat format, och *Prova egna filmklipp* byggs ändå. Ingenting av filmen stryks utan ägaren |
| Dockans väg | Sidoprovet är klart: den neutrala dockan går att baka och spela, efter fyra utbytta uttryck. 5.1 F10 gör ändringen |
| Raderna | Skattade. En PR som växer över 1 500 delas av ledaren |
