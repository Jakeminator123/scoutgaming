# Bakgrunder

Det som syns bakom bordet: en färg, den grå studion, ett rum runt hela scenen eller en platt bild.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Bakgrund`, `Bakgrundsvisning`, `Bildljus` och `Ursprung` |
| `./kontroll` | `provaBakgrund` prövar en bakgrund i biblioteket, `provaBakgrundsvisning` bara det som syns. `filadress` prövar adressen till en fil |
| `./fasta` | `FASTA`: *Grön* (förvalet) och *Studio*, färdiga poster som alltid finns |

- En kontroll svarar med en lista med brister, en mening var. En tom lista betyder godkänt. Okända fält nekas.
- En bild kräver källa (högst 500 tecken) och licens (högst 200). Färg och studio har inget ursprung.
- En adress är en sparad fil: en väg på den egna sidan eller https, utan fråga (`?`) och utan inloggning. En fil som bara finns i fliken (`blob:`) nekas. Den som provar en egen bild i fliken visar den utan att spara den, och går aldrig genom kontrollen.
- Ett rum bär sin vridning och spegling, så att rätt del av bilden hamnar bakom dealern. Varje bild bär sin oskärpa och sitt ljus. Ljuset är null när det inte är mätt.
- Källa och licens följer aldrig med till scenen. Den bär bara `Bakgrundsvisning`.
- Skriv inga personnamn i källan.
- Mappen har egna små hjälpare, eftersom den inte får läsa `innehall/bord`.
- Bilderna ligger aldrig i Git. Lagringen i databasen kommer senare.
