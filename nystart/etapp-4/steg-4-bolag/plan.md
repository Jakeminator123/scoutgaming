# Etapp 4, steg 4: bolag (andra PR:en)

Planen gäller före `plan-4.md` för det som byggs här. Dörrarna följer `dorrar.md` avsnitt 2.7 och skelettet på `main` (`c2640d41b`). Gamla sökvägar gäller facit `09a3002b`.

**Kort**

- Körningen skriver koden i `grund/bolag`: bolagslåset, bolag, medlemmar, journal, behörighet, team och aktivering. Ingenting i `grund/konton` ändras av delarna.
- Först förberedelsen (del 0), sedan två delar samtidigt: **D** bolagets grund och **E** bolagets flöden.
- 65 gamla fall tas in: D 22, E 43. Därtill de nya proven i avsnitt 4.
- Inga nya npm-paket, inget schemanummer, ingen ändring i `granser.json`, rollfilen, `matris.ts` eller `verktyg/`. Kontrollerat rad för rad mot skelettet, baslinjen och `03-rattigheter.sql`.
- **Före del E lägger ledaren in ett tillägg i `grund/konton`:** `konton-tillagg.diff.txt` i den här mappen. Det ger funktionen `fornyaInbjudan` och rättar rollen `chief`. Det är prövat i en kopia: typkontrollen är grön, alla 210 fall i `grund/konton` är gröna, och det nya provet av låset faller när låset tas bort.
- `krav.ts`, `behorighet.ts` och `borttagning.ts` granskas rad för rad.

**Rättat mot koden och de senare planerna**

| Förplanen sa | Så är det |
|---|---|
| `lasJournal` ligger i `journal.ts` | `lasJournal` behöver `krav.ts`, som behöver `bolag.ts`, som behöver `skrivJournal`. Det är en cirkel och `import/no-cycle` är på. `lasJournal` får en egen fil, `journallasning.ts` |
| En öppen inbjudan får en ny länk | Ingen dörr i konton ger det. `skapaInbjudet` gör alltid ett nytt konto, och `skickaOm` gäller bara Scout. Tillägget `fornyaInbjudan` behövs |
| Bolagets administratör har `team.roll` | Med två roller finns inget rollbyte som administratören får göra: läsaren får inte höjas och en annan administratör inte röras. Rätten stannar hos Scout, enligt regeln att en roll aldrig har en rätt den inte kan använda |
| Bolagets administratör får allt i sitt bolag | Inte `spel.tabort`: `plan-5-3.md` avsnitt 1 säger att bolaget inte tar bort spel, och så är facit |
| – | Scouts eget bolag får ha medlemmar. `plan-5-3.md` (avgörande 16) lägger ut Scouts spel genom ett bolagskonto som är medlem där |
| `partner-session` har 24 fall och `partner-team-postgres` 10 kontroller | 26 `test()` (24 vanliga och två i slingor) respektive 11 kontroller. Det ändrar inte vad som tas in |
| `chief` saknar också `konto.tabort` | Nej, den rätten går att använda, och två prov av den sista administratören bygger på det. Bara `konto.bjud_in` och `konto.roll` blir förbehållna `admin` |

## 1. Vad steget levererar

`grund/bolag/` (`@scout/grund-bolag`)

| Fil | Innehåll | Del |
|---|---|---|
| `package.json` | Två utvecklingsberoenden till. Dörrarna är oförändrade | 0 |
| `LAS-MIG.md` | Skrivs om: reglerna, låsordningen och importordningen. Raderna om att koden kommer senare tas bort | 0 |
| `index.ts` | `lasJournal` hämtas ur `journallasning.ts`. Annars oförändrad | 0 |
| `typer.ts` | De inre typerna `Medlemsrad` och `Vem` läggs till | 0 |
| `fel.ts` | Oförändrad | – |
| `prov/hjalp.ts` | Det som provfilerna delar, se avsnitt 7 | 0 |
| `prov/dorr.test.ts` | De exakta namnen i de fyra dörrarna | 0 |
| `slug.ts` | Dörren `./slug`. Ren kod: adressens form, upptagna namn, valet av bolag ur adressen | D |
| `behorighet.ts` | Dörren `./behorighet`. Ren kod: bolagsrollernas rätter, vyernas rätt, vem som får ändra vem | D |
| `bolag.ts` | Bolagslåset, skapa, läsa, ändra och byta läge på bolag | D |
| `medlemmar.ts` | Medlemsraderna med revision, skyddet av den sista administratören, `minaBolag` | D |
| `journal.ts` | Den slutna listan över handlingar och `skrivJournal` | D |
| `journallasning.ts` | `lasJournal` | D |
| `borttagning.ts` | Dörren `./borttagning`: `taBortBolag`. Och listan över det som alltid behålls | D |
| `krav.ts` | `kravBehorighet` och `bolagBakom` | E |
| `team.ts` | Lista, bjud in, byt roll, stäng av, släpp in | E |
| `aktivering.ts` | Välj lösenord med länk och aktivera medlemskapen, i en transaktion | E |
| `prov/{slug,behorighet,bolag,medlemmar,journal}.test.ts` | Se avsnitt 4 | D |
| `prov/{krav,matris,team,aktivering,samtidigt,journalfel}.test.ts` | Se avsnitt 4 | E |

Övrigt

| Fil | Innehåll | Del |
|---|---|---|
| `package-lock.json` | De två utvecklingsberoendena, skrivna av `npm install` | 0 |
| `nystart/etapp-4/steg-4-bolag/konton-tillagg.diff.txt` | Tillägget till `grund/konton`, färdigt | Ledaren |

## 2. Flyttlistan rad för rad

73 rader i steget. De 51 rader som bara rör `grund/konton` är klara och står i `../steg-4-konton/plan.md` avsnitt 2. Här står de 22 rader som bolag tar: 12 kodfiler och 10 provfiler. En fil som delas har en rad per bit, så att varje rad har exakt en del.

### Kod

