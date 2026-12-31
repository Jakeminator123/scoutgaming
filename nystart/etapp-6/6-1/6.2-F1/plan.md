# 6.2-F1: databasfilen klippval

**Slutsats:** en databasfil, `064`, med klippkorten, klippvalen, `calm`, öppna nivåer och funktionen *äldre spelversioner i bruk*. Den ersätter ingen funktion och ingen vy. Raderingen töms genom en ny utlösare, som i `066` och `067`. Två delar, omkring 620 rader med prov (skattat).

## 1. Innehåll

Allt ligger i `grund/databas`, utom raderna i `granser.json`.

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `schema/064-klippval.sql` | Allt nedan | 150 | filen |
| `roller/03-rattigheter.sql`, `roller/matris.ts` | Rättigheterna, funktionen i `FUNKTIONER` och `MED_AGARENS_RATT`, under en egen rubrik mellan 062 och 066 | 40 | filen |
| `schemakrav.ts`, `LAS-MIG.md`, `granser.json` | Summan, nummerraden, reglerna, ägare och läsare | 25 | filen |
| `prov/schema-baslinje.test.ts`, `prov/roller-matris.test.ts`, `prov/roller-nekas.test.ts` | Rader i listorna, se avsnitt 4 | 35 | filen |
| `prov/aldre-versioner.test.ts` | Funktionen | 110 | filen |
| `prov/hjalp-klippval.ts` | Kort, val och ett eget schema för en påhittad dealer | 40 | proven |
| `prov/schema-klippval.test.ts` | Tabellernas regler och tömningen | 170 | proven |
| `prov/raderingslista.ts`, `prov/raderingslista.test.ts`, `prov/radera-person-samtidigt.test.ts` | Två rader i listan, det nya sättet, ordningen och ett fall med två anslutningar | 50 | proven |

**`studio.clip_cards`**, en rad per dealer och kort: `action`, `seat`, `hand`, `card`, `direction`, `start_anchor`, `end_anchor`, sedan `description`, `mood`, `calm` och `revision`. Kortet är unikt per dealer, och tomma mål räknas som lika. Inget avtryck, ingen pekare till ett klipp och ingen ankarversion: direktivet ska överleva att filerna byts.

**`studio.clip_choices`**, en rad per klipp som ägaren har tagit ställning till:
- **Klippet:** `motion_id` och `motion_version`, eller `clip_id` (samma dealer genom nyckeln), aldrig båda. `sha256` är källans avtryck. Högst en rad per dealer och klipp, och ett vanligt index på dealer och avtryck, eftersom två klipp kan dela fil.
- **Platsen:** kortets sju fält. Utan `action` är alla tomma, och valet är då `bortvald`.
- **Valet:** `choice`, `frequency`, `steerable`, `suffix`, `description`, `mood` med samma gränser som i `060`. `resting` är vilande.
- **Slutet:** `withdrawn_at` och `withdrawn_by`, `removed_at` och `removed_by`, parvis. `revision`.
- **Högst ett förval** per dealer och kort bland det som inte är raderat, också bland vilande och tillbakadragna. Den som byter förval ändrar det gamla först.
- **Raderat är slutgiltigt:** raden går inte att ändra (`ops.append_only`), och den får inte ha kvar beskrivning, stämning eller slutord. Avtrycket är minnet.

**`studio.motion_schedule_items`:** `calm boolean NOT NULL DEFAULT false`, som filmens klipp, så dagens kod skriver som förut. `level` blir minst 1.

**`publish.older_versions_in_use(uuid[])`** kör med ägarens rätt och svarar med spel och version. Den ligger i `publish`, eftersom studion inte når `play`. Med är:
- ett bord med en äldre version än spelets, när spelet inte är borttaget
- en oavgjord runda i en äldre version. Hos ett borttaget spel räknas varje oavgjord runda, för det spelet visar ingen version längre

Ett index på oavgjorda rundor per spel gör att den inte läser alla rundor.

**Raderingen av en person**
- `only_active_person` och `erased_is_final` ur `062` sätts på båda tabellerna. Funktionerna används som de är.
- En ny utlösare på `studio.persons`, `person_texts_erased` med funktionen `studio.erase_clip_texts`, tömmer beskrivning, stämning och slutord hos personens dealrar när läget blir `erased`. `erase_person` sätter läget sist, i samma transaktion och med ägarens rätt. Utlösaren kör före raden (`BEFORE`), så att `erased_is_final` släpper igenom tömningen.
- **Tillägg utöver förplanen:** samma utlösare tömmer `description`, `mood` och `suffix` i dealerns eget frysta schema (schemats id är dealerns, förplanen avsnitt 4). Annars ligger ägarens text kvar i en fast rad som ingen lista hittar. Spärren på schemats rader byts från `ops.append_only` till en ny, `studio.frozen_texts_are_fixed`, som bara låter just de tre fälten tömmas. Ingen roll har rätten.
- **Efter granskningen:** en ny version eller rad i dealerns eget schema kräver en aktiv person (`studio.schedule_only_active_person`, samma regel och lås som `only_active_person`). Ett val för en rörelse har spärren `file_person_follows_dealer` ur `062`: rörelsen är paketets eller hör till samma person.

**Rättigheter:** `studio` läser, lägger till, ändrar direktivet på kortet, och ändrar plats, val, vila, slut och revision på valet. Aldrig klippet, avtrycket eller dealern, och aldrig ta bort. Platsen är med eftersom 6.2-3 flyttar klipp. Övriga roller har ingenting. Bara `studio` kör funktionen.

**Lämnas till senare**

