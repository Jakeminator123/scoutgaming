# Etapp 4, steg 4: konton och bolag (förplan)

> **[dorrar.md](dorrar.md) gäller före den här planen.** Texten är rättad mot den: databasens namn och felkoder, lösenordets hash, `SakertFel`, vyn i `lasSession`, rätten `skobevis.lasa`, provaktören och `tabeller_fritt`.
>
> **Rättad efter kritiken:** prövningen av rätten lämnar ett `Lasbevis`, borttagning av bolag går bara genom publiceringen, spelarens konto låses sist, och nekade fall finns för varje läsväg.

Skriven 29 december 2026 mot facit `09a3002b`, flyttlistan, målbilden, datamodellen och skyddsnätet. Dörrarna är stämda mot steg 1, 2, 3, 5, 6 och 7 i `dorrar.md`. Inget prov är kört; antalet fall är räknat i filerna.

**Kort**

- Två paket: `@scout/grund-konton` (konton, inloggning, sessioner, `skyddad()` och `oppen()`) och `@scout/grund-bolag` (bolag, medlemmar, behörighet, journal).
- 73 rader i flyttlistan: 43 kodfiler, varav 9 bara är typfiler, och 30 provfiler med 327 fall. 195 fall tas in här (nio av dem är kontroller inne i ett enda gammalt prov), och 13 skrivs ur två filer som saknar `test()`. 33 går till andra steg. Resten stryks eller täcks av ett annat prov.
- Fem delar efter en gemensam start. Ungefär hälften av koden kan skrivas innan steg 1 är klart. Starten och del A till C (konton) byggs sedan 30 december, mot steg 1:s arbetskopia.
- En skrivning går alltid så här: pröva anropet, öppna transaktionen, lås bolaget, läs om konto och session under lås, skriv, journal, commit, mejl.
- Inga nya databasfunktioner och inga nya npm-paket. Nummer 020–029 är reserv.
- Inget av de 20 kraven i `KRAV.md` hör till de här två mapparna.

## 1. Vad steget levererar

`grund/konton/`

| Fil | Innehåll | Del |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Paketet och dess regler. Dörrar: `.`, `./regler` och `./kanal` | 0 |
| `index.ts` | Serverns dörr, bara utskrivna exporter | 0 |
| `typer.ts` | `Aktor`, `Krav`, `Svar`, `Journalskrivare` och de andra typerna i avsnitt 3 | 0 |
| `fel.ts` | `KontoFel`: säker kod och status | 0 |
| `roller.ts` | Ren kod: rollerna, vyerna Chef och Utvecklare, och listan över alla rätter i produkten | 0 |
| `regler.ts` | Dörren `./regler`. Ren kod: spelarnamn, lösenordets längd, e-post, profil | B |
| `visningsnamn.ts` | Ren kod: visningsnamnets städning och gränser | B |
| `begaran.ts` | Värd, ursprung, metod, väg och sökfrågor prövas före databasen | B |
| `kropp.ts` | Läser kroppen med tak, strikt UTF-8 och JSON-objekt | B |
| `svar.ts` | Svar och svarshuvuden. Översätter fel till säker kod | B |
| `fellogg.ts` | En JSON-rad per fel, utan adresser, e-post och nycklar | B |
| `app.ts` | Appens inställning: ursprung, lat och delad databas, klocka, mejl | B |
| `skydd.ts` | `skyddad()`, `oppen()` och sidornas `provaSida()` | B |
| `kanal.ts` | Dörren `./kanal`: `skyddad()`, `oppen()` och sessionen för spelservern | A |
| `losenord.ts` | Ovanpå `hashaLosenord` och `stammerLosenord` ur `grund/databas`: ett tomt konto kostar lika lång tid. Ingen egen scrypt | A |
| `konto.ts` | Uppslag på namn eller id, namnlistor, skapa inbjudet konto | A |
| `session.ts` | Utfärda, läsa och ta bort rader i `sessions` | A |
| `kaka.ts` | De tre kakorna och deras avtryck | A |
| `aktor.ts` | Omläsning av konto och session under lås, och märket att den är gjord | A |
| `lank.ts` | Engångslänkar i `account_tokens` | A |
| `forsok.ts` | Försökstak i `login_attempts` | C |
| `nat.ts` | Nätets nyckel: IPv4, IPv6 per /64, okänt | C |
| `inloggning.ts` | Logga in, logga ut, begära nytt lösenord | C |
| `registrering.ts` | Ny spelare | C |
| `scoutkonton.ts` | Lista, bjud in, skicka om, byt roll, ta bort | C |
| `spelarlosenord.ts` | Scout sätter en spelares lösenord | C |
| `profil.ts` | Spelarens visningsnamn och språk | C |
| `mejl.ts` | Inbjudan och återställning med länk | C |
| `prov/*.test.ts` | Se avsnitt 4 | A, B, C |

`grund/bolag/`

| Fil | Innehåll | Del |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Dörrar: `.`, `./slug`, `./behorighet` och `./borttagning` | 0 |
| `index.ts`, `typer.ts`, `fel.ts` | Dörren, typerna och `BolagsFel` | 0 |
| `slug.ts` | Dörren `./slug`. Ren kod: adressens form, upptagna namn, valet av bolag ur adressen | D |
| `behorighet.ts` | Dörren `./behorighet`. Ren kod: bolagsrollernas rätter, vyernas rätt, vem som får ändra vem | D |
| `bolag.ts` | Bolagslåset, skapa, läsa, ändra och byta läge på bolag | D |
| `medlemmar.ts` | Medlemsrader med revision, och skyddet av den sista administratören | D |
| `journal.ts` | Den slutna listan över handlingar, skriva och läsa journalen | D |
| `borttagning.ts` | Dörren `./borttagning`: `taBortBolag`. Bara `grund/publicering` får läsa den. Listan över vad som alltid behålls går ut genom `.` | D |
| `krav.ts` | `kravBehorighet()` och bolaget bakom en adress. Båda lämnar ett `Lasbevis` | E |
| `team.ts` | Lista, bjud in, byt roll, stäng av, släpp in | E |
| `aktivering.ts` | Välj lösenord med länk och aktivera medlemskapen, i en transaktion | E |
| `prov/*.test.ts` | Se avsnitt 4 | D, E |

Spelarlistan och pengajournalen står på steg 4 i flyttlistan men byggs i steg 3, enligt dess förplan. De läser bara plånbokens tabeller.

Rutter, sidor, returadressen efter inloggning och miljövariablerna hör till ytorna i etapp 5.

## 2. Flyttlistan rad för rad

### Kod till grund/bolag

| Gammal fil | Ny fil | Sätt | Del | Vad som är facit |
|---|---|---|---|---|
| `apps/admin/lib/deletion-contract.mjs` | `borttagning.ts` | flytta | D | Journal, plånboksjournal och publiceringshistorik behålls alltid |
| `apps/admin/lib/permanent-deletion-api.mjs`, bara bolagets rad (raden räknas på steg 5) | `borttagning.ts` | skriv om | D | Bolaget sätts till `removed` och en journalrad skrivs, under bolagslåset. Förkontrollen, kvittot och bolagets spel tas av steg 5: `provaBolagsborttagning` och `taBortBolagMedSpel` (U7). |
| `apps/admin/lib/operator-accounts.mjs` | `team.ts`; kontots SQL till `konton/konto.ts` | bind om | E, A | E-post normaliseras, maskas i journalen (`a***@domän`), och ett namn med @ visas aldrig. Fem inbjudningar per person och timme, som lämnas tillbaka vid fel. E-post som en spelare äger nekas. |
| `apps/admin/lib/operator-admin-api.mjs` | `bolag.ts`, `team.ts` | bind om | D, E | Scout skapar bolag, sätter roller och utser administratörer. Mejl efter commit. Egna roller stryks. |
| `apps/admin/lib/operator-audit-context.mjs` | `journal.ts` | bind om | D | Aktören kommer ur sessionen, aldrig ur anropet. Id:t är kontots uuid. Ett begärans-id per anrop. |
| `apps/admin/lib/partner-team-api.mjs` | `team.ts` | bind om | E | Behörigheten prövas igen under bolagets lås. Fel 409 skiljer på gammal revision, sista administratören och redan medlem. |
| `apps/admin/lib/partner-workspace-access.mjs` | `krav.ts`, `behorighet.ts` | bind om | E, D | Scout är en egen klass, aldrig en låtsad bolagsmedlem. Ingen ändrar sin egen roll. Bolaget måste vara aktivt. |
| `packages/navigation/operator-entry.mjs` | `slug.ts` | flytta | D | Fler än ett bolag i adressen, eller ett ogiltigt namn, ger aldrig ett förval. HTML-sidan för 404 (`OPERATOR_NOT_FOUND_HTML`) lämnas till webben. |
| `packages/navigation/operator-slug.mjs` | `slug.ts` | flytta | D | Formen och längden 63. Listan görs om för nya adresser: `chef`, `spelbolag`, `logga-in`, `studio`, `api` med flera. |
| `packages/operators/server/operator-audit-actions.mjs` | `journal.ts` | skriv om | D | Sluten lista. Den prövas i koden, eftersom `grund/databas` inte får läsa bolag. |
| `packages/operators/server/operator-store.mjs` | `bolag.ts`, `medlemmar.ts`, `journal.ts` | skriv om | D | Rad 381–500: lås, läs, skriv på en anslutning; sista administratören; journalrad i samma transaktion. Rad 659–754 är facit för steg 5. |
| `packages/studio-access/server/partner-access-policy.mjs` | `behorighet.ts` | bind om | D | Okänd rätt nekas alltid. Vykartan (rad 35–38) går att läsa utan databas. |

