# 5.3 PR 7b: en kortlek prövas mot sin egen del av kedjan

**Slutsats:** läsningen hämtar bara stycket av kedjan där kortleken levde, och prövningen räknar om hasharna genom just det stycket. Då spelar det ingen roll hur lång kedjan är. Ingen databasfil, inget nytt fält i någon dörr och inget ändrat svar. Två delar, omkring 450 rader med prov (skattat).

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `grund/spelbord/skounderlag.ts` | Två frågor i stället för en: listan, som aldrig nämner `play.table_audit`, och den valda kortleken med sitt stycke | stycket |
| `grund/spelbord/typer.ts` | Bara kommentaren: vad `kedja` och `rader` betyder i `Skounderlag` | stycket |
| `grund/spelbord/LAS-MIG.md` | Stycket, taket och vad som läses när | stycket |
| `spel/blackjack/spelbord/skoavslut.ts` | `stycketHaller` och `tackerLivet`. `shoeClosingEvidence` prövar stycket i stället för kedjan från rad 1 | provningen |
| `spel/blackjack/spelbord/skobevis.ts` | `provaSkobevis` använder de två. Inget annat i den ändras | provningen |
| `spel/blackjack/LAS-MIG.md`, `tjanster/spelserver/LAS-MIG.md` | Raderna om 10 000 rader och om att hela kedjan läses | provningen |

**Styckets gränser.** Allt läses i en sats, så att det är ett ögonblick.

- **Egna rader:** bordets rader med kortlekens `shoe_id`. Indexet `table_audit_table_shoe` finns.
- **Början:** den lägsta av de egna radernas nummer och deras `parent_seq`. Vid ett byte ligger trycket på *Klar* och `round.started` före `shoe.opened`, och utan dem går första rundan inte att spåra.
- **Slutet:** den första `engine.start` vid bordet efter `shoe.closed`, annars den sista egna raden. Primärnyckeln `(table_id, seq)` räcker för frågan.
- `rader` = slutet minus början plus 1, alltså så många rader som stycket ska ha. Saknas en rad är `kedja` kortare.
- En öppen kortlek läser ingen kedja (`kedja: []`, `rader: 0`): svaret är ändå bara åtagandet.

**Avvikelse från uppdraget:** stycket slutar inte vid raden som stänger kortleken. `shoeClosingEvidence` kräver den betalda starten ur nästa kortlek, några rader senare i samma transaktion. Utan den blir varje kortlek `incomplete`.

**När är stycket helt?** Alla tre ska gälla, annars `incomplete`:

1. `rader === kedja.length`, som i dag.
2. Stycket börjar vid kedjans rad 1, eller så har det både `shoe.opened` och `shoe.closed` för kortleken. Annars kunde en struken rad ytterst bara flytta gränsen, och svaret bli `verified`.
3. Ingen av kortlekens rader har sin orsak före stycket.

Hasharna räknas från första radens `previous_hash`. Har raden nummer 1 måste den vara `GENESIS`. En ändrad eller omkastad rad i stycket ger `failed` som i dag.

**Taket är kvar: 10 000 rader.** Uppmätt med den riktiga koordinatorn mot minneslagret:

| Bord | Rundor per kortlek | Rader per runda | Rader per kortlek |
|---|---:|---:|---:|
| En plats | 58–67 (högst 77) | 13–14 | 830–880 |
| Sju platser, en spelare | 9–13 | 37–49 | 440–480 |
| Sju platser, fyra spelare | 9 | 64 | 580 |

Skärkortet ligger vid 312 kort, men med sju platser byts kortleken redan när färre än 219 av 416 är kvar. Taket rymmer omkring 155 rundor med sju platser och fyra spelare, och kortleken behöver högst 13. Resten är utrymme för andra bord som spelar samtidigt: omkring 17 bord i samma takt (räknat).

**Lämnas till senare**

- **Ett lugnt bord bland livliga.** Står en kortlek öppen medan de andra borden spelar 150 till 750 rundor går stycket över taket, och just den kortleken blir `incomplete` för gott. Det försvinner när varje bord får sin egen kedja (steg 8). Ett högre tak nu hade låtit ett svar hålla spelserverns enda tråd längre.
- Kön i `kanal/tjanst.ts` är kvar och rörs inte, fast listan nu är lätt.

## 2. Det ägaren ser

Ingen ny sida. *Kontrollera kortleken* fortsätter att svara när kedjan är lång, också för äldre kortlekar, så snart spelservern är utrullad. På den egna datorn, från repots rot: `node verktyg/prov.ts spel/blackjack/prov/skobevis-databas.test.ts`. Provet spelar ut en kortlek mitt i en kedja på över 12 000 rader och visar att den stämmer.

## 3. Dörrar

