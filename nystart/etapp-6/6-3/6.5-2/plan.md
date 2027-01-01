# 6.5-2: kapa vid ankarna

**Slutsats:** tagningens sida får streck som går att flytta, hoppet vid varje streck, *Spela skarven* och *Radera tagningen*. Tre delar, omkring 2 300 rader med prov (skattat; förplanen säger 720, utan proven). Ingen databasfil, inget nytt beroende, inget jobb, inget köp. Blir det för stort flyttas vägen *utan snitt* till 6.5-3.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/filmklipp/strecken.ts` (ny) | Strecken ur leden, hur långt de får flyttas, rutan före och efter, snittet med flyttade streck, första snittet för hand, hoppets gränser. Ren kod | 190 | dorrarna |
| `innehall/filmklipp/lagring.ts` | `lasTagningensKlipp` och `taBortTagning`. Dealerlåsets läge blir ett argument | 90 | dorrarna |
| `innehall/filmklipp/package.json`, `LAS-MIG.md` | Dörren `./strecken`, en rad sist, och reglerna | 15 | dorrarna |
| `ytor/studio/tagningsrutter.ts`, `tagningen.ts` | Kontraktet med webbläsaren. Sidan får snittets version, ledens minsta längd och klippen som låser | 70 | rutterna |
| `ytor/studio/app/api/tagningar/[id]/` (`snitt/` och `radera/`, nya) | De två rutterna | 160 | rutterna |
| `3-rorelser/tagning/` (`snitt.tsx`, `skarv.tsx`, `radera.tsx`, nya; `oppnad.tsx`) | Remsan med streck, skarven, *Mer* | 420 | skarmen |
| `3-rorelser/tagning/` (`rutorna.ts`, `strecksvar.ts`, nya) | Exakt ruta ur filmen och hoppet, och frågorna till rutterna. Utan React | 170 | skarmen |
| `ytor/studio/texter/tagning.ts`, `ytor/studio/LAS-MIG.md` | Orden, och hur det används | 90 | skarmen |
| Proven i avsnitt 4 | | 1 100 | alla |

| Sak | Så blir det | Skäl |
|---|---|---|
| Adressen | Samma sida, `/3-rorelser/tagning?dealer=&tagning=` | Studions sidlista jämför hela adressen (6.5-1) |
| Strecken | n led ger n + 1 streck. Mellan två led flyttas strecket som en enhet, och en lucka behåller sin bredd. Delar leden ruta s visas s − 1 och s + 1, annars sista rutan före och första efter. Vid filmens kant finns inget hopp | `provaSnitt` kräver samma ankare när leden delar ruta |
| Flytten | En ruta eller en sekund i taget. Räknas ur den sparade versionen. Stödpunkterna inne i ledet följer i proportion. Strecket stannar innan ett led blir för kort, så två streck byter aldrig plats | Ingen avrundning växer |
| Spara | *Spara strecken* och *Ångra*. Webbläsaren skickar strecken, servern räknar snittet och sparar en ny version. Hann någon före: *Någon hann före. Läs om.* Lämnas sidan med osparade streck frågar webbläsaren först | Avtrycken stannar på servern |
| Utan snitt | Sidan säger det. Ägaren väljer vad dealern gör, strecken läggs ut som ett förslag efter rörelsernas längd och flyttas för hand. Sedan går följden inte att ändra, och det står vid knappen. Går följden inte ihop läggs en skarv där, i stället för nej | 6.5-F2 |
| Bilderna | Ett par kommer alltid ur samma källa: stillbilderna, annars filmen i webbläsaren. Kan numret inte bekräftas står det *Inte mätt*. Kom filmen inte fram görs ett nytt försök vid nästa flytt | Stillbilden ger ett annat tal än filmen (0,24 i median) |
| Gränserna | **Grönt till och med 1,5, gult till och med 3, rött däröver**, på skalan 0 till 255 i `hoppMellan`, bilden 160 punkter bred | Mätt, se nedan |
| Säkerhetsregeln | Ingen ny rad. Filmen från `fil/[id]` är sidans eget ursprung och tillåts redan | Klickfallet med tom konsol är beviset |
| Radera | Nekas av klipp som inte är raderade. Ett tillbakadraget klipp låser också. Annars begärs original, stillbilder och dockfilm bort. Dockfilmen blir kvar om en annan tagning har den | `begarRadering` tar en fil för alla |
| Grind och ja | Krävs för att flytta strecken, som i `POST /api/tagningar`. Aldrig för att radera | Att ta bort är alltid tillåtet |

**Mätningen** (36 filmer och 275 riktiga snitt i den låsta läskopian, genom stillbilder): vid snitten 0,47 i median och högst 2,67. Vid 648 andra rutor 1,09 i median och högst 6,67. Grönt får 78 % av snitten, och inget snitt är rött. 9 % av de andra rutorna är röda. Talet säger bara hur lika bilderna är: 60 % av de andra rutorna är gröna, så grönt bevisar inte att strecket står rätt. Alla filmerna har 24 bilder i sekunden.

**Lämnas till senare:** göra klippen (6.5-3). Peka ut var kortet landar (6.5-4). Mjuk skarv (6.5-6). Ändra vad dealern gör när ett snitt finns. Nya stillbilder för ett flyttat streck, som kräver ett jobb: kan webbläsaren inte spela filmen står det *Inte mätt*.

## 2. Det ägaren ser

1. `node prov/klick/start.ts --port 4800 --med-spel`, och logga in som Scouts utvecklare. FFmpeg ska finnas på datorn.
2. Steg 3, *Ladda upp en tagning*, *Provdealer på film*, och en läst tagning.
3. Remsan med ett streck vid varje ankare. Under varje streck: rutan före, rutan efter, och hoppet som tal, ord och färg.
4. Välj ett streck, flytta det en ruta eller en sekund bakåt eller framåt, och *Spela skarven*: en sekund före och en efter. *Spara strecken*, ladda om, och flytten är kvar.
5. *Mer*, *Radera tagningen*. Rutan säger vad som försvinner och kräver ett ja. Används tagningen står klippen där i stället.

Allt går med tangentbord och på 390 punkter, där bara remsan rullar i sidled.

## 3. Dörrar

```ts
// @scout/innehall-filmklipp/strecken: ren kod, också i webbläsaren
export type Ledkant = { readonly forsta: number; readonly sista: number; /** Minsta avstånd mellan rutorna. */ readonly minst: number };
/** `ruta` är första rutan i ledet efter, och för det sista strecket filmens sista ruta i snittet. Null vid filmens kant. */
export type Streck = { readonly ruta: number; readonly fore: number | null; readonly efter: number | null; readonly lagst: number; readonly hogst: number };
export function ledkanter(snitt: Snitt): readonly Ledkant[];
/** Strecken som de står nu. `rutorna` är flyttade streck, annars ledens egna. Null när de inte ryms. */
export function strecken(led: readonly Ledkant[], rutor: number, rutorna?: readonly number[]): readonly Streck[] | null;
export function medStrecken(snitt: Snitt, rutorna: readonly number[], rutor: number): Snitt | null;
export function snittForHand(lista: Pick<Lista, 'poser' | 'rader'>, foljd: readonly string[], rutor: number): Snitt | null;
export const HOPPGRANSER: { readonly gront: 1.5; readonly gult: 3 };
export function hoppfarg(hopp: number): 'gront' | 'gult' | 'rott';