### Kod till grund/konton

| Gammal fil | Ny fil | Sätt | Del | Vad som är facit |
|---|---|---|---|---|
| `apps/admin/lib/partner-session.mjs` | `konton/{session,kaka,lank}.ts`, `bolag/{krav,aktivering}.ts` | skriv om | A, E | Avtryck med ytans namn först, så att en kaka aldrig gäller på en annan yta. Länken gäller en gång. Rad 773 och framåt blir rutter i etapp 5. |
| `apps/admin/lib/studio-admin-accounts.d.mts` | – | utgår | C | Typerna står i `scoutkonton.ts` |
| `apps/admin/lib/studio-admin-accounts.mjs` | `scoutkonton.ts` | bind om | C | Rad 68–112: inbjudan krockar aldrig med ett annat konto. API-nycklarna stryks. |
| `apps/admin/lib/studio-admin-api.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-admin-api.mjs` | `skydd.ts`, `kropp.ts`, `svar.ts` | skriv om | B | Rätten prövas vid varje anrop och igen i skrivningens transaktion. Kroppen får aldrig bära aktör eller session. Inget inre fel i svaret. |
| `apps/admin/lib/studio-admin-contract.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-admin-contract.mjs` | `skydd.ts`, `begaran.ts` | skriv om | B | Varje rutt anger sina sökfrågor. Allt annat nekas. |
| `apps/admin/lib/studio-error-log.mjs` | `fellogg.ts` | flytta | B | 300 tecken, 8 rader stack, orsaken med, inget känsligt |
| `apps/admin/lib/studio-native-auth-actions.d.mts` | – | utgår | C | |
| `apps/admin/lib/studio-native-auth-actions.mjs` | `inloggning.ts`, `lank.ts`, `forsok.ts` | bind om | C, A | Samma svar för fel lösenord, fel roll och oklar inbjudan. Begäran om nytt lösenord svarar alltid ja. Länk: 72 timmar för inbjudan, 2 för återställning. |
| `apps/admin/lib/studio-native-mail.mjs` | `mejl.ts` | bind om | C | Bara eget ursprung i länken, tio sekunders gräns, aldrig ett eget omförsök. Rollnamn och länkens väg blir argument. |
| `apps/admin/lib/studio-native-request.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-native-request.mjs` | `begaran.ts` | bind om | B | Fel värd, protokoll eller ursprung avvisas före sessionen. Sidlistan skickas in av appen. |
| `apps/admin/lib/studio-native-runtime.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-native-runtime.mjs` | `app.ts` | skriv om | B | Lat start som delas och görs om efter ett fel. 503 utan databas. Schemats nummer prövas av `grund/databas`. |
| `packages/studio-access/account-role.mjs` | `roller.ts` | skriv om | 0 | Okänd roll ger ingenting |
| `packages/studio-access/display-name.mjs` | `visningsnamn.ts` | flytta | B | NFC, inga styrtecken, högst 40 tecken |
| `packages/studio-access/server/account-credentials.mjs` | `konto.ts`, `inloggning.ts` | bind om | A, C | Namn och e-post för samma konto delar försökstak. Ett namn som hör till en öppen inbjudan loggar aldrig in någon annan. |
| `packages/studio-access/server/bo-auth-epoch.mjs` | `session.ts` | skriv om | A | Epoken höjs av databasens trigger. Koden jämför. |
| `packages/studio-access/server/craig-identity.mjs` | `losenord.ts` | skriv om | A | Konstant tid. Konto utan lösenord loggar aldrig in. |
| `packages/studio-access/studio-access-policy.d.mts` | – | utgår | 0 | |
| `packages/studio-access/studio-access-policy.mjs` | `roller.ts`, `scoutkonton.ts` | skriv om | 0, C | Okänd åtgärd nekas. Ingen byter sin egen roll eller tar bort sig själv. |
| `packages/studio-access/studio-native-auth.d.mts` | – | utgår | A | |
| `packages/studio-access/studio-native-auth.mjs` | `session.ts`, `kaka.ts` | skriv om | A | Roll, status och epok läses om vid varje anrop. Saknad, trasig eller dubbel kaka nekas utan databas. Databasfel är 503, aldrig utloggad. |
| `packages/studio-access/studio-scope.mjs` | `fel.ts` | skriv om | 0 | Säkra koder. Basklassen är `SakertFel` i `grund/databas`. |
| `services/game/player/player-profile.mjs` | `profil.ts`, `regler.ts` | bind om | C, B | Kroppen är exakt visningsnamn och språk. Båda ligger på kontot. |
| `services/game/player/player-surface.mjs` | `profil.ts` | bind om | C | 401, 403, 405, 413, 422 och 503. Saldot läses av ytan ur `grund/planbok`. |
| `services/game/public/player-account-rules.mjs` | `regler.ts` | flytta | B | Samma regler på sidan och på servern |
| `services/game/storage/async-player-auth.mjs` | `inloggning.ts`, `registrering.ts`, `session.ts`, `kaka.ts`, `forsok.ts`, `nat.ts` | bind om | C, A | Registrering är en transaktion. Samma svar när två tar samma namn samtidigt. Budget per nät. Partnernyckel, startlänk och Scoutkoppling stryks. |
| `services/game/storage/shared-command-auth.mjs` | `aktor.ts`, `kanal.ts` | skriv om | A | Rad 42–94: konto först, session sist, allt jämförs med första läsningen, avbrott prövas mellan läsningarna |

### Delas med planboken

| Gammal fil | Ny fil | Sätt | Del | Vad som är facit |
|---|---|---|---|---|
| `apps/admin/lib/studio-admin-data.d.mts` | – | utgår | C | |
| `apps/admin/lib/studio-admin-data.mjs` | `scoutkonton.ts` | skriv om | C | Rad 168–191: inte sig själv, inte den sista administratören. Rad 112–131 tas i steg 3. |

Ur steg 3:s rad `packages/storage/server/player-administration.mjs` tas rad 41–57 (lösenordsbytet) till `konton/spelarlosenord.ts`, del C.

**Lösa fall som andra steg skjuter hit:** `test/rooms/studio-game-commands.mjs:97` (lösenordsbyte för en spelare) till `konton/prov/spelarlosenord.test.ts`, del C. `test/storage/database-roles.mjs:370`, delen om konton och epok, till `konton/prov/aktor.test.ts`, del A.

### Provfiler

| Gammal fil | Ny plats | Sätt | Del |
|---|---|---|---|
| `apps/admin/test/access/partner-permission-matrix.test.mjs` | `bolag/prov/matris.test.ts` | bind om | E |
| `apps/admin/test/access/partner-session.test.mjs` | `konton/prov/session.test.ts`, `bolag/prov/krav.test.ts` | bind om | A, E |
| `apps/admin/test/access/partner-set-password.test.mjs` | `bolag/prov/aktivering.test.ts`, `konton/prov/lank.test.ts` | bind om | E, A |
| `apps/admin/test/navigation/workspace-surfaces.test.mjs` | `bolag/prov/behorighet.test.ts` | bind om | D |
| `apps/admin/test/operators/operator-admin-api.test.mjs` | `bolag/prov/{bolag,team}.test.ts` | bind om | D, E |
| `apps/admin/test/operators/operator-audit.test.mjs` | `bolag/prov/journal.test.ts` | bind om | D |
| `apps/admin/test/operators/partner-admin-workspace.test.mjs` | `bolag/prov/krav.test.ts`, `konton/prov/session.test.ts` | bind om | E, A |
| `apps/admin/test/operators/partner-team-api.test.mjs` | `bolag/prov/team.test.ts` | bind om | E |
| `test/access/partner-access-policy.mjs` | `bolag/prov/behorighet.test.ts` | flytta | D |
| `test/operators/partner-team-postgres.mjs` | `bolag/prov/samtidigt.test.ts` | bind om | E |
| `apps/admin/test/access/studio-access-policy.test.mjs` | `konton/prov/roller.test.ts` | bind om | B |
| `apps/admin/test/access/studio-native-auth.test.mjs` | `konton/prov/session.test.ts` | bind om | A |
| `apps/admin/test/access/studio-native-credentials.test.mjs` | `konton/prov/{inloggning,scoutkonton}.test.ts` | bind om | C |
| `apps/admin/test/access/studio-native-mail.test.mjs` | `konton/prov/mejl.test.ts` | flytta | C |
| `apps/admin/test/access/studio-native-request.test.mjs` | `konton/prov/begaran.test.ts` | bind om | B |
| `apps/admin/test/admin/studio-admin-api.test.mjs` | `konton/prov/skydd.test.ts` | bind om | B |
| `apps/admin/test/admin/studio-admin-contract.test.mjs` | `konton/prov/skydd.test.ts` | bind om | B |
| `apps/admin/test/storage/studio-native-runtime.test.mjs` | `konton/prov/app.test.ts` | bind om | B |
| `test/access/account-credentials.mjs` | `konton/prov/inloggning.test.ts` | bind om | C |
| `test/access/craig-login.mjs` | `konton/prov/inloggning.test.ts` | skriv om | C |
| `test/access/player-auth-limiter.mjs` | `konton/prov/forsok.test.ts` | bind om | C |
| `test/access/player-auth.mjs` | `konton/prov/{inloggning,kaka}.test.ts` | bind om | C, A |
| `test/access/player-password.mjs` | `konton/prov/spelarlosenord.test.ts` | bind om | C |
| `test/access/player-profile-api.mjs` | `konton/prov/profil.test.ts` | bind om | C |
| `test/access/player-registration.mjs` | `konton/prov/registrering.test.ts` | bind om | C |
| `test/access/player-signup.mjs` | `konton/prov/registrering.test.ts` | bind om | C |
| `test/access/studio-admin-accounts.mjs` | `konton/prov/scoutkonton.test.ts` | bind om | C |
| `test/access/studio-native-auth-actions.mjs` | `konton/prov/{inloggning,lank,forsok}.test.ts` | bind om | C, A |
| `test/rooms/shared-command-auth.mjs` | `konton/prov/aktor.test.ts` | bind om | A |
| `apps/admin/test/admin/studio-admin-data.test.mjs` | `konton/prov/scoutkonton.test.ts` | bind om | C |

