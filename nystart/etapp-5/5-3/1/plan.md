# 5.3 PR 1: chefens och bolagets första riktiga sidor

**Slutsats:** chefen ser de riktiga bolagen, och varje bolag ser sina spel och sin lobbyadress. Ingen kan ändra något än, så leveransen har ingen ny rutt. Tre delar, omkring 1 390 rader med prov (skattat). `grund/`, `granser.json` och paketfilerna ändras inte.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs.

| Fil | Vad | Del |
|---|---|---|
| `sidor.ts` | `/chef/bolag` förlorar `kommer`. Ny rad sist bland chefens: `/chef/bolag/[bolag]`, vyn `chef`, rätten `bolag.lasa` | karna |
| `delar/med-bolag.ts` | Enda vägen in under `[bolag]`: `bolagBakom` först, sedan arbetet med bolaget och läsbeviset | karna |
| `delar/las.ts` | En källa i en egen läsande transaktion. Ett fel ger `null`, och loggen får bara koden | karna |
| `delar/veckan.ts`, `spellage.ts`, `lobbylank.ts` | Senaste sju dygnen och summan per valuta, spelets läge som ett ord, och hela lobbyadressen. Ren kod | karna |
| `delar/skicka.ts`, `delar/felmening.ts` | Tar emot de nya felkoderna, och väljer meningen | karna |
| `texter/fel/{bolag,publicering,spelarkonto}.ts` | En mening per kod i `BolagsFelKod`, `FelKod` och `SpelarkontoKod`. En kod utan mening är ett typfel | karna |
| `delar/lobbyrad.tsx`, `kopiera.tsx` | Lobbyadressen som länk, med *Kopiera*. Går det inte att kopiera sägs det | bolaget |
| `app/spelbolag/[bolag]/page.tsx`, `spelen.ts` | Sidan *Era spel*, och dess två läsningar | bolaget |
| `app/spelbolag/bolagsskal.tsx`, `bolagsspel.tsx` | Skalet med bolagets namn, menyn och *Byt bolag*. Ett kort per spel | bolaget |
| `texter/spelbolag/start.ts` | Orden. *Spelen öppnar snart* stryks | bolaget |
| `app/chef/bolag/page.tsx`, `bolagslista.ts` | Listan: namn, läge, öppna spel, resultat 7 dagar. Raderna räknas i `.ts` | chefen |
| `app/chef/bolag/[bolag]/page.tsx`, `../bolaget.ts` | Bolagets sida hos chefen, och dess läsningar | chefen |
| `app/chef/bolag/[bolag]/{spel,resultat,scener}.tsx` | Tre sektioner, en fil var, så att PR 2, 4 och 6 inte krockar. Alla visar riktiga uppgifter | chefen |
| `app/chef/error.tsx`, `app/chef/bolag/not-found.tsx`, `texter/chef/bolag.ts` | *Inget har ändrats* med *Försök igen*, *Bolaget finns inte*, och orden | chefen |

**Så fungerar det**

| Läge | Skärmen |
|---|---|
| Ett annat bolag, ett okänt, ett avstängt, eller ett medlemskap som inte gäller | *Du har inte tillgång*, 403, exakt samma svar. Inget om bolaget |
| Ett Scoutkonto i bolagets yta | Till inloggningen. `medBolag` nekar det en gång till |
| Chefen öppnar ett okänt eller borttaget bolag | *Bolaget finns inte*, 404. Ett avstängt visas, märkt *Avstängt* |
| Bolaget har inga spel | *Inga spel än*, med en mening om vad som kommer hit |
| Rundorna eller resultatet går inte att läsa | *Kunde inte läsas* i just den rutan, aldrig 0. Resten står kvar |
| Inga rundor på sju dygn | 0, eftersom läsningen lyckades |
| Två valutor | En rad var, aldrig en summa |

- **Först det sidan kräver, sedan resten.** Namn och spel läses i `skyddadSida`s egen transaktion. Pengarna läses efteråt, när den är stängd, genom `lasKalla`. Annars håller sidan två anslutningar, och ett databasfel fäller allt.
- **Pengar kräver läsbeviset.** Bolaget får det av `medBolag('rapport.lasa', …)`, chefen av `kravBehorighet` med `rapport.lasa_alla` för listan och `rapport.lasa` för ett bolag.
- Bolagets kort visar ritad bild, namn, läge, gräns, språk, rundor 7 dagar och *Senast publicerat*. Ett öppet spel leder till sitt kort i lobbyn. Ett pausat är ingen länk.
- Där pengar visas står *Allt spel är med demokrediter*. Inga id:n eller versioner visas.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Nytt bolag, team, lägga till och ta bort scener. Första rutten med `medBolag` | PR 2 |
| *Nytt spel*, *Ändra*, pausa och öppna | PR 3a och 3b |
| Scenens stillbild och märkena *3D*, *Film* och *Demo*. De kräver ett beroende som webben inte har, se avsnitt 5 | PR 2 eller 3a |
| Chefens översikt med riktiga tal, rapporten, 30 dagar och valutaväxeln. `/chef` behåller strecken, och `/visning/chef` står kvar | PR 4 |

