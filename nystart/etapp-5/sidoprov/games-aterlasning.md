# Återläsning av games (`ef1210e`) och en bakad docka

**Slutsats: kopian går att återläsa, och den neutrala dockan går att baka och spela. Men games eget exportkommando tar inte emot den neutrala dockan.** `npm run dealer` kräver en personrigg. Jag bakade med samma funktion efter fyra utbytta uttryck i en egen kopia. Storlekarna ryms i det målbilden räknar med för telefon: hela nivå 1 blev 0,85 MB (81 leder) eller 1,24 MB (114 leder) hämtat, mot uträknade 1,5 MB i telefonprovet.

Tre saker etapp 5 måste veta:
1. **Bakningen måste få ett läge för docka.** Koden har `person:true` fast inskrivet.
2. **Kortet finns inte i den bakade GLB-filen.** Kortets bana och synlighet finns bara i spåren och måste med i formatet för rörelser.
3. **Telefonprovets klipp är inte klippen i kopian.** Tre av de sju (vila, till skon, hem) har händerna upp till 71 mm från kopians läge. De andra fyra är byte för byte lika. Blanda inte klipp från de två versionerna.


## 1. Återläsningen

| Del | Tal | Hur |
|---|---|---|
| Kod kopierad | 407 filer, 43 MB, 1 s | mätt |
| Kod mot kopians SHA-256-lista | alla 407 lika (typkontrollens cachefil kopierades inte) | mätt |
| `material/` i kopian | 12 066 filer, 33,3 GB | mätt |
| Kopierat ur `material/` | 217 filer, 27 MB (215 spår, dockan, kvittot) med games eget `rorelsebas`, och `bas/`, 115 MB | mätt |
| `npm ci` | 37 paket, 80 s | mätt |
| Två Pythonmiljöer | 43 s och 66 s, 663 MB | mätt |

Inget personmaterial kopierades. `bas/` är filmer och spår av den neutrala dockan.

## 2. Games egna prov

| Prov | Gröna | Röda | Överhoppade | Tid |
|---|---:|---:|---:|---:|
| Typkontroll | ja | 0 | – | 12 s |
| Node, bara spår och docka | 134 | 1 | 15 | 8 s |
| Node, även med `bas/` | 137 | 1 | 12 | 17 s |
| Python | 108 | 0 | 3 | 65 s |

Allt är mätt.

- **Det röda provet** kräver att 215 referensfilmer (1,36 GB) och 616 bilder ligger på plats. Jag kopierade dem inte. De finns i kopian och har rätt avtryck, så provet blir troligen grönt med dem (bedömning, inte kört).
- **De överhoppade** kräver personers riggar eller en lokal inspelning. Bland dem är games eget prov som läser tillbaka en exporterad GLB. Jag skrev ett motsvarande prov för dockan.
- `npm run kontroll` kördes inte i sin helhet, eftersom det kräver samma filmer.

## 3. Bakningen

### Vägen

| Försök | Utfall |
|---|---|
| `npm run pipeline` (games väg för grunddockan) | **Gick.** Alla 72 spår i nivå 1 räknades om från källspåren och blev byte för byte lika kopians. Manifestet blev också lika. Ger spår och film, ingen GLB |
| `npm run dealer -- grund grund` | **Föll:** `ENOENT … material/personer/grund/grund/person.json` |
| `bakaDealer()` direkt på dockan | **Föll:** "Välj en färdig Games-grundperson från steg 06." |
| `bakaDealer()` med märket `gamesGrundperson` satt i minnet | **Föll:** "Fel ledordning." three.js gör om `eye.L` till `eyeL` |
| `motor/bygge/grundperson/export.py` på dockan | **Föll:** "Väntade oroterad underarm" |
| Märket satt och lednamnen rensade, i övrigt oförändrad kod | **Gick**, men dockan ställs som en stående person på 173 cm. Handleden ligger som mest 16 mm från spåret |
| Kopia av koden med fyra utbytta uttryck (`person:false`, ingen personhållning, lednamn, sökväg) | **Gick.** Samma hållning som i games egen studio. Används nedan |

### Resultatet

| Mått | Första given | Alla 72 klipp |
|---|---:|---:|
| Fil | 4,98 MB | 10,45 MB |
| Packad med brotli | 1,09 MB | 2,21 MB |
| varav rörelsedata, opackad | 0,71 MB | 4,97 MB |
| Rutor (30 per sekund) | 515 | 3 630 |
| Trianglar / hörn | 28 772 / 15 817 | samma |
| Leder / ansiktsformer | 81 / 52 | samma |
| Baktid | 3,1 s | 50,5 s |

Allt är mätt. Dockan utan nya rörelser är 4,25 MB, eller 0,76 MB med brotli. Att 72 klipp tar så lång tid beror troligen på att dockan läses in på nytt för varje klipp (bedömning).

