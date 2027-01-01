# 6.3-4, del 1: rörelseprovets bakning, bockarna och godkännandet

**Slutsats:** omkring 1 500 rader med prov (skattat) i tre delar som byggs samtidigt. En mottagen docka får de fem rörelser som provet spelar, och lagringen får läsningen, bockarna, *Godkänn dealern* och *Godkänn inte*. Ingen databasfil, ingen ny rättighet, inget nytt beroende, inget i molnet och inget i `ytor/studio`.

## 1. Innehåll

| Fil | Gör | Del |
|---|---|---|
| `innehall/dockor/format.ts` | Typerna, delarna och `RORELSEPROVET`. **Skrivs först av allt** | A |
| `innehall/dockor/lagring.ts`, sist i filen | `lasGranskning`, `sattBock`, `godkannGranskad`, `underkannDockversion` | A |
| `innehall/dockor/ta-emot.ts` | `bakaRorelser` bakar och packar, med `skapaDockbakare` ur 6.4-1 | B |
| `tjanster/dealerworker/jobb/provets-rorelser.ts` (ny) | Provets rader i schemat och rörelsens id | B |
| `jobb/ta-emot-docka.ts`, `latta-varianter.ts`, `dockversion.ts`, `filer.ts`, `index.ts` | Bakar provet och sparar det ihop med versionen. `sparaFil` tar slaget `rorelser` | B |
| `jobb/startinnehall/dockan.ts` | Läser rörelsens id ur den nya filen, och släpper ut inläggningen av rörelsernas rader | B |
| `prov/klick/provpaket.ts` (ny), `package.json` | Påhittade spår för provets sex filmer, i lagrets format. **Skrivs först i C** | C |
| `prov/klick/startprogram/rorelseprovet.ts` (ny), `start.ts` | Lägger spåren i den lokala filmappen och rörelsernas rader i databasen | C |
| `LAS-MIG.md` i de tre mapparna, och prov | Avsnitt 4 | A, B, C |

**Avgöranden**

1. **Provet är fem rörelser i en följd som hänger ihop:** vila A1 till A1.2, vila tillbaka, till skon, ge kort 1 till plats 4, från skon. 267 rutor, omkring 4 s på den egna datorn och 13 s i molnet (skattat på 16 ms per ruta).
2. **En källa:** jobbet läser alltid med `lasSparUrLagret` ur sitt privata lager. På den egna datorn är det lagret en filmapp. Kommandona som läser paketets mapp är orörda. **Ändrat när 6.4-1 gick in före:** källan är dess `oppnaSparkalla`, så mappen i `DEALERWORKER_RORELSEPAKET` går före lagret på den egna datorn.
3. **Saknas spåren eller rörelsernas rader sparas inget,** varken version eller fil. De läses när filen är godkänd men före första sparandet. Jobbet faller med `lagring` och görs om. Studion säger då *Filerna gick inte att nå. Vänta en stund och försök igen.* En trasig docka får sitt nej också utan spår. Ett nej om dockan, `ror-sig-inte`, ges bara när en hand går under filten och inte går att lyfta. Ett annat fel i bakningen fäller jobbet med `okant`, så att samma fil går att skicka igen.
4. **Bakningen sparas i samma transaktion som versionen,** som nummer 1 och bara när versionen saknar bakning. Annars kunde fem rörelser skymma en hel bakning, för scenerna tar det högsta numret. Filerna är privata och bär personens märke, så raderingen når dem. **Ändrat när 6.4-1 gick in före:** provet sparas med dess `laggTillBakad`, alla fem i ett anrop. Den bär med sig de rörelser som redan är gjorda, så inget skyms, och `sparaProvbakning` behövs inte. En version som redan är underkänd får inget nytt prov.
5. **En docka vars ögon eller mun inte rör sig får ingen bakning,** och går därför inte att bocka eller godkänna. Det är regeln i plan-6-2, utan en ny kolumn.
6. **En bock gäller en del av en version** och går inte att ta bort: tabellen tar bara emot nya rader. Samma bock igen ger `fanns`, och den förstas konto och tid står kvar. **Ändrat när 6.4-1 gick in före:** bocken gäller också provets filer. Görs en av dem om räknas bara nya bockar. Bockar och godkännande gäller bara dealerns **senaste** version, med hela provet bakat. Allt annat ger `inaktuell`.
7. ***Godkänn dealern* kräver de tre bockarna för just den versionen.** Ändrade fält: `dealer_versions.review` från `pending` till `approved`, `reviewed_by`, `reviewed_at`, och `dealers.status` från `draft` till `ready`. Steg 3 kräver `review = 'approved'` och att varje rörelse i scenens schema är bakad. Steg 4 och *Lägg ut* kräver `status = 'ready'`. Ingen scen skrivs.
8. ***Godkänn inte*** sätter `review` till `rejected` med konto och tid. `dealers.status` är orörd, så en äldre godkänd version gäller. En godkänd version går inte att underkänna.
9. **En dealer med en person** kräver grinden och personens ja för bock och godkännande. Låsen tas som i mottagningen: person, dealer ensamt, filer, konto. *Godkänn inte* kräver inget ja, för det öppnar inget.
10. **Grindens läge är ett krav i signaturen,** så att rutten inte kan glömma den. `godkannDockversion`, utan bockar, ligger kvar bara för startinnehållet, och det skrivs vid dörren.

