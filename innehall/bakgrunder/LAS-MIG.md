# Bakgrunder

Det som syns bakom bordet: en färg, den grå studion, ett rum runt hela scenen eller en platt bild.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Bakgrund`, `Bakgrundsvisning`, `Bildljus`, `Ursprung` och `UtanFiler`, visningen utan bildernas adresser |
| `./kontroll` | `provaBakgrund` prövar en bakgrund ur startinnehållet, `provaEgenBakgrund` en som utvecklaren lägger till, `provaLicens` en licens som fylls i efteråt och `provaBakgrundsvisning` bara det som syns. `filadress` prövar adressen till en fil |
| `./fasta` | `FASTA`: *Grön* (förvalet) och *Studio*, färdiga poster som alltid finns. `GRONT`: den enda gröna i repot, samma som i filmmodellens ankarbilder |
| `./rummen` | `RUMMEN`: de tjugo rummen med bild. `UTAN_BILD`: de två som är byggda i kod, med skälet |
| `./lagring` | `sparaBakgrund` och `lasBakgrundsfiler`, och för biblioteket `sparaEgenBakgrund`, `harEgenBakgrund` och `sattLicens`. Bara för servern |

- En kontroll svarar med en lista med brister, en mening var. En tom lista betyder godkänt. Okända fält nekas.
- En bild kräver källa (högst 500 tecken) och licens (högst 200). Färg och studio har inget ursprung. En egen bakgrund får sakna licensen, men då går den inte att lägga ut.
- En adress är en sparad fil: en väg på den egna sidan eller https, utan fråga (`?`) och utan inloggning. En fil som bara finns i fliken (`blob:`) nekas. Den som provar en egen bild i fliken visar den utan att spara den, och går aldrig genom kontrollen.
- Ett rum bär sin vridning och spegling, så att rätt del av bilden hamnar bakom dealern. Varje bild bär sin oskärpa och sitt ljus. Ljuset är null när det inte är mätt.
- Källa och licens följer aldrig med till scenen. Den bär bara `Bakgrundsvisning`.
- Skriv inga personnamn i källan.
- Mappen har egna små hjälpare, eftersom den inte får läsa `innehall/bord`.
- **Det finns bara en grön,** `GRONT`. Skriv aldrig ett eget grönt: läs det härifrån. Flera gröna ger en sämre friläggning.
- Bilderna ligger aldrig i Git.

## Lagringen

- Rollen `studio` sparar. Den som anropar äger transaktionen. `filer` är id:n i `studio.assets`, och null för färg och studio.
- Bakgrundens id i databasen är ett uuid. De korta id:na i `FASTA` och `RUMMEN` räknas om av `bakgrundsId` i [scener](../scener/LAS-MIG.md).
- Samma bakgrund en gång till ger `fanns`. En sparad bakgrund ändras aldrig: annat innehåll på samma id ger felet `inaktuell` (409).
- En brist ger `ogiltigt` (422) innan databasen får en fråga. En raderad, okänd eller felaktig fil ger `saknas` (404). Filen är låst tills raden är sparad.
- `lasBakgrundsfiler` ger också namnet och `saknarLicens`, som är sant bara för en bild. Den ger null när raden inte finns. En fil är null när bakgrunden inte har någon, och `'borttagen'` när raden pekar på en fil som är raderad. Spara aldrig om en rad med null för en borttagen fil: det är annat innehåll. Den läses med rollen `studio`. Rollen `webb` nekas: den ser bara filer genom vyn `studio.scene_files`.

## Utvecklarens egna bakgrunder

- `sparaEgenBakgrund` sparar ett rum eller en platt bild åt kontot `skapadAv`. Samma bakgrund från samma konto ger `fanns`. Ett annat fält, en annan fil eller ett annat konto på samma id ger `inaktuell`.
- Id:t är ett slumpat uuid (version 4). Startinnehållets är uträknade (version 8), och en egen rad får aldrig ta ett av dem.
- Bilderna ligger i det publika lagret. En fil i ett annat lager ger `ogiltigt`.
- `harEgenBakgrund` är läsningen till `redan` i `skyddad()`. Den är sann bara för kontots egen rad med samma fält och samma avtryck (`sha256`) på bilderna. Filernas id:n jämförs aldrig, för de är nya vid varje försök. Licensen är ett av fälten.
- `sattLicens` fyller i licensen på en bild som saknar den. Det går en gång: samma licens igen ger `oforandrat` och en annan `inaktuell`. En okänd rad ger `saknas`, och en färg eller studion `ogiltigt`. Databasen håller resten av raden fast.
- Bara `sparaEgenBakgrund` och `harEgenBakgrund` nämner kolumnen `created_by`, som kom med databasfil 073. Startinnehållet, Lägg ut och dealerworkern använder de andra, och de fungerar också i en databas utan den.
- Namnet, källan och licensen prövas mot personerna av `innehall/scener`, för den här mappen får inte läsa dem: `kravBiblioteksnamn` före `sparaEgenBakgrund`, och `kravUtanPerson` med licensen före `sattLicens`.

## Listan över rummen

- `fil` är vägen i mappen med rummens bilder, och `sha256` är originalets avtryck. En bild med ett annat avtryck läggs aldrig in, eftersom källan och licensen inte gäller den.
- Ljuset är uträknat ur bilden som den visas. Ändras vridning, spegling eller ljusstyrka ska ljuset räknas om.
- Källan är tjänsten och sidans adress för ett foto, och sättet och dagen för en egen bild. Skriv inga namn, konton eller uppdragsnummer.

Proven som läser databasen körs med `node prov/databas/kor.ts innehall/bakgrunder`.
