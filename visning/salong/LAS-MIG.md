# Salongen

3D-rummet bakom sidorna: ett spelbord, en dealer, kort, marker och ett roulettehjul, ritade med three.js. Det finns **ett enda rum**. Sidorna är platser i det, och kameran flyger mellan dem när man rullar eller byter sida.

Rummet vet inga spelregler, inga saldon och ingen React. Den som spelar säger vilket kort som ska ligga var. Det går därför lika bra att spela upp en övningshand härifrån som en riktig hand ur servern.

| Mapp | Innehåll |
|---|---|
| `typer.ts` | Kontraktet: vad varje del kan göra. Ändra det först, delarna sedan |
| `index.ts` | `skapaSalong`, som sätter ihop delarna |
| `rum/` | Ritaren, ljuset, ridån, golvet, rörelserna, takten och pauserna i bygget |
| `kamera/` | `vyer.ts` är platserna som kameran kan stå på. `rigg.ts` passar in motivet i sidans ruta och flyger mellan två platser |
| `bord/` | Bordet, filten och trycket, korten, markerna, skon och slasken |
| `hjul/` | Roulettehjulet, kulan och duken |
| `dealer/` | Platshållarna: `elfenben/` och `grafit/`, var sin figur. `vaxel.ts` byter mellan dem och `sken.ts` är hologrammet |
| `giv/` | Koreografin: handen tar ett kort ur skon, för det över filten och lägger det. `platser.ts` är var korten ligger i varje spel |
| `film/` | Startsidans film, från ett foto till ett dukat bord |

Dörrarna `./vyer`, `./platser`, `./filmdelar` och `./typer` drar inte in three. En sida som bara ska räkna ut något läser dem. Dörren `.` hämtas alltid med `import()`, aldrig i sidans första kod.

## Dealern är en platshållare

Dealrarna är gjorda i kod, liknar ingen och heter inget. De används där det inte finns någon godkänd docka. En docka är en fil i lagret och ritas av [scenen](../scen3d/LAS-MIG.md). Inga dockor, bilder eller andra filer ligger här.

- `elfenben` är en skyltdocka i porslin med vit skjorta, mörk väst och slutna ögon.
- `grafit` är en mörk figur i ljus kavaj.

Rummet har bara en dealer åt gången. Den som styr händerna och blicken märker inte vilken figur det är. Byter sidan dealer går den förra genom ett hologram tills den nya är byggd. `forbered` bygger en i förväg, så att bytet går fort.

En dealer till: lägg figuren i en egen mapp, låt den göra det som `Dealer` i `typer.ts` kräver, och skriv in den i `FIGURERNA` i `dealer/index.ts` och i `dealer/stilar.ts`.

## Så rör sig allt

- `tick(dt)` för allt framåt, och `rita()` ritar. Den som äger duken bestämmer takten. Inget i rummet har en egen klocka, så samma steg ger alltid samma bild.
- Ett löfte är klart när rörelsen är framme. En ny rörelse för samma sak tar över, och det förra löftet är då klart genast.
- `giv.avbryt()` tömmer bordet och nekar det som pågår med `Avbruten`. Skriv `.catch(tyst)` där det är väntat.
- Allt som tar grafikminne lämnas tillbaka i `slapp()`.

## Ett spel till på bordet

1. Rita trycket i `bord/tryck.ts` och lägg namnet i `Trycksort`.
2. Lägg kortens och insatsernas platser i `giv/platser.ts`.
3. Lägg en vy i `kamera/vyer.ts` om ingen passar. `bredd`, `upp` och `ned` är motivet i meter, och kameran räknar resten.

Måtten är desamma som i [`innehall/bord`](../../innehall/bord/LAS-MIG.md): samma plats heter samma sak här och i scenen med dockan.

## Långsam grafik

`skapaTakt` mäter hur lång tid en bild tar. Räcker det inte sänks tätheten steg för steg, och till sist blir rummet stillbilder som ritas om när något ändras. `vaken` är sant så länge något är på väg, så att ett kort aldrig stannar i luften. En webbläsare som ritar på processorn får stillbilder direkt. Den som har bett om mindre rörelse får klipp i stället för flygningar.

## Proven

`node --test visning/salong/prov/*.test.ts` från roten. De prövar takten, given, bytet av dealer, nätet i filmen och hjulets uträkning. Hur det ser ut prövar du på startsidan.
