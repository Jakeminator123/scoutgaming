# 6.1-1: spara scenen

**Slutsats:** omkring 2 300 rader med prov (skattat; förplanen sade 1 200) i tre delar. I steg 4 får scenen ett namn och *Spara* och *Ångra*. Sparar två flikar samma scen får den andra krocken och väljer själv. Scenen ligger i *Dina scener*. **Ingen databasfil:** `studio.scenes` har redan namn, utkast, revision och läge, och rollen `studio` får ändra dem (läst i 001, 062 och rollfilen). Nummer 071 går tillbaka. Inget yttre beroende, inget i molnet.

**Två commits:** först bara `innehall/scener` med prov (det ändrade kontraktet), sedan resten.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/scener/format.ts`, `kontroll.ts`, `ur-rad.ts`, `lagring.ts`, `LAS-MIG.md` | Utkastets form och de fyra nya dörrarna, avsnitt 3 | 260 | A |
| `ytor/studio/scenrutter.ts` (ny) | Kontraktet mellan rutterna och webbläsaren | 30 | A |
| `ytor/studio/app/api/scener/` (ny): `indata.ts` och fyra rutter med `route.ts` och `rutt.ts` | `POST scener`, `PUT scener/[scen]`, `GET scener/[scen]/sparad`, `POST scener/[scen]/lage` | 160 | A |
| `ytor/studio/scenadress.ts` (ny) | Scenens plats i adressen, ren kod | 30 | A |
| `4-gra-studio/spara.tsx`, `krock.tsx` (nya) | Raden överst: namn, *Spara*, *Ångra*, *Dina scener*. Krocken under den | 320 | B |
| `4-gra-studio/utkast.ts`, `sparforsok.ts` (nya) | Regeln för krocken, och försöket att spara. Utan React | 180 | B |
| `4-gra-studio/gra-studio.tsx` | Fyra rader: två importer, `<Spara …/>` överst, och `medScenen(…)` runt adressen | 4 | B |
| `delar/posta.ts` | `PUT`, och kroppen i ett nej. Båda är valfria fält, så inget anrop ändras | 8 | B |
| `texter/spara.ts` (ny), en rad i `texter/studio.ts` | Orden. Steg 4 säger inte längre att det kommer att gå att spara | 50 | B |
| `app/(studion)/bibliotek/scener/` (ny): `page.tsx`, `scenkort.ts`, `lagg-undan.tsx` | *Dina scener*, och *Undanlagda* under | 220 | C |
| `delar/utkastbild.tsx` (ny) | Bilden ritas ur valen: rummet eller färgen, och bordet i sin färg. Krocken använder samma | 50 | A |
| `texter/scener.ts` (ny), `sidor.ts` | Orden, och en rad sist i listan över sidor | 45 | C |
| `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Beskrivningarna, och raden i *Uppmätt tid för studion* | 60 | C |
| Prov | Avsnitt 4 | 880 | A, B, C |

**Avgöranden**