**Lämnas:** skärmen, rutten `dockor/[id]/granska`, journalraden och klickfallet (nästa leverans). Resten av rörelserna (6.4-1).

## 2. Det ägaren kan se

Inget nytt på skärmen förrän nästa leverans. `node prov/klick/start.ts --port 4860` och *Ta emot en docka* i steg 1 går som förut, och jobbet säger *Klart* först när provets rörelser är bakade. Beviset är `node --test tjanster/dealerworker/jobb/granskningen.test.ts` och `mottagningen.test.ts` i samma mapp.

## 3. Dörrar

```ts
// @scout/innehall-dockor/format
export const DOCKDELAR = ['ansikte', 'ogon', 'hander'] as const;
export type Dockdel = (typeof DOCKDELAR)[number];
export type Provrorelse = { readonly handling: string; readonly plats: number | null; readonly hand: number | null; readonly kort: number | null; readonly fran: string; readonly till: string };
export const RORELSEPROVET: readonly Provrorelse[];                       // i spelordning
export type Granskning = {
  readonly version: number; readonly lage: 'vantar' | 'godkand' | 'underkand';
  readonly granskad: { readonly av: string; readonly nar: Date } | null;  // av är kontots id
  readonly rorelser: readonly (Provrorelse & { readonly fil: string })[] | null;   // null: provet går inte att spela
  readonly bockar: readonly { readonly del: Dockdel; readonly av: string; readonly nar: Date }[];
};

// @scout/innehall-dockor/lagring
type Granskat = { dealerId: string; version: number; av: string };        // av ur sessionen
type Medgrind = Granskat & { personfilerOppna: boolean; nu: Date };
lasGranskning(db: Las, dealerId: string): Promise<Granskning | null>      // den senaste versionen
sattBock(tx: Tx, val: Medgrind & { del: Dockdel }): Promise<'ny' | 'fanns'>
godkannGranskad(tx: Tx, val: Medgrind): Promise<'ny' | 'fanns'>
underkannDockversion(tx: Tx, val: Granskat): Promise<'ny' | 'fanns'>

// @scout/innehall-dockor/ta-emot (bara servern). Svaret `klar` får också `bakare: Bakare`
skapaDockbakare(fil: Uint8Array, handprofil: { namn: string; version: number }): Promise<Bakare>
bakaRorelser(bakare: Bakare, rorelser: readonly Rorelse[], avbryt: AbortSignal): Promise<readonly { fil: Uint8Array; rad: Bakrad }[] | null>   // null: dockan klarar inte en av dem

// tjanster/dealerworker/jobb/provets-rorelser.ts
export const PROVETS_RADER: readonly Schemarad[];
export const rorelseId: (rad: Schemarad) => string;
// @scout/tjanster-dealerworker/jobb/dockan
laggInRader(tx: Tx, rader: readonly { rad: Schemarad; handbyte: number | null }[]): Promise<'ny' | 'fanns'>
// @scout/prov-klick/provpaket
provpaket(): readonly { film: string; innehall: Uint8Array }[]            // läses av lasSparUrLagret med LISTA och KVITTO
```

Nej: fel form, filmdealer och en person som raderas `ogiltigt` (422), stängd grind `nekad` (403), okänd dealer eller version `saknas` (404), inget ja `samtycke_saknas` (409). Äldre version, saknad bock, saknat prov, underkänd och ur bruk `inaktuell` (409).

## 4. Prov

**Ur de gamla repona: 0 fall.** Förlagans prov om godkännande gäller bildstegen i ett bygge, inte rörelseprovet (läst).

