# 6.5-1: ladda upp en tagning

**Slutsats:** en ny sida under steg 3, en ny rutt och jobbet `las-tagning`. Ägaren släpper en film, ser förloppet och får tagningen med längd, takt och remsa. Tre delar, omkring 2 300 rader med prov (skattat; förplanen säger 620, utan proven). Ingen databasfil, inget nytt yttre beroende, inget köp. Blir det för stort flyttas valet av vad dealern gör till 6.5-2: jobbet tar emot följden ändå.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `grund/jobb/typer.ts`, `jobbtyper.ts`, `prov/jobbtyper.test.ts` | Typen `las-tagning`: kostnadsfri, tre försök, 30 minuter. En rad sist i varje | 5 | jobbet |
| `innehall/filmklipp/tagningsjobb.ts` (ny) | Jobbets uppgift, målet och gränserna. Ren kod som webbläsaren, rutten och jobbet delar | 90 | jobbet |
| `innehall/filmklipp/stillbilder.ts` (ny) | Vilka rutor som blir bilder: 24 jämnt fördelade, och rutan före, på och efter varje snitt. Högst 500 | 40 | jobbet |
| `innehall/filmklipp/lagring.ts` | En ny dörr sist: `lasTagningForFilm` | 15 | jobbet |
| `tjanster/dealerworker/film/tagningen.ts` (ny) | Mapp in, mapp ut: film till fakta, grönmätning, stillbilder och snitt. Ett enda varv genom filmen | 100 | jobbet |
| `tjanster/dealerworker/jobb/las-tagning.ts` (ny), `jobb/index.ts`, `program.ts` | Jobbet, en rad i listan, och `69` i schemat som workern kräver | 140 | jobbet |
| Paketfilerna, låsfilen och `LAS-MIG.md` i mapparna ovan | Se avsnitt 5 | 40 | jobbet |
| `innehall/filmklipp/foljdval.ts` (ny) | Filmerna att välja bland, utan avtryck, och tillbaka till avtryck på servern | 60 | rutten |
| `ytor/studio/tagningsrutter.ts`, `tagningen.ts` (nya) | Kontraktet med webbläsaren, och det som sidan läser | 140 | rutten |
| `ytor/studio/app/api/tagningar/` (`route.ts`, `rutt.ts`, `indata.ts`, nya) | `POST`: prövar och köar | 110 | rutten |
| `ytor/studio/app/(studion)/3-rorelser/tagning/` (ny) | Sidan, valen, förloppet, tagningen och remsan | 420 | skarmen |
| `ytor/studio/texter/tagning.ts` (ny) | Orden | 90 | skarmen |
| `ytor/studio/delar/filmottagning.tsx` | Två frivilliga fält: `prova` (en mening före uppladdningen) och `person` (dealerns, så att frågan inte ställs) | 30 | skarmen |
| `ytor/studio/sidor.ts`, `3-rorelser/page.tsx`, `LAS-MIG.md` | Sidans rad, en länk, och hur det används | 25 | skarmen |
| Proven i avsnitt 4 | | 1 000 | alla |

**Avgöranden**

| Sak | Så blir det | Skäl |
|---|---|---|
| Adressen | En sida, `/3-rorelser/tagning`, med frågorna `dealer`, `jobb` och `tagning` | Studions sidlista jämför hela adressen, så `[id]` går inte. Med `jobb` i adressen finns förloppet kvar när sidan laddas om |
| Takten | Avrundas till närmaste hela, ruta för ruta. Ojämn takt nekas med rådet att exportera i fast takt | Förplanen. Databasen tar bara hela tal |
| Längden | Högst 10 minuter, 2 rutor till 60 rutor per sekund | Uppladdningen tar 250 MB |
| Beskedet | Webbläsaren prövar filmen med `lasFilmfil` och säger exakt vad som är fel. Jobbet prövar om och är det som gäller. Faller det med `underlag` säger sidan vad filmen ska uppfylla | En jobbkod bär ingen text. Nya felkoder rör en delad dörr |
| Metoden | Med person: `filmad-person`. Utan: ägaren svarar *Filmad docka* eller *Gjord med AI* (`genererad-ankarbild`, `slutlig`) | Raden går aldrig att rätta i efterhand |
| Personen | Har dealern en person följer hon med filen utan fråga, och med stängd grind visas ett besked i stället för rutan. Annars ställs frågan *Syns en verklig person?* med Ja som förval, och bara Nej går att skicka | Förplanen, grinden, och *Till ledaren* 2 |
| Korten | *Syns kort i filmen?* Förval Nej med person, annars Ja | Förplanen |
| Snitten | Väljer ägaren vad dealern gör, i ordning, ger `foreslaSnitt` det första snittet. Väljer han inget, eller går följden inte ihop, sparas tagningen utan snitt och sidan säger det | `provaSnitt` kräver ett led |
| Stillbilderna | Raden i filregistret skrivs i en kort transaktion **före** uppladdningen, med dealerns person och ett id räknat ur filmen, rutan och avtrycket. Tagningen, pekarna och snittet skrivs i **en** transaktion | Se *Till ledaren* 1 |