### Beslut där listan lämnar ett val

| Val | Beslut | Skäl |
|---|---|---|
| Fel bolag: gamla provet kräver 403, okänt bolag 404 | Båda ger 404 `saknas`. 403 bara i det egna bolaget. | O1 säger nej utan ledtråd. Skillnaden visar i dag att ett avstängt bolag finns. Steg 5 räknar med samma svar. |
| Chefen får inte publicera, men chef och utvecklare är samma konto | Rutten anger vyn, och aktören bär den. Chefens rutter saknar rätten att publicera. | Beslutet är ett konto med två vyer utan spärr. U6 gäller alltså vyn, inte personen. |
| Roller som finns i databasen men inte delas ut | `chief` ger vyn Chef, `developer` vyn Utvecklare, `admin` båda. Bara `admin` går att dela ut nu. | Kolumnen har värdena. En okänd roll ger ingenting. |
| Bolagets administratör och andra administratörer | Får inte utse, sänka eller stänga av en annan administratör. Scout gör det. | Så är facit (rollen gick inte att delegera). |
| Bolagets läsare | Alla rätter som slutar på `.lasa`, utom hela journalen | Som dagens läsare. Publiceringarna i journalen får läsaren se. |
| Logga ut Scout och bolag | Raderar kontots alla sessionsrader. Spelaren bara sin egen. | Som i dag i sak. Epoken behövs inte för det när en session är en rad. |
| Ta bort ett Scoutkonto | Kontot stängs, länkar, sessioner och inloggningsnamn tas bort | Journalen pekar på kontots id. Namnet ska gå att bjuda in igen. En stängd spelare behåller sitt namn. |
| Ett försökstak i stället för två | Se tabellen nedan | Kontotypen är inte känd när försöket räknas. |
| Kakornas namn | `__Host-scout`, `__Host-bolag`, `__Host-spelare` | Webbläsaren kräver då själv Secure, hela sajten och ingen domän. |

| Tak | Högst | Fönster | Källa |
|---|---:|---|---|
| Inloggning per konto, namn och e-post delar | 10 fel | 15 min | I dag 12 på 10 min för spelare och 10 på 15 min för Scout |
| Inloggning per nät | 100 fel | 15 min | Bedömning. I dag 10 för Scout; det stänger ute spelare bakom samma nät |
| Nytt lösenord per konto | 3 | 15 min | Som i dag |
| Nytt lösenord och välj lösenord per nät | 10 | 15 min | Som i dag för välj, höjt för begäran |
| Registrering per nät | 20 skapade, 60 försök | 60 min | Som i dag; okänt nät delar 200 och 600 |
| Inbjudan per person | 5 | 60 min | Som i dag |

## 3. Dörrarna

### @scout/grund-konton

