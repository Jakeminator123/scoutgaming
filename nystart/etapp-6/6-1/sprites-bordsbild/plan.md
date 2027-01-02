# Spelserverns bordsbild till Sprites

**Slutsats:** När något synligt ändras vid ett bord bygger spelservern en `Bordsbild` och skickar den till `POST /bordsbild`, utan att någon runda väntar. Allt är avstängt tills `SPRITES_ADRESS` är satt. Ingen databasfil, inget yttre beroende och ingen ändring i Sprites kontrakt.

## 1. Innehåll

| Fil | Vad |
|---|---|
| `grund/publicering/lagring/uppslag.ts`, `index.ts` och tre prov | `lasVersionensDealer`. **Egen commit först** |
| `tjanster/spelserver/bordsbild/bilden.ts` (ny) | Ren kod: ur de synliga lägena och presentationens tid till bildens innehåll. Aldrig ett rått läge |
| `tjanster/spelserver/bordsbild/spelarna.ts` (ny) | Referensen, namnet som får visas, historiken och sittningen |
| `tjanster/spelserver/bordsbild/sandning.ts` (ny) | Anropet, versionen per bord, en på väg och högst en som väntar |
| `tjanster/spelserver/bordsbild/bordsbilder.ts` (ny) | När ett bord läses om, dealern, loggen och stoppet |
| `tjanster/spelserver/kanal/tjanst.ts` | Portarna till bilden, och raderna som säger till |
| `miljo.ts`, `logg.ts`, `typer.ts`, `server.ts`, `start.ts` | Tre variabler, raden `bordsbild`, typen `Spritesval` och vägen in |
| `package.json`, `package-lock.json`, `granser.json` | Beroendet till `@scout/tjanster-sprites` och raden som släpper igenom just kontraktet |
| Båda `LAS-MIG.md` | Ett avsnitt om bilden, och vad som är kvar |

## 2. Dörrar

```ts
// @scout/grund-publicering, ny
lasVersionensDealer(db: Las, gameId: string, version: number): Promise<string | null>;
// @scout/tjanster-spelserver, ett frivilligt fält till
skapaSpelserver(beroenden: { …; sprites?: Spritesval | null }): Spelserver;
type Spritesval = Readonly<{ adress: string; nyckel: string; referenshemlighet: string }>;
```

`granser.json`: `"tjanster/spelserver": { "far_lasa": ["tjanster/sprites/kontrakt.ts"], … }`.

## 3. Val

| Val | Skäl |
|---|---|
| Given skickas utan kort, och allt annat i rundan först när `plan.endAt` har gått | Fasen, turen och slutet hos en ny plan säger vad korten blev innan de har visats |
| Dealerns kort före avräkningen är bara de öppna i `synligtLage` | Samma bild för två rundor som bara skiljer i det dolda kortet |
| Utfall, saldo och sittning kommer ur spelarens kvitto, som finns först när pengarna är bokförda | Kvittot går inte att läsa under rundan |
| Saldot är det före svaret om försäkring tills alla har svarat | Ett ja drar pengar direkt, men bordet håller svaret hemligt för de andra |
| Namnet kommer ur aktören som ansluter eller skickar ett kommando | `grund/konton` har ingen läsning av en annan spelares namn. Efter en omstart heter spelaren «Spelare 3» tills den hörs av |
| Dealerns id kräver att rollen `spelserver` får läsa fyra kolumner i `studio.scene_versions` | Rollen når inte schemat i dag, och ett undantag i `roller-matris.test.ts` är ledarens beslut. Utan rätten skickas ingen bild för bordet, och skälet loggas en gång |

## 4. Proven

| Prov | Visar |
|---|---|
| `bordsbild.test.ts` | Varje fas mot kontraktets prövare, det dolda kortet, två rundor som bara skiljer i skon, ett försäkringssvar som de andra inte ser än, utfallen |
| `bordsbild-spelarna.test.ts` | Referensen, namnen, två bolag, sittningen, taket |
| `bordsbild-sandning.test.ts` | Versionen, varje avslag, ett svar som dröjer, saknas, faller eller är skräp, en i taget. En runda med samma tider, utfall och saldo hur Sprites än svarar |
| `bordsbild-databas.test.ts` | En riktig runda och en omstart mot PostgreSQL, med den utlagda versionens dealer och vad som går över dörren |
| `miljo.test.ts`, `logg.test.ts` | Variablerna, och raden utan namn och belopp |

## 5. Lämnas medvetet

- **Glömskan.** Bordsbilden får inte slås på i produktens miljö förrän den är inne.
- **Inloggningsnamnet.** Registreringen gör det till visningsnamn, så det går till Sprites tills spelaren byter det. `grund/konton` äger regeln, och ledaren avgör innan bilden slås på.
- Chatten och frågorna till Sprites, en bild mitt i en pågående visning, och rollens rätt samt Dockerfilens två rader (ledaren).
