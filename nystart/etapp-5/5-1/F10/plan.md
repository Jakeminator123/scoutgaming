# F10: bakningen

**Slutsats:** `innehall/rigg/baka.ts` räknar om en rörelse till ledvridningar för en docka och `innehall/dockor/latt.ts` gör dockans 3D-fil lätt. Ett kommando kör den riktiga dockan hela vägen och skriver talen. Omkring 1 430 rader med prov (skattat). Inget nytt beroende utifrån. Beställningen är raden F10 i [plan-5-1.md](../../plan-5-1.md), avsnitt 6.

**Provkört inför planen**, med figurmodellen på `main`, den neutrala dockan och paketet, utan att något är sparat:

| Mätt | Utfall | Följd |
|---|---|---|
| Kedjan för kort 1 och ett framräknat kort 2, plats 1, 2, 4 och 7 | Går igenom, inga brister i `provaRorelse` | Kedjan håller före bakningen |
| Handen över filten, kort 1 och 2 | Plats 1, 2 och 4: som lägst 0,12 mm över. Plats 7: 0,26 mm under i 8 rutor | Lyfts i rutan |
| Dealerns kort 1, mellan ruta 5 och 6 | 9,65 mm under. Figurmodellen själv är över filten i samma ögonblick | Felet ligger i övergången mellan två rutor, inte i posen. En ruta till rättar det, inte en lyft hand |
| Vridningar som 16 bitar rakt av | Upp till 0,091 mm fel | För nära gränsen 0,1 mm. Varje kanal får sitt eget spann |
| Packning, 63 rutor och 56 leder | 28,2 kB blir 22,4 kB rakt av, 14,6 kB som skillnader med byten för sig (gzip). Uppackat på 0,14 ms i Node | Skillnader och gzip |
| Långfingrets gräns, dockan med provpersonens uppgifter | Nås: 14 grader i stället för 24 flyttar fingret 9,9 mm | Går att pröva på den riktiga dockan |

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/rigg/bakfil.ts` | Den bakade filens form, packning, läsning och ställningen vid en viss tid. Ren kod som dockspelaren (PR 2) också läser | 170 | 1 |
| `innehall/rigg/package.json`, `LAS-MIG.md` | Dörrarna `./baka` och `./bakfil`, beroendet `@scout/innehall-rorelser`, och hur man bakar | 35 | 1 |
| `innehall/dockor/package.json`, låsfilen | Paketet `@scout/innehall-dockor` med dörren `./latt` | 25 | 1 |
| `granser.json`, `verktyg/granser.test.ts` | Avsnitt 5 | 25 | 1 |
| `innehall/rigg/baka.ts` | `baka`: nekar fel docka, ställer figurmodellen ruta för ruta och skriver kanalerna. Ger också raden till `motion_bakes` | 190 | 2 |
| `innehall/rigg/kontakt.ts` | Handens lägsta punkt över filten, lyftet i rutan, och var det behövs en ruta till | 100 | 2 |
| `innehall/dockor/latt.ts` | `lattaDocka`: förenklar, minskar bilder, packar och prövar gränserna | 220 | 3 |
| `innehall/dockor/LAS-MIG.md` | Dörren, gränserna och kommandot | 35 | 3 |
| `innehall/dockor/prova-docka.ts` | Kommandot som bakar kedjorna, skriver filerna, läser dem igen och mäter | 200 | 4 |
| Prov | Avsnitt 4 | 430 | 1–4 |

**Regler som beställningen lämnar öppna**

- **Två lägen.** *Docka* ställs som i games studio, bara med rutans pose. *Person* får armbågslyft, fotstöd och ärmens väg över sargen, som i games export. Bara den neutrala dockan bakas här. Läget person prövas på provdockan.
- **Gränsen 0,1 mm** gäller den färdiga filen mot figurmodellen i varje ruta som inte har lyfts. Lyfta rutor räknas för sig: hur många, och hur långt som mest.
- **Lyftet** görs bara när handen är *under* filten, och till 0,05 mm över, där figurmodellen själv lägger fingrarna. Casinos gräns 0,8 mm följer inte med: den hade flyttat händer som redan ligger rätt. Handen mäts också på den lätta dockan.
- **Mellan rutorna** prövas tre lägen per steg med samma övergång som spelaren får. Går handen under läggs en ruta till på halva vägen, räknad av figurmodellen ur en ruta mitt emellan, högst två gånger per steg. Räcker det inte kastar bakningen. Källans rutor är alltid kvar, och `tider` räknas i källans rutor, så landningen har samma nummer som i spåret.
- **Skarvar.** Första och sista rutan beror bara på sin egen pose. Två klipp som möts i samma ankare får därför samma ställning där.
- **Nycklar.** Filen bär de tolv första tecknen av filmens avtryck, handlingen, ankarna, och plats, hand och kort som tal. Aldrig rörelsens `namn`. `baka` nekar en nyckel med annan form. Ett framräknat kort har källans nyckel och tillägget `-flyttad`.
- **Handplanen** släpps inte ut: alla justeringar är noll, så svaret blir detsamma. Ett prov faller den dag en justering inte är noll, och säger vad som då ska göras.
- **Från skon.** `helGiv` prövar bara att kedjan slutar där den börjar. Kommandot kräver därför själv att kortet ligger i skons mynning i första och sista rutan.
- **Casinos antaganden:** kroppen är den största ytan med hud, halsen hittas på sin led, och bildens storlek läses ur bilden. En docka utan bilder går igenom.
- **Marker:** en rörelse med saker på bordet nekas tills visningen har marker. Paketet har inga sådana filmer.

**Lämnas till senare:** casinos omflyttning av bildens delar och borttagningen av mörka streck på ljusa kläder (omkring 220 rader). De gör bara nytta för en persons docka, och ingen sådan får öppnas här. Läget person skalar bilderna till högst 2048 så länge. Också senare: dockan på en skärm (PR 2), lagringen och raden i databasen (5a), dealerns kort 3 till 7 som hel giv, insamlingens extra fält, och bakningen som jobb (etapp 6).

**Blir det större än 1 500 rader** går läget person i `latt.ts` till samma senare leverans.

## 2. Det ägaren kan se

Ingen ny skärm. Dealern syns på provsidan i PR 2. På datorn som har dockan och paketet, från repots rot:

```
node innehall/dockor/prova-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <mapp för utdata> --namnlista <fil utanför Git>
```

Det skriver en lätt docka och en bakad fil per rörelse, och en tabell med handens höjd, avståndet till figurmodellen, skarvarna, storleken och tiden. En rad som går över sin gräns ger slutkod 1. En mapp i repot nekas.

## 3. Dörrar

```ts
// @scout/innehall-rigg/bakfil   (varken three eller Node, får nå webbläsaren)
type Lage = 'docka' | 'person';
type Kanal = { led: string; slag: 'vridning' | 'lage' | 'skala'; minst: number[]; spann: number[] };  // led '' är roten
type Bakhuvud = {
  form: 1; nyckel: string; handling: string;
  plats: Plats | null; hand: HandNr | null; kort: number | null; riktning: 'ut' | 'in' | null;
  fran: Ankare; till: Ankare; bilderPerSekund: number; landning: number | null; handbyte: number | null;
  docka: string; lage: Lage; kodversion: string;             // docka är basdockans avtryck
  tider: number[];                                           // i källans rutor, stigande
  kanaler: Kanal[]; stilla: { led: string; slag: Kanal['slag']; varde: number[] }[]; former: string[];
};
type Bakning = { huvud: Bakhuvud; varden: Int16Array; kort: Float32Array; synligt: Uint8Array; former: Uint8Array };
type Stallning = {
  leder: Record<string, { vridning?: number[]; lage?: number[]; skala?: number[] }>;
  kort: { c: number[]; l: number[]; n: number[]; b?: number[] } | null; former: Record<string, number>;
};
function packaBakning(b: Bakning): Promise<Uint8Array>;      // gzip med CompressionStream
function lasBakning(fil: Uint8Array): Promise<Bakning>;      // DecompressionStream. Nekar okänd form
function stallningVid(b: Bakning, ruta: number): Stallning;  // samma övergång i bakningen och hos spelaren

