# PR 4b: filmen i studion

**Slutsats:** omkring 1 380 rader med prov (skattat; förplanens rad säger 950), i tre delar. I steg 4 väljer man *Film* och sina egna filmer från datorn. Listan säger vad varje klipp är, och klippen delar kort över bordet med genomskinlig bakgrund. Ingen databasfil, inget yttre beroende, ingen uppladdning och ingen rutt.

**Efter bygget:** 2 388 tillagda rader med prov, utan låsfilen och kvittona (räknat). Uppgiftsfilen flyttades inte till 5b, trots gränsen i avsnitt 1: utan den går ägarens egna filmer aldrig att spela i följd, och `kortspar.ts` får ingen användare.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/filmklipp/format.ts` | Klippet med fälten ur fil `060`. Bara typer | 75 | A |
| `innehall/filmklipp/kontroll.ts` | Prövar ett klipp som kommer utifrån, och telefonens tak på 8 704 makroblock | 110 | A |
| `innehall/filmklipp/kortspar.ts` | Kortets fyra hörn i filmens rutor. Bara räkning | 80 | A |
| `innehall/filmklipp/foljd.ts` | Vilka klipp som möts, och ordningen de spelas i | 50 | A |
| `innehall/filmklipp/paketet.ts` | Känner igen en film ur rörelsepaketets lista på filens avtryck | 50 | A |
| `innehall/filmklipp/filmfil.ts` | Läser storlek, antal rutor och takt ur en MP4, i webbläsaren | 100 | A |
| `innehall/filmklipp/package.json`, `LAS-MIG.md` | Paketet och dess dörrar | 70 | A |
| `visning/scen3d/typer.ts`, `nyckel.ts`, `filmyta.ts`, `index.ts`, `LAS-MIG.md` | Masken: ett andra sätt för genomskinlighet, och hur det känns igen | 80 | B |
| `prov/klick/sida/ritad-film.ts`, `paketfilmen.ts`, `lista.ts` | Den ritade filmen kan ha mask under bilden | 30 | B |
| `ytor/studio/egna-klipp.ts` | Tar emot filerna, håller gränserna, säger vad varje klipp är. Utan React | 160 | C |
| `ytor/studio/spelplan.ts` | Klipp till led och kort i varje ruta. Ren kod | 80 | C |
| `ytor/studio/texter/film.ts` | Alla ord i rutan | 50 | C |
| `.../4-gra-studio/prova-film.tsx` | Rutan: välj filer, listan, *Spela*, *Spela alla*, *Töm bordet* | 130 | C |
| `dealerslag.ts`, `valj.tsx`, `gra-studio.tsx`, `scen.tsx`, `texter/gra-studio.ts`, `LAS-MIG.md` i `ytor/studio` | Valet *Docka* eller *Film*, och scenen till rutan. `scen.tsx` får högst åtta rader | 60 | C |
| Prov | Avsnitt 4 | 450 | alla |

**Avgöranden**

1. **Så vet listan vad klippet är,** i den här ordningen: en uppgiftsfil med samma namn (`klipp.mp4` och `klipp.json`), filens avtryck i paketlistan, och sist ett kort i filnamnet (`P4H1C1`, `P4C1`, `DC2`). Annars står det *Okänt klipp*. Det går att spela men lägger inget kort.
2. **Genomskinligheten läses ur filmens första bild:** grön bakgrund, eller bilden överst och masken under. Hittas ingendera säger raden det, och klippet spelas inte. Bara MP4. Casinos WebM-kopior nekas med en mening.
3. **Var filmen ligger:** ur uppgiftsfilen eller paketlistan. Har filmen kamerans proportioner fyller den hela bilden. Annars får den full höjd i mitten, och raden säger att platsen är gissad.
4. **Korten är sidans, aldrig filmens.** Studion har en fast lista med påhittade valörer. Ett kort läggs i släpprutan, också när filmen saknas, hänger eller är trasig. Är släpprutan okänd läggs det i klippets sista ruta. Dealerns andra kort ligger dolt tills det vänds.
5. **Bara klipp som möts spelas i följd:** samma ankare och version, samma generation, kamera och bordsform. *Spela alla* säger hur många som blev utanför. Ett klipp utan de uppgifterna spelas för sig, och korten ligger kvar till nästa.
6. **Gränser:** 24 klipp, 60 MB per film och 300 MB sammanlagt. Rutan säger det, och att klippen bara finns i den här fliken. En fil med samma namn byter ut den förra. Byte, *Ta bort*, *Docka* och en stängd sida släpper filmen ur minnet.
7. **Masken:** färgen i bilden är ritad på svart, som i casinos entré. De två halvorna läses en halv punkt innanför skarven, så att de aldrig blandas.
8. **Ett filnamn kan bära ett personnamn.** Det visas bara i rutan och hamnar aldrig i adressen, i konsolen eller i ett fel.

**Lämnas:** vad som saknas, och att klicka ett kort (5b). Lagringen (`lagring.ts`, 5a). En hel hand (6b). Uppladdning (6.3-F5). Insamlingens väg ur `insamlingslager.ts` och hålet i masken (6.5). Övertoning, se avsnitt 7. **Blir det över 1 500 rader** flyttas uppgiftsfilen till 5b.

## 2. Det ägaren ser

`node prov/klick/start.ts --filer <mapp med bord.glb> --bilder <mapp med rummens bilder> --port 4810`. Logga in med Scoutkontot som skrivs ut och öppna `http://localhost:4810/studio/4-gra-studio`.