```ts
// ./regler (ren kod, får nå webbläsaren)
export type Yta = 'scout' | 'operator' | 'player';                       // samma ord som i sessions.surface
export type Roll = 'admin' | 'chief' | 'developer' | 'operator' | 'player';
export type Vy = 'chef' | 'utvecklare';
export type Ratt =
  | 'oversikt.lasa' | 'rapport.lasa' | 'rapport.lasa_alla' | 'journal.lasa' | 'publiceringar.lasa'
  | 'team.lasa' | 'team.bjud_in' | 'team.roll' | 'team.lage' | 'team.administrator'
  | 'bolag.lasa' | 'bolag.skapa' | 'bolag.andra' | 'bolag.lage' | 'bolag.tabort'
  | 'spel.lasa' | 'spel.lasa_alla' | 'spel.skapa' | 'spel.publicera' | 'spel.lage' | 'spel.adress' | 'spel.tabort'
  | 'scen.lasa' | 'scen.tilldela' | 'innehall.lasa' | 'innehall.skriva' | 'jobb.kopa' | 'person.radera'
  | 'konto.lasa' | 'konto.bjud_in' | 'konto.roll' | 'konto.tabort'
  | 'spelare.lasa' | 'spelare.losenord' | 'spelare.sparra'
  | 'skobevis.lasa';                                                    // vyn Chef; rutten bor i spelservern
export const RATTER: readonly Ratt[];
export function ytaFor(roll: unknown): Yta | null;
export function vyerFor(roll: unknown): readonly Vy[];                   // rollvalet efter inloggning
export function scoutHarRatt(roll: unknown, vy: unknown, ratt: unknown): boolean;
export const LOSENORD: { player: { min: 12; max: 128 }; personal: { min: 8; max: 128 } };
export function normaliseraNamn(varde: unknown): string;
export function kontobrist(namn: string, losenord: string): 'namn' | 'losenord' | null;
export function normaliseraEpost(varde: unknown): string | null;
export function visningsnamn(varde: unknown): string | null;
export type Sprak = 'en' | 'sv';
export function lasProfil(varde: unknown): { visningsnamn: string; sprak: Sprak } | null;

// . (servern)
export type KontoFelKod =
  | 'felformad'      // 400
  | 'ej_inloggad'    // 401
  | 'nekad'          // 403
  | 'saknas'         // 404
  | 'fel_metod'      // 405
  | 'inaktuell' | 'upptaget' | 'sista_admin' | 'stangt'   // 409
  | 'for_stor'       // 413
  | 'fel_typ'        // 415
  | 'ogiltigt'       // 422
  | 'for_manga'      // 429, med Retry-After
  | 'lagring';       // 503
export class KontoFel extends SakertFel { declare readonly kod: KontoFelKod; readonly vanta?: number }   // SakertFel ur grund/databas

type Grund = { readonly kontoId: string; readonly namn: string; readonly session: string; readonly epok: number;
  readonly gallerTill: Date; readonly begaran: string };                 // session är avtrycket, aldrig nyckeln
export type ScoutAktor = Grund & { readonly slag: 'scout'; readonly roll: Roll; readonly vy: Vy };
export type BolagsAktor = Grund & { readonly slag: 'operator' };
export type SpelarAktor = Grund & { readonly slag: 'player' };
export type Aktor = ScoutAktor | BolagsAktor | SpelarAktor;
/** Den som väljer lösenord med en länk har ingen session. Kan bara stå i journalen. */
export type Lankaktor = { readonly slag: 'lank'; readonly kontoId: string; readonly begaran: string };

export type Mejl = { skicka(brev: Brev): Promise<{ skickat: boolean }> };
export type Brev = { till: string; slag: 'invite' | 'reset'; lank: string; mottagare: 'scout' | 'operator';
  bolag?: string; roll?: string };
export function skapaMejl(val: { nyckel: string; avsandare: string; ursprung: string; lankvag: string;
  hamta?: typeof fetch }): Mejl;

export type App = { readonly ursprung: string };                         // resten syns inte utanför paketet
export function skapaApp(val: { ursprung: string; pool: () => Promise<Databaspool>; mejl: Mejl | null; lankvag: string;
  sidor: readonly { vag: string; sok: readonly string[] }[]; klientadress: (begaran: Request) => string | null;
  klocka?: () => Date; logg?: (rad: string) => void }): App;

export type Krav<Y extends Yta, I> = {
  slag: 'las' | 'skriv';
  sok?: readonly string[];                   // tillåtna sökfrågor; allt annat nekas
  indata?: (ra: unknown) => I | null;        // saknas den nekas en kropp; null ger 422
  storst?: number;                           // 64 KB om inget sägs
  tak?: 'inbjudan';                          // räknas innan transaktionen öppnas
} & (Y extends 'scout' ? { yta: Y; vy: Vy | 'valfri'; ratt: Ratt } : { yta: Y });   // valfri: kontots första vy, för rollvalet
export type Anrop<A, I> = { aktor: A; indata: I; sok: URLSearchParams; delar: Readonly<Record<string, string>>;
  tx: Tx; nu: Date; begaran: string };
export type Svar = { readonly status: number };                          // byggs bara av svar() och filsvar()
export function svar(status: number, data: unknown, val?: { kakor?: readonly string[] }): Svar;
export function filsvar(farligt: Response): Svar;                        // filutlämningen i steg 5
export type Rutt = (begaran: Request, sammanhang: { params: Promise<Record<string, string>> }) => Promise<Response>;
/** Returnerar gor en funktion körs den efter commit och ger svaret. Så går mejl. */
export function skyddad<Y extends Yta, I = undefined>(app: App, krav: Krav<Y, I>,
  gor: (a: Anrop<AktorFor<Y>, I>) => Promise<Svar | (() => Promise<Svar>)>): Rutt;
export function oppen<I = undefined>(app: App, krav: { slag: 'las' | 'skriv'; sok?: readonly string[];
  indata?: (ra: unknown) => I | null; storst?: number }, gor: (a: { indata: I; sok: URLSearchParams;
  delar: Readonly<Record<string, string>>; begaran: Request; nu: Date }) => Promise<Svar>): Rutt;
/** Med las hämtas sidans data i samma ögonblicksbild som prövningen. tx är den läsande transaktionen. */
export function provaSida<Y extends Yta, T = undefined>(app: App, krav: { yta: Y; vy?: Vy }, sida: { huvuden: Headers; vag: string },
  las?: (tx: Tx, aktor: AktorFor<Y>) => Promise<T>): Promise<{ aktor: AktorFor<Y>; data: T } | { nej: 'logga_in' | 'nekad' | 'fel' }>;

export function lasOmAktor(db: Tx | Las, aktor: Aktor, val?: { ensamt?: boolean; avbryt?: AbortSignal }): Promise<void>;
export function kravOmlast(db: Tx | Las, aktor: Aktor): void;            // kastar om omläsningen saknas

export function loggaIn(app: App, u: { namn: string; losenord: string; ytor: readonly Yta[]; begaran: Request }): Promise<Svar>;   // { yta, vyer }
export function loggaUt(app: App, u: { yta: Yta; begaran: Request }): Promise<Svar>;   // bara den ytans kaka
export function begarNyttLosenord(app: App, u: { namn: string; begaran: Request }): Promise<Svar>;
/** Passar skapaSpelare i @scout/grund-planbok/konto. Ytan skickar in den, eftersom konton inte får läsa planboken. */
export type SkapaSpelare = (tx: Tx, ny: { spelarId: string; bolagId: string; namnnyckel: string; epost: string | null;
  visningsnamn: string; sprak: string; losenord: { salt: string; hash: string }; aktorId: string | null }) =>
  Promise<{ spelarId: string; skapad: boolean }>;
export function registreraSpelare(app: App, u: { namn: string; losenord: string; sprak: Sprak; bolagId: string;
  begaran: Request }, skapa: SkapaSpelare): Promise<Svar>;               // spelare och session i en transaktion

export type Journalskrivare = (tx: Tx, rad: Journalrad) => Promise<void>;   // grund/bolag har den enda
export type Journalrad = { operatorId: string | null; aktor: Aktor | Lankaktor; handling: string; slag: string; id: string;
  fore: number | null; efter: number | null; detalj: object; requestId: string };
export type Konto = { id: string; roll: Roll; status: 'active' | 'blocked' | 'closed'; visningsnamn: string; klart: boolean };
export function lasScoutkonton(db: Las, aktor: ScoutAktor): Promise<readonly (Konto & { epost: string | null })[]>;
export function bjudInScout(tx: Tx, aktor: ScoutAktor, u: { epost: string; roll: Roll }, journal: Journalskrivare): Promise<Brev>;
export function skickaOm(tx: Tx, aktor: ScoutAktor, u: { kontoId: string }, journal: Journalskrivare): Promise<Brev>;
export function bytRoll(tx: Tx, aktor: ScoutAktor, u: { kontoId: string; roll: Roll }, journal: Journalskrivare): Promise<void>;
export function taBortScout(tx: Tx, aktor: ScoutAktor, u: { kontoId: string }, journal: Journalskrivare): Promise<void>;
export function sattSpelarlosenord(tx: Tx, aktor: ScoutAktor, u: { kontoId: string; losenord: string; skal: string },
  journal: Journalskrivare): Promise<void>;
export function lasEgenProfil(db: Las, aktor: SpelarAktor): Promise<{ namn: string; visningsnamn: string; sprak: Sprak }>;
export function sparaProfil(tx: Tx, aktor: SpelarAktor, u: { visningsnamn: string; sprak: Sprak }): Promise<void>;
/** Spelarens rätt att läsa sina egna pengar. Kastar om aktören inte lästs ur en session i samma transaktion. */
export function egetBevis(tx: Tx, aktor: SpelarAktor): Lasbevis;

/** Spelarlistan och pengajournalen bär bara id:n. Ytan hämtar namnen här, med samma bevis (spelare.lasa, team.lasa eller journal.lasa). */
export function kontonamn(tx: Tx, bevis: Lasbevis, ids: readonly string[]):
  Promise<ReadonlyMap<string, { visningsnamn: string; namn: string | null }>>;
export function sokSpelare(db: Las, aktor: ScoutAktor, u: { text: string; antal: number }): Promise<readonly string[]>;   // id:n

// Bara för grund/bolag. LAS-MIG.md säger det.
export function hittaKonto(db: Las, sok: { id: string } | { namn: string }): Promise<Konto | null>;
/** Visningsnamnet är "Inbjuden" tills personen valt ett eget: databasen kräver 2 till 40 tecken. */
export function skapaInbjudet(tx: Tx, u: { epost: string; roll: 'admin' | 'operator'; skapadAv: string; nu: Date }):
  Promise<{ konto: Konto; lank: string }>;
export function valjMedLank(app: App, u: { nyckel: string; losenord: string; ytor: readonly Yta[]; begaran: Request },
  efter: (tx: Tx, konto: Konto, nu: Date) => Promise<void>): Promise<Svar>;   // efter är obligatorisk

// ./kanal (spelservern läser bara den här dörren)
export type { Aktor, SpelarAktor, ScoutAktor };
export type Kanal = { pool: Databaspool; ursprung: string; klocka?: () => Date; logg?: (rad: string) => void };
export function lasSession<Y extends Yta>(db: Las, huvuden: Headers, val: { nu: Date } & (Y extends 'scout' ? { yta: Y; vy: Vy } : { yta: Y })):
  Promise<AktorFor<Y> | null>;                                           // vyn krävs för Scout: aktören bär den
/** Efter bordets och spelarnas lås. Konto delat, sedan session. false: återkallad. Databasfel kastas. */
export function provaUnderLas(tx: Tx, aktor: Aktor, val?: { avbryt?: AbortSignal }): Promise<boolean>;
/** Samma prövning utan lås, för en kanal som står öppen. */
export function gallerAnnu(db: Las, aktor: Aktor): Promise<boolean>;
export type Kanalkrav = { yta: 'player' } | { yta: 'scout'; vy: Vy; ratt: Ratt };
export type Verk = (begaran: Request) => Promise<Response>;
export function skyddad<K extends Kanalkrav>(kanal: Kanal, krav: K,
  gor: (aktor: AktorFor<K['yta']>, begaran: Request) => Promise<Response>): Verk;
export function oppen(gor: Verk): Verk;
```

`AktorFor<Y>` är den gren av `Aktor` som hör till ytan. `Databaspool`, `Tx` och `Las` kommer ur `grund/databas`.

```ts
// @scout/prov-fixtur/aktor (filen prov/fixtur/aktor.ts, del A). Steg 5 till 7 behöver en riktig aktör, och
// publiceringens prov får inte läsa grund/konton.
export type Provperson = keyof Fixturid['konton'] | keyof Fixturid['spelare'];
export function provaktor(db: { som(roll: Roll): Databaspool }, vem: Provperson, val?: { vy?: Vy }):
  Promise<{ aktor: Aktor; huvuden: Headers }>;                           // loggar in på riktigt som webb
```

Ett fel till användaren är alltid ett `SakertFel`: `svar.ts` och `./kanal` skickar dess `kod` och `status`. Ett databasfel går först genom `saktDatabasfel`. Allt annat blir 503 med koden `lagring`.

**Reglerna bakom dörren**

- **Rutten väljer ytan, inte kakan.** En rutt läser bara sin egen ytas kaka. En ogiltig Scoutkaka faller därför aldrig tillbaka på en annan inloggning. Två likadana kakor i samma anrop nekas utan databas.
- **En läsning** går i en skrivskyddad ögonblicksbild. Sessionen läses i samma bild, så omläsningen är redan gjord.
- **En skrivning** öppnas av `skyddad()`, som inte tar några lås själv. Funktionen i domänen tar bolagets lås först och anropar sedan `lasOmAktor()`. Saknas omläsningen när `gor` är klar rullar `skyddad()` tillbaka allt och svarar 503. Ett glömt anrop syns alltså i första provet.
- **`lasOmAktor()`** låser kontot delat, sedan sessionen delat, och jämför roll, status, epok, utgång och ägare med första läsningen. `ensamt` används när kommandot skriver i det egna kontot. Annars fastnar två samtidiga profilbyten i varandra när båda vill höja sitt lås.
- **Kommandon i kanalen** öppnar sin transaktion i spelbordet, så `skyddad()` i `./kanal` kan inte rulla tillbaka i efterhand. Skyddet är koordinatorns port `behorig`, som bara släpper igenom `true` före kvitto och pengar. Steg 7 fyller den med `provaUnderLas()`.
- **Försök räknas utanför transaktionen,** före lösenordsprovet, och lämnas tillbaka när det gick bra. En tillbakarullad inloggning kan då aldrig ge fler gissningar. Räkningen får aldrig göras inne i en öppen transaktion: den skulle vänta på en andra anslutning, och på det globala låset.
- **Lösenordet räknas ut innan en anslutning lånas.** Kontots avtryck jämförs igen i transaktionen som skriver sessionen.
- **`last_used_at` skrivs bara när sessionen skapas.** Spelservern har kolumnrätten för låsets skull, inte för att skriva.
- **Ett `Brev` bär länkens nyckel.** Det går bara till `Mejl`, aldrig till ett svar eller en logg.
- **SQL räknar alltid upp kolumnerna.** `SELECT *` faller för de roller som inte får läsa lösenord.
- **`egetBevis(tx, aktor)`** ger spelaren ett `Lasbevis` för sina egna rader. `utfardaLasbevis` importeras ur `@scout/grund-databas/utfarda`, och regeln `dorrar` i `granser.json` släpper bara in konton och bolag där.

