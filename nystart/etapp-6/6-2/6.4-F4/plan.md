# 6.4-F4: dealerworkerns container

**Slutsats:** omkring 800 rader med prov (skattat; förplanen sade 350) i tre delar som byggs samtidigt. Ingen databasfil, inget nytt npm-paket, inget i molnet. Datorn som bygger saknar ett containerprogram, så **första körningen av det nya CI-jobbet är provet av containern**.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `tjanster/dealerworker/far-rullas-ut.ts` (ny) | Kommandot som utrullningen kör före bytet | 50 | A |
| `program.ts` | `provaDatabasen` och `skalet` exporteras. Inget annat ändras | 2 | A |
| `prov/far-rullas-ut.test.ts` (ny), `LAS-MIG.md` | Provet, och avsnitten *Containern* och *Utrullningen* | 160 | A |
| `Dockerfile`, `Dockerfile.dockerignore` (nya) | Avbilden, och vad som aldrig följer med i bygget | 90 | B |
| `prov/avbild.ts` (ny) | CI-jobbets skript: bygger, läser, startar, mäter | 200 | B |
| `prov/avbild.test.ts` (ny) | Reglerna för de två filerna, utan container | 90 | B |
| `.github/workflows/ci.yml` | Jobbet `dealerworker`, sist före slutjobbet, och sist i slutjobbets `needs` | 20 | B |
| `verktyg/ciplan.ts`, `ciplan.test.ts`, `ci.test.ts`, `LAS-MIG.md` | Jobbet i `JOBB` och `starten`, och reglerna | 50 | B |
| `prov/tung-docka.ts`, `prov/minne.ts`, `prov/filmprov.ts` (nya) | Den påhittade dockan, mätningen, och FFmpeg i containern | 190 | C |
| `package.json`, låsfilen | `@scout/prov-klick` som utvecklingsberoende, för `provdocka` | 2 | C |

Filer utan mapp ligger i `tjanster/dealerworker/`.

**Avgöranden**

1. **Basen är `node:24.22.3-trixie-slim`, låst med avtryck.** Spelservern har `bookworm`, men där är FFmpeg 5.1, och flaggorna i `film/ffmpeg.ts` är provade i 6.1 och 9.0. Debian 13 har 7.1.
2. **FFmpeg låses två gånger:** versionen `7:7.1.5-0+deb13u1`, hämtad ur Debians datumarkiv (`snapshot.debian.org`, 2026-12-25). Den vanliga källan tar bort en version när nästa kommer, och 7.1.6 är på väg. Då hade samma commit inte gått att bygga igen. Signaturen prövas som vanligt. Skulle arkivet svikta i CI: byt tillbaka till den vanliga källan med samma versionslås.
3. **`Dockerfile.dockerignore` bredvid `Dockerfile`,** inte rotens `.dockerignore`: den utelämnar `innehall`, som dealerworkern behöver, och hör till spelservern. Docker läser den närmaste filen. Läses den inte stannar bygget, för då saknas `innehall`.
4. **Paketen som kopieras in är de som `package.json` drar in, i alla led:** 15 i dag. Inget `ARG`: en värd kan ge miljövariabler som byggargument, och då hade en hemlighet kunnat fastna i avbilden. Ingen `EXPOSE`. Koden ägs av root, och processen kör som `node`.
5. **`/data` är mappen för disken** och ägs av `node`. `DEALERWORKER_MAPP` och `DEALERWORKER_FILMAPP` får inget förval: utan disk får arbetaren ett nytt namn vid varje start, och en radering väntar då för alltid (6.4-F3).
6. **Kommandot följer `farRullasUt`:** ett betalt jobb som pågår eller väntar ger nej. Ett kostnadsfritt som pågår ger ja, för det lämnas tillbaka och körs om. Det prövar först miljön, rollen, schemat och klockan, så att en version som inte kan starta aldrig tar över.
7. **Ett betalt jobb vars livstecken har tystnat** hindrar tills en arbetare har gått ett varv: `hamta` stänger det då. Går ingen arbetare alls hindrar det ännu. Dörren som saknas står i avsnitt 7. Köp är avstängda, så läget kan inte uppstå i dag.
8. **Skriptet ligger i `tjanster/dealerworker/prov`.** Det kan inte läsa `verktyg/avbild.ts`, för en import får inte lämna paketet. I stället jämförs avbildens filer direkt med Gits lista.
9. **Minnesprovet får 2 GB utan växlingsminne och en kärna,** som den mindre tjänsten (skattat). Dockan görs utanför containern, så att bara arbetet mäts.

