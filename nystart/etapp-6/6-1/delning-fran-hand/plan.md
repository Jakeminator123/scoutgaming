# Delning från en annan hand

**Slutsats:** En delning säger vilken hand kortet tas från. Saknas källhanden är det handen närmast före målet, så dagens lista, graf, schema och id:n är oförändrade. De andra källorna är egna vägar i grafen. De får ingen rad i standardschemat, och går inte att välja som film, förrän databasen har en kolumn för källhanden. Ingen databasfil, ingen skärm, inget nytt beroende.

## 1. Här antas en enda väg per plats och målhand i dag

| Var | Antagandet | Här |
|---|---|---|
| `paket/tolka.ts` | Bara `split-PxHy`. Den långa formen blir otolkad och försvinner ur grafen | Rättas |
| `paket/graf.ts`, `sammaMal` | Steget matchar plats och hand. Två källor blandas, och den med färst rutor vinner | Rättas |
| `ta-in.ts`, `maltext` och `stabil` | Två källor blir en väg i utskriften, och avtrycket avgör vilken som står först | Rättas |
| `rakna-fram.ts`, `delUr` och `arRadens` | Rörelsen får bara plats och hand | Rättas |
| `rorelsescheman/blackjack/standard-1.ts` | Första raden på vägen blir förval | Rättas: bara den vanliga får en rad |
| `rorelsescheman/kontroll.ts`, `vagen`, `uppgiftnyckel`, `passar`, och `rorelse-id.ts` | Nyckeln är plats och hand | Rörs inte: id:na räknas ur den |
| `rorelsescheman/lagring.ts` och tabellerna under | Kolumnerna och de unika nycklarna har bara plats och hand | Kräver en databasfil |
| `filmklipp/paketet.ts`, `klippUrPaketet` | En fil känns igen på sitt avtryck, men klippet säger bara plats och hand | Rättas: filmen räknas som otolkad |
| `filmklipp/foljdval.ts`, `valen` | En film med nivå går före en parkerad, sedan gäller den första på vägen. Är den vanliga parkerad vinner den andra | Rättas: den går inte att välja |
| `filmklipp/tagning.ts`, `foreslaSnitt` och `lageMotListan` | Ledet säger bara plats och hand | Rättas: ledet får ingen handling, och filmen ger ingen plats |
| `spel/blackjack/klient/moment.ts` | Momentet bär inte handen som delas, fast den är känd | Till ledaren |
| `visning/klippvaljare`, studions karta och `leden.ts` | Nyckeln är plats och hand | Till ledaren |
| `dockor/prova-docka.ts` | Söker aldrig en delning | Rörs inte |

## 2. Filer

| Fil | Vad |
|---|---|
| `innehall/rorelser/format.ts` | `Kallhand`, `Rorelse.franHand`, `Ruta.mjukOppning` |
| `innehall/rorelser/kontroll.ts` | Prövar `franHand` och `mjukOppning`. `provfack` nekas som förut |
| `innehall/rorelser/paket/format.ts` | `Mal.franHand`. `mjukOppning` sist i rutans tabell, så `SPARFORMAT` höjs inte |
| `innehall/rorelser/paket/delning.ts` (ny) | Regeln om källhanden, och de tre nekade fallen |
| `innehall/rorelser/paket/tolka.ts` | Båda formerna av id |
| `innehall/rorelser/paket/las.ts` och `kontroll.ts` | Manifestets `franHand` läses bara som kontroll mot id:t. Ett paket med en bruten delning nekas |
| `innehall/rorelser/paket/graf.ts` | Källhanden skiljer två vägar |
| `innehall/rorelser/ta-in.ts`, `rakna-fram.ts` | Se ovan |
| `innehall/rorelser/lagring.ts` | `sparaRorelse` och `laggEgenfil` nekar en rörelse med källhand tills databasen har en kolumn |
| `innehall/rorelsescheman/blackjack/standard-1.ts` | Se ovan |
| `innehall/filmklipp/klipprad.ts` (ny), `paketet.ts`, `foljdval.ts`, `tagning.ts` | Regeln på ett ställe, och de tre som läser listan genom den. Tillkom efter granskningen |
| `LAS-MIG.md` i de tre mapparna, `package.json` i `innehall/rorelser` | Dörren och reglerna |

## 3. Dörrar

```ts
// @scout/innehall-rorelser/format (ändrad)
type Kallhand = 1 | 2 | 3;
type Rorelse = { /* som förut */ readonly franHand?: Kallhand };
type Ruta = { /* som förut */ mjukOppning?: boolean };
// @scout/innehall-rorelser/paket/format (ändrad)
type Mal = { /* som förut */ readonly franHand?: Kallhand }; // bara när källan inte är handen närmast före
// @scout/innehall-rorelser/paket/delning (ny). Ren räkning, också för webbläsaren
kallhand(film: { handling?: string; mal?: Mal }): number | undefined;
arAlternativ(film: { handling?: string; mal?: Mal }): boolean;
delningsbrister<T extends { handling?: string; mal?: Mal }>(filmer: readonly T[]): { film: T; brist: string }[];
```

`grafUr`, `spela` och `kedja` har samma signaturer. Ett steg utan `mal.franHand` får bara den vanliga delningen.

## 4. Prov

**S** ska ses falla en gång.

- `tolka.test.ts`: **S** båda formerna, den korta formens källa, och en källhand som inte duger.
- `delning.test.ts` (ny): **S** de tre nekade fallen, och att tomt och uttalat närmast är samma väg.
- `graf.test.ts`: **S** två delningar till samma hand är två vägar, och den vanliga väljs utan `franHand`.
- `ta-in.test.ts`, `paketkontroll.test.ts`: nekat paket, två vägar i utskriften, den vanliga först.
- `dagens-lista.test.ts` i båda mapparna: **S** grafen, schemat och varje id räknade med koden före ändringen.
- `standard-1.test.ts`: **S** den vanliga är förval hur listan än är ordnad.
- `filmklipp/prov/delning.test.ts` (ny): **S** de tre ställena, med den vanliga med, parkerad och borta.
- `egna.test.ts`: **S** en delning från en annan hand sparas aldrig som den vanliga.
- `paketformat.test.ts`, `kontroll.test.ts`, `lagret.test.ts`: **S** `mjukOppning` genom läsning och lager, och `provfack` nekas.

## 5. Beroenden och `granser.json`

Inga ändringar.

## 6. Lämnas

Databasfilen för källhanden, momentet i `spel/blackjack/klient`, valet av en delning från en annan hand i studion, och intaget av nästa paket. Se kvittot.
