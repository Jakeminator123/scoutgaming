# PR 5d: kartan över klippen

**Slutsats:** omkring 1 600 rader med prov (skattat; förplanen sa 750), i tre delar. Steg 3 i studion visar rundan stadium för stadium, given som plats gånger kort, hålen, och klippkortet för rutan man väljer. Bara läsning: ingen rutt, ingen databasfil, inget nytt yttre beroende, ingen ändring i `granser.json`.

## 1. Innehåll

Allt utan mapp ligger i `ytor/studio/app/(studion)/3-rorelser/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `karta.ts` | Ren kod: rutorna ur kontraktet, raderna i sina rutor, läget, skälet till ett hål, summorna, rutnätet, den läsbara raden | 210 | underlaget |
| `tangenter.ts` | Ren kod: vart en piltangent går i rutnätet | 35 | underlaget |
| `underlag.ts` | Bara servern: kartan ur standard-1, och filmerna som ingen har tolkat | 40 | underlaget |
| `ytor/studio/texter/kartan.ts` | Alla ord på sidan | 130 | underlaget |
| `ytor/studio/package.json`, låsfilen | Tre rader, avsnitt 5 | 10 | underlaget |
| `page.tsx` | `skyddadSida('/3-rorelser', …)` med kartan i skalet | 30 | kartan |
| `kartan.tsx` | Håller valen (stadium, hand, filter, ruta) och sätter ihop delarna | 150 | kartan |
| `rundan.tsx`, `filtren.tsx` | Summan och en ruta per stadium. *Det som krävs* eller *Allt*, nivå, *Bara det som saknas* | 120 | kartan |
| `rutnat.tsx`, `rutrad.tsx`, `ruta.tsx` | Tabellen plats gånger kort eller hand, raden med övriga rutor, och själva rutan | 190 | kartan |
| `utan-ruta.tsx` | Filmerna som inte är tolkade, hopfällda under kartan | 35 | kartan |
| `ytor/studio/texter/studio.ts`, `delar/kartbild.tsx`, `ytor/studio/LAS-MIG.md` | Stegets text, den ritade bilden tas bort med sina ord, avsnittet *Steg 3* | 50 | kartan |
| `hogerruta.tsx` | Bara ordningen: vilka delar som visas för en ruta, ett hål och inget val | 60 | klippkortet |
| `namnet.tsx`, `vagarna.tsx`, `klippen.tsx`, `tagningen.tsx`, `halet.tsx` | En fil per del, se avgörande 7 | 170 | klippkortet |
| `prov/klick/startat/sidan/kartan.ts`, `start.test.ts`, `prov/klick/LAS-MIG.md` | Klickprovet, avsnitt 4 | 120 | klippkortet |
| Prov i `3-rorelser/prov/` | Avsnitt 4 | 260 | underlaget |

**Avgöranden**

1. **Det som krävs kommer ur kontraktet, aldrig ur listan.** `HANDLINGAR` i `spel/blackjack/kontrakt` ger stadiet, kravet och vilka mål som finns. Räknades det ur listan kunde ett hål aldrig synas. Krävt är: varje handling med `kravs`, korten 1 till 7 för hand 1 på sju platser och för dealern, och insamlingen med och utan plats. Hand 2 till 4 krävs inte, samma regel som `uppgifter`.
2. **Rutor som inte krävs men som spelet kan behöva** syns under *Allt*, också när de saknas: hand 2 till 4 från kort 2 (kort 1 läggs av delningen), delning, pek, marker, försäkring, väntan vid skon. TILLBAKA får bara de rutor som listan har, för hemvägen ingår i given. En rad med ett mål utanför tabellen får en egen ruta, så inget klipp försvinner.
3. **En ruta har ett av tre lägen:** *finns* (minst ett förval), *bortvald* (klipp men inget förval) och *saknas*. Bara *finns* räknas som finns. De två andra ritas ihåliga, och klippkortet säger skälet: saknas och krävs, saknas men spelet går ändå, klippen är bortvalda, eller finns först på en högre nivå. Kort 8 och senare är inget hål: en rad under rutnätet säger att de visas utan eget klipp.
4. **Summan räknas på ett ställe,** `summera`, och är alltid summan av rutorna i urvalet. Överst står *finns av krävs*, och bredvid hur många rutor som saknas i resten. Ett stadium utan krav säger *Krävs inte*, aldrig *0 av 0*. *Bara det som saknas* döljer rutor men ändrar aldrig en summa. Bara en hand syns åt gången, så då säger sidan också vilka andra händer som har hål.
5. **Nivån betyder *upp till nivå N*:** det som bara finns högre upp blir ett hål med det skälet. Då syns vad de första leveranserna räcker till. Parkerade klipp kommer bara med under *Alla nivåer*, som är förvalt.
6. **Kartan tar listan med lägen som argument:** `Schemarad[]`, där `val`, `hurOfta` och `slutord` redan finns. 6.2-1 lägger dealerns val ovanpå raderna och anropar samma funktion.
7. **Klippkortet:** namnet och den läsbara raden, vägarna när rutan har flera, förvalet och varianterna med längd och metod, och ur vilka rutor i filmen klippet är. Knapparna för förval, variant och *Välj bort* hör till 6.2-1 och får en egen fil i `hogerruta.tsx`. Inget på sidan säger att de kommer.
8. **Till webbläsaren går bara det som visas.** Avtryck, segment, kategori och mapp stannar på servern. Bara `page.tsx` läser `underlag.ts`.
9. **Rutnätet är en tabell med ett enda stopp för Tab.** Pilarna, Home och End går mellan rutorna, och Enter väljer. På 320 px rullar tabellen i sin egen ram med platsens namn kvar, för sju rutor på 44 px får inte plats. Sidan själv rullar aldrig i sidled. Under 1 024 px ligger klippkortet under kartan: fokus går dit vid ett val, och *Till kartan* går tillbaka till rutan.

**Avvikelser från förplanen**

- **Dealerns egna klipp visas inte.** Ingen dörr läser en dealers bakade klipp än, och valens läsning (`lasKlippval`) går in samtidigt från ett annat led. Sidan säger att den visar rörelserna som alla dealrar delar.
- **TILLBAKA ritas som samma rutnät som given,** inte som en rad: annars blir det en vägg av rutor.
- **Antalet vägar står på klippkortet,** inte i rutan. Nästan varje ruta i given har flera, och en siffra i varje ruta säger inget utan förklaring.
- **Valen står inte i adressen,** så `sidor.ts` rörs inte. 5e lägger till 3D-regeln där.

**Lämnas:** spela klippet och grannarna (5e), välja, flytta och radera (6.2-1 till 6.2-4), beställa (6.4-2), dealerns egna klipp (6.2-1), om dealern når rutan från vilan (`ospelbara`, prövas när scenen låses). Förhandsvisningens steg 3 i webben står kvar, för den visar också det som 6.2-1 ska göra.

## 2. Det ägaren kan se

```
node prov/klick/start.ts --port 4870
```

Logga in på `http://localhost:4870/logga-in` med Scoutkontot som skrivs ut, välj *Utvecklare* och öppna steg 3, *Rörelser* (`/studio/3-rorelser`).

