# Rörelser

En rörelse är en sak dealern gör, ruta för ruta: ge ett kort, lägga ut en marker, vila. Paketet har formatet, kontrollen och härledningen, som räknar fram nya rörelser ur inspelade. Allt är ren räkning och går att köra i webbläsaren.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Rorelse` och `Spar` |
| `./kontroll` | `provaRorelse` svarar med en lista med brister. En tom lista betyder godkänt |
| `./harled` | `flyttaKort` gör samma giv till ett annat kort, och `baklanges` gör marker in av marker ut |

`omvag.ts` söker vägen runt insatsringarna, och `hemvag.ts` hur fort flytten måste vara borta när handen går hem. Båda är interna och används bara av `harled.ts`.

## Det här gäller

- **Rörelsens id kommer alltid från den som anropar**, aldrig ur spåret eller ett filnamn. I källan kan de bära ett personnamn. Kontrollen nekar fält som inte står i formatet, men ser inte om ett ord är ett namn.
- Spår ligger aldrig i Git. Proven använder påhittade spår ur `prov/provspar.ts`.
- `Spar` har samma fält som figurmodellen i `innehall/rigg/figur` läser, så ett spår lämnas över som det är. Paketet läser inte riggen: ändras fälten där ändras de här också.
- Rutorna räknas från 0. `landning` är rutan där kortet eller markern ligger på bordet, och där ligger det helt stilla. Hur det räknas åt andra hållet står i `format.ts`.
- Var korten ligger och hur många klipp som finns står aldrig här. Målet kommer som argument, ur `@scout/innehall-bord/platser`.

## Så räknas ett flyttat kort

1. Flytten är målets plats minus kortets plats när källan landar. Den gäller också kort 1, som i källan ligger lite vid sidan av sin plats. Höjden över filten är källans.
2. Flytten tonas in från handbytet till landningen, och bort på vägen hem. Första rutan, handbytet och sista rutan är källans, så att klippen går att sätta ihop. Vänster hand, huvud och blick är också källans. Det är alltid höger hand som flyttas, så en källa där vänster hand lägger kortet (dealerns kort 2) nekas. Det syns på att den saknar handbyte fast kortet lämnar skon före landningen (`leavesShoe`).
3. Kortet ligger kvar på målet efter landningen: till slutet i en hel giv, och tills nästa kort tar över i ett överlapp.
4. Kommer kortet för nära en insatsring läggs den minsta omvägen som går fritt till. Den är som störst minst fyra rutor före landningen, så att handen hinner bromsa.
5. Går höger hand för nära skon eller vänster hand på vägen hem tonas flytten bort fortare, men aldrig på färre än åtta rutor. Gränsen är 3 cm mellan händernas ben och 2 cm till skon, eller källans eget avstånd när det är mindre. Bara vägen hem prövas så, och bara handen, inte underarmen.
6. Källans takt är orörd, och källan ändras aldrig.

Baklänges är rutorna i omvänd ordning, med ankarna och riktningen omvända. Bara en rörelse *ut* går att spela baklänges.

Går det inte kastar koden ett fel i klartext: källan är själv framräknad eller saknar landning, målet är vridet åt ett annat håll, ingen omväg räcker, handen går för nära skon eller vänster hand, eller så saknas handbytet i en hel giv. Hellre stopp än en hand som släpper fel.

En framräknad rörelse säger vad den är gjord ur i `gjordUr`. Tomt betyder inspelad.
