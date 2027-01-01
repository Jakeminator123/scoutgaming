# G4-koputfall: ett misslyckat köp utan känt belopp går att avsluta

**Slutsats:** en del, skattat 280 rader med prov, allt i `grund/jobb`. Typen `Koputfall` får ett misslyckat med `krediter: null`, och `avslutaKop` tar emot det. Ingen databasfil, inget beroende, ingen ändring i `granser.json`. Köpen är avstängda före och efter. Leveransen står inte i förplanen: ledaren har beställt den, ur villkor 8 under *Öppna spärren*.

## 1. Innehåll

| Fil | Gör | Rader |
|---|---|---:|
| `typer.ts` | `Koputfall` enligt avsnitt 3. Kommentaren på `Kop.debiterat`: null på ett misslyckat köp betyder okänt belopp, aldrig 0 | 10 |
| `red-ut.ts` | `avgor` godtar null bara för `misslyckat`. `avslutaKop` skriver det, och svarar lika när samma misslyckade avslut kommer igen | 30 |
| `prov/red-ut.test.ts` | Avsnitt 4 | 90 |
| `prov/red-ut-samtidigt.test.ts` (ny) | Avsnitt 4 | 130 |
| `LAS-MIG.md` | Reglerna nedan under *Köpen*. Villkor 8 skrivs om till det som återstår: klienten i dealerworkern. Numren står kvar | 20 |

**Villkorets påstående stämmer, läst i koden och schemat:**

- `purchases_succeeded_has_amount` kräver ett belopp bara av ett lyckat köp. `purchases_finished_at_when_done` kräver bara en sluttid. `dealerworker` får redan skriva kolumnerna.
- `ANVANT` i `kop.ts` räknar redan ett misslyckat köp med nummer men utan belopp. `erase_person` räknar det som kvar tills leverantörens bevis står på köpet.
- `kop.ts`, `skicka.ts`, `stada.ts` och `redUt` ändras därför inte.

**Avgöranden**

1. **Taket: högsta priset i 24 timmar från slutet, sedan inget.** Så räknar koden redan, och `kop.test.ts` har fallet. Ledarens text säger att köpet inte räknas alls efter avslutet, men ber också om en prövning mot räkningen som finns. Beloppet kan vara draget. Med 0 hade flera misslyckade köp i rad kunnat gå över dygnets tak utan att något stoppade dem. Felet i villkor 8 var att köpet räknades *utan slut*, och det försvinner.
2. **Null gäller bara `misslyckat`, och bara med leverantörens nummer.** Ett lyckat med null ger `felformad` och fältet `krediter`, och databasen nekar det också. Utan nummer blir det `felformad` och fältet `uppgift`, som i dag: annars hade raderingen trott att köpet aldrig skickades. Ett utelämnat belopp (`undefined`) är inte null och nekas.
3. **Samma misslyckade avslut två gånger ger samma svar.** Är köpet redan misslyckat, med nummer och exakt samma belopp (null är lika med null), svarar `avslutaKop` utan att skriva. Den första sluttiden står kvar, så dygnet börjar inte om. Det gäller båda slagen av `misslyckat`. Vem som får avsluta prövas först, som i dag.
4. **Ett annat utfall på ett avslutat köp ger `saknas`, som i dag.** Det gäller också ett lyckat en gång till: det sparas ihop med filernas rader, och de får inte sparas två gånger.
5. **Ägaren ser att beloppet är okänt** genom `lasKop`: läget `failed`, ett nummer i `uppgift` och `debiterat` null. `kopLage` räknar köpet i `anvant`. Skärmens mening kommer i 6.4-5.
6. **Raderingen av personen är oförändrad.** Köpet är avslutat, så beviset går att spara. Tills det finns väntar raderingen.

**Lämnas**

| Vad | Till |
|---|---|
| Klienten som svarar null, `modellkop.ts` som skickar det vidare och framsteget utan belopp | Nästa leverans i ledet, `tjanster/dealerworker` |
| Skärmen för köpen, och att fylla i ett belopp som blir känt efteråt | 6.4-5 |
| Att be leverantören radera och spara beviset | 6.8-2 |

## 2. Det ägaren kan se

Inget på skärmen. Från repots rot visar `node prov/databas/kor.ts grund/jobb` köpen mot den påhittade leverantören, också det som misslyckas utan belopp.

## 3. Dörrar

`exports` ändras inte, och inga nya namn släpps ut. I `@scout/grund-jobb/typer`, och därmed `@scout/grund-jobb`:

