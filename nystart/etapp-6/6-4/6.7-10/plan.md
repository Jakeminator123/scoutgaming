# 6.7-10: dealrarna i biblioteket, med Ta ur listan och Radera dealern

**Slutsats:** sidan *Dina dealrar* (`/studio/bibliotek/dealrar`), två skrivande rutter och en liten läsande dörr till, ovanpå dörrarna i [6.7-10-dorrar](../6.7-10-dorrar/plan.md). Tre delar, omkring 1 500 rader med prov (skattat). Ingen databasfil, inget nytt beroende, ingen ändring i `granser.json`.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/dockor/format.ts`, `lagring.ts`, `LAS-MIG.md` | `Dealerrest` och `lasDealerrester`, sist i filerna | 50 | rutterna |
| `innehall/scener/lagring.ts`, `LAS-MIG.md` | `STANDARDDEALERN` släpps ut: id:t på den enda dealer som steg 5 lägger ut | 2 | rättningen |
| `tjanster/dealerworker/jobb/dealrarna.test.ts` | Ett fall till för den dörren, sist | 50 | rutterna |
| `ytor/studio/dealerrutter.ts` | Kontraktet för de två rutterna | 15 | rutterna |
| `ytor/studio/app/api/dealrar/indata.ts`, `[id]/lage/`, `[id]/radera/` (`route.ts` och `rutt.ts`) | Rutterna | 85 | rutterna |
| `ytor/studio/app/(studion)/bibliotek/dealrar/dealerunderlag.ts` | Det som sidan läser: dealrarna, spelen och det som raderas | 50 | rutterna |
| `ytor/studio/prov/rutter.test.ts` | Kroppen till `lage` | 12 | rutterna |
| `prov/klick/startat/studion/dealrarutterna.ts` (ny), `uppladdningen.test.ts` | Stegen mot databasen, och tre fall sist | 200 | rutterna |
| `ytor/studio/texter/dealrar.ts` | Orden i avsnitt 2 | 90 | sidan |
| `…/bibliotek/dealrar/page.tsx`, `dealerkort.ts` | Korten på servern. Läget, raden, bilden och hindret som ren kod | 200 | sidan |
| `…/bibliotek/dealrar/knapparna.tsx`, `dealertryck.ts` | Knapparna, rutorna och raden om vad som hände. Frågorna utan React | 250 | sidan |
| `…/bibliotek/dealrar/prov/sidan.test.ts`, `dealertryck.test.ts`, `ytor/studio/prov/rita.ts` | Se avsnitt 4. `oppnaSida` får en valfri `aktor` | 260 | sidan |
| `ytor/studio/LAS-MIG.md` | Sidan, rutterna och menyn | 35 | sidan |
| `ytor/studio/sidor.ts`, `proxy.ts`, `delar/meny.ts`, `delar/skal.tsx` | Raden för sidan, lagrets bilder och *Dina dealrar* i menyn | 20 | klickfallet |
| `ytor/studio/prov/sidor.test.ts`, `proxy.test.ts`, `meny.test.ts` | Tio sidor, och bilderna i säkerhetsregeln | 30 | klickfallet |
| `prov/klick/startat/sidan/start.test.ts` | `studions.length` 9 blir 10 | 1 | klickfallet |
| `prov/klick/startat/studion/biblioteket.ts` (ny), `gra-studion.test.ts`, `prov/klick/LAS-MIG.md` | Klickfallet sist i filen, raden om sidan, tiden och filen | 150 | klickfallet |

**Lämnas:** byta namn på en dealer, dealrarna på studions första sida, journalordet för *Ta tillbaka*, en mildare regel för gamla scener.

| Avgörande | Skäl |
|---|---|
| En egen mapp `dealrar` bredvid `scener`, inte `[slag]` | Så säger studions LAS-MIG, och `scener` är byggd så |
| **Avvikelse:** den nya läsdörren går in i samma PR som skärmen | En raderad dealer är aldrig med i `lasDealerposter`, så utan dörren finns inget förlopp att visa. Den är liten, läser bara och har en enda läsare |
| *Radera dealern* går alltid att trycka på. Hindret står i rutan, och där är knappen låst | Samma ruta för alla lägen, och den som bara har tangentbord får skälet uppläst |
| Ingen skriver dealerns namn för att radera | Till skillnad från en person har dealern inget spel, ingen låst scen och ingen verklig människa bakom sig när knappen är öppen. Få val |
| Rutan säger *alla filer*, inte hur många. Antalet kommer i raden efteråt, ur serverns svar | Ett tal som räknas vid läsningen kan vara fel vid trycket, för en delad fil ligger kvar |
| Förloppet är ett avsnitt, *Raderas*, utan dealerns namn och utan egna frågor till servern | Namnet är redan borta. Städningen går en gång per dygn, så sidan läses bara om. När filerna är borta försvinner raden |
| Spelens namn läses bara när kontot har `person.radera` | Det är andra bolags namn, samma regel som rutten `foljd` för en person |
| *Ta ur listan* frågar först bara när en låst scen har dealern, som *Lägg undan*, och alltid för Standarddealern | Annars påverkar trycket ingen, och det går att ta tillbaka. Utan Standarddealern går ingen ny scen att lägga ut |
| Bilden: privat genom `api/fil/[id]`, publik ur lagret. Säkerhetsregeln släpper fram lagrets bilder på sidan, men inte film eller 3D | `csp` kan det redan. Utan bild ritas `Dockbild` eller `Scenbild` |

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4840`, logga in med Scouts konto, välj *Utvecklare* och sedan *Dina dealrar* i menyn. Standarddealern är låst av Dealerbordets scen. *Provdealer på film* går att radera.

