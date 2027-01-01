# 6.4-1, del 1: jobbet och dörrarna till *Rörelserna görs klara*

**Slutsats:** omkring 1 250 rader med prov (skattat) i två delar som byggs samtidigt. Dealerworkern får jobbet `baka-rorelser`, lagringen får `oppenBakning`, och nästa leverans får det som rutten och skärmen behöver. Ingen databasfil, ingen ny rättighet, inget nytt beroende, inget i molnet och inget i `ytor/studio`.

## 1. Innehåll

| Fil | Gör | Del |
|---|---|---|
| `innehall/dockor/bakjobb.ts` (ny, ren), `package.json` | Jobbets uppgift och mål på ett ställe, för rutten och jobbet. **Skrivs först av allt** | A |
| `innehall/dockor/lagring.ts`, sist i filen | `oppenBakning`, `laggTillBakad`, `lasBakade`, `lasRorelselage`. Efter granskningen också ett nej i `sattDealerperson`, se avgörande 7 | A |
| `innehall/dockor/ta-emot.ts` | `skapaDockbakare` bryts ut ur `raknaRad`, så att mottagningen och jobbet har samma bakare | A |
| `innehall/rorelsescheman/lagring.ts`, sist i filen | `lasListansRorelser`: den låsta listans rörelser, var och en med sin rad i paketet | A |
| `granser.json` | En läsare till, se avsnitt 5 | A |
| `tjanster/dealerworker/jobb/baka-rorelser.ts` (ny), `index.ts` | Jobbet. Rörelserna görs av `provenUr`, som startinnehållet redan använder | B |
| `tjanster/dealerworker/jobb/sparkalla.ts` (ny), `miljo.ts` | Spåren ur mappen på den egna datorn, annars ur det privata lagret | B |
| `tjanster/dealerworker/jobb/filer.ts`, `typer.ts` | `sparaFil` tar slaget `rorelser`. Undantaget i avgörande 1 skrivs in i kommentaren | B |
| `LAS-MIG.md` i de tre mapparna, och prov | Avsnitt 4 | A, B |

**Avgöranden**

1. **En rörelse i taget:** baka, pröva avbrottet, spara filen. En rörelse som saknades får sin rad direkt, i en egen kort transaktion. De som görs om får sina rader i ett steg sist, se avgörande 3. Ett avbrott lämnar det som är klart läsbart. Det är ett nytt undantag från regeln att en jobbkod bara skriver i `las` och `spara`.
2. **Omförsöket har inget eget minne.** Det som ska göras är listans rörelser som saknas i den högsta bakningen, eller vars rad har andra mått eller en äldre kodversion än bakaren. Bakningen är förutsägbar, så samma rörelse ger samma fil och samma rad. *Gör om* är samma jobb en gång till.
3. **Ett nytt nummer bär med sig det gamla.** Pekar en låst scen på den högsta bakningen, eller finns där redan en annan rad för rörelsen, öppnas nästa nummer med kopior av alla andra rader. *Lägg ut* läser det högsta numret, och utan kopiorna hade *Gör om* för en enda rörelse lämnat alla andra som saknade. **Ändrat efter granskningen:** de som var kvar att göra om följde först inte med, och gick en av dem inte att göra var den borta för gott. Nu byts alla i ett steg sist, också vid ett avbrott, och den som inte gick behåller sin gamla rad.
4. **Målet är `dealer/<id>/version/<nr>`.** Två tryck ger ett jobb, och ett annat urval på samma version får vänta (`pagar_redan`). `laggTillBakad` tar dessutom dealerns lås ensamt, så en mottagning som bakar samtidigt skriver aldrig en dubblett.
5. **Listan är den senaste låsta listan i databasen,** samma som *Lägg ut* tar. Dealerworkern får inte lägga in rörelser, så en rad som bara finns i paketet går inte att spara.
6. **En rörelse som inte går att baka stoppar inte de andra,** till exempel när handen går under filten eller ett klipp saknas i lagret. Den räknas i sista framsteget. Går ingen av dem slutar jobbet med `underlag`, liksom när mappen, listan eller dockans tunga fil saknas.
7. **Personens ja prövas i varje transaktion,** och jobbet stannar när hon eller dealern är på väg att raderas, när dealern är tagen ur bruk och när versionen är underkänd. Filerna bär personens märke och ligger i det privata lagret, så raderingen når dem. **Tillagt efter granskningen:** en dealer utan person får ingen medan ett av dess jobb står i kön eller går (`sattDealerperson` svarar `inaktuell`), och före varje fil prövas att dealerns person fortfarande är jobbets.
8. **Mappen gäller bara på den egna datorn.** I produktionen nekas variabeln i starten, som `DEALERWORKER_FILMAPP`. Ur lagret läses en rads klipp i taget, så att minnet räcker.

