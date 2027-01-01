# G6-samtyckesbevis: dörren som känner igen beviset för en persons ja

**Slutsats:** en del, skattat 170 rader med prov utan den här planen. `innehall/personer/lagring` får `arSamtyckesbevis(tx, filId)`. Den läser bara och svarar ja eller nej. Ingen databasfil, inget beroende, ingen ändring i `granser.json` eller `package.json`. Dörren kopplas inte in någonstans: inkopplingen är det fjärde låset. Köpen är avstängda före och efter. Leveransen står inte i förplanen: den är villkor 6 under *Öppna spärren* i `grund/jobb`.

## 1. Innehåll

| Fil | Gör | Rader |
|---|---|---:|
| `innehall/personer/lagring.ts` | `arSamtyckesbevis` efter `lasFilensPersonlage`, se avsnitt 3. Filens huvud säger att både `studio` och `dealerworker` kör den | 22 |
| `innehall/personer/prov/samtyckesbevis.test.ts` (ny) | Avsnitt 4 | 125 |
| `innehall/personer/LAS-MIG.md` | En rad i tabellen över funktioner, och under *Samtycket* det som står i avgörande 2, 3, 6 och 7 | 14 |
| `grund/jobb/LAS-MIG.md` | Villkor 6: dörren finns, kvar är att ge den som `arBevis`. Meningen om det fjärde låset ovanför tabellen: ingen kod *ger* köpen en koppling eller `arBevis` | 6 |

**Databasen är entydig, läst i schemat och koden.** Beviset är filen i `studio.person_consents.document_asset_id`, och inget annat. Personens bilder har samma slag (`personer`) och samma märke men ingen sådan rad, också när de står i underlaget (`studio.person_inputs`) eller är valda som vy. `dealerworker` får redan läsa båda tabellerna.

**Avgöranden**

1. **Dörren läggs i `./lagring`, inte i en egen fil.** SQL i `innehall` får bara stå i `lagring.ts`, och dealerworkern läser redan den dörren. En egen fil som bara dealerworkern når kräver tre rader i `granser.json`, varav ett undantag från regeln om SQL, och en ändring i `verktyg/granser.test.ts`. Svaret är bara ja eller nej, så det ger inget till den som redan får läsa `./lagring`.
2. **Sant så länge raden och filen finns.** Det gäller också ett ja som är återkallat, ersatt av ett nytt, lämnat till ett utkast eller gäller `leverantor`, en fil som är begärd bort men inte borta, och en person som raderas. Filen bär fortfarande namn och underskrift eller röst. `LAMNADE` används därför inte: den frågar om ja:et gäller.
3. **Falskt när filen är raderad** (`deleted_at` är satt), fast raden om ja:et står kvar. Det öppnar ingen väg: `kravFiler` har då redan nekat filen genom `lasFil`, och raderingen av köpets person väntar på låset som `dealerbevis` håller.
4. **Slaget prövas inte.** Pekar ett ja på filen är den beviset. Ett filter på slag hade bara kunnat göra ett ja till ett nej.
5. **Ett fel blir aldrig falskt.** Ett id med fel form ger `felformad` med fältet `filId`, utan värdet. Ett fel ur databasen kastas utan värden, genom `fraga`. Ett svar utan rad kastar. Inget `?? false` och ingen `catch`.
6. **En läsande transaktion nekas** med `ogiltig_transaktion`, som i resten av mappen. Den är en ögonblicksbild och kan missa ett ja som just sparades, och då hade svaret blivit falskt.
7. **Dörren tar inga lås.** Den som frågar håller personens lås först, som `skickaTillLeverantor` redan gör genom `dealerbevis`. Falskt betyder bara att filen inte är ett bevis, aldrig att den får skickas.

**Lämnas**

| Vad | Till |
|---|---|
| Att ge dörren som `arBevis` bredvid kopplingen | 6.7-6, sist, efter hela listan under *Öppna spärren* och ägarens ja |
| Rutten som tar emot bevisfilen. I dag sparar studion varje ja utan fil | Den leverans som bygger vägen, se *Till ledaren* 2 |

`tjanster/dealerworker`, `ytor/`, `grund/databas`, grinden `PERSONFILER_OPPNA` och köpspärren rörs inte.

## 2. Det ägaren kan se

Inget på skärmen. Från repots rot visar `node verktyg/prov.ts innehall/personer/prov/samtyckesbevis.test.ts` vad dörren svarar för varje slags fil, med påhittade personer.

## 3. Dörrar

`exports` ändras inte. Ny i `@scout/innehall-personer/lagring`:

