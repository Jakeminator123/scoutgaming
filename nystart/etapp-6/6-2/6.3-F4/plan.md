# 6.3-F4: städningen i dealerworkerns slinga

**Slutsats:** omkring 590 rader med prov (skattat; förplanen sade 350) i två delar. En gång per dygn, när kön är tom, tar dealerworkern bort filer som är begärda bort och uppladdningar som aldrig blev klara. Raderingens dörrar i `grund/filer` räcker som de är. Ingen databasfil, inget beroende och ingen ändring i `granser.json`.

## 1. Innehåll

| Fil i `tjanster/dealerworker` | Gör | Rader | Del |
|---|---|---:|---|
| `stadning.ts` (ny) | När det är dags, listan, en fil i taget, räkningen | 110 | B |
| `typer.ts` | `Stadlager`, två nya funktioner i `Mappar`, tre händelser i loggen | 20 | A |
| `mapp.ts` | Läser och skriver tidpunkten på disken | 30 | A |
| `slinga.ts` | Städar ett steg när kön är tom | 10 | A |
| `program.ts` | De två lagren, spärren i avgörande 9, kravet på databasfilerna 31 och 62 | 30 | A |
| `LAS-MIG.md`, en rad i `prov/klick/LAS-MIG.md`, en hänvisning i `grund/filer/LAS-MIG.md` | Reglerna, och loggens nya rad | 40 | A |
| Prov | Avsnitt 4 | 350 | A, B |

**Avgöranden**

1. **Bara två sorter tas:** det som `kvarAttRadera` ger och det som `foraldralosa` ger. Städningen listar aldrig lagret. En fil med rad som ingen har begärt bort kan alltså inte komma med, och en fil utan både rad och tillstånd rörs inte.
2. **Gränsen är ett dygn efter att tillståndet gick ut, för båda sorterna.** En uppladdning som började i tid kan bli klar efteråt, och ett slutanrop kan fortfarande läsa filen. Togs filen före det kunde den komma tillbaka medan raden säger att den är borta. Ett dygn är mycket längre än någon uppladdning och kostar bara att filen ligger ett varv till. En fil utan tillstånd, till exempel en bakad, tas vid nästa städning.
3. **Föräldralös:** gravstenen skrivs först. Svarar `skrivGravsten` nej har filen fått sin rad sedan listan lästes, och då hoppas den över utan ett anrop till lagret.
4. **En låst eller utlagd scen skyddas där filen begärs bort.** `begarRadering` söker i `studio.locked_scene_assets` under lås, och den som låser en scen nekas en begärd fil. Båda är inne med prov åt båda hållen. Städningen tar bara det som har gått genom den porten. Den kan inte pröva en gång till: rollen `dealerworker` får inte läsa vyn, och en persons radering ska ta också filer i låsta scener.
5. **Tidpunkten står i filen `stadad` i `DEALERWORKER_MAPP`.** Mappen bär redan arbetarens id, överlever en omstart och har bara en process. I databasen finns ingen plats: ett jobb kräver ett konto, och den senaste `deleted_at` säger inget om ett dygn då inget togs. Filen skrivs när listan är läst men före den första filen, så en krasch ger inte en städning per omstart. Går den inte att skriva städas inget det dygnet. Är den trasig eller ligger i framtiden städas det. Två arbetare städar var för sig, och det gör ingen skada.
6. **Vad som får tas avgörs av databasens klocka,** läst efter listan över begärda. Datorns klocka styr bara hur ofta.
7. **En fil per varv i slingan.** Ett jobb som köas under en lång städning väntar högst på en fil.
8. **Fel och stopp.** Ett fel på en fil räknas, och nästa fil tas. Svarar inte databasen när listan ska läsas gör slingan som efter andra fel, och dygnet är inte förbrukat. Gravsten, borttagning och markering är tre sparade steg som alla går att göra om, så ett stopp lämnar bara arbete till nästa dygn. Är filen borta när stoppet kommer markeras raden ändå.
9. **Med den lokala filklienten städas bara en databas på den egna datorn.** Mot en annan databas hade den lokala mappen svarat att filen är borta, och raden hade fått `deleted_at` för alltid medan filen låg kvar i molnet. Då loggas `stadning_avstangd` en gång, och jobben går som förut.
10. **`taBort` vidgas inte för jobbkoder.** Städningen får `Stadlager`: bara `taBort`, ur det privata och det publika lagret, eftersom en begärd fil kan ligga i båda. `bind` i `forsok.ts` ändras inte.
11. **Loggen bär bara antal och kod:** `stadning_klar` med antalet borttagna, och `stadning_fel` en gång per kod med antalet filer. Aldrig id, sökväg eller feltext.