| Gammal fil | Ny fil | Sätt | Del | Facit, och bitar till andra steg |
|---|---|---|---|---|
| `apps/admin/lib/deletion-contract.mjs` | `borttagning.ts` | flytta | D | Journal, plånboksjournal och publiceringar behålls alltid |
| `apps/admin/lib/operator-accounts.mjs`, kontots SQL | – | klar | – | `konton/lank.ts` (`skapaInbjudet`) |
| samma, resten | `team.ts` | bind om | E | E-post normaliseras och maskas i journalen. Fem inbjudningar per person och timme, som lämnas tillbaka vid fel. E-post som en annan kontotyp äger nekas. Kontonamnet på skärmen är aldrig en e-post |
| `apps/admin/lib/operator-admin-api.mjs`, bolagen | `bolag.ts` | bind om | D | Namnets och adressens form. Upptagen adress 409, fel form 422, inget skrivs |
| samma, medlemmarna | `team.ts` | bind om | E | Scout sätter roller och utser administratörer. Mejl efter commit. Egna roller stryks |
| `apps/admin/lib/operator-audit-context.mjs` | `journal.ts` | bind om | D | Aktören kommer ur sessionen, aldrig ur anropet. Id:t är kontots uuid. Ett begärans-id per anrop |
| `apps/admin/lib/partner-session.mjs`, medlemskapet | `krav.ts` | skriv om | E | Medlemskap, roll och bolagets läge läses om vid varje anrop. Rad 773 och framåt är rutter: etapp 5 |
| samma, aktiveringen | `aktivering.ts` | skriv om | E | Länken väljer lösenord och aktiverar kontots öppna inbjudningar |
| `apps/admin/lib/partner-team-api.mjs`, journalens läsning | `journallasning.ts` | bind om | D | Sidor om 1 till 100 rader. Ett sidmärke från ett annat bolag visar aldrig dess rader |
| samma, resten | `team.ts` | bind om | E | Rätten prövas igen under bolagets lås. 409 skiljer på gammal revision, sista administratören och redan medlem |
| `apps/admin/lib/partner-workspace-access.mjs`, prövningen | `krav.ts` | bind om | E | Scout är en egen klass, aldrig en låtsad medlem |
| samma, reglerna | `behorighet.ts` | bind om | D | Ingen ändrar sin egen roll |
| `packages/navigation/operator-entry.mjs` | `slug.ts` | flytta | D | Fler än ett bolag, eller ett ogiltigt namn, ger aldrig ett förval. HTML-sidan för 404 är sidkod: etapp 5 |
| `packages/navigation/operator-slug.mjs` | `slug.ts` | flytta | D | Formen och längden 63. Listan över upptagna namn är redan skriven för de nya adresserna och täcker varje första led i sidlistan i `plan-5-0.md` |
| `packages/operators/server/operator-audit-actions.mjs` | `journal.ts` | skriv om | D | Listan finns. En okänd handling kastar |
| `packages/operators/server/operator-store.mjs`, rad 225–500 och journalen | `bolag.ts`, `medlemmar.ts`, `journal.ts` | skriv om | D | Lås, läs, skriv och journal på en anslutning. Den sista administratören. Rad 578–626 och 659–754 är steg 5: publiceringen äger spelen |
| `packages/studio-access/server/partner-access-policy.mjs` | `behorighet.ts` | bind om | D | Okänd rätt nekas alltid. Vykartan går att läsa utan databas. Egna roller blir två fasta |

**Bolagets rad i `apps/admin/lib/permanent-deletion-api.mjs`** räknas på steg 5 i flyttlistan. Del D skriver bara `taBortBolag`, som sätter bolaget till `removed`. Förkontrollen, kvittot och bolagets spel är `taBortBolagMedSpel` i steg 5, eftersom bolag inte får läsa publiceringen.

### Provfiler

Raderna per fall står i avsnitt 4.

| Gammal fil | Ny plats i `grund/bolag/prov` | Sätt | Del |
|---|---|---|---|
| `apps/admin/test/access/partner-permission-matrix.test.mjs` | `matris` | bind om | E |
| `apps/admin/test/access/partner-session.test.mjs`, rad 221 och 262 | `krav` | bind om | E |
| `apps/admin/test/access/partner-set-password.test.mjs`, rad 163 | `aktivering` | bind om | E |
| `apps/admin/test/navigation/workspace-surfaces.test.mjs`, rad 25 | `behorighet` | bind om | D |
| `apps/admin/test/operators/operator-admin-api.test.mjs`, rollerna och bolagen | `behorighet`, `bolag` | bind om | D |
| samma, medlemmarna | `team` | bind om | E |
| `apps/admin/test/operators/operator-audit.test.mjs`, raden och sidorna | `journal`, `bolag` | bind om | D |
| samma, journalfelet | `journalfel` | bind om | E |
| `apps/admin/test/operators/partner-admin-workspace.test.mjs`, journalen | `journal` | bind om | D |
| samma, resten | `krav`, `team` | bind om | E |
| `apps/admin/test/operators/partner-team-api.test.mjs`, journalen | `journal` | bind om | D |
| samma, resten | `team`, `journalfel` | bind om | E |
| `test/access/partner-access-policy.mjs`, reglerna | `behorighet`, `medlemmar` | flytta | D |
| samma, bolagsgränsen | `krav` | bind om | E |
| `test/operators/partner-team-postgres.mjs`, journalens sidor | `journal` | bind om | D |
| samma, resten | `samtidigt`, `krav`, `aktivering`, `journalfel` | bind om | E |

Raderna 131, 143, 154, 174, 195, 199, 221, 235 och 255 ur de delade filerna ligger redan i `grund/konton/prov`.

## 3. Dörrarna

### 3.1 Det som släpps ut

Signaturerna i skelettet gäller och ändras inte. De är desamma som i `dorrar.md` 2.7, med två tillägg som redan finns på `main`: handlingen `account.create` och ordet `visning` i `UPPTAGNA`.

| Dörr | Värden, som `prov/dorr.test.ts` låser |
|---|---|
| `.` | `BORTTAGNING_BEHALLER`, `BolagsFel`, `JOURNALHANDLINGAR`, `andraBolag`, `bjudIn`, `bolagBakom`, `bytMedlemsroll`, `hittaBolag`, `kravBehorighet`, `lasBolag`, `lasBolagDelat`, `lasBolagEnsam`, `lasBolagen`, `lasJournal`, `lasTeam`, `minaBolag`, `sattBolagslage`, `sattMedlemslage`, `skapaBolag`, `skrivJournal`, `valjLosenord` |
| `./slug` | `UPPTAGNA`, `arBolagsslug`, `begartBolag` |
| `./behorighet` | `VYNS_RATT`, `bolagsrollHarRatt`, `farAndraMedlem` |
| `./borttagning` | `BORTTAGNING_BEHALLER`, `taBortBolag` |