**Äger:** `identity.accounts`, `identity.account_logins`, `identity.account_tokens`, `identity.sessions`, `identity.login_attempts`.

### @scout/grund-bolag

```ts
// ./slug (ren kod)
export const UPPTAGNA: readonly string[];
export function arBolagsslug(varde: unknown): varde is string;
export function begartBolag(varden: readonly string[]): string | null | undefined;   // undefined: inget valt, null: nej

// ./behorighet (ren kod)
export type Bolagsroll = 'admin' | 'member';
export type Bolagsvy = 'oversikt' | 'spel' | 'scener' | 'rapport' | 'team';
export const VYNS_RATT: Readonly<Record<Bolagsvy, Ratt>>;
export function bolagsrollHarRatt(roll: unknown, ratt: unknown): boolean;
export type Teamhandling = 'bjud_in' | 'roll' | 'avstang' | 'slapp_in';
export function farAndraMedlem(vem: { roll: Bolagsroll } | 'scout', mal: { roll: Bolagsroll; sigSjalv: boolean },
  handling: Teamhandling, nyRoll?: Bolagsroll): boolean;

// . (servern)
export type { Aktor, ScoutAktor, BolagsAktor, Ratt };                    // vidare ur grund/konton, för publiceringen
export type BolagsFelKod = 'saknas' /* 404 */ | 'nekad' /* 403 */ | 'inaktuell' | 'sista_admin' | 'finns'
  | 'adress_upptagen' | 'borttaget' /* 409 */ | 'ogiltigt' /* 422 */ | 'lagring' /* 503 */;
export class BolagsFel extends SakertFel { declare readonly kod: BolagsFelKod }

export type Bolag = { id: string; slug: string; namn: string; lage: 'active' | 'suspended' | 'removed'; hus: boolean;
  valuta: string; revision: number };
export function lasBolagEnsam(tx: Tx, operatorId: string): Promise<Bolag | null>;            // låset hålls till commit
export function lasBolagDelat(tx: Tx, operatorIds: readonly string[]): Promise<readonly Bolag[]>;   // sorterar själv
export function hittaBolag(db: Las, sok: { id: string } | { slug: string } | { hus: true }): Promise<Bolag | null>;
export function lasBolag(db: Las, ids: readonly string[]): Promise<ReadonlyMap<string, Bolag>>;    // tillträdet i steg 7
export function lasBolagen(db: Las, aktor: ScoutAktor): Promise<readonly Bolag[]>;
export function minaBolag(db: Las, aktor: BolagsAktor): Promise<readonly (Bolag & { roll: Bolagsroll })[]>;
export function skapaBolag(tx: Tx, aktor: ScoutAktor, u: { slug: string; namn: string; valuta: string; requestId: string }): Promise<Bolag>;
export function andraBolag(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; namn: string; expectedRevision: number;
  requestId: string }): Promise<Bolag>;
export function sattBolagslage(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; lage: 'active' | 'suspended';
  expectedRevision: number; requestId: string }): Promise<Bolag>;
export const BORTTAGNING_BEHALLER: readonly ['journal', 'ledger', 'publiceringar'];

/** Läser om aktören, medlemskapet och bolagets läge. I en skrivning ska bolagets lås redan vara taget.
 *  Ger beviset som läsdörrarna kräver. operatorId null betyder alla bolag och går bara för Scout. */
export function kravBehorighet(tx: Tx, aktor: Aktor, operatorId: string | null, ratt: Ratt): Promise<Lasbevis>;
export function bolagBakom(tx: Tx, aktor: Aktor, slug: string, ratt: Ratt): Promise<{ bolag: Bolag; bevis: Lasbevis }>;

export type Medlem = { kontoId: string; visningsnamn: string; roll: Bolagsroll; lage: 'invited' | 'active' | 'suspended';
  revision: number; far: readonly Teamhandling[] };
export function lasTeam(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Medlem[]>;
export function bjudIn(tx: Tx, aktor: Aktor, u: { operatorId: string; epost: string; roll: Bolagsroll; requestId: string }):
  Promise<Brev | null>;                                                  // null: ett aktivt konto fanns. En öppen inbjudan får en ny länk
export function bytMedlemsroll(tx: Tx, aktor: Aktor, u: Medlemsval & { roll: Bolagsroll }): Promise<Medlem>;
export function sattMedlemslage(tx: Tx, aktor: Aktor, u: Medlemsval & { lage: 'active' | 'suspended' }): Promise<Medlem>;
export type Medlemsval = { operatorId: string; kontoId: string; expectedRevision: number; requestId: string };
/** Den enda vägen att välja lösenord med länk, för alla konton. Aktiverar också medlemskapen. */
export function valjLosenord(app: App, u: { nyckel: string; losenord: string; begaran: Request }): Promise<Svar>;

export type Handling =                                                   // engelska, som övriga värden i databasen
  | 'operator.created' | 'operator.updated' | 'operator.suspended' | 'operator.activated' | 'operator.removed'
  | 'member.invited' | 'member.added' | 'member.role' | 'member.suspended' | 'member.reactivated' | 'member.activated'
  | 'account.invited' | 'account.link_sent' | 'account.role' | 'account.removed'
  | 'player.created' | 'player.blocked' | 'player.unblocked' | 'player.closed' | 'player.password'
  | 'game.created' | 'game.published' | 'game.opened' | 'game.paused' | 'game.address' | 'game.renamed' | 'game.removed'
  | 'scene.assigned' | 'scene.revoked' | 'person.erased';
export const JOURNALHANDLINGAR: readonly Handling[];
export const skrivJournal: Journalskrivare;                              // okänd handling kastar
export type Journalpost = { nr: number; vid: Date; operatorId: string | null; aktorId: string; handling: Handling; slag: string;
  id: string; fore: number | null; efter: number | null; detalj: object };
export function lasJournal(tx: Tx, aktor: Aktor, u: { operatorId: string | null; urval: 'allt' | 'publiceringar';
  antal?: number; fore?: number }): Promise<{ rader: readonly Journalpost[]; nasta: number | null }>;

// ./borttagning (läses bara av grund/publicering, som tar bort bolagets spel i samma transaktion)
export function taBortBolag(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; namn: string; expectedRevision: number;
  requestId: string }): Promise<void>;
```

**Reglerna bakom dörren**

- **Bolagslåset** är ett transaktionslås i databasen, `pg_advisory_xact_lock(1, hashtext(id))`, inte ett radlås. Klass 1 är bolagens, klass 2 Scouts konton; se låsklasserna i `dorrar.md`. Då behöver varken spelservern eller studion rätt att ändra i `operators`. Raden läses efter låset.
- **Scouts konton** har ett eget lås av samma slag. Det tas först i varje ändring av ett Scoutkonto. Annars kan två administratörer som tar bort varandra låsa fast sig, eller båda lyckas.
- **Vem får vad.** Bolagets administratör: allt i sitt bolag utom att röra andra administratörer. Läsaren: bara läsa. Scouts vy Chef: bolag, team, konton, spelare, rapporter, öppna, pausa och ta bort spel, tilldela scener. Scouts vy Utvecklare: innehåll, scener, skapa och publicera spel, byta adress, tilldela scener. Chefens vy publicerar aldrig.
- **Tilldelningen** görs av utvecklaren när scenen läggs ut, till ett eller flera bolag. Chefens lista visar tilldelningarna, tar bort dem och har *Lägg till* tills studions steg 5 finns (etapp 6). Rätten `scen.tilldela` står därför kvar i båda vyerna: chefen använder den för *Lägg till* och för återkallandet.
- **`kravBehorighet` läser `operator_memberships` bara för en bolagsaktör.** Rollen `studio` får inte läsa tabellen, och där finns bara Scoutaktörer.
- **Prövningen lämnar ett kvitto.** `kravBehorighet` och `bolagBakom` ger ett `Lasbevis` för exakt det bolaget och den rätten. Allt som visar pengar eller namn på spelare kräver det, så en glömd prövning blir ett typfel. Omfånget "alla bolag" ges bara åt Scout.
- **`taBortBolag` står inte i huvuddörren.** Ett bolag som togs bort ensamt skulle lämna öppna spel. Ytan anropar `taBortBolagMedSpel` i `grund/publicering`, som tar bolagslåset, prövar kvittot, tar bort spelen och sist bolaget, i en transaktion.
- **`UPPTAGNA` innehåller varje adress en sida har:** `chef`, `spelbolag`, `logga-in`, `studio`, `lobby`, `api`, `profil`, `historik`, `shared-room`, `_next`.
- **Aktivering tar inget bolagslås** (Bedömning). Den kan bara göra administratörerna fler, så skyddet av den sista går inte att bryta. Raden ändras bara om den står på `invited`.
- **Handlingarna för spelare** (`player.created`, `player.blocked`, `player.unblocked`, `player.closed`) skrivs av databasfunktionerna i steg 3. Ett prov läser funktionernas text och kräver att varje handling finns i listan.
- **Journalens klass** (scout, bolag, länk) och vyn läggs i `detail`, eftersom tabellen saknar kolumn. E-post står alltid maskad.