1. Rundan från vila till avslut, med *finns av krävs* i varje stadium och hela summan överst.
2. *Giv*: plats 1 till 7 och dealern, gånger kort 1 till 7. Byt till *Allt* och *Hand 3*: hålen är ihåliga.
3. *Bara det som saknas* visar bara hålen. *Upp till nivå 1* visar vad de första klippen räcker till.
4. Tryck på en ruta: namnet, till exempel *Kort 3 till plats 2*, raden `GIV A2.3-P2H1C3-A2.3`, vägarna, förvalet, längden och tagningen. Ett hål säger varför.
5. Samma sak med bara tangentbordet, och på en telefon som är 320 px bred.

## 3. Dörrar

Inget pakets `exports` ändras. Mellan delarna, i `3-rorelser/`:

```ts
// karta.ts, ren kod som når webbläsaren
export type Metod = 'rorelse' | 'film';
export type Tagningsbit = { readonly film: number; readonly fran: string; readonly till: string; readonly forsta: number; readonly sista: number };
export type Klipp = {
  readonly id: string; readonly val: Klippval; readonly hurOfta: Schemarad['hurOfta']; readonly slutord: string | null;
  readonly niva: Schemarad['niva']; readonly ms: number; readonly metod: Metod; readonly tagning: readonly Tagningsbit[];
};
/** En väg är ett klippkort. Förvalet först, sedan varianterna, sist de bortvalda. */
export type Vag = { readonly id: string; readonly fran: string; readonly till: string; readonly klipp: readonly Klipp[] };
/** En ruta är ett mål. */
export type Ruta = {
  readonly id: string; readonly stadium: Stadium; readonly handling: Handling; readonly mal: Klippmal;
  readonly kravs: boolean; readonly vagar: readonly Vag[];
};
export type Urval = { readonly bara: 'kravs' | 'allt'; readonly hogstaNiva: number | null };
export type Lage = 'finns' | 'bortvald' | 'saknas';
export type Halskal = 'kravs' | 'reserv' | 'bortvald' | 'hogre-niva';
export type Stadiesumma = { readonly stadium: Stadium; readonly finns: number; readonly av: number };

export const STADIER: readonly Stadium[];                         // i rundans ordning
export function byggKarta(rader: readonly Schemarad[], val: { bilderPerSekund: number; metod: Metod }): readonly Ruta[];
export function iUrvalet(rutor: readonly Ruta[], urval: Urval): readonly Ruta[];   // stryker aldrig ett hål som hör till urvalet
export function laget(ruta: Ruta, urval: Urval): Lage;
export function halskal(ruta: Ruta, urval: Urval): Halskal | null;                 // null när rutan finns
export function summera(rutor: readonly Ruta[], urval: Urval): readonly Stadiesumma[];   // alla tio stadier
export function summan(summor: readonly Stadiesumma[]): { readonly finns: number; readonly av: number };
export function nivaer(rutor: readonly Ruta[]): readonly number[];
export type Rutnat = { readonly kolumner: readonly number[]; readonly rader: readonly { readonly plats: number | null; readonly rutor: readonly (Ruta | null)[] }[] };
/** Kort (giv, tillbaka) eller hand (delning). null när stadiet bara är en rad. Resten är rutorna utanför nätet. */
export function rutnatet(rutor: readonly Ruta[], stadium: Stadium, hand: number): { readonly nat: Rutnat | null; readonly resten: readonly Ruta[] };
export function rutorna(nat: Rutnat | null): readonly Ruta[];
export function handerMedHal(rutor: readonly Ruta[], stadium: Stadium, hander: readonly number[], urval: Urval): readonly number[];
export function raden(ruta: Ruta, vag: Vag, slutord: string | null): string;       // lasbarRad med stadiet på svenska

// tangenter.ts
export type Cell = readonly [rad: number, kolumn: number];
export function nastaCell(nat: Rutnat, fran: Cell, tangent: string): Cell | null;  // hoppar över tomma celler, null för andra tangenter

// underlag.ts, bara servern
export type UtanRuta = { readonly fran: string; readonly till: string; readonly ms: number };
export type Kartunderlag = { readonly rutor: readonly Ruta[]; readonly utanRuta: readonly UtanRuta[] };
export function kartunderlag(): Kartunderlag;

// texter/kartan.ts
export const kartan: { /* orden */ };
export function rutnamn(ruta: Pick<Ruta, 'handling' | 'mal'>): string;             // "Kort 3 till plats 2, hand 2"

// hogerruta.tsx ('use client'), som kartan.tsx ritar
export function Hogerruta(p: { ruta: Ruta | null; urval: Urval; onTillKartan: () => void; ref?: Ref<HTMLDivElement> }): ReactNode;
```