```ts
// grund/spelbord: samma form och signatur, ny betydelse
/** kedja är stycket där den valda skon levde, högst 10 000 rader, och tom utan vald sko och för en öppen. rader är antalet stycket ska ha. */
export type Skounderlag = { skor: readonly Skorad[]; vald: Skorad | null; kedja: readonly Kedjerad[]; rader: number };
export function lasSkounderlag(db: Las, bordId: string, skoId?: string): Promise<Skounderlag | null>;

// Inne i spel/blackjack/spelbord/skoavslut.ts, släpps inte ut
export const stycketHaller: (rader: readonly Kedjerad[]) => boolean;
export const tackerLivet: (rader: readonly Kedjerad[], bordId: string, skoId: string) => boolean;
```

`provaSkobevis`, `shoeClosingEvidence`, `verifyChain`, `verifyShoe`, `Skoredovisning`, `Skobevissvar` och tolkarna har samma signatur. Hur rader skrivs och hashas rörs inte.

**Två versioner samtidigt.** Varken bordets läge (`lage.ts`) eller svarets form ändras, så en gammal flik märker ingenting. En äldre spelserver svarar som i dag: `incomplete` med `audit_incomplete` när kedjan är lång.

## 4. Prov

Inget flyttas ur de gamla repona (0 fall).

| Fil | Fall |
|---|---|
| `grund/spelbord/prov/skounderlag.test.ts` (databas) | Nytt: stycket mitt i en kedja börjar vid orsaken och slutar vid nästa betalda start. Listan ställer ingen fråga som nämner `table_audit`, prövat på SQL-texten, med motprovet att en stängd kortlek gör det. En öppen kortlek läser ingen kedja. Ett stycke över taket: 10 000 rader och ett högre antal. En struken första rad ger färre rader än antalet. Ändrat: fallen som läste hela kedjan får en stängd kortlek med `shoe_id` |
| `spel/blackjack/prov/skobevis.test.ts` (minnet) | Nytt: en kortlek nummer två, skuren ur en spelad kedja, är `verified` med alla rundor. Ändrad rad `failed`, struken rad i mitten `failed`. Utan `shoe.opened`, utan `shoe.closed`, med orsaken före stycket eller med för få rader: `incomplete`, aldrig `verified`. Första raden med nummer 1 och fel hash före: `failed`. Alla gamla fall står orörda |
| `spel/blackjack/prov/skobevis-databas.test.ts` (databas) | Ändrat: 6 000 främmande rader före kortleken, några mitt i den och 6 000 efter. Svaret är detsamma före och efter de sista. En ändrad främmande rad i stycket ger `failed`, en struken `failed` eller `incomplete`, och en ändrad rad utanför ändrar inget. Inget ur de främmande raderna finns i svaret. Svaret går oförändrat genom `tolkaSkobevissvar`, liksom svaret från en äldre spelserver |

- **Provet med den långa kedjan ska ses falla** mot dagens läsning. Hämta den med `git show HEAD:grund/spelbord/skounderlag.ts` till ledets tillfälliga mapp (den har bara typimporter) och kör provet mot den en gång.
- **Läsarna av dörren körs också,** en fil i taget: `spel/blackjack/prov/bord-databas.test.ts` (den första kortleken i en tom kedja) och `kommandon.test.ts`, `grund/spelbord/prov/roller.test.ts`, `prov/hand/delat-bord.test.ts`, och `skobevis`, `tjanst`, `behorighet` och `matris` i `tjanster/spelserver/prov`.
- **Mätning, inget prov i repot:** läsningen av ett stycke på omkring 600 rader i en kedja med 50 000, mot riktig PostgreSQL. Tiden och att frågeplanen går genom indexen skrivs i kvittot.

## 5. Beroenden och gränser

Inget nytt beroende, ingen ändring i `granser.json`, `package.json` eller låsfilen, ingen databasfil och ingen ny rättighet.

**Till ledaren**

1. **Inget index behövs** enligt schemat: `table_audit_table_shoe`, primärnyckeln och `table_audit_global_seq` täcker de tre stegen. Visar mätningen något annat står det i kvittot.
2. **Det lugna bordet** (avsnitt 1) är en känd gräns som blir kvar. Den bör stå i steg 8.
3. **Kolumnen `shoe_id` ingår inte i hashen.** Den används bara för att hitta stycket. Saknas den på en rad som behövs blir svaret `incomplete` eller `failed`, för prövningen läser kortlekens id ur det hashade innehållet.
4. `coreSha` i spelserverns `/halsa` blir ny, eftersom mapparna räknas in i kärnans summa. Spelets regler är orörda.
5. Webben och spelservern kan rullas ut i vilken ordning som helst.

## 6. Delar

| Del | Skriver i | Rader (skattat) |
|---|---|---:|
| `stycket` | `grund/spelbord` | 200 |
| `provningen` | `spel/blackjack/spelbord`, `spel/blackjack/prov`, `spel/blackjack/LAS-MIG.md`, `tjanster/spelserver/LAS-MIG.md` | 250 |

`stycket` skriver kommentaren i `typer.ts` och frågan i `skounderlag.ts` först av allt. `provningen` börjar med proven i minnet och databasprovet, och läser sedan den nya frågan.