### Går den att spela?

Ja, i tre prov:

| Prov | Utfall (mätt) |
|---|---|
| Läst tillbaka i three.js, alla rutor | Alla leder ligger lika som i games figurmodell (avvikelse 0,000 mm) |
| Handled mot källspåret, 72 klipp | median 0,0 mm, 95:e percentilen 6,0 mm, högst 7,2 mm |
| Skarvar mellan klipp med samma ankare | 0,000 mm i alla fyra ankare |
| Egen liten sida i Edge, dator | 8,3 ms per bild i mitten, vilket är skärmens tak |
| Samma sida, 390 × 844, processorn strypt 6 gånger | 8,3 ms per bild, inläsning 0,6 s |
| Games egen studio, `/?level=1` | Spelar given med bord och kort, inga konsolfel |

- Sidan har bara docka och en grön yta, utan bord, kort och skugga. Talen går därför **inte** att jämföra med telefonprovets bildtider.
- Games studio visar den tunga dockan och räknar rörelsen själv. Den öppnar inte den bakade filen.
- Grafikkortet ströps inte, och ingen riktig telefon användes.

## 4. Jämfört med telefonprovet

| Mått | Telefonprovet och målbilden | Här | Stämmer |
|---|---|---|---|
| Grunddockan, källfilen | 4,25 MB, 28 772 trianglar, 81 leder | samma fil, samma SHA-256 | ja |
| Hela nivå 1, hämtat, 114 leder | ca 1,5 MB (uträknat, 422 byte per ruta) | **1,24 MB** (mätt, 342 byte per ruta) | ja, 19 % mindre |
| Hela nivå 1, hämtat, 81 leder | – | **0,85 MB** (mätt, 235 byte per ruta) | – |
| Lätt neutral docka, hämtat | 0,20 MB | 0,20 MB (telefonprovets fil mätt igen) | ja |
| Gräns: trianglar | 100 000 | 28 772 | ja |
| Gräns: telefondockans storlek | 3 MB | 0,20 MB, eller 1,05 MB med nivå 1 (räknat) | ja |
| Gräns: färgbild | 2048² | dockan har ingen bild | inte prövat |

- **Lägg inte rörelserna i GLB-filen.** Nivå 1 kostar 1,45 MB där (räknat, med brotli) mot 0,85 MB i telefonprovets format.
- Med bordet (0,98 MB) blir den enkla varianten **2,0 MB** med hela nivå 1 (räknat).
- Det lätta formatet bakades i en fil. En fil per klipp packar sämre; hur mycket är inte mätt.
- **Handkontakten behövs.** 2 403 av 7 260 handlägen låg under gränsen mot filten och rättades i bakningen (mätt). Hur många som är kvar efteråt, och lägena mellan rutorna, är inte mätt.
- Med handkontakt tog en ruta 6,4 ms i mitten och 21 ms i 95:e percentilen att räkna i Node (mätt, enligt telefonprovets skript).

## 5. Det här behöver etapp 5 hämta

### Till `innehall/`

| Från games | Till | Anmärkning |
|---|---|---|
| `gemensamt/rigg/{leder,mimik,handprofiler}.json`, `gemensamt/hojd.ts` | rigg | Formatet för leder och ansiktsformer |
| `rorelser/rigg/dockan/kropp/` (8 filer), `rorelser/rigg/standarden/` (3), `rorelser/rigg/{armbagslyft,bordskontakt,fingergrepp,individuell}.ts` | rigg, figurmodellen | 18 filer och 232 kB med `leder`, `mimik` och `hojd`. **De läser varken spel eller studio** och kan flyttas som en enhet. `persondockor.ts` och `doll.ts` ska granskas för namn |
| `rorelser/rigg/glb.ts` | dockor | Kontroll av leder och hudvikter |
| `produktion/dealerglb.ts` | rörelser, bakningen | Skriv om: listan över klipp in, läge för docka, lednamn med punkt, kortets bana ut |
| `rorelser/{bank,gester,kortbana,mellanpose,level-3,rack,ansiktstid,spar}.ts`, `studio/level-1/{giv,egna-kort}.ts`, `studio/{insamling,level-2,schema}.ts`, `studio/grund/{klipp,tidslinje}.ts`, `sparfil` och `givfiler` i `studio/server/basspar.ts` | bara intaget | Räknar in tempo och kortbana i spåren en gång. Följer inte med till visningen |
| `rorelser/bank.json`, `spel/blackjack/rorelseschema.json` | rörelser, schema | Personnamn i id och fält byts vid intaget |
| `spel/blackjack/{bas,level-1,level-2,level-3,inspelning,granskning,kortlagen,placering,rytm,tempo,visning,schema,klipp-id}.ts` | rörelsescheman | Facit för ankare och ordning |

