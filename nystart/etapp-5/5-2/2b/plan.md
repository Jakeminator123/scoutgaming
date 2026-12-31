# 5.2 PR 2b: demospelet

**Slutsats:** ett kommando, `node prov/klick/demo.ts`, som lägger ut ett riktigt spelbord hos Scout och ett hos Provbolaget och skapar en provspelare. Allt går genom de vanliga dörrarna som rollen `webb`. Två delar, omkring 800 rader med prov (skattat; förplanen sade 500). `granser.json` och `grund/` ändras inte.

**B8 stämmer.** Databasfil `040` ger bord 1 när ett spel går från ingen version till en, och spelservern kan öppna det: `node --test grund/spelbord/prov/bord.test.ts`, 5 av 5 gröna 31 december. Bara ett spel som lades ut före `040` saknar bord. Molnets databas är tom, så något sådant finns inte. Kommandot kräver `040` och stannar om ett spel ändå saknar bord.

**Skillnaden mot `--med-spel`:** det kommandot fyller lobbyn med fixturen och påhittade bevis, bara på den egna datorn. Här kommer talen ur `provaRegler` och scenen ur `provaScen`.

## 1. Innehåll

| Fil i `prov/klick/` | Vad | Del |
|---|---|---|
| `demo/utlaggning.ts` | `laggUtDemot`: kontona, bolaget, scenen, de två spelen och provspelaren | karna |
| `demo/startinnehall.ts` | Kör dealerworkerns kommando `startinnehall.ts` som egen process mot den egna datorns databas | karna |
| `demo.test.ts` | Hela vägen mot en egen databas, utan webb och Chrome | karna |
| `package.json`, `package-lock.json` | Fyra paket ur repot | karna |
| `demo.ts` | Kommandot: startar allt, frågar, lägger ut, skriver ut adresserna och stänger | kommando |
| `demo/val.ts` | Flaggorna och målet. Ren | kommando |
| `demo/inskrivning.ts` | Frågar i terminalen. Lösenord syns inte | kommando |
| `demo/val.test.ts`, `demo/inskrivning.test.ts` | Deras prov | kommando |
| `LAS-MIG.md` | Ett nytt avsnitt sist: *Demospelet* | kommando |

**Stegen, i ordning.** Varje steg är en egen skyddad rutt inne i processen, och den första som nekas stannar kommandot.

| # | Steg | Dörr | När det redan finns |
|---:|---|---|---|
| 1 | Scouts konto loggar in. Startscenen prövas **innan något skrivs** | `loggaIn`, `lasScenunderlag`, `provaScen` | – |
| 2 | Provbolaget | `hittaBolag`, `skapaBolag` | Orört. Avstängt eller borttaget: stopp |
| 3 | Bolagets konto, administratör **bara i Provbolaget** | `hittaKonto`, `lasTeam`, `bjudIn`, `valjLosenord` | Loggar in med lösenordet som skrivs in |
| 4 | Startscenen till Scout och Provbolaget | `lasTilldelade`, `tilldelaScen` | Orört, också när den är återkallad |
| 5 | *Demobordet* hos Scout av Scouts konto i vyn Utvecklare, *Provbordet* hos Provbolaget av bolagets konto. Svenska, nivån *Mellan* (`prive`) | `skapaSpel`, `provaRegler`, `publiceraVersion` med `oppna: true` | Samma nyckel ger samma spel och samma version. Pausat, omdöpt eller borttaget: orört, med en rad om det |
| 6 | Bordet finns | `lasBordForSpel` | – |
| 7 | Provspelaren `provspelare`, hos Scout, så att kontot går hos båda | `hittaKonto`, `registreraSpelare` med `skapaSpelare` | Loggar in med lösenordet. Fel lösenord: stopp |

