# 6.5-F4: friläggningen, hålspärren, masken och mätningen

**Slutsats:** två nya dörrar i `innehall/filmklipp`. `./frilagg` gör en ruta mot grönt till spelarens form, med bilden överst och masken under. `./matning` säger hur mycket bilden hoppar vid ett snitt och om en kodad film har upprepade rutor. Bara räkning på bildpunkter. Omkring 650 rader med prov (skattat; förplanens rad säger 520). Inget nytt beroende och ingen ändring i `granser.json`.

**F4 äger `matning.ts`.** F5 är korten: `kortfoljd.ts`, `flytta-hand.ts` och en ny funktion i `kortspar.ts`. F5 rör inte `matning.ts`.

## 1. Innehåll

| Fil i `innehall/filmklipp/` | Gör | Rader | Del |
|---|---|---:|---|
| `gront.ts` | När en punkt räknas som grön. Delas av de två andra. Intern, ingen dörr | 15 | 1 |
| `frilagg.ts` | Mäter det rena gröna över en tagning, och frilägger en ruta i taget | 230 | 1 |
| `package.json`, `LAS-MIG.md` | De två dörrarna, sist i listan, och hur räkningen går till | 30 | 1 |
| `prov/frilagg.test.ts` | Ritade rutor | 220 | 1 |
| `matning.ts` | Hoppet mellan två rutor, och upprepade rutor | 60 | 2 |
| `prov/matning.test.ts` | Ritade rutor och påhittade följder | 95 | 2 |

**Så räknas friläggningen**

1. **Det rena gröna** mäts över hela tagningen, i ett rutnät över bilden. Varje fält får sin ljusaste gröna färg, så en skugga som rör sig räknas inte in. Ett fält som dealern alltid täcker, eller som ligger i en skugga som aldrig flyttar sig, får färgen av fälten intill. Rutans eget ljus räknas bort, så att en kamera som ändrar ljuset inte ger en slöja.
2. **Bakgrund** är det som är tydligt grönt mot det rena gröna på samma ställe, också i en glipa mellan arm och kropp. Mörkt grönt räknas bara om rött är lika litet som i det rena gröna. Så blir grönt sken på mörkt tyg inget hål.
3. **Genomskinligt** blir bara det som hänger ihop med bakgrunden. I kanten är täckningen var punkten ligger mellan det gröna intill, även i skugga, och dealerns färg intill. Sex punkter in vid 1280 punkters bredd är täckningen alltid hel. Måtten följer bildens bredd.
4. **Skuggan** är en kvot mot det rena gröna och blir svart med delvis täckning. Småbrus ger ingen skugga, och den blir aldrig mörkare än 0,6.
5. **Färgen** skrivs gånger täckningen, på svart. Grönt dras ner i kanten. Längre in är färgen orörd.
6. **Hålspärren** svarar med ytan och platsen när något grönaktigt inne i dealern är större än 30 punkter vid 1280, när grönt i en annan ton än skärmens är bredare än ungefär 13 punkter, eller när mörkgrönt är bredare än en kontaktskugga. Punkterna inne i dealern står kvar som täckta. Bildens kant räknas inte som bakgrund, eftersom ett plagg kan nå dit.

**Masken** har samma mening som i `visning/scen3d/filmyta.ts`: vitt syns, svart är genomskinligt. Ytan läser masken genom en kurva (`smoothstep` från 0,02 till 0,98) och väntar sig färg på svart. Masken skrivs därför genom kurvan baklänges, så att täckningen vid bordet blir den som räknades. Annars blir halva kanter för ljusa eller för mörka.

**Lämnas till senare**

- Hålet där filmens eget kort syns: 6.5-4, som har kortets hörn. Det behövs bara för köpt film.
- Gränserna för grönt, gult och rött vid ett snitt: 6.5-2, med riktig film. Mjuk skarv: 6.5-6.
- Läsa och skriva film, välja storlek och spara mätningen: 6.5-1 och 6.5-3. `tjanster/dealerworker/film/ffmpeg.ts` finns redan.

**Tas inte med:** `dealerarm()`, bordet, skon, kameran och 4K ur förlagorna, och kravet i games att dealern är en enda sammanhängande yta i fast storlek. `flytta()` och tidens knutar hör till F5 och F2.

**Känd gräns:** ett plagg i skärmens egen ton (rött och blått mot grönt inom 0,12) går inte att skilja från en glipa. Det syns när klippet granskas. Alla kända gränser står i `LAS-MIG.md`.

## 2. Det ägaren ser

Inget i webben eller studion. På den egna datorn:

```
node verktyg/prov.ts innehall/filmklipp
```

## 3. Dörrar

Båda är beställda i `dorrar-6.md` (*Friläggning, kortspår, kortföljd, mätning*) och läses av 6.5-1, 6.5-2 och 6.5-3. Inga andra dörrar ändras. Rutor är `rgb24`, som `medRutor` ger och `skrivFilm` tar.