```ts
// . : låset och bolagen
export function lasBolagEnsam(tx: Tx, operatorId: string): Promise<Bolag | null>;
export function lasBolagDelat(tx: Tx, operatorIds: readonly string[]): Promise<readonly Bolag[]>;
export function hittaBolag(db: Las, sok: { id: string } | { slug: string } | { hus: true }): Promise<Bolag | null>;
export function lasBolag(db: Las, ids: readonly string[]): Promise<ReadonlyMap<string, Bolag>>;
export function lasBolagen(db: Las, aktor: ScoutAktor): Promise<readonly Bolag[]>;
export function minaBolag(db: Las, aktor: BolagsAktor): Promise<readonly (Bolag & { roll: Bolagsroll })[]>;
export function skapaBolag(tx: Tx, aktor: ScoutAktor, u: { slug: string; namn: string; valuta: string; requestId: string }): Promise<Bolag>;
export function andraBolag(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; namn: string; expectedRevision: number;
  requestId: string }): Promise<Bolag>;
export function sattBolagslage(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; lage: 'active' | 'suspended';
  expectedRevision: number; requestId: string }): Promise<Bolag>;

// . : behörigheten
export function kravBehorighet(tx: Tx, aktor: Aktor, operatorId: string | null, ratt: Ratt): Promise<Lasbevis>;
export function bolagBakom(tx: Tx, aktor: Aktor, slug: string, ratt: Ratt): Promise<{ bolag: Bolag; bevis: Lasbevis }>;

// . : teamet och länken
export function lasTeam(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Medlem[]>;
export function bjudIn(tx: Tx, aktor: Aktor, u: { operatorId: string; epost: string; roll: Bolagsroll; requestId: string }): Promise<Brev | null>;
export function bytMedlemsroll(tx: Tx, aktor: Aktor, u: Medlemsval & { roll: Bolagsroll }): Promise<Medlem>;
export function sattMedlemslage(tx: Tx, aktor: Aktor, u: Medlemsval & { lage: 'active' | 'suspended' }): Promise<Medlem>;
export function valjLosenord(app: App, u: { nyckel: string; losenord: string; begaran: Request }): Promise<Svar>;

// . : journalen
export const skrivJournal: Journalskrivare;
export function lasJournal(tx: Tx, aktor: Aktor, u: { operatorId: string | null; urval: 'allt' | 'publiceringar';
  antal?: number; fore?: number }): Promise<{ rader: readonly Journalpost[]; nasta: number | null }>;

// ./borttagning
export function taBortBolag(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; namn: string; expectedRevision: number;
  requestId: string }): Promise<void>;
```

**Det som bolag behöver av `grund/konton` och som saknas där** (i `konton-tillagg.diff.txt`):

```ts
/** Bara för grund/bolag: en ny länk till ett bolagskonto som inte har valt lösenord. null: lösenordet är redan valt. */
export function fornyaInbjudan(tx: Tx, u: { kontoId: string; skapadAv: string; nu: Date }): Promise<string | null>;
```

Den låser kontot ensamt. Utan låset kan `bjudIn` läsa att kontot saknar lösenord medan personen just väljer ett. Då blir en ny rad kvar som `invited` utan en länk som går att använda.

### 3.2 Inre signaturer mellan delarna

Förberedelsen lägger dem, som typer och som funktioner som kastar. De går aldrig ut genom en dörr. De är typkontrollerade mot `grund/databas` och `grund/konton`, med två anrop som ska nekas (en pool i stället för en transaktion, och läget `invited` i `andraMedlem`).

```ts
// typer.ts (0)
export type Medlemsrad = Readonly<{ kontoId: string; roll: Bolagsroll; lage: Medlem['lage']; revision: number }>;
export type Vem = Readonly<{ roll: Bolagsroll }> | 'scout';               // den som handlar, efter prövningen

// bolag.ts (D)
export function tolkaId(varde: string): string | null;                    // uuid i gemener, annars null
export function kravBolagslas(tx: Tx, operatorId: string, ensamt?: boolean): void;   // kastar lagring om låset inte är taget i tx
export function kravScout(db: Tx | Las, aktor: Aktor, ratt: Ratt): void;  // kravOmlast och scoutHarRatt, annars nekad

// medlemmar.ts (D)
export function lasMedlem(db: Las, operatorId: string, kontoId: string): Promise<Medlemsrad | null>;
export function lasMedlemmar(db: Las, operatorId: string): Promise<readonly Medlemsrad[]>;
export function laggTillMedlem(tx: Tx, ny: { operatorId: string; kontoId: string; roll: Bolagsroll;
  lage: 'invited' | 'active' }): Promise<Medlemsrad>;                     // finns vid krock
export function andraMedlem(tx: Tx, fore: Medlemsrad & { operatorId: string },
  till: { roll: Bolagsroll } | { lage: 'active' | 'suspended' }): Promise<Medlemsrad>;   // inaktuell och sista_admin
export function aktiveraMedlemskap(tx: Tx, kontoId: string): Promise<readonly { operatorId: string; fore: number; efter: number }[]>;

// krav.ts (E)
export function provaBolag(tx: Tx, aktor: Aktor, operatorId: string, ratt: Ratt): Promise<{ bolag: Bolag; vem: Vem; bevis: Lasbevis }>;
```

**Importerna går bara nedåt:** `typer`, `fel` → `slug`, `behorighet` → `journal` → `bolag` → `medlemmar`, `borttagning` → `krav` → `journallasning`, `team`, `aktivering`.

### 3.3 Bolagslåset och bolagen (`bolag.ts`)

- **Låset är `pg_advisory_xact_lock(1, hashtext(id))`**, och `pg_advisory_xact_lock_shared` för det delade. Id:t görs först till gemener, så att två sätt att skriva samma id ger samma lås. En text som inte är ett uuid ger `null` utan fråga: annars fäller databasens fel hela transaktionen.
- **Raden läses i en egen fråga efter låset.** I samma fråga hade den lästs före väntan.
- `lasBolagEnsam` och `lasBolagDelat` kräver en skrivande transaktion, annars `lagring`. `lasBolagDelat` tar bort dubbletter, sorterar på id och ger raderna i samma ordning.
- **Låsen står i en `WeakMap` på transaktionen.** `kravBolagslas` läser den. Att ta samma bolag ensamt efter delat i samma transaktion kastar `lagring`: två som gör det samtidigt låser fast varandra. Flera bolag ensamt tas i id-ordning.
- `hittaBolag` och `lasBolag` ger också avstängda och borttagna bolag. Den som frågar läser `lage`.
- `lasBolagen` kräver `bolag.lasa` hos Scout och ger inte borttagna. Scouts eget står först, sedan namnordning. `minaBolag` ger bara aktiva medlemskap i aktiva bolag. Båda kräver att aktören är läst i samma transaktion.
- **Skrivningarna** gör alltid så här: lås, `lasOmAktor`, `kravScout`, jämför revision, skriv, journal.