**Går det mot 1 500 rader** flyttas `resultat.tsx` till PR 4 och `texter/fel/spelarkonto.ts` till PR 5.

## 2. Det ägaren ser

`npm ci`, sedan `node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut, oftast `http://localhost:4440`.

1. Logga in med `scout-prov`, välj *Chef* och sedan *Bolag*: Scout, Provbolaget, Bolag A och B, och Bolag C som är avstängt. Tryck på Provbolaget: två öppna spel, veckans tal och en scen.
2. Logga ut. Logga in med `bolag-prov@provbolaget.test` och välj Provbolaget: *Kvällsbordet* och *Nattbordet*, och lobbyadressen med *Kopiera*. Öppna den i ett privat fönster: samma två spel.
3. Skriv `/spelbolag/bolag-a` i adressen: *Du har inte tillgång*. `/spelbolag/finns-inte` ser likadan ut.

## 3. Dörrar

```ts
// delar/med-bolag.ts
export type Bolagslage = { tx: Tx; aktor: BolagsAktor; bolag: Bolag; bevis: Lasbevis };
type Med = { delar: Readonly<Record<string, string>> };          // finns både i en sida och i en rutt
export function medBolag<T>(ratt: Ratt, gor: (p: Bolagslage) => Promise<T>): (tx: Tx, aktor: BolagsAktor, p: Med) => Promise<T>;
// En sida: medBolag(…) är skyddadSidas tredje argument. En rutt: ({ tx, aktor, delar }) => medBolag(…)(tx, aktor, { delar })

// delar/las.ts. namn är källans ord i loggen
export function lasKalla<T extends {}>(namn: string, las: (tx: Tx) => Promise<T>, hamtaPool?: () => Promise<Databaspool>): Promise<T | null>;

// delar/veckan.ts, spellage.ts, lobbylank.ts, felmening.ts
export function veckan(nu: Date): Period;                        // sju dygn bakåt från nu
export function perValuta(rader: readonly Ekonomirad[]): readonly Ekonomirad[];
export type Bolagetsspel = Awaited<ReturnType<typeof lasBolagetsSpel>>[number];   // i spellage.ts, för båda ytorna
export type Lagesord = 'oppet' | 'pausat' | 'pausat_av_scout' | 'pausat_radering' | 'inte_oppnat';
export function spellage(spel: Pick<Spel, 'lage' | 'pausadAv'>): Lagesord;
export function lobbylank(bolag: Pick<Bolag, 'slug' | 'hus'>, bas?: string): string | null;   // Scout: /lobby. null när adressen inte går att använda
export function felmening(egna: Readonly<Record<string, string>>): (nej: { kod: string; vanta?: number }) => string; // annars kontots mening

// delar/skicka.ts
export type Felkod = KontoFelKod | BolagsFelKod | PubliceringsFelKod | SpelarkontoKod | 'okant';  // Utfall bär den

// app/spelbolag/[bolag]/spelen.ts. Sidan skriver själv medBolag('spel.lasa', lasSpelsidan)
export type Spelsidan = { bolag: Bolag; harFlera: boolean; spelen: readonly Bolagetsspel[] };
export function lasSpelsidan(p: Bolagslage): Promise<Spelsidan>;
export function lasRundor(nu: Date): (p: Bolagslage) => Promise<ReadonlyMap<string, number>>;   // spelets id till rundor

// app/chef/bolag/bolaget.ts och bolagslista.ts
export function lasBolaget(tx: Tx, aktor: ScoutAktor, slug: string): Promise<{ bolag: Bolag; spelen: readonly Bolagetsspel[] } | null>;
export function lasVeckan(tx: Tx, aktor: ScoutAktor, bolagId: string, nu: Date): Promise<readonly Ekonomirad[]>;
export function lasBolagslistan(tx: Tx, aktor: ScoutAktor): Promise<readonly { bolag: Bolag; oppna: number }[]>;
export function lasResultaten(tx: Tx, aktor: ScoutAktor, nu: Date): Promise<ReadonlyMap<string, readonly Ekonomirad[]>>;

// Delade komponenter
export function Lobbyrad(p: { adress: string | null }): ReactElement;    // delar/lobbyrad.tsx
export function Bolagsskal(p: { bolag: Bolag; harFlera: boolean; vag: Skyddadvag; children: ReactNode }): ReactElement;
```

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `prov/klick/startat/sidan/bolagsgrans.test.ts` | `partner-view-access`, 7 av 10 | 6 | **Mot databasen, som rollen `webb`,** med fixturens konton och riktiga inloggningar. Se nedan |
| `prov/spelbolag-atkomst.test.ts` | `workspace-surface-pages`, 3 av 19 (rad 120, 128, 150) | 4 | Varje `page.tsx` och `route.ts` under `[bolag]` anropar `medBolag`. Bara `delar/med-bolag.ts` hämtar `bolagBakom`. `app/chef` och `app/spelbolag` läser inte varandra, och `delar` ingen av dem. Båda rollerna har rätten till varje menyval |
| `app/chef/bolag/prov/bolagslista.test.ts` | `admin-companies`, 2 av 9 (rad 21, 28) | 4 | Läget ur databasen, bara öppna spel räknas, oläst resultat är inte 0, två valutor ger två rader |
| `delar/prov/{las,veckan,spellage}.test.ts` | nytt | 7 | `null` vid fel och ingen text i loggen, period och summa i hela ören, varje läge har ett ord, trasig lobbyadress ger `null` |
| `prov/feltext-ytorna.test.ts`, `delar/prov/skicka.test.ts` | nytt | 3 | Varje ny kod har en egen mening och går igenom `skicka`. En okänd ger den allmänna |
| `delar/prov/meny.test.ts` | `admin-pages`, 1 av 11 (rad 72) | +1 | *Bolag* är öppet, och undersidan märker *Bolag* i menyn |
| `prov/klick/startat/sidan/start.test.ts`, med koden i `bolagen.ts` bredvid | `admin-companies`, 2 av 9 (rad 79, 104) | 2 | I Chrome: stegen i avsnitt 2, 404 för chefen, *Kopiera*, inga knappar som ändrar, 390 och 1280 punkter, synligt fokus och tvingade färger |

