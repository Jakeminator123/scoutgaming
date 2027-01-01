# 6.1-2: Lägg ut

**Slutsats:** omkring 2 800 rader med prov (skattat; förplanen sade 1 400) i tre delar. I steg 5 väljer du bolag, ser vilka spel som byter och vad som saknas, och trycker en gång. Scouts spel öppnas, de andra bolagen får scenen, och spelen byter vid nästa runda. **Ingen databasfil och inget yttre beroende.** Pengar och spelutfall rörs inte.

**Två PR:er:** del A (det ändrade kontraktet, 850 rader) går in först, sedan rutterna och sidan. Blir resten för stort väntar sorteringen av bolagets val (avgörande 9).

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/scener/lagring.ts`, `format.ts`, `ur-rad.ts`, `LAS-MIG.md` | `sparaScenversion`, `lasBordsformer`, sorteringen, rökig sko och slask hos spelaren | 260 | A |
| `innehall/scener/rader.ts` (ny), `package.json` | `fastId`, och utkastets koder blir rader | 130 | A |
| `tjanster/dealerworker/jobb/startinnehall/id.ts` | Lämnar vidare `fastId` därifrån. Samma id:n | 3 | A |
| `ytor/studio/scenrutter.ts` | Kontraktet mellan rutterna och sidan | 35 | A |
| `ytor/studio/lagg-ut/` (ny): `frys.ts`, `spelen.ts`, `lagg-ut.ts` | Versionen och bristerna. Bolagen och spelen. Hopsättningen | 400 | B |
| `app/api/scener/[scen]/forkontroll/` och `lagg-ut/` (nya), `indata.ts` | Två rutter, med `route.ts` och `rutt.ts` | 120 | B |
| `app/(studion)/5-lagg-ut/`: `page.tsx`, och nya `lagg-ut.tsx`, `foljder.tsx`, `kvitto.tsx`, `laggforsok.ts` | Steg 5. Försöket att lägga ut är utan React | 480 | C |
| `texter/lagg-ut.ts` (ny), `texter/studio.ts` (steg 5), `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Orden och beskrivningarna | 130 | C |
| Prov | Avsnitt 4 | 1 240 | A, B, C |

**Lämnas:** klippvalen och egna scheman (6.2-1), stillbilden (6.1-4), att begära bort klipp (6.2-4), chefens *Lägg till* och bolagets rad om bytt bord (6.1-3), egen bild och eget bord (6.1-5), att lägga ut en film.

## 2. Avgöranden

1. **Ordningen är förplanens steg 1 till 10.** Bolagen läses i förarbetet, utan transaktion. Sedan: bolagens lås i id-ordning, personen delat och dealern ensamt, scenens rad, versionen, `provaScen`, tilldelningen, spelen, Scouts spel, journalen. Kontots lås tas sist. Kom ett bolag till under tiden blir svaret 409, och sidan försöker en gång till själv.
2. **Förkontrollen kör samma kod** fram till `provaScen` i en sparpunkt och rullar tillbaka. Då är bristerna före trycket de som trycket hade gett, och inget är skrivet.
3. **Koderna blir rader i samma transaktion,** efter låsen: bordet, den fasta eller egna färgen, skon och slasken. Id:t räknas ur koden, så samma val ger samma rad. Ett rum behöver sin bild i databasen, annars är det en brist: *Rummet Venedig är inte inlagt än.*
4. **Bordets 3D-fil:** spelaren ser dealern bara när bordets rad har en fil, och startinnehållets bord har ingen (läst). *Lägg ut* tar filen från det senast sparade bordet med samma form och en publik fil. Finns ingen säger steg 5 det före trycket, men stoppar inte: *Spelaren ser ett platt bord utan dealer tills bordets fil är inlagd.*
5. **Docka** i utkastet är Standarddealerns senast godkända version, dess högsta bakning och den senaste standardlistan. Dealern prövas efter låsen: bara status `ready` går att lägga ut, och aldrig en raderad persons. **Film** ger alltid en brist, och inget klipp godkänns.
6. **`revision` höjs inte av *Lägg ut*,** så en öppen flik i steg 4 får ingen falsk krock. Det sparade läggs ut, och sidan säger det. Scenens namn prövas igen mot personerna i listan.
7. **Scout har en bock tills Scout har ett spel med scenen,** förvald. Spelet får scenens namn (högst 100 tecken), förvalt språk och förvald gräns. Ett annat bolag som har scenen är en rad text. Ett återkallat är obockat. Ett avstängt går inte att välja, men dess spel följer med.
8. **Kvittot säger *Utläggning 3*.** Förplanen vill inte ha ordet *version* på sidan, och ledaren vill se vilken det blev. Kvittot visar läget efter trycket, så att samma tryck igen ger samma kvitto.
9. **Senast tilldelad scen först i bolagets val.** Alla scener med Standarddealern är ett enda val av dealer, och den nyaste scenen blir då förvalet.