| Funktion | Rätt | Nej |
|---|---|---|
| `skapaBolag` | `bolag.skapa` | `ogiltigt`: fel form på adress, namn eller valuta, eller en upptagen sidadress. `adress_upptagen`: spärren `operators_slug_key` |
| `andraBolag` | `bolag.andra` | `ogiltigt`, `saknas`, `borttaget`, `inaktuell` |
| `sattBolagslage` | `bolag.lage` | Som ovan, och `nekad` för Scouts eget bolag |
| `taBortBolag` | `bolag.tabort` | Som ovan, `nekad` för Scouts eget, `ogiltigt` när namnet inte stämmer exakt |

- Namnet trimmas, är 1 till 120 tecken räknat i kodpunkter och har inga styrtecken. Valutan är tre versaler.
- Samma läge en gång till, med rätt revision, ger bolaget oförändrat och ingen journalrad.
- Ett borttaget bolags adress förblir upptagen. En gammal länk leder då aldrig till ett annat bolag.

### 3.4 Rätterna (`behorighet.ts`)

| Roll | Rätter |
|---|---|
| `admin` (16) | `oversikt.lasa`, `rapport.lasa`, `journal.lasa`, `publiceringar.lasa`, `team.lasa`, `team.bjud_in`, `team.lage`, `bolag.lasa`, `spel.lasa`, `spel.skapa`, `spel.publicera`, `spel.lage`, `spel.adress`, `scen.lasa`, `spelare.lasa`, `skobevis.lasa` |
| `member` (9) | `oversikt.lasa`, `rapport.lasa`, `publiceringar.lasa`, `team.lasa`, `bolag.lasa`, `spel.lasa`, `scen.lasa`, `spelare.lasa`, `skobevis.lasa` |

- Tabellen skrivs som `Record<Ratt, readonly Bolagsroll[]>`, så att en ny rätt utan rad blir ett typfel. De 20 andra rätterna får en tom lista. Bara egna nycklar räknas, som i `roller.ts`.
- Läsaren har det som slutar på `.lasa` i det egna bolaget, utom hela journalen. `konto.lasa` och `innehall.lasa` är Scouts.
- **`farAndraMedlem`.** I `bjud_in` är `mal.roll` rollen som delas ut. `roll` kräver `nyRoll`, och den ska skilja sig från dagens.

| Handling | Scout | Bolagets administratör | Läsaren |
|---|---|---|---|
| `bjud_in` | Båda rollerna | Bara läsare | Nej |
| `roll` | Ja | Nej | Nej |
| `avstang`, `slapp_in` | Ja | Bara läsare | Nej |

Sig själv: alltid nej. En okänd roll, handling eller ny roll: nej.

### 3.5 Prövningen (`krav.ts`)

`provaBolag` är den enda prövningen. `kravBehorighet`, `bolagBakom`, `lasTeam`, teamets skrivningar och `lasJournal` går genom den.

1. `tolkaId`. Fel form är `saknas`.
2. Skriver transaktionen ska bolagets lås vara taget, delat eller ensamt. Annars `lagring`.
3. `lasOmAktor`. Fel där är kontots egna, som `ej_inloggad`.
4. Läs bolaget. För en bolagsaktör också medlemsraden. Rollen `studio` får inte läsa medlemmarna, och där finns bara Scoutaktörer.
5. Avgör enligt tabellen och utfärda beviset för exakt det bolaget och den rätten.

| Aktör | Bolaget | Svar |
|---|---|---|
| Bolagsaktör | Okänt, avstängt eller borttaget | `saknas` |
| Bolagsaktör | Inget medlemskap, inbjuden eller avstängd | `saknas` |
| Bolagsaktör | Aktiv medlem utan rätten | `nekad` |
| Scout | Okänt eller borttaget | `saknas` |
| Scout | Vyn saknar rätten | `nekad` |
| Scout | Avstängt | Alla rätter som slutar på `.lasa`, och `bolag.andra`, `bolag.lage`, `bolag.tabort` och `spel.tabort`. Allt annat är `nekad` tills bolaget är öppet igen |
| Spelare | – | `nekad` |

- **De fyra första nejen är samma svar,** med samma kod och status. En bolagsaktör får aldrig veta att ett annat bolag finns.
- `operatorId: null` går bara för Scout och ger omfånget `alla`. Då krävs inget bolagslås. En bolagsaktör får `nekad`.
- `bolagBakom` slår upp adressen. **I en skrivande transaktion tar den själv bolagets lås ensamt,** före kontots. Rutten under `/spelbolag/[bolag]` kan inte ta det, eftersom den bara har adressen, och funktionen efteråt tar samma lås igen utan att vänta.
- En rätt som inte finns ger `nekad`, också för Scout.

### 3.6 Teamet och aktiveringen (`team.ts`, `medlemmar.ts`, `aktivering.ts`)

**`bjudIn`**

1. Pröva e-post och roll: `ogiltigt`.
2. Lås bolaget ensamt. `provaBolag` med `team.bjud_in`. Rollen `admin` kräver också `farAndraMedlem`, och för Scout rätten `team.administrator`. Annars `nekad`.
3. Hämta tiden med `SELECT clock_timestamp()`, som `scoutkonton.ts` gör. Slå upp kontot på e-posten.

| Kontot | Medlemsraden | Gör | Ger |
|---|---|---|---|
| Finns inte | – | `skapaInbjudet`, raden `invited`, `member.invited` | `Brev` |
| Annan ytas konto, spärrat eller stängt | – | Inget | `ogiltigt` |
| Den som bjuder in | – | Inget | `nekad` |
| Klart | Saknas | Raden `active`, `member.added` | `null` |
| Klart | `invited`, samma roll | Raden blir `active`, `member.added` | `null` |
| Klart | Annat | Inget | `finns` |
| Öppen inbjudan | Saknas | `fornyaInbjudan`, raden `invited`, `member.invited` | `Brev` |
| Öppen inbjudan | `invited` eller `active`, samma roll | `fornyaInbjudan`, `account.link_sent` | `Brev` |
| Öppen inbjudan | Annat | Inget | `finns` |

- Högst fem inbjudningar i timmen per person och bolag, räknade i journalen under bolagets lås. Den sjätte ger `for_manga`.
- `fornyaInbjudan` anropas bara när kontot saknade lösenord. Ger den `null` har personen hunnit välja ett: läs medlemsraden på nytt och följ raderna för ett klart konto. Medlemsraden läses alltid efter kontots lås.
- Ett klart konto låses aldrig. Två administratörer som bjuder in varandra till var sitt bolag väntar då aldrig på varandra.
- Bjuder två bolag in samma nya e-post samtidigt får den ena `upptaget` ur konton. Nästa försök går.
- Ytan svarar likadant för `null` och `Brev`. Annars syns det om adressen redan har ett konto.