- **Nycklarna är fasta.** De räknas ur en text och innehållet (`innehallshash`), aldrig slumpade. Byts scenen, talen eller tiderna får spelet en ny version, en gång. Skapa och publicera går i samma transaktion.
- **Pengar:** startkrediten ges av databasens funktion bakom `skapaSpelare`. Kommandot nämner inget belopp och kör den aldrig två gånger.
- **Lösenord:** ett nytt skrivs in två gånger och prövas mot reglerna innan något skrivs. Går det inte att skriva in dem säger kommandot nej före allt annat. Fel visar bara koder, aldrig databasens text, adressen eller det som skrevs in.
- **Två avsteg från förplanen:** `oppna: true` i stället för `sattLage`, så att en ny körning aldrig öppnar ett pausat spel. Scouts spel läggs ut av Scouts konto, så att bolagets konto inte behöver någon rätt hos Scout.

**Lämnas medvetet:** scener med docka och film (5.1 PR 5a, sedan körs kommandot igen), bordssidan bakom *Spela* (PR 3), startinnehållet i molnet (se avsnitt 5) och klickprov i Chrome (lobbyn har redan sina).

## 2. Det ägaren ser

`npm ci`, sedan `node prov/klick/demo.ts` i ett vanligt terminalfönster. Kommandot bygger, frågar efter ett lösenord till provspelaren (två gånger) och skriver ut adresserna.

1. Öppna `/lobby`: *Scout* och *Provbolaget*. Välj ett, och dess bord visas med 5 till 2 000 kr och svenska.
2. Öppna `/provbolaget`: bara Provbordet.
3. Logga in som `provspelare`: huvudet visar namnet och 1 000 kr.

*Spela* på kortet är avstängd och märkt *Kommer* tills PR 3. Skärmbilder tas i 1366 och 390 punkter av hopsättningen, på portarna 4740 till 4742.

Flaggor: `--utan-bygge` och `--port <nr>`, som i `start.ts`. Mot en databas som redan finns: `--vard` och `--databas`, med adressen i `SCOUT_WEBB_ADRESS`.

## 3. Dörrar

Inga nya i `exports`. Delarna bygger mot det här:

```ts
// demo/utlaggning.ts
/** dolt: svaret syns inte när det skrivs. */
export type Fraga = (text: string, val?: { dolt?: boolean }) => Promise<string>;
/** Utan losenord frågar utläggningen efter det. */
export type Demokonto = { namn: string; losenord?: string };
/** orort: bolaget har döpt om eller tagit bort spelet, och då är id:na null. */
export type Demospel = { bolag: string; namn: string; lage: 'nytt' | 'fanns' | 'orort'; gameId: string | null; bordId: string | null };
export type Demo = { spel: readonly Demospel[]; spelare: string };
/** Ett stopp med en mening som går att visa. Bär aldrig ett lösenord, en adress eller databasens text. */
export class Demostopp extends Error {}
export const DEMOSPELARE = 'provspelare';
export function laggUtDemot(u: {
  pool: Databaspool;                 // rollen webb. Den som ropar har prövat målet och databasfilerna (kravSchema med 40)
  scout: Demokonto; bolagets: Demokonto;
  fraga: Fraga; rad(text: string): void;
}): Promise<Demo>;

// demo/startinnehall.ts
/** Nekar en annan värd än den egna datorn. kontoId är Scouts konto. */
export function laggInStartinnehallet(u: { databas: Pick<Adresser, 'studio' | 'ca'>; kontoId: string }): Promise<void>;

// demo/val.ts
export type Demoval = { mal: 'egen'; bygg: boolean; port?: number } | { mal: 'databas'; adress: string };
export function lasDemoval(argument: readonly string[], miljo: NodeJS.ProcessEnv): Demoval;   // kastar Demostopp

// demo/inskrivning.ts
type In = NodeJS.ReadableStream & { isTTY?: boolean }; type Ut = NodeJS.WritableStream & { isTTY?: boolean };
/** null när ingen kan skriva in något. */
export function oppnaInskrivning(inn: In, ut: Ut): { fraga: Fraga; stang(): void } | null;
```