## 3. Det ägaren kan se

`node prov/klick/start.ts --port 4850 --med-spel --docka <mapp> --filer <mapp>`. Utan mapparna syns provdockan vid provbordet. Logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4850/studio/4-gra-studio`.

1. Välj en färg och ett bord, spara och tryck *Nästa: Lägg ut*. Scout är ikryssat. Kryssa i Provbolaget och tryck *Lägg ut*.
2. Kvittot säger vilka som fick scenen och vilka spel som bytte. Länken går till Scouts lobby, där spelet är öppet.
3. Byt bord, spara och lägg ut igen: samma spel, nytt bord vid nästa runda.
4. Välj Film eller ett rum: bristen står i ord, och knappen är låst. Rummen saknar bild i den lokala databasen.

Allt går med tangentbord och på 390 punkter. Skärmbilder i 1280 och 390: före trycket, med en brist, kvittot, Scouts lobby och bolagets val.

## 4. Dörrar

```ts
// @scout/innehall-scener/rader (ny, bara servern)
export function fastId(slag: Startslag, namn: string): string;
// @scout/innehall-scener/lagring (läggs till). Bara rollen studio. Bolagens lås tas före
export type Versionssvar =
  | { utfall: 'krock'; scen: Sparadscen }
  | { utfall: 'brister'; scen: Sparadscen; brister: readonly string[] }
  | { utfall: 'ny' | 'oforandrad'; scen: Sparadscen; version: number; dealerId: string | null; underlag: Scenunderlag; harBordsfil: boolean;
      nyttNamn: boolean };
/** Lika innehåll ger den förra versionen. Skriver label och utlagt och tar bort namn. En scen utan utkast ger sin senaste version. */
export function sparaScenversion(tx: Tx, val: { sceneId: string; expectedRevision: number; skapadAv: string; nu: Date }): Promise<Versionssvar>;
export function lasBordsformer(db: Las, bord: readonly string[]): Promise<Bordsformer>;