- Välj *Film* under *Dealer* och tryck *Välj filmer*. Välj till exempel filmer ur rörelsepaketet.
- Listan säger *Kort 1 till plats 4*, *Går till skon* eller *Okänt klipp*, och varför en fil inte går att använda.
- *Spela* på en rad, eller *Spela alla*: dealern delar över det valda bordet, med den valda bakgrunden bakom. Korten ligger kvar.
- Byt rum och bord medan filmen går. Välj *Docka*: filmen och korten är borta.

## 3. Dörrar

```ts
// @scout/innehall-filmklipp: ./format, ./kontroll, ./kortspar, ./foljd, ./paketet, ./filmfil. Alla får nå webbläsaren.
type Genomskinlighet = 'gron' | 'mask';
type Filmklipp = {                                       // allt readonly
  id: string; dealer: string; handling: string;
  plats: Plats | null; hand: HandNr | null; kort: number | null; riktning: 'ut' | 'in' | null;
  fran: Ankare; till: Ankare;                            // Ankare ur innehall/rorelser/format
  tagning: { forsta: number; sista: number } | null;     // klippets rutor i tagningen
  rorelse: { id: string; version: number; forsta: number; sista: number } | null;
  handbyte: number | null; slappruta: number | null;
  metod: 'docka-filmad' | 'genererad-dockfilm' | 'genererad-ankarbild' | 'filmad-person';
  kvalitet: 'prov' | 'slutlig' | null;                   // bara för de genererade
  gjordUr: { klipp: string; satt: 'flyttat-kort' | 'baklanges' } | null;
  rutor: number; bilderPerSekund: number;
  bild: { bredd: number; hojd: number };                 // utan masken. Sparas i crop, med utsnittet
  utsnitt: { x: number; y: number; bredd: number; hojd: number };  // i kamerans punkter
  genomskinlighet: Genomskinlighet; generation: string; kamera: string; bordsform: string;
  rattighet: 'unclear' | 'cleared' | 'blocked'; granskning: 'pending' | 'approved' | 'rejected';
};                                                       // aldrig valör, person eller filadress
type Kortspar = { form: 1; bilderPerSekund: number; drag: readonly { nr: number; rutor: readonly (Fyrhorning | null)[] }[] };
type Uppgiftsfil = { klipp: Filmklipp; spar: Kortspar | null };

function provaKlipp(v: unknown): readonly string[];      // ./kontroll
function provaUppgiftsfil(v: unknown): readonly string[];
function overTaket(klipp: Pick<Filmklipp, 'bild' | 'genomskinlighet'>): boolean;
type Stodpunkt = { filmruta: number; rorelseruta: number };                             // ./kortspar
function kortsparUr(kort: readonly (Spelkort | null)[], takt: readonly [Stodpunkt, Stodpunkt], film: { rutor: number; bilderPerSekund: number }): Kortspar;
function kortIRuta(spar: Kortspar, nr: number, ruta: number): Fyrhorning | null;
type Motesklipp = Pick<Filmklipp, 'fran' | 'till' | 'generation' | 'kamera' | 'bordsform' | 'plats' | 'hand' | 'kort'>;
function motas(a: Motesklipp, b: Motesklipp): boolean;                                  // ./foljd
function iFoljd<K extends Motesklipp>(klipp: readonly K[]): { foljd: readonly K[]; utanfor: readonly K[] };
type Paketklipp = Motesklipp & Pick<Filmklipp, 'handling' | 'riktning' | 'rutor' | 'bilderPerSekund' | 'bild' | 'utsnitt' | 'genomskinlighet'> & { kortfoljder: readonly Kortfoljd[] };
function klippUrPaketet(avtryck: string): Paketklipp | null;                            // ./paketet, hämtas först när en fil väljs
type Filmfakta = { bredd: number; hojd: number; rutor: number; bilderPerSekund: number; jamnTakt: boolean };
function lasFilmfil(storlek: number, las: (fran: number, langd: number) => Promise<Uint8Array>): Promise<Filmfakta>; // ./filmfil

// @scout/visning-scen3d (ändras)
genomskinlighet: 'gron' | 'mask';                        // i Filmklipp. bild är utan masken
forbered(huvud: 0 | 1, bild: unknown, klipp: Filmklipp, gront: Gronmatt | null): void;  // SkapaFilmyta. null när filmen har mask
export { lasPunkter, videohuvud } from './filmkalla.ts';
export { matGront, matMask, TOLERANS } from './nyckel.ts';
function matMask(punkter: ArrayLike<number>, bredd: number): boolean;                   // nedre halvan är svart och vit

// ytor/studio
DEALERSLAG = [{ id: 'docka' }, { id: 'film' }];
Scen(val: { …som i dag; vidScen(uppspelare: Uppspelare | null): void });                // klar scen, och null när den stängs
```

