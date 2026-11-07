# Miljö v5: miljö och bord ur ett recept

Snabbskapar en miljö (bakgrund) och ett bord för Scoutgaming efter förebilden `C:\Users\jakem\Desktop\wow\blackjack-studio`
(läsreferens: inget av den kopieras hit; recepten pekar på dess texturer och panoraman med absoluta sökvägar). Dealern från
snabbläget (/snabb, dealerplanet 1080 × 1920 med relingen på rad 737) passas in i rummets bord, perspektiv och ljus.
Allt är lokal rendering: inga Runway-, OpenAI- eller Admin-anrop.

Verktyget ligger under `tools/` och inte i `apps/studio/`: det är ett fristående körbart skript som renderar filer för
uppladdning, utan route, UI eller Studio-schema, och Studios bygge ska inte dra in playwright eller sidorna här.

## Köra

```sh
node tools/miljo-v5/render.mjs --recept tools/miljo-v5/recept/skog.json --ut <mapp> [--loop] [--skala 2]
node --test tools/miljo-v5/test/*.test.mjs
```

Kräver huvudcheckoutens `node_modules` (i en worktree: `node tools/worktree-deps.mjs`): three.js och playwright-core och
sharp ur `apps/studio`. Chrome: `C:/Program Files/Google/Chrome/Application/chrome.exe` (WebGL via SwiftShader, ingen
GPU behövs). ffmpeg för `--loop`: CroupierTestTools-sökvägen eller `--ffmpeg <fil>`. Stillbilderna tar ca 20 s per
miljö, loopen ca 3 min (240 rutor).

