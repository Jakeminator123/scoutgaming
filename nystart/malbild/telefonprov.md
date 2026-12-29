# Telefonprovet: en 3D-dealer i telefonens webbläsare

**Slutsats: vägen håller tekniskt, men en riktig telefon är fortfarande omätt.** En neutral docka med Games rörelser gick genom Casinos lätta väg. Med telefonens skärmstorlek och processorn strypt 6 gånger blev det 16,6 ms per bild i mitten (medianen), alltså 60 bilder per sekund. Hämtningen var 2,1 MB. Grafikkortet ströps inte, och där ligger den största risken kvar.

Villkoren för att 3D ska vara förval på telefon:
1. **Handens kontakt med filten räknas i bakningen, inte i telefonen.** Casinos sätt gav 27 bilder per sekund vid 6 gångers strypning. Utan det blev det 74.
2. **Telefonen får en egen, lättare variant** av dockan, främst för minnets skull.
3. **En enkel telefon får ett läge utan skuggor och med lägre upplösning.** Behovet är en skattning.
4. **Ett prov på minst en enkel Android och en iPhone ger godkänt.** Sidan ligger klar, se slutet.

![Telefon i vila, telefon, dator och enkel docka](telefonprov.png)

## Vad som mättes

- Dator: Ryzen 7 5800X3D, RTX 3060, Edge utan fönster, 120 bilder per sekund som tak. Skärm 390 × 844, ritad i 780 × 1688.
- Andra program använde 19–83 procent av processorn under mätningen. Enstaka tal kan därför hoppa.
- Innehåll: docka, Casinos livebord, enkelt rum, en skugglampa och sju klipp ur Games nivå 1 i slinga (263 rutor, 8,6 sekunder).
- three.js 0.180.0, samma som i Casino. Varje rad är 20 sekunders uppspelning.

| Variant | Trianglar i dockan | Leder | Färgbild | Hämtat totalt | varav docka / klipp / bord |
|---|---|---|---|---|---|
| Telefon | 82 302 | 114 | 2048² | 2,13 MB | 1,05 / 0,11 / 0,98 MB |
| Dator | 147 677 | 114 | 4096² | 3,72 MB | 2,64 / 0,11 / 0,98 MB |
| Enkel (grunddockan som den är) | 28 772 | 81 | ingen | 1,25 MB | 0,20 / 0,07 / 0,98 MB |

Hämtningen gäller filer packade med brotli. Programkoden för three.js tillkommer.

### Tid per bildruta och första bild

| Variant | Strypt | Första bild | Median | 95:e percentilen | Bilder/s |
|---|---|---|---|---|---|
| Telefon | nej | 0,7 s | 8,3 ms | 8,5 ms | 120 |
| Telefon | 4 ggr | 2,4 s | 8,3 ms | 8,5 ms | 115 |
| Telefon | 6 ggr | 4,1 s | 16,6 ms | 16,8 ms | 74 |
| Dator | nej | 1,0 s | 8,3 ms | 8,5 ms | 120 |
| Dator | 4 ggr | 4,0 s | 8,3 ms | 8,4 ms | 120 |
| Dator | 6 ggr | 6,1 s | 16,7 ms | 25,0 ms | 64 |
| Enkel | 6 ggr | 2,8 s | 16,6 ms | 16,8 ms | 67 |
| Telefon, handkontakt i webbläsaren | 4 ggr | 2,4 s | 16,7 ms | 25,1 ms | 49 |
| **Telefon, handkontakt i webbläsaren** | 6 ggr | 4,3 s | **33,4 ms** | **50,0 ms** | **27** |
| Dator, handkontakt i webbläsaren | 6 ggr | 4,7 s | 33,4 ms | 58,3 ms | 26 |