| Vad | Var |
|---|---|
| Läsa och skriva kort och val, att avtrycket stämmer med filen, `calm` i `frysSchema`, och `niva` som öppet tal i `format.ts` | 6.2-F2 |
| `lasAnvandning` på funktionen | 6.2-F3 |
| Frysa valen, dra tillbaka och radera | 6.2-1, 6.2-4 |

## 2. Det ägaren ser

Inget. Filen är ett förarbete till valen på kartan (6.2-1). Inget nytt går att öppna på den egna datorn.

## 3. Dörrar

Inga dörrar i `package.json` ändras. `SUMMOR`, `MATRIS`, `FUNKTIONER` och `MED_AGARENS_RATT` får rader. Så här ser raderna ut för den som läser dem:

```ts
type Kortplats = { action: string; seat: number | null; hand: number | null; card: number | null;
  direction: 'ut' | 'in' | null; start_anchor: string; end_anchor: string };
type Kortrad = Kortplats & { id: string; dealer_id: string; description: string | null; mood: string | null;
  calm: boolean; revision: number };
type Valrad = { [K in keyof Kortplats]: Kortplats[K] | null } & {
  id: string; dealer_id: string; motion_id: string | null; motion_version: number | null; clip_id: string | null; sha256: string;
  choice: 'forval' | 'variant' | 'bortvald'; frequency: 'sallan' | 'ibland' | 'ofta' | null; steerable: boolean; suffix: string | null;
  description: string | null; mood: string | null; resting: boolean; withdrawn_at: Date | null; withdrawn_by: string | null;
  removed_at: Date | null; removed_by: string | null; revision: number };
// SELECT * FROM publish.older_versions_in_use($1::uuid[])
type AldreVersion = { game_id: string; game_version: number };
```

## 4. Prov

Inga prov flyttas ur de gamla repona: de har varken tabellerna eller funktionen. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `schema-klippval` (nytt) | **S** Högst ett förval, med tomma mål, och platsen blir ledig när förvalet raderas. En tabell med ett fall per regel ovan. **S** Raderat går inte att väcka. Nivå 5 går och 0 nekas. En databas med rader sedan tidigare får `calm = false` och är annars lika |
| `schema-klippval`, tömningen | **S** Efter `erase_person` är texterna borta i båda tabellerna och i det egna schemat, och grannens är kvar. Studion kan sedan varken ändra eller lägga till en rad, inte heller i det egna schemat |
| `schema-person`, `roller-person` (ändrade) | **S** Det egna schemat nekas medan personen raderas och efteråt. Två anslutningar: den som skriver schemat och den som börjar raderingen väntar på varandra |
| `aldre-versioner` (nytt) | **S** Bord och oavgjord runda i en äldre version är med. Aktuell version, avgjord runda och ett borttaget spels stilla bord är det inte. Svaret har bara två kolumner och bara de spel som efterfrågas. **S** Fyra roller nekas med `42501`, och studion når fortfarande inte `play` |
| `raderingslista` (ändrat) | Nytt sätt, `följer`: en utlösare tömmer raden när personen blir raderad. Provet kräver att varje sådan tabell står i utlösarens funktion. Namnet söks i alla kolumner, nu också i de nya. `[64, 67]` i `SENARE_AN` bygger databasen i molnets ordning och jämför med en ny |
| `radera-person-samtidigt` (ändrat) | **S** En beskrivning som studion sparar medan tömningen väntar finns inte kvar efteråt |
| `schema-baslinje`, `roller-matris`, `roller-nekas` (ändrade) | Nycklar utan index med skäl, schemats nya spärr, att bara studion når tabellerna och funktionen, och studions riktiga skrivning |

## 5. Beroenden och `granser.json`

Inga nya beroenden. Två rader under `tabeller`, sist bland `studio`-raderna: `studio.clip_cards` och `studio.clip_choices`, båda med ägaren `innehall/rorelsescheman` och läsarna `innehall/filmklipp` och `innehall/scener`.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `databasfilen` | `schema/064-klippval.sql`, `roller/`, `schemakrav.ts`, `LAS-MIG.md`, `granser.json` och proven `schema-baslinje`, `roller-matris`, `roller-nekas`, `aldre-versioner` | Inget. Skriver SQL-filen, rättigheterna och summan **först av allt** |
| `klippvalsproven` | Proven `hjalp-klippval`, `schema-klippval`, `raderingslista` (två filer), `radera-person-samtidigt` | SQL-filen. Skriver hjälpfilen och fallen ur avsnitt 1 under tiden |

## Till ledaren

- **`erase_person` behöver inte ersättas.** Utlösaren räcker, och en senare fil som ersätter funktionen behöver inte känna till klippvalen.
- **Kvar sedan `062`:** stämning och slutord i `studio.film_dealer_clips` töms inte, eftersom spärren där hör till `062`. Den går att byta till `studio.frozen_texts_are_fixed`, här eller i en senare fil. Till dess tar filmens frysning (6.2-1) dem ur en fast lista.
- **065 (ankarbilder) ska också få en rad i `SENARE_AN`**, `[65, 67]`, eftersom den går in efter 067.
- **6.2-1 måste ge dealerns eget schema dealerns id och ett neutralt namn.** Annars missar tömningen texten, och schemats namn är en fast rad.
- **6.2-4 tömmer texterna i samma ändring som den raderar.** Databasen nekar annars.
- **Ett stilla bord räknas tills någon sätter sig.** Bordet byter version först då, så ett klipp kan stå länge i *Väntar på radering*. 6.2-F3 och 6.2-4 bör säga det i ord.
- **Körningen i molnet:** ingen kod på `main` läser filen än, så den kan mergas före. Men `verktyg/utrullning.ts` nekar en ny spelserver tills `064` är körd.