**`bytMedlemsroll` och `sattMedlemslage`,** i den här ordningen: lås bolaget ensamt → `provaBolag` med `team.roll` eller `team.lage` → `saknas` → `farAndraMedlem`, `nekad` → `expectedRevision`, `inaktuell` → läget, `nekad` → `andraMedlem` → journal. Rollen byts bara på en aktiv medlem. En aktiv eller inbjuden stängs av, så att en inbjudan går att dra tillbaka. Bara en avstängd släpps in.

**Den sista administratören** räknas i `andraMedlem`, under bolagets lås: aktiva rader med rollen `admin`. Fanns det minst en före och ingen efter blir svaret `sista_admin`. `andraMedlem` kräver det ensamma låset och skriver med `WHERE revision = …`.

**`lasTeam`** ger alla medlemmar med namn ur `kontonamn`, med beviset `team.lasa`. `far` är tom i ett avstängt bolag och för den som bara får läsa, och tar hänsyn till medlemmens läge: `roll` och `avstang` på en aktiv, `avstang` på en inbjuden, `slapp_in` på en avstängd.

**`valjLosenord`** är `valjMedLank` med alla tre ytorna. `efter` aktiverar i id-ordning de av kontots `invited`-rader vars egen inbjudan fortfarande gäller (72 timmar och en timmes marginal, räknat per bolag), och skriver `member.activated` per bolag, med `Lankaktor` och ett gemensamt `requestId`. Ingen kan bli färre administratörer av det, så inget bolagslås tas. Länken och lösenordet rullas tillbaka om något av det faller.

### 3.7 Journalen (`journal.ts`, `journallasning.ts`)

| Handling | `slag` och `id` | Revision före och efter | `detalj` |
|---|---|---|---|
| `operator.created` | `operator`, bolaget | –, 1 | `slug`, `namn`, `valuta` |
| `operator.updated` | samma | ja | `namn: { fran, till }` |
| `operator.suspended`, `operator.activated` | samma | ja | – |
| `operator.removed` | samma | ja | `slug`, `namn` |
| `member.invited`, `member.added` | `member`, kontot | –, 1 | `roll`, `epost` maskad |
| `account.link_sent` | `account`, kontot | – | `slag: 'invite'`, `epost` maskad |
| `member.role` | `member`, kontot | ja | `roll: { fran, till }` |
| `member.suspended`, `member.reactivated` | samma | ja | `roll` |
| `member.activated` | samma | ja | – |

- **`skrivJournal`** kastar `lagring` för en okänd handling, för ett `requestId` som inte är ett uuid och för en aktör som inte är omläst i transaktionen. En `Lankaktor` får bara skriva `member.activated`.
- Den lägger `av` sist i `detail`: `{ slag: 'scout', roll, vy }`, `{ slag: 'operator' }` eller `{ slag: 'lank' }`. Anroparen kan inte skriva över den.
- Den använder inte `RETURNING`: rollen `studio` får lägga till rader men inte läsa dem.
- **`lasJournal`:** `allt` kräver `journal.lasa`. `publiceringar` kräver `publiceringar.lasa`, ger bara `game.published`, alltid tom `detalj` och `aktorId` `null`. Nyaste raden först, `id < fore`, 50 rader om inget sägs. `antal` utanför 1 till 100 eller ett `fore` som inte är ett helt tal från 1 är `ogiltigt`. `operatorId: null` ger alla rader, också Scouts egna.

### 3.8 Låsordningen

| Transaktion | Först | Eget konto | Egen session | Sedan |
|---|---|---|---|---|
| Skapa bolag | – | Delat | Delat | Ny rad |
| Ändra, stänga eller ta bort bolag | Bolaget ensamt | Delat | Delat | Bolagets rad |
| Byt roll, stäng av, släpp in | Bolaget ensamt | Delat | Delat | Medlemsraden |
| Bjud in | Bolaget ensamt | Delat | Delat | Målkontot ensamt om det saknar lösenord, medlemsraden |
| Välj lösenord med länk | – | Kontot ensamt | – | Medlemsraderna |

Lås tas aldrig efter en sparpunkt som kan rullas tillbaka: låset släpps, men `WeakMap` minns det. Samma regel gäller redan för `lasOmAktor`.

**Tabeller:** `identity.operators`, `identity.operator_memberships` och `identity.journal`. SQL räknar upp kolumnerna.

## 4. Proven

Proven körs som rollen `webb`, och som `studio` och `spelserver` där det står. `admin` får bara lägga in fixturen och ställa till fel. Lås och samtidighet går mot `nyProvdatabas`, resten mot `nyPglite`. Inget prov hoppas över. **S** betyder att byggaren tar bort skyddet, ser provet falla och skriver i kvittot vilket skydd det var.

### Gamla fall som tas in

Alla tio filerna var gröna i facit (`nystart/facit/resultat.json`).

| Gammal provfil | Fall i dag | Tas in | Del | Rader | Resten |
|---|---:|---:|---|---|---|
| `workspace-surfaces` | 7 | 1 | D | `behorighet`: 25 | 6, 57, 70, 103 i etapp 5. 33, 88 stryks |
| `operator-admin-api` | 12 | 3 | D | `behorighet`: 54. `bolag`: 73, 120 | Se del E |
| `operator-audit` | 7 | 4 | D | `journal`: 15, 47, 65. `bolag`: 57 | Se del E |
| `partner-access-policy` | 14 | 10 | D | `behorighet`: 42, 99, 119, 127, 138, 152, 172, 191, 215. `medlemmar`: 240 | Se del E |
| `partner-team-api` | 12 | 2 | D | `journal`: 374, 399 | Se del E |
| `partner-admin-workspace` | 17 | 1 | D | `journal`: 353 | Se del E |
| `partner-team-postgres` | 11 kontroller | 1 | D | `journal`: sidorna över nya anslutningar | Se del E |
| `partner-permission-matrix` | 7 | 4 | E | `matris`: 230, 261, 292, 314 | 280 i steg 5. 200, 214 i etapp 5 |
| `partner-session` | 26 | 2 | E | `krav`: 221, 262 | 154, 174, 199 klara i konton. 639, 665, 696, 702 i steg 5. 17 stryks |
| `partner-set-password` | 6 | 1 | E | `aktivering`: 163 | 195, 221, 235, 255 klara i konton. 272 i etapp 5 |
| `operator-admin-api` | 12 | 6 | E | `team`: 100, 132, 154, 176, 236, 247 | 218 täcks av `konton/prov/skydd`. 189, 206 stryks med egna roller |
| `operator-audit` | 7 | 1 | E | `journalfel`: 33 | 96, 99 i steg 5 |
| `partner-access-policy` | 14 | 3 | E | `krav`: 31, 55, 76 | 85 stryks |
| `partner-team-api` | 12 | 9 | E | `team`: 118, 144, 182, 197, 239, 280, 310, 354. `journalfel`: 392 | 420 i steg 5 |
| `partner-admin-workspace` | 17 | 9 | E | `krav`: 94, 157, 171, 217. `team`: 185, 206, 239, 266, 279 | 131, 143 klara i konton. 310, 343 i steg 5. 113, 365 i etapp 5. 227 stryks |
| `partner-team-postgres` | 11 kontroller | 8 | E | `krav`: läsarens och administratörens rätt, fel bolag. `samtidigt`: sista administratören, två med samma revision, rätten återkallad före låset. `aktivering`: en gång. `journalfel`: rollbyte, aktivering | Installationen täcks av steg 1. Det delade commitfelet stryks: nu är det en transaktion |
| **Summa** | | **65** | | D 22, E 43 | |

