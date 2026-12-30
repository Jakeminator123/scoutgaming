# PR 2b: korten på bordet

**Slutsats:** omkring 1 150 rader med prov (skattat), i tre delar. Inget nytt beroende, ingen ny fil att hämta och ingen ändring i `granser.json`. Alla kort ritas som ett enda nät ur fyra hörn per kort, så att samma lager tar liggande kort, kort i dockans hand och kort ur en film. Kortens bilder ritas i kod. Provsidan får scenen **Korten**: kort som ligger, vänds och samlas in, och hand 3 och 4 i sin rätta storlek.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `visning/scen3d/typer.ts` | Typerna `Kortmotiv`, `Bordskort`, `Lostkort`, `Bordsbild`, och det av `Pensel` som kortens bilder behöver | 45 | A |
| `visning/scen3d/index.ts` | `lagg` i dörren, och prövningen av scenens `platsversion` | 35 | A |
| `visning/scen3d/kortlager.ts` | Nätet: framsida, baksida och kant med rundade hörn, skrivet ur fyra hörn per kort. Kort som överlappar läggs ovanpå varandra | 160 | A |
| `visning/scen3d/kortbild.ts` | En bild med 52 framsidor, baksidan och papperskanten, ritad en gång när första kortet läggs | 150 | B |
| `visning/scen3d/kortbana.ts` | Ren räkning: kortets fyra hörn under en vändning, och alla kort under insamlingen | 110 | C |
| `prov/klick/sida/korten.ts` | Scenen Korten: tid, slinga och `stall(ruta)` | 100 | C |
| `prov/klick/sida/{bordet,lista,start,webbtyper}.ts`, `kontrakt.ts` | Uppstarten som Bordet och Korten delar, en rad per scen | 60 | C |
| `LAS-MIG.md` i `visning/scen3d` och `prov/klick` | Lagret, hörnens ordning, scenen | 40 | A, C |
| Prov | Avsnitt 4 | 450 | Alla |

**Avgöranden**

1. **Lagret känner inte till tiden.** `lagg(bild)` tar hela bilden varje gång och lägger den direkt. Den som spelar räknar tiden: provsidan nu, dockspelaren och reservtrappan senare. Den som ansluter sent får då rätt kort med ett anrop. `index.ts` får ingen slinga.
2. **Hörnens ordning är `kortHorn`:s:** nära vänster, nära höger, borta höger, borta vänster, sett på framsidan. Framsidan syns när hörnen går motsols uppifrån. En vändning är därför bara nya hörn.
3. **`motiv: null` är ett kort som ingen vet valören på.** Det har baksida på båda sidor. Scenen kan aldrig visa ett dolt kort, eftersom den inte har det.
4. **Framsidorna ritas i kod, och casinos bild tas inte med.** Den är fri (CC0, läst), men dess valör är omkring 8 % av kortets bredd (mätt i bilden). Ett helt kort är 22 × 16 punkter på en telefon och 40 × 28 på en dator (räknat), så valören blir 2 till 3 punkter. Vår valör är omkring en fjärdedel av bredden, med en stor färg i mitten. Klädda kort får bokstaven, ingen figur. Baksidan är casinos: röd med rutor och vit kant, som `kort-ytor.ts` ritar den. Färgerna ♠ ♥ ♦ ♣ ritas som former, aldrig som text, eftersom telefoner annars kan byta dem mot bildtecken.
5. **Valören står borta till vänster och nära till höger.** Då syns minst 40 % av ett av hörnen på varje kort, i alla 28 händer med upp till sju kort. Det andra paret hade täckts helt i P2H2 (räknat).
6. **Kort på kort:** lagret räknas med `overlappar` mot tidigare kort i listan, en korttjocklek per steg. Nätet rymmer 320 kort, som är det mesta som kan ligga ute (F9). Fler ger ett fel.
7. **Skuggan** räknas om efter varje `lagg`, bara på *dator* och *telefon*. Storlek och pixeltäthet rörs inte; bara `scen.ts` sätter dem, och bara när måtten ändras.
8. **Lagret skapas vid det första kortet.** Bordet utan kort tar inget extra grafikminne.
9. **Vändningen** går runt kortets långsida. Kortet lyfts så mycket att ingen kant går under filten. **Insamlingen** går i casinos ordning: plats 7 till 1, sist dealerns kort. Varje plats glider som en bunt till slaskens plats och försvinner där.