**Till klickprovet:** varje ruta är en knapp med `data-ruta` (id:t), `data-lage` och `aria-pressed`. Namnet i `aria-label` slutar på *finns*, *saknas* eller *bortvald*. Varje stadium har `data-stadium`, `data-finns` och `data-av`, och högerrutan `data-vald`.

## 4. Prov

Flyttade ur de gamla repona: 0 fall. Den gamla klippkartan byggs inte om. Inget prov nämner ett antal ur listan.

| Fil | Nytt | Fall |
|---|---|---:|
| `3-rorelser/prov/karta.test.ts` | En egen känd lista: varje stadiums summa är rutornas, och helheten är stadiernas. **Ett borttaget klipp blir ett hål** med rätt skäl, och summan sjunker med ett. En tom lista: inget finns, alla krav är hål. En ruta med flera vägar, och varianter bara inom sin väg. Bara bortvalda räknas inte som finns. *Upp till nivå N*. *Bara det som saknas* ändrar ingen summa. Hand 2 har ingen ruta för kort 1. Den läsbara raden går fram och tillbaka. Ett hål på en annan hand än den valda sägs | 10 |
| samma fil, mot kontraktet och standard-1 | Varje handling har rutor eller ett undantag, och varje mål följer kontraktets *måste* och *aldrig*. Varje rad i standard-1 hamnar i precis en ruta | 2 |
| `3-rorelser/prov/tangenter.test.ts` | Pilar, Home och End, kanterna och tomma celler. En annan tangent gör inget | 2 |
| `3-rorelser/prov/underlag.test.ts` | Inget avtryck, segment, kategori eller mapp i det som skickas. Bara `page.tsx` läser `underlag.ts`, och ingen fil i webbläsaren läser listan eller standard-1 | 2 |
| `ytor/studio/prov/texter.test.ts` | Finns: läser den nya textfilen av sig själv | 0 |
| `prov/klick/startat/sidan/kartan.ts`, ett fall i `start.test.ts` | Scouts utvecklare: summan på skärmen är stadiernas. Till *Giv* och en ruta med bara tangentbordet, och klippkortet säger samma ruta. *Allt* och *Hand 3* ger hål med skäl. 320 px utan `brister`. Ingen skrivande begäran går i väg. **Utloggad och bolagets konto får inloggningen, och svaret bär ingen ruta** | 1 |
| `start.test.ts`, rundan genom de fem stegen | Steg 3 är byggt: knappar i stället för noll, och ingen bild. Två rader ändras | 0 |