- `partner-session` har 26 `test()`. Raderna 446 och 714 är slingor med tre och två varv, så filen kör 29 fall, som facit räknar.
- Fall om roller som inte finns längre skrivs om till de två fasta. Rollbytet i `partner-team-api` 239 görs av Scout, och bolagets administratör får `nekad`.
- Fel bolag gav 403 och okänt bolag 404. Nu ger båda 404 `saknas` (avgörandet i `plan-4.md`).
- Kvittot har en rad per gammalt fall med sin nya plats.

### Nya prov

| Krav | Prov | Fil | Del |
|---|---|---|---|
| Dörren | De exakta namnen i de fyra dörrarna. Ingen inre fil går att nå utifrån | `dorr` | 0 |
| Adressen | Form, längden 63, varje ord i `UPPTAGNA`, fel typ. `begartBolag`: inget, ett, två, ogiltigt | `slug` | D |
| B1 | **S** Facit för båda rollerna skrivet för hand i provet: 16 och 9 rätter av 36. En påhittad roll eller rätt, och ord som `toString`, ger nej | `behorighet` | D |
| B1 | `farAndraMedlem`: varje kombination av vem, mål, handling och ny roll mot en handskriven tabell. Varje team-rätt som en roll har går att använda i minst ett fall | `behorighet` | D |
| Låset | **S** Två anslutningar: den andra väntar på bolagets lås och läser sedan den nya raden. Samma id i versaler väntar också. Delat släpper in delat men inte ensamt | `bolag` | D |
| Låset | Ensamt efter delat, en läsande transaktion och `andraMedlem` utan låset kastar `lagring` | `bolag`, `medlemmar` | D |
| Bolagen | Varje nej i tabellen i 3.3, och att inget då är skrivet. Vyn Utvecklare nekas allt. Scouts eget bolag stängs aldrig av och tas aldrig bort | `bolag` | D |
| Bolagen | `hittaBolag` och `lasBolag` som `spelserver` och `studio`. `spelserver` nekas läsa medlemmar | `bolag` | D |
| U7 | `taBortBolag`: fel namn, gammal revision och Scouts eget nekas. Ett borttaget bolag öppnas aldrig igen, och dess adress går inte att ta | `bolag` | D |
| B2 | **S** Den sista administratören går inte att sänka eller stänga av. En inbjuden eller avstängd administratör räknas inte | `medlemmar` | D |
| Journalen | Okänd handling, en aktör som inte är omläst och en länkaktör med en annan handling kastar. `av` går inte att skriva över. `studio` kan skriva men inte läsa | `journal` | D |
| B4 | `UPDATE` och `DELETE` på `journal` nekas för `webb` och `studio` | `journal` | D |
| Journalen | **S** Bolag A ser aldrig en rad från bolag B, inte heller med B:s sidmärke. Läsaren får bara publiceringar, utan detaljer. Hela e-posten finns aldrig i en rad | `journal` | D |
| B1 | **S** Varje rätt mot administratören, läsaren, vyn Chef och vyn Utvecklare genom `kravBehorighet`: 144 fall i samma databas. Bara rollen `admin` provas för Scout, så att provet inte beror på tillägget i konton | `matris` | E |
| O1 | **S** En tabell över varje funktion i dörren som tar `operatorId`, adress eller bevis, också `kontonamn`. Bolag A mot bolag B ger samma kod och status som ett okänt bolag, och inget är skrivet. En ny funktion i dörren utan rad fäller provet | `krav` | E |
| O1 | **S** Beviset gäller bara det bolag, den rätt och den transaktion det gavs för. Omfånget `alla` ges aldrig åt en bolagsaktör | `krav` | E |
| O1 | **S** Avstängt medlemskap, avstängt bolag och borttaget bolag nekas vid nästa anrop utan ny inloggning | `krav` | E |
| Scout | Avstängt bolag: exakt de rätter som 3.5 räknar upp | `krav` | E |
| Regel 6 | **S** En skrivning utan bolagets lås kastar. `bolagBakom` tar låset själv i en skrivande rutt med `skyddad()` och inget i en läsande | `krav` | E |
| Teamet | Varje rad i tabellen för `bjudIn`, också i Scouts eget bolag. Brevet skickas efter commit, och aldrig när transaktionen rullas tillbaka | `team` | E |
| I5 | Den sjätte inbjudan på en timme är `for_manga` genom `skyddad()` med `tak: 'inbjudan'`. En nekad inbjudan lämnas tillbaka | `team` | E |
| Aktivering | **S** Lösenord, medlemskap och journal hör ihop: ett fel i något av dem lämnar länken oanvänd och raden `invited`. Kontot med inbjudan från två bolag blir medlem i båda. En återställning på ett konto utan bolag aktiverar inget | `aktivering` | E |
| B2 | **S** Två administratörer sänks samtidigt av Scout: en är kvar, den andra får `sista_admin`. Detsamma för avstängning | `samtidigt` | E |
| B3 | **S** Två skrivningar med samma revision, för bolag och för medlem: en vinner, en får `inaktuell`, en journalrad | `samtidigt` | E |
| Kapplöpning | **S** En ny inbjudan medan personen väljer lösenord: båda blir klara, raden blir `active` och ingen länk är kvar. Två bolag bjuder in samma nya e-post: ett konto | `samtidigt` | E |
| Regel 6 | **S** En utloggning väntar på ett pågående teamkommando, kommandot går klart och nästa nekas | `samtidigt` | E |
| B4 | **S** En tabell över varje skrivande funktion i båda paketens dörrar, också kontons fem (`bjudInScout`, `bytRoll`, `skickaOm`, `taBortScout`, `sattSpelarlosenord`), med den riktiga `skrivJournal`. Felet görs av en spärr på `identity.journal` som `admin` lägger dit. Inget är skrivet efteråt. En ny skrivande funktion utan rad fäller provet | `journalfel` | E |

