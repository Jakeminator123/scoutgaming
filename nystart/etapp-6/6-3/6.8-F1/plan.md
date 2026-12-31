# 6.8-F1: databasfilen ankarbilder

**Slutsats:** en databasfil, `065`, med tabellen `studio.film_anchor_images`, dess rättigheter och prov. Två delar, omkring 440 rader med prov (skattat; förplanen säger 180). Filen ersätter vyn `studio.dealer_files` men ingen funktion och ingen utlösare ur `062`, `066` eller `067`. Inget nytt beroende.

## 1. Innehåll

Allt ligger i `grund/databas`, utom raden i `granser.json`.

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `schema/065-ankarbilder.sql` (ny) | Tabellen, spärrarna och vyn | 130 | filen |
| `roller/03-rattigheter.sql`, `roller/matris.ts` | Rättigheterna, under en egen rubrik mellan 064 och 066 | 40 | filen |
| `schemakrav.ts`, `LAS-MIG.md`, `granser.json` | Summan, nummerraden mellan 064 och 066, reglerna, ägare och läsare | 20 | filen |
| `prov/schema-baslinje.test.ts`, `prov/roller-matris.test.ts`, `prov/roller-nekas.test.ts` | Nycklar utan index, vem som når tabellen, de två riktiga skrivningarna | 40 | filen |
| `prov/schema-ankarbild.test.ts` (ny) | Tabellens regler och personens gräns | 150 | proven |
| `prov/hjalp-person.ts` | Den påhittade personen får en ankarbild och två filer | 15 | proven |
| `prov/filslag.test.ts`, `prov/raderingslista.ts`, `prov/raderingslista.test.ts`, `prov/schema-person.test.ts` | Tabellen i listorna, och ordningen `[65, 67]` | 45 | proven |

**En rad är en bild av en filmdealer i ett ankare, bredvid dockans ruta.**
- **Fast utom granskningen.** En ny bild är en ny rad, så samma ankare kan ha flera. Vilken som gäller avgör koden i 6.8-F2.
- **Dealern är av slaget film**, med samma nyckel som `film_clips`. Mål, ankare och kamera har samma gränser som där. Vilket mål ett ankare ska ha står i koden, inte i databasen.
- **Rörelsen, dess version och rutan, båda filerna och jobbet är alltid ifyllda.** Dockans ruta och bilden är aldrig samma fil.
- **Ingen fri text.** Därför ändras varken `erase_person` eller `person_texts_erased`.

**Personens gräns**

| Regel | Hur |
|---|---|
| En ny rad kräver en aktiv person, och filerna och rörelsen har dealerns person | Funktionerna `only_active_person` och `file_person_follows_dealer` ur `062`, som de är |
| Ingen delad fil, och ingen fil ur paketets rörelser hos en persons dealer | En egen funktion med samma villkor och samma regelnamn som i `067` |
| Båda filerna ligger i det privata lagret (`film_anchor_images_private`) | Samma egna funktion. Då kan de aldrig nå en spelare |
| Dealern får sin person: ankarbilden har ingen fil ur paketet, och det som är gjort ur dealerns rörelse hör till en dealer med samma person | En egen utlösare på `studio.dealers`, prövad vid commit. Den i `062` och den i `067` känner inte tabellen |
| Raderingen tar båda filerna | Delarna `anchor_dock` och `anchor_image` i vyn `dealer_files` |

**Varför egna funktioner:** i en ny databas körs `065` före `067`, så spärrarna därifrån finns inte än. I molnet körs den efter. Namnen är egna, så att filen går in i båda ordningarna och ger samma databas.

**Avvikelse från förplanen:** kolumnen `table_shape` är tillagd. Klippen har den, och byter bordet form ska allt filmas om. Utan den ser en gammal ankarbild giltig ut. `studio.purchases` ändras inte.

**Lämnas till senare:** läsa och skriva rader, när en bild är för gammal och vad `light` heter (6.8-F2), jobbet och skärmen (6.8-2), köpet (6.8-4).

## 2. Det ägaren ser

Inget, och inget nytt går att öppna. På den egna datorn: `node verktyg/prov.ts grund/databas`.

## 3. Dörrar