**Lämnas**

| Vad | Till |
|---|---|
| Knapparna som begär bort en fil | 6.2-4, 6.5-2, 6.7-10 |
| Raderingen av en hel person som jobb | 6.3-2 |
| Molnets filklient. Tills den finns tas ingen fil i molnet | 5.1 F11, 6.4-F4 |
| Filer utan både rad och tillstånd, till exempel efter ett avbrutet kommando. Filklienten har ingen lista | Till ledaren |

## 2. Det ägaren kan se

Inget på skärmen. På den egna datorn visar `node prov/databas/kor.ts tjanster/dealerworker` hela vägen med riktiga filer i en tillfällig mapp. `node prov/klick/startprogram/dealerworker.ts` visar loggens nya rad `stadning_klar`. Den kräver att kön hinner vara tom en stund, så den kan utebli.

## 3. Dörrar

`exports` är oförändrad. Inne i `tjanster/dealerworker`:

```ts
// typer.ts
export type Stadlager = { readonly privat: Pick<PrivatLager, 'taBort'>; readonly publikt: Pick<PubliktLager, 'taBort'> };
// Mappar, nya. null: aldrig städat, eller en trasig fil. sparaStadat skriver hela filen eller ingenting, annars Jobbstopp lagring
senastStadat(): Promise<Date | null>;
sparaStadat(nu: Date): Promise<void>;
// HANDELSER, nya: 'stadning_klar' (antal), 'stadning_fel' (kod, antal), 'stadning_avstangd'

// stadning.ts. db är poolen ur markDatabasen, så att felen får rätt kod
export const DYGN_MS = 86_400_000;
export type Stadning = {
  /** Läser listan när ett dygn har gått, och tar sedan en fil per anrop. Sant när mer är kvar att göra nu. */
  steg(stopp: AbortSignal): Promise<boolean>;
};
export function skapaStadning(val: {
  db: Databaspool; mappar: Pick<Mappar, 'senastStadat' | 'sparaStadat'>; lager: Stadlager; logg: Logg; nu: () => Date;
}): Stadning;

// slinga.ts, nytt obligatoriskt fält. null stänger av städningen
skapaSlinga(val: { /* som förut */ stada: Stadlager | null }): Slinga;

// program.ts. Sant för localhost, 127.0.0.1 och ::1
export function farStada(databas: string): boolean;
```

`steg` anropas bara när `ettVarv` svarade falskt och inget stopp har kommit. Svarar det sant går slingan ett varv till utan vila.

## 4. Prov

**Ur den gamla koden:** inget nytt. De sex fallen om raderingen är redan omskrivna i `grund/filer/prov/radering-hela-vagen.test.ts`.