**Så blir proven äkta**

- **Risk 2 i `plan-4.md`:** transaktionerna går utan det globala låset, som är förvalet. Bolagslåset, den sista administratören och sessionen under lås ska alla ses falla när just deras lås tas bort.
- Två anrop i `Promise.all` går ofta efter varandra ändå. Lägg därför en grind i poolen, som provet av två samtidiga val i `konton/prov/lank.test.ts`: båda ska ha räknat eller läst innan någon får skriva, och grinden släpper efter en kort väntan när den andra står på låset.
- Tabellerna för O1 och B4 läser dörrens exporter. Varje namn finns antingen i tabellen eller i en kort lista med skäl.
- Fixturens klocka är 2030, och länkens giltighet räknas från databasens. Ett prov som väljer lösenord med en länk ur `bjudIn` behöver en app med riktig klocka.
- Varje inloggning räknar ett lösenord och tar en märkbar stund. Hämta aktörerna en gång per provfil där det går. Målet är att bolagens prov tar under en minut med `node prov/databas/kor.ts grund/bolag`: hela databaskörningen avbryts efter nio.
- Nät och adresser i prov är `.example`, `.test`, `.invalid` och `203.0.113.x`, `198.51.100.x` eller `2001:db8::`.

### Mätningen av de delade låsen (del E)

Behörighetsgranskningen 30 december: delade radlås köar inte bakom den som väntar på ett ensamt. Åtta konstgjorda kommandon fördröjde en utloggning med 6,9 sekunder.

1. Åtta bolag, åtta slingor och **ett** konto. Varje slinga stänger av och släpper in en medlem i sitt bolag, utan paus. Mät hur lång tid `loggaUt` för kontot tar. Gör det med Scouts aktör och med en administratör som är medlem i alla åtta.
2. Samma sak med `bjudIn` i slingorna, och en `valjLosenord` för en inbjuden person under tiden.
3. Minst fem varv av varje mot `nyProvdatabas`. Skriv median och längsta tid i kvittot, och tiden för en utloggning utan slingor i samma körning.
4. Skriptet ligger utanför Git. Ett prov med en tidsgräns blir rött på en belastad maskin.

**Över en sekund:** rättningen ligger i `grund/konton/aktor.ts` och `konto.ts`, så del E ändrar inget utan skriver raderna i kvittot. Klass 5 är ledig:

```ts
// lasOmAktor, när transaktionen skriver, före kontots rad
await db.query(`SELECT pg_advisory_xact_lock${val.ensamt ? '' : '_shared'}(5, hashtext($1))`, [aktor.kontoId]);
// lasKontoEnsamt, före raden
await tx.query('SELECT pg_advisory_xact_lock(5, hashtext($1))', [kontoId]);
```

Prova det i en kopia utanför Git och skriv båda mätningarna. **Under en sekund:** bara mätningen.

## 5. Beroenden

Inga nya npm-paket, så ingen version att slå upp. Bara paket i repot, alla med `0.0.0`:

| Paket | `dependencies` | `devDependencies` |
|---|---|---|
| `@scout/grund-bolag` | `@scout/grund-databas`, `@scout/grund-konton`, oförändrat | `@scout/prov-databas`, `@scout/prov-fixtur` läggs till |

Med `@scout/prov-databas` tar `prov/databas/kor.ts` över paketets prov, och `npm run prov` utan mapp hoppar över dem. Det gäller också `slug` och `behorighet`, som inte behöver en databas.

## 6. Ändringar i granser.json

Inga. Prövat mot `plan-4.md` avsnitt 6: `rena`, `aldrig_i_webblasaren`, ägarna till de tre tabellerna och `"grund/bolag": { "laser": ["grund/konton"] }` står redan rätt. Raderna i `dorrar` för `grund/databas/utfarda.ts` och `grund/bolag/borttagning.ts` kommer med steg 3:s öppning.

`slug.ts` och `behorighet.ts` är rena: ingen klocka, ingen `node:` och ingen import av `fel.ts`, som läser `grund/databas`.

**Databasen:** rättigheterna i `03-rattigheter.sql` och `matris.ts` är desamma som i `plan-4.md` avsnitt 5 för de tre tabellerna och alla roller. Nummer 020 behövs inte.

## 7. Förberedelsen (del 0)

1. Kontrollera att `@scout/grund-konton` släpper ut `fornyaInbjudan`. Saknas den: skriv det först i kvittot och gå vidare. Bara två rader i tabellen för `bjudIn` och två prov väntar på den.
2. `package.json`: de två utvecklingsberoendena. Sedan `npm install`, och bara raderna för `grund/bolag` får ändras i `package-lock.json`.
3. `typer.ts`: `Medlemsrad` och `Vem` enligt 3.2.
4. `journallasning.ts` med `lasJournal` och ett kast, och `index.ts` pekar dit. Den tas bort ur `journal.ts`.
5. De inre funktionerna i 3.2 i `bolag.ts`, `medlemmar.ts` och `krav.ts`, med signatur och `BolagsFel('lagring')`.
6. `prov/dorr.test.ts` med listorna i 3.1. Den är grön mot skelettet, och `kor.ts` kräver minst en provfil när beroendet finns.
7. `prov/hjalp.ts`, som är en hjälpfil och inte har några prov:

```ts
export const URSPRUNG = 'https://prov.example';
export type Varld = { admin: Databaspool; webb: Databaspool; app: App; brev: Brev[];
  som(roll: Roll): Databaspool; aktor(vem: Provperson, vy?: Vy): Promise<{ aktor: Aktor; huvuden: Headers }> };
export function varld(t: TestContext, val?: { riktig?: boolean }): Promise<Varld>;   // PGlite, eller PostgreSQL med riktig
export function skriver<T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T>;    // transaktion som webb
export function laser<T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T>;      // lage: 'las'
export function anropa(rutt: Rutt, u: { kropp?: unknown; huvuden?: Headers }): Promise<{ status: number; kod: unknown; kropp: unknown }>;
export function journalen(v: Varld): Promise<readonly Rad[]>;                        // alla rader, i ordning, som admin
export function avtryck(v: Varld): Promise<unknown>;                                 // bolag, medlemmar, konton, länkar och journal: är något skrivet?
export function vantarPaLas(v: Varld, antal: number): Promise<void>;                 // högst två sekunder, sedan fel
```

   Appen har riktig klocka och en `mejl` som lägger breven i `brev`. Aktören kommer ur `provaktor` i `@scout/prov-fixtur/aktor`.
