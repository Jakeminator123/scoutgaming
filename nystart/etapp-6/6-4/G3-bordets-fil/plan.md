# G3: bordets 3D-fil i startinnehållet

**Slutsats:** startinnehållet tar emot bordets 3D-fil med `--bord`, på den egna datorn och mot en databas som redan finns. Borden med filen blir nya rader, och de tre scenerna med dockan får en version till. Inget låst eller utlagt ändras. Ingen sida, ingen rutt och ingen databasfil.

Leveransen står inte i någon förplan. Ledaren har beställt den efter ett fynd i granskningen av 6.1-2.

## Innehåll

Allt ligger i `tjanster/dealerworker/`.

| Fil | Gör |
|---|---|
| `jobb/startinnehall/bordsfilen.ts` | Läser och prövar filen, skriver den i lagret och sparar de fyra borden med den |
| `jobb/startinnehall/bord.ts` | `bordMedFil`: id:t på ett bord med en viss fil |
| `jobb/startinnehall/dockscener.ts` | Version 2 av de tre scenerna, med bordets fil |
| `jobb/startinnehall.ts` | Valet `--bord`, i båda lägena |
| `prov/bordsfil.ts` | Provens egen lilla bordsfil |

## Avgöranden

| Fråga | Svar | Skäl |
|---|---|---|
| Vilket bord får filen? | Alla fyra, som nya rader. Id:t räknas ur bordet och filens id | `sparaBord` nekar en annan fil på samma id. 6.1-2 räknar id:t likadant, så studion och startinnehållet delar rader |
| Vad händer med scenerna som finns? | Version 1 står orörd. De tre scenerna med dockan får version 2, lika utom bordet | En låst version ändras aldrig. Ett nytt spel får den senaste godkända versionen |
| Om scenen redan har en annan version 2? | Den står kvar. Raden säger det, och resten läggs in | Studion kan ha lagt ut en egen version |
| Startbordet? | Får ingen ny version | Demokommandot lägger ut version 1, och `provaScen` nekar den när det finns en nyare. Numret står i `innehall/scener/startscen.ts` |
| Filmscenen? | Får ingen ny version än | `provaScen` nekar att lägga ut en film |
| En annan bordsfil senare? | Fyra nya bord. De tre scenerna byter inte fil av kommandot | Studions Lägg ut tar det senast sparade bordets fil |

Felen säger aldrig något ur filen. Vad som är fel i den säger `latt-bord.ts`.

## Prov

- Scener som redan är låsta får version 2 med filen, version 1 och borden utan fil är orörda, och en körning till ändrar inget.
- En egen version 2 från studion står kvar.
- En fil som saknas, är trasig, för stor eller har fel mått eller material stoppar allt innan något är skrivet.
- Mot ett lager som läses: filen saknas, är en annan, och finns. En borttagen fil kommer inte tillbaka.
