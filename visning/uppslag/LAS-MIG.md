# Uppslag

Det som sidorna är byggda av. Ett **uppslag** är en skärm: texten till vänster och en plats i 3D-rummet till höger, och på en telefon platsen överst och texten under. Webben, studion och spelbordet använder samma delar, så texten står på samma ställe på varje sida och kameran flyger bakom den.

| Del | Gör |
|---|---|
| `Rummet` | Duken och slöjorna. Ligger en gång i appens layout, och överlever därför sidbytena |
| `Uppslag` | En skärm med rubrik, ingress och innehåll, och en plats i rummet (`vy`, `bord`, `dealer`) |
| `Vy`, `Fonster` | Platsen och rutan för motivet var för sig, för den som inte vill ha uppslagets uppställning |
| `Vidpunkt` | Ett märke som sitter fast vid en punkt i rummet, till exempel en summa bredvid korten |
| `Sidbyte` | Innehållet glider när sidan byts. Länken säger åt vilket håll med `transitionTypes={['framat']}` eller `['bakat']` |
| `ENSKARM` | För en sida med ett enda uppslag: det fyller skärmen och lämnar plats åt sidfoten |
| `useSalongen`, `useRumslage` | Rummet när det syns, och hur långt det har kommit |
| `Bordsbild` | Ett ritat bord, som visas när webbläsaren inte kan visa rummet |

```tsx
<Sidbyte>
  <Uppslag {...ENSKARM} vy="ansikte" bord="grafit" dealer="grafit" rubrik="Logga in" ingress="…" lag>
    <Formular />
  </Uppslag>
</Sidbyte>
```

## Regler

1. **Sidan fungerar utan rummet.** Det hämtas efter att sidan visas, och saknas i en webbläsare utan 3D. `useSalongen` ger då `null`. Allt som går att läsa och trycka på är vanlig HTML.
2. **Rummet bestämmer inget.** Det visar det som sidan redan vet.
3. `varden.ts` håller i rummet utanför React: den hämtar 3D-koden när en sida ber om en plats, ritar bara när någon plats syns, och låter kameran följa rullningen. Det finns ett enda rum.
4. `Sidbyte` ligger ytterst i sidan, bredvid huvudet och aldrig inuti ett eget element. Annars glider sidan ut men inte in.
5. En plats som inte säger `bord`, `dealer` eller `tryck` behåller det som var på förra.
   Vet sidan vilka dealrar som kommer härnäst säger den det i `snart`. De byggs när kameran har kommit fram, så att bytet går fort.
6. På en dator som ritar 3D på processorn, och för den som har bett om mindre rörelse, visas stillbilder: rummet ritas bara när något har ändrats. En dator som ritar på processorn har rummet bara där det `spelas`, som på startsidan. På alla andra sidor visar den ett ritat bord, och ett rum som redan finns rivs: varje bild kostar så mycket att sidbytena annars avbryts. Av samma skäl byter den sida direkt, utan att innehållet glider.
7. Rummet byggs först när sidbytet har glidit klart, och bygget väntar om ett nytt byte börjar, se [`andrum.ts`](../salong/rum/andrum.ts). Bygget låser sidan korta stunder, och på en långsam dator avbryter webbläsaren annars bytet.

`rullning.ts` räknar ut var mellan två platser man har rullat, och `uppstallning.ts` rubrikens storlek. `brutet-byte.ts` känner igen ett sidbyte som webbläsaren bröt för att fönstret ändrade storlek: då uteblir bara rörelsen. Alla tre har prov.
