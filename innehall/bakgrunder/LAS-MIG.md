# Bakgrunder

Det som syns bakom bordet: en färg, den grå studion, ett rum runt hela scenen eller en platt bild.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Bakgrund`, `Bakgrundsvisning`, `Bildljus`, `Ursprung` och `UtanFiler`, visningen utan bildernas adresser |
| `./kontroll` | `provaBakgrund` prövar en bakgrund i biblioteket, `provaBakgrundsvisning` bara det som syns. `filadress` prövar adressen till en fil |
| `./fasta` | `FASTA`: *Grön* (förvalet) och *Studio*, färdiga poster som alltid finns |
| `./rummen` | `RUMMEN`: de tjugo rummen med bild. `UTAN_BILD`: de två som är byggda i kod, med skälet |
| `./lagring` | `sparaBakgrund` och `lasBakgrundsfiler`. Bara för servern |

- En kontroll svarar med en lista med brister, en mening var. En tom lista betyder godkänt. Okända fält nekas.
- En bild kräver källa (högst 500 tecken) och licens (högst 200). Färg och studio har inget ursprung.
- En adress är en sparad fil: en väg på den egna sidan eller https, utan fråga (`?`) och utan inloggning. En fil som bara finns i fliken (`blob:`) nekas. Den som provar en egen bild i fliken visar den utan att spara den, och går aldrig genom kontrollen.
- Ett rum bär sin vridning och spegling, så att rätt del av bilden hamnar bakom dealern. Varje bild bär sin oskärpa och sitt ljus. Ljuset är null när det inte är mätt.
- Källa och licens följer aldrig med till scenen. Den bär bara `Bakgrundsvisning`.
- Skriv inga personnamn i källan.
- Mappen har egna små hjälpare, eftersom den inte får läsa `innehall/bord`.
- Bilderna ligger aldrig i Git.

## Lagringen

- Rollen `studio` sparar. Den som anropar äger transaktionen. `filer` är id:n i `studio.assets`, och null för färg och studio.
- Bakgrundens id i databasen är ett uuid. De korta id:na i `FASTA` och `RUMMEN` räknas om av den som lägger in dem.
- Samma bakgrund en gång till ger `fanns`. En sparad bakgrund ändras aldrig: annat innehåll på samma id ger felet `inaktuell` (409).
- En brist ger `ogiltigt` (422) innan databasen får en fråga. En raderad, okänd eller felaktig fil ger `saknas` (404). Filen är låst tills raden är sparad.
- `lasBakgrundsfiler` ger null när raden inte finns. En fil är null när bakgrunden inte har någon, och `'borttagen'` när raden pekar på en fil som är raderad. Spara aldrig om en rad med null för en borttagen fil: det är annat innehåll. Den läses med rollen `studio`. Rollen `webb` nekas: den ser bara filer genom vyn `studio.scene_files`.

## Listan över rummen

- `fil` är vägen i mappen med rummens bilder, och `sha256` är originalets avtryck. En bild med ett annat avtryck läggs aldrig in, eftersom källan och licensen inte gäller den.
- Ljuset är uträknat ur bilden som den visas. Ändras vridning, spegling eller ljusstyrka ska ljuset räknas om.
- Källan är tjänsten och sidans adress för ett foto, och sättet och dagen för en egen bild. Skriv inga namn, konton eller uppdragsnummer.

Proven som läser databasen körs med `node prov/databas/kor.ts innehall/bakgrunder`.