// ytor/studio/scenrutter.ts
export type Forkontrollsfraga = { revision: number };
export type Laggutfraga = { nyckel: string; revision: number; bolag: string[] };   // nyckel: uuid, samma vid ett nytt försök
export type Bolagsrad = { id: string; namn: string; scout: boolean; lage: 'valbart' | 'har' | 'avstangt' };
export type Spelrad = { bolag: string; namn: string; bordetByts: boolean };
export type Forkontrollsvar = { scen: Sparadscen; brister: string[]; anmarkningar: string[]; andrad: boolean; nyttNamn: boolean; bolag: Bolagsrad[]; spel: Spelrad[] };
export type Kvittosvar = { namn: string; utlaggning: number; ny: boolean; bolag: string[]; spel: Spelrad[]; scoutspel: string | null };   // scoutspel: namnet på det nya spelet
export type Bristsvar = { kod: 'ofullstandig'; brister: string[]; begaran: string };   // 422
```

Båda rutterna är `POST`, `skyddad()`, scout, utvecklare, `scen.tilldela`. Nej: 401, 403, 404 `saknas`, 409 `krock` med det sparade, 409 `inaktuell`, 409 `personens_namn`, 422 `ofullstandig`, 422 `ogiltigt` (trasig kropp, och ett bolag som inte går att välja). Inget nej bär ett id eller ett namn på ett bolag.

## 5. Prov

**Ur det gamla repot: 6 fall** (`scene-publication-ui` 3, `room-release` 3): dubbelklick, sent svar, obekräftat svar, fel i sista steget, gammal förkontroll och oförändrat innehåll. Resten är nya. **S** = ska ses falla en gång.

| Var | Vad | Fall | Del |
|---|---|---:|---|
| `innehall/scener/prov/version.test.ts` (ny, databas) | **S** Lika innehåll ger ingen ny version. **S** Förra versionen är orörd. Krock skriver inget. `label`, `utlagt` och `namn`. Varje kod blir sin rad, två gånger ger en. **S** En brist per fall: raderad fil, rörelse utan bakning, krävd handling utan klipp, spärrad rättighet, rum utan bild, pensionerad dealer, film. Texten bär aldrig ett id. `webb` nekas | 10 | A |
| `innehall/scener/prov/bolagsval.test.ts` | Nyast först, och rökig sko når spelaren | 2 | A |
| `startat/studion/scenrutterna.test.ts`, stegen i `lagg-ut-rutterna.ts` (ny) | **S** Allt eller inget, med fel i journalen. **S** Två klick. **S** Nytt spel öppnas, pausat öppnas inte. **S** Spelen följer, bolagets val lika före och efter. **S** Återkallad scen. **S** Filmens granskning. **S** Bordet byts (`spelen.ts` med en påhittad film). **S** Låsen med två anslutningar: radering åt båda hållen, och ett bolags publicering. Utloggad, bolag, Scout utan vyn, chef, trasig kropp. Ett bolag som inte valdes får inget. Förkontrollen skriver inget. 50 spel, tiden i kvittot | 13 | B |
| `ytor/studio/prov/rutter.test.ts` | Kropparna har exakt sina fält | 1 | B |
| `5-lagg-ut/prov/laggforsok.test.ts` (ny) | Två tryck ger en fråga, tappat svar ger samma nyckel, 409 `inaktuell` försöker en gång, varje nej har sin mening | 8 | C |
| `startat/studion/studion.test.ts`, stegen i `lagg-ut.ts` (ny) | Från steg 4 till Scouts lobby, med bara tangentbord. Under 30 s: jobbet går från 143 till omkring 170 av 200 (skattat) | 1 | C |

Provet av *Lägg ut* mot en databas ligger i klickmappen, för ett beroende på databasprovet i `ytor/studio` fäller `verktyg/ci.test.ts` (läst).

## 6. Beroenden och gränser

`ytor/studio/package.json` får `@scout/grund-publicering` sist, och låsfilen en rad. `granser.json` ändras inte: studion når redan `grund/publicering`, och `innehall/scener` får läsa tabellerna (läst).

`spel/blackjack/package.json` behöver raden `"./spelbord/spelversion": "./spelbord/spelversion.ts"` i `exports`. `provaRegler` går i dag bara att nå genom `./spelbord`, som drar in plånboken, och den får studion aldrig nå. `spel/` hör inte till leveransen, så ledaren tar in raden före ytan.

## 7. Delar

**A skriver först av allt** `scenrutter.ts` och typerna i avsnitt 4. B och C läser dem och väntar inte på resten.

| Del | Skriver | Läser |
|---|---|---|
| **A: dörrarna** | `innehall/scener`, `startinnehall/id.ts`, `scenrutter.ts` | Inget |
| **B: rutterna** | `ytor/studio/lagg-ut`, de två rutterna, `indata.ts`, `package.json`, låsfilen, `rutter.test.ts`, `scenrutterna.test.ts` | A:s dörr |
| **C: sidan** | `5-lagg-ut`, texterna, `LAS-MIG.md` i `ytor/studio` och `prov/klick`, klickfallet | A:s typer, sedan B:s rutter |

## 8. Till ledaren

1. **Ta in del A som egen PR före resten.** Den rör en fil i `tjanster/dealerworker`, där ett annat led arbetar: bara `id.ts`, och id:na är desamma.
2. **Bordets fil finns inte i produktens databas** (antaget: inget kommando lägger in den). Tills någon sparar ett bord med fil ser spelaren ett platt bord. Startinnehållet bör göra det.
3. **Klickfallet ligger i `studion.test.ts`,** för `gra-studion.test.ts` delas i ett annat led. Flyttas den grå studion bör fallet följa med.
4. **Exemplet i visningen** (`ytor/webb/app/visning/studio/lagg-ut.tsx`) skulle bort i samma PR enligt förplanen. Det ligger utanför leveransens mappar, så det är kvar.
5. **Startinnehållet stannar** nästa gång om en av dess egna scener har lagts ut med nytt namn (sagt redan i 6.1-1).
6. **Startprogrammet lägger inte in rummen** med de id:n som *Lägg ut* söker. Därför är varje rum en brist lokalt.
