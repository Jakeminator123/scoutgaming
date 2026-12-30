# 6.1-F3: spelen följer scenen

**Slutsats:** ett ändrat kontrakt i `grund/publicering` och en databasfil med en kolumn. Två nya dörrar, `lasSpelMedScen` och `foljScenen`, och `publiceraVersion` kan öppna ett nytt spel. Två delar, omkring 950 rader med prov (skattat). Inget nytt beroende, ingen ny felkod, ingen ändring i rättigheterna eller i `granser.json`, och inget i ytorna.

Underlag: [plan-6-1](../../plan-6-1.md) avgörande 11 och avsnitt 4, 5 och 7, och [dorrar-6](../../dorrar-6.md) beställning 1, 2 och 12, avgörande 7 och avsnitt 4, som går före.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `grund/databas/schema/033-bolagets-bord.sql` (ny) | Kolumnen `own_table_design_id` i `publish.game_versions`, med nyckel mot `studio.table_designs`. Kolumnens egen regel `game_versions_own_table`: den är tom när `table_design_id` är satt | kontraktet |
| `grund/databas/schemakrav.ts` | Summan för 33, sist i steg 5:s stycke | kontraktet |
| `grund/databas/prov/schema-publicering.test.ts`, `schema-baslinje.test.ts` | Provet av kolumnen, och en rad i `UTAN_INDEX` | kontraktet |
| `grund/publicering/typer.ts` | `ownTableDesignId` i `Spelversion`, och typerna `SpelMedScen`, `Bordsformer` och `Foljt` | kontraktet |
| `grund/publicering/lagring/gemensamt.ts` | `oppnaAlla`: alla lås i id-ordning, sedan rätten för alla bolag | kontraktet |
| `grund/publicering/lagring/publicera.ts` | `oppna`, det sparade bordet, och `lasScenprov` exporteras inom paketet | kontraktet |
| `grund/publicering/lagring/uppslag.ts`, `chef.ts` | Läser den nya kolumnen | kontraktet |
| `grund/publicering/prov/`: `hjalp.ts`, `publicera`, `samtidigt`, `uppslag`, `chef`, `gemensamt`, `rader/skapa-och-publicera.ts` | Nya fall, fältet i facit, och `nyScenversion` flyttas till `hjalp.ts` | kontraktet |
| `grund/publicering/LAS-MIG.md`, `nystart/etapp-4/dorrar.md` avsnitt 2.9 | Reglerna, signaturerna och felkoderna | kontraktet |
| `grund/publicering/lagring/folj.ts` (ny) | `lasSpelMedScen` och `foljScenen` | folj |
| `grund/publicering/index.ts` | De två funktionerna och de tre typerna | folj |
| `grund/publicering/prov/folj.test.ts`, `folj-samtidigt.test.ts`, `rader/folj.ts` (nya), `dorr.test.ts`, `behorighet.test.ts` | Proven | folj |

**Lämnas:** *Lägg ut* och alla rutter (6.1-2), dealerlåset (5.1 PR 5a), texten *Bordet är bytt* på spelkortet (6.1-3), `lasAnvandning` (6.2-F3). `lasBolagsval` och formen per bord hör till innehållet.

## 2. Det ägaren kan se

Inget på skärmen. Från repots rot visar `node verktyg/prov.ts grund/publicering` löftena som egna prov, till exempel *ett pausat spel öppnas aldrig av en publicering*.

## 3. Dörrarna

```ts
// Spelversion, och publicerat i lasBolagetsSpel, får ett fält till:
/** Bolagets eget bord när scenens används i stället. Annars null, och alltid null när tableDesignId är satt. */
ownTableDesignId: string | null;

// publiceraVersion: begaran får ett frivilligt fält. Svaret är oförändrat, och spel.lage säger hur det blev.
/** Öppnar spelet om det aldrig har varit öppet eller pausat. */
oppna?: boolean;

export type SpelMedScen = { bolag: { id: string; slug: string; namn: string }; spel: Spel; sceneVersion: number;
  tableDesignId: string | null; ownTableDesignId: string | null };
/** Spelen vars nuvarande version visar scenen, i alla bolag, också utkast, pausade och ett avstängt bolags. Aldrig borttagna. */
export function lasSpelMedScen(tx: Tx, aktor: Aktor, sceneId: string): Promise<readonly SpelMedScen[]>;

/** Formen per bord-id i gemener. Bär varje spels ownTableDesignId ?? tableDesignId. Läses bara när dealern är film. */
export type Bordsformer = Readonly<Record<string, string>>;
/** bordBytt: scenens bord används, och bolagets eget är sparat. */
export type Foljt = { spel: Spel; version: number; bordBytt: boolean };
export function foljScenen(tx: Tx, aktor: Aktor, begaran: { sceneId: string; scenprov: Scenprov;
  bordsformer: Bordsformer; requestId: string }): Promise<{ foljda: readonly Foljt[]; upprepad: boolean }>;
```