| Var | Nya fall | Antal | Del |
|---|---|---:|---|
| `tjanster/dealerworker/jobb/granskningen.test.ts` (ny) | Läsningen före och efter. Samma bock två gånger. Två bockar räcker inte, och bockar på version 1 räknas aldrig för version 2. Godkännandet ändrar precis fälten i avgörande 7, och en låst scen är oförändrad. *Godkänn inte*. Utan prov. Person: stängd grind, inget ja, återkallat. Rollerna `webb` och `dealerworker` nekas bockarna och båda besluten | 7 | A |
| Samma fil, två anslutningar mot PostgreSQL | Två godkännanden ger ett. Godkännande mot ny version, och mot radering av personen, i båda ordningarna och utan låsning | 3 | A |
| `mottagningen.test.ts` | Grönt ger version och fem filer med personens märke. Omförsök och avbrott ger inga dubbletter. Saknade spår och saknade rader ger `lagring` och inget sparat. Ögon och mun ger version utan bakning. `latta-varianter` får provet. Inget namn i de bakade filerna. En docka som inte klarar en rörelse nekas, och ett fel i ett spår fäller jobbet utan att dockan nekas | 6, och 3 ändras | B |
| `jobb/provets-rorelser.test.ts` (ny) | Precis en rad i schemat per rörelse, och varje rörelse börjar där den förra slutar | 1 | B |
| `prov/klick/provpaket.test.ts` (ny) | Spåren går hela vägen genom `lasSparUrLagret` och `provenUr`. Startprogrammets inläggning går att köra om | 2 | C |

## 5. Beroenden och gränser

Inget nytt beroende och ingen ändring i `granser.json` eller låsfilen. `prov/klick/package.json` får en rad i `exports`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: granskningen** (behörighet, omkring 650 rader) | `innehall/dockor/format.ts`, `lagring.ts`, `LAS-MIG.md`, `granskningen.test.ts` | Inget. Typer och signaturer först |
| **B: jobbet** (omkring 600 rader) | `innehall/dockor/ta-emot.ts` med prov, `tjanster/dealerworker` i övrigt | A:s signaturer, C:s `provpaket` till proven |
| **C: startprogrammet** (omkring 250 rader) | `prov/klick` | B:s `provets-rorelser.ts` och `laggInRader`, som B skriver först |

Med `--med-spel` finns rörelsernas rader redan genom Dealerbordet. C lägger in dem bara utan flaggan, för samma rad med ett annat handbyte nekas.

## 7. Till ledaren

1. **Skärmen och rutten använder** `lasDockor`, `lasGranskning`, `sattBock`, `godkannGranskad`, `underkannDockversion`, och filerna genom studions filrutt. Aldrig `godkannDockversion`. Rutten är `skyddad()` med `yta: 'scout'`, `vy: 'utvecklare'`, `ratt: 'innehall.skriva'`, skickar in `personfilerOppna()` och kör `lasOmAktor` sist i samma transaktion. Kontots namn slår sidan upp i `grund/konton`.
2. **Journalen saknar ett ord för ett nej.** `dealer.approved` finns. I `grund/bolag/typer.ts` läggs `| 'dealer.rejected'` till, och i `journal.ts` raden `'dealer.rejected': scouts('version'),`.
3. **Före nästa utrullning av dealerworkern** ska spåren ligga i molnets privata lager (`innehall/rorelser/lagg-i-lagret.ts`, villkoren står i mappens `LAS-MIG.md`) och rörelsernas rader i databasen (startinnehållet med `--docka`). Annars faller varje mottagning med `lagring`. Uppladdningen kräver ägarens ja.
4. **6.4-1 gick in före,** så `skapaDockbakare`, slaget `rorelser` i `sparaFil`, `sparkalla.ts` och `laggTillBakad` är dess. Bakning 1 kan ha bara provets fem rörelser.
5. **En egen mening när spåren saknas** kräver en ny felkod, `rorelser`, i `grund/jobb/typer.ts` och dess text i `ytor/studio/texter/jobb.ts`. Det är utanför ledet.
6. ***Godkänn inte* går inte att ångra.** Samma fil igen ger samma underkända version, så det krävs en ny fil. Skärmen bör fråga en gång till.
7. **Dockor som redan är mottagna** saknar provet. Samma jobb en gång till ger dem det, men rutten svarar i dag med det gamla jobbet.
8. **Delade filer:** `lagring.ts`, `format.ts`, `ta-emot.ts`, `filer.ts`, `jobb/index.ts`, `prov/klick/package.json` och `start.ts`. Allt nytt ligger sist.
9. **Riggens fel om dockans händer har ingen egen klass,** så `bakaRorelser` känner igen dem på orden. I `innehall/rigg/format.ts` läggs `export class Handfel extends Error { override readonly name = 'Handfel'; }` till, och de två felen om handen under filten i `baka.ts` och `kontakt.ts` kastar den. Då byts orden mot `fel instanceof Handfel`.
