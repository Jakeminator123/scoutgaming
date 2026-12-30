# Konton

Inloggning, sessioner, länkar, försökstak och Scouts egna konton. Skyddet som varje rutt och sida går igenom bor här.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-konton` | `skyddad`, `oppen`, `provaSida`, `skapaApp`, omläsningen av aktören, inloggning, registrering, Scouts konton och profilen | Bolagen och ytornas server |
| `@scout/grund-konton/regler` | Roller, vyer, rätter och reglerna för namn, lösenord och e-post. Ren kod | Alla, också webbläsaren |
| `@scout/grund-konton/kanal` | `skyddad`, `oppen`, `lasSession`, `provaUnderLas` och `gallerAnnu` | Bara spelservern |

Namnen i dörrarna låses av `prov/dorr.test.ts`. Fyra funktioner är bara till för `grund/bolag`: `hittaKonto`, `skapaInbjudet`, `fornyaInbjudan` och `valjMedLank`. En yta som låter någon välja lösenord anropar `valjLosenord` i `@scout/grund-bolag`.

## Regler

- **Varje rutt, och varje sida som går genom `provaSida`, svarar bara på appens egen adress.** Enda undantaget är en öppen läsande rutt med valet `varjeVard`, som svarar på varje värd. Det är till för hälsan: rutten läser ingen kaka och svarar aldrig med något hemligt. `skyddad()` och skrivande rutter tar aldrig valet.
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
9. `skydd`, `kanal`, `inloggning` och de andra flödena

`kanal.ts` läser aldrig `app.ts`, `forsok.ts` eller `lank.ts`.

## Det mappen aldrig gör

- Den läser aldrig bolag eller plånbok. Det den behöver därifrån skickas in: `SkapaSpelare` och `Journalskrivare`.
- Den sparar, loggar eller svarar aldrig med ett lösenord eller en nyckel ur en kaka eller länk. Databasen har bara avtryck.
- Den ändrar aldrig ett saldo.
- Den läser aldrig miljön. Adresser, nycklar och klocka kommer genom `skapaApp`.