**Lämnas:** rutten, journalraden, skärmen, *Gör om* och *Avbryt* (nästa leverans), variabeln i `prov/klick/startprogram` (samma), rörelseprovet och bockarna (6.3-4), de publika kopiorna (avsnitt 7).

## 2. Det ägaren kan se

Inget i webbläsaren förrän nästa leverans. Beviset är provet, som bakar riktiga filer med en påhittad docka, avbryter mitt i och kör om: `node --test tjanster/dealerworker/jobb/baka-rorelser.test.ts`

Skattad tid för en riktig docka, 16 ms per ruta: dagens 74 rörelser tar en dryg minut på den stationära datorn och tre till fyra i molnet. Hela paketet, 783 rader, tar omkring 25 minuter i molnet. Jobbets gräns är 60.

## 3. Dörrar

```ts
// @scout/innehall-dockor/bakjobb (ny, ren)
export const FLEST_VALDA = 300;                     // så många id:n ryms i jobbets uppgift
/** rorelser är tom för hela listan, annars id:n i stigande ordning utan dubbletter: samma val är alltid samma jobb. */
export type Bakjobb = { readonly dealer: string; readonly version: number; readonly rorelser: readonly string[] };
export function lasBakjobb(payload: unknown): Bakjobb | null;      // ett fält för mycket ger också null
export const bakmal: (val: Pick<Bakjobb, 'dealer' | 'version'>) => string;
export type Baksteg = 'bakar' | 'klar';             // framstegets steg. tal: klara, alla, och gickInte i 'klar'

// @scout/innehall-dockor/lagring
type Listrorelse = { readonly id: string; readonly version: number };
type Bakad = Listrorelse & { readonly filId: string; readonly rad: Bakrad };
/** Numret att skriva i: den högsta bakningen som ingen scen pekar på, annars nästa. Tar dealerns lås ensamt. */
oppenBakning(tx: Tx, val: { dealerId: string; version: number }): Promise<number>
/** Alla i ett steg. De som byts ut ger ett enda nytt nummer, med kopior av resten. */
laggTillBakad(tx: Tx, val: { dealerId: string; version: number; rorelser: readonly Bakad[] }): Promise<{ bakning: number; utfall: 'ny' | 'fanns' }>
/** Den högsta bakningen. En rad vars fil är begärd bort är inte med. */
lasBakade(db: Las, val: { dealerId: string; version: number }): Promise<{ bakning: number | null; rader: readonly Bakad[] }>
/** Läget för skärmen. null när versionen inte finns. kanGoras är false utan tung fil, för en underkänd version och en dealer ur bruk. */
lasRorelselage(db: Las, val: { dealerId: string; version: number; lista: readonly Listrorelse[] }): Promise<{
  bakning: number | null; klara: readonly string[]; saknas: readonly string[]; kanGoras: boolean;
  jobb: { id: string; gar: boolean } | null;        // det senaste på målet. Förloppet läses i GET jobb/[id], som finns
} | null>

// @scout/innehall-dockor/ta-emot (bara servern)
skapaDockbakare(fil: Uint8Array, handprofil: { namn: string; version: number }): Promise<Bakare>

// @scout/innehall-rorelsescheman/lagring
/** Den senaste låsta versionen av listan, i listans ordning. rad är null när dagens paket inte har rörelsen. */
lasListansRorelser(db: Las, schemaId: string): Promise<readonly { id: string; version: number; rad: Schemarad | null }[]>

// tjanster/dealerworker (bara inom mappen)
type Sparkalla = (rad: Schemarad, avbryt: AbortSignal) => Promise<Paketspar>;
skapaBakaRorelser(oppna?: (val: Val) => Promise<Sparkalla>): Jobbkod        // utan argument: mappen eller lagret
rorelsemapp(miljo?: NodeJS.ProcessEnv): string | null                       // DEALERWORKER_RORELSEPAKET
```

Nej ur lagringen: fel form `ogiltigt`, okänd version eller rörelse `saknas`, dealer ur bruk eller underkänd version `inaktuell`, en person som raderas nekas som i `taEmotDockversion`.

## 4. Prov

**Ur de gamla repona: 0 fall.** Själva bakningen och läsningen ur lagret har redan prov i `innehall/rigg` och `innehall/rorelser`.