`rorelser/kallor.json` ska inte in i Git. I dag läses den av `bank.ts`, så den kopplingen måste brytas.

### Till `visning/scen3d`

| Från games | Till vad |
|---|---|
| `rorelser/rigg/standarden/{space,table-live}.ts` | Mått, kortets storlek, skons läge och kameran |
| `produktion/{dealerkamera,studioljus}.ts` | Kamera och ljus |
| `studio/scen.ts`, `studio/bord.ts` | Facit för hur kortet följer handen. Skriv om; figurmodellen ska inte med till spelaren |

### Ur `material/` (utanför Git)

| Mapp | Storlek | Till vad |
|---|---:|---|
| `dealers/grund/modell/rigg.glb` | 4,25 MB | Den neutrala dockan |
| `bank/**/rorelse.json` | 215 filer, 22 MB | Källspåren |
| `bas/Level 1/spar/` | 72 filer, 3 630 rutor | Färdiga spår för nivå 1, med ankare och kort. **Börja här** |
| `bas/Level 2/`, spåren | 64 klipp | De 15 klippen som den minsta spelbara dealern också kräver |

`bakaDealer` drar i dag in 64 filer, varav 14 ur `studio/` och 15 ur `spel/`. Det är beroendet som ska vändas.

## 6. Kör om

Kräver Node 24.15 eller senare inom 24, Python 3.13, ffmpeg och Edge. PowerShell. Finns arbetsmappen redan räcker det att börja vid steg 3.

```powershell
$K = '<kopian>\games'
$A = '<arbetsmappen>\games-ef1210e'
# 1. Kod
robocopy $K $A /E /XJ /R:1 /W:1 /XD "$K\.git" "$K\.next" "$K\node_modules" "$K\.venv" "$K\.venv-rigg" "$K\.ruff_cache" "$K\material" __pycache__ /XF .env* *.tsbuildinfo
Set-Location $A
npm ci --no-audit --no-fund
# 2. Neutralt material: spår och docka, sedan dockans baspaket
node verktyg/rorelsebas.ts $K
robocopy "$K\material\bas" "$A\material\bas" /E
# 3. Prov
npm run typecheck
npm test
py -3.13 -m venv .venv;      .\.venv\Scripts\python.exe -m pip install -r requirements.txt
py -3.13 -m venv .venv-rigg; .\.venv-rigg\Scripts\python.exe -m pip install -r motor\bygge\requirements.txt
.\.venv\Scripts\python.exe -B -m unittest discover -s tester -p 'test_*.py'
# 4. Räkna om nivå 1:s spår. Flytta undan de gamla först och jämför efteråt
Move-Item 'material\bas\Level 1\spar' material\facit-spar-niva1
node sidoprov/bygg-spar.ts
npm run pipeline
git diff --no-index --stat 'material/bas/Level 1/spar' material/facit-spar-niva1
# 5. Baka, läs tillbaka, baka lätt format, visa
node sidoprov/baka-docka.ts
node sidoprov/prova-docka.ts
node sidoprov/baka-latt.ts
node sidoprov/visa.mjs
```

- I den befintliga arbetsmappen finns `material\facit-spar-niva1` redan. Hoppa över `Move-Item` där, och ta bort `material\bas\Level 1\spar` före steg 4.
- Skripten i `sidoprov/` är mina och finns bara i arbetsmappen, inte i games. `baka-latt.ts` läser också `telefonprov/`.
- Resultaten ligger i `sidoprov/ut/`: tre GLB-filer, `kvitto.json`, `matning.json` och bilder.
- Studion: `npm run dev`, sedan `http://127.0.0.1:4351/?level=1`. Den är stängd nu.

## 7. Det som inte gick eller inte gjordes

- **Ingen oförändrad väg i games** gör en GLB av den neutrala dockan. Se tabellen i avsnitt 3.
- **En persondocka är oprövad.** Hår, kläder, bilder och den personliga handprofilen är inte med i något tal här.
- **Riktig telefon är oprövad.** Den lätta dockan och de nya klippen är inte heller körda i telefonprovets sida.
- **Nivå 2 och 3 är inte bakade till docka.** `npm run pipeline` kontrollerade deras spår och filmer, och de stämde.
- **En fil i kopian avviker från dess SHA-256-lista:** `.git/index`. Den ändrades 17.59 den 29 december, innan det här provet började 20.16. Troligen har någon kört `git status` där. Jag körde också `git status` och `git log` där en gång, men filens tid ändrades inte av det. Övrig kod och Git-historik (541 filer) och 1 488 filer i `bas/`, `bank/` och `dealers/grund/` stämmer. Resten av `material/` kontrollerades inte.
- **Disken C: var nästan full** (6,5 GB kvar under provet). Jag tog därför bort Pythonmiljöerna, studions bygge och klippta filmer ur arbetsmappen. Kommandona ovan skapar dem igen.