| Plats | Ord |
|---|---|
| Sidan | *Dina dealrar*. *Alla dealrar, den nyaste först.* Tom: *Inga dealrar* |
| Kortet | Namnet. *Docka* eller *Filmdealer*. *Finns i 2 scener och 1 spel.* eller *Används inte.* Läget: *Inte klar*, *Klar*, *Ur listan* |
| Ur listan | *Går inte att välja i nya spel. Spel som har den fortsätter.* Avsnittet *Ur listan* ligger under de andra |
| Knappar | *Ta ur listan*, *Ta tillbaka*, *Radera dealern* |
| Ta ur | *Ta NAMN ur listan?* *Den går inte att välja i nya spel. / Spel som har den fortsätter som förut. / Du kan ta tillbaka den när som helst.* Är det Standarddealern: *Det är den enda dealern som går att lägga ut. Ingen ny scen går att lägga ut förrän den är tillbaka.* |
| Radera | *Radera NAMN?* *Dealern, namnet och alla dess filer tas bort.* Per utkast: *Scenen X behöver en ny dealer.* *Det går inte att ångra.* Knappen *Radera för gott* |
| Låst | *Dealern går inte att radera, för den finns i utlagda scener.* Listorna *Spel* (namn och bolag) och *Scener*. *Ta den ur listan i stället.* |
| Med person | *Dealern hör till en person. Den raderas med Radera allt om personen, på steg 1.* |
| Raden efteråt | *NAMN är ur listan.* *NAMN är tillbaka.* *NAMN är raderad.* och vid filer *3 filer tas bort inom ett par dygn.* |
| Raderas | *Filerna tas bort av sig själva inom ett par dygn.* Per rad: *Raderad docka* eller *Raderad filmdealer*, *1 av 3 filer är borta.* |
| Fel | Används nu, ett arbete pågår, hör till en person: *…, och inget är raderat.* Oklart: *Vi vet inte om dealern raderades. Tryck en gång till. Det görs aldrig två gånger.* |

Skärmbilder i 1280 och 390 punkter: listan, en dealer ur listan, rutan med låst knapp och spelens namn, bekräftelsen.

## 3. Dörrar

```ts
// @scout/innehall-dockor/format
/** En raderad dealer utan person vars filer inte är borta än. `totalt` är filerna som är begärda bort, och `kvar` de som finns. */
export type Dealerrest = { readonly id: string; readonly slag: Dealerslag; readonly totalt: number; readonly kvar: number };
// @scout/innehall-dockor/lagring, rollen studio. Den senast begärda först. Filerna är de som `raderaDealer` räknar.
lasDealerrester(db: Las): Promise<readonly Dealerrest[]>;

// ytor/studio/dealerrutter.ts
export type Dealerlagesfraga = { urListan: boolean };                     // POST api/dealrar/[id]/lage, och svaret 200
export type Dealerraderingssvar = { raderad: true; filer: number };       // POST api/dealrar/[id]/radera med {}. Redan raderad: filer 0

// ytor/studio/app/(studion)/bibliotek/dealrar/dealerunderlag.ts
export type Dealerspel = { readonly id: string; readonly namn: string; readonly bolag: string };
export type Dealerunderlag = {
  readonly dealrar: readonly (Dealerpost & { readonly spel: readonly Dealerspel[]; readonly laggsUt: boolean })[]; // laggsUt: id:t är STANDARDDEALERN
  readonly raderas: readonly Dealerrest[]; readonly farRadera: boolean;
};
export function lasDealrarna(tx: Tx, aktor: AktorFor<'scout'>): Promise<Dealerunderlag>;

// ytor/studio/sidor.ts: raden får `bilder: boolean`, sant bara för '/bibliotek/dealrar'. Studiovag och Menylage får sitt ord till.
```

- **`lage`** (`innehall.skriva`): `sattDealerlage`, `lasOmAktor`, och `dealer.retired` i journalen bara när svaret är `sparat` och dealern togs ur.
- **`radera`** (`person.radera`): `raderaDealer`, `lasOmAktor`, och `dealer.removed` med `antal` bara vid `raderad`. `anvands` blir 409 med bara koden: sidan läses om och visar namnen. Ett id med fel form ger samma `saknas` som ett okänt.
- **Ett tappat svar** frågas om en gång efter en sekund. Kommer inget då heller säger rutan att det är oklart, kortet står kvar, och *Avbryt* läser om sidan.

## 4. Prov

**Flyttas:** inga (0 fall). De gamla repona har ingen sådan skärm.