**Äger:** `identity.operators`, `identity.operator_memberships`, `identity.journal`.

### Låsordningen i steget

| Transaktion | Först | Eget konto | Egen session | Sedan |
|---|---|---|---|---|
| Kommando vid bordet (steg 6 och 7) | Bord, spelare, revisionskedjans lås. Bolagen delat tillkommer först i steg 8 | Delat | Delat | Pengar och bord |
| Bolag och team | Bolaget ensamt | Delat | Delat | Målkontot delat, medlemsraden |
| Scoutkonto | Scoutkontonas lås | Delat | Delat | Målkontot ensamt |
| Spelarens lösenord | – | Delat | Delat | Målkontot ensamt |
| Spärra spelare (funktionen i steg 3) | Spelaren | Delat, taget av funktionen | Delat, efter funktionen | Spelarens konto ensamt (före sessionen), journalen |
| Ta bort bolag (steg 5) | Bolaget ensamt | Delat | Delat | Bolagets spel, bolagets rad |
| Egen profil | – | Ensamt | Delat | Samma rad |
| Välj lösenord med länk | – | Kontot ensamt | – | Medlemsraderna |
| Logga in | – | Kontot delat | Ny rad | – |

- "Ensamt" på ett konto är `FOR NO KEY UPDATE`, så att en ny rad som pekar på kontot inte behöver vänta.
- Aktörens konto låses alltid delat och före målkontot. Då kan samma administratör spärra en spelare och byta spelarens lösenord samtidigt utan att de två väntar på varandra.
- Ingen transaktion låser en session och väntar sedan på ett konto. Därför är undantaget för spärrningen ofarligt.

### Det steget behöver av andra

| Paket | Räknar med | Används av |
|---|---|---|
| `grund/databas` (steg 1) | `Tx` och `Las` med `query<R>(sql, varden?)`. `Tx.lage` säger om transaktionen skriver | Alla |
| `grund/databas` | `transaktion(pool, arbete, { lage?: 'skriv' \| 'las'; granser?; globalaLas? })`. Förvalet är utan globalt lås. Avbrott prövas i `lasOmAktor`, inte i transaktionen | Alla |
| `grund/databas` | `saktDatabasfel(fel): Lagringsfel`. Upptaget namn är `kod: 'konflikt'` med `regel: 'account_logins_pkey'`. Basklassen `SakertFel` med `kod` och `status` | A, C, D, E |
| `grund/databas` | `kravSchema(fragare, versioner)` vid start | B |
| `grund/databas` och `/utfarda` | `Lasbevis` och `utfardaLasbevis(tx, omfang, ratt)` | A, E |
| `grund/databas` | `hashaLosenord` och `stammerLosenord`. Första kontot skrivs med samma funktion, så formen stämmer av sig själv | A |
| `grund/planbok/konto` (steg 3) | `skapaSpelare(tx, ny)`, som anropar `play.create_player`: konto, namn, spelare, startkredit och journalrad. Inget argument för belopp. Den kastar `SpelarkontoFel` med samma ord som här: `upptaget`, `saknas`. Ytan skickar in funktionen. | C |
| `play.set_player_status` (steg 3) | Spärra, öppna och stänga. Skriver själv journalraden. Epoken höjs genom triggern, så sessionerna slutar gälla. | – |
| `prov/databas`, `prov/fixtur` (steg 1) | `nyProvdatabas(t).som(roll)`, en ny pool per anrop, mot PostgreSQL 18. Fixturen har ett avstängt bolag, ett avstängt medlemskap, och `PROVLOSENORD` och `INLOGGNING` i dörren. | A, C, D, E |
| `grund/slump`, spelkärnan (steg 2) | Behövs inte. Nycklar är `randomBytes` och `randomUUID`. | – |

**Avgjort i `dorrar.md`:** steg 3:s klass heter `SpelarkontoFel`. Steg 7 använder `provaUnderLas(tx, aktor)`, som tar hela aktören, eftersom epok, roll och utgång ska jämföras med första läsningen.

## 4. Proven

### Gamla prov

| Gammal provfil | Fall i dag | Tas in | Rader som tas in | Resten |
|---|---:|---:|---|---|
| `partner-permission-matrix` | 7 | 4 | 230, 261, 292, 314 | 280 till steg 5; 200, 214 till etapp 5 |
| `partner-session` | 24 | 5 | 154, 174, 199, 221, 262 | 639, 665, 696, 702 till steg 5; 15 stryks |
| `partner-set-password` | 6 | 5 | 163, 195, 221, 235, 255 | 272 till etapp 5 |
| `workspace-surfaces` | 7 | 1 | 25 | 6, 57, 70, 103 till etapp 5 med sidorna; 33, 88 stryks |
| `operator-admin-api` | 12 | 9 | 54, 73, 100, 120, 132, 154, 176, 236, 247 | 218 täcks av `skydd.test.ts`; 189, 206 stryks |
| `operator-audit` | 7 | 5 | 15, 33, 47, 57, 65 | 96, 99 till steg 5 |
| `partner-admin-workspace` | 17 | 12 | 94, 131, 143, 157, 171, 185, 206, 217, 239, 266, 279, 353 | 310, 343 till steg 5; 113, 365 till etapp 5; 227 stryks |
| `partner-team-api` | 12 | 11 | alla utom 420 | 420 till steg 5 |
| `test/access/partner-access-policy` | 14 | 13 | alla utom 85 | 85 stryks |
| `partner-team-postgres` | 1 med 10 kontroller | 9 egna fall | alla kontroller utom 195 | 195 faller: aktiveringen är en transaktion och behöver ingen kompensation |
| `studio-access-policy` | 4 | 3 | 34, 53, 65 | 9 stryks |
| `studio-native-auth` | 21 | 16 | 124, 132, 139, 145, 151, 163, 190, 204, 217, 229, 241, 259, 301, 322, 337, 352 | 11, 31, 171, 272, 284 stryks med signerade kakor |
| `studio-native-credentials` | 11 | 8 | 46, 69, 83, 99, 108, 147, 168, 269 | 132, 230, 250 stryks |
| `studio-native-mail` | 7 | 7 | alla | – |
| `studio-native-request` | 28 | 13 | 55, 72, 84, 104, 145, 153, 166, 337, 378, 406, 429, 441, 485 | 15 stryks |
| `studio-admin-api` | 22 | 13 | 12, 67, 75, 82, 91, 106, 113, 125, 142, 162, 188, 194, 208 | 285, 302, 316 till etapp 5, steg 1 (förarbete före transaktionen, som den första uppladdningen behöver); 6 stryks |
| `studio-admin-contract` | 6 | 4 | 22, 39, 56, 88 | 9, 81 stryks; de verkliga adresserna i etapp 5 |
| `studio-native-runtime` | 20 | 6 | 62, 101, 139, 204, 221, 312 | 211 till `grund/databas/prov` om steg 1 saknar det; 174, 185, 193 till etapp 5; 10 stryks |
| `account-credentials` | 10 | 4 | 54, 71, 255, 286 | 6 stryks |
| `craig-login` | 0, bara kontroller | 5 nya | skrivs som `test()` | – |
| `player-auth-limiter` | 2 | 2 | 28, 50 | – |
| `player-auth` | 0, bara kontroller | 8 nya | skrivs som `test()` | Partnersessionerna stryks |
| `player-password` | 3 | 2 | 19, 37 | 54 stryks |
| `player-profile-api` | 4 | 2 | 48, 85 | 71, 94 stryks |
| `player-registration` | 9 | 4 | 40, 73, 90, 131 | 140 till steg 7; 191, 208, 225, 252 till etapp 5 |
| `player-signup` | 2 | 1 | 8 | 48 stryks |
| `studio-admin-accounts` | 16 | 6 | 46, 57, 63, 79, 91, 102 | 10 stryks |
| `studio-native-auth-actions` | 20 | 16 | alla utom de fyra till höger | 122, 176, 188, 224 stryks |
| `shared-command-auth` | 19 | 13 | 72, 115, 129, 142, 151, 160, 181, 191, 206, 223, 234, 240, 285 | 84, 95, 106, 171, 255, 265 stryks |
| `studio-admin-data` | 16 | 1 | 136 | 146, 220 i steg 3; 13 stryks |

- Proven körs med den databasroll som ska köra koden: `webb`, och `spelserver` för `./kanal`. Aldrig med ägaren. Annars syns en saknad rättighet först i drift.
- Kravet på kakan i `test/access/vercel-frontend-origin.mjs` (steg 7) tas in i `kaka.test.ts` redan här: HttpOnly, Secure, hela sajten och ingen domän.
- Att saldo och runda är orörda vid lösenordsbyte läses med SQL i provet, eftersom konton inte får läsa planboken.
- Ordningen per fil: flytta fallet, se det grönt mot ny kod, skriv sedan om det i TypeScript.

### Nya prov

**S** betyder att provet ska ses falla en gång när skyddet tas bort. PR-texten säger vilket skydd det var.

