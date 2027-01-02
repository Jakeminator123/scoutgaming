# Sprites tjänst med lokala svar

**Slutsats:** Tjänsten tar emot bordsbilden, svarar på en fråga i samtalet och glömmer en spelare, för flera bord, dealers och bolag i samma process. Svaren är fasta repliker på svenska och engelska. Ingen AI-modell, inget köp och inget anrop ut. `/fraga` är oförändrad. Ingen form i kontraktet ändras, ingen rad i `granser.json`, inget nytt beroende. Leveransen står inte i förplanen: den är steg 2 av tio i införandet av dealerns samtal.

## 1. Filer i `tjanster/sprites`

| Fil | Vad |
|---|---|
| `kontrakt.ts` | Bara två kommentarer som sade att servern inte tar emot formerna än |
| `server.ts` | De fyra nya vägarna, bakom samma nyckel som `/fraga`. Varje svar prövas vid utgången |
| `chatt/samtalet.ts` (ny) | Bilden, frågan, glömskan och städningen: det som binder ihop delarna |
| `chatt/lokala-svar.ts`, `chatt/repliker.ts` (nya) | Valet av replik, och orden på två språk |
| `minne/borden.ts` (ny) | Den senaste bilden per bord, versionen och rundorna |
| `minne/spelarna.ts` (ny) | Spelarens minne på disken, 30 dagar |
| `minne/svaren.ts` (ny) | Det sparade svaret under frågans id, 10 minuter |
| `minne/glomskan.ts` (ny) | Spelarens revision, och vilka bilder som är äldre än glömskan |
| `minne/fil.ts` (ny) | Hel eller ingen skrivning, trasig fil åt sidan, loggen |
| `prov/` | `vagarna`, `samtalet`, `minnet` och `lokala-svar` är nya. `hjalp.ts` och `start.test.ts` får mer |
| `LAS-MIG.md` | Vägarna, minnet, miljön och det som är kvar per steg |

## 2. Dörrar

Paketets dörr `@scout/tjanster-sprites/kontrakt` är oförändrad. Över HTTP:

| Väg (`POST`, med nyckeln) | In | Ut |
|---|---|---|
| `/bordsbild` | `Bordsbild` | 200 `Klart`, 409 `Avslag` |
| `/samtal` | `Samtalsfraga` | 200 `Samtalssvar` eller `Tystnad`, 409 `Avslag` |
| `/glom/hos-dealer` | `GlomHosDealer` | 200 `Klart` |
| `/glom/spelaren` | `GlomSpelaren` | 200 `Klart` |

Sömmen där modellen kopplas in senare:

```ts
type Samtalsdealer = (underlag: Underlag, avbrott: AbortSignal) => Promise<Replik | Tystnad>;
```

## 3. Val

| Val | Skäl |
|---|---|
| `Underlag` har varken saldot eller något om en annan spelare | Då kan ett svar inte nämna det, och saldot hamnar aldrig på disken |
| Minnet skapas bara av en bild som är nyare än glömskan och än processens start | En ensam regel som också håller över en omstart, utan att spara vem som har glömts |
| Skrivningarna är synkrona | En glömska kan då aldrig hamna mitt i en skrivning |
| Händerna i minnet är runda och utfall, utan insats och netto | Svaren behöver inte beloppen |
| `gallerMs` är kort när orden gäller kortläget | Läget byts snart |
| «Glöm mig» i chatten glömmer ingenting, och repliken säger det | Bara spelservern kan börja om historiken |
| En spelare som inte sitter vid bordet får tystnaden `fel` | Kontraktet har ingen egen orsak |

## 4. Prov

**S** ska ses falla genom ett tillfälligt brott.

| Fil | Fall |
|---|---|
| `vagarna` | Giltigt anrop per väg, nyckeln, storleken, de tre avslagen, bara kontraktets fält ut, **S** loggen utan namn, text, saldo och kort, stängd anslutning avbryter |
| `samtalet` | **S** Samma id två gånger, efter omstart, med annan fråga. **S** Glömska mot ett svar på väg. **S** Ny bild avbryter inte. **S** Två bolag, två dealers, två bord. Fönstret. Rundan för en äldre version |
| `minnet` | Vad som ligger på disken, **S** aldrig saldot. **S** 30 dagar, läsning och städning. Trasig fil. **S** En bild äldre än glömskan. Glömskan när disken säger nej |
| `lokala-svar` | Varje ämne på båda språken ryms i kontraktet, med längsta namn och anteckning |

## 5. Lämnas

Spelserverns bordsbild och klient, chattrutan, driften, modellen, rösten och munnen: se Kvar per steg i `tjanster/sprites/LAS-MIG.md`.