- **Första besöket är långsammare än tabellen.** Med nystartad webbläsare tog första bilden 2,8–3,7 s även utan strypning. Skillnaden är troligen grafikprogrammen, som då byggs från början.
- **Över nätet:** med 10 Mbit/s, 50 ms fördröjning och 4 gångers strypning kom första bilden efter 4,1 s (telefon), 6,7 s (dator) och 2,8 s (enkel).
- **Enstaka stopp på 0,1–0,6 s** syntes i flera körningar, även med den enkla dockan. Orsaken är inte utredd.
- Ett omtag av telefonvarianten gav nästan samma median och percentil: 8,3 / 8,4 ms vid 4 ggr och 16,6 / 16,8 ms vid 6 ggr.

### Vad som kostar

| Mått | Telefon | Dator | Enkel |
|---|---|---|---|
| Ritanrop per bild, med skugga | 44–53 | 44–53 | 44–53 |
| Trianglar per bild, med skugga och bord | 192 000 | 323 000 | 85 000 |
| Lägga ut rörelsen, 6 ggr strypt | 0,3 ms | 0,4 ms | 0,3 ms |
| Handkontakt och rörelse, 6 ggr strypt | 20,4 ms | 24,3 ms | ej mätt |
| Skicka ritanropen, 6 ggr strypt | 11,1 ms | 12,8 ms | 12,6 ms |
| Bilder i grafikminnet, uträknat | 79 MB, varav dockan 29 | 167 MB, varav dockan 117 | 49 MB |
| Ansiktsformer i grafikminnet, uträknat | 20 MB | 34 MB | 6 MB |
| Allt i grafikminnet, uträknat | ca 150 MB | ca 255 MB | ca 105 MB |

- **Bakade rörelser är nästan gratis.** Målbildens val att baka i förväg stämmer.
- **Ritanropen styr processortiden, inte trianglarna.** De flesta kommer från bordet. Slå ihop bordets delar.
- **Bordets och kortens bilder tar 49 MB**, mer än telefondockans egna 29 MB. De behöver också en telefonvariant.
- **Ansiktsformerna är en dold post.** three.js lägger ut varje form för varje hörn i grafikminnet.

## Vad som krävdes för att få igenom Games docka

**Ingen personexport kördes, eftersom de föreställer verkliga personer.** Den enda neutrala riggade figuren är grunddockan (4,25 MB, 28 772 trianglar, utan bilder). Jag gjorde därför en tung provdocka av den: 340 000 trianglar, 114 leder, 57 ansiktsformer och en färgbild på 8192². Ytan är påhittad. Tyngden följer talen i `studio-kontrakt.md`.

| Steg | Resultat |
|---|---|
| `dealer.mjs` på grunddockan | **Kraschade.** Verktyget kräver färgbild, ytbild och glansbild |
| `dealer.mjs` på tunga dockan, oändrat | Gick på 19 s, men **händerna räknades som hals**. Regeln "allt över y = 0,55" förutsätter ett annat nollplan än golvet. Resultat: 177 699 trianglar |
| `dealer.mjs` med tre ändrade rader | Fungerade. Handen prövas före halsen, höjdgränsen och andelarna är inställningar |
| `rorelser.mjs` på grunddockan | Gick, men kräver jakobo-nystart och äldre rörelser. Används inte här |
| Ny bakning med Games egen figurmodell (`games/baka.ts`) | Fungerade. Grunddockan tog 3–4 ms per ruta i Node |
| `bord.mjs` | Fungerade oändrat: 1,1 MB på disk |

Kontroller:
- **Rörelserna är rätt på den lätta dockan.** Händer, fingrar och huvud avviker högst 0,1 mm från Games figurmodell i alla 263 rutor.
- **Alla sju skarvar mellan klippen är 0,00 mm.** Ankarna håller genom bakningen.
- **Handkontakten går att baka.** Utan rättning låg en hand under filten i 224 av 524 prövade lägen, som djupast 9,6 mm. Efter rättning i bakningen återstår ett läge, mellan två rutor i dealerns första kort (8,9 mm). Bakningen måste alltså även pröva mellanlägen.
- Games uppdaterades under provet. En ny bakning med commit `c639131` gav exakt samma fil.