```ts
/** Så slutade köpet. krediter är null bara när leverantören säger misslyckat utan ett belopp som går att läsa. aldrig_skickat gäller bara ett köp utan nummer. */
export type Koputfall =
  | { readonly lage: 'lyckat'; readonly krediter: number }
  | { readonly lage: 'misslyckat'; readonly krediter: number | null }
  | { readonly lage: 'aldrig_skickat' };
```

`avslutaKop(tx, hamtat, { kopId, utfall, nu }): Promise<void>` har samma signatur. Den enda anroparen utanför mappen är `tjanster/dealerworker/jobb/modellkop.ts`. Den skickar ett tal, och formen är prövad mot den nya typen: den går igenom oförändrad.

## 4. Prov

Inget flyttas ur de gamla repona. **S** ska ses falla en gång, genom att skyddet tas bort för hand. Ingen port behövs.

| Fil | Fall |
|---|---|
| `red-ut.test.ts`, det första provet | En rad till: från klicket, genom den påhittade leverantören, till `misslyckat` med null. Ett nytt köp av samma mål nekas med `oklart_kop` före avslutet och går efter. Leverantören är anropad en gång |
| `red-ut.test.ts`, provet om nej | **S** Lyckat med null. **S** Misslyckat med null utan nummer. Misslyckat med `undefined`. Inget ändras |
| `red-ut.test.ts`, nytt: taket | `kopLage` före avslutet: högsta priset, också långt efter ett dygn. Efter avslutet: högsta priset i 24 timmar från slutet, sedan 0. Ett nytt köp går precis i taket men inte en kredit över. **S** Samma avslut en gång till med en senare tid flyttar inte sluttiden. Ett annat utfall ger `saknas` |
| `red-ut.test.ts`, nytt: raderingen | Personen raderas medan köpet är öppet, och beviset nekas av databasen. Efter avslutet med null säger `erase_person` att ett köp är kvar. Med beviset på köpet är inget köp kvar |
| `red-ut-samtidigt.test.ts` (ny, riktig PostgreSQL, två anslutningar) | **S** Samma avslut samtidigt: den andra väntar, båda får samma svar, och raden har den förstas tid. Ångras den första skriver den andra |
| samma | Misslyckat med null mot ett lyckat med belopp, åt båda hållen: den som sparar först vinner, den andra får `saknas` |
| samma | Anslutningen bryts före COMMIT: köpet är orört, spärrar målet och räknas, och avslutet går att göra om. Svaret på COMMIT försvinner: samma avslut igen ger samma svar och ingen ny ändring |
| samma | Ett klick på samma mål medan avslutet pågår: klicket väntar, går när avslutet sparas och får `oklart_kop` när det ångras |

`kop-avstangd.test.ts` är orört och grönt. Oförändrade ska också `kop.test.ts`, `skicka.test.ts` och `skicka-samtidigt.test.ts` vara.

**Körs:** `npm run typer`, `npm run lint` (till en fil), `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node prov/databas/kor.ts grund/jobb`, och `node verktyg/prov.ts` för `tjanster/dealerworker/prov/modell-kop.test.ts` och `film-kop.test.ts`, som läser dörren.

## 5. Beroenden och `granser.json`

Inget ändras, inte heller i låsfilen.

## 6. Delarna

En del. Kontraktet, koden och proven hör ihop, och en granskare läser allt på en gång.

| Del | Skriver i |
|---|---|
| `koputfall` | `grund/jobb/typer.ts`, `red-ut.ts`, `LAS-MIG.md`, `prov/red-ut.test.ts`, `prov/red-ut-samtidigt.test.ts` |

## Till ledaren

1. **Taket avviker från din text,** se avgörande 1. Vill du ändå att ett okänt belopp räknas som 0 är det en ändring i `ANVANT` och i ett befintligt fall i `kop.test.ts`. Jag avråder: då går taket att passera.
2. **Ingen databasfil behövs.**
3. **Villkor 8 under *Öppna spärren* står kvar, omskrivet.** Dörren finns, men klienten i dealerworkern kastar än, så ett sådant köp står öppet. Nästa leverans stryker villkoret när klienten svarar null. Alla elva nummer är oförändrade. Ändrat efter granskningen: planen strök det först för tidigt.
4. **Nästa leverans i ledet** behöver `krediter: number | null` för `misslyckat` i `Leverantor.hamta` (`leverantor/typer.ts`). `klient.ts` kastar i dag innan den läser om köpet misslyckades. Framstegets `tal` tar bara tal, så ett okänt belopp måste sägas med steget. Två rader i mappens `LAS-MIG.md` säger att ett oläsligt belopp alltid är ett fel och ändras då, och villkor 8 i `grund/jobb/LAS-MIG.md` stryks, tillsammans med meningen om klienten under *Köpen*.
