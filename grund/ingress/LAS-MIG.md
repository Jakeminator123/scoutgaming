# Ingressen

Signaturen mellan webben, realtidskanalen och spelservern. Spelservern tar bara emot anrop som en av de två andra har signerat.

Dörren är `@scout/grund-ingress`:

| Sida | Använder |
|---|---|
| Webben | `lasIngress`, `signeradVag`, `signera` |
| Realtidskanalen | `lasIngress`, `bordUrVag`, `signera`, `ANSLUTNINGSHUVUD`, `lasAnslutningshuvud` |
| Spelservern | `lasIngress`, `provaIngress`, `ANSLUTNINGSHUVUD` |

`lasLokalIngress` ersätter `lasIngress` på alla tre sidorna när de körs ihop på den egna datorn, se [Lokalt läge](#lokalt-läge).

`arBordsId` är samma prövning av bordets id som vägarna använder, för den som får id:t på annat sätt.

| Fil | Gör |
|---|---|
| `installning.ts` | Läser de två adresserna och hemligheten, på nätet eller på den egna datorn |
| `vagar.ts` | Listan över vägar. En ny väg är en ny rad här |
| `signera.ts` | Tvättar och signerar. Här står också huvudenas namn |
| `prova.ts` | Prövar ett inkommet anrop, och läser huvudet i svaret på en anslutning |

## Miljön

Alla tre sidorna läser samma tre variabler med samma värden.

| Variabel | Vad |
|---|---|
| `PUBLIK_ADRESS` | Adressen som webbläsaren ser. Exakt `https`-origin: ingen sökväg, inget avslutande snedstreck, inte den egna datorn |
| `SPELSERVER_ADRESS` | Spelserverns adress. Samma krav, och en annan adress än den publika |
| `INGRESS_HEMLIGHET` | Minst 32 byte synlig ASCII utan blanksteg |
| `INGRESS_LAGE` | `lokalt` på den egna datorn, annars osatt. **Sätts aldrig i Vercel eller Render** |

Är ingen av de tre första satt ger `lasIngress` `null`. Är några av dem satta men inte alla, eller är ett värde fel, kastar den `IngressFel` med `kod` och variabelns namn. En tom sträng räknas som osatt.

`null` är aldrig ett öppet läge. Spelservern ska vägra starta, och kanalen svarar 503 på bordets väg.

## Lokalt läge

`lasLokalIngress(miljo)` ger samma svar och samma fel som `lasIngress`, men godtar bara adresser på den egna datorn. Med den går webben, kanalen och spelservern att köra ihop utan `https`.

- **Läsaren väljer.** Den anropar `lasLokalIngress` bara när `INGRESS_LAGE` är exakt `lokalt`. Läget gissas aldrig ur adresserna, och `lasIngress` läser aldrig variabeln.
- **Molnet nekas först.** Finns ett tecken på produktion kastas `ingress_ogiltig` för `INGRESS_LAGE`, vad adresserna än är. Tecknen är `NODE_ENV=production`, eller något av dessa satt till annat än tom text:
  - `VERCEL`, `VERCEL_ENV`, `VERCEL_REGION`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_GIT_COMMIT_SHA`
  - `RENDER`, `RENDER_SERVICE_ID`, `RENDER_GIT_COMMIT`
  - `AWS_LAMBDA_FUNCTION_NAME`, `LAMBDA_TASK_ROOT`
- **En lokal adress** är exakt `http://`, sedan `localhost`, `127.0.0.1` eller `[::1]`, och en port. Båda ska vara lokala, och portarna olika: värdnamnen är samma maskin.
- **Databasen är läsarens sak.** Spelservern nekar själv en databas på nätet i det lokala läget.
- **Resten är lika hårt.** Hemligheten, signaturen, värden, ursprunget och kakan prövas av samma kod. `x-forwarded-proto` är `https` också här: det är ett fast märke i signaturen och säger inget om hur anropet kom.

| Variabel | Sätt | Varför |
|---|---|---|
| `PUBLIK_ADRESS` | `http://localhost:<port>` | Webben och kontona godtar bara `localhost` med `http` |
| `SPELSERVER_ADRESS` | `http://127.0.0.1:<port>` | Där lyssnar spelservern. `localhost` kan bli `::1` |

Öppna sidan på `localhost`, inte på `127.0.0.1`. Ursprunget ska vara exakt den publika adressen, annars nekas anslutningen.

## Vägarna

| Slag | Metod | Exakt väg | Signerad |
|---|---|---|---|
| `kommando` | `POST` | `/api/shared-room/<uuid>/command` | Ja |
| `skobevis` | `GET` | `/api/shared-room/<uuid>/skobevis` eller `/api/shared-room/<uuid>/skobevis?sko=<uuid>` | Ja |
| `bolagsbevis` | `GET` | `/api/shared-room/<uuid>/bolagsbevis` eller `/api/shared-room/<uuid>/bolagsbevis?sko=<uuid>` | Ja |
| `bocker` | `GET` | `/api/drift/bocker` | Ja |
| `anslutning` | `GET` | `/shared-room/<uuid>` | Ja |
| `halsa` | `GET` | `/halsa` | Nej |
| `version` | `GET`, `HEAD` | `/version` | Nej |

Strängen jämförs som den kom, utan avkodning. `<uuid>` är små hexsiffror, oavsett version.

`skobevis` är chefens väg och `bolagsbevis` bolagets. Utan fråga gäller svaret bara listan över bordets skor. `bocker` är chefens fråga om bokföringen. Den ställs av webbens server, och webbens proxy släpper aldrig igenom den.

**En äldre spelserver svarar 421 med tom kropp** på `skobevis` utan fråga, på `bolagsbevis` och på `bocker`. Den som läser svaret prövar statusen före tolken, och säger att det inte gick att läsa.

## Signera: webben och kanalen

```ts
const slag = signeradVag(metod, vagMedFraga);   // null: skicka inte vidare
const huvuden = signera(inkomnaHuvuden, ingress);
```

- `signera` ger nya `Headers` och ändrar inte de inkomna. Alla `x-scout-*`, `x-forwarded-*`, `forwarded` och `x-vercel-*` kastas, och sedan sätts `x-scout-hemlighet`, `x-scout-publik-adress`, `x-forwarded-host` och `x-forwarded-proto`.
- `host` rörs inte, men spelservern kräver sin egen värd. `fetch` i Node sätter den själv. Med något annat än `fetch` tar du bort `host` först.
- `x-vercel-*` kastas för att Vercel kan lägga en inloggning till molnet där (`x-vercel-oidc-token`). Den får aldrig nå spelservern, som ligger hos en annan leverantör. `provaIngress` kastar dem också.
- `x-real-ip` tvättas inte bort. Kanalen skickar det aldrig, men webben får själv välja bort det.
- Resultatet bär hemligheten. Det får bara gå till `ingress.spelserverAdress`, aldrig till en logg eller tillbaka till webbläsaren.

## Pröva: spelservern

`provaIngress(fraga, ingress)` tar Nodes `IncomingMessage` och körs före allt annat, både på `request` och på `upgrade`. Ordningen:

| # | Prövas | Annars |
|---:|---|---|
| 1 | `host` är spelserverns värd | 421 |
| 2 | `/halsa` och `/version`: rätt metod, och ingen uppgradering på `/version`. Klart här | 405 vid fel metod, 421 vid uppgradering |
| 3 | Hemligheten i konstant tid, sedan resten av signaturen | 421 |
| 4 | Vägen är en av de sju signerade | 405 när bara metoden är fel, annars 421 |
| 5 | `kommando`, `skobevis`, `bolagsbevis` och `bocker`: ingen uppgradering, och inget av `host`, `origin`, `cookie`, `content-length`, `x-scout-*` eller `x-forwarded-*` två gånger | 421 |
| 6 | `anslutning`: inget huvud två gånger, `upgrade: websocket`, `origin` är den publika adressen, kaka på 1 till 16 384 tecken, och varken `authorization`, `x-worker-id` eller `sec-websocket-protocol` | 421 |

Ett osignerat anrop får 421 både för en väg som finns och för en som inte finns.

Det spelservern själv måste göra:

- Läs bara `huvuden` ur svaret efteråt, aldrig `fraga.headers`. `huvuden` är tvättade och har den publika värden i `host`. Resten är det som kom, också `upgrade` och `connection`.
- Ta bara `anslutning` på `upgrade`, och aldrig på `request`. `provaIngress` vet inte vilken händelse anropet kom på: `/halsa` med ett `upgrade`-huvud är fortfarande `halsa`, och en `anslutning` utan `connection: upgrade` kommer på `request`.
- Pröva session och rättighet med `skyddad`. En giltig signatur säger bara att anropet kom genom webben eller kanalen, inte vem som frågar.
- För `kommando`: pröva också att `origin` är den publika adressen. Här prövas det bara för `anslutning`.

## Anslutningshuvudet

Spelservern sätter `ANSLUTNINGSHUVUD` (`x-scout-anslutning`) på sitt 101. Värdet är `v1.<process>.<anslutning>`, två UUID version 4 i små bokstäver, och säger vilken process och anslutning som svarade. Kanalen läser det med `lasAnslutningshuvud(svar.rawHeaders)` och skickar det vidare. Funktionen ger `null` när huvudet saknas och kastar när det är dubbelt eller trasigt. På ett inkommet anrop är huvudet alltid påhittat, och båda sidor tvättar bort det.

## Det mappen aldrig gör

- Den prövar inte session eller rättighet.
- Den läser aldrig databasen och läser inte `process.env` själv.
- Den skriver aldrig hemligheten i ett fel eller en logg, och den får aldrig följa med till webbläsaren.