- Varje sida mot sju slags konton prövas redan i `start.test.ts`, också steg 3.
- Klickprovet väntar på attributen ovan, aldrig på en tid, och ska ta under tio sekunder.
- `start.test.ts` körs inte lokalt. Stegen i `kartan.ts` provas mot startprogrammet från en tillfällig fil utanför repot, och CI kör filen.

## 5. Beroenden och gränser

- `ytor/studio/package.json`: `@scout/innehall-rorelser`, `@scout/innehall-rorelsescheman` och `@scout/spel-blackjack`, alla `0.0.0`. Låsfilen med `npm install --ignore-scripts --no-audit --no-fund`.
- `granser.json`: ingen ändring. En yta får läsa `spel` och `innehall`, och webben läser redan kontraktet. Studion läser bara `kontrakt/handlingar`, som inte importerar något.

**Till ledaren**

- **Krock vid intaget:** 6.2-F2 lägger också `@scout/innehall-rorelsescheman` i `ytor/studio/package.json` och låsfilen, och ett avsnitt i `ytor/studio/LAS-MIG.md`. Behåll en rad av beroendet och båda avsnitten.
- **`niva` blir `number` i 6.2-F2.** Kartan skriver `Schemarad['niva']`, så den håller med båda.
- **`HANDLINGARNAS_MAL` i 6.2-F2** säger vilka fält ett mål har, men inte stadiet eller hur många platser och kort som krävs. Kartan läser därför kontraktet.
- **Dealerns klipp:** 6.2-1 behöver en läsning av vilka rörelser en dealer har bakade. Ingen dörr ger den i dag.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `underlaget` | `karta.ts`, `tangenter.ts`, `underlag.ts`, `prov/`, `texter/kartan.ts`, `package.json`, låsfilen | Beroendena, typerna och signaturerna i avsnitt 3 och orden. De andra läser dem |
| `kartan` | `page.tsx`, `kartan.tsx`, `rundan.tsx`, `filtren.tsx`, `rutnat.tsx`, `rutrad.tsx`, `ruta.tsx`, `utan-ruta.tsx`, `texter/studio.ts`, `delar/kartbild.tsx`, `ytor/studio/LAS-MIG.md` | Rutnätet mot typerna |
| `klippkortet` | `hogerruta.tsx` och dess fem delar, `prov/klick/startat/sidan/kartan.ts`, `start.test.ts`, `prov/klick/LAS-MIG.md` | `hogerruta.tsx` med sin signatur, som `kartan.tsx` ritar |

Behövs ett ord till: `kartan` och `klippkortet` ber om det i kvittot eller skriver det sist i `texter/kartan.ts`, när `underlaget` är klart med filen.