```ts
/**
 * Sant när filen är beviset för någons ja, vems det än är: också ett ja som är återkallat eller gäller ett utkast, och en fil som
 * är begärd bort men inte borta. Falskt för allt annat, också en raderad fil och en som inte finns. Kastar när det inte går att
 * svara, så att den som frågar nekar. Falskt betyder aldrig att filen får skickas. Håll personens lås först.
 */
export async function arSamtyckesbevis(tx: Tx, filId: string): Promise<boolean>;
```

Frågan är en enda sats med `EXISTS` över `studio.person_consents` och `studio.assets`, med `deleted_at IS NULL`. Signaturen är samma som typen `Bevisprov` i dealerworkern, så dörren går att ge som den är.

## 4. Prov

Inget flyttas ur de gamla repona. Alla fyra är nya, i en riktig PostgreSQL med mappens egen hjälpfil. **S** ska ses falla en gång, genom att skyddet tas bort för hand. Ingen port behövs. Hjälpfilen ändras inte.

| Fall | Prövar |
|---|---|
| Sant för varje bevis | Som `dealerworker` och som `studio`, samma svar: **S** ett ja som gäller, ett återkallat, ett till ett utkast, ett som ersatts av ett nytt, ett till `leverantor` med egen fil, grannens, och ett vars fil också ligger i underlaget. **S** En fil som är begärd bort. Id:t i versaler. En rad förbi koden som pekar på en docka |
| Falskt för allt annat | **S** Personens bild med samma slag och märke, före och efter `sparaUnderlag`. En fil av slaget `personer` när ja:et sparades utan fil. En docka, en publik fil, en film och ett okänt id |
| Raderingen av en person, steg för steg | Sant före trycket, sant medan personen raderas, **S** falskt när filen är borta fast raden står kvar. Grannens bevis är sant hela vägen |
| Ett fel blir aldrig falskt | **S** Rollerna `webb`, `spelserver` och `lasning` får databasens nej (`42501`). Ett id med fel form ger `felformad` utan värdet. **S** En läsande transaktion nekas. En stängd transaktion kastar. **S** Ett svar utan rad kastar |

- Det första fallet jämför `rader(admin)` före och efter frågorna: dörren ändrar inget.
- `tjanster/dealerworker/prov/leverantor.test.ts` och `grund/jobb/prov/kop-avstangd.test.ts` är orörda och gröna. De är beviset för att låsen står kvar.

**Körs:** `npm run typer`, `npm run lint` (till en fil), `npm run granser`, `npm run form`, `node verktyg/repo.ts`, och `node verktyg/prov.ts` med en fil i taget för `samtyckesbevis`, `samtycke` och `roller` i `innehall/personer/prov` och för de två låsproven ovan. Resten kör CI.

## 5. Beroenden och `granser.json`

Inget ändras, inte heller i låsfilen eller Dockerfilen. `innehall/personer` äger `person_consents` och får redan läsa `assets`.

## 6. Delarna

En del. Dörren är en funktion, och provet och texten beskriver den.

| Del | Skriver i |
|---|---|
| `dorren` | `innehall/personer/` och `grund/jobb/LAS-MIG.md` |

## Till ledaren

1. **Vid inkopplingen (6.7-6):** ge `arSamtyckesbevis` som `arBevis` i `Kopval`, och låt `tjanster/dealerworker/prov/modell-kop.test.ts` använda dörren i stället för sin egen fråga. Tre texter säger till dess att dörren inte finns: kommentaren vid `Bevisprov` i `leverantor/skicka.ts`, kommentaren vid `arBevis` i `modell-kop.test.ts` och stycket *Beviset för personens ja skickas aldrig* i dealerworkerns `LAS-MIG.md`. De ligger utanför leveransen och är orörda.
2. **Rutten för bevisfilen ska registrera filen och spara ja:et i samma transaktion.** Ligger filen i registret utan ja är den en vanlig fil av slaget `personer`, och dörren svarar falskt. Databasen kan inte skilja den från en bild. Regeln skrivs i `innehall/personer/LAS-MIG.md`.
3. **En kopia av beviset känns inte igen.** Laddar någon upp samma papper en gång till som en bild av personen får den ett eget id, och tvätten ger ett nytt avtryck. Då skyddar bara att en människa väljer vyerna.
4. **Vill du att bara dealerworkern når dörren** behövs en egen fil, `innehall/personer/samtyckesbevis.ts`, med en rad i `exports`, en var i `sql`, `dorrar` och `aldrig_i_webblasaren` i `granser.json`, och en rad i tabellen i `verktyg/granser.test.ts`.