## 4. Prov

Flyttade fall: **0**. Casinos prov av kortlagret prövar startade program och ett register med namn. Nya, omkring 43 fall. Köns 16 fall och hämtningens 7 är kvar oförändrade, också B15:s:

| Fil | Visar | Fall |
|---|---|---:|
| `innehall/filmklipp/prov/kontroll.test.ts` | Ett helt klipp godkänns. Varje regel ur `060` nekar för sig. Ett fält för valör nekas. Taket: 1152 × 960 går, 1728 × 972 med mask gör det inte | 7 |
| `.../prov/kortspar.test.ts` | 24 mot 30 bilder/s, första och sista rutan exakt, hörnens ordning som `kortHorn`, inget kort utanför klippet | 5 |
| `.../prov/foljd.test.ts` | Skarven kräver namn och version. Olika generation blandas aldrig. Resten räknas upp | 4 |
| `.../prov/paketet.test.ts` | En rad ur listan ger rätt mål, ankare och kort. Okänt avtryck ger null | 3 |
| `.../prov/filmfil.test.ts` | En MP4 byggd i minnet: `moov` först och sist, ojämn takt, avhuggen låda, WebM och delad (fragmenterad) fil nekas | 5 |
| `visning/scen3d/prov/filmyta.test.ts` | `matMask` mot grönt, brus och en svart bild. Byte mellan grön film och mask på samma huvud. De gamla fallen är kvar | 4 |
| `ytor/studio/prov/egna-klipp.test.ts` | De tre sätten att känna igen, gränserna, utbyte och *Ta bort* släpper filen, inget filnamn i ett fel | 6 |
| `ytor/studio/prov/spelplan.test.ts` | Korten beror bara på led och ruta, aldrig på filmen. Släpprutan, okänd släppruta, exakt skarvruta, insamlingen, och samma objekt när inget har ändrats | 5 |
| `prov/klick/startat/sidan/masken.test.ts` | I Chrome: bakgrunden syns där masken är svart, formen täcker där den är vit, och ingen rand vid halvornas skarv. En film med mask vars första bild aldrig kommer, och en som stannar mitt i: kortet ligger ändå på sin plats | 4 |

`valen.test.ts` använder i dag `dealer=film` som okänt värde. Det blir `dealer=finns-inte`, och *film* prövas fram och tillbaka genom adressen. `start.test.ts` får ett kort fall: välj *Film*, en fil av fel slag ger en rad, 320 punkter brett, tom konsol. Det körs i CI, inte lokalt.

**För hand på datorn, inte i CI:** två filmer med mask gjorda med FFmpeg i den tillfälliga mappen, genom hela rutan i Chrome, med skärmbilder. **Inte prövat:** telefon, och ägarens egna filer.

## 5. Beroenden

- `innehall/filmklipp` läser `innehall/bord` och `innehall/rorelser`. `ytor/studio` får `@scout/innehall-filmklipp`. Låsfilen ändras bara för dem.
- `granser.json`: tre rader stryks ur `vantar` (`format.ts`, `kontroll.ts` och `prov` i `innehall/filmklipp`). Läsrätten finns redan. `lagring.ts` står kvar.
- Delade filer med små ändringar: `granser.json`, `package-lock.json`, `visning/scen3d/index.ts` och `typer.ts`, `prov/klick/sida/lista.ts`, `prov/klick/startat/sidan/start.test.ts`. Varje rad skrivs i kvittot.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `formatet` | `innehall/filmklipp`, `granser.json`, `ytor/studio/package.json`, `package-lock.json` | Inget. Skriver paketskelettet, beroendena, `format.ts` och signaturerna först av allt |
| B `masken` | `visning/scen3d`, `prov/klick/sida`, `prov/klick/startat/sidan/masken.test.ts` | Inget. Skriver ändringen i `typer.ts` och `index.ts` först |
| C `rutan` | `ytor/studio` utom `package.json`, `prov/klick/startat/sidan/start.test.ts` | Läser A:s och B:s dörrar. Till dess gäller avsnitt 3 |

## 7. Till ledaren

1. **Övertoningen finns inte.** Uppdraget säger att 4a byggde den, men 4a lämnade den hit. Den byggs inte: klipp som möts delar skarvrutan, och klipp som inte möts spelas inte i följd. Behövs den för varianterna hör den till 6a.
2. **Kortet som handen tar upp** (`tar` i paketlistan) har ingen kolumn i `film_clips`. Det räcker för 4b. 5a avgör om det ska läsas ur handlingen eller få en kolumn.
3. **Paketets filmer har egen sko och slask i bilden.** De ritas över våra. Om studion ska dölja sina egna då är ett val för 5b.
4. **Kortets hörn räknas nu på två ställen,** i `kortspar.ts` och i `dockspelare.ts`, eftersom `innehall` inte får läsa `visning`. Räkningen kan flytta till `innehall/bord/geometri` när ingen annan skriver där.