Renderingarna committas inte; Jakobs utmapp är `C:\Users\jakem\dev\scoutgaming-recovery\2026-11-07\miljo-v5\<miljö>\`.

## Filerna i utmappen

| Fil | Innehåll |
| --- | --- |
| `bakgrund.png` | 1920 × 1440 (scenstandardens ram). De nedre 1080 raderna är exakt kamerans 16:9-band, de 360 ovanför huvudrum (`setViewOffset`: bandets projektion ändras inte). Rummet, markytan (skogen) och bordets slagskugga på skuggfångaren; inte bordet, inte dealern, inga effekter. Renderad i 2 × och nedskalad. |
| `bakgrund.png.v3.json` | V3-manifest, kind background. |
| `bord.png` | Bara bordet med alfa, samma kamera och ljus, renderat i 2 × och beskuret till alfans ram plus 2 bandpx tom kant (2305 × 846). |
| `bord.png.v3.json` | V3-manifest, kind table, med `placements` för Standard 2 (`kevin-astrid2-99d6447b`) och PAOW (`kevin-paow-c7138759`), `method: "förslag"`, och `contour` (se avvikelser). |
| `kontroll.png` | 1920 × 1440: bakgrund, Veras VILA nycklad, kroppen ovanför konturen bakom bordet, armar och händer framför; splitten är spelets (`contourOnDealer`, `contourRow`, `splitBodyAlpha`). |
| `kontroll-markerad.png` | Samma med väggzonen (gul), dealerplanet och rad 737 (blå), konturen (röd) och landningarna (grön = på filten). |
| `kontroll.json` | Alla mått: kamera, dealerplanet i band och värld, glapp, händer, huvud, landningar, placeringen. |
| `bakgrund-loop.mp4` (+ `.v3.json`) | Med `--loop`: 1920 × 1440, 10 s, 24 fps, sömlös (ruta 240 = ruta 0), effektlagren utan bord och dealer. |

## Recepten

`recept/skog.json`, `la.json`, `vegas.json`: rummet (`typ` `grounded` = GroundedSkybox(panorama, 8, 60) med markyta 11 m,
`sfar` = equirektangulär sfär r 60 centrerad på kameran, `foto` = plant foto 34 m brett på (0, 3,6, −10)), bordets palett
(`wood`, `rail`, `felt`, `brass`) och texturer, ljuset (sol = DirectionalLight, himmel = HemisphereLight, miljöljus ur
panoramat, exponering), kameran, dealern (VILA-bilden, handhöjd, handdjup, kroppsdjup) och effekterna. Ett nytt rum är en
ny receptfil. Paletten och texturerna får bytas; bordets mått kommer bara ur `lib/geometri.mjs` (`TABLE`).

Den neutrala kameran är standarden: ögat 2,9 m från (0, 1,48, 0,08), alltså 2,98 m från scenens mitt, på 1,48 m höjd,
riktad mot (0, 0,55, 0,05), 48° vertikalt över bandet vid zoom 100. `orbit`, `yaw`, `pitch` och `zoom` i receptets
`kamera` ger en ny rendering med egen placering (allt räknas om ur kameran); bordets mått och landningarna ändras inte.

## Måtten

- Bordet (förebildens geometri, `TABLE`): 297,0 × 141,8 × 84,5 cm, filten 80,9 cm, läderkantens topp 84,5 cm, rak sida mot
  dealern på z = −0,486 m, bågen mot spelarna, två ben med mässingsfötter och stag. Bilden 2305 × 846 px står i bandet på
  [383,5, 384, 1152,5, 423] (datorns bordsplan `width 0,60026, x −0,00013, y 0,355556`).
- Kameran: fokal 1212,9 px; relingens överkant mitt bakom bordet på bandrad 386,2. three.js och `geometri.mjs` projicerar
  identiskt (0,0000 px, mäts i varje körning).
- Dealerplanet: rad 737 på relingens överkant (0,845 m) i mittkolumnen, Veras fingertoppar (rad 839, mätt ur VILA) på
  0,815 m höjd. k = 0,2761 bandpx per planpx, planet [810,9, 182,7, 298,2, 530,2] i bandet; datorn `dealer {scale 0,490875,
  x 0, y −0,085397}`, mobilen `dealer {1, 0, 0}`, `table {width 3,864773, x −0,000838, y 0,379711}` (härledd genom
  dealerplanet som snabblägets stol). Kameravänt plan på djupet 3,66 m (z ≈ −0,66 m som förebildens kropp): 1,60 m högt,
  0,90 m brett, hörnen i världen (−0,45, 1,40, −0,84) … (0,45, −0,13, −0,35).
- Landningarna (PAOW:s, lika Standard 2) genom kameran ned på filten (y 0,809 m), världens (x, z) i meter:

  | Plats | x | z | Bandpx |
  | --- | --- | --- | --- |
  | 1 (box 0) | −0,269 | 0,310 | 841, 466 |
  | 2 | −0,172 | 0,432 | 881, 480 |
  | 3 | −0,084 | 0,501 | 920, 488 |
  | 4 (mitt) | 0,000 | 0,523 | 960, 491 |
  | 5 | 0,084 | 0,501 | 1000, 488 |
  | 6 | 0,172 | 0,432 | 1039, 480 |
  | 7 (box 6) | 0,269 | 0,310 | 1079, 466 |
  | Dealerns kort | 0,000 | −0,067 | 960, 430 |

  Alla kort ligger på filten (minst 0,14 m in) och syns ovanför den närmre relingen. Trycket (en ring per plats, en ram för
  dealerns kort) ritas i bild runt varje landning i kortets storlek och projiceras ned på filten.
- Inpassningen (samma i alla tre rummen): glapp mellan kroppens nederkant (rad 737) och relingens överkant i dealerns
  mittkolumn −0,17 px mot konturen och +0,2 px mot bordsbildens alfa; huvudet [930, 225, 985, 286] i bandet ligger i
  väggzonen [760, 60, 1160, 415]; händernas pixlar under konturen ligger 71 % på läderkanten och 29 % på filten, de nedersta
  12 raderna (fingertopparna) 100 % på filten, inget utanför bordet.
- Panoramaupplösning: bandets horisontella fält är 76,7°. Skogen (4096 × 2048) ger 873 källpx över bandets 1920 (2,2 ×
  uppskalad), LA och Vegas (1774 × 887) 378 källpx (5,1 ×): de blir mjuka. Större panoraman höjer skärpan utan kodändring.

## Avvikelser från TABLE_STANDARD, J3 och manifestformatet

1. **Bordet är inte J3/bord A.** v5-bordet renderas ur 3D-geometrin; bilden är 2305 × 846, inte 2048 × 928, och
   `tableContourFor()` känner bara J3:s mått. Konturen kommer ur projektionen (16 punkter, högst 0,9 px från kanten).
2. **`contour` i bordets V3-manifest.** V3 har ingen nyckel för konturen och `validateMediaStandardV3` nekar okända nycklar.
   Manifestet bär därför `contour` på toppnivå utöver V3; utan den (`strictV3()` i `lib/placering.mjs`) är det giltigt V3
   och placeringarna går genom `applyTableStandard` med konturen (provat). Före uppladdning: ta bort nyckeln och lägg
   konturen på blackjackTables-raden, eller utöka V3 med en valfri `contour` som `tableStandardFor` läser.
3. **Konturen ligger 1 px ovanför relingen** (`bord.konturLyftPx`, standard 1): kantutjämningens översta rad hamnar under
   armarna i stället för som en ljus rand över dem. Kroppens nederkant mäts fortfarande mot den verkliga kanten.
4. **Kontaktraden** (`dealerSplit.y`) är 737/1920 = 0,383854, inte J3:s 0,3925: den gäller bara där konturen saknas.
5. **Ingen spread** (`autoScale.adjust.spread`, standarden 1,7): de tryckta platserna står där korten faktiskt landar, så
   korten ska vila i dem. Följd: platserna samlas inom ±0,27 m kring mitten av ett 2,97 m brett bord (filmens räckvidd).
   Bredare platser kräver spread (korten glider då ut ur trycket) eller en filmbank inspelad för det här bordet.
6. **Dealern är mindre i bild**: datorns `scale` 0,49 mot 1,1 i Standard 2:s placering, eftersom den neutrala kameran är
   förebildens vida vy. Hon är 1,60 m plan på 3,66 m djup, alltså naturlig storlek bakom ett 3 m-bord.
7. **Handankarets djup** är −0,2324 m, inte förebildens −0,2: med −0,2 hamnade plats 3–5 delvis under den närmre relingen i
   bild (upp till 11 px). `fitDealerPlacement` väljer djupet närmast receptets där alla landningar syns (centimetersteg och
   halvering); höjden 0,815 m och rad 737 på relingen gäller oförändrat.
8. **Kortets perspektiv**: filmkortet 78 × 106 px blir ca 5 × 23–35 cm på filten, eftersom filmen är tagen brantare än v5-
   kameran. Ringarna är därför ritade i bild och ser rätt ut från den neutrala kameran; från en annan kamera blir de
   avlånga. Det är filmens perspektiv, inte bordets.
9. **Placeringen är `förslag`**, aldrig `uppmätt`: ingen har sett den i spelet.
10. **Skon**: Veras VILA har filmens akrylsko med ett mörkt kort till höger om händerna; den syns i kontrollbilden.
    Standardens sko (`TABLE_STANDARD.shoe`, på dealerplanet) är inte omräknad för v5.
11. **Bakgrund och effekter är skilda**: `bakgrund.png` är utan effekter; klockan och partiklarna finns bara i loopen.
    Klockan står still i loopen (en visare kan inte gå runt på 10 s utan att visa fel tid). Löv och eldflugor hålls bakom
    dealern och vid sidorna, eftersom bord och dealer ritas ovanpå loopen.
12. **Vegas-ljuset** är ljusare än förebildens (sol 0,9 i stället för 0,35, himmel 1,3, miljöljus 1,4), annars blev filten
    svart. Skogen och LA har förebildens dagsljus.

## Ersätta Admins panoraman

Jakob laddade 7 nov upp förebildens LA- och Vegas-panoraman som material i Admin; de är 1774 × 887 och markeras "Avviker:
för liten (minst 1920 × 1080)". v5-renderingarna ersätter dem med Admins **Ersätt** (samma material-id, nya bytes):

| Material i Admin | Nuvarande bytes | Ersätts med |
| --- | --- | --- |
| "vegas panorama", id `d951f3f3…` | förebildens `scene/assets/vegas-panorama.jpg`, sha256 `f3d13ff2009d9f19…` (kontrollerad) | `scoutgaming-recovery/2026-11-07/miljo-v5/vegas/bakgrund.png` |
| "la panorama", id `2cae7f11…` | förebildens `scene/assets/la-panorama.jpg`, sha256 `84d3a766369aec41…` (jämför med materialets sha i Admin) | `scoutgaming-recovery/2026-11-07/miljo-v5/la/bakgrund.png` |

De nya filerna är 1920 × 1440 (4:3-ramen, bandet nederst) genom den neutrala kameran, så panoramats projektion är redan
gjord: Admin ska visa dem som en vanlig ramad bakgrund, inte panorera dem som panorama. Mjukheten är källans egen (three.js
linjära filtrering av 1774-px-panoramat på sfären, renderat i 2 × och nedskalat med lanczos); ingen skärpning eller
annan uppskalning läggs till. Ingen uppladdning görs av verktyget.

## Kvar att göra

- Ladda upp i Admin: `bakgrund.png` som bakgrund (4:3-ramen) och `bord.png` som bord med `strictV3`-manifestet och konturen
  på blackjackTables-raden (eller V3 utökat med `contour`), välj placeringen för dealerns filmbank och se den i spelet;
  först då kan `method` bli `uppmätt`.
- Effektloopen som bakgrund: `bakgrund-loop.mp4` är 1920 × 1440 och sömlös; att spelet visar en videobakgrund med 4:3-ramen
  är inte provat här.
- Sko och kontaktskugga för v5-bordet, och en dealer filmad i v5-kamerans vinkel (punkt 5 och 8).
