# Klippväljaren

Vilket klipp dealern spelar för varje moment, och vad som händer när klippet saknas. Ren kod: varken three, tid eller egen slump. Samma svar för docka och film.

Mappen är ett eget paket, så att spelbordets klient kan välja klipp utan att läsa scenen. Annars hade varje ändring i `visning/scen3d` kört databasproven i CI.

| Fil | Ger |
|---|---|
| `valjare.ts` | `valjKlipp`, och typerna `Klipprad`, `Valt` och `Slump` |
| `trappa.ts` | `trappsteg`, `kastbana` och `KAST_MS` |
| `typer.ts` | Korten på bordet: `Bordskort`, `Bordsbild`, `Lostkort` och `Kortmotiv`. Scenen ritar dem |

Allt läses ur `@scout/visning-klippvaljare`.

## Klippvalet

`valjKlipp(moment, rader, slump, vikt)` ger ett svar per klipp, i ordning, och varje moment hamnar i precis ett. Den som anropar har momenten, lägger tidslinjen och gör ett led av varje svar.

- **En rad täcker flera moment** i följd när den börjar och slutar i deras ankare. Två klipp i följd möts i namn och version.
- **Ett moment och en rad hör ihop** när handlingen och hela målet är lika. Tar en delning kortet från en annan hand än den närmast före står den handen i `franHand`, sist i nyckeln. Den vanliga delningens klipp spelas då aldrig: det hade tagit kortet ur fel hand.
- **Överlapp** väljs bara när det här och nästa kort båda har film för det, annars en hel giv, sedan kedjan dra, ge och hem. Går handen hem till skon fast nästa kort har överlapp dras det för sig, och draget står då på `hand-hem`.
- **Varianterna** dras med vikt bland förval, *Ofta*, *Ibland* och *Sällan*. En bortvald spelas aldrig, och samma variant kommer aldrig två gånger i rad. Slumpen skickas alltid in och får momentets nummer. Räkna den aldrig ur klockan eller ur vilka filer som är hämtade: då ser två skärmar olika klipp.
- **`vikt`** är gånger radens egen vikt. 1 är som förut och 0 är aldrig.
- **Trappan:** `trappsteg` svarar klipp, variant, kast eller direkt. Kastet väljs bara när kortet hinner fram.
- **`kastbana(id, andel)`** är kortets hörn på vägen från skon till platsen. Scenen ritar dem, och kastet tar `KAST_MS`.