### Öppna ett nytt spel

- **Villkoret är läget `draft`.** Ingen väg i koden leder tillbaka dit (läst i `lage.ts` och `gemensamt.ts`), så det betyder exakt *aldrig öppet och aldrig pausat*. Ett pausat, öppet eller borttaget spel får samma svar som utan `oppna`.
- **Scout öppnar bara i Scouts eget bolag.** Vyn Utvecklare har `spel.publicera` i alla bolag (läst i `roller.ts`), så utan den spärren hade den kunnat öppna ett annat bolags utkast. Svaret är `nekad`, före spelet läses och vad spelet än har för läge. Bolagets administratör öppnar sina egna.
- Publiceringen och öppnandet blir två rader i journalen, `game.published` och `game.opened`, och två revisioner, som i dag med `sattLage`. Samma nyckel igen öppnar aldrig något.

### Så går `foljScenen`

1. Nyckelns form. En aktör som inte är Scout får `nekad` innan något läses eller låses.
2. Bolagen med ett sådant spel läses utan lås, låses i id-ordning, och sedan prövas `spel.publicera` **för alla bolag**. Vyn Chef nekas. Rätten prövas inte bolag för bolag, för då nekas ett avstängt bolag (läst i `krav.ts`), och dess spel ska följa med.
3. Spelen läses om under låsen. Har ett bolag tillkommit blir svaret `inaktuell`, och inget är skrivet.
4. Finns begäran redan lämnas samma svar. Varje spel får en egen nyckel, räknad ur `requestId` och spelets id, eftersom `game_versions.request_id` är unik (läst). Journalens rader bär `requestId`.
5. Beviset prövas mot scenens rad. Tilldelningen prövas inte: ett spel följer med också när scenen är återkallad eller avvecklad.
6. Per spel: en kopia av den nuvarande versionen med det nya scennumret. Språk, gränser, tider och bakgrund är orörda. Läget ändras inte. Raden i journalen är `game.followed`. Ett spel som redan har numret hoppas över.

**Bordet.** Bolagets val är `ownTableDesignId ?? tableDesignId`. Är dealern film och formen en annan än scenens sparas valet i den nya kolumnen och scenens bord används. Annars används valet, och kolumnen blir tom.

**När bolaget själv publicerar** med samma scen och `tableDesignId: null` följer det sparade bordet med. Annars hade en ny gräns raderat valet. Ett bord som väljs med id, också scenens eget, eller en annan scen tömmer det.

### Felkoderna (alla finns redan)

| Kod | `foljScenen` | `lasSpelMedScen` |
|---|---|---|
| `nekad` 403 | Alla utom Scout i vyn Utvecklare | Alla utom Scout (`spel.lasa_alla`, båda vyerna) |
| `saknas` 404 | Okänd scen, eller ett id med fel form | Samma |
| `ogiltigt` 422 | Fel form, `valtBordsform` satt, en annan scen i beviset, fel slag | – |
| `scen_ej_godkand` 422 | Inte godkänd, spärrad eller okänt scennummer | – |
| `inaktuell` 409 | Nytt bolag, ett bord utan form i `bordsformer`, eller ett spel med ett högre scennummer. Ytan läser om och försöker en gång till | – |
| `nyckel_anvand` 409 | Samma nyckel med ett annat scennummer eller en annan scen | – |
| `lagring` 503 | Fel i koden | För stort svar |

`publiceraVersion` får ett nytt fall av `nekad`: Scout med `oppna` i ett annat bolag än sitt eget.

### Låsen

**Bolagen i id-ordning → (dealern) → aktörens konto**, som `grund/databas/LAS-MIG.md` och `etapp-4/dorrar.md` avsnitt 3.3 säger. `lasSpelMedScen` tar inga bolagslås men läser om aktören, och det låser kontot i en skrivande transaktion. *Lägg ut* läser därför först i en läsande transaktion, låser bolagen med `lasBolagEnsam`, och läser sedan igen.

**Dealerlåset, när det finns:** *Lägg ut* tar det ensamt efter bolagens lås och före scenversionen, alltså innan `foljScenen`. Till dess kan ett bolag som väljer scenen för första gången i samma stund bli kvar på den förra versionen.

## 4. Prov

Ur de gamla repona: 0 fall. Alla är nya eller utökade, och varje löfte ses falla en gång.