1. **Utkastet är samma korta koder som i adressen:** dealer, bakgrund, bord, sko och slask. En filmdealer står som sitt id, så raderingen av en person hittar utkastet som i dag. Steg 4 har inget val av stol, så stolen är inte med.
2. **Adressen bär `scen=<id>.<revision>`,** alltså sparningen som valen bygger på. Utan revisionen hade en omladdning av en gammal flik skrivit över det nya utan att säga något. Stämmer den inte räknas varje skillnad som en krock. Namnet står aldrig i adressen. Fliken minns scenen i en egen nyckel bredvid `minnet.ts`.
3. **Val i adressen utan `scen` är en ny scen.** *Kopiera länken* är oförändrad, så mottagaren får en egen kopia som inte är sparad.
4. **`spara.tsx` hämtar scenen själv,** med `GET scener/[scen]/sparad`. Då rörs varken `page.tsx`, `valen.ts` eller `utbud.ts`, som andra led skriver nära. Rutten är ny mot förplanen. Den har en egen mapp, för `rutt.ts` säger en metod per mapp. Tills svaret kommit är *Spara* låst.
5. **Samma innehåll är aldrig en krock.** Då skrivs inget och revisionen står still: två tryck eller ett tappat svar ger en sparning. En ny scen behåller sitt id tills servern har sagt ja.
6. **Krocken har två delar,** *Namn* och *Utseende*. Bara det som båda har ändrat kräver ett val. Har de ändrat var sin del sparas båda direkt, en gång, och raden säger det. Utkastet ändras först när allt är valt.
7. **Läget räknas ur raderna.** *Utlagd*: scenen har en låst version och minst ett bolag har den. *Ändrad sedan sist*: dessutom skiljer sig utkastet från `utlagt`, som är det utkast som senast lades ut. 6.1-2 skriver `utlagt` i utkastet, och varje sparning bevarar det. Ett nytt namn räknas också, se 13.
8. **Ofullständig** går först: något i utkastet går inte att välja längre, eller *Film* är valt utan filmdealer. Kortet säger vad. Täckning, rättighet och filer i den låsta versionen prövas av 6.1-2.
9. **En scen som låstes utanför studion har inget utkast.** Kortet och länken till steg 4 räknas då ur den låsta versionens bord och bakgrund, på namnet. Den är aldrig *Ofullständig*.
10. **Lägg undan en utlagd scen** kräver ett ja, och rutan säger följden: bolagen kan inte välja den i nya spel, och spel som visar den fortsätter. Ett utkast läggs undan direkt. Revisionen ändras inte, så en öppen flik får ingen falsk krock.
11. **En scen får inte heta som en person i listan** (`personens_namn`), som för dealrar i 6.3-5. Vid namnfältet står förplan 6-2:s ord: *Namnet syns för spelare och finns kvar i spelens adresser. Välj ett annat.* Ett nej och inte bara en varning, för raderingen når bara scener som har visat personen eller vars utkast nämner dealern.
12. **Låsen:** personen och dealern delat, sedan scenens rad, sist kontot. Ingen rad i journalen, för utkast journalförs inte.
13. **Ett nytt namn på en låst scen väntar i utkastet** (`namn`), efter granskningen. Chefen och bolagen läser kolumnen `label`, och *Nytt spel* föreslår den som spelets namn. Regeln gäller varje scen med en låst version, också en som inget bolag har. Då går startinnehållet att köra igen efter ett namnbyte.

**Avvikelse:** mappen heter `bibliotek/scener`, inte `bibliotek/[slag]`. `skyddadSida` och `sidor.ts` kräver en fast adress. Adressen blir densamma, och nästa slag får en egen mapp.

**Lämnas:** *Lägg ut*, `sparaScenversion` och steg 5 (6.1-2), en bild tagen ur scenen (6.1-4), egen bakgrund och eget bord (6.1-5), vägen från studions första sida (6.7-8), att radera en scen, och en varning när man stänger fliken med ett namn som inte är sparat.

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4860`, logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4860/studio/4-gra-studio`.

1. Välj bakgrund och bord, skriv ett namn och tryck *Spara*. Ladda om: allt är kvar.
2. Tryck *Dina scener*: kortet har bild, namn och *Utkast*. *Öppna* går tillbaka till scenen.
3. Byt bord och tryck *Ångra*: det sparade är tillbaka.
4. Öppna scenen i två flikar, byt till olika bord och spara i båda. Den andra visar *Ditt* och *Det sparade* bredvid varandra, och *Spara* är låst tills du har valt.
5. *Lägg undan* och *Ta tillbaka* på kortet.

Med `--med-spel` finns också scener som är utlagda. Allt går med tangentbord och på 390 punkter.

## 3. Dörrar