**Lämnas:** Blender och Python (6.7-F3). Molnets fillager i dealerworkern, tjänsten på Render och `verktyg/utrullning.ts` för den (grinden, ägarens ja). Jobbet `latta-varianter` (6.3-3): provet anropar `lattaDocka` direkt.

## 2. Det ägaren kan se

Inget nytt på någon sida. På GitHub syns jobbet `dealerworker`, och i dess logg raden `Minnesprov:` med högsta minnet och tiden. Mätningen går att köra på den egna datorn utan container, från repots rot: `node tjanster/dealerworker/prov/tung-docka.ts <fil.glb utanför repot>` och sedan `node tjanster/dealerworker/prov/minne.ts <samma fil>`.

## 3. Dörrar

Inget nytt i `exports`. Mellan delarna gäller:

```ts
// far-rullas-ut.ts (A): node far-rullas-ut.ts, utan flaggor
export type Besked = { slutkod: 0 | 1 | 2; rad: string }; // 0 ja, 2 nej, 1 gick inte att fråga
export async function provaBytet(miljo: NodeJS.ProcessEnv): Promise<Besked>; // raden bär aldrig ett id, en adress eller ett värde

// prov/tung-docka.ts (C), på maskinen: node prov/tung-docka.ts <fil>
export type Tungmatt = { byte: number; trianglar: number; former: number };
// prov/minne.ts (C), i containern: node prov/minne.ts <fil>
export type Minnesmatt = {
  byteIn: number; varianter: readonly { bild: number; byte: number; trianglar: number; ms: number }[];
  processen: number; containern: number | null; ms: number; // högsta minnet i byte
};
// prov/filmprov.ts (C), i containern: node prov/filmprov.ts <mapp>
export type Filmbesked = { version: string; rutor: number };
// Alla tre skriver sitt svar som en rad JSON på stdout och slutar med 0. Annars ett annat tal.

// prov/avbild.ts (B)
export const LANGSTA_TID = 540_000; // under jobbets tio minuter, så att steget som hängde får ett namn
```

`JOBB` i `verktyg/ciplan.ts` får `dealerworker: 'node tjanster/dealerworker/prov/avbild.ts'`. `starten` ger skriptet och paketet `tjanster/dealerworker`, så jobbet går när containerfilen, dealerworkern eller ett paket som kopieras in ändras.

## 4. Prov

Inga flyttas ur de gamla repona: de har ingen motsvarighet. Alla är nya.

| Var | Vad | Fall |
|---|---|---:|
| `prov/far-rullas-ut.test.ts` | Tom kö: 0. Kostnadsfritt jobb pågår: 0. Betalt jobb pågår och betalt jobb väntar: 2, med skälet. Tystnat livstecken: 2, och 0 efter en arbetares varv. Fel roll, variabel som saknas och databas som inte svarar: 1, aldrig 0. Ingen utskrift bär ett id, en adress eller ett lösenord | 6 |
| `prov/avbild.test.ts` | Node som i `engines` och låst med avtryck. FFmpeg med version och datum. Paketen är precis de som dras in, och felet säger vilken rad som saknas. Inget `ARG`, `EXPOSE`, `ADD` eller `COPY .`. `USER node` efter sista `RUN`. Installationen är `npm ci` med `--omit=dev --ignore-scripts`. Ignorefilen har varje rad ur rotens, utom `innehall` och klientens rad, som hela `spel` ersätter | 6 |
| `verktyg/ci.test.ts` | Jobbet finns i listan över kommandon, kör skriptet, installerar och loggar inte in någonstans, och skriptets tid är kortare än taket. Varje paket i containerfilen ger jobbet, och webben gör det inte. Villkor, tidsgräns, `needs` och inga hemligheter prövas redan för alla jobb | 2 |
| Jobbet `dealerworker` | Stegen nedan | – |

