# G5-misslyckat-kop-i-dealerworkern: köpet avslutas när tjänsten säger misslyckat utan belopp

**Slutsats:** en del, skattat 190 rader med prov utan den här planen. Klienten svarar `krediter: null` när tjänsten säger misslyckat utan ett belopp som går att läsa, och köpets jobb avslutar köpet med det. Ingen databasfil, inget beroende, ingen ändring i `granser.json`. Köpen är avstängda före och efter, och inget lås öppnas. Leveransen står inte i förplanen: den är det som återstår av villkor 8 under *Öppna spärren* i `grund/jobb`.

## 1. Innehåll

| Fil | Gör | Rader |
|---|---|---:|
| `tjanster/dealerworker/leverantor/typer.ts` | `hamta` får `krediter: number \| null` för `misslyckat`, se avsnitt 3 | 6 |
| `tjanster/dealerworker/leverantor/klient.ts` | `hamta` läser läget före beloppet. Gäller båda tjänsterna | 8 |
| `tjanster/dealerworker/jobb/modellkop.ts` | `avslutat` tar emot null, avslutar köpet med det och säger det i framsteget | 20 |
| `tjanster/dealerworker/prov/modell.test.ts`, `film.test.ts` | Avsnitt 4 | 45 |
| `tjanster/dealerworker/prov/modell-kop.test.ts` | Avsnitt 4 | 90 |
| `tjanster/dealerworker/LAS-MIG.md` | Bara styckena om köpen: raden om oläsligt belopp, tabellen över steg, raden *Ett köp utan fil* och raden *Koderna* | 12 |
| `grund/jobb/LAS-MIG.md` | Villkor 8 stryks, 9 till 11 blir 8 till 10, och meningen om klienten under *Köpen* tas bort. Ingen annan fil pekar på numren | 5 |

`leverantor/modell.ts`, `film.ts`, `skicka.ts` och de påhittade tjänsterna ändras inte: de skiljer redan på läget och beloppet, och proven kan redan ge ett belopp av vilken form som helst.

**Avgöranden**

1. **Bara tjänstens eget ord för misslyckat räknas,** i ett svar 200 med köpets nummer. Uteblivet svar, 408, 425, 429 och 5xx är en ny fråga som förut, också när kroppen säger `FAILED`. Ett okänt ord, ett annat nummer eller en annan statuskod är ett oläsligt svar som förut.
2. **Vad som går att läsa ändras inte:** ett heltal från 0 till databasens största. Texten `'12'`, 12,5 och −1 går inte att läsa. På ett misslyckat köp blir de null, aldrig 0.
3. **Ett lyckat köp med oläsligt belopp är fortfarande ett fel.** Köpet står öppet och räknas med högsta priset tills beloppet går att läsa.
4. **Köpet avslutas på det första sådana svaret,** utan att vänta på att beloppet dyker upp. I dag frågar jobbet fem gånger och ger upp. Väntan hade hållit målet spärrat, och ett okänt belopp räknas ändå med högsta priset i 24 timmar.
5. **Framsteget får ett eget steg,** `{ steg: 'misslyckades-okant-belopp', tal: {} }`. `tal` tar bara tal. Med samma steg och ett tomt `tal` hade en skärm lätt visat 0.
6. **Inget `?? 0`, ingen `as number` och inget `!` på beloppet.** Typen ska skilja ett lyckat med belopp från ett misslyckat utan.
7. **Filmen:** ingen jobbkod avslutar ett filmköp än. Filmtjänsten får beteendet genom den delade klienten, och typen tvingar den som skriver jobbet att ta hand om null.

**Lämnas**

| Vad | Till |
|---|---|
| Jobbkoden för `red-ut-kop`, skärmen för köpen och att fylla i ett belopp som blir känt efteråt | 6.4-5 |
| Filmköpets jobbkod | 6.8-4 |
| Att be tjänsten radera och spara beviset | 6.8-2 |
| `arSamtyckesbevis` i `innehall/personer` | Nästa leverans i ledet |

## 2. Det ägaren kan se

Inget på skärmen. Från repots rot visar `node verktyg/prov.ts tjanster/dealerworker/prov/modell-kop.test.ts` köpen mot den påhittade tjänsten, också det som misslyckas utan belopp.

## 3. Dörrar

`exports` ändras inte. Inom paketet, i `leverantor/typer.ts`:

