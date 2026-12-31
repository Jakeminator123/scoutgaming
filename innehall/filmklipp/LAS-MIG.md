# Filmklipp

Ett filmklipp är en bit film där dealern gör en sak, till exempel ger ett kort. Paketet har formatet, kontrollen och räkningen kring klippen. Allt går att köra i webbläsaren.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Filmklipp`, `Kortspar` och `Uppgiftsfil`. Fälten är desamma som i databasens `studio.film_clips` |
| `./kontroll` | `provaKlipp` och `provaUppgiftsfil` svarar med en lista med brister. En tom lista betyder godkänt. `overTaket` säger om filmen är större än en telefon måste klara |
| `./kortspar` | `kortsparUr` räknar kortets fyra hörn i varje ruta av filmen ur rörelsen den följer. `kortIRuta` läser dem |
| `./foljd` | `motas` säger om två klipp går att spela efter varandra. `iFoljd` ordnar klippen som en hand och räknar upp dem som blev utanför |
| `./paketet` | `klippUrPaketet` känner igen en film ur ägarens rörelsepaket på filens SHA-256. Drar med sig hela paketlistan, så hämta den först när en fil har valts |
| `./filmfil` | `lasFilmfil` läser storlek, antal rutor och takt ur en MP4, utan att läsa bilderna. Den nekas alltid med ett `Filmfel`, vars mening går att visa |

## Det här gäller

- **Ett klipp säger aldrig vilken valör kortet har**, vem personen är eller var filen ligger. Kontrollen nekar varje fält som inte står i formatet. Den ser inte om ett ord är ett namn.
- Rutorna räknas från 0. `bild` är filmens storlek utan masken: med mask är filen dubbelt så hög.
- **Klipp möts bara** i samma ankare och version, och i samma generation, kamera, bordsform och dealer. En film ur paketet har ingen dealer, och dess generation är paketets avtryck.
- **Följden** börjar i vilan när klippen går runt, och annars där den blir längst. Sedan kommer korten i givens ordning, platsernas spel, vändningen, dealerns fler kort och insamlingen. Ordningen som filerna valdes i spelar ingen roll.
- `bilderPerSekund` ska vara ett heltal i ett klipp, som i databasen. `lasFilmfil` svarar med filens riktiga takt, som kan ha decimaler.
- Paketets otolkade filmer ger null, eftersom listan inte vet vad de visar.

## Så räknas kortspåret

1. Två stödpunkter säger vilken filmruta som visar vilken ruta av rörelsen, och det går rakt emellan. Filmen och rörelsen får alltså ha olika takt. Utanför stödpunkterna finns inget kort.
2. Mellan två av rörelsens rutor läggs kortet rakt emellan. Hoppar det längre än 15 cm är det nästa kort ur skon, och de två blandas aldrig.
3. Hörnen är kortets undersida, i `kortHorn`:s ordning. Räkningen är densamma som `hornen` i `visning/scen3d/dockspelare.ts`, som den här mappen inte får läsa: ändras den ena ändras den andra. Här vet räkningen inte vilken plats kortet går till. Den läser i stället åt vilket håll kortet ligger när det är som lägst.
4. Kortet är i full storlek. Rörelsen säger inte att korten i hand 3 och 4 är mindre.

`lagring.ts` kommer med leverans 5a och står till dess i `vantar` i [granser.json](../../granser.json). Inga filmer ligger i Git: proven bygger sina egna i minnet.
