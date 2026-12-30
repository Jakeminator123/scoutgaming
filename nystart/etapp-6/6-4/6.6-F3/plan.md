# 6.6-F3: räkningen av en justering

**Slutsats:** `justera` lägger ett recept på en rörelse och svarar med en ny rörelse. `matJustering` ställer dockan före och efter och säger vad som blev av det begärda. Två delar, omkring 900 rader med prov (skattat, förplanen sa 750).

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/rorelser/justera.ts` | Ny dörr: `justera` och `toning` | 130 | rorelsen |
| `innehall/rorelser/grepp.ts` | Ny, intern: vilken hand som bär kortet, och hur fri varje arm är i varje ruta | 90 | rorelsen |
| `innehall/rorelser/handgrans.ts` | Ny, intern: gränserna, jämfört med källans ruta | 70 | rorelsen |
| `innehall/rorelser/flytt.ts` | Ny, intern: `flyttad()` ur `harled.ts`, nu för båda händerna och med eller utan kort | 45 | rorelsen |
| `innehall/rorelser/{harled,hemvag,omvag}.ts` | Delar sina mått inom paketet. Samma räkning som förut | 15 | rorelsen |
| `innehall/rorelser/prov/justera.test.ts` | Proven i avsnitt 4 | 240 | rorelsen |
| `innehall/rigg/matjustering.ts` | Ny dörr: `matJustering` | 120 | riggen |
| `innehall/rigg/prov/matjustering.test.ts` | Proven i avsnitt 4 | 150 | riggen |
| `package.json` och `LAS-MIG.md` i båda paketen | Dörren och reglerna | 45 | var sin |

**Så räknar `justera`**

| Regel | Tal |
|---|---|
| Toningen är 1 vid `tid` och går mjukt till 0 på `varar` sekunder åt varje håll, aldrig på kortare tid än så här | 0,2 s |
| Armen (hand och armbåge) ligger fast i första och sista rutan, i handbytet, när kortet lämnar skon, och från landningen tills handen har släppt. Friheten tonas in därifrån | 0,25 s |
| Handen har släppt när ingen av dess punkter är nära kortet | 15 mm |
| Bara handen som bär kortet tar det med sig. En hand som rör ett kort eller en marker utan att bära kortet ligger fast. Rör båda händerna kortet ligger båda fast | 15 mm |
| Handled, 21 punkter och kort flyttas lika långt och armbågen halva vägen. Axlarna följer med när armen inte når | högst 8 cm |
| Handen stannar vid filten, skon och den andra handen. Ett lågt kort stannar vid insatsringarna. Går källan närmare gäller källans avstånd | 6 mm, 2 cm, 3 cm, `friRadie` |
| Armbågen böjs högst så här, eller som i källan | 150 grader |
| Tar något emot krymper hela ändringen, lika mycket i alla rutor. Ändringarna läggs på i listans ordning, så en ny rör aldrig en tidigare | – |
| Blicken flyttar `g`, och med `huvud` också `hv` och `hvSen`. Utan `huvud`, i en källa som saknar båda, skrivs källans blick in som `hv`: annars vrids huvudet ändå | – |

2 cm och 3 cm står redan i `hemvag.ts`, 150 grader i casinos editor och `friRadie` i bordets mått. Resten är skattat.

**Avgöranden**
- **Ändras ingen ruta svarar `justera` med källan själv:** tom lista, noll i flytt, eller en ändring där armen är fast. Den som anropar ser det på `ny === kalla`.
- **Blicken ligger fast bara i första rutan, sista rutan och handbytet.** Förplanens skäl för landningen gäller kortet och handen.
- **En justerad källa nekas.** Ett flyttat kort och en marker in går att justera: de är sparade versioner som receptet kan räknas om från.
- **Receptet prövas med `provaRorelse` före räkningen** och sparas som det begärdes, inte som det blev.
- **En marker följer inte med handen.** Bakningen nekar ändå rörelser med saker på bordet.

**Lämnas till senare**

| Vad | Var |
|---|---|
| `./handprov`, `visaPose`, `punkt`, och mätningen av armbågen på riktiga rörelser | 6.6-F2 |
| Drag, ångra, texten *Armen når inte längre*, och en låst *Spara* när något är sämre | 6.6-1 |
| Spara, baka, räkna om mot en ny version av källan, och de framräknade korten ur listan | 6.6-2 |
| Handen mot dealerns kropp och huvud, som kräver mått på dockans hud | Ledaren avgör efter 6.6-1 |

## 2. Det ägaren ser

Inget. Det är ett förarbete till *Justera* på kartan (6.6-1), och inget nytt går att öppna på den egna datorn.

## 3. Dörrar

Två nya. `./harled` och `./format` är oförändrade.

```ts
// @scout/innehall-rorelser/justera, går att köra i webbläsaren
/** Hur stor del av ändringen receptet ber om vid en tid i sekunder, 0 till 1. */
export function toning(andring: Andring, tid: number): number;
export function justera(kalla: Rorelse, andringar: readonly Andring[], ny: NyRorelse, matt: Bordsmatt): Rorelse;