```ts
// @scout/innehall-scener/format (läggs till)
export type Scenutkast = { readonly dealer: string; readonly bakgrund: string; readonly bord: string; readonly sko: string; readonly slask: string };
/** `utkast` är null för en scen som låstes utanför studion. */
export type Sparadscen = { readonly id: string; readonly namn: string; readonly utkast: Scenutkast | null; readonly revision: number };
/** `last` är den senaste låsta versionen, med namnen på bordet och bakgrunden. `dealer` är en filmdealers id, annars null. */
export type Scenpost = Sparadscen & {
  readonly lage: 'utkast' | 'utlagd' | 'andrad'; readonly undanlagd: boolean;
  readonly last: { readonly slag: Dealerslag; readonly dealer: string | null; readonly bord: string; readonly bakgrund: string } | null;
};
export type Sparsvar = { readonly utfall: 'sparat' | 'oforandrat' | 'krock'; readonly scen: Sparadscen };   // vid krock: det sparade
// @scout/innehall-scener/kontroll (läggs till)
export function provaUtkast(v: unknown): readonly string[];        // exakt fem koder
// @scout/innehall-scener/lagring (läggs till). Bara rollen studio. skapaScen och alla andra är oförändrade
export function skapaUtkast(tx: Tx, ny: { sceneId: string; namn: string; utkast: Scenutkast; skapadAv: string; nu: Date }): Promise<Sparsvar>;
export function sparaUtkast(tx: Tx, val: { sceneId: string; namn: string; utkast: Scenutkast; expectedRevision: number; nu: Date }): Promise<Sparsvar>;
/** Nyast först. Med id:n bara de scenerna. En raderad scen är aldrig med. */
export function lasScenposter(db: Las, sceneIds?: readonly string[]): Promise<readonly Scenpost[]>;
export function sattScenlage(tx: Tx, val: { sceneId: string; undanlagd: boolean }): Promise<'sparat' | 'oforandrat'>;

// ytor/studio/scenrutter.ts
export type NyScenfraga = { id: string; namn: string; utkast: Scenutkast };
export type Sparfraga = { namn: string; utkast: Scenutkast; revision: number };
export type Scensvar = { scen: Sparadscen };                                    // 200
export type Krocksvar = { kod: 'krock'; scen: Sparadscen; begaran: string };    // 409
export type Lagesfraga = { undanlagd: boolean };                                // svaret har samma form
// ytor/studio/scenadress.ts
export type Scenpekare = { readonly id: string; readonly revision: number };
export function lasPekaren(fraga: URLSearchParams): Scenpekare | null;
export function scenlank(val: Scenval, pekare: Scenpekare | null): string;      // "?dealer=…&scen=<id>.<revision>"
// 4-gra-studio/utkast.ts. bas är null när den är okänd
export type Utkast = { readonly namn: string; readonly val: Scenval };
export type Del = 'namn' | 'utseende';
export function jamka(bas: Utkast | null, mitt: Utkast, sparat: Utkast, val?: Partial<Record<Del, 'mitt' | 'sparat'>>):
  { utkast: Utkast; krockar: readonly Del[]; kvar: readonly Del[] };
// delar/utkastbild.tsx
export function Utkastbild(p: { utkast: Scenutkast; utbud: Utbud }): ReactNode;
```

`skapaUtkast` är en dörr mer än i dorrar-6: `skapaScen` tar inget utkast, och svarar `inaktuell` utan att säga vad som är sparat.

| Rutt | Rätt (alla `skyddad()`, scout, utvecklare) | Nej utöver 401 `ej_inloggad` och 403 `nekad` |
|---|---|---|
| `POST scener`, `PUT scener/[scen]` | `innehall.skriva` | 409 `krock` med det sparade, 409 `personens_namn`, 404 `saknas`, 422 `ogiltigt` för en trasig kropp och för en dealer som inte går att välja |
| `GET scener/[scen]/sparad` | `innehall.lasa` | 404 `saknas`, samma för okänd, raderad och fel form |
| `POST scener/[scen]/lage` | `innehall.skriva` | 404 `saknas`, 422 `ogiltigt` |

## 4. Prov

**Ur det gamla repot: 6 fall.** `scene-edit.test.mjs`, fem fall: fyra blir provet av `utkast.ts`, och det om scenens identitet och 409 provet av `sparforsok.ts`. `scene-editor-browser.test.mjs` blir klickfallet. Resten är nya. **S** = ska ses falla en gång.

| Var | Vad | Fall | Del |
|---|---|---:|---|
| `innehall/scener/prov/utkast.test.ts` (ny, databas) | **S** Fel revision ger krock med det sparade, och raden är orörd. Samma sak igen ger `oforandrat`. **S** En utlagd scen: bara utkastet ändras, den låsta versionen och det bolaget läser är lika före och efter, läget blir `andrad`, och `utlagt` bevaras. Tomt namn, 121 tecken, trasigt utkast, okänd, pensionerad och raderad dealer och en persons namn nekas utan att något skrivs. Listan: ordning, undanlagd, raderad inte med. *Lägg undan* och tillbaka, och bolagets val följer med. `webb` nekas (`42501`) | 8 | A |
| `innehall/scener/prov/utkast-samtidigt.test.ts` (ny, två anslutningar) | **S** Två sparar på samma revision: en sparning och en krock. En sparning som väntar på raderingen av dealerns person nekas | 2 | A |
| `prov/klick/startat/studion/scenrutterna.test.ts` (ny, databas, utan webbläsare) | **S** Utloggad, spelare, två bolagskonton och en chef får samma nej för en scen som finns och en som inte finns, med ett avtryck av tabellerna före och efter. Två samtidiga tryck ger en scen och en sparning. Varje nej i tabellen ovan. Namnet står varken i ett nej eller i loggen | 4 | A |
| `ytor/studio/prov/rutter.test.ts`, `prov/scenadress.test.ts` (ny) | Kropparna har exakt sina fält, och namnet kommer ut rensat. Pekaren fram och tillbaka, och en trasig ger null | 2 | A |
| `4-gra-studio/prov/utkast.test.ts`, `sparforsok.test.ts` (nya) | De fem gamla fallen, okänd bas, tappat svar med samma id, två tryck ger en fråga, och varje nej har sin mening | 10 | B |
| `bibliotek/scener/prov/scenkort.test.ts` (ny), `prov/sidor.test.ts` | Ett fall per läge, en scen utan utkast, länken, och åtta sidor i stället för sju | 5 | C |
| `studion.test.ts`, stegen i `scenerna.ts` (ny) | Avsnitt 2, steg 1 till 4, med tangentbord, två flikar och 390 punkter. Väntar på text och val, aldrig på 3D-scenen eller en tid. Under 10 sekunder: budgeten är 200 och raderna summerar till 178,7 | 1 | C |