**Jobbets steg:** (1) bygg. (2) Läs avbilden: inte root, koden går inte att ändra, rätt Node, ingen öppen port, inga andra variabler än basens och `NODE_ENV`, och filerna är precis Gits utan prov. (3) `filmprov.ts` utan nät: FFmpeg har den låsta versionen, skriver en film och läser tillbaka samma antal rutor. (4) Starta en provdatabas med `prov/databas/starta.ts`, kör kommandot (0), starta tjänsten tills loggen säger `startad`, stoppa den: slutkod 0. (5) Gör dockan, kör `minne.ts` i 2 GB och skriv raden. Röd bara om processen dör eller tar över 240 s. Proven monteras in och ligger aldrig i avbilden. Barnen får en rensad miljö, och databasens lösenord maskeras.

**Den påhittade dockan** efterliknar en mätt persondocka: omkring 340 000 trianglar, 57 ansiktsformer, bilderna 8192², 4096² och 4096² och 56,5 till 76,5 MB, helst nära det högre. Den får två lätta varianter efter varandra i samma process, med bilder på 2048 och 1024. Mål: gjord på under en minut. Går det inte mäts en mindre, och kvittot säger det.

## 5. Beroenden och gränser

- `granser.json`: ingen ändring. Inget nytt yttre paket. FFmpeg är ett program i containern, inte ett beroende (avgörande 16 i [dorrar-6.md](../../dorrar-6.md)).
- Delade filer: `package.json` och låsfilen (en rad var), `ci.yml`, `ci.test.ts`, `ciplan.ts` och `ciplan.test.ts`. Nya rader läggs sist, och kvittot räknar upp dem.

## 6. Delar

| Del | Skriver i `tjanster/dealerworker/` | Och |
|---|---|---|
| **A: kommandot** | `far-rullas-ut.ts`, `program.ts`, `prov/far-rullas-ut.test.ts`, `LAS-MIG.md` | – |
| **B: containern och jobbet** | `Dockerfile`, `Dockerfile.dockerignore`, `prov/avbild.ts`, `prov/avbild.test.ts` | `ci.yml` och de fyra filerna i `verktyg/` |
| **C: minnesprovet** | `prov/tung-docka.ts`, `prov/minne.ts`, `prov/filmprov.ts`, `package.json` | `package-lock.json` |

Ingen väntar på en annan: avsnitt 3 är kontraktet.

## 7. Till ledaren

1. **Rad till PR-texten:** *Containern installerar FFmpeg 7.1.5 ur Debians datumarkiv, låst till version och datum. Det är ett program, inget npm-paket.*
2. **Dörr som saknas i `grund/jobb`,** innan köpen öppnas: `farRullasUt(db: Las, nu: Date): Promise<{ ja: boolean; skal: string | null }>`, där ett pågående jobb bara räknas när `j.heartbeat_at >= nu - lease_seconds`. Då behövs heller inget sätt att få fram en arbetare som är borta.
3. **Innan köpen öppnas behövs också ett sätt att sluta hämta jobb.** Frågas det medan den gamla arbetaren hämtar kan den ta ett betalt jobb efter svaret.
4. **På Render, efter ägarens ja:** en bakgrundstjänst med containerfilen ovan och repots rot som kontext, utrullning för hand, `node far-rullas-ut.ts` som kommando före bytet, en disk på `/data` och minst 120 s från stopp till avslut. Läs där då: att `node` får skriva på disken, att kommandot före bytet går utan den, och priset. Inget av det är provat.
5. **Andra led:** den som ger dealerworkern, eller ett paket den drar in, ett nytt syskon lägger också två `COPY` i containerfilen. `prov/avbild.test.ts` säger vilka.
6. `verktyg/ciplan.ts`, `ciplan.test.ts` och `verktyg/LAS-MIG.md` ändras utöver uppdragets lista: utan dem väljs jobbet aldrig, och `ci.test.ts` blir rött.
