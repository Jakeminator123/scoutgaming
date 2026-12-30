# Filerna

Lagret för dockor, bilder, film och andra filer, registret över dem och tillstånden att ladda upp. En fil finns i lagret, och raden om den i `studio.assets`.

## Dörrarna

| Dörr | Släpper ut | För |
|---|---|---|
| `@scout/grund-filer` | `skapaPrivatLager`, `skapaPubliktLager`, `aterprova`, `registreraFil`, `lasFil`, uppladdningens steg, `sistaTillstand`, `FilFel`, typerna och allt i `./format` | Servern |
| `@scout/grund-filer/format` | `SLAG`, `FILTYPER`, `STORSTA_FIL`, `filsokvag`, `lasFilsokvag`, `provaFilpost`, `sammaFiltyp`, `publikAdress`. Ren kod | Alla, också webbläsaren |
| `@scout/grund-filer/lokal` | `skapaLokalKlient`, en filklient som lagrar i en mapp på den egna datorn. Kastar i `production` | Lokal körning och prov |
| `@scout/grund-filer/bildform` | `lasBildform` och `STORSTA_SIDA`: en stillbilds slag och mått, lästa ur innehållet. Ren kod | Alla, också webbläsaren |
| `@scout/grund-filer/pekare` | `lasFilerForPekare`: låser filernas rader innan en ny rad pekar på dem | `lagring.ts` i `innehall/*`, bara på servern |

## En bakgrund hör aldrig till ett bolag

- En bakgrund är en fil och en rad. Samma bild kan ligga i hur många scener som helst utan att kopieras.
- Bakgrunden väljs på ett ställe: i scenen.
- Det enda som kopplar något här till ett bolag är att scenen tilldelas bolaget. Det gör `grund/publicering`.

## Sökvägen

`<slag>/<id>/<sha256>.<filslut>`, där `id` är filens id i registret. Inget annat ryms i den, så varken bolag, person eller dealer syns. Slaget `rigg` ligger i repot och har ingen sökväg här.

En ny filtyp är en rad i `FILTYPER`. SVG läggs aldrig till, eftersom den kan bära skript.

## Ladda upp

Fem steg, med korta transaktioner. Filen läses mellan dem, eftersom det kan ta minuter.

```ts
// 1. Raden sparas innan leverantören ger en nyckel.
const rad = await transaktion(pool, (tx) => bestallTillstand(tx, { slag, personId, sha256, bytes, contentType, skapadAv, nu }));
// 2. Efter commit. Svaret går till webbläsaren, som laddar upp filen.
const tillstand = await hamtaNyckel(utfardare, rad);

// 3. När filen är uppe. nu är klockslaget då det här anropet kom in, samma i steg 3 och 5.
const sparad = await lasTillstand(pool, { tillstandId, skapadAv, nu });
// 4. Läser hela filen och räknar avtrycket, utan transaktion.
const prov = await provaUppladdning(lager, sparad);
// 5. Låser tillståndet, jämför med provet och registrerar filen.
const fil = await transaktion(pool, (tx) => slutforUppladdning(tx, { tillstandId, skapadAv, prov, nu }));
```

- Ett tillstånd gäller i 15 minuter, för en enda sökväg i det privata lagret. Dess id blir filens id.
- Slutanropet går att göra om. Det ger samma fil.
- En borttagen fil kommer aldrig tillbaka: både `registreraFil` och ett omförsök av slutanropet ger då `saknas`.
- Raderna i `studio.upload_permits` stryks aldrig av en tjänst. Raderingen läser `sistaTillstand` och väntar tills ingen nyckel längre kan lägga upp filen.

## Bildens form

- `lasBildform(bytes)` ger slag och mått för en hel PNG, WebP eller JPEG, vanlig eller progressiv. Allt annat ger `null`: SVG, en rörlig bild, en avkortad fil, byte efter bildens slut och en sida över 4 096 punkter.
- Filnamnet och den uppgivna typen räknas aldrig. Jämför svarets `contentType` med det som filen sägs vara.
- Den prövar hur filen är uppbyggd men avkodar den inte. Den som tar emot en bild från någon annan avkodar den också.
- En del telefoner lägger en liten bild till efter den första. En sådan JPEG nekas, och får sparas om först.

## Peka på en fil

Den som skriver en rad med ett filid anropar `lasFilerForPekare(tx, [{ id, slag }])` först, i samma transaktion.

- Raderna låses med `FOR SHARE` i id-ordning. En radering ändrar samma rad och väntar tills den nya raden är sparad. Två som sparar väntar inte på varandra.
- En okänd eller raderad fil, och en fil av fel slag, ger `saknas`. En läsande transaktion ger `ogiltigt`.
- Raderingen, i etapp 6, söker efter pekare först när den har ändrat filens rad. Då ser den allt som sparades före.

## Felen

Varje fel är ett `FilFel` med en fast kod och en status, se `fel.ts`. `lamnaUt` kastar aldrig: felet blir ett svar med `{"kod": "…"}`. Koderna `fel_metod` (405) och `fel_intervall` (416) finns bara där.

`provaMetadata` svarar med en status, men kastar när posten är ogiltig eller den som frågade gav upp.

## Lagret inuti

| Fil | Gör |
|---|---|
| `lager.ts` | Sparar, och läser en fil hos leverantören medan byte och avtryck räknas |
| `cache.ts` | Nedladdade filer på disk, högst 400 MB. En fil som används rensas aldrig |
| `utlamning.ts` | Svaret: delar av filen, 304, CSP med sandbox, och bilaga för allt utom bild, film och GLB |
| `leverantor.ts` | Tidsgränserna, prövningen av leverantörens svar och felens diagnos |

- En fil som inte ryms i cachen läses tillbaka utan att skrivas på disk när den sparas. `lamnaUt` och `medProvadFil` skriver alltid filen på disk, så en stor fil kräver en tjänst med egen disk.
- Lokalt räcker `{ klient: async () => skapaLokalKlient(mapp), nyckel: () => 'lokal' }`. Nyckeln får inte vara tom.

## Det mappen aldrig gör

- Lägger aldrig en persons fil i det publika lagret. Det stoppas före anropet till leverantören, i `registreraFil` och av spärren `assets_person_private`.
- Anropar aldrig leverantören inne i en transaktion.
- Tar aldrig emot eller lämnar ut SVG.
- Prövar aldrig behörighet vid utlämning. Den som anropar gör det först och läser posten ur registret, aldrig ur adressen.
- Skriver aldrig ett bolag i en sökväg eller en rad.
- Läser aldrig miljön, utom i `lokal.ts`. Nyckel, värd och cachens storlek skickas in av tjänsten.

## Prov

`node prov/databas/kor.ts grund/filer` kör allt. Proven av lagret behöver ingen databas och går att köra en fil i taget med `node --test`.
