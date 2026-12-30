# F14: paketintaget

**Slutsats:** ett kommando i `innehall/rorelser` som läser ett uppackat rörelsepaket, prövar det och skriver `paket/lista.json` och `paket/kvitto.ts`. `lasSpar` ger klippens rutor som F13:s `Spar`. Omkring 1 480 rader med prov (skattat), utöver de två skrivna filerna. Inget nytt beroende och ingen ändring i `granser.json`. Beställningen är [rorelsepaketet.md](../../rorelsepaketet.md), avsnitt 3.

## 1. Innehåll

| Fil i `innehall/rorelser/` | Gör | Rader | Del |
|---|---|---:|---|
| `paket/format.ts` | Typerna för listan och kvittot, teckenregeln, `rutaUr` (bara formatets fält), `ankarversion`, `rutavtryck` | 110 | 1 |
| `paket/las.ts` | Läsaren för schema 1: manifest, underlag och spår till ett `Paket` i minnet. Strömmat avtryck av en fil | 130 | 1 |
| `package.json` | Fyra nya dörrar | 5 | 1 |
| `paket/mp4.ts` | Lådhuvuden och tabeller i en film. Läser aldrig `mdat` | 80 | 2 |
| `paket/kontroll.ts` | Steg 2: prövar paketet, en film i taget | 110 | 2 |
| `paket/tolka.ts` | Steg 3: tabellen från id till handling och mål. Enda filen som känner namnskicket | 60 | 2 |
| `paket/rader.ts` | Steg 4 och 5: skarvar, segment, kortets följder, poser, jämförelsen mot `MATT` och `kortplats()` | 130 | 3 |
| `paket/spar.ts` | `lasSpar`: ett klipps rutor, och kedjan till en hel giv | 90 | 3 |
| `ta-in.ts` | Kommandot, namnlistan, skillnaden mot repots lista, och skrivningen | 170 | 4 |
| `paket/lista.ts` | Listan med rätt typ: JSON-filen och en typ, inget annat | 5 | 4 |
| `paket/lista.json`, `paket/kvitto.ts` | Skrivs av kommandot i hopsättningen, aldrig för hand. En rad per film | – | 4 |
| `LAS-MIG.md` | Så tas ett nytt paket in, och namnlistans form | 30 | 4 |
| `prov/` | Avsnitt 4 | 560 | 1–4 |

`mp4.ts`, `rader.ts` och `lista.ts` står inte i beställningen. De två första håller `las.ts` och `ta-in.ts` korta, och den tredje gör att typen sätts på ett ställe.

**Regler som beställningen lämnar öppna**

- **Mapp och nivå är två fält:** `mapp` är första ledet i `fil` (för en del: källans), och `niva` är siffran i `L<siffra>` eller saknas. Kvittot räknar per mapp.
- **Lagt kort:** en följd som slutar före filmens sista ruta. **Övertaget kort:** kortet ligger plant på filten redan i följdens första ruta. Platsen är den kortplats som är inom 0,1 mm. Finns ingen skrivs ingen plats, och kortet räknas som avvikelse. Provat på paketet: längsta träffen är 0,07 mm, och varje lagt kort får en plats.
- **Kvittot räknar olika landningsbilder**, inte filmer, så att samma kort i sju filmer är ett. Parkerade klipp räknas med. Talet kan därför skilja sig från underlagets.
- **Kortet lämnar skon** i den första rutan där det är mer än 5 cm från sitt läge i dragets första ruta. Det är gränsen som `kontroll.ts` redan har för nästa kort.
- **Två filmer med samma avtryck nekas**, eftersom avtrycket är nyckeln. En sökväg som går ut ur mappen nekas också.
- **Inga fel släpps igenom som de är.** Fel från `JSON.parse`, filsystemet och `RegExp` bär text ur källan. Kommandot fångar allt och säger bara steget, filmens tolv tecken, kategori och ankare. Träffar namnlistan kategorin eller ankaret visas bara de tolv tecknen. Ett oväntat fel ger steget och felets klass, utan stack.
- **En träff på namnlistan** säger vilket fält, aldrig strängen. En rad i namnlistan som inte går att läsa nämns med sitt radnummer.
- **Skrivningen** görs först när allt är prövat i minnet. Slutkoder som i `innehall/bord/ta-in.ts`: 0 lika eller skrivet, 1 skiljer, 2 nekat.

**Lämnas till senare:** grafen, kedjorna och täckningen (F15), kravet att varje handling finns i `HANDLINGAR` (F15), `kravs` och `Ankare` i schemat (F15a), filmerna på provsidan (4a), spåret på dockan (F10), fillagret (F16) och hand 3 och 4 (5c).

