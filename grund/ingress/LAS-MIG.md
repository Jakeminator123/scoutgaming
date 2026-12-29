# Ingressen

Signaturen mellan webben, realtidskanalen och spelservern. Spelservern tar bara emot anrop som en av de två andra har signerat.

Dörren är `@scout/grund-ingress`:

| Sida | Använder |
|---|---|
| Webben | `lasIngress`, `signeradVag`, `signera` |
| Realtidskanalen | `lasIngress`, `bordUrVag`, `signera`, `ANSLUTNINGSHUVUD`, `lasAnslutningshuvud` |
| Spelservern | `lasIngress`, `provaIngress`, `ANSLUTNINGSHUVUD` |

`arBordsId` är samma prövning av bordets id som vägarna använder, för den som får id:t på annat sätt.

| Fil | Gör |
|---|---|
| `installning.ts` | Läser de två adresserna och hemligheten |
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

Är ingen satt ger `lasIngress` `null`. Är några satta men inte alla, eller är ett värde fel, kastar den `IngressFel` med `kod` och variabelns namn. En tom sträng räknas som osatt.

`null` är aldrig ett öppet läge. Spelservern ska vägra starta, och kanalen svarar 503 på bordets väg.

## Vägarna

| Slag | Metod | Exakt väg | Signerad |
|---|---|---|---|
| `kommando` | `POST` | `/api/shared-room/<uuid>/command` | Ja |
| `skobevis` | `GET` | `/api/shared-room/<uuid>/skobevis?sko=<uuid>` | Ja |
| `anslutning` | `GET` | `/shared-room/<uuid>` | Ja |
| `halsa` | `GET` | `/halsa` | Nej |
| `version` | `GET`, `HEAD` | `/version` | Nej |

Strängen jämförs som den kom, utan avkodning. `<uuid>` är små hexsiffror, oavsett version.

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
| 4 | Vägen är en av de tre signerade | 405 när bara metoden är fel, annars 421 |
| 5 | `kommando` och `skobevis`: ingen uppgradering, och inget av `host`, `origin`, `cookie`, `content-length`, `x-scout-*` eller `x-forwarded-*` två gånger | 421 |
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