// @scout/innehall-rigg/baka   (aldrig spelarens sidor)
type Docka = { fil: Uint8Array; avtryck: string } & ({ lage: 'docka' } | { lage: 'person'; langdCm: number });
type Bakrad = {                                              // kolumnerna i motion_bakes som bakningen vet
  hand_profile: string; hand_profile_version: number; scene_height_mm: number;
  footrest_mm: number; profile_revision: number; code_version: string;
};
type Matt = { lyfta: number; storstaLyftMm: number; extraRutor: number; lagstMm: number; lagstMellanMm: number };
type Bakare = { bakad(rorelse: Rorelse): Promise<{ bakning: Bakning; rad: Bakrad; matt: Matt }> };
function skapaBakare(docka: Docka): Promise<Bakare>;         // laddar dockan en gång. Nekar ett annat avtryck
function baknyckel(avtryck: string, rorelse: Pick<Rorelse, 'handling' | 'fran' | 'till' | 'gjordUr'>): string;

// @scout/innehall-dockor/latt   (aldrig webbläsaren)
const GRANSER: { trianglar: 100_000; bild: 2048; byte: 3_000_000 };
type Lattval = { lage: Lage; kropp?: number; bild?: number };  // kropp är andelen trianglar som blir kvar
type Lattmatt = { byte: number; trianglar: number; leder: number; former: number; storstaBild: number };
function lattaDocka(fil: Uint8Array, val: Lattval): Promise<{ fil: Uint8Array; matt: Lattmatt }>;
```

`avtryck` är den basdocka som paketets kvitto bär. Den som anropar skickar in det, så att riggen inte läser listan.

## 4. Prov

Inga fall flyttas (0). Games prov av exporten kräver en persons docka, och sidoprovet och casino har inga. Alla är nya och använder provdockan och ett litet spår som skrivs i kod.

| Fil | Visar | Del | Fall |
|---|---|---|---:|
| `rigg/prov/bakfil.test.ts` | Packad och läst är lika. Felet per kanal är högst ett steg av spannet. Vridningen går kortaste vägen. En okänd form och en avklippt fil nekas | 1 | 6 |
| `rigg/prov/baka.test.ts` | Båda lägena: högst 0,1 mm från figurmodellen i orörda rutor. Hand under i en ruta lyfts. Hand under bara mellan två rutor ger en ruta till, och landningens nummer är detsamma. Två klipp i samma ankare har samma ställning där. Fel avtryck, fel nyckel och saker på bordet nekas. Rörelsens namn finns inte i filen | 2 | 10 |
| `rigg/prov/bakrad.test.ts` | Radens nycklar är kolumnerna i databasfilen, utom de som lagringen själv fyller, och värdena klarar deras villkor. Handplanens justeringar är noll | 2 | 3 |
| `dockor/prov/latt.test.ts` | Alla leder är kvar med samma namn. En docka utan bilder går igenom. Med kroppen som andra yta och en bild på 4096 blir bilden 2048 och rätt yta förenklas. Över en gräns nekas. Källans rörelser och extra uppgifter följer inte med | 3 | 7 |
| `dockor/prov/prova-docka.test.ts` | En kedja som inte börjar vid skon nekas. En mapp i repot nekas. Ett planterat namn i en bakad fil hittas i den uppackade texten, och skrivs inte ut | 4 | 4 |
| `verktyg/granser.test.ts` | En klientfil som når `latt.ts` eller `sharp`, också genom en delad fil, fälls | 1 | 1 |

**Hopsättningen, på den riktiga dockan.** I den här ordningen, och talen skrivs i kvittot:

1. EN rörelse hela vägen: plats 4, kort 1.
2. Kort 1 och ett framräknat kort 2 på plats 1, 4 och 7, och dealerns kort 1 och 2. Handen i rutorna och mellan dem, avståndet till figurmodellen, lyfta och extra rutor.
3. Dra kort, ge kort och hem till skon bakade var för sig: skarvarna mellan dem, ankarets version mot listan, och ställningen i ankaret mot figurmodellen.
4. Den lätta dockan mot gränserna, och samma bakade filer på den: lederna, och handen mot filten.
5. Packningen: storlek per ruta, och tiden att packa upp i Node och i en webbläsare.
6. Långfingrets gräns: 24 grader mot 14, 23 och 25, och om fingrarna vid skon går in i varandra.
7. Namnlistan mot ändringen och mot de uppackade bakade filerna. Kravet är noll träffar.

## 5. Beroenden och gränser

- `innehall/dockor`: `@gltf-transform/*`, `meshoptimizer`, `sharp` och `three` i de versioner som redan finns, `@scout/innehall-bord`, `-rigg` och `-rorelser`, och `@scout/prov-klick` för proven.
- `granser.json`: `innehall/dockor/latt.ts` och `sharp` i `aldrig_i_webblasaren`, och raden `innehall/dockor/prov` stryks ur `vantar`. `format.ts`, `kontroll.ts` och `lagring.ts` står kvar där till 5a.

**Till ledaren**

- Raden i `motion_bakes` har ingen skrivande dörr. Bakningen lämnar fälten, och 5a sparar dem i `innehall/dockor/lagring.ts`, som äger tabellen.
- Omflyttningen av bildens delar behöver en egen leverans innan den första persondockan görs lätt.
- PR 2 ska läsa `stallningVid` och inte räkna en egen övergång. Annars gäller inte mätningen mellan rutorna.
- Insamlingens rutor bär fält som ingen fryst kod läser. De jämförs inte.
- `helGiv` i `innehall/rorelser` prövar inte att kedjan börjar vid skon.

## 6. Delar

| Del | Skriver |
|---|---|
| 1 formen | `innehall/rigg/`: `bakfil.ts`, `package.json`, `LAS-MIG.md`, `prov/bakfil.test.ts`. `innehall/dockor/package.json`, `package-lock.json`, `granser.json`, `verktyg/granser.test.ts` |
| 2 bakningen | `innehall/rigg/`: `baka.ts`, `kontakt.ts`, `prov/baka.test.ts`, `prov/bakrad.test.ts`, `prov/provrorelse.ts` |
| 3 lätta dockan | `innehall/dockor/`: `latt.ts`, `LAS-MIG.md`, `prov/latt.test.ts` |
| 4 kommandot | `innehall/dockor/`: `prova-docka.ts`, `prov/prova-docka.test.ts` |

Del 1 skriver först av allt paketen med låsfilen och typerna i `bakfil.ts`. De andra läser dem. Del 2 lämnar sedan först en rak väg genom `baka.ts`, utan lyft och extra rutor, och kör EN rörelse med den. Först därefter byggs resten ut. Del 4 börjar med kedjorna och prövningen av skon, och tar bakningen när den raka vägen finns.