| Provfil i `tjanster/dealerworker/prov` | Nya fall | Antal | Del |
|---|---|---:|---|
| `stadning.test.ts` (ny; PGlite, rollen `dealerworker`, lokal filklient, riktiga mappar) | **Tas:** begärd utan tillstånd, begärd 25 timmar efter tillståndet, publik, föräldralös efter 25 timmar. **Ligger kvar:** obegärd som inget pekar på, begärd och föräldralös med gällande tillstånd, samma två efter 23 timmar, en fil i lagret utan rad och tillstånd. Disken och alla rader jämförs före och efter | 1 | B |
| | En fil i en låst scen, som också har blivit underlag: begäran nekas med `anvands`, och städningen rör den inte | 1 | B |
| | Uppladdningen blir registrerad mellan listan och steget: filen ligger kvar, och raden är inte begärd | 1 | B |
| | Lagret faller för en fil med ett personnamn och en sökväg i feltexten: resten tas, felet räknas, och nästa dygn tas filen. Loggen bär varken namn, sökväg eller id | 1 | B |
| | En gång per dygn, också efter att mappen har stängts och öppnats. Efter 24 timmar städas det igen. En databas som inte svarar förbrukar inte dygnet | 2 | B |
| | Stopp mellan två filer och mitt i `taBort`, och en databas som faller efter `taBort`: nästa städning gör klart, och varje fil är borta och markerad | 2 | B |
| `mapp.test.ts` (utökas) | Tidpunkten överlever en omstart. En trasig fil ger `null`. En fil som inte går att skriva ger `lagring` utan sökväg | 2 | A |
| `slinga.test.ts` (utökas) | Ett jobb som köas medan den första av tre filer tas körs före den andra. `null` ger ingen fråga och inget anrop | 1 | A |
| `program.test.ts` (utökas; egen process, riktig PostgreSQL) | En begärd fil i vart lager försvinner från disken. En omstart samma dygn städar inte igen. `farStada` nekar en annan värd, också `localhost.example.test` | 2 | A |

- Tillstånden i proven läggs i förfluten tid mot den riktiga klockan, för städningen läser databasens.
- Provet som jämför hela loggen efter en dödad process ska bortse från `stadning_klar`. `slinga.test.ts` och `tyst.test.ts` skickar `stada: null` i sina gamla fall.
- Varje gräns tas bort en i taget för hand, och minst ett prov ska falla: dygnet efter tillståndet för begärda och för föräldralösa, nejet ur `skrivGravsten`, tidpunkten på disken, felet per fil, valet av lager och `farStada`.
- Kommandona är de i ledarens avgörande om last. Läsarnas prov: `prov/klick/startprogram/dealerworker.test.ts`.

## 5. Beroenden och delade filer

Inget nytt beroende. `package.json`, låsfilen, `granser.json`, `SUMMOR` och rollerna ändras inte. Den enda delade filen är `prov/klick/LAS-MIG.md`: en rad om `stadning_klar` i tabellen över det påhittade jobbets logg.

**Till ledaren**

1. **Ingen databasfil.** `068` används inte.
2. **6.3-2 behöver samma spärr som avgörande 9.** Annars kan en dealerworker med den lokala filklienten mot molnets databas svara att en persons filer är borta fast de ligger kvar. Inget i programmet hindrar en sådan start i dag.
3. **6.3-2 skriver själv gravstenarna** för personens utgångna tillstånd. Väntar jobbet på städningen tar raderingen upp till två dygn längre. Det ska också tåla att städningen redan har tagit en fil: `markeraRaderad` svarar då nej.
4. **5.1 F11:** när molnets filklient finns ska `farStada` byta villkor, så att klienten och databasen hör till samma miljö.
5. **6.4-F4:** utan en egen disk för mappen städas det vid varje start. Det är ofarligt men ger fler frågor.
6. **6.2-4 bör säga att filen försvinner inom några dygn.** En fil som laddades upp samma dag kan ta två.
7. **Filer utan både rad och tillstånd** hittas inte av något. Det kräver en lista i filklienten, och ett beslut om vad som får tas.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `slingan` | `typer.ts`, `mapp.ts`, `slinga.ts`, `program.ts`, `LAS-MIG.md`, de gamla provfilerna i `prov/`, raderna i `prov/klick/LAS-MIG.md` och `grund/filer/LAS-MIG.md` | Skriver `typer.ts` och `mapp.ts` **först av allt**. Sedan B:s `stadning.ts` |
| B `stadningen` | `stadning.ts`, `prov/stadning.test.ts` | Skriver signaturen i avsnitt 3 först. Sedan A:s `typer.ts` och `mapp.ts` |

Gränsen på 1 500 rader är långt borta, så inget flyttas.