8. `LAS-MIG.md` i sin slutliga form: dörrarna, reglerna i avsnitt 3, låsordningen i 3.8, importordningen i 3.2 och vad mappen aldrig gör.
9. `npm run typer`, `lint`, `granser`, `form` och `node prov/databas/kor.ts grund/bolag` är gröna innan delarna börjar.

Varje ändrad rad i `package.json` och `package-lock.json` skrivs ordagrant i kvittot, eftersom steg 3 och 5 byggs samtidigt.

## 8. Delarna

| Del | Id | Äger | Väntar på | Storlek (skattning) |
|---|---|---|---|---:|
| **D Bolagets grund** | `bolagets-grund` | `grund/bolag/{slug,behorighet,bolag,medlemmar,journal,journallasning,borttagning}.ts`, `grund/bolag/prov/{slug,behorighet,bolag,medlemmar,journal}.test.ts` | E:s `krav` för `journallasning` | 45 % |
| **E Bolagets flöden** | `bolagets-floden` | `grund/bolag/{krav,team,aktivering}.ts`, `grund/bolag/prov/{krav,matris,team,aktivering,samtidigt,journalfel}.test.ts`, mätningen | D:s `behorighet`, `journal`, `bolag` och `medlemmar`. `fornyaInbjudan` i konton | 55 % |

- **Ordning inne i delarna.** D: `slug`, `behorighet`, `journal`, `bolag`, `medlemmar`, `borttagning`, sedan `journallasning`. E: `krav`, `matris`, `aktivering`, `team`, sedan tabellerna, `samtidigt` och mätningen. En fil sparas först när den typkontrollerar, eftersom båda står i samma arbetskopia.
- Är den andra delens fil inte klar skrivs koden och provet ändå mot signaturen. Provet körs när filen finns, och hopsättningen kör allt.
- `package.json`, `index.ts`, `typer.ts`, `fel.ts`, `LAS-MIG.md`, `prov/hjalp.ts`, `prov/dorr.test.ts` och låsfilen ändras bara av förberedelsen och hopsättningen. En del som behöver en rad där skriver den i sitt kvitto. En hjälpare som bara en provfil behöver står i den filen.
- Saknas `fornyaInbjudan` när E är klar med resten: skriv grenen mot den med ett kast, låt de två proven stå röda och skriv det överst i kvittot. Hoppa inte över dem.
- Båda rör behörighet och lås och får extra hög nivå.

**Klart när:** som rollen `webb` skapar Scout ett bolag och bjuder in en administratör. Administratören väljer lösenord med länken, loggar in och bjuder in en läsare. Läsaren ser teamet men får inte ändra något. Scout stänger av bolaget, och båda nekas vid nästa anrop med samma svar som för ett okänt bolag. Varje steg har en journalrad. Ingen fil i `grund/bolag` har kvar texten "Signaturer ur förberedelsen" eller "inte skriven än". Och `npm run kontroll` är grön.

## 9. Risker och det som lämnas

| Nr | Risk | Sannolikhet 1–5 | Påverkan 1–5 | Vad planen gör |
|---:|---|---:|---:|---|
| 1 | Ett fel i `provaBolag` öppnar ett bolag för ett annat i alla ytor | 2 | 5 | En enda prövning. Tabellen O1 läser dörren. Beviset gäller ett bolag, en rätt och en transaktion. Radvis granskning |
| 2 | Proven av låsen är gröna av en slump | 3 | 4 | Grinden i avsnitt 4, och varje lås ses falla |
| 3 | Delade radlås fördröjer en återkallelse | 3 | 2 | Mätningen. Rättningen är skriven |
| 4 | Tillägget i `grund/konton` kommer för sent | 2 | 3 | Det är färdigt och prövat. Bara två rader i `bjudIn` väntar på det |
| 5 | Databasproven når taket på nio minuter när alla steg är inne | 3 | 2 | Få inloggningar, PGlite där lås inte behövs |
| 6 | En inbjudan går till fel adress | 2 | 2 | Den dras tillbaka med `sattMedlemslage`. Annars slutar den gälla efter 72 timmar, också om ett annat bolag bjuder in samma adress |

**Till ledaren**

| Vad | Vart |
|---|---|
| `konton-tillagg.diff.txt` läggs in i en egen commit före bolagens: `git apply nystart/etapp-4/steg-4-bolag/konton-tillagg.diff.txt`. Ta sedan bort filen eller låt den ligga som kvitto | Före del E |
| `fornyaInbjudan` förs in i `dorrar.md` 2.6. `lasJournal` bor i `journallasning.ts`, men dörren är densamma | Ledaren |
| Bolagets administratör har varken `spel.tabort` eller `team.roll`. Ska bolaget få ta bort spel räcker ett ord i `behorighet.ts` | Steg 5 |
| `taBortBolagMedSpel` tar `lasBolagEnsam`, och `kravBehorighet` med `bolag.tabort` går också för ett avstängt bolag. `spel.publicera` och `spel.lage` nekas där | Steg 5 |
| Den som ändrar flera bolag i samma transaktion, som `tilldelaScen`, tar låsen i id-ordning och prövar sedan rätten per bolag | Steg 5 |
| Rutten svarar likadant för `null` och `Brev` ur `bjudIn`, och fångar själv ett mejlfel | Etapp 5 |
| Teamlistan visar namnet *Inbjuden* tills personen har bytt det, och bolagets folk har ingen sida för det. Flera inbjudna går då inte att skilja åt. E-post visas inte i listan, enligt `plan-5-3.md` | Etapp 5, beslut om visningsnamn för bolagets folk |
| Går `chief` att dela ut någon gång: se över `BARA_ADMIN` i `roller.ts` | När det blir aktuellt |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| Tillträdet till bordet, `provaSpelartilltrade` i `spelartilltrade.ts` | Steg 7 |
| Förkontroll, kvitto och bolagets spel vid borttagning. Prov av publiceringens rätter och journal | Steg 5 |
| Bolagets delade lås i varje kommando vid bordet | Steg 8 |
| Rutter, sidor, `medBolag`, och provet av `UPPTAGNA` mot de verkliga sidorna | Etapp 5 |
| Ett riktigt mejl | Nyckel och avsändare kräver ägarens ja |