**Lämnas till en senare leverans**

| Vad | Till |
|---|---|
| Marker. Ingen har markstaplarna än | 6a, som får dem ur 5.2 PR 0 |
| Skon och slasken. Korten samlas till slaskens plats, men lådan syns inte | 3b |
| Knapparna spela, pausa och stega | 2 |
| Kortet i dockans hand: dockspelaren skickar in hörnen som `losa` | 2 |
| Kort under filmen, `kort(ruta)` och toning | 4, 6a |
| Vilket kort som hör till vilken plats vid en delning (casino `kortvila.ts`, med prov) | 6a, i `spel/blackjack/klient` |
| Summan som siffra vid varje hand | 5.2 |

**Blir det över 1 500 rader:** insamlingen flyttas till 6a. Ligga och vända går in.

## 2. Det ägaren kan se

```
node prov/klick/provsida.ts --filer <mappen med bord.glb> --port 4420
```

Öppna adressen och välj **Korten**. Utan `--filer` ligger korten på provbordet.

| Val | Svar, förvalet först |
|---|---|
| Kort | *Två kort var*, *Delat till fyra*, *Många kort* |
| Visa | *Ligger*, *Vänds*, *Samlas in* |
| Filt och Bakgrund | Samma som för Bordet |

- *Två kort var* har dealerns andra kort med baksidan upp. *Vänds* vänder just det, om och om igen.
- *Delat till fyra* visar alla 28 händer på en gång. **Hand 3 och 4 har 0,6 av full storlek, 38 × 53 mm: det är den här bilden ägaren ska ta ställning till.** På skärmen blir ett sådant kort omkring 21 × 14 punkter på en dator och 11 × 7 på en telefon (räknat).
- *Många kort* är sju kort i hand 1 på varje plats och tolv hos dealern.
- Den som har valt mindre rörelse på sin enhet ser första rutan, och sidan säger det.

## 3. Dörrar

```ts
// @scout/visning-scen3d
/** Samma r och s som speltypens Kort, som scenen inte får läsa. */
export type Kortmotiv = {
  readonly r: 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
  readonly s: '♠' | '♥' | '♦' | '♣';
};
/** Ett kort på sin plats. Med motiv ligger det med framsidan upp, utan med baksidan upp. */
export type Bordskort = { readonly id: KortId; readonly motiv: Kortmotiv | null };
/** Ett kort i rörelse, i meter i bordets koordinater. Hörnen i kortHorn:s ordning, sett på framsidan. */
export type Lostkort = { readonly horn: Fyrhorning; readonly motiv: Kortmotiv | null };
export type Bordsbild = { readonly kort: readonly Bordskort[]; readonly losa?: readonly Lostkort[] };

export type Uppspelare = { /* som i dag */
  /**
   * Allt som ska ligga på bordet, direkt på plats. Ersätter den förra bilden. Före `klar` sparas bilden och visas med bordet.
   * Kastar ett fel vid en okänd plats, samma plats två gånger eller för många kort. Den förra bilden är då kvar.
   */
  lagg(bild: Bordsbild): void;
};
// skapaUppspelare kastar nu också om scenens platsversion är en annan än PLATSVERSION.

/** Andel 0 är baksidan upp, 1 är framsidan upp, precis på `lage`. */
export function vandning(lage: Kortlage, andel: number): Fyrhorning;
/** Andel 0 är `kort` som de ligger, 1 är ett tomt bord. */
export function insamling(kort: readonly Bordskort[], andel: number): Bordsbild;

// Inne i visning/scen3d. Del A skriver typerna, A och B koden.
export function skapaKortlager(scen: Scene, bild: Texture): Scendel & { lagg(bild: Bordsbild): void };  // slapp() tar inte bilden
export type Ruta = { readonly u0: number; readonly v0: number; readonly u1: number; readonly v1: number };
export function ruta(motiv: Kortmotiv | null | 'kant'): Ruta;       // var i bilden motivet står. v0 är nederkanten
export function ritaKortbild(): Texture;                             // kastar i klartext om webbläsaren inte kan rita

// Till Pensel i typer.ts: moveTo, lineTo, bezierCurveTo, closePath, rect, clip, fill, scale

// prov/klick/kontrakt.ts. Proven lägger egna kort utan att starta om.
export type Kortsida = Bordssida & Pick<Uppspelare, 'lagg'>;
```

## 4. Prov