**Blir det större än 1 500 rader** flyttas jämförelsen väg för väg till F15, som har grafen. Då skriver kommandot antal tillkomna och borttagna rader och ändrade ankarversioner.

## 2. Det ägaren kan se

Ingen ny skärm. Den kommer i 4a. På datorn som har paketet, från repots rot:

```
node innehall/rorelser/ta-in.ts <mapp med uppackat paket>
```

Den svarar "Inget skiljer." när listan i repot är det paketet. Annars räknar den upp vad som tillkommit, försvunnit och ändrats, utan filnamn. `paket/kvitto.ts` går att läsa: antal per kategori och mapp, otolkade rader, och hur väl korten stämmer med bordet.

## 3. Dörrar

`exports` får `./paket/format`, `./paket/lista`, `./paket/kvitto` och `./paket/spar`. Allt annat är internt.

```ts
// ./paket/format   (alla fält readonly)
type Mal = { plats?: Plats; hand?: HandNr; kort?: number; riktning?: 'ut' | 'in' };
type Pos = { ankare: string; mal?: Mal; version: string };
type Skarv = [forsta: number, sista: number, pos: string];
type Kortfoljd = { rutor: [forsta: number, sista: number]; tar?: KortId; lagger?: KortId };
type Rad = {
  avtryck: string; kategori: string; mapp: string; niva?: number;
  fran: string; till: string; rutor: number;                 // fran och till är nycklar i poser
  handling?: string; mal?: Mal; ur?: string; start?: number;
  skarvar?: Skarv[]; segment: string[]; kort?: Kortfoljd[];
};
type Lista = { bilderPerSekund: number; bild: { bredd: number; hojd: number }; poser: Record<string, Pos>; rader: Rad[] };
type Kvitto = {
  paket: string; schema: number; version: string; underlag: Record<string, string>; basdocka: string;
  bilderPerSekund: number; bild: { bredd: number; hojd: number };
  kodning: { profil: number; niva: number }; farg: { primarer: number; overforing: number; matris: number; fulltOmfang: boolean };
  filmer: number; perKategori: Record<string, number>; perMapp: Record<string, number>; otolkade: number;
  uppgivet: Record<string, number>;                          // manifestets antal, avskrivet
  spar: { poster: number; utanFilm: number; medMottagare: Record<string, number>; utanMottagare: Record<string, number> };
  bordet: { matt: string; kort: number; utanfor: number; storstaMm: number; kamerafalt: string[] };
  namnlista: boolean;
};
function ankarversion(ruta: Ruta): string;                   // 16 tecken
function rutavtryck(bilder: readonly number[]): string;      // 12 tecken

// ./paket/lista och ./paket/kvitto
const LISTA: Lista;
const KVITTO: Kvitto;

// ./paket/spar
type Paketspar = {
  klipp(avtryck: string): Spar;
  /** Klipp i ordning, från skon till skon. Skarvrutan räknas en gång. Handbytet är dragets sista ruta. */
  helGiv(kedja: readonly string[], ny: NyRorelse): Rorelse;
};
function lasSpar(mapp: string, lista: Lista, kvitto: Kvitto): Promise<Paketspar>;
```

`lasSpar` nekar en mapp vars manifest eller underlag har andra avtryck än kvittot, och en kedja där två klipp inte möts i samma bild. Id och namn på rörelsen kommer från den som anropar.

`paket/format.ts` och `paket/spar.ts` läser Node-moduler. Kod i webbläsaren tar därför bara typerna därifrån (`import type`). `paket/lista.ts` och `paket/kvitto.ts` går att läsa i webbläsaren.

**Interna namn som delarna delar:** `lasPaket(mapp): Promise<Paket>` och `filavtryck(sokvag): Promise<string>` i `las.ts`, `provaPaket(paket): Promise<Pick<Kvitto, 'kodning' | 'farg'>>` i `kontroll.ts` (kastar `Paketfel`), `tolka(id): { handling: string; mal?: Mal } | null` och `tolkaFilm(film, poser)` med samma svar i `tolka.ts`, `raderUr(paket): { lista: Lista; bordet: Kvitto['bordet'] }` i `rader.ts`. `Paket`, `Paketfilm` och `Paketfel` ligger i `las.ts`, för de bär paketets id och sökvägar och får inte nå en dörr.

## 4. Prov

Inga prov flyttas ur de gamla repona (0 fall): paketets egen kontroll är Python med fasta antal och körs aldrig. Alla är nya. Minipaketet, `prov/minipaket.ts`, byggs i en tillfällig mapp med påhittade id:n, riktiga lådhuvuden och spår räknade ur `provspar.ts`. Det tar ändringar som argument, så att varje prov säger vad det bryter.