| Krav | Prov |
|---|---|
| I1 | **S** Byte av roll, lösenord och status stänger var för sig kontots sessioner vid nästa anrop. Andra kontons sessioner lever. Tas epokens trigger bort ska alla tre falla. |
| I1 | **S** Två anslutningar: en utloggning väntar på ett pågående kommando, kommandot går klart och nästa nekas. |
| I2 | **S** Varje kaka provas mot varje annan yta: sex nekade fall. Samma nyckel med fel ytas avtryck hittar ingen rad. |
| I2 | Databasen innehåller aldrig en nyckel ur en kaka eller en länk, bara avtrycket. |
| I3 | **S** Tolv samtidiga gissningar från två anslutningar ger högst tio prövningar. En tillbakarullad inloggning räknas ändå. Taket finns kvar efter omstart. |
| I3 | Okänt konto, fel lösenord, oklar inbjudan, spärrat konto och fel yta ger samma kod, samma text och en lösenordsberäkning var. |
| I3 | Utgångna rader i `login_attempts` städas av två samtidiga anrop utan att de låser fast sig. Databasfel nekar. |
| I4 | **S** Två anslutningar tar samma namn samtidigt som spelare, bolagskonto och Scoutkonto, i alla par: en vinner, den andra får `upptaget` utan databastext. |
| I5 | **S** Länken: två samtidiga försök ger ett bytt lösenord. Utgången, använd, ersatt och okänd länk ger samma svar. Fel yta förbrukar inte länken. |
| I5 | **S** Mejl skickas aldrig när transaktionen rullas tillbaka. Ett misslyckat mejl ändrar inget och sägs i svaret. |
| I6 | **S** Ett nekat fall per rad: fel värd, fel vidarebefordrad värd, http, främmande ursprung, annan sajt, okänd sökfråga, `%` i vägen, fel metod. Inget av dem når databasen. |
| Regel 6 | **S** En skrivande rutt som aldrig läser om aktören rullas tillbaka och ger 503. |
| Regel 6 | **S** `kravOmlast()` nekar en hemgjord aktör med rätt fält, och en aktör som lästs om i en annan transaktion. |
| Regel 6 | Omläsningen och sessionens läsning körs med alla tre rollerna: `webb`, `studio` och `spelserver`. Saknar en roll en kolumn faller provet. |
| Lås | **S** Samma administratör spärrar en spelare och byter spelarens lösenord från två anslutningar, i båda ordningarna och med spelarens id både lägre och högre: båda blir klara. Ligger i `grund/planbok/prov/kontolas.test.ts`. |
| Kroppen | Tak, trasig UTF-8, fel typ, lista i stället för objekt, okänt fält, och fält som `aktor`, `roll` och `session`. |
| Svar | Ett kastat fel med SQL, adress eller nyckel i texten kommer aldrig ut i svar eller logg. |
| Spelserver | **S** Rollerna `spelserver` och `studio` kan ta delat lås på `accounts` och `sessions` med rätt på en enda kolumn, men nekas läsa `password_salt`, `password_hash` och `account_tokens`, och nekas ändra roll, status och epok. |
| Första kontot | Kontot som `installera.ts` skapar kan logga in. |
| Scoutkonton | **S** Två administratörer tar bort varandra samtidigt: en är kvar, ingen låser fast sig. Ingen byter sin egen roll eller tar bort sig själv. |
| Registrering | **S** Fel efter att spelaren skapats: varken konto, namn, spelare, startkredit eller session finns kvar. Avstängt, borttaget och okänt bolag ger samma nej. `skapad: false` loggar aldrig in någon. |
| Registrering | Hela kedjan med plånbokens riktiga funktion provas i `grund/planbok/prov/registrering.test.ts`, eftersom provet i konton inte får läsa planboken. |
| Profil | **S** Två samtidiga byten av samma profil blir klara utan låsning. |
| B1 | **S** Matrisen: varje roll mot varje rätt, med en rad per rätt. En ny rätt utan rad fäller provet. Okänd rätt och okänd roll nekas. |
| B2 | **S** Två administratörer sänks samtidigt av Scout: en är kvar. Detsamma för avstängning. Bolagets administratör kan inte röra en annan administratör eller sig själv. |
| B3 | **S** Två skrivningar med samma revision, för bolag och för medlem: en vinner, en får `inaktuell`, en journalrad. |
| B4 | **S** Ett fel i journalen rullar tillbaka varje skrivande funktion i båda paketen. En tabell över funktionerna, så att en ny utan rad fäller provet. |
| B4 | `UPDATE` och `DELETE` på `journal` nekas för `webb` och `studio`. Okänd handling kastar. |
| B5 | **S** `admin` når alla bolag i båda vyerna. `chief` och `developer` bara i sin vy. En påhittad roll får ingenting. Vyn Chef nekas `spel.publicera`. |
| O1 | **S** En tabell i `krav.test.ts` över varje funktion som tar `operatorId`, adress eller bevis, läst ur dörrens exporter så att en ny funktion utan rad fäller provet. Bolag A mot bolag B ger samma svar som ett okänt bolag, och inget är skrivet. Fel rätt och saknat bevis nekas, också för `kontonamn`, `lasTeam` och `lasJournal`. |
| O1 | **S** Beviset från `kravBehorighet` gäller bara det bolag, den rätt och den transaktion det gavs för. Scouts bevis för alla bolag ges aldrig åt en bolagsaktör. |
| O1 | **S** Avstängt medlemskap, avstängt bolag och borttaget bolag nekas vid nästa anrop, utan ny inloggning. |
| Journal | Bolag A ser aldrig en rad från bolag B, inte heller med B:s sidmärke. Läsaren ser bara publiceringar. |
| Aktivering | **S** Lösenord, medlemskap och journal hör ihop: ett fel i något av dem lämnar länken oanvänd. |
| Webbläsaren | `./regler`, `./slug` och `./behorighet` importerar inget ur `node:`, `pg` eller `grund/databas`. Fälls av `granser.ts`. |

Proven för samtidighet går mot riktig PostgreSQL 18 med flera anslutningar och hoppas aldrig över.

## 5. Databasfunktioner och filnummer

**Steget lägger inte till någon databasfunktion.** `play.create_player` och `play.set_player_status` är steg 3:s nummer 010 och 011.

| Nummer | Innehåll |
|---|---|
| `020` | Tas bara i bruk om jämförelsen nedan visar en lucka i baslinjen |
| `021–029` | Lediga |

Första handgreppet är att jämföra den här listan med baslinjen. Vid avstämningen för `dorrar.md` fanns allt på plats utom en sak: rollen `studio` fick inte läsa `locale` på `accounts` (punkt 13 i `dorrar.md`, avsnitt 6). Det är rättat i steg 1:s bygge. En lucka rättas helst i baslinjen, som får skrivas om fram till etapp 7.

- `accounts`: språk på raden. Triggern höjer epoken när roll, status, salt eller avtryck ändras, och epoken sjunker aldrig. Ett stängt konto öppnas aldrig. En spelares status ändras bara genom `players`.
- `account_logins`: nyckeln i gemener, unik över alla kontotyper.
- `account_tokens`: högst en länk per konto.
- `sessions`: ytan är `scout`, `operator` eller `player`.
- `operators`: läget `removed` finns och är slutgiltigt. Adressen är unik, högst ett bolag är huset. Att huset inte kan stängas av eller tas bort vaktas av `operators_house_is_active`; koden svarar `nekad` före det.
- `operator_memberships`: rollerna `admin` och `member`, lägena `invited`, `active` och `suspended`.
- `journal`: går bara att lägga till i. Aktörens id är obligatoriskt.

**Rättigheter som rollfilen måste ha.** Ledaren ändrar den, inte delarna.

| Tabell | `webb` | `studio` | `spelserver` |
|---|---|---|---|
| `accounts` | läsa, lägga till, ändra | läsa id, namn, språk, roll, status, epok; ändra `last_seen_at` | samma som studio |
| `account_logins`, `account_tokens` | läsa, lägga till, ta bort | – | – |
| `sessions` | läsa, lägga till, ta bort, ändra `last_used_at` | läsa; ändra `last_used_at` | samma som studio |
| `login_attempts` | allt | – | – |
| `operators` | läsa, lägga till, ändra | läsa | läsa |
| `operator_memberships` | läsa, lägga till, ändra | – | – |
| `journal` | läsa, lägga till | lägga till | – |

- **Studion behöver samma kolumnrätt som spelservern.** Den publicerar och måste kunna läsa om sessionen under lås. Målbilden nämner bara spelservern.
- Studion får inte läsa journalen. `skrivJournal()` använder därför inte `RETURNING`.

## 6. Ändringar i granser.json

```json
"rena": ["grund/konton/regler.ts", "grund/bolag/slug.ts", "grund/bolag/behorighet.ts"],
"aldrig_i_webblasaren": ["grund/konton/index.ts", "grund/konton/kanal.ts", "grund/bolag/index.ts", "grund/bolag/borttagning.ts"],
"tabeller": {
  "identity.accounts": { "agare": "grund/konton", "lasare": [] },
  "identity.account_logins": { "agare": "grund/konton", "lasare": [] },
  "identity.account_tokens": { "agare": "grund/konton", "lasare": [] },
  "identity.sessions": { "agare": "grund/konton", "lasare": [] },
  "identity.login_attempts": { "agare": "grund/konton", "lasare": [] },
  "identity.operators": { "agare": "grund/bolag", "lasare": ["grund/publicering"] },
  "identity.operator_memberships": { "agare": "grund/bolag", "lasare": [] },
  "identity.journal": { "agare": "grund/bolag", "lasare": [] }
}
```

