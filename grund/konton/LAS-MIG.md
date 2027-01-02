# Konton

Inloggning, sessioner, länkar, försökstak och Scouts egna konton. Skyddet som varje rutt och sida går igenom bor här.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-konton` | `skyddad`, `oppen`, `provaSida`, `skapaApp`, omläsningen av aktören, inloggning, registrering, Scouts konton och profilen | Bolagen och ytornas server |
| `@scout/grund-konton/regler` | Roller, vyer, rätter och reglerna för namn, lösenord och e-post. Ren kod | Alla, också webbläsaren |
| `@scout/grund-konton/kanal` | `skyddad`, `oppen`, `lasSession`, `provaUnderLas` och `gallerAnnu` | Bara spelservern |

Namnen i dörrarna låses av `prov/dorr.test.ts`. Fyra funktioner är bara till för `grund/bolag`: `hittaKonto`, `skapaInbjudet`, `fornyaInbjudan` och `valjMedLank`. En yta som låter någon välja lösenord anropar `valjLosenord` i `@scout/grund-bolag`.

Två dörrar ger namn på en lista med id:n. `kontonamn` är chefens: den kräver ett läsbevis och läser också inloggningsnamnen. `lasScoutnamn` är studions: den kräver `innehall.lasa` och en omläst aktör, och ger bara visningsnamnen på Scouts egna konton, också de stängda. En spelares eller ett bolags id saknas i svaret, precis som ett okänt.

**`lasScoutnamn` svarar `null` för ett Scoutkonto utan eget namn.** Det gäller varje inbjudet konto, också sedan lösenordet är valt, för inget konto hos Scout kan byta namn i dag. Skärmen behöver ett ord för det och slutet av id:t, annars går två kolleger inte att skilja åt. Platshållaren är `NAMNLOS` i `konto.ts`. Ett visningsnamn som är en e-postadress kommer maskerat. `kontonamn`, `hittaKonto` och `lasScoutkonton` ger visningsnamnet som det står, och den som visar det byter ut platshållaren själv.

## Regler

- **Varje rutt, och varje sida som går genom `provaSida`, svarar bara på appens egen adress,** med två undantag. Det ena är en öppen läsande rutt med valet `varjeVard`, som svarar på varje värd. Det är till för hälsan: rutten läser ingen kaka och svarar aldrig med något hemligt. `skyddad()` och skrivande rutter tar aldrig valet.
- **Det andra är valet `annanVard` i `skapaApp`, för en app som körs på en annan värd än den nås genom.** Bara studion har det: webben skickar dit. Plattformen bygger då begäran ur appens egen värd, så i en rutt prövas varken begärans adress, `host` eller `x-forwarded-*`. `origin` prövas mot appens adress, och `sec-fetch-site`, `next-action`, vägen, sökfrågorna, sessionen och rätten prövas som i varje annan app.
- **Rutten väljer ytan, inte kakan.** En rutt läser bara sin egen ytas kaka. För Scout säger den också vy och rätt.
- **En aktör kommer bara ur en session.** Ingen bygger en aktör för hand, och en kropp bär aldrig aktör, roll eller session.
- **En skrivning läser om aktören.** `skyddad()` öppnar transaktionen, och domänens funktion anropar `lasOmAktor()` efter sina egna lås. Glöms det rullas allt tillbaka och svaret är 503.
- **Ett försök räknas före lösenordet prövas,** på poolen och aldrig inne i en öppen transaktion.
- **Inloggningen har tre tak på 15 minuter,** i den här ordningen: 100 per nät, 10 per konto och nät, 50 per konto. Det som nekas av ett tak räknas inte i nästa, så ett enda nät kan inte låsa ut ägaren. Ett nytt lösenord med länk släpper kontots spärr.
- **`klientadress` ger plattformens egen adress,** aldrig en rå `x-forwarded-for`. Den kan avsändaren skriva själv, och då gäller inget tak per nät.
- **Mejl går efter commit.** `gor` returnerar då en funktion i stället för ett svar.
- **Ett nej säger bara en kod.** Okänt konto, fel lösenord, öppen inbjudan, spärrat konto och fel yta ger samma svar.
- **SQL räknar upp kolumnerna.** Spelservern och studion får inte läsa lösenorden, så `SELECT *` faller.
- En ny rätt skrivs i `Ratt` och i matrisen i `roller.ts`. Leder den till att någon blir administratör, eller kostar den pengar hos en leverantör som `jobb.kopa`, står den också i `BARA_ADMIN`.
- Tabellerna är `identity.accounts`, `account_logins`, `account_tokens`, `sessions` och `login_attempts`.

## Förarbetet

En skrivande rutt kan ge `skyddad()` ett `forarbete`: arbete som tar tid, till exempel att pröva och spara en bild. Det körs efter behörigheten men utan öppen transaktion, och `gor` får värdet som `a.forarbetat`.

```ts
skyddad(app, { slag: 'skriv', yta, indata, redan, forarbete: async (a) => ({ varde, stada }) }, gor)
```

1. Rätten och kroppen prövas. En nekad startar aldrig förarbetet. I bolagets yta är det bara sessionen som prövas här, och `redan` prövar resten.
2. `redan` letar i en läsande transaktion efter svaret på samma begäran. Finns det går det ut direkt, utan förarbete och utan att ett försök räknas.
3. Försöket räknas, och sedan körs förarbetet. Faller det lämnas försöket tillbaka, så taket räknar bara det som lyckas.
4. Transaktionen öppnas och aktören läses om före `gor`, utan lås. Har något ändrats är svaret `ej_inloggad`. `gor` måste ändå anropa `lasOmAktor()` efter sina egna lås. `a.nu` i `gor` är läst efter förarbetet.
5. Blev inget sparat körs `stada`, när transaktionen är stängd. Faller städningen blir det en egen rad i loggen, och svaret är det första felet.

- **Förarbetet rör aldrig pengar och skriver aldrig i databasen.** Det får ingen transaktion. Behöver det läsa en rad gör rutten det på ytans egen pool, och söker på kontot.
- **`redan` söker på kontot och nyckeln, aldrig bara på nyckeln.** Annars får ett konto ett annat kontos svar. Har rutten inget att leta efter står det `null`.
- **Gäller rutten ett bolag prövar `redan` först rätten,** med `bolagBakom` eller `kravBehorighet` ur `@scout/grund-bolag`. Sedan söker den på bolaget, kontot och nyckeln. `skyddad()` läser aldrig medlemskapet, så utan prövningen får en avstängd medlem det sparade svaret, och den som saknar rätten startar förarbetet. `redan` är därför aldrig `null` i en sådan rutt. `gor` prövar rätten en gång till. Provet ligger i `grund/bolag/prov/forarbete.test.ts`.
- **Den som förlorar på nyckeln måste få ett nej ur `gor`.** Två samtidiga anrop med samma nyckel kan båda göra förarbetet. Svarar `gor` 200 med vinnarens svar sparas transaktionen, och då ligger förlorarens fil kvar utan rad i databasen och utan rad i loggen.
- **Ett dyrt förarbete har en egen gräns.** Ett förarbete som faller räknas inte mot taket och går att starta hur många gånger som helst.
- **Det som läggs upp får en egen adress per anrop,** så att städningen aldrig tar någon annans fil.
- **`stada` lämnas tillsammans med värdet och går inte att utelämna.** Den som inte lade upp något skriver `null`.
- **Förarbetet och städningen har egna tidsgränser.** `skyddad()` avbryter dem inte.
- **Kastar förarbetet halvvägs städar det själv.** Då finns inget att lämna över.
- **Efter en commit städas aldrig något.** Är det okänt om den gick igenom står *ostädat* i loggen. Dör processen städas inget, och ingen rad skrivs.

`oppen()`, läsande rutter och spelserverns kanal har inget förarbete. Det inre ligger i `forarbete.ts`, som bara `skydd.ts` läser.

## Låsordningen

**Kontot låses alltid före dess session, och ingen tar en session ensamt och väntar sedan på ett konto.** Aktörens konto låses delat före målkontot.

| Transaktion | Först | Eget konto | Egen session | Sedan |
|---|---|---|---|---|
| Scoutkonto | `pg_advisory_xact_lock(2, 0)` | Delat | Delat | Målkontot ensamt, sedan dess länk, sessioner och namn |
| Spelarens lösenord | – | Delat | Delat | Målkontot ensamt |
| Egen profil | – | Ensamt | Delat | Samma rad |
| Välj lösenord med länk | – | Ensamt | – | Länken, kontot, `efter` |
| Begär nytt lösenord | – | Ensamt | – | Länken |
| Logga in | – | Delat | Ny rad | – |
| Logga ut (Scout och bolag) | – | Ensamt | – | Alla kontots sessioner |

Delat är `FOR SHARE`. Ensamt är `FOR NO KEY UPDATE`.

**Före kontots rad tas kontots lås,** `pg_advisory_xact_lock(8, hashtext(id))` med id:t i gemener, delat eller ensamt som raden. Radlås köar inte i ordning: ett nytt delat går före den som väntar på det ensamma, och då kan en session hålla sin egen utloggning borta. Inloggningen tar det delat, som ett kommando. En SQL-funktion som låser aktörens rad själv, som `play.set_player_status`, anropas efter `lasOmAktor()`, aldrig före.

## Importerna

De går bara nedåt, så att `import/no-cycle` är grön:

1. `typer`, `fel`, `roller`
2. `visningsnamn`, `regler`
3. `losenord`, `kaka`, `nat`, `begaran`, `kropp`, `svar`, `fellogg`
4. `aktor`
5. `session`, `konto`
6. `forsok`
7. `app`
8. `lank`
9. `forarbete`
10. `skydd`, `kanal`, `inloggning` och de andra flödena

`kanal.ts` läser aldrig `app.ts`, `forsok.ts` eller `lank.ts`.

## Det mappen aldrig gör

- Den läser aldrig bolag eller plånbok. Det den behöver därifrån skickas in: `SkapaSpelare` och `Journalskrivare`.
- Den sparar, loggar eller svarar aldrig med ett lösenord eller en nyckel ur en kaka eller länk. Databasen har bara avtryck.
- Den ändrar aldrig ett saldo.
- Den läser aldrig miljön. Adresser, nycklar och klocka kommer genom `skapaApp`.
