# Sprites

Dealerns personlighet vid bordet, på en egen maskin hos Fly.io av slaget Sprites: en privat Linuxdator med egen disk, som vilar när ingen använder den. Maskinen äger så mycket som möjligt själv.

| Maskinen äger | Mapp | Läge |
|---|---|---|
| Chatten: en AI-modell på maskinen svarar spelaren | `chatt/` | Fasta svar, ingen modell |
| Rösten: svaret blir ljud hos ElevenLabs | `tal/` | Läser bara cachen |
| Munnen: läppsynk, troligen hos RunPod | `mun/` | Läser bara muncachen |
| Dealerns egna tal- och reaktionsklipp | `klipp/` | Ett klipp per stämning |
| Minnet | `minne/` | Minns ingenting |

Det här är grundstrukturen. Ingenting här anropar en AI-modell, ElevenLabs, RunPod eller Fly, och ingen annan mapp använder tjänsten än. Mappen har inga beroenden: den går med bara Node.

## Gränser som aldrig bryts

1. **Spelservern avgör utfallet och är ensam om saldot.** Sprites föreslår och pratar. Den bestämmer aldrig kort, utfall eller pengar.
2. **Inget håller upp en runda.** Ett svar, ett ljud, en mun eller ett klipp som saknas eller kommer sent ändrar aldrig utfall eller saldo. Sover maskinen är dealern tyst.
3. **Sprites ser aldrig skon, det dolda kortet eller saldot, och når aldrig databasen.** Frågan har bara kontraktets fält, och spelaren är en plats. `granser.json` nekar mappen att läsa `spel`, `visning`, `innehall` och `grund`.
4. **Bara spelservern ställer frågor**, med en egen nyckel som finns i miljön och aldrig i Git. Spelarens webbläsare får hämta färdiga filer (klipp, ljud, mun) men aldrig ställa frågor.

## Filerna

| Fil | Innehåll |
|---|---|
| `start.ts` | Processen. Läser miljön, skapar diskens mappar, lyssnar och stänger vid `SIGTERM` |
| `server.ts` | `skapaSprites`: hälsofrågan, frågans väg med nyckelkravet och vägen som lämnar ut färdiga filer |
| `kontrakt.ts` | Dörren `@scout/tjanster-sprites/kontrakt`: frågan, svaret, prövarna `provaFraga` och `provaSvar`, och `lasFilvag`. Ren kod, så att spelservern kan läsa samma fil |
| `dealern.ts` | `skapaDealern`: sätter ihop svaret. Orden först, sedan rösten, munnen och klippet när de finns |
| `disk.ts` | Diskens rot ur miljön och en mapp per del |
| `chatt/chatt.ts` | `svara`: dealerns ord. Här kopplas modellen in |
| `tal/tal.ts` | `tala`: ljudet till orden, och cachens namn på det. Här kopplas ElevenLabs in |
| `mun/mun.ts` | `lappsynka`: munnen till ett ljud. Här kopplas läppsynken in |
| `klipp/klipp.ts` | `valjKlipp`: dealerns klipp för en stämning |
| `minne/minne.ts` | `skapaMinne`: det maskinen minns om ett bord. Här kopplas disken in |

Varje ställe som väntar på en koppling har en kommentar som börjar med `Inte kopplat än`.

## Miljön

| Variabel | Vad |
|---|---|
| `PORT` | Porten, annars 8080 |
| `SPRITES_NYCKEL` | Nyckeln som spelservern skickar i `Authorization: Bearer <nyckel>`. Minst 32 tecken. Saknas den, eller är den kortare, svarar frågans väg 503 |
| `SPRITES_DISK` | Hela sökvägen till diskens rot. Saknas den finns inga filer, och svaren har bara ord |

Loggen säger vid start vilken variabel som saknas, aldrig ett värde. Spelarens text loggas aldrig.

## Disken