- Steg 1 har fyllt i ägarna. Läsarna på `identity.accounts` töms: bolag, planbok och spelbord går genom dörrarna. `grund/publicering` behåller sin läsning av `operators`, för lobbyns enda fråga.
- `rena` gör de tre dörrarna lika stränga som ett spels kontrakt: ingen klocka, inget nät, ingen `node:`-modul.
- Första kontot och raden för Scout skrivs av filerna i `grund/databas/schema`, som redan är undantagna. Inget nytt undantag behövs.
- Raderna i `dorrar` för `grund/databas/utfarda.ts`, `grund/bolag/borttagning.ts` och `grund/konton/kanal.ts` läggs in i steg 3:s öppning. Steg 4 rättar bara om en fil heter något annat.
- `mappar` ändras inte av steg 4. Steg 3 byter `laser` mot `far_lasa` för plånbokens läsning av `grund/konton`. Den ändringen måste vara inne först. Med `laser` kräver kontrollen beroendet så fort paketet finns, och hela trädet blir rött.
- `grund/planbok/package.json` får `@scout/grund-konton` som utvecklingsberoende, för provet av registreringen.

**En ändring i `verktyg/form.ts`** följer med del 0: en rutt måste importera `skyddad` och `oppen` från `@scout/grund-konton`. I dag räcker det att funktionen heter så, och en egen funktion med samma namn går igenom. Prov för det nekade fallet läggs i `verktyg/form.test.ts`.

## 7. Delarna

| Del | Filer som bara den skriver | Beror på | Storlek (skattning) |
|---|---|---|---:|
| **0 Starten** (ledaren, före de andra) | Båda `package.json`, `LAS-MIG.md`, `index.ts`, `typer.ts`, `fel.ts`, samt `konton/roller.ts`. `granser.json`, `verktyg/form.ts`, utvecklingsberoendet i `grund/planbok/package.json`, `prov/fixtur/package.json` (dörren `./aktor` och beroendet `@scout/grund-konton`) och låsfilen. Övriga filer läggs med signatur och ett kast, så att typkontrollen är grön från början. | Typerna i `grund/databas` | 5 % |
| **A Kontots grund** | `konton/{losenord,konto,session,kaka,aktor,lank,kanal}.ts`, `konton/prov/{losenord,session,kaka,aktor,lank,kanal}.test.ts` och `prov/fixtur/aktor.ts` med prov | 0; provaktören väntar på C:s inloggning | 21 % |
| **B Skyddet** | `konton/{regler,visningsnamn,begaran,kropp,svar,fellogg,app,skydd}.ts` och `konton/prov/{roller,regler,begaran,svar,app,skydd}.test.ts` | 0; `skydd.ts` anropar A:s session och aktör | 21 % |
| **C Kontots flöden** | `konton/{forsok,nat,inloggning,registrering,scoutkonton,spelarlosenord,profil,mejl}.ts` och `konton/prov/` med samma namn, utom `nat`, som provas i `forsok.test.ts`. Dessutom `planbok/prov/registrering.test.ts` och `planbok/prov/kontolas.test.ts` | 0; A för SQL mot konton; steg 3 för de två proven i plånboken | 24 % |
| **D Bolagets grund** | `bolag/{slug,behorighet,bolag,medlemmar,journal,borttagning}.ts` och `bolag/prov/{slug,behorighet,bolag,journal}.test.ts` | 0 | 14 % |
| **E Bolagets flöden** | `bolag/{krav,team,aktivering}.ts` och `bolag/prov/{krav,team,aktivering,matris,samtidigt}.test.ts` | 0; D och A för proven | 15 % |

- Ingen fil skrivs av två delar. Efter del 0 ändras `index.ts`, `typer.ts`, `granser.json` och rollfilen bara av ledaren, och delarna skriver sina önskemål i rapporten.
- Två PR:er: först konton (0, A, B, C), sedan bolag (D, E). Då blir ingen PR större än att en granskare hinner läsa den, och steg 5 väntar bara på den andra.
- Granskningen läser `aktor.ts`, `skydd.ts`, `forsok.ts` och `krav.ts` rad för rad. Felen där blir hål i allt som byggs senare.

## 8. Vad som kan börja, och vad som måste vänta

| Kan byggas nu | Mot vad |
|---|---|
| Hela del B utom det sista i `skydd.ts` | `Request` och `Response`, som Node har |
| `losenord`, `kaka`, `nat`, `mejl` | Inget. Mejlet provas med en påhittad `fetch` |
| `slug`, `behorighet` och deras prov | Inget |
| Koden i `konto`, `session`, `aktor`, `lank`, `forsok`, `bolag`, `medlemmar`, `journal`, `krav`, `team` | `Tx` och `Las` som typer |

Steg 5 behöver bara `./slug` och typerna `Aktor`, `kravBehorighet`, `lasBolagEnsam` och `skrivJournal` för att börja. Del 0 bör därför göras tidigt.

| Måste vänta | På vad |
|---|---|
| Alla prov mot databas | Baslinjen, rollerna och `prov/databas` i steg 1 |
| Provet av registreringen | `play.create_player` och `grund/planbok/konto` i steg 3 |
| Provet av första kontot | `installera.ts` i steg 1 |
| Prov av riktiga rutter och sidor | Etapp 5 |
| Ett riktigt mejl | Nyckel och avsändare hos Resend, där kontot troligen redan finns (enligt ägaren, inte läst mot tjänsten). Inget nytt konto. Att sätta dem i molnet kräver ägarens ja. |

**Klart när:** med rollen `webb` går det att bjuda in en bolagsadministratör, välja lösenord, logga in, bjuda in en läsare, stänga av bolaget och se varje session nekas vid nästa anrop. En spelare registrerar sig i ett aktivt bolag, och rollen `spelserver` kan läsa om spelarens session under lås men inte läsa lösenordet.

## 9. Risker och det som lämnas

| Nr | Risk | Sannolikhet 1–5 | Påverkan 1–5 | Vad planen gör |
|---:|---|---:|---:|---|
| 1 | Delat radlås med rätt på en enda kolumn är inte provat, och studion saknas i målbildens lista. Fungerar det inte kan en återkallad session hinna ge ett kommando. | 2 | 5 | Provet med rollerna `spelserver` och `studio` är del A:s första. Reserven är ett delat transaktionslås på kontots id, som varje återkallelse tar ensamt. |
| 2 | Det globala låset finns kvar till steg 8 och döljer fel i den nya låsordningen. Proven av bolagslås, sista administratör och session under lås blir gröna även utan sina egna lås. | 4 | 4 | Stegets transaktioner körs utan det globala låset, som är förvalet i `transaktion()`, och varje sådant prov ska ses falla. |
| 3 | `skyddad()` används av allt som byggs sedan. En fel form, eller en omläsning som glöms i en domänfunktion, blir ett hål i alla ytor. | 3 | 5 | I webben och studion rullas en skrivning utan omläsning tillbaka. Kanalen har inte det skyddet. Där måste koordinatorns port `behorig` i steg 6 vara obligatorisk, och steg 7 provar en återkallad session för varje kommando. |
| 4 | Registreringen går över tre ägare: konton, plånbok och databasfunktionen. Namn eller felkod kan skilja mot steg 3. | 3 | 3 | Typen `SkapaSpelare` följer steg 3:s förplan. Ett prov i plånboken kör hela kedjan med den riktiga funktionen. |
| 5 | Försökstaket i databasen: varje gissning blir en skrivning, och någon som byter adress kan fylla tabellen. | 3 | 2 | En liten rad per nyckel, städning i småbitar vid varje skrivning, IPv6 räknas per /64. |
| 6 | En journalrad glöms, eftersom konton inte får läsa bolag och tar emot skrivaren som argument. | 2 | 3 | Argumentet är obligatoriskt, och ett prov går över varje skrivande funktion. |
| 7 | Någon kan låsa ut ett konto genom att gissa fel tio gånger. | 3 | 2 | Som i dag. En inloggad session påverkas inte, och taket släpper efter 15 minuter. |
| 8 | Steget är stort: 73 filer och cirka 200 fall. | 3 | 3 | Två PR:er och fem delar utan gemensamma filer. |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| Tillträdet till bordet: spelarens bolag är spelets bolag eller Scout, båda aktiva, samma valuta (`partner-operator.mjs`) | `grund/bolag`, steg 7 |
| Signerad klientadress genom ingressen, `skyddad()` på varje väg i spelservern, och regeln i `form.ts` för `rutter.ts` | Steg 7 |
| Prov av publiceringens behörighet och journal med riktiga publiceringar | Steg 5 |
| Bolagets delade lås i varje kommando, och ordningen utan globala lås | Steg 6 och 8 |
| Rutter, sidor, rollvalet, returadressen, miljövariablernas namn och de upptagna namnen mot verkliga adresser | Etapp 5, steg 2 |
| Förkontroll med kvitto när ett bolag tas bort, och bolagets spel i samma transaktion | Steg 5, del E. Sidan som visar följden: etapp 5, steg 3 |
| Förarbete utanför transaktionen i `skyddad()`, till exempel kontroll av en uppladdad fil | Etapp 5, steg 1 |
| Utdelning av rollerna `chief` och `developer` | När ägaren vill ha en spärr mellan vyerna. Före utdelningen rättas att `chief` har rätten `konto.bjud_in` fast bara `admin` går att bjuda in |
| Nytt lösenord för en spelare utan Scout | Spelare har ingen e-post. Tas upp när de får en. |