```ts
// @scout/innehall-filmklipp/frilagg
export type Storlek = { readonly bredd: number; readonly hojd: number };
/** Del av bilden, i andelar från 0 till 1. */
export type Bilddel = { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
/** Det rena gröna i ett rutnät över hela bilden, rad för rad: rött, grönt och blått per fält. Det som sparas i film_takes.measured. */
export type RentGront = { readonly form: 1; readonly kolumner: number; readonly rader: number; readonly farger: readonly number[] };

/** Tar en ruta i taget, så att en lång tagning ryms i minnet. Null när filmen inte har någon grön bakgrund. */
export function skapaGronmatning(bild: Storlek): { lagg(ruta: Uint8Array): void; klar(): RentGront | null };

/** Var spärren slog till, i bildens punkter. */
export type Hal = { readonly punkter: number; readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
/** `ruta` är dubbelt så hög som bilden: bilden på svart överst, masken under. */
export type Frilagd = { readonly ruta: Uint8Array; readonly hal: Hal | null };

/** `del` är den del av tagningens bild som rutorna visar, och är hela bilden om den saknas. Bredd och höjd ska vara jämna tal. */
export function skapaFrilaggning(gront: RentGront, bild: Storlek, del?: Bilddel): (ruta: Uint8Array) => Frilagd;

// @scout/innehall-filmklipp/matning
/**
 * Medelskillnaden mellan två lika stora rutor, 0 till 255. `bild` räknar allt utom det som är grönt i båda. `gront` är
 * skillnaden i det gröna för sig, och null när inget är grönt i båda.
 */
export function hoppMellan(a: Uint8Array, b: Uint8Array): { readonly bild: number; readonly gront: number | null };

/** Rutorna i klippet, från 0, som är lika rutan före fast källan rör sig där. Stegen är `bild` ur hoppMellan, ruta för ruta. */
export function upprepadeRutor(kallansSteg: readonly number[], klippetsSteg: readonly number[]): readonly number[];
```

- Varje frilagd ruta är ett nytt fält, så att den som skriver filmen får behålla den. Arbetsminnet återanvänds.
- Fel storlek på en ruta, udda mått och en mätning med fel antal tal ger ett fel med en mening.
- Casinos `rutsteg` och `ankaravstand` blir samma funktion, `hoppMellan`. Undantaget för rutor som hålls med flit utgår: kapningen håller inga rutor.
- Upprepade rutor läses i liten bild (160 punkter bred), som i förlagan. Annars drunknar stegen i kodningens brus.

## 4. Prov

Proven ritar sina rutor i minnet. Alla data är påhittade.

| Ur förlagan | Fall där | Hit | Del |
|---|---:|---:|---|
| casino `dubbletter.test.ts` | 5 | 4: tre flyttas med nya tal, brusprovet skrivs om utan FFmpeg | 2 |
| casino `ankaravstand.test.ts` | 1 | 1 | 2 |
| casino `lagg-pa-bord.test.ts` | 8 | 1 som idé: hud och grönt inne i dealern täcks, en glipa är klar, kanten är halv, i två bredder | 1 |
| gamla `snabb-gron-enhet.test.mjs` | – | 2 som idé: en liten grön yta i figuren är orörd, och ett grönt plagg fäller spärren | 1 |

| Nya prov | Fall | Del |
|---|---:|---|
| Det rena gröna: ojämnt ljus, en skugga som flyttar sig, ett fält som alltid är täckt, och null utan grönt | 3 | 1 |
| Grönt sken på mörkt tyg och mörkt hår är helt täckta | 1 | 1 |
| Skuggan: rätt kvot, taket, ingen skugga av brus, och ingen mörk rand mellan en hand och dess skugga | 2 | 1 |
| Mörkgrönt plagg som rör skärmen fäller spärren. En smal kontaktskugga gör det inte | 1 | 1 |
| Masken genom ytans egen kurva ger tillbaka täckningen, färgen är aldrig ljusare än den, och det tomma är helt svart i båda halvorna | 2 | 1 |
| En del av bilden ger samma svar som samma del av hela rutan. Fel storlek nekas | 2 | 1 |
| `hoppMellan`: samma ruta ger 0, åt båda hållen lika, och olika stora rutor nekas | 1 | 2 |

`innehall` får inte läsa `visning`, så provet skriver av kurvan med en hänvisning till `filmyta.ts`.

**Farten** mäts en gång för hand på en ritad ruta om 1152 × 960, med ett tillfälligt skript utanför repot. Talet skrivs i kvittot som mätt på en lastad dator. Inget prov har en tidsgräns.

## 5. Beroenden och gränser

Inget nytt beroende, ingen ny rad i `granser.json` och ingen ändring i låsfilen. Filerna läser inget annat paket. Ingen delad fil utanför paketet ändras.

## 6. Delar

1. **Friläggningen:** `gront.ts`, `frilagg.ts`, `package.json`, `LAS-MIG.md` och `prov/frilagg.test.ts`. Skriver först av allt `gront.ts` och de två raderna i `exports`.
2. **Mätningen:** `matning.ts` och `prov/matning.test.ts`. Läser `gront.ts` som del 1 skriver först.

## Till ledaren

- **Till 5.1 och `visning/scen3d`:** ändras kurvan i `medMask()` i `filmyta.ts` måste den ändras i `frilagg.ts` också. En rad om det i `filmyta.ts` vore bra, men filen är inte det här ledets.
- **Till 6.5-F3:** `film_takes.measured` är `RentGront`, bara tal.
- **Till 6.5-3:** ett klipp där någon ruta har `hal` ska inte bli färdigt. Spärrens gränser är satta efter förlagan och ritade bilder. De behöver prövas mot den första riktiga filmen.