```text
<SPRITES_DISK>/
  chatt/                     Dealerns personlighet och modellens filer. Lämnas aldrig ut
  tal/<nyckel>.mp3           Ljudcachen. Nyckeln är en summa av dealern och orden
  mun/<nyckel>.<filslut>     Muncachen. Samma nyckel som ljudet
  klipp/<dealer>/<stämning>.mp4
  minne/                     Lämnas aldrig ut
```

## Anropen

| Väg | Vem | Svar |
|---|---|---|
| `GET` och `HEAD /halsa` | Alla | 200 `{"lever":true}` |
| `POST /fraga` | Spelservern, med nyckeln | 200 med svaret, eller 204 när dealern är tyst |
| `GET` och `HEAD /filer/<mapp>/…` | Alla | Filen, eller 404 |
| Allt annat | | 404 |

**Frågan** är JSON, högst 4 096 byte, med precis de här fälten:

| Fält | Värde |
|---|---|
| `bord` | Spelserverns namn på bordet, 1 till 64 små bokstäver, siffror och streck. Håller isär minnet mellan bord |
| `dealer` | Dealerns namn, samma som mappen under `klipp/` |
| `plats` | Spelarens plats, 0 till 6 |
| `handelse` | `chatt`, `satt_sig`, `vann`, `forlorade` eller `lika` |
| `text` | Det spelaren skrev, en rad med högst 500 tecken. Bara vid `chatt` |

Ett fält som inte står här ger 400. Så kan varken sko, dolt kort, saldo, namn eller konto följa med.

**Svaret** har `text` (högst 300 tecken) och, när de finns, `stamning`, `ljud`, `mun` och `klipp`. Stämningarna är spelets, ur [önskan](../../spel/blackjack/kontrakt/onskan.ts): Sprites har en egen lista med samma ord, och ett prov faller när de skiljer sig. De tre sista är vägar under `/filer/`, och den som lämnar dem vidare sätter maskinens publika adress framför.

| Frågans väg svarar | När |
|---|---|
| 405 | Metoden är inte `POST` |
| 503 | Nyckeln saknas i miljön |
| 401 | Nyckeln saknas i anropet eller är fel. Den prövas före allt annat i anropet |
| 415, 413, 400 | Inte `application/json`, för stor, inte JSON eller inte kontraktets form |
| 204 | Dealern har inget svar, svaret gick sönder, bröt mot kontraktet eller dröjde mer än 8 sekunder |

**Filerna** lämnas bara ut ur `klipp/` (`.mp4`, `.webm`), `tal/` (`.mp3`) och `mun/` (`.json`, `.mp4`, `.webm`). Namnen har bara små bokstäver, siffror, streck och understreck, med högst två undermappar. En länk som pekar ut ur mappen leder ingenstans.

## Prova lokalt

```sh
node verktyg/prov.ts tjanster/sprites

SPRITES_NYCKEL=<minst 32 tecken> SPRITES_DISK=<hel sökväg till en tom mapp> node tjanster/sprites/start.ts
curl http://127.0.0.1:8080/halsa
curl -X POST http://127.0.0.1:8080/fraga \
  -H "Authorization: Bearer <nyckeln>" -H "Content-Type: application/json" \
  -d '{"bord":"bord-1","dealer":"provdealer","plats":2,"handelse":"satt_sig"}'
```

Lägg en fil som `klipp/provdealer/glad.mp4` på disken, så får svaret fältet `klipp` och filen går att hämta på den vägen.

## Byggt och tomt

| Byggt | Tomt |
|---|---|
| Kontraktet och prövarna | Modellen och dealerns personlighet |
| Servern: hälsa, nyckel, fråga, filer | Anropet till ElevenLabs |
| Diskens mappar | Läppsynken, och valet mellan film och munlägen |
| Cachens namn och läsning, för ljud och mun | Urvalet bland flera klipp |
| Proven i `prov/` | Minnet på disken |
| | Spelserverns sida: anropet, dess tidsgräns och vägen vidare till spelaren |
| | Maskinen hos Fly, och delhämtning (`Range`) och rätt huvuden för film i webbläsaren |