**`bolagsgrans.test.ts`** startar bara databasen, inte webben, och kör `medBolag` med sidornas egna läsningar genom `provaSida`:

1. Bolag A:s administratör och läsare får A:s spel och rundor, aldrig B:s eller ett borttaget spel.
2. A mot B, ett okänt bolag, ett avstängt bolag och ett avstängt medlemskap ger samma svar, och svaret bär varken namn, id eller spel.
3. Ett Scoutkonto, en spelare och en utloggad når aldrig arbetet i `medBolag`.
4. En läsare med en rätt som bara administratören har får nej, och arbetet körs inte.
5. Läsbeviset från en annan rätt eller en stängd transaktion ger inga pengar.
6. `webb` förlorar läsrätten på `play.settlements`: rundorna och resultaten blir `null`, och spelen och bolagen står kvar.

Fall 2, 4 och 6 ska ses falla en gång. Matrisen i `start.test.ts` prövar de nya sidorna mot sju konton av sig själv, ur `sidor.ts`. Strykningarna i de gamla filerna: nycklar, inloggning med två kakor och ritning som inte finns mer. Rad 167 i `partner-login` tog 5.0 PR 3a. Rad 110 i `admin-companies` hör till PR 6.

## 5. Beroenden och gränser

Inga nya. `granser.json` ändras inte, för ytorna får redan läsa `grund`. `prov/klick` får aldrig `@scout/prov-databas`: då flyttas alla dess prov. Därför ligger databasprovet där och startar databasen som en egen process.

**Till ledaren**

- **Beroendet `@scout/innehall-scener` i `ytor/webb`** behövs före PR 2, för `lasAllaScener` och `lasScenval`, och `@scout/grund-filer` för `publikAdress`. Det är en egen PR. Till dess har korten lobbyns ritade bild, som inte visar någon person.
- Ingen dörr saknas i `grund/`.
- **Avvikelser från förplanen:** de tre sektionerna på bolagets sida är inte tomma, utan visar det som redan går att läsa. Menyn filtreras inte efter roll, eftersom båda rollerna har alla tre rätterna; ett prov faller om det ändras.
- **Delade filer:** `sidor.ts`, `delar/skicka.ts`, `delar/prov/meny.test.ts`, `prov/klick/startat/sidan/start.test.ts` och båda `LAS-MIG.md`. Varje ändrad rad skrivs i kvittot.
- Startprogrammet har ingen flagga för port. Det tar den första lediga av 4440 till 4444, också för skärmbilderna.
- En ny provfil i `startat/sidan` flyttar filerna mellan de två klickjobben. `start.test.ts` ligger kvar tillsammans med samma två filer. Jobbens tid läses i CI.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `karna` | Skyddet, läsningen, felkoderna, sidlistan, de rena proven och databasprovet. **Skriver först av allt** `sidor.ts`, `med-bolag.ts`, `las.ts` och signaturerna i `delar/` | 590 |
| `bolaget` | Bolagets sida, lobbyraden och klickprovet | 420 |
| `chefen` | Listan över bolag, bolagets sida och chefens två felsidor | 380 |

De andra två läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills `chefen` har skrivit sina sidor, och databasprovet tills båda har skrivit sina läsningar. Bygget, klickproven och skärmbilderna körs en gång, i hopsättningen: två byggen i samma mapp förstör för varandra.