Inga dörrar i `package.json` ändras. `SUMMOR` och `MATRIS` får rader. Så här ser raden ut för den som läser den:

```ts
type Ankarbildrad = {
  id: string; dealer_id: string; dealer_kind: 'film';
  anchor: string; anchor_version: string;
  seat: number | null; hand: number | null; card: number | null; direction: 'ut' | 'in' | null;
  camera: string; table_shape: string; light: string;
  motion_id: string; motion_version: number; motion_frame: number;
  dock_asset_id: string; image_asset_id: string; job_id: string;
  review: 'pending' | 'approved' | 'rejected'; reviewed_by: string | null; reviewed_at: Date | null; created_at: Date };
```

| Roll | Får |
|---|---|
| `studio` | Läsa, och ändra `review`, `reviewed_by`, `reviewed_at` |
| `dealerworker` | Läsa, och lägga till allt utom de tre |
| `webb`, `spelserver`, `lasning` | Inget |

## 4. Prov

Inga prov flyttas ur de gamla repona: de har ingen sådan tabell. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `schema-ankarbild` (nytt) | Ett fall per regel i en tabell, bland dem en docka som dealer. Bara granskningen går att ändra. **S** En publik fil nekas. **S** Fel eller glömt märke nekas. **S** Dealern får inte sin person när ankarbilden har paketets fil, i båda ordningarna, eller när en annan dealers ankarbild är gjord ur dess rörelse, om inte båda får den i samma transaktion |
| `roller-matris`, `roller-nekas` (ändrade) | **S** Bara `studio` och `dealerworker` når tabellen. Bara `studio` granskar, bara `dealerworker` lägger till. Båda skrivningarna som sin riktiga roll |
| `filslag` (ändrat) | De två kolumnerna nekar en delad fil och paketets fil, och raderingen svarar inte klart förrän båda är borta. Fallet där `067` stannar på gamla rader gäller bara tabellerna som `067` vaktar |
| `raderingslista` (ändrat) | Tre rader i listan. `[65, 67]` i `SENARE_AN` bygger databasen i molnets ordning och jämför funktioner, vyer, utlösare och regler med en ny |
| `schema-person`, `schema-baslinje` (ändrade) | En person som raderas får ingen ny ankarbild. Vyn har de två delarna. Nycklar utan index har ett skäl |

Eftersom den påhittade personen får två filer till körs hela `grund/databas`, och `grund/filer` och `innehall/personer`, som läser vyerna.

## 5. Beroenden och `granser.json`

Inga nya beroenden. En rad sist bland `studio`-raderna: `studio.film_anchor_images`, ägare `innehall/filmklipp`, inga läsare.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `databasfilen` | `schema/065-ankarbilder.sql`, `roller/`, `schemakrav.ts`, `LAS-MIG.md`, `granser.json` och proven `schema-baslinje`, `roller-matris`, `roller-nekas` | Inget. Skriver SQL-filen, rättigheterna och summan **först av allt** |
| `proven` | Proven `schema-ankarbild`, `hjalp-person`, `filslag`, `raderingslista` (två filer), `schema-person` | SQL-filen. Skriver fallen ur avsnitt 1 och 3 under tiden |

## Till ledaren

- **Ordningen mot andra databasfiler:** `065` ersätter vyn `studio.dealer_files`. Ersätter en annan fil samma vy (`068`, tagningar, dockbyggen) ska den ha med ankarbilderna. Går `068` in i molnet före `065` och ersätter vyn, skriver `065` över den: säg till, så tas dess tabeller med här och raden i `SENARE_AN` blir `[65, 68]`.
- **Körningen i molnet:** ingen kod på `main` läser tabellen än. `verktyg/utrullning.ts` läser installationens plan före en ny spelserver, så `065` körs i molnet före nästa utrullning av den.
- **6.8-2:** raden säger inte vilken docka rutan visar. Koden ska kräva att dockan och filmdealern har samma person, annars blir en bild av personens docka kvar efter raderingen. Samma sak gäller dockans film i 6.4-3.
- **6.8-F2:** filernas slag är inte bestämt i förplanen. Förslag: `filmklipp`, som resten av filmens underlag.