| Fil i `prov/` | Visar | Del | Fall (skattat) |
|---|---|---|---:|
| `paketformat.test.ts` | Versionen ändras inte av ett okänt fält, av nycklarnas ordning eller av 0,01 mm, men av 1 mm. Lika bilder ger lika rutavtryck | 1 | 5 |
| `paketkontroll.test.ts` | Nekas, vart och ett för sig: fel avtryck, okänt schema, annan färgmärkning, en låda `stss`, en låda `ctts`, fel antal bilder, fel bildfrekvens, fel antal poster i spåret, en bild utan post, en skarv som inte möts, en sökväg ut ur mappen. Ett helt paket går igenom | 2 | 13 |
| `tolka.test.ts` | Varje rad i tabellen, posens mål för ett kort som börjar i A3, och ett okänt id från vilan till vilan som inte blir `vila` | 2 | 5 |
| `rader.test.ts` | En pos i tre rutor är ett intervall. `tar` och `lagger` får rätt plats. En flyttad kortplats räknas som avvikelse och stoppar inte. En ny mapp ger ingen nivå | 3 | 7 |
| `paketspar.test.ts` | Bara formatets fält följer med. Drag, kort och hem blir en hel giv som `provaRorelse` och `flyttaKort` godtar. Tre delar och två hela filmer ger samma rutor. Fel paket och fel kedja nekas | 3 | 6 |
| `ta-in.test.ts` | Hela vägen: skriver, säger sedan "Inget skiljer.". Ett andra paket med andra antal, ny kategori, mapp, ankare, nyckel i `antal`, bildfrekvens och storlek går igenom. Ett planterat namn i id och filnamn finns inte i listan, kvittot, utskriften eller ett fel. En träff på namnlistan nekas och skriver inget. En trasig manifestfil visar ingen text ur filen | 4 | 8 |
| `lista.test.ts` | Den incheckade listan: varje `ur` finns, skarvarna möts, kvittots antal är listans, inga okända fält, högst 1 MB. Kvittot har ingen avvikelse mot bordet, och namnlistan är körd | 4 | 6 |

Inget prov nämner ett antal ur paketet. `lista.test.ts` är rött tills hopsättningen har kört kommandot, och det är meningen.

**Hopsättningen, på det riktiga paketet:** kommandot med `--skriv` och namnlistan, sedan utan `--skriv`. Kvittots tal stäms av mot underlagets avsnitt 1 till 3. Varje spelarkort i listan sätts ihop till en hel giv och går genom `provaRorelse`, och ett kort 1 per plats genom `flyttaKort`. Utfallet skrivs i kvittot, utan id:n och utan filnamn. Uppmätt tid och minne skrivs också.

## 5. Beroenden och gränser

- Inget nytt paket. Node: `crypto`, `zlib`, `fs`, `readline`. `@scout/innehall-bord` finns redan i `package.json`.
- `granser.json` ändras inte. Raden för `paket/lista.json` är inne (F14a).
- F13:s filer ändras inte.

**Till ledaren**

- `paket/format.ts` bär ankarversionen, som beställningen säger, och läser därför `node:crypto`. Behöver webbläsaren räkna en version själv flyttas funktionen då till en egen fil.
- Dokumenten som blir inaktuella (underlagets avsnitt 4) rörs inte här. De hör till en egen dokument-PR.

## 6. Delar

| Del | Skriver i `innehall/rorelser/` |
|---|---|
| 1 formen | `package.json`, `paket/format.ts`, `paket/las.ts`, `prov/minipaket.ts`, `prov/paketformat.test.ts` |
| 2 kontrollen | `paket/mp4.ts`, `paket/kontroll.ts`, `paket/tolka.ts`, `prov/paketkontroll.test.ts`, `prov/tolka.test.ts` |
| 3 raderna | `paket/rader.ts`, `paket/spar.ts`, `prov/rader.test.ts`, `prov/paketspar.test.ts` |
| 4 kommandot | `ta-in.ts`, `paket/lista.ts`, `paket/lista.json`, `paket/kvitto.ts`, `LAS-MIG.md`, `prov/ta-in.test.ts`, `prov/lista.test.ts` |

Del 1 skriver först av allt typerna i `format.ts` och `las.ts`, och sedan minipaketet. De andra läser dem och börjar med det som inte kräver minipaketet: lådläsaren och tabellen (2), räkningen på `provspar.ts` (3), namnlistan och skillnaden (4). Del 4 skriver en tom lista och ett tomt kvitto så att typerna går att pröva; hopsättningen byter dem.
