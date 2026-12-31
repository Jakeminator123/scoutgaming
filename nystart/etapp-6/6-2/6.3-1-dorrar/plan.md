# 6.3-1-dorrar: listan, samtyckets text och filens personläge

**Slutsats:** tre dörrar i `innehall/personer`, omkring 300 rader med prov. Ingen databasfil, inget beroende, inget i `ytor/`. Det är förarbetet till 6.3-1: ett ändrat kontrakt går in före koden som använder det. Inget syns på skärmen.

## 1. Dörrar

```ts
// @scout/innehall-personer/format
export type Kortlage = 'samtycke-saknas' | 'bevis-saknas' | 'klar' | 'raderas' | 'raderad';
export type Personkort = { id: string; namn: string | null; lage: Kortlage };   // namn är null när personen är raderad

// @scout/innehall-personer/lagring. Båda läser bara. Rollen studio
lasPersoner(db: Las, nu: Date): Promise<Personkort[]>;                          // den nyaste först
lasFilensPersonlage(db: Las, filId: string): Promise<'active' | 'erasing' | 'erased' | null>;

// @scout/innehall-personer/samtyckestext (ny)
export const UTKAST = 'utkast-';
export const SAMTYCKESTEXT: { version: string; stycken: readonly string[] };    // versionen är utkast-1
```

## 2. Avgöranden

1. **Ett enda ställe säger vad ett ja är.** Frågan `LAMNADE` i `lagring.ts` läses av både `kravPerson` och `lasPersoner`. Ett prov kör `kravPerson` mot varje läge i listan och kräver samma svar.
2. **Utkastet nekas i den frågan.** Då gäller det `kravPerson`, `dealerbevis`, listan och kravet att det första ja:et gäller innan `leverantor` lämnas. `lamnaSamtycke` sparar ändå raden, så att flödet går att prova före godkännandet. Databasens funktioner är orörda.
3. **`lasPersoner` tar tiden**, för ett ja räknas från det att det lämnas, precis som i `kravPerson`.
4. **En raderad person ger `namn: null`.** `erase_person` skriver samma neutrala ord på alla, och ordet på kortet hör till skärmen.
5. **Läget gäller bara `bygga-och-visa`.** Ja:et till en leverantör får sin plats på kortet i 6.4-5.
6. **`lasFilensPersonlage` läser vyn `studio.person_files`.** Den svarar därför också för beviset, underlaget och dealerns publika filer. Ett okänt id ger `null`, så rutten prövar filen för sig.
7. **Texten säger att namnet kan stå kvar på ett annat bolags spel.** Raderingen byter bara de spelnamn som är kryssade i rutan (plan-6-2, avsnittet om raderingen). Ska alla byta namn är det ägarens val, och då ändras både raderingen och texten.

## 3. Prov

| Provfil | Fall |
|---|---|
| `prov/listan.test.ts` (ny) | Tolv vägar till de fem lägena, var och en jämförd med `kravPerson` · ett ja till ett utkast · textens version · undantaget om spelnamnet i texten · filens läge för fyra slags filer i de tre lägena, grannens fil och en fil utan person |
| `prov/roller.test.ts` (utökas) | `webb`, `spelserver` och `lasning` nekas båda läsningarna |

## 4. Lämnas

| Vad | Till |
|---|---|
| Sidan, rutterna och orden för lägena. `filregler.ts` byter till `lasFilensPersonlage` | 6.3-1 |
| Ägarens godkännande av texten, och en version utan `utkast-` | Ägaren |
| Om alla spel som visar personen ska byta namn vid raderingen, också hos andra bolag | Ägaren, före 6.3-2 |
| Beviset för samtycket | 6.3-3 |