Två fall flyttas ur casino (`dockan/tester/kortyta.test.ts`) och skrivs om. Omkring 15 är nya.

| Prov | Källa | Faller när |
|---|---|---|
| Kortets kontur, bildens läge och kanten har måtten i `MATT.kort`, i full storlek och i 0,6 | Casino 1 | Hörnen är fel, eller bilden är sned |
| Vändningen i 240 steg: inget hörn under filten, bredd och längd är desamma, och slutet är exakt `kortHorn` | Casino 1 | Kortet går genom bordet |
| Framsidan pekar upp för varje plats i `HANDER` och `DEALERN`. Med `null` finns ingen framsida i nätet | Ny | Valören syns på fel sida |
| Alla kort i en hand med elva kort har var sin höjd, och två kort som inte överlappar ligger båda på filten | Ny | Korten flimrar i varandra |
| 320 kort går, 321 kastar. Okänd plats och samma plats två gånger kastar, och den förra bilden är kvar | Ny | Halva bordet byts |
| 52 motiv, baksidan och kanten har var sin ruta, och ingen går in i en annan | Ny | Fel valör visas |
| Minst 35 % av ett hörn med valör syns på varje kort, i alla 28 händer med 2 till 7 kort. Storleken läses ur `kortbild.ts` | Ny | Valören täcks av nästa kort |
| Insamlingen: plats 7 först och dealern sist, inget kort under filten, inget kort försvinner före slasken, tomt vid 1 | Ny | Ordningen är omkastad |
| Fel `platsversion` nekas före starten | Ny | En gammal scen lägger korten fel |
| **I Chrome:** papper syns på plats 1, 4 och 7 och hos dealern, rött på dealerns andra kort. Papperet är ljust på alla fyra filtar | Ny | Korten är grå eller borta |
| **I Chrome:** *Delat till fyra*: alla 28 händer syns på sina punkter | Ny | En plats saknas |
| **I Chrome:** *Vänds* går från rött till papper, och *Samlas in* slutar med samma bild som ett tomt bord | Ny | Något ligger kvar |
| **I Chrome:** 50 `lagg` ger samma `minne()` och sätter aldrig ytans storlek | Ny | Något läcker |
| **I Chrome:** rörelsen spelas av sig själv, och står still vid mindre rörelse | Ny | Slingan går ändå |

De färdiga proven av sidan (starta, stänga, starta igen, 390 punkter, tom konsol) går genom listan och prövar Korten utan ny kod. Tre svar på *Visa* och inte en scen var håller antalet starter nere. Kvittot säger också kortens storlek på skärmen, papperets färg på varje filt, och tiden för en `lagg` med 320 kort.

## 5. Beroenden och `granser.json`

Inget nytt beroende, ingen ändrad `package.json`, ingen ändring i `package-lock.json` eller `granser.json`. Allt som läses finns redan: `@scout/innehall-bord/{platser,geometri,matt,format}` och `three`. Ingen kör `npm install`.

**Till ledaren**

- `plan-5-1.md` räknar marker till `kortlager.ts` men inte till PR 2b. De bör skrivas in i 6a.
- Hand 3 och 4 går inte att läsa på en telefon, och hand 1 knappt. Summan som siffra vid varje hand (regel 4 i `scenytan.md`) behövs därför i 5.2, och kan inte strykas.
- Vill ägaren ha casinos klädda kort med figurer byts bara `kortbild.ts`. Bilden måste då ligga i det publika fillagret.
- PR 2 skriver också i `index.ts`, `typer.ts`, `sida/lista.ts` och `sida/start.ts`. Den som går in sist lägger sina rader bredvid.
- Källfilerna i casino har personnamn i filnamn och sökvägar i proven, och licensfilen har ett. Inget av dem skrivs av.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: kortlagret | `visning/scen3d/{typer,index,kortlager}.ts`, `visning/scen3d/LAS-MIG.md`, `visning/scen3d/prov/kortlager.test.ts` | Inget. Skriver **först av allt** `typer.ts` och exporterna i `index.ts` |
| B: kortens bilder | `visning/scen3d/kortbild.ts`, `visning/scen3d/prov/kortbild.test.ts` | A:s första steg |
| C: banorna och provsidan | `visning/scen3d/kortbana.ts`, `visning/scen3d/prov/kortbana.test.ts`, `prov/klick` utom `sida/provdockan.ts` och `package.json` | A:s första steg. Webbläsarproven körs klart när A och B är inne |