| Var | Nya fall | Antal | Del |
|---|---|---:|---|
| `tjanster/dealerworker/jobb/bakningar.test.ts` (ny) | Som rollen `dealerworker`: första raden öppnar nummer 1, samma rad igen ger `fanns`. En låst scen ger nästa nummer med kopior, och den låsta bakningen är oförändrad. Ändrade rader ger ett enda nytt nummer, med resten. Två samtidigt ger en rad och ett nummer. Ur bruk, underkänd och under radering nekas. Läget: klara, saknade, fil begärd bort, jobbet, docka utan tung fil | 6 | A |
| `innehall/dockor/prov/bakjobb.test.ts` (ny) | Uppgiften och målet: fel form, dubbletter, ordning, ett fält för mycket | 1 | A |
| `innehall/rorelsescheman/prov/listans-rorelser.test.ts` (ny) | Den senaste låsta versionen, ordningen, och en rörelse som paketet inte har | 1 | A |
| `tjanster/dealerworker/jobb/baka-rorelser.test.ts` (ny) | Hela listan, och en gång till utan en ny fil eller rad. En vald behåller de andra. Avbrott mellan två rörelser, och omförsöket blir helt. Fel efter filen men före raden. Samtycket återkallat och dealern ur bruk mitt i. En rörelse går inte, de andra blir klara. Spår som saknas och docka utan tung fil ger `underlag`. En gammal rad står kvar när den nya inte går att göra, när ett klipp saknas och vid ett avbrott. Knytningen av en person medan jobbet går. Efter varje varv: inget namn och ingen sökväg i loggen | 9 | B |
| `tjanster/dealerworker/prov/miljo.test.ts` | Mappen på den egna datorn, och nej i produktionen | 1 | B |

Jobbets prov använder den riktiga listan, tre korta rader utan kort, provdockan ur `@scout/innehall-dockor/prov/docka` och påhittade spår ur `@scout/innehall-rorelser/prov/provspar`. Ägarens paket öppnas aldrig.

## 5. Beroenden och gränser

Inget nytt beroende och inget nytt syskon, så låsfilen och dealerworkerns `Dockerfile` är orörda. `granser.json`, en rad: `studio.scene_versions` får läsaren `innehall/dockor`. Kolumnerna har rollen redan rätt till. `innehall/dockor` får inte läsa `innehall/rorelsescheman`, därför är listan ett argument till `lasRorelselage`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: kontraktet och lagringen** (omkring 650 rader) | `innehall/dockor`, `innehall/rorelsescheman/lagring.ts` med prov och `LAS-MIG.md`, `granser.json`, `tjanster/dealerworker/jobb/bakningar.test.ts` | Inget. Skriver `bakjobb.ts` och alla signaturer i avsnitt 3 först av allt |
| **B: jobbet** (omkring 600 rader) | I `tjanster/dealerworker`: `jobb/baka-rorelser.ts` med prov, `jobb/sparkalla.ts`, `jobb/index.ts`, `jobb/filer.ts`, `miljo.ts`, `typer.ts`, `prov/miljo.test.ts`, `LAS-MIG.md` | A:s signaturer. Källan, miljön och filslaget går att bygga direkt |

## 7. Till ledaren

1. **Dörrarna till rutten och skärmen:** `fastId('schema', 'standard-1')` ur `@scout/innehall-scener/rader`, `lasListansRorelser`, `lasRorelselage`, `bakmal` och `lasBakjobb`, `dealerbevis` med `bygga` (personens ja) och `koa`. Förlopp och avbrott går genom `GET jobb/[id]` och `POST jobb/[id]/avbryt`, som finns.
2. **Bakningarna är privata.** *Lägg ut* kräver publika filer, och ingen plan säger vem som gör kopiorna för en egen docka. Frågan är öppen sedan 6.3-3, och utan svar stannar 6.1-F4 där.
3. **Standarddealern går inte att göra om här:** hennes version har ingen tung fil. Skärmen får `kanGoras: false`.
4. **Listan har 74 rörelser i dag.** Fler kräver att någon lägger in dem och låser en ny version av listan. Jobbet följer med av sig självt. Låser 6.2-1 en egen lista per dealer skickar rutten och jobbet in det schemats id i stället.
5. **6.3-4 bör spara sitt rörelseprov med `laggTillBakad`,** alla rörelser i ett anrop. `sparaBakning` nekar en bakning som har fått fler rörelser sedan dess.
6. **Medan *Gör om* pågår går dockan att lägga ut med de gamla rörelserna.** De byts i ett steg när jobbet är slut. Utlagda scener märker inget.
7. **Delade filer:** `granser.json`, `innehall/dockor/lagring.ts` och `package.json`, `innehall/rorelsescheman/lagring.ts`, `tjanster/dealerworker/jobb/index.ts`. Allt nytt ligger sist.
