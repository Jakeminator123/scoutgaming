# 5.2, förarbete till PR 1: lokalt läge i ingressen

**Slutsats:** en ny funktion, `lasLokalIngress`, som bara används när miljön säger `INGRESS_LAGE=lokalt`. Då går webben, kanalen och spelservern att koppla ihop på den egna datorn. `lasIngress`, `signera.ts` och `prova.ts` är oförändrade. Två delar, omkring 400 rader med prov (skattat). Inga nya beroenden, och `granser.json` ändras inte.

## Formen: en egen funktion och ett eget värde i miljön

- **Egen funktion, inte ett val i `lasIngress`.** Den gamla dörren har kvar sitt enda argument, så inget värde kan råka öppna det lokala läget där. Den som läser koden hittar alla tre ställena på namnet.
- **Den som läser inställningen väljer.** De tre läsarna anropar `lasLokalIngress` bara när `INGRESS_LAGE` är exakt `lokalt`. Läget gissas aldrig ur adresserna.
- **Molnet prövas först, före adresserna.** Finns ett tecken på produktion kastas `ingress_ogiltig` med `INGRESS_LAGE`, också när adresserna är rätt eller saknas. Tecknen, där en tom text räknas som osatt:
  - `NODE_ENV` är `production`, som spelservern känner igen produktionen på.
  - `VERCEL`, `VERCEL_ENV`, `VERCEL_REGION`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_GIT_COMMIT_SHA`, `RENDER`, `RENDER_SERVICE_ID`, `RENDER_GIT_COMMIT`.
  - `AWS_LAMBDA_FUNCTION_NAME` och `LAMBDA_TASK_ROOT`: Vercel visar bara `VERCEL*` när projektet är inställt så.
- **Webben har ett undantag, för `NODE_ENV`.** Next kör varje bygge som `production`, också på den egna datorn. Webben tar bort just det namnet innan den frågar, på en rad med kommentar. Alla andra tecken gäller. Förvalet är alltså det stränga, också för en ny läsare.

| Fel värde i molnet | Webben och kanalen | Spelservern |
|---|---|---|
| Bara adresserna är lokala | `ingress_ogiltig PUBLIK_ADRESS`, som i dag. Spelet är stängt | Startar inte |
| `INGRESS_LAGE=lokalt`, rätta adresser | `ingress_ogiltig INGRESS_LAGE` i loggen. Spelet är stängt | Startar inte |
| Allt lokalt | Samma sak | Startar inte |
| Allt lokalt, och inget tecken syns | Signerar bara mot den egna maskinen, där inget svarar. Hemligheten lämnar den aldrig | Lyssnar bara på 127.0.0.1. Utåt lyssnar den bara med `NODE_ENV=production`, och då nekas läget |

Inget fall öppnar en väg in: läget ändrar vilka adresser som godtas, aldrig signaturen, hemligheten, ursprunget, värden eller kakan.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `grund/ingress/installning.ts` | `lasLokalIngress`, molnets tecken, och en gemensam läsning med två adressregler | ingress |
| `grund/ingress/index.ts` | Dörren får funktionen | ingress |
| `grund/ingress/prov/lokalt.test.ts` | Ny. `ingress.test.ts` rörs inte: den visar att det vanliga läget är oförändrat | ingress |
| `grund/ingress/LAS-MIG.md` | Det lokala läget, tecknen och `INGRESS_LAGE` | ingress |
| `prov/databas/starta.ts`, `starta.test.ts`, `LAS-MIG.md` | Beskedet får `spelserver: adress('spelserver')` | ingress |
| `ytor/webb/proxy.ts`, `prov/proxy.test.ts`, `LAS-MIG.md` | Raden som väljer läget | läsarna |
| `tjanster/realtidskanal/kanal.ts`, `LAS-MIG.md` | Raden som väljer läget | läsarna |
| `tjanster/realtidskanal/prov/lokalt.test.ts` | Ny. En riktig anslutning genom kanalen, utan den utbytta `WebSocket` | läsarna |
| `tjanster/spelserver/miljo.ts`, `prov/miljo.test.ts`, `LAS-MIG.md` | Raden som väljer läget. Ett annat värde än `lokalt` ger `miljo_ogiltig` | läsarna |

**En lokal adress** är exakt `http://`, `localhost`, `127.0.0.1` eller `[::1]`, och en port. Båda måste vara lokala, och portarna olika.

**Ändras inte**

- `ytor/webb/miljo.ts`: webben läser ingressen i `proxy.ts`, som med flit inte läser `miljo.ts`. Raden hör därför hemma där.
- `handslag.ts` i kanalen: `ws` gör själv om `http:` till `ws:`.
- `x-forwarded-proto: https` i signaturen är ett fast märke som båda sidor känner till, också lokalt.

**Lämnas till PR 1:** att startprogrammet startar kanalen och spelservern, att fördelaren släpper igenom en anslutning, och att `prov/klick` läser spelserverns databasadress.