```ts
/** Hur det går med ett jobb hos leverantören. Krediterna är hela tal. null är ett misslyckat utan ett belopp som går att läsa, aldrig 0. Får göras om. */
hamta(uppgift: string, signal: AbortSignal): Promise<
  | { readonly lage: 'pagar' }
  | { readonly lage: 'klart'; readonly krediter: number }
  | { readonly lage: 'misslyckat'; readonly krediter: number | null }
>;
```

`hamtaKopet(val, regel, hamtning): Promise<Resultat>` har samma signatur. Den använder `avslutaKop` och `Koputfall` ur `@scout/grund-jobb` som de är.

## 4. Prov

Inget flyttas ur de gamla repona. **S** ska ses falla en gång, genom att skyddet tas bort för hand. Ingen port behövs.

| Fil | Fall |
|---|---|
| `modell.test.ts` och `film.test.ts`, provet om `hamta` (ändras) | **S** Misslyckat och avbrutet med varje oläsligt belopp i listan ger `{ lage: 'misslyckat', krediter: null }`, och samma svar när frågan ställs igen. Lyckat med samma belopp nekas som förut. 0 och 12 läses som förut. **S** 408, 425, 429 och 5xx med `FAILED` i kroppen är ett uteblivet svar. `FAILED` med ett annat nummer nekas |
| `modell-kop.test.ts`, nytt: okänt belopp | De tre stegen, med beloppet utelämnat, `'12'` och −1. **S** Jobbet är klart med steget ur avgörande 5, och köpet är `failed` med sitt nummer och null. Tjänsten har fått två frågor om läget, den första medan den arbetade. Taket räknar högsta priset. Inget är sparat i bygget. Sist: personen raderas medan tjänsten arbetar och grinden stängs, och köpet avslutas ändå |
| `modell-kop.test.ts`, nytt: avbrottet | Svaret på beställningen tappas, och klienten hittar numret. Tjänsten säger misslyckat utan belopp. **S** Jobbet dör efter svaret men före avslutet: köpet är `submitted` med sitt nummer och räknas med högsta priset. Det första `red-ut-kop` dör i transaktionen efter avslutet: allt är tillbakarullat. Det andra får samma svar två gånger och avslutar båda gångerna: ett slut, med den första sluttiden. En ny begäran ger `saknas`. Tjänsten har **en** beställning |

- Raderna i `hamta`-proven som i dag kräver ett fel för misslyckat med oläsligt belopp byts mot det nya svaret. Det är ändringen som leveransen gör, och inget annat i dem mjukas.
- Misslyckat **med** belopp (5 och 0), och lyckat med oläsligt belopp som står öppet och sedan hämtas hem, finns redan i `modell-kop.test.ts` och ska vara orörda och gröna.
- `leverantor.test.ts`, `film-kop.test.ts` och `grund/jobb/prov/kop-avstangd.test.ts` är orörda och gröna.

**Körs:** `npm run typer`, `npm run lint` (till en fil), `npm run granser`, `npm run form`, `node verktyg/repo.ts`, och `node verktyg/prov.ts` för `modell`, `film`, `modell-kop`, `film-kop` och `leverantor` i `tjanster/dealerworker/prov` och för `grund/jobb/prov/kop-avstangd.test.ts`. Resten av mapparna kör CI.

## 5. Beroenden och `granser.json`

Inget ändras, inte heller i låsfilen eller Dockerfilen. Ingen ny fil läggs till i paketet.

## 6. Delarna

En del. Typen, klienten, jobbet och proven är en kedja, och typkontrollen faller tills alla är ändrade.

| Del | Skriver i |
|---|---|
| `misslyckat-kop` | Filerna i avsnitt 1 |

## Till ledaren

1. **`grund/jobb/LAS-MIG.md` ändras i den här committen,** fast leveransen ligger i dealerworkern. Villkor 8 är uppfyllt först när klienten svarar null. Därför flyttas numren 9 till 11 ett steg.
2. **`tjanster/dealerworker/LAS-MIG.md` ändras också av ett annat led.** Här rörs bara raderna om köpen under *Köpa hos en leverantör* och *Köpet av vyer och yta*.
3. **6.4-5** behöver en mening för steget `misslyckades-okant-belopp`: köpet misslyckades, och tjänsten sa inte vad det kostade.
4. **Ett oklart köp utan nummer** går fortfarande inte att reda ut med `hamta`. Det kräver dörrarna som planen för 6.7-F7 räknar upp, och de hör till 6.4-5.