## Vad som inte gick eller inte prövades

- **Att vända ett kort.** Rörelsen ligger i nivå 2 och är inte bakad. Klippen här är vila, till skon, drag, kort till plats 4, dealerns två kort och hem.
- **En riktig persondocka.** Hår, kläder, separat mun och Games egen kontakträkning för personer är oprövade. Riktiga foton ger större bildfiler än min påhittade yta: en befintlig lätt modell i Casino har 2,4 MB färgbild mot 1,7 MB här.
- **Grafikkomprimerade bilder (KTX2).** Inget verktyg fanns på plats. De skulle minska bildminnet till ungefär en fjärdedel (skattning).
- **Sju platser, marker, delning, ljud och spelets övriga gränssnitt** finns inte i sidan.
- **Utan grafikkort** ritade datorn 1 till 4 bilder per sekund. En telefon utan fungerande grafikstöd måste få något annat än 3D.

## Vad mätningen inte visar

- **En strypt dator är inte en telefon.** Strypningen gäller bara sidans egen processortråd. Minne, värme, batteri och telefonens egen webbläsare är inte med.
- **Grafikkortet ströps inte alls.** Vid full fart tog en bild 0,86 ms på RTX 3060, 0,45 ms utan skugga och 0,23 ms utan skugga i låg upplösning.
- **Skattning för grafiken**, räknad på ungefärlig beräkningskraft och därför osäker: en enkel telefon är 40–130 gånger svagare. Det ger 9–27 bilder per sekund med skugga, och över 30 utan skugga i låg upplösning. En mellantelefon bör klara 60.

## Vad resultatet betyder

**visning/scen3d**
- Bygg två nivåer från start: *telefon* och *enkel* (utan skugga, lägre upplösning). Byt nivå automatiskt efter uppmätt bildtid.
- Ta inte med Casinos `handkontakt` till uppspelningen.
- Slå ihop bordets delar och gör telefonbilder för bord och kort. Sätt en gräns på 100 MB för bilder och ansiktsformer.

**Spelets klient**
- Visa bordet och låt spelet börja innan dockan är klar. Första bilden kan ta 4–5 s på ett vanligt mobilnät.
- Om 3D inte startar, tappas eller går för långsamt fortsätter spelet med kort på bordet och en stillbild av dealern.
- Hämta klippen som krävs först. Hela nivå 1 blir cirka 1,5 MB med brotli (uträknat ur 422 byte per ruta).

**Dealerworkern**
- Jobbet ska baka med Games figurmodell och ge en telefon- och en datorfil per docka.
- Lägg in handkontakten i jobbet och pröva även mellan rutorna. Underkänn klipp där handen går under filten.
- Läs kroppsdelar ur lederna, inte ur fasta höjder. Ge ett tydligt fel om en bild saknas.
- Spärra publicering över gränsen. Förslag: högst 100 000 trianglar, 2048² färgbild och 3 MB för telefondockan.

## Öppna provet på din egen telefon

Telefonen ska vara på samma nät som datorn. Kör i PowerShell:

```powershell
cd C:\Users\jakem\dev\scoutgaming-arbete\telefonprov
node verktyg/server.mjs --telefon
```

- Öppna adressen som kommandot skriver ut (datorns adress på det lokala nätet, port 4390) i telefonen.
- Frågar Windows om Node får ta emot trafik: svara ja. Nätet är markerat som offentligt, så utan ett ja når telefonen troligen inte sidan. Jag har bara provat adressen från datorn själv.
- Sidan mäter i 20 sekunder och skriver resultatet längst ned. Prova **Telefon** och **Utan skugga**. Under 30 bilder per sekund i båda betyder att telefonen behöver reservläget.
- Stäng med Ctrl+C. Mätfilerna ligger i `ut/matning.json` och `ut/extra.json` i samma mapp.