// @scout/innehall-rigg/matjustering, når figurmodellen och därför aldrig spelarens sidor
type Tre = readonly [number, number, number];
export type Samre = {
  readonly regel: 'handleden' | 'filten' | 'kortet';
  readonly sida: 'R' | 'L';
  readonly ruta: number;             // där det är värst
  readonly mer: number;              // utöver källan
  readonly enhet: 'mm' | 'grader';
};
export type Utfall = {
  readonly andring: number;          // plats i receptet, från 0
  readonly ruta: number;             // rutan närmast ändringens tid
  readonly begart: Tre;              // meter: allt receptet ber om för samma led i rutan
  readonly blev: Tre;                // meter, mätt på dockan
  readonly andel: number;            // 0 till 1, längs det begärda
  readonly racker: boolean;          // falskt under hälften
  readonly samre: readonly Samre[];  // tom: inget är sämre än i källan
};
/** `tillagg` läggs till posen för en persons docka. Utan det mäts den neutrala. */
export function matJustering(
  figur: Figure, fore: Rorelse, efter: Rorelse,
  tillagg?: (rorelse: Rorelse, ruta: number) => Partial<FigurePose>,
): Utfall[];
```

- Handregeln är `handFaults`, `handledensFel` och `HANDLED.kon` ur `figur/hand-rule.ts`, med dockans egen armbåge och handled. Den speglade filen ändras inte.
- Blicken mäts som blickpunktens väg i sidled, på källans avstånd. För armbågen räknas halva handens flytt in i `begart`.
- Är `efter` samma rörelse som `fore` är listan tom. Är den inte justerad ur just `fore` nekas den. Dockan står kvar i den sista posen.

## 4. Prov

Inget prov flyttas: casinos fem prov på kortet i handen bygger på riktiga dealerspår. Alla nedan är nya, på påhittade spår ur `prov/provspar.ts` och provdockan.

| Prov | Faller om |
|---|---|
| Tom lista, noll i flytt och en ändring i en fast ruta ger källan, med samma JSON | Något räknas om i onödan |
| Hel giv, överlapp, dealerns kort 2, marker ut och in: `provaRorelse` är tom, den frysta källan är orörd, och rutor utanför toningen är källans tal för tal | En variant kan sparas trasig |
| Varje fast ruta för sig är källans, och en ruta mitt emellan är flyttad | Klippen inte går att kedja |
| Kortet följer den bärande handen utan att glida. Två händer på kortet och en hand på markern ligger fast, och den fria handen rör sig | Greppet rivs isär |
| Steget mellan två rutor är högst källans plus toningens, också med `varar` 0,01 | Handen rycker |
| En gräns i taget: flytten stannar där, krymper lika i alla rutor, och en källa som är närmare får vara kvar. Av två ändringar stoppas bara den andra | En gräns saknas |
| Blicken med och utan `huvud`, med `hv`, med `hvSen` och utan båda | Huvudet vrids fel |
| Samma recept ger samma JSON. `flyttaKort` ur en justerad giv landar på målet | Det inte går att räkna om |
| Justerad källa, annan bordsform och en tid efter slutet nekas | En spärr saknas |
| Mätningen: handen flyttar sig det begärda inom 1 mm. En `efter` med en fjärdedel av flytten ger 0,25 och `racker` falskt | Skärmen visar det begärda |
| Mätningen: blicken förbi ögonens gräns ger under 1. Armbågen följer på den neutrala dockan och nästan inte på en person | Spåret mäts i stället för dockan |
| Finger i filten, finger i kortet och vriden handled ger var sin rad med rätt sida och ruta, men ingen rad när källan har samma fel | *Inte sämre än källan* saknas |
| Fel källa, fel version och olika många rutor nekas | Två rörelser blandas |

Proven som finns för `harled` och `hemvag` ska vara gröna utan ändring.

**Körs lokalt:** `npm run typer`, `npm run lint`, `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node verktyg/prov.ts innehall/rorelser` och `node verktyg/prov.ts innehall/rigg`. Resten lämnas till CI.

## 5. Beroenden och gränser

Inga nya beroenden och ingen ändring i `granser.json`: riggen får redan läsa rörelserna, och `nar_aldrig` fångar `matjustering.ts` genom `figur/`. Delade filer: en rad sist i `exports` i vardera paketets `package.json`.

**Till ledaren**
1. Figurmodellen lutar kroppen tills handleden når sitt mål. *Armen når inte längre* kommer därför för handen mest ur de 8 cm i `justera`. Ägaren bör få prova det talet i 6.6-1.
2. Bakningens tillägg till posen för en person (`tillagget` i `baka.ts`) är internt. 6.6-1 behöver det för att visa och mäta en persons docka. `baka.ts` rörs inte här.
3. Frågan om `baklanges` ur en justerad källa (kvittot för 6.6-F1) är fortfarande öppen, och avgörs före 6.6-2.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `rorelsen` | `innehall/rorelser` | Inget. Skriver först av allt dörren i `package.json` och `justera.ts` med signaturerna och en färdig `toning` |
| `riggen` | `matjustering.ts`, dess prov, `package.json` och `LAS-MIG.md` i `innehall/rigg` | Bara `toning`. Proven gör sin egen `efter` i kod |

Hopsättningen lägger till ett prov som går hela vägen, från `justera` till `matJustering`. Inget behöver flyttas till nästa leverans.
