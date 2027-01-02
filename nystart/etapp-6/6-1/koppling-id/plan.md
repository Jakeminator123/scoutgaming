# Kopplingen på rörelsens id

**Slutsats:** En rörelse ur paketet hittar sin rad i listan på sitt eget id, inte på väg, ankarversioner och rutor. Id:t räknas ur vägen och filmerna, så en rörelse vars film är utbytt får aldrig den nya filmens rad. Id:na är desamma som förut. Ingen databasfil, ingen skärm, inget nytt beroende. Steg 5 i [införandets plan](../../../inforandet/PLAN.md).

**Räknat innan bygget,** listan före och efter intaget ur games: 783 gamla rader mot 811 nya. 571 gamla har samma nyckel som en ny rad, och ingen av dem har samma film. Inget id är gemensamt.

## 1. Innehåll

| Fil | Vad |
|---|---|
| `innehall/rorelsescheman/rorelse-id.ts` (ny) | `rorelseId`: samma räkning som `fastId('rorelse', …)` i `innehall/scener/rader.ts`, som mappen inte får läsa |
| `innehall/rorelsescheman/blackjack/standard-1.ts` | `listansRad(id)`. Uppslaget byggs en gång ur `STANDARD_1`. Nyckeln på väg, versioner och rutor tas bort |
| `innehall/rorelsescheman/lagring.ts` | `dagens` och `lasListansRorelser` slår upp på rörelsens id |
| `tjanster/dealerworker/jobb/provets-rorelser.ts` | Släpper vidare `rorelseId` i stället för att räkna själv. De två som skriver rörelser läser den redan därifrån |
| `ytor/studio/app/(studion)/3-rorelser/underlag.ts` | `somKarta` slår upp på klippets id |
| `package.json` och `LAS-MIG.md` i `innehall/rorelsescheman`, en rad i dealerworkerns `LAS-MIG.md` | Dörren och reglerna |

## 2. Dörrar

```ts
// @scout/innehall-rorelsescheman/rorelse-id (ny). node:crypto, så den når aldrig webbläsaren
rorelseId(rad: Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till' | 'kedja'>): string;
// @scout/innehall-rorelsescheman/blackjack/standard-1 (ändrad: tog förut uppgiften, ankarna och rutorna)
listansRad(id: string): Schemarad | null;
```

`lasListansRorelser`, `lasDealernsRorelser` och `sparaKlippval` har samma signaturer som förut.

## 3. Prov

**S** ska ses falla en gång.

| Prov | Fall |
|---|---|
| `innehall/rorelsescheman/prov/rorelse-id.test.ts` (ny) | **S** Två fasta id:n, räknade med den gamla koden. En annan film, väg eller ordning ger ett annat id. Versioner, rutor och val ändrar det inte |
| `innehall/scener/prov/rorelse-id.test.ts` (ny) | **S** Varje rad i `STANDARD_1`: samma id som `fastId` ger, och inget id två gånger |
| `innehall/rorelsescheman/prov/standard-1.test.ts` | Varje rad hittas på sitt id. En rad med samma väg, versioner och rutor men en annan film gör det inte |
| `innehall/rorelsescheman/prov/listans-rorelser.test.ts` | **S** Rörelsen med den utbytta filmen får raden `null`, den med listans id får sin |
| `innehall/rorelsescheman/prov/klippval-lagring.test.ts` | **S** Den går inte att välja, och kartan säger samma sak |
| `tjanster/dealerworker/jobb/baka-rorelser.test.ts` | **S** Den bakas aldrig med den nya filmens spår |
| `ytor/studio/…/3-rorelser/prov/underlag.test.ts` | **S** Den står på kartan som en rörelse listan inte har: egen plats, ingen fil |

**Påhittade id:n i proven.** Proven som lade in paketets rörelser med egna id:n får listans id. Det gäller hjälpfilerna i `innehall/rorelsescheman` och `innehall/scener`, `aterstall.test.ts` och `ta-bort-klipp.test.ts` bredvid, tre prov i dealerworkern, `prov/klick/startat/studion/provlistan.ts` och `klippvalen.test.ts`, och en rad i `ytor/studio/…/4-gra-studio/prov/dockan.test.ts`.

## 4. Beroenden och `granser.json`

Inga ändringar.

## 5. Lämnas

| Vad | Var |
|---|---|
| Valen följer med till raden på samma väg i en ny lista | 6.2-5, med ett eget namn |
| Samma film i en ny lista: samma id men en ny listfil, och en ny snittruta ändrar inte id:t | Före intaget av `scoutgaming-2`. Se kvittot |