## 2. Det ägaren ser

Inget nytt på skärmen. `node prov/klick/start.ts` ser ut som förut. Nästa PR startar hela spelet med samma kommando, och den går inte att göra utan det här.

## 3. Dörrar

```ts
// @scout/grund-ingress: ny. Allt annat är oförändrat.
/**
 * Som lasIngress, men båda adresserna ska vara http på den egna datorn, med var sin port. null när ingen av de tre är satt.
 * Kastar ingress_ogiltig för INGRESS_LAGE när miljön har ett tecken på produktion, före allt annat.
 */
export function lasLokalIngress(miljo: Readonly<Record<string, string | undefined>>): Ingress | null;
```

Beskedet från `prov/databas/starta.ts` blir `{ migrator, webb, studio, dealerworker, spelserver, ca }`. `lasBesked` i `prov/klick` läser bara de fält den känner till, så det går in utan ändring där.

## 4. Proven

Inga flyttas ur de gamla repona (0 fall). Nya:

| Prov | Visar |
|---|---|
| Produktion | Varje tecken för sig nekar, med lokala adresser, med rätta `https`-adresser och utan adresser. Tom text nekar inte |
| Blandat | En lokal och en på nätet, åt båda hållen och i båda lägena |
| Fel värd med `http` | En adress på nätet, `0.0.0.0`, `127.0.0.2`, `localhost.example.test` och `localhost.` |
| Fel form | `https` på den egna datorn, ingen port, port 80, en väg, ett avslutande snedstreck, ett användarnamn, och samma port på båda |
| Hemligheten | Samma krav som i det vanliga läget. Felet bär aldrig ett värde |
| Det vanliga läget | `ingress.test.ts` är grön utan en ändrad rad. `lasIngress` med lokala adresser och `INGRESS_LAGE=lokalt` nekar som i dag |
| Lika hårt lokalt | Signerat går för alla tre slagen. Fel värd, fel ursprung (`127.0.0.1` i stället för `localhost`), fel hemlighet och ingen kaka ger 421 |
| Webben | Kommandot går signerat till den lokala adressen, också med `NODE_ENV=production`. Med `VERCEL=1` eller utan `INGRESS_LAGE` blir det vår egen 404 och en loggrad |
| Kanalen | 101 och en ram åt båda hållen mot en låtsad spelserver som prövar med `provaIngress`. Fel ursprung och fel värd ger 403. I produktion 503 |
| Spelservern | De sju startfrågorna går igenom med lokala adresser och lyssnar på 127.0.0.1. Med `NODE_ENV=production` eller `RENDER` nekas starten |
| Databasen | Fem roller i beskedet, och var och en loggar in som sig själv |

**En gång för hand, i hopsättningen:** databasen, spelservern, kanalen och webben (`next dev`) som egna processer på den egna datorn. Ett kommando utan inloggning genom webben ska ge spelserverns 401, och en anslutning utan giltig session genom kanalen 401. Samma sak utan `INGRESS_LAGE` ger 404 och 503. Det provar det enda som proven inte når: hur Next själv skickar huvudena vidare.

## 5. Beroenden

Inga nya, varken yttre eller mellan paketen. `granser.json`, `package-lock.json` och CI ändras inte. Jobben som finns kör alla nya prov.

## 6. Delarna

| Del | Skriver i | Rader (skattat) |
|---|---|---:|
| `ingress` | `grund/ingress`, och de tre filerna i `prov/databas` | 200 |
| `lasarna` | De namngivna filerna i `ytor/webb`, `tjanster/realtidskanal` och `tjanster/spelserver` | 200 |

`ingress` skriver `installning.ts` och `index.ts` först av allt. `lasarna` läser dörren därifrån och börjar med sina egna rader och prov efter signaturen ovan.

## Till ledaren

- **Dörren:** lägg signaturen i avsnitt 3 i `nystart/etapp-4/dorrar.md`, 2.12.
- **Avvikelse:** webbens rad står i `proxy.ts`, inte i `miljo.ts`.
- **`INGRESS_LAGE` sätts aldrig i Vercel eller Render.**
- **PR 1, startprogrammet:**
  - Sätt `INGRESS_LAGE=lokalt` för alla tre, `PUBLIK_ADRESS=http://localhost:<port>` (webben och kontona godtar bara `localhost` med `http`) och `SPELSERVER_ADRESS=http://127.0.0.1:<port>` (där lyssnar spelservern).
  - Ge inte spelservern eller kanalen `NODE_ENV=production`.
  - Lägg `INGRESS_LAGE` som tom text i webbens `TOMMA`, så att en lokal miljöfil inte fyller i den i bygget.
  - Kanalens `start.ts` lyssnar på alla nät. Starta den genom dörren `skapaRealtidskanal` på 127.0.0.1.