`demo.ts` läser `startaAllt` och `besked` ur `start.ts`, `medPool` och `PROVBOLAG` ur `konton.ts`, och `utlaggning.ts` läser `provapp` och `loggaInMed` ur `spelen.ts`. Inget av det ändras.

## 4. Prov

Inget fall flyttas: de gamla repona har inget sådant kommando. Alla är nya.

| Prov | Fall | Prövar |
|---|---:|---|
| `demo.test.ts` | 7 | Utan startscenen: stopp, och inget är skrivet. Från bara ett Scoutkonto: båda bolagen i `lasBolagslista`, ett spel var i `lasBolagslobby` med 500 till 200 000 ören och svenska, ett bord i `lasBordForSpel`, och `regler()` godtar versionen. En körning till: samma id:n och lika många konton, medlemskap, tilldelningar, spel, versioner, journalrader och rader i saldoboken. Provspelaren hör till Scout och har en enda startkredit. Bolagets konto är inte medlem hos Scout. Ett pausat och ett omdöpt spel lämnas orörda. Fel lösenord: stopp, inget ändrat, och varken det eller adressen står i utskriften |
| `demo/val.test.ts` | 4 | Okänd flagga och lösenord som argument nekas utan att upprepas. Port. Fel värd, databas eller roll nekas utan att adressen syns. `--vard` utan `--databas` |
| `demo/inskrivning.test.ts` | 4 | `null` utan terminal. Det dolda skrivs aldrig ut. Ctrl+C avbryter. Kommandot som egen process utan terminal: slutkod 1 och ingen databas startad |

`demo.test.ts` startar databasen med `startaDatabas()` och körs av jobbet `kod`, som inte behöver ändras. Det tar omkring tio sekunder till (skattat).

## 5. Beroenden och gränser

- Inget nytt yttre beroende. `prov/klick` får `@scout/grund-planbok`, `@scout/grund-spelbord`, `@scout/innehall-scener` och `@scout/spel-blackjack` som utvecklingsberoenden, och låsfilen samma fyra rader. Aldrig `@scout/prov-databas`: då flyttas proven.
- `granser.json` ändras inte: `prov/` ligger utanför lagren.
- `start.ts`, `startprogram/` och `startat/` ändras inte. `package.json`, låsfilen och `LAS-MIG.md` är delade med ledet som bygger startprogrammet.

**Till ledaren**

1. **Molnet saknar startscenen.** `tjanster/dealerworker/jobb/startinnehall.ts` nekar varje annan värd än den egna datorn, och bara den kan lägga in scenen. Tills det är löst stannar demokommandot där i steg 1 och skriver inget. Förslag: en liten egen PR i led 5.1 som i molnet bara lägger in det utan filer, alltså borden, skon, slasken, de enfärgade bakgrunderna och startscenen. Den behöver inte `@vercel/blob`.
2. **Ordningen i molnet**, efter ägarens ja: databasfilerna, Scouts första konto, startinnehållet, sedan `node prov/klick/demo.ts --vard <värd> --databas <namn>` med `SCOUT_WEBB_ADRESS`. Det frågar efter Scoutkontots namn och lösenord, och två nya lösenord: bolagets konto (minst 8 tecken) och provspelaren (minst 12). Det kräver ett fönster där ägaren själv kan skriva.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `karna` | **Först av allt** paketfilerna och typerna i avsnitt 3, sedan utläggningen, startinnehållet och provet av hela vägen | 480 |
| `kommando` | Kommandot, valen, inskrivningen, deras prov och `LAS-MIG.md` | 320 |

`kommando` bygger mot signaturerna i avsnitt 3 och väntar inte på koden bakom dem. Hopsättningen kör kommandot en gång på riktigt och tar skärmbilderna.