| Vad | Prov |
|---|---|
| Databasen | `webb` och `studio` lägger till en rad med det sparade bordet. `spelserver` och `lasning` läser den. Båda borden satta, ett okänt bord och en ändring efteråt nekas |
| Öppna | Ett utkast öppnas, i Scouts bolag av vyn Utvecklare och i det egna av administratören. Ett pausat (av bolaget, Scout och radering), ett öppnat och sedan pausat, och ett borttaget öppnas inte. Utan `oppna` förblir utkastet utkast. Läsaren och vyn Chef nekas |
| Andras spel | Vyn Utvecklare med `oppna` i bolag A och B: `nekad` för utkast, pausat, öppet och okänt spel, samma svar, och inget är skrivet. Vyn når fortfarande inte `sattLage` |
| Sparat bord | Ny gräns behåller det. Valt bord, scenens bord med id och byte av scen tömmer det |
| Följer | Öppet, pausat, utkast med version och ett avstängt bolags spel får en version, borttaget ingen. Varje kolumn jämförs före och efter. Återkallad och avvecklad scen följer med, och ett nytt val av den nekas fortfarande |
| Bordet byts | Docka till film i annan form, till ännu en film, och tillbaka: valet sparas, ligger kvar och kommer tillbaka. Samma form: orört. Inget val: scenens, och inget sparas |
| Fel | Ett fall per kod i tabellen, med inget skrivet. Ett fel i det sista spelet lämnar inget av de andra |
| Samma nyckel | Två gånger, också efter att bolaget har publicerat eller bytt scen däremellan: samma spel och versioner, inget nytt |
| Bolagsgränsen | Behörighetsraderna för alla sex personer. En administratör vars bolag är det enda med scenen nekas ändå. Bolag A ser bara sin egen `game.followed` |
| Två anslutningar (PostgreSQL) | Följa mot bolagets publicering av samma spel, åt båda hållen: publiceringen först ger följd med de nya valen, följden först ger bolaget `inaktuell`. Bolaget byter bort scenen först: följer inte. Två scener med samma två bolag låser sig inte. Ett bolag som tillkommer under väntan ger `inaktuell` |
| Låsordningen | Satserna i ordning: alla bolagslås, i id-ordning, före kontots |

## 5. Beroenden och granser.json

Inget nytt beroende och ingen ny rad i `granser.json`: `publish.game_versions` har redan sin ägare, `grund/publicering` läser redan `studio.scenes` och `scene_versions`, och formerna kommer som argument. `03-rattigheter.sql` och `matris.ts` ger hela tabellen, så en ny kolumn följer med (läst). Provet av de fyra rollerna visar det.

## 6. Delarna

Två delar, samtidigt.

1. **kontraktet** skriver först av allt `033`, summan, `typer.ts`, `oppnaAlla`, exporten av `lasScenprov` och `nyScenversion` i `hjalp.ts`. Sedan resten.
2. **folj** läser dem och skriver bara sina egna filer.

**Hopsättningen kör:** typer, lint, granser och form. `node verktyg/repo.ts`. `node verktyg/prov.ts` för `grund/publicering`, `grund/databas` och `ytor/webb`, en i taget. `node prov/databas/kor.ts grund/publicering grund/databas`. `npm run bygg` en gång.

## Till ledaren

- **`oppna` för Scout gäller bara Scouts eget bolag.** Planerna säger bara att rätten är `spel.publicera`, och det hade öppnat andra bolags utkast.
- **Kolumnens regel om att bara ett av borden är satt är mitt tillägg.** Den går att stryka utan att något annat ändras.
- **Spelkortet (6.1-3)** skickar bordets id när bolaget väljer, också för scenens eget. `null` betyder *inget nytt val*, och då står beskedet kvar.
- **`Spelversion` får ett obligatoriskt fält.** Spelbordets led behöver det i de prov som bygger en version för hand.
- **`033` körs i molnet innan kod som läser en spelversion eller publicerar rullas ut** (ägarens ja). Ingen sida på `main` gör det i dag (sökt), och webben kräver bara version 1 vid start, så den säger inte ifrån själv.
- Delade filer som ändras: `schemakrav.ts` (en rad) och `schema-baslinje.test.ts` (en rad).

## Ändrat efter granskningen

- `oppnaAlla`, och därmed `foljScenen`, svarar `inaktuell` när transaktionen redan har ett bolags eller ett kontos lås men inte alla som behövs. Förut togs låset efter kontots.
- Listorna sorteras i koden, i svensk namnordning med tal som tal, som `main` gör.
- `tableDesignId: null` släpper inte ett sparat bord. Det står nu i dörren. Om bolaget ska få ett eget sätt att släppa det avgör ledaren.