**Nya:**
- **Mot databasen, tre fall i `uppladdningen.test.ts`:** (1) utloggad, spelare, bolag A, bolag B och en chef får samma nej av båda rutterna för en dealer som finns och en som inte finns, och inget ändras. (2) *Ta ur* och *Ta tillbaka*, två tryck och två flikar: ett läge, en rad i journalen, och spelen som har dealern är orörda. (3) Radera: en dealer i ett spel hos bolag A ger `anvands` utan namn i svaret, och underlaget bär spelets namn. Två samtidiga tryck och ett till ger samma ja, en rad i journalen och filerna begärda en gång. Namnet står aldrig i ett svar, loggen eller journalen.
- **Dörren, ett fall i `dealrarna.test.ts`:** kvar och totalt före, under och efter städningen, en inlämnad fil som aldrig blev en version, en dealer utan filer, och en persons dealer är aldrig med.
- **Utan webbläsare, `sidan.test.ts`:** i listan, ur listan, låst av spel, med person, raderas och raderad (inte på sidan). Utan `person.radera` finns varken knappen eller spelens namn i sidan. Dealerns id och `version` står aldrig i texten.
- **`dealertryck.test.ts`:** bara serverns eget ja räknas, ett tappat svar frågas om, och varje kod har sin mening.
- **Ett klickfall, sist i `gra-studion.test.ts`,** på det som fallen före lämnar: rutan är låst med spelets och scenens namn. *Provdealer med klipp* tas ur listan, tas tillbaka och raderas med bara tangentbordet och dubbelt Enter. Fokus går till *Avbryt*, tillbaka till knappen och sist till raden. *Raderas* visar filerna, också efter en omladdning. En andra flik med det gamla kortet får samma läge. 390 och 320 punkter utan rullning i sidled.

**Budgeten:** `klick-studion-2` är i dag 187,5 sekunder av 200, och `klick-studion-1` 187,4. Fallet får ta högst 10, alltså 197,5. Hinner ett annat led före och summan går över flyttar ledaren fallet till det andra jobbet, eller stryker den andra fliken. Taket höjs inte.

## 5. Beroenden och gränser

Inget nytt beroende och ingen ny rad i `granser.json`: studion läser redan `grund/publicering` och `innehall/dockor`, och `innehall/dockor` läser redan filerna och jobben. Delade filer som får små ändringar: `sidor.ts`, `proxy.ts`, `delar/meny.ts`, `delar/skal.tsx`, `start.test.ts` och `prov/klick/LAS-MIG.md`.

**Till ledaren:**
1. **Journalen saknar ett ord för *Ta tillbaka*.** Ordagrant: `'dealer.restored'` i `Handling` i `grund/bolag/typer.ts`, `'dealer.restored': scouts()` i `grund/bolag/journal.ts`, raden i dess prov, och *En dealer togs i bruk igen* i `ytor/webb/texter/chef/journal.ts`. Tills dess skrivs bara *Ta ur listan*.
2. Klickfallet räknas om mot de andra leden vid intaget, och raden rättas efter första körningen i CI.
3. Förloppet rör sig bara när städningen i dealerworkern går i molnet. Den väntar minst ett dygn efter begäran.
4. Meningen om den enda dealern gäller Standarddealern, för steg 5 lägger bara ut den. Den leverans som låter steg 5 lägga ut fler dockor ändrar också `laggsUt` i `dealerunderlag.ts`.
5. Punkt 5 och 8 i dörrarnas plan (öppna köp, och låsningen av en raderad dealer) gäller fortfarande.

## 6. Delar

| Del | Börjar med | Väntar på |
|---|---|---|
| `rutterna` | Typerna i avsnitt 3, i `format.ts`, `dealerrutter.ts` och `dealerunderlag.ts` | Inget |
| `sidan` | `texter/dealrar.ts`, med orden i avsnitt 2 | Typerna från `rutterna` |
| `klickfallet` | `sidor.ts`, `proxy.ts`, menyn och deras prov | Orden från `sidan`. Kör klickfallet och tar skärmbilderna när de andra är klara |

Ingen fil skrivs av två delar. `rutterna` är det som rör behörighet och radering, omkring 460 rader, och granskas för sig.

## 7. Efter att `main` slogs in

Planen ovan är skriven före det här. Det som gäller nu:

- **`STANDARDDEALERN`** fanns redan i `@scout/innehall-scener/rader`. Sidan läser den därifrån, och `innehall/scener/lagring.ts` är oförändrad.
- **`bilder` i `sidor.ts`** finns redan, för scenernas bilder. Sidan har den för sin dealerbild, och `proxy.ts` är oförändrad.
- **Klickfallet** ligger sist i `gra-studion.test.ts`, i `klick-studion-2`. Det kräver spelet hos Scout som fallet före öppnar, och inget av de andra jobben har ett. `klick-studion-1` har mest luft men hade fått lägga in startinnehållet och lägga ut en scen till. Filmdealern lägger fallet in själv, med `laggInDealern` ur `film-hand.ts`.
- **Budgeten:** `klick-studion-2` blir 159,3 sekunder av 200.
