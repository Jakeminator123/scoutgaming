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
| `./tagning` | Formatet för en version av snitten i en tagning. `provaSnitt` prövar den, `foreslaSnitt` räknar fram det första förslaget, `rorelserutaVid` läser knutarna och `lageMotListan` säger om ett led fortfarande passar i en rörelselista |
| `./frilagg` | `skapaGronmatning` mäter det rena gröna över en tagning, en ruta i taget. `skapaFrilaggning` gör en ruta mot grönt till bilden på svart med masken under, och säger om spärren mot hål slog till |
| `./matning` | `hoppMellan` säger hur mycket två rutor skiljer sig, med det gröna för sig. `upprepadeRutor` räknar upp rutorna i ett klipp som står stilla fast källan rör sig |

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

## Så delas en tagning

En tagning är en lång film där dealern gör flera saker i följd. En version av snitten är en lista med led.

- **Ett led** är rutorna där dealern gör en sak, med samma fält som klippet det blir. Det pekar på rörelsen med filmens SHA-256. Två led får dela skarvrutan, och då har de samma ankare och version där. Finns det rutor emellan står dealern stilla, och de hör inte till något klipp.
- **En knut** säger vilken ruta av tagningen som visar vilken ruta av rörelsen: i ledets ändar, och där kortet landar. Det går rakt emellan.
- **Taken** är 150 led och 8 knutar per led. Texterna får inte ha citattecken, omvänt snedstreck eller osynliga tecken. Så ryms den största listan i databasens 200 000 tecken.

Förslaget räknas ur längderna, aldrig ur bildtakten:

1. Filmerna i följden läggs efter varandra med en gemensam ruta i varje möte, och sträcks jämnt över tagningens rutor. Avrundningen görs från följdens början, så felet växer inte.
2. En film med handling blir ett led. En film utan handling delas vid sina skarvar, och varje bit får handling, mål och rörelse av filmen som visar just de bilderna. Är de flera går en med nivå före en parkerad.
3. Finns ingen sådan film är handlingen null. Ledet blir då inget klipp.

Läget mot listan är det första som stämmer: `utan-plats`, `annat-ankare`, `aldre-rorelse`, `passar`. En film utan nivå ger ingen plats. En egen rörelse som inte är en rad i listan ger `aldre-rorelse`.

## Så räknas friläggningen

Rutorna är `rgb24`. Måtten i punkter gäller en bild som är 1280 punkter bred och följer bildens bredd.

1. **Det rena gröna** är varje fälts ljusaste gröna färg under hela tagningen. Ett fält som alltid är täckt, är mycket svagare än de andra, har en annan ton än skärmen eller ligger i en skugga som aldrig flyttar sig får färgen av fälten intill. Skärmens ton är den som det finns mest grönt i, så ett grönt plagg som täcker samma fält hela tagningen blir inte bakgrund. Når det mörka ända ut i bildens kant, som ett bord framför en ljusare vägg, är det skärmens eget ljus och står kvar.
2. **Rutans ljus** räknas bort, både i mätningen och i friläggningen. Kameran kan alltså bli ljusare eller mörkare under tagningen utan att bakgrunden får en slöja.
3. **Bakgrund** är det som är minst hälften så grönt som det rena gröna och har lika lite rött, och mörkare grönt som hänger ihop med det.
4. **Kanten** räknas där färgen ligger mellan det gröna intill och dealerns färg intill. Sex punkter in är täckningen alltid hel och färgen orörd.
5. **Skuggan** är svart med delvis täckning, högst 0,6.
6. **Spärren mot hål** svarar med `hal` när ett grönt stycke inne i dealern är större än 30 punkter, när grönt i en annan ton än skärmens är bredare än ungefär 13 punkter, eller när mörkgrönt som når skärmen är bredare än en kontaktskugga. Det gröna står då kvar i bilden, och klippet ska inte bli färdigt.

**Kända gränser**

- Ett plagg i skärmens egen ton blir genomskinligt utan att spärren slår till. Samma ton betyder att rött och blått mot grönt skiljer sig högst 0,12 från det rena gröna, och att plagget är minst hälften så grönt. Det gäller också ett smalare plagg än 13 punkter i en annan ton. Det syns när klippet granskas.
- Är skärmen själv i två toner, som ett bord i ett annat grönt tyg än väggen, slår spärren till på den ena. Samma ton är högst 0,12, som ovan.
- Spärren kan slå till i onödan: vid en bred och mycket djup skugga, och vid en arm som är suddig av fart över mer än omkring 22 punkter i vitt eller 42 i hudfärg (mätt på ritade rutor).
- En skugga som ligger still hela tagningen och är svagare än omkring en femtedel, eller når bildens kant, syns bara i sin kant eller inte alls.
- Är skärmen i skugga i mer än fyra femtedelar av det som syns räknas skuggan som rutans ljus.

**Masken** visas av `medMask` i `visning/scen3d/filmyta.ts`, som den här mappen inte får läsa: vitt syns, svart är genomskinligt, och färgen är redan gånger täckningen. Ytan läser masken genom en kurva, så `frilagg.ts` skriver den genom samma kurva baklänges. Ändras kurvan i den ena ändras den i den andra och i `prov/frilagg.test.ts`.

`gront.ts` säger när en punkt är grön. `frilagg.ts` och `matning.ts` delar den, och den är ingen dörr.

`falt.ts` har reglerna som `kontroll.ts` och `tagning.ts` delar, och är ingen dörr.

`lagring.ts` kommer med leverans 5a och står till dess i `vantar` i [granser.json](../../granser.json). Inga filmer ligger i Git: proven bygger sina egna i minnet.