// @scout/innehall-filmklipp/lagring: sist i filen. Rollen studio
/** Ett klipp har inget eget namn i databasen. Det heter efter vad det visar. */
export type Klippnamn = Klippmal & { readonly id: string; readonly handling: string; /** Vilket led i snittet. */ readonly led: number | null };
export function lasTagningensKlipp(db: Las, sokt: { readonly id: string; readonly dealerId: string }): Promise<readonly Klippnamn[]>;
/** Tar dealerns lås ensamt. Okänd tagning och en annan dealers ger samma saknas. Redan borttagen ger ja igen. */
export function taBortTagning(tx: Tx, uppgift: { readonly id: string; readonly dealerId: string; readonly av: string }):
  Promise<{ readonly utfall: 'borttagen' | 'redan' } | { readonly utfall: 'anvands'; readonly klipp: readonly Klippnamn[] }>;

// ytor/studio/tagningsrutter.ts
/** PUT /studio/api/tagningar/[id]/snitt. `sedd` är versionen på skärmen, 0 när snitt saknas. */
export type Snittfraga = { dealer: string; sedd: number; strecken: readonly number[] } | { dealer: string; sedd: 0; foljd: readonly string[] };
export type Snittsvar = { version: number };
/** POST /studio/api/tagningar/[id]/radera */
export type Raderingsfraga = { dealer: string };
export type Tagningsradering = { borttagen: true };
export type Anvandssvar = { kod: 'anvands'; klipp: readonly Klippnamn[]; begaran: string }; // 409
```

Båda rutterna är `skyddad()` med Scouts yta, vyn utvecklare och `innehall.skriva`, en rad per metod. `Oppnad` får `version`, `kanter` och `klipp`. Raderingen är en enda transaktion: lås, prövning, markering, `begarRadering` sist, och journalraden `take.removed`, som redan finns, bara första gången.

## 4. Prov

Inget prov flyttas: de gamla repona kapade i skript, utan streck att flytta, versioner eller radering. **S** ska ses falla en gång.

| Prov | Vad | Del |
|---|---|---|
| `innehall/filmklipp/prov/strecken.test.ts` (nytt) | Streck ur led med delad ruta, utan lucka och med lucka. Paret före och efter. Gränserna åt båda håll, och flera streck på en gång. **S** Varje flytt ger ett snitt som `provaSnitt` godtar, också med stödpunkter. Fram och tillbaka ger samma snitt. Följd som inte går ihop. Färgen på båda sidor om varje gräns | dorrarna |
| `innehall/filmklipp/prov/tagning-borttagning.test.ts` (nytt) | Riktig databas, rätt roll. **S** Ett klipp nekar, ett raderat släpper, ett tillbakadraget nekar. **S** Fel mitt i: inget är ändrat. **S** Ett snitt som sparas samtidigt väntar och får `saknas`. Två samtidiga raderingar. Delad dockfilm. En annan dealers tagning. Dealer med person | dorrarna |
| `prov/klick/startat/studion/uppladdningen.test.ts` (nya fall) | **S** Utloggad, bolagskonto och Scoutkonto utan rätten får samma nej för rätt och påhittat id. **S** En annan dealers tagning svarar som en okänd. Trasig kropp. **S** Dubbla tryck ger en version och en journalrad. **S** Två flikar: den andra får nej. Stängd grind stoppar flytten men inte raderingen. 409 med klippen. Filen går inte att hämta efteråt | rutterna |
| `ytor/studio/prov/rutter.test.ts` (ändrat) | Rutternas rader, om provet räknar dem | rutterna |
| `ytor/studio/app/(studion)/3-rorelser/tagning/prov/` (nya) | Valet av källa, tiden för en ruta vid 24 och 29,97 bilder, *Inte mätt*, tappat svar | skarmen |
| `prov/klick/startat/studion/studion.test.ts` och `strecken.ts` (ett fall, under 30 s) | Med tangentbord, i 1280 och 390, och tom konsol: öppna tagningen, se ett rött hopp, flytta strecket till grönt, spela skarven, spara, ladda om, nekas med klippens namn, radera, och se att den är borta ur listan | skarmen |

## 5. Beroenden och `granser.json`

Inget nytt beroende och ingen ny rad i `granser.json`. `studio.clip_choices` får redan läsas av `innehall/filmklipp`. Rollen `studio` får redan ta bort en tagning och spara snitt (databasfil 069).

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `dorrarna` | `innehall/filmklipp` | Inget. Skriver `package.json`, typerna och signaturerna i avsnitt 3 **först av allt** |
| `rutterna` | `tagningsrutter.ts`, `tagningen.ts`, `app/api/tagningar`, `rutter.test.ts`, `uppladdningen.test.ts` | Dörrarnas signaturer. Skriver typerna i `tagningsrutter.ts` och `tagningen.ts` **först av allt** |
| `skarmen` | `3-rorelser/tagning`, `texter/tagning.ts`, studions `LAS-MIG.md`, `studion.test.ts`, `strecken.ts` och `tagningen.ts` i `prov/klick/startat/studion`, `prov/klick/LAS-MIG.md` | Typerna från de två andra |

## Till ledaren

1. **Gränserna** stod inte i något förarbete: 6.5-F4 lämnade dem hit, *med riktig film*. De är mätta på de gamla filmerna och prövas om mot ägarens första egna film.
2. **6.5-3** måste ta dealerns lås delat och läsa tagningen efter låset när ett klipp sparas. Annars kan ett klipp hamna på en borttagen tagning.
3. **Avvikelser från förplanen:** ingen egen sida `tagning/[id]` och ingen ny rad i säkerhetsregeln, av skälen i avsnitt 1.
4. **Fel följd:** när strecken är utlagda går det inte att ändra vad dealern gör. Blev det fel raderas tagningen och filmen laddas upp igen. Att ändra följden är en egen leverans: servern tar bara emot en följd när snitt saknas.
5. **Frågan om osparade streck** är webbläsarens egen. Webben har en egen ruta för samma sak i `ytor/webb/delar/osparat.ts`, som studion inte får läsa. Ska de vara lika flyttas den till `visning/utseende`.
6. **Klippens namn:** databasen har inget namn på ett klipp, så rutan säger vad klippet visar, med samma ord som listan *Så är filmen delad*.