**Jobbet, i ordning:** läs uppgiften och filen ur registret → finns tagningen redan är jobbet klart, utan nya filer → hämta filmen → pröva → läs rutorna → registrera och ladda upp bilderna → `las`: dealerns bevis, lika med filens person → `spara`: `sparaTagning`, och bara vid `ny` stillbilder och snitt.

**Lämnas till senare:** flytta snitt, *Spela skarven*, *Radera tagningen* och säkerhetsregeln för 3D och film på sidan (6.5-2). Film ur en beställning, med ifylld följd (6.8-4). Att knyta en person till en filmdealer (6.3-3).

## 2. Det ägaren ser

1. `node prov/klick/start.ts --port 4800 --med-spel`, och logga in som Scouts utvecklare. FFmpeg ska finnas på datorn.
2. Steg 3, länken *Ladda upp en tagning*, och *Provdealer på film*.
3. Släpp en film i MP4 eller MOV. Svara på frågorna, välj gärna vad dealern gör, och tryck *Ladda upp*.
4. Förloppet syns. Sedan syns tagningen: längd, takt, storlek, filmen att spela och remsan av stillbilder med snitten märkta.
5. En fil av fel slag, ojämn takt, för lång film eller en fil utan bild ger en mening på skärmen.

Allt går med tangentbord, på dator och på 390 punkter. Remsan rullar i sidled utan att sidan gör det.

## 3. Dörrar

Inga dörrar som finns byter form. `lasFilmfil` godtar efter granskningen också en fast takt som filens tidsenhet avrundar, precis som jobbet. Nya:

```ts
// @scout/innehall-filmklipp/tagningsjobb: ren kod
export type Tagningsjobb = {
  readonly dealer: string; readonly fil: string; readonly kort: boolean; readonly genererad: boolean;
  /** Avtryck ur listan, i ordning. Högst 40. */
  readonly foljd: readonly string[];
};
export function lasTagningsjobb(payload: unknown): Tagningsjobb | null;
/** dealer/<id>/fil/<id>. Dealern står i målet, så att raderingen av en person hittar jobbet. */
export function tagningsmal(jobb: Pick<Tagningsjobb, 'dealer' | 'fil'>): string;
/** En mening som får visas, eller null. Samma prövning i webbläsaren och i jobbet. */
export function provaTagningsfilm(film: {
  readonly bredd: number; readonly hojd: number; readonly rutor: number; readonly bilderPerSekund: number; readonly jamnTakt: boolean;
}): string | null;

// @scout/innehall-filmklipp/stillbilder: ren kod
export function valjStillbilder(rutor: number, snitt: Snitt | null): readonly number[];

// @scout/innehall-filmklipp/foljdval: bara servern, för den läser listan
export type Filmval = { readonly id: string; readonly handling: string; readonly mal: Klippmal; readonly fran: string; readonly till: string;
  /** Ställningarnas nummer. Ett ankare kan ha en ställning per plats och kort, så namnen säger inte om två filmer möts. */
  readonly borjar: number; readonly slutar: number };
export function valbaraFilmer(): readonly Filmval[];
/** Null när ett id inte finns. */
export function avtryckFor(ids: readonly string[]): readonly string[] | null;

// @scout/innehall-filmklipp/lagring: sist i filen. Rollerna studio och dealerworker
export function lasTagningForFilm(db: Las, original: string): Promise<{ readonly id: string; readonly dealerId: string } | null>;

// @scout/tjanster-dealerworker/film/tagningen: för jobbet och provet
export type Tagningsfilm = {
  readonly fakta: Pick<Tagningsuppgift, 'rutor' | 'bilderPerSekund' | 'bild' | 'gront'>; readonly snitt: Snitt | null;
  readonly bilder: readonly { readonly ruta: number; readonly webp: Uint8Array }[];
};
/** Kastar Jobbstopp('underlag') för en film som inte duger. */
export function lasTagningsfilm(fil: string, val: { readonly foljd: readonly string[] }, korning: Korning): Promise<Tagningsfilm>;

// ytor/studio/tagningsrutter.ts: POST /studio/api/tagningar
export type Tagningsfraga = { dealer: string; fil: string; kort: boolean; genererad: boolean; /** id ur valbaraFilmer */ foljd: readonly string[] };
export type Tagningssvar = { jobb: string } | { tagning: string };
```

Rutten är `skyddad()` med Scouts yta, vyn utvecklare och `innehall.skriva`. Den prövar i ordning: dealern är en filmdealer i bruk, dealerns bevis, grinden, att filen är `filmklipp` i det privata lagret med exakt dealerns person, och om tagningen redan finns. Sedan köar den. En fil som finns hos en annan dealer, har fel slag eller fel person ger samma `saknas`. Svaret bär bara ett id.

## 4. Prov

Inget prov flyttas: de gamla repona läste filmen i skript utan kö, databas och behörighet. **S** ska ses falla en gång.