**Körs lokalt:** typer, lint, gränser, form, `node verktyg/repo.ts`, `node verktyg/prov.ts` för `ytor/studio` och `innehall/scener`, och de tre nya filerna mot en databas, en i taget. Klickstegen provas mot startprogrammet på port 4860.

## 5. Beroenden och gränser

Ingen ändring i `granser.json`, någon `package.json` eller låsfilen. `innehall/scener/lagring.ts` får redan läsa `studio.dealers` och `publish.operator_scenes`. Personernas namn läses genom dörren `lasPersoner`, inte ur tabellen.

## 6. Delar

**A skriver dörren först av allt,** innan något annat: typerna i `format.ts`, `scenrutter.ts`, `scenadress.ts` och `delar/utkastbild.tsx`. B och C läser dem och väntar inte på resten.

| Del | Skriver | Läser |
|---|---|---|
| **A: dörrarna och rutterna** | `innehall/scener`, `app/api/scener`, de fyra filerna ovan, `prov/rutter.test.ts`, `scenrutterna.test.ts` | Inget |
| **B: steg 4** | `4-gra-studio`, `delar/posta.ts`, `texter/spara.ts`, `texter/studio.ts` | A:s dörr |
| **C: Dina scener och klickfallet** | `bibliotek/scener`, `sidor.ts`, `texter/scener.ts`, `prov/sidor.test.ts`, klickfallet, `LAS-MIG.md` i `ytor/studio` och `prov/klick` | A:s dörr |

**Ord som klickfallet letar efter,** och som B skriver exakt så: fältet *Scenens namn*, knapparna *Spara* och *Ångra*, länken *Dina scener*, beskedet *Sparat*, rubriken *Scenen har ändrats i en annan flik*, och i varje del valen *Ditt* och *Det sparade*. C skriver klickfallet mot orden och kör det när B är klar. Hinner C inte före, körs det i slutkontrollen.

## 7. Till ledaren

1. **6.1-2 behöver två saker som inte finns.** `sparaScenversion` ska skriva `utlagt` och `label` och ta bort `namn` ur utkastet, i samma transaktion som versionen. Läggs en av startinnehållets fyra scener ut med ett nytt namn stannar startinnehållet nästa gång, för `skapaScen` jämför namnet. Och koderna i utkastet, till exempel `venedig`, ska bli rader i databasen: id:na räknas i dag av `fastId` i dealerworkern, som studion inte får läsa. Skon och slasken i databasen har dessutom andra namn än valen i steg 4.
2. **Delade filer:** `prov/klick/startat/sidan/start.test.ts` (en rad: studion har åtta sidor), `gra-studio.tsx` (fyra rader), `sidor.ts` och `studion.test.ts` (en rad och ett fall sist), `posta.ts`, `texter/studio.ts` (en rad), `LAS-MIG.md` i `ytor/studio` och `prov/klick`.
3. **En ny provfil i `prov/klick/startat/studion`** körs av `klick-studion`. Den flyttar inget i `startat/sidan`.
4. **En person som läggs till efter scenen, med samma namn,** stoppas först nästa gång scenen sparas. Samma lucka står för dealrar i planen för 6.3-5.
5. **Raderingen av en person behöver en ny databasfil före 6.1-2.** `studio.erase_person` (068) tömmer i dag varje scen vars utkast nämner personens dealer. En utlagd scen som aldrig har visat personen försvinner då ur bolagens val för gott (kört mot en provdatabas). Töm bara utkastet och namnet när den senaste låsta versionen visar någon annan. Ta också bort `namn` ur utkastet i den sista satsen, som i dag bara byter `label`. Filen får inte byggas här: uppdraget undantar 062 till 070.
6. **Studions första skrivningar av scener i molnets databas** kommer när leveransen är utrullad. Förplanen, avsnitt 8, säger att det kräver ägarens ja om det inte redan är givet.