| Prov | Vad | Del |
|---|---|---|
| `innehall/filmklipp/prov/tagningsjobb.test.ts` (nytt) | Gränserna och deras meningar, trasig uppgift, valet av rutor | jobbet |
| `tjanster/dealerworker/jobb/las-tagning.test.ts` (nytt) | Riktig databas, rätt roll, filmläsningen given av provet. **S** Körs om: en tagning och inga nya filer. **S** Fel mitt i `spara`: inget av tagning, bilder och snitt finns. **S** Dealer med person: bilderna bär personen redan före uppladdningen, och ett återkallat ja stoppar. Fel dealer. Utan snitt. `webb` och `spelserver` når inget | jobbet |
| `prov/klick/startat/film/las-tagning.test.ts` (nytt) | FFmpeg och en ritad film av färgfält: rutor, 29,97 blir 30, grönt, rätt bild på rätt ruta. Ojämn takt, trasig fil och fil utan bild ger `underlag` | jobbet |
| `innehall/filmklipp/prov/foljdval.test.ts` (nytt) | Varje id är unikt och går tillbaka. Inget avtryck följer med | rutten |
| `prov/klick/startat/sidan/uppladdningen.test.ts` (nya fall) | **S** Utloggad, bolagskonto och Scoutkonto utan rätten. **S** Stängd grind för en dealer med person. **S** Annan dealers fil, fel slag och fel person ger samma svar. Trasig kropp. **S** Dubbla tryck ger ett jobb, och ett sent tryck ger tagningen | rutten |
| `ytor/studio/prov/sidor.test.ts` (ändrat) | Sidans rad och frågor. Att *En egen docka* laddas upp som förut provas redan i `studion.test.ts` | skarmen |
| `prov/klick/startat/sidan/studion.test.ts` och `tagningen.ts` (ett fall, under 10 s) | Från steg 3 med tangentbord: en trasig film ger en mening, en som duger laddas upp och köas med svaren på skärmen, och en tagning som provet har lagt in visar längd, takt och remsa, i dator och 390 punkter. Ett bolag ser inget | skarmen |

För stor fil prövas redan av uppladdningens egna prov.

## 5. Beroenden och `granser.json`

- Inget yttre beroende. `@scout/innehall-filmklipp` läggs i `tjanster/dealerworker/package.json` och `prov/klick/package.json`, och låsfilen följer.
- Nya rader i `exports`: `./tagningsjobb`, `./stillbilder` och `./foljdval` i filmklipp, `./film/tagningen` i dealerworkern.
- `granser.json`: läsriktningen ser ut att vara tillåten redan. Säger `npm run granser` annat läggs en rad till. Tabellerna nås genom dörrarna, så inga nya läsare.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `jobbet` | `grund/jobb`, `innehall/filmklipp` (utom `foljdval`), `tjanster/dealerworker`, paketfilerna, låsfilen, `prov/klick/startat/film` | Inget. Skriver `tagningsjobb.ts`, jobbtypen, `lasTagningForFilm` och paketfilerna **först av allt** |
| `rutten` | `foljdval.ts` och dess prov, `ytor/studio/tagningsrutter.ts`, `tagningen.ts`, `app/api/tagningar`, `uppladdningen.test.ts` | `tagningsjobb.ts`. Skriver `tagningsrutter.ts` och typerna i `tagningen.ts` **först av allt** |
| `skarmen` | `3-rorelser/tagning`, `3-rorelser/page.tsx`, texterna, `filmottagning.tsx`, `sidor.ts`, studions `LAS-MIG.md` och prov, `studion.test.ts`, `sidan/tagningen.ts` | Typerna i `tagningsrutter.ts` och `tagningen.ts` |

## Till ledaren

1. **Avvikelse, stillbildernas rader.** Uppdraget säger en transaktion, och workerns regel att rader bara skrivs i `las` och `spara`. En fil får inte laddas upp inne i en transaktion, och dör jobbet däremellan finns bilder av ett ansikte som raderingen av personen inte hittar. `grund/filer/LAS-MIG.md` kräver därför raden först. Tagningen, pekarna och snittet är fortfarande en transaktion. Av samma skäl väntar dealerworkerns dagliga städning nu ett dygn från begäran med en fil utan tillstånd: annars kunde den märka en bild som borta medan jobbet laddade upp den, och då letade ingen efter den mer.
2. **Dörr som saknas**, i `innehall/dockor/lagring.ts` (6.3-3): `export const sattDealerperson: SkrivDealerperson`, med typen ur `@scout/innehall-personer/lagring`. Utan den får ingen filmdealer en person på skärmen, så den vägen syns bara i proven.
3. **CI:** FFmpeg finns bara i `klick-film`. Klickfallet köar därför filmen men kör inte jobbet, och lägger in tagningen genom dörrarna.
4. **Molnet:** sidan rullas ut vid merge, men dealerworkern finns inte där. Ett jobb i molnet står som *Väntar* tills ägaren har sagt ja till workern. Sidan säger att filmen är uppladdad och läses senare.
5. **Journalen** får ingen rad: händelsen finns inte där. Jobbet och tagningen bär kontot.
