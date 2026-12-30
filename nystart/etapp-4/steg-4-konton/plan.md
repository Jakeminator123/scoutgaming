# Etapp 4, steg 4: konton (första PR:en)

Planen gäller före `plan-4.md` för det som byggs här. Dörrarna följer `dorrar.md` avsnitt 2.6 och 2.7; där planen ändrar en signatur står det i avsnitt 3.1. Gamla sökvägar gäller facit `09a3002b`.

**Kort**

- Den här körningen bygger hela `grund/konton` och lägger grunden till `grund/bolag` (paket, typer och signaturer). Bolagens kod är del D och E i nästa körning.
- Först förberedelsen (del 0), sedan tre delar samtidigt: **A** kontots grund, **B** skyddet, **C** kontots flöden.
- 130 gamla fall tas in: A 43, B 39, C 48. Därtill 13 som skrivs ur två filer utan `test()`, två lösa fall och de nya proven i avsnitt 4.
- Inga nya npm-paket, inget nytt schemanummer (020–029 förblir lediga) och ingen ändring i rollfilen, `matris.ts`, `verktyg/` eller baslinjen. Kontrollerat rad för rad mot `001-baslinje.sql`, `03-rattigheter.sql` och `matris.ts`.
- Behörigheten är det som räknas: `aktor.ts`, `skydd.ts` och `forsok.ts` granskas rad för rad.

**Rättat mot koden som nu finns**

| Förplanen sa | Så är det |
|---|---|
| Del 0 lägger regeln om `skyddad` och `oppen` i `verktyg/form.ts` | Regeln och dess prov finns redan. Ingenting ändras i `verktyg/`. |
| Ägarna till `identity.*` läggs i `granser.json` | De står där, och `grund/planbok` har redan `far_lasa` |
| Delat radlås med rätt på en enda kolumn är oprovat (risk 1) | Provat i `grund/databas/prov/roller-nekas.test.ts` för alla tre rollerna. Reserven behövs inte. |
| `studio` får inte läsa `locale` | Rätten finns |
| En länk ersätts på samma rad | `webb` har ingen `UPDATE` på `account_tokens`. En länk ersätts med `DELETE` och `INSERT`. |
| Båda paketen får proven som utvecklingsberoende | `prov/databas/kor.ts` stoppar ett paket som har `@scout/prov-databas` men ingen provfil. `grund/bolag` får beroendet först i nästa körning. |
| Skelett med `export declare` | Bolagets skelett går in i `main`. Varje funktion har därför en kropp som kastar, i båda paketen. Då går dörrarna också att ladda från början. |
| Ingen låser en session och väntar på ett konto | Regeln var för grov: ett lösenordsbyte håller den egna sessionen delat och väntar på målkontot. Rätt regel: **kontot låses alltid före dess session, och ingen tar en session ensamt och väntar sedan på ett konto.** |

## 1. Vad steget levererar

`grund/konton/` (`@scout/grund-konton`)

| Fil | Innehåll | Del |
|---|---|---|
| `package.json` | Dörrarna `.`, `./regler` och `./kanal` | 0 |
| `LAS-MIG.md` | Reglerna för mappen, låsordningen och vilka funktioner som bara bolag får använda | 0 |
| `index.ts` | Serverns dörr, bara utskrivna exporter | 0 |
| `typer.ts` | Alla typer i avsnitt 3, också de inre | 0 |
| `fel.ts` | `KontoFel` | 0 |
| `roller.ts` | Ren kod, färdig: roller, vyer, alla rätter och matrisen | 0 |
| `prov/dorr.test.ts` | De exakta namnen i varje dörr | 0 |
| `losenord.ts` | Prövar ett lösenord. Ett konto som saknas kostar lika lång tid | A |
| `konto.ts` | Uppslag på id och namn, namnlistor, spelarsökning, namnkrock | A |
| `kaka.ts` | De tre kakorna, nyckeln och dess avtryck | A |
| `aktor.ts` | Omläsning av konto och session under lås, märket att den är gjord, spelarens eget läsbevis | A |
| `session.ts` | Utfärda, läsa och ta bort rader i `sessions` | A |
| `lank.ts` | Engångslänkar i `account_tokens`, inbjudet konto, välj lösenord med länk | A |
| `kanal.ts` | Dörren `./kanal` för spelservern | A |
| `prov/{losenord,konto,kaka,aktor,session,lank,kanal}.test.ts` | Se avsnitt 4 | A |
| `regler.ts` | Dörren `./regler`. Ren kod: namn, lösenordets längd, e-post, profil. Släpper ut `roller.ts` och `visningsnamn.ts` | B |
| `visningsnamn.ts` | Ren kod: visningsnamnets städning och gränser | B |
| `begaran.ts` | Värd, ursprung, metod, väg och sökfrågor, före databasen | B |
| `kropp.ts` | Läser kroppen med tak, strikt UTF-8 och JSON-objekt | B |
| `svar.ts` | Svar och svarshuvuden. Gör om fel till säker kod | B |
| `fellogg.ts` | En JSON-rad per fel, utan adresser, e-post och nycklar | B |
| `app.ts` | Appens inställning: ursprung, lat och delad databas, klocka, mejl | B |
| `skydd.ts` | `skyddad()`, `oppen()` och `provaSida()` | B |
| `prov/{roller,regler,begaran,svar,app,skydd}.test.ts` | Se avsnitt 4 | B |
| `forsok.ts` | Försökstak i `login_attempts` | C |
| `nat.ts` | Nätets nyckel: IPv4, IPv6 per /64, okänt | C |
| `inloggning.ts` | Logga in, logga ut, begära nytt lösenord | C |
| `registrering.ts` | Ny spelare | C |
| `scoutkonton.ts` | Lista, bjud in, skicka om, byt roll, ta bort | C |
| `spelarlosenord.ts` | Scout sätter en spelares lösenord | C |
| `profil.ts` | Spelarens visningsnamn och språk | C |
| `mejl.ts` | Inbjudan och återställning med länk | C |
| `prov/{forsok,inloggning,registrering,scoutkonton,spelarlosenord,profil,mejl}.test.ts` | Se avsnitt 4 | C |

`grund/bolag/` (`@scout/grund-bolag`), bara grunden

| Fil | Innehåll | Del |
|---|---|---|
| `package.json` | Dörrarna `.`, `./slug`, `./behorighet` och `./borttagning` | 0 |
| `LAS-MIG.md` | Reglerna, och att koden kommer i nästa PR | 0 |
| `index.ts`, `typer.ts`, `fel.ts` | Dörren, typerna och `BolagsFel`, färdiga | 0 |
| `slug.ts` | `UPPTAGNA` med innehåll. Funktionerna kastar | 0 |
| `behorighet.ts` | Typerna och `VYNS_RATT` med innehåll. Funktionerna kastar | 0 |
| `journal.ts` | `JOURNALHANDLINGAR` med innehåll. Funktionerna kastar | 0 |
| `borttagning.ts` | `BORTTAGNING_BEHALLER` med innehåll. `taBortBolag` kastar | 0 |
| `bolag.ts`, `medlemmar.ts`, `krav.ts`, `team.ts`, `aktivering.ts` | Signaturer. Varje funktion kastar | 0 |

Övrigt

| Fil | Innehåll | Del |
|---|---|---|
| `prov/fixtur/package.json` | Dörren `./aktor` och beroendet `@scout/grund-konton` | 0 |
| `prov/fixtur/LAS-MIG.md` | En rad om `./aktor` | 0 |
| `prov/fixtur/aktor.ts` | `provaktor`. Del 0 lägger signaturen, A skriver den | A |
| `prov/fixtur/aktor.test.ts` | Provet av den | A |
| `granser.json`, `package-lock.json` | Se avsnitt 5 och 6 | 0 |
| `nystart/etapp-4/steg-4-konton/planbok-registrering.test.ts.txt` och `planbok-kontolas.test.ts.txt` | Plånbokens två prov, färdiga men som text. Ledaren lägger dem i `grund/planbok/prov/` | C |

## 2. Flyttlistan rad för rad

73 rader: 43 kodfiler och 30 provfiler. En fil som delas har en rad per bit, så att varje rad har exakt en del. **D** och **E** är nästa körning.

### Kod till grund/konton

| Gammal fil | Ny fil | Sätt | Del | Facit, och bitar till andra steg |
|---|---|---|---|---|
| `apps/admin/lib/partner-session.mjs`, sessionen och kakan (rad 27–250) | `session.ts`, `kaka.ts` | skriv om | A | Avtryck med ytans namn först, så att en kaka aldrig gäller på en annan yta. Sju dygn. |
| samma, länken | `lank.ts` | skriv om | A | Länken gäller en gång |
| samma, medlemskapet | `bolag/{krav,aktivering}.ts` | skriv om | E | Rad 773 och framåt är rutter: etapp 5 |
| `apps/admin/lib/studio-admin-accounts.d.mts` | – | utgår | C | Typerna står i koden |
| `apps/admin/lib/studio-admin-accounts.mjs` | `scoutkonton.ts` | bind om | C | Rad 68–112. API-nycklarna stryks |
| `apps/admin/lib/studio-admin-api.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-admin-api.mjs` | `skydd.ts`, `kropp.ts`, `svar.ts` | skriv om | B | Rätten prövas vid varje anrop och igen i skrivningens transaktion. Kroppen bär aldrig aktör eller session |
| `apps/admin/lib/studio-admin-contract.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-admin-contract.mjs` | `skydd.ts`, `begaran.ts` | skriv om | B | Varje rutt anger sina sökfrågor. Allt annat nekas |
| `apps/admin/lib/studio-error-log.mjs` | `fellogg.ts` | flytta | B | 300 tecken, 8 rader stack, orsaken med, inget känsligt |
| `apps/admin/lib/studio-native-auth-actions.d.mts` | – | utgår | C | |
| `apps/admin/lib/studio-native-auth-actions.mjs`, inloggning och begäran (rad 151–202) | `inloggning.ts` | bind om | C | Samma svar för fel lösenord, fel roll och oklar inbjudan. Begäran svarar alltid ja |
| samma, taket (rad 49–77) | `forsok.ts` | bind om | C | Tak i databasen, avtryck i stället för namn, fel nekar |
| samma, länken (rad 27–37 och 203–220) | `lank.ts` | bind om | A | 72 timmar för inbjudan, 2 för återställning. Råa gamla länkar stryks |
| `apps/admin/lib/studio-native-mail.mjs` | `mejl.ts` | bind om | C | Bara eget ursprung i länken, tio sekunder, aldrig ett eget omförsök |
| `apps/admin/lib/studio-native-request.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-native-request.mjs` | `begaran.ts` | bind om | B | Fel värd, protokoll eller ursprung avvisas före sessionen. Sidlistan skickas in |
| `apps/admin/lib/studio-native-runtime.d.mts` | – | utgår | B | |
| `apps/admin/lib/studio-native-runtime.mjs` | `app.ts` | skriv om | B | Lat start som delas och görs om efter ett fel. 503 utan databas |
| `packages/studio-access/account-role.mjs` | `roller.ts` | skriv om | 0 | Okänd roll ger ingenting |
| `packages/studio-access/display-name.mjs` | `visningsnamn.ts` | flytta | B | NFC, inga styrtecken, högst 40 tecken |
| `packages/studio-access/server/account-credentials.mjs`, uppslaget | `konto.ts` | bind om | A | Ett namn, ett konto |
| samma, prövningen | `inloggning.ts` | bind om | C | Namn och e-post för samma konto delar tak. En öppen inbjudan loggar aldrig in någon |
| `packages/studio-access/server/bo-auth-epoch.mjs` | `session.ts` | skriv om | A | Databasens trigger höjer epoken. Koden jämför |
| `packages/studio-access/server/craig-identity.mjs` | `losenord.ts` | skriv om | A | Konstant tid. Konto utan lösenord loggar aldrig in |
| `packages/studio-access/studio-access-policy.d.mts` | – | utgår | 0 | |
| `packages/studio-access/studio-access-policy.mjs`, rätterna | `roller.ts` | skriv om | 0 | Okänd åtgärd nekas |
| samma, reglerna om sig själv | `scoutkonton.ts` | skriv om | C | Ingen byter sin egen roll eller tar bort sig själv |
| `packages/studio-access/studio-native-auth.d.mts` | – | utgår | A | |
| `packages/studio-access/studio-native-auth.mjs` | `session.ts`, `kaka.ts` | skriv om | A | Roll, status och epok läses vid varje anrop. Saknad, trasig eller dubbel kaka nekas utan databas. Databasfel är 503, aldrig utloggad |
| `packages/studio-access/studio-scope.mjs` | `fel.ts` | skriv om | 0 | Säkra koder. Basklassen `SakertFel` finns i `grund/databas` |
| `services/game/player/player-profile.mjs`, formen | `regler.ts` | bind om | B | Kroppen är exakt visningsnamn och språk |
| samma, lagringen | `profil.ts` | bind om | C | Båda ligger på kontot. `readChatDisplayName` stryks |
| `services/game/player/player-surface.mjs` | `profil.ts` | bind om | C | Saldot läser ytan ur plånboken. Gästgrenen stryks |
| `services/game/public/player-account-rules.mjs` | `regler.ts` | flytta | B | Samma regler på sidan och på servern |
| `services/game/storage/async-player-auth.mjs`, sessionen | `session.ts`, `kaka.ts` | bind om | A | Ett dygn för spelaren. Utgången och stängd nekas |
| samma, inloggning och utloggning | `inloggning.ts` | bind om | C | Partnernyckel, startlänk och Scoutkoppling stryks |
| samma, registrering och budget per nät | `registrering.ts`, `nat.ts` | bind om | C | En transaktion. Samma svar när två tar samma namn |
| `services/game/storage/shared-command-auth.mjs` | `aktor.ts`, `kanal.ts` | skriv om | A | Kontot först, sessionen sist, allt jämförs med första läsningen, avbrott prövas mellan läsningarna |

### Delas med plånboken

| Gammal fil | Ny fil | Sätt | Del | Facit, och bitar till andra steg |
|---|---|---|---|---|
| `apps/admin/lib/studio-admin-data.d.mts` | – | utgår | C | |
| `apps/admin/lib/studio-admin-data.mjs`, rad 168–191 | `scoutkonton.ts` | skriv om | C | Inte sig själv, inte den sista administratören. Rad 112–131 (spelarlista och pengar) är steg 3: plånboken äger tabellerna |

Ur steg 3:s rad `packages/storage/server/player-administration.mjs` tas lösenordsbytet (rad 41–57) till `spelarlosenord.ts`, del C. Skäl: lösenordet står i `identity.accounts`, som konton äger.

### Kod till grund/bolag (nästa körning)

| Gammal fil | Ny fil | Sätt | Del | Bitar till andra steg |
|---|---|---|---|---|
| `apps/admin/lib/deletion-contract.mjs` | `borttagning.ts` | flytta | D | |
| `apps/admin/lib/operator-accounts.mjs`, kontots SQL | `konton/lank.ts` (`skapaInbjudet`) | bind om | A | E-post normaliseras. E-post som någon annan äger nekas |
| samma, resten | `bolag/team.ts` | bind om | E | |
| `apps/admin/lib/operator-admin-api.mjs`, bolagen | `bolag.ts` | bind om | D | |
| samma, medlemmarna | `team.ts` | bind om | E | |
| `apps/admin/lib/operator-audit-context.mjs` | `journal.ts` | bind om | D | |
| `apps/admin/lib/partner-team-api.mjs` | `team.ts` | bind om | E | |
| `apps/admin/lib/partner-workspace-access.mjs`, prövningen | `krav.ts` | bind om | E | |
| samma, reglerna | `behorighet.ts` | bind om | D | |
| `packages/navigation/operator-entry.mjs` | `slug.ts` | flytta | D | HTML-sidan för 404 är sidkod: etapp 5 |
| `packages/navigation/operator-slug.mjs` | `slug.ts` | flytta | D | Listan över upptagna namn skriver del 0 redan nu |
| `packages/operators/server/operator-audit-actions.mjs` | `journal.ts` | skriv om | D | Listan skriver del 0 |
| `packages/operators/server/operator-store.mjs` | `bolag.ts`, `medlemmar.ts`, `journal.ts` | skriv om | D | Rad 659–754 är steg 5: publiceringen äger spelen |
| `packages/studio-access/server/partner-access-policy.mjs` | `behorighet.ts` | bind om | D | |

Bolagets rad i `permanent-deletion-api.mjs` räknas på steg 5 i flyttlistan. Del D tar bara raden som sätter bolaget till `removed`.

### Provfiler

Raderna per fall står i avsnitt 4.

| Gammal fil | Ny plats | Sätt | Del |
|---|---|---|---|
| `apps/admin/test/access/partner-session.test.mjs`, rad 154 | `konton/prov/kaka.test.ts` | bind om | A |
| samma, rad 174 och 199 | `konton/prov/inloggning.test.ts` | bind om | C |
| samma, rad 221 och 262 | `bolag/prov/krav.test.ts` | bind om | E |
| `apps/admin/test/access/partner-set-password.test.mjs`, rad 195, 221, 235 och 255 | `konton/prov/lank.test.ts` | bind om | A |
| samma, rad 163 | `bolag/prov/aktivering.test.ts` | bind om | E |
| `apps/admin/test/operators/partner-admin-workspace.test.mjs`, rad 131 och 143 | `konton/prov/session.test.ts` | bind om | A |
| samma, resten | `bolag/prov/krav.test.ts` | bind om | E |
| `apps/admin/test/access/studio-access-policy.test.mjs` | `konton/prov/roller.test.ts` | bind om | B |
| `apps/admin/test/access/studio-native-auth.test.mjs` | `konton/prov/{session,kaka,aktor}.test.ts` | bind om | A |
| `apps/admin/test/access/studio-native-credentials.test.mjs`, rad 168 | `konton/prov/lank.test.ts` | bind om | A |
| samma, resten | `konton/prov/{inloggning,scoutkonton,spelarlosenord}.test.ts` | bind om | C |
| `apps/admin/test/access/studio-native-mail.test.mjs` | `konton/prov/mejl.test.ts` | flytta | C |
| `apps/admin/test/access/studio-native-request.test.mjs` | `konton/prov/begaran.test.ts` | bind om | B |
| `apps/admin/test/admin/studio-admin-api.test.mjs` | `konton/prov/skydd.test.ts` | bind om | B |
| `apps/admin/test/admin/studio-admin-contract.test.mjs` | `konton/prov/skydd.test.ts` | bind om | B |
| `apps/admin/test/storage/studio-native-runtime.test.mjs` | `konton/prov/{app,svar}.test.ts` | bind om | B |
| `test/access/account-credentials.mjs`, rad 255 och 286 | `konton/prov/kanal.test.ts` | bind om | A |
| samma, rad 54 och 71 | `konton/prov/inloggning.test.ts` | bind om | C |
| `test/access/craig-login.mjs` | `konton/prov/inloggning.test.ts` | skriv om | C |
| `test/access/player-auth-limiter.mjs` | `konton/prov/forsok.test.ts` | bind om | C |
| `test/access/player-auth.mjs`, kakan och utgången rad | `konton/prov/{kaka,session}.test.ts` | bind om | A |
| samma, resten | `konton/prov/{inloggning,registrering}.test.ts` | bind om | C |
| `test/access/player-password.mjs` | `konton/prov/spelarlosenord.test.ts` | bind om | C |
| `test/access/player-profile-api.mjs` | `konton/prov/profil.test.ts` | bind om | C |
| `test/access/player-registration.mjs` | `konton/prov/{registrering,forsok}.test.ts` | bind om | C |
| `test/access/player-signup.mjs` | `konton/prov/registrering.test.ts` | bind om | C |
| `test/access/studio-admin-accounts.mjs` | `konton/prov/scoutkonton.test.ts` | bind om | C |
| `test/access/studio-native-auth-actions.mjs`, rad 268, 279, 294 och 304 | `konton/prov/lank.test.ts` | bind om | A |
| samma, resten | `konton/prov/{inloggning,forsok}.test.ts` | bind om | C |
| `test/rooms/shared-command-auth.mjs` | `konton/prov/aktor.test.ts` | bind om | A |
| `apps/admin/test/admin/studio-admin-data.test.mjs`, rad 136 | `konton/prov/scoutkonton.test.ts` | bind om | C |
| `apps/admin/test/access/partner-permission-matrix.test.mjs` | `bolag/prov/matris.test.ts` | bind om | E |
| `apps/admin/test/navigation/workspace-surfaces.test.mjs` | `bolag/prov/behorighet.test.ts` | bind om | D |
| `apps/admin/test/operators/operator-admin-api.test.mjs`, bolagen | `bolag/prov/bolag.test.ts` | bind om | D |
| samma, medlemmarna | `bolag/prov/team.test.ts` | bind om | E |
| `apps/admin/test/operators/operator-audit.test.mjs` | `bolag/prov/journal.test.ts` | bind om | D |
| `apps/admin/test/operators/partner-team-api.test.mjs` | `bolag/prov/team.test.ts` | bind om | E |
| `test/access/partner-access-policy.mjs` | `bolag/prov/behorighet.test.ts` | flytta | D |
| `test/operators/partner-team-postgres.mjs` | `bolag/prov/samtidigt.test.ts` | bind om | E |

**Lösa fall som andra steg har skickat hit:** `test/rooms/studio-game-commands.mjs:97` till `spelarlosenord.test.ts` (C). `test/storage/database-roles.mjs:370`, delen om konton och epok, till `aktor.test.ts` (A).

## 3. Dörrarna

### 3.1 Det som ändras mot `dorrar.md`

Allt i 2.6 och 2.7 gäller som det står där, utom det här. Signaturerna nedan och de inre i 3.3 är typkontrollerade mot `grund/databas` med TypeScript 7.0.2, med tre anrop som ska nekas.

```ts
// . : sidor tar platshållare, och Scouts sidor måste ange vy och rätt (beställt av etapp 5)
export type AktorFor<Y extends Yta> = Extract<Aktor, { slag: Y }>;
export type Sida = { readonly vag: string; readonly sok: readonly string[] };   // vag: /spelbolag/[bolag]/spel/[spel]
type Ytkrav<Y extends Yta> = Y extends 'scout' ? { yta: Y; vy: Vy | 'valfri'; ratt: Ratt } : { yta: Y };
export type Krav<Y extends Yta, I> = { slag: 'las' | 'skriv'; sok?: readonly string[]; indata?: (ra: unknown) => I | null;
  storst?: number; tak?: 'inbjudan' } & Ytkrav<Y>;
export type Sidkrav<Y extends Yta> = Ytkrav<Y>;
export function skapaApp(val: { ursprung: string; pool: () => Promise<Databaspool>; mejl: Mejl | null; lankvag: string;
  sidor: readonly Sida[]; klientadress: (begaran: Request) => string | null; klocka?: () => Date;
  logg?: (rad: string) => void }): App;
export function provaSida<Y extends Yta, T = undefined>(app: App, krav: Sidkrav<Y>, sida: { huvuden: Headers; vag: string },
  las?: (tx: Tx, aktor: AktorFor<Y>) => Promise<T>): Promise<{ aktor: AktorFor<Y>; data: T } | { nej: 'logga_in' | 'nekad' | 'fel' }>;

// . : felklassen, som steg 1 skriver sina
export class KontoFel extends SakertFel {
  override readonly name = 'KontoFel';
  declare readonly kod: KontoFelKod;
  readonly vanta: number | undefined;                                    // sekunder, bara vid for_manga
  constructor(kod: KontoFelKod, val?: { vanta?: number; orsak?: unknown });
}

// ./regler : två tillägg
export function losenordDuger(losenord: unknown, slag: 'player' | 'personal'): boolean;   // sidan för välj lösenord behöver regeln
export function maskeraEpost(epost: string): string;                     // a***@exempel.test, till journalen
```

`grund/bolag`: `BolagsFel` skrivs med `declare readonly kod` på samma sätt. `UPPTAGNA` får också ordet `visning`. I övrigt oförändrat.

**Namnen i dörrarna,** som `prov/dorr.test.ts` låser:

| Dörr | Värden (typer räknas inte) |
|---|---|
| `.` | `KontoFel`, `begarNyttLosenord`, `bjudInScout`, `bytRoll`, `egetBevis`, `filsvar`, `hittaKonto`, `kontonamn`, `kravOmlast`, `lasEgenProfil`, `lasOmAktor`, `lasScoutkonton`, `loggaIn`, `loggaUt`, `oppen`, `provaSida`, `registreraSpelare`, `sattSpelarlosenord`, `skapaApp`, `skapaInbjudet`, `skapaMejl`, `skickaOm`, `skyddad`, `sokSpelare`, `sparaProfil`, `svar`, `taBortScout`, `valjMedLank` |
| `./regler` | `LOSENORD`, `RATTER`, `kontobrist`, `lasProfil`, `losenordDuger`, `maskeraEpost`, `normaliseraEpost`, `normaliseraNamn`, `scoutHarRatt`, `visningsnamn`, `vyerFor`, `ytaFor` |
| `./kanal` | `gallerAnnu`, `lasSession`, `oppen`, `provaUnderLas`, `skyddad` |

Typerna `Yta`, `Roll`, `Vy`, `Ratt` och `Sprak` går ut genom både `.` och `./regler`.

### 3.2 Rätterna (`roller.ts`, färdig i del 0)

`admin` har båda vyerna, `chief` bara Chef, `developer` bara Utvecklare. Alla andra värden ger ingenting.

| Vy | Rätter |
|---|---|
| Chef (29) | `oversikt.lasa`, `rapport.lasa`, `rapport.lasa_alla`, `journal.lasa`, `publiceringar.lasa`, alla fem `team.*`, alla fem `bolag.*`, `spel.lasa`, `spel.lasa_alla`, `spel.lage`, `spel.tabort`, `scen.lasa`, `scen.tilldela`, alla fyra `konto.*`, alla tre `spelare.*`, `skobevis.lasa` |
| Utvecklare (13) | `bolag.lasa`, `publiceringar.lasa`, `spel.lasa`, `spel.lasa_alla`, `spel.skapa`, `spel.publicera`, `spel.adress`, `scen.lasa`, `scen.tilldela`, `innehall.lasa`, `innehall.skriva`, `jobb.kopa`, `person.radera` |

Tillsammans täcker de alla 36 rätter i `Ratt`. Matrisen skrivs som ett objekt med `Record<Ratt, readonly Vy[]>`, så att en ny rätt utan rad blir ett typfel.

### 3.3 Inre signaturer mellan delarna

Del 0 lägger dem som typer och funktioner som kastar. Ingen del ändrar dem ensam; behövs en ändring står den i kvittot. De går aldrig ut genom en dörr.

```ts
// app.ts (B)
export type Appinre = { readonly ursprung: string; readonly mejl: Mejl | null; readonly sidor: readonly Sida[];
  pool(): Promise<Databaspool>; klientadress(begaran: Request): string | null; nu(): Date; logg(rad: string): void };
export function inre(app: App): Appinre;                                  // kastar för ett objekt som skapaApp inte har gjort

// begaran.ts (B). Alla nej är KontoFel, före databasen
export function provaBegaran(begaran: Request, krav: { ursprung: string; slag: 'las' | 'skriv'; sok?: readonly string[];
  egetUrsprung?: boolean }): { vag: string; sok: URLSearchParams };
export function provaSidbegaran(huvuden: Headers, vag: string, krav: { ursprung: string; sidor: readonly Sida[] }): Sida;

// kropp.ts, svar.ts, fellogg.ts (B)
export function lasKropp(begaran: Request, storst: number): Promise<Record<string, unknown>>;
export function somResponse(svar: Svar): Response;
export function sakert(fel: unknown): SakertFel;                          // SakertFel som det är, databasfel genom saktDatabasfel, resten lagring
export function felsvar(fel: unknown, begaran: string): Response;
export function loggrad(fel: unknown, plats: { metod: string; vag: string; begaran: string }): string;

// kaka.ts (A)
export const LIVSLANGD: Readonly<Record<Yta, number>>;                    // sekunder: scout och operator 604 800, player 86 400
export function nyNyckel(): string;                                       // 32 slumpade byte som hex
export function avtryck(slag: Yta | 'lank', nyckel: string): string;      // sha256 av slaget, kolon och nyckeln
export function lasKaka(huvuden: Headers, yta: Yta): string | null;       // null: saknas, trasig eller dubbel
export function sattKaka(yta: Yta, nyckel: string): string;
export function taBortKaka(yta: Yta): string;

// losenord.ts och konto.ts (A)
export function provaLosenord(losenord: string, sparat: Losenordshash | null): Promise<boolean>;   // null räknar ändå, och är nej
export type Inloggningskonto = { readonly id: string; readonly roll: Roll; readonly status: 'active' | 'blocked' | 'closed';
  readonly sparat: Losenordshash | null };
export function hittaInloggning(db: Las, namn: string): Promise<Inloggningskonto | null>;
export function lasKontoEnsamt(tx: Tx, kontoId: string): Promise<Inloggningskonto | null>;   // FOR NO KEY UPDATE
export function namnkrock(fel: unknown): unknown;                         // KontoFel upptaget vid account_logins_pkey, annars felet självt

// session.ts och aktor.ts (A)
export function utfardaSession(tx: Tx, u: { kontoId: string; yta: Yta; nu: Date; sparat?: Losenordshash }): Promise<{ kaka: string }>;
export function lasAktor<Y extends Yta>(db: Las, huvuden: Headers, val: { nu: Date; begaran?: string } &
  (Y extends 'scout' ? { yta: Y; vy: Vy | 'valfri' } : { yta: Y })): Promise<AktorFor<Y>>;   // kastar ej_inloggad eller nekad
export function stangSessioner(tx: Tx, val: { kontoId: string } | { session: string }): Promise<void>;
export function markeraLast(db: Las, aktor: Aktor): void;                 // bara session.ts anropar den
export function kravScoutratt(db: Tx | Las, aktor: ScoutAktor, ratt: Ratt): void;   // kravOmlast och scoutHarRatt

// lank.ts (A)
export function skapaLank(tx: Tx, u: { kontoId: string; slag: 'invite' | 'reset'; skapadAv: string; nu: Date }): Promise<string>;

// forsok.ts och nat.ts (C)
export type Taknamn = 'inloggning.konto' | 'inloggning.kontonat' | 'inloggning.nat' | 'lank.begaran' | 'lank.val' | 'lank.nat'
  | 'registrering.skapade' | 'registrering.forsok' | 'inbjudan.person';
export type Raknat = { readonly tak: Taknamn; readonly avtryck: string };
export function raknaForsok(pool: Databaspool, u: { tak: Taknamn; nyckel: string; nu: Date; okant?: boolean }): Promise<Raknat>;   // for_manga
export function lamnaTillbaka(pool: Databaspool, raknat: Raknat): Promise<void>;   // ett försök mindre
export function nollstall(pool: Databaspool, raknat: Raknat): Promise<void>;
export function slappKonto(pool: Databaspool, u: { kontoId: string; nat: string }): Promise<void>;   // efter ett nytt lösenord
export function kontonyckel(vem: { id: string } | { namn: string }): string;
export function kontonatnyckel(konto: string, nat: string): string;
export function natnyckel(adress: string | null): { nyckel: string; okant: boolean };
```

**Importerna går bara nedåt,** så att `import/no-cycle` är grön: `typer`, `fel`, `roller` → `visningsnamn`, `regler` → `losenord`, `kaka`, `nat`, `begaran`, `kropp`, `svar`, `fellogg` → `aktor` → `session`, `konto` → `forsok` → `app` → `lank` → `skydd`, `kanal`, `inloggning` och de andra flödena. `skapaInbjudet` ligger därför i `lank.ts`. `kanal.ts` läser aldrig `app.ts`, `forsok.ts` eller `lank.ts`.

### 3.4 Aktören och omläsningen (`aktor.ts`, `session.ts`)

- **En aktör kommer bara ur `lasAktor`.** Den fryses och läggs i en `WeakSet`. Allt annat nekas, också en kopia med bytt vy. `namn` är kontots visningsnamn, eftersom spelservern och studion inte får läsa inloggningsnamnen.
- **`lasAktor` kräver:** en kaka av rätt form för just den ytan, en rad i `sessions` med rätt avtryck och yta, `expires_at` efter `nu`, kontot `active`, samma epok, en roll som hör till ytan, och för Scout en vy som rollen har. `valfri` ger kontots första vy. En vy som rollen saknar är `nekad`, allt annat `ej_inloggad`. Läses den i en läsande transaktion räknas den som omläst där.
- **`lasOmAktor(db, aktor, val)`:**

| `db` | Gör |
|---|---|
| Skrivande transaktion | Kontot `FOR SHARE` (`ensamt`: `FOR NO KEY UPDATE`), sedan sessionen `FOR SHARE`. Märker aktören för transaktionen |
| Läsande transaktion | Samma läsning utan lås. Märker aktören |
| Pool | Samma läsning utan lås. Märker inget, eftersom en pool inte är en transaktion |

- Den jämför status, roll, yta, epok, konto och utgång med första läsningen. Utgången prövas med databasens klocka, `clock_timestamp()`, efter att låsen är tagna. Minsta skillnad är `ej_inloggad`. `avbryt` prövas före varje fråga.
- **`kravOmlast(db, aktor)`** letar i en `WeakMap` på transaktionen. En pool, en annan transaktion eller en hemgjord aktör kastar `KontoFel('lagring')`: det är ett fel i koden, inte hos användaren.
- **`egetBevis`** är `kravOmlast` och sedan `utfardaLasbevis(tx, { slag: 'spelare', spelarId: aktor.kontoId }, 'egna_pengar.lasa')`.
- **`provaUnderLas`** är `lasOmAktor` där `ej_inloggad` blir `false`. **`gallerAnnu`** är samma läsning utan lås. Databasfel kastas i båda.
- **`kontonamn`** tar beviset med rätten `spelare.lasa`, `team.lasa` eller `journal.lasa`. Omfånget `spelare` nekas.
- **SQL räknar upp kolumnerna.** `last_used_at` skrivs bara när raden skapas, `last_seen_at` skrivs inte alls i det här steget (det hade gjort inloggningens delade lås till ett ensamt).

### 3.5 Skyddet (`skydd.ts`, `begaran.ts`, `svar.ts`, `app.ts`)

**En läsande rutt:** pröva begäran → en ögonblicksbild (`lage: 'las'`) → `lasAktor` i den → rätten → `gor` → svar.

**En skrivande rutt:**

1. Pröva begäran. Ingen databas.
2. `lasAktor` på poolen, och för Scout rätten. Den som inte är inloggad får sitt nej innan kroppen läses.
3. Läs kroppen med tak, sedan `indata`. `null` är 422. En kropp till en rutt utan `indata` är 400.
4. `tak: 'inbjudan'` räknas på kontots id, på poolen.
5. Öppna transaktionen och kör `gor`. Domänens funktion tar sina egna lås först och anropar sedan `lasOmAktor`.
6. `kravOmlast`. Saknas omläsningen rullas allt tillbaka och svaret är 503.
7. Commit. Returnerade `gor` en funktion körs den nu och ger svaret. Så går mejl.
8. Gick något fel lämnas försöket i punkt 4 tillbaka.

- Ett nej kastas. Returnerar `gor` ändå ett svar från 400 och uppåt rullas transaktionen tillbaka och svaret skickas.
- `oppen()` gör punkt 1 och 3. Den öppnar ingen transaktion.
- **`provaSida`** läser alltid i en ögonblicksbild. `las` körs i samma. Databasfel ger `fel`, saknad session `logga_in`, resten `nekad`.

**`provaBegaran`, i den här ordningen:**

| Prövas | Nej |
|---|---|
| Adressens ursprung är appens. `host`, `x-forwarded-host` och `x-forwarded-proto` stämmer när de finns. Inget `next-action` | `nekad` |
| Vägen saknar `%`, `\`, `//`, användare och fragment | `saknas` |
| Metoden: `las` är GET och HEAD, `skriv` är POST, PUT, PATCH och DELETE | `fel_metod` |
| `origin` är eget när det finns, och måste finnas i `skriv` och med `egetUrsprung` | `nekad` |
| `sec-fetch-site: cross-site` nekas alltid. I `skriv` och med `egetUrsprung` godtas bara `same-origin`, `none` eller att huvudet saknas (äldre telefoner skickar det inte) | `nekad` |
| Varje sökfråga står i `sok` och förekommer en gång | `felformad` |

**`provaSidbegaran`** prövar värd och protokoll på samma sätt. `vag` är sökvägen med frågan. Den ska stå i `sidor`: en exakt sida går före en med platshållare, och en platshållare är ett enda led av bokstäver, siffror, punkt, streck, understreck och tilde. En länk från en annan sajt är tillåten när den öppnar ett helt dokument, aldrig i en ram.

**`skapaApp`** kastar vid start om ursprunget inte är `https` (`http` går bara för `localhost`), om `sidor` har dubbletter eller trasiga platshållare, eller om `lankvag` inte är en sida med exakt sökfrågan `t`. Poolen hämtas vid första anropet, prövas med `kravSchema(pool, [1])` och delas. Går det fel görs det om vid nästa anrop, och svaret är 503.

**Svaren** är JSON med `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` och `Referrer-Policy: no-referrer`. Ett nej är `{ "kod": "nekad", "begaran": "<uuid>" }`, med `Retry-After` vid `for_manga`. Status 500 och uppåt ger en rad i loggen. `Svar` är ett tomt objekt med status; innehållet ligger i en `WeakMap`, så att ingen kan bygga ett svar för hand. `filsvar` behåller kroppen och filens egna huvuden, lägger på de tre skyddshuvudena och tar bort `Set-Cookie`.

**`skyddad` i `./kanal`** prövar begäran utan sökfrågor, läser aktören på poolen, prövar Scouts rätt och kör `gor`. För ytan `player` krävs eget `origin` på varje anrop, också GET: en uppgradering till WebSocket är en GET, och webbläsaren skickar alltid `origin` med den.

### 3.6 Inloggning, länkar och tak

- **Kakorna:** `__Host-scout`, `__Host-bolag`, `__Host-spelare`. `Path=/; HttpOnly; Secure; SameSite=Lax`, ingen domän. Spelarens kaka var `Strict`. Nu ritas sidorna på servern, och med `Strict` ser den som kommer via en länk utifrån utloggad ut. Skrivningar skyddas av kravet på eget ursprung.
- **`loggaIn`:** normalisera namnet → hitta kontot → räkna nätet, sedan kontot från det nätet, sist kontot (`okänt namn` räknas på namnet) → pröva lösenordet → transaktion med `utfardaSession`, som låser kontot delat och jämför det sparade avtrycket igen → nollställ kontots räkning från det egna nätet, lämna tillbaka ett försök på kontot och på nätet. Lösenordet får ha 1 till 256 tecken: gränserna i `LOSENORD` gäller bara när man väljer ett, och första Scoutkontot kan ha 256.
- Okänt konto, fel lösenord, öppen inbjudan, spärrat konto och fel yta ger samma `ej_inloggad`, efter lika mycket räknande.
- **`loggaUt`:** Scout och bolag tar bort kontots alla sessioner, spelaren bara sin egen. Bara den ytans kaka rensas. Utan giltig session är svaret ändå 200.
- **`begarNyttLosenord`** svarar alltid `200 { ok: true }`. Bara ett klart konto med e-post får ett brev. `skapadAv` är kontot självt. Saknas `mejl` i appen är svaret 503 för alla.
- **Länken** är 32 slumpade byte som base64url. Databasen har bara avtrycket. `Brev.lank` och `lank` ur `skapaInbjudet` är nyckeln; `mejl.ts` bygger adressen av `ursprung`, `lankvag` och `?t=`. Den som anropar `skapaLank` har kontot låst ensamt.
- **`valjMedLank`:** form och `losenordDuger` → räkna nätet och länken → räkna ut lösenordets avtryck → transaktion: läs länken, lås kontot ensamt, pröva ytan, `DELETE … RETURNING` på länken, skriv lösenordet, kör `efter` → efter commit: släpp inloggningens spärr på kontot och rensa ytans kaka. Utgången, använd, ersatt, okänd och fel yta ger samma `saknas`. Fel yta förbrukar inte länken.
- **`registreraSpelare`:** `kontobrist` → räkna nätet → avtryck av lösenordet → en transaktion med `skapa` och `utfardaSession`. Visningsnamnet är inloggningsnamnet. `skapad: false` och namnkrock är `upptaget`. Felen ur `skapa` går igenom med sin egen kod.

| Tak | Högst | Fönster | Nyckel |
|---|---:|---|---|
| `inloggning.konto` | 50 | 15 min | Kontots id, annars namnet |
| `inloggning.kontonat` | 10 | 15 min | Samma nyckel och nätet |
| `inloggning.nat` | 100 | 15 min | Nätet |
| `lank.begaran` | 3 | 15 min | Kontots id, annars namnet |
| `lank.val` | 10 | 15 min | Länken |
| `lank.nat` | 10 | 15 min | Nätet, gemensamt för begäran och val |
| `registrering.skapade` | 20 | 60 min | Nätet |
| `registrering.forsok` | 60 | 60 min | Nätet |
| `inbjudan.person` | 5 | 60 min | Kontots id |

- Avtrycket räknas på takets namn och nyckeln, så att två tak aldrig delar rad. Ett okänt nät delas av alla och får tio gånger så mycket.
- **Räkningen är en enda sats per nyckel,** `INSERT … ON CONFLICT DO UPDATE … RETURNING`, på poolen och aldrig inne i en öppen transaktion. Försöket räknas före prövningen. En tillbakarullad inloggning ger därför aldrig en gissning till, och två nycklar kan inte låsa fast varandra.
- Utgångna rader städas högst 100 åt gången med `FOR UPDATE SKIP LOCKED`. Ett databasfel nekar.

### 3.7 Scouts konton och låsen

Varje funktion i `scoutkonton.ts` och `spelarlosenord.ts` prövar rätten själv med `kravScoutratt`, också när rutten redan har gjort det. Bara `admin` går att dela ut; annan roll är `ogiltigt`. Ingen ändrar eller tar bort sig själv (`nekad`). Den sista aktiva administratören med lösenord går inte att ta bort (`sista_admin`). Ett borttaget konto får `closed` och förlorar länk, sessioner och inloggningsnamn.

| Transaktion | Först | Eget konto | Egen session | Sedan |
|---|---|---|---|---|
| Scoutkonto | `pg_advisory_xact_lock(2, 0)` | Delat | Delat | Målkontot ensamt, sedan dess länk, sessioner och namn |
| Spelarens lösenord | – | Delat | Delat | Målkontot ensamt |
| Egen profil | – | Ensamt | Delat | Samma rad |
| Välj lösenord med länk | – | Kontot ensamt | – | Länken, kontot, `efter` |
| Begär nytt lösenord | – | Kontot ensamt | – | Länken |
| Logga in | – | Kontot delat | Ny rad | – |

Ensamt är `FOR NO KEY UPDATE`. Lösenordet i `sattSpelarlosenord` räknas ut före låsen, eftersom transaktionen redan är öppen.

**Journalen:** `account.invited`, `account.link_sent`, `account.role`, `account.removed` och `player.password`, med `requestId` ur `aktor.begaran`. E-post står alltid maskad, lösenord och länk aldrig.

**Äger:** `identity.accounts`, `account_logins`, `account_tokens`, `sessions` och `login_attempts`.

## 4. Proven

Proven körs som rollen som ska köra koden: `webb`, och `spelserver` och `studio` där det står. `db.admin` får bara lägga in fixturen och ställa till fel. Lås och samtidighet går mot `nyProvdatabas`, resten får gå mot `nyPglite`. Inget prov hoppas över. **S** betyder att byggaren tar bort skyddet, ser provet falla och skriver i kvittot vilket skydd det var.

### Gamla fall som tas in

| Gammal provfil | Fall i dag | Tas in här | Del | Rader | Resten |
|---|---:|---:|---|---|---|
| `studio-native-auth` | 21 | 16 | A | `session`: 124, 132, 139, 151, 163, 190, 241, 259, 301, 322, 337. `kaka`: 145, 229. `aktor`: 204, 217, 352 | 11, 31, 171, 272, 284 stryks med signerade kakor |
| `shared-command-auth` | 19 | 13 | A | `aktor`: 72, 115, 129, 142, 151, 160, 181, 191, 206, 223, 234, 240, 285 | 84, 95, 106, 171, 255, 265 stryks |
| `studio-native-auth-actions` | 20 | 4 | A | `lank`: 268, 279, 294, 304 | Se del C |
| `studio-native-credentials` | 11 | 1 | A | `lank`: 168 | Se del C |
| `account-credentials` | 10 | 2 | A | `kanal`: 255, 286 | Se del C |
| `partner-session` | 24 | 1 | A | `kaka`: 154 | Se del C |
| `partner-set-password` | 6 | 4 | A | `lank`: 195, 221, 235, 255 | 163 i del E, 272 i etapp 5 |
| `partner-admin-workspace` | 17 | 2 | A | `session`: 131, 143 | 10 i del E. 310, 343 i steg 5. 113, 365 i etapp 5. 227 stryks |
| `studio-access-policy` | 4 | 3 | B | `roller`: 34, 53, 65 | 9 stryks |
| `studio-native-request` | 28 | 13 | B | `begaran`: 55, 72, 84, 104, 145, 153, 166, 337, 378, 406, 429, 441, 485 | 15 stryks |
| `studio-admin-api` | 22 | 13 | B | `skydd`: 12, 67, 75, 82, 91, 106, 113, 125, 142, 162, 188, 194, 208 | 285, 302, 316 i etapp 5. 6 stryks |
| `studio-admin-contract` | 6 | 4 | B | `skydd`: 22, 39, 56, 88 | 9, 81 stryks |
| `studio-native-runtime` | 20 | 6 | B | `svar`: 62, 101. `app`: 139, 204, 221, 312 | 211 finns i `grund/databas/prov`. 174, 185, 193 i etapp 5. 10 stryks |
| `partner-session` | 24 | 2 | C | `inloggning`: 174, 199 | 221, 262 i del E. 639, 665, 696, 702 i steg 5. 15 stryks |
| `studio-native-auth-actions` | 20 | 12 | C | `inloggning`: 85, 136, 148, 161, 204, 235, 249, 313, 323, 353. `forsok`: 332, 344 | 122, 176, 188, 224 stryks |
| `studio-native-credentials` | 11 | 7 | C | `inloggning`: 46, 69, 83. `scoutkonton`: 99, 147, 269. `spelarlosenord`: 108 | 132, 230, 250 stryks |
| `account-credentials` | 10 | 2 | C | `inloggning`: 54, 71 | 6 stryks |
| `player-auth-limiter` | 2 | 2 | C | `forsok`: 28, 50 | – |
| `player-password` | 3 | 2 | C | `spelarlosenord`: 19, 37 | 54 stryks |
| `player-profile-api` | 4 | 2 | C | `profil`: 48, 85 | 71, 94 stryks |
| `player-registration` | 9 | 4 | C | `registrering`: 40, 73, 90. `forsok`: 131 | 140 i steg 7. 191, 208, 225, 252 i etapp 5 |
| `player-signup` | 2 | 1 | C | `registrering`: 8 | 48 stryks |
| `studio-admin-accounts` | 16 | 6 | C | `scoutkonton`: 46, 57, 63, 79, 91, 102 | 10 stryks |
| `studio-admin-data` | 16 | 1 | C | `scoutkonton`: 136 | 146, 220 i steg 3. 13 stryks |
| `studio-native-mail` | 7 | 7 | C | `mejl`: alla | – |
| **Summa** | | **130** | | A 43, B 39, C 48 | |

Skrivs ur filer utan `test()`:

| Fil | Antal | Del | Fall |
|---|---:|---|---|
| `test/access/craig-login.mjs` | 5 | C | Samma svar för fel lösenord och konto utan lösenord. Bytt lösenord, ändrad roll och borttaget konto stänger sessionen direkt. Namn och e-post ger samma konto |
| `test/access/player-auth.mjs` | 8 | A 2, C 6 | A: kakans egenskaper, utgången rad. C: fel lösenord, upptaget namn, främmande ursprung, sessionen överlever en omstart, utloggning, lösenordet sparas bara som avtryck |

De orörda filerna för bolag (`partner-permission-matrix` 7, `workspace-surfaces` 7, `operator-admin-api` 12, `operator-audit` 7, `partner-team-api` 12, `partner-access-policy` 14, `partner-team-postgres` 1 med 10 kontroller) tas i nästa körning enligt `plan-4.md`, tillsammans 65 fall med dem ur de delade filerna.

### Nya prov

| Krav | Prov | Fil | Del |
|---|---|---|---|
| Dörren | De exakta namnen i `.`, `./regler` och `./kanal` | `dorr` | 0 |
| I1 | **S** Byte av roll, lösenord och status stänger var för sig kontots sessioner vid nästa anrop. Andra kontons sessioner lever. Utan epokens trigger faller alla tre | `session` | A |
| I1 | **S** Två anslutningar: en utloggning väntar på ett pågående kommando, kommandot går klart och nästa nekas | `aktor` | A |
| I2 | **S** Varje kaka mot varje annan yta: sex nekade fall. Samma nyckel med fel ytas avtryck hittar ingen rad | `kaka` | A |
| I2 | `HttpOnly`, `Secure`, `Path=/`, ingen domän och namnet med `__Host-` | `kaka` | A |
| I2 | Databasen har aldrig nyckeln ur en kaka eller en länk, bara avtrycket | `session`, `lank` | A |
| I5 | **S** Två samtidiga val med samma länk ger ett bytt lösenord. Utgången, använd, ersatt, okänd och fel yta ger samma svar. Fel yta förbrukar inte länken. Ett fel i `efter` lämnar länken oanvänd | `lank` | A |
| Regel 6 | **S** `kravOmlast` nekar en hemgjord aktör med rätt fält, en kopia med bytt vy, en pool och en aktör som lästs om i en annan transaktion | `aktor` | A |
| Regel 6 | `lasOmAktor`, `provaUnderLas` och `lasSession` körs som `webb`, `studio` och `spelserver`. En session som går ut medan låset väntar nekas | `aktor`, `kanal` | A |
| Regel 6 | **S** `egetBevis` gäller bara spelaren, transaktionen och rätten `egna_pengar.lasa` | `aktor` | A |
| Regel 6 | `spelserver` och `studio` nekas läsa lösenord och länkar och nekas ändra roll, status och epok | `kanal` | A |
| Kanalen | **S** Ytan `player` utan eget `origin` nekas, också för en GET. En session som återkallas ger `false` i `provaUnderLas` och `gallerAnnu`; ett databasfel kastas | `kanal` | A |
| Läsbevis | `kontonamn` nekas utan bevis, med fel rätt och med spelarens eget bevis. `sokSpelare` nekas utan `spelare.lasa`; `%` och `_` söks som vanliga tecken | `konto` | A |
| Provaktören | Varje person i fixturen loggar in genom `loggaIn`. Det avstängda medlemskapet loggar in: bolaget prövas i nästa körning | `prov/fixtur/aktor` | A |
| B5 | **S** Varje rätt mot varje roll och vy. `chief` och `developer` bara i sin vy. En påhittad roll, vy eller rätt får ingenting. Chef nekas `spel.publicera` | `roller` | B |
| I6 | **S** Ett nekat fall per rad i tabellen för `provaBegaran`. Inget av dem når databasen (poolen kastar om den hämtas) | `begaran` | B |
| Sidorna | Platshållare: rätt sida, för många led, exakt före platshållare, `%`. Fel värd, ram från en annan sajt | `begaran` | B |
| Sidorna | **S** `provaSida` släpper inte in `developer` i vyn Chef och inte ett konto utan rätten. `las` ser samma ögonblicksbild som prövningen | `skydd` | B |
| Regel 6 | **S** En skrivande rutt som aldrig läser om aktören rullas tillbaka och ger 503 | `skydd` | B |
| Regel 6 | **S** En session som återkallas mellan första läsningen och transaktionen stoppar skrivningen | `skydd` | B |
| Kroppen | Tak, trasig UTF-8, fel typ, lista i stället för objekt, okänt fält, och fält som `aktor`, `roll` och `session` | `skydd` | B |
| Svar | **S** Ett kastat fel med SQL, adress, e-post eller nyckel i texten kommer aldrig ut i svar eller logg | `svar` | B |
| I5 | **S** Funktionen efter commit körs aldrig när transaktionen rullas tillbaka. Försöket i taket lämnas då tillbaka | `skydd` | B |
| Starten | Två samtidiga anrop delar en pool. Ett fel vid start görs om. Fel ursprung, dubbla sidor och en `lankvag` utanför `sidor` kastar | `app` | B |
| Regler | Gränserna för namn, lösenord, e-post, visningsnamn och profil, också emoji, NFC och osynliga tecken. `maskeraEpost` visar aldrig mer än ett tecken före @ | `regler` | B |
| I3 | **S** Med fyrtio gissningar redan gjorda ger tolv samtidiga från två anslutningar tio `ej_inloggad` och två `for_manga`. Ett enda nät låser inte ut ägaren, många nät stannar vid femtio, och ett nytt lösenord med länk släpper spärren (`lank`). En tillbakarullad inloggning räknas ändå. Taket finns kvar med en ny app | `forsok` | C |
| I3 | Okänt konto, fel lösenord, öppen inbjudan, spärrat konto och fel yta ger samma kod, samma kropp och en lösenordsberäkning var | `inloggning` | C |
| I3 | Utgångna rader städas av två samtidiga anrop utan att de låser fast sig. Databasfel nekar | `forsok` | C |
| I4 | **S** Två anslutningar tar samma namn samtidigt som spelare, bolagskonto och Scoutkonto, i alla par: en vinner, den andra får `upptaget` utan databastext | `registrering` | C |
| I5 | Ett misslyckat mejl ändrar inget och sägs i svaret. Mejlet provas med en påhittad `fetch` | `scoutkonton`, `mejl` | C |
| B4 | **S** Ett fel i journalen rullar tillbaka `bjudInScout`, `skickaOm`, `bytRoll`, `taBortScout` och `sattSpelarlosenord` | `scoutkonton` | C |
| Scoutkonton | **S** Två administratörer tar bort varandra samtidigt: en är kvar, ingen låser fast sig. Ingen ändrar sig själv. Vyn Utvecklare nekas allt | `scoutkonton` | C |
| Första kontot | Kontot som `skapaForstaScoutkonto` skapar loggar in, med 64 tecken i namnet och 256 i lösenordet | `inloggning` | C |
| Registrering | **S** Fel efter att spelaren skapats: varken konto, namn, spelare eller session finns kvar. `skapad: false` loggar aldrig in någon. Felet `saknas` ur `skapa` går igenom | `registrering` | C |
| Profil | **S** Två samtidiga byten av samma profil blir klara utan låsning | `profil` | C |
| Webbläsaren | `./regler` drar inte in `node:`, `pg` eller `grund/databas` | `npm run granser` | 0 |

- **Registreringen utan plånbok:** `webb` får inte skriva i `play.players`, och `play.create_player` finns inte här. Provet skapar därför som `db.admin`, i sin egen provdatabas, en ersättare med annat namn (`SECURITY DEFINER`, körrätt till `webb`) som lägger in konto, namn och spelare. `skapa` i provet anropar den.
- **De två proven som text (del C).** `planbok-registrering.test.ts.txt`: hela kedjan med den riktiga `skapaSpelare`: startkredit, journalrad och session, och att avstängt, borttaget och okänt bolag ger samma nej. `planbok-kontolas.test.ts.txt`: **S** samma administratör spärrar en spelare och byter spelarens lösenord från två anslutningar, i båda ordningarna och med spelarens id både lägre och högre. Skriv mot typerna i `dorrar.md` 2.5. Första raden säger att filen hör hemma i `grund/planbok/prov/`.
- **Spara tid:** varje `scrypt` tar en märkbar stund. Räkna fixturens lösenord en gång per fil och använd få konton i de samtidiga proven. `kor.ts` avbryter en fil efter fem minuter.

## 5. Beroenden

Inga nya npm-paket, så ingen version att slå upp. Bara paket i repot, alla med `0.0.0`:

| Paket | `dependencies` | `devDependencies` |
|---|---|---|
| `@scout/grund-konton` | `@scout/grund-databas` | `@scout/prov-databas`, `@scout/prov-fixtur` |
| `@scout/grund-bolag` | `@scout/grund-databas`, `@scout/grund-konton` | – (nästa körning: samma två prov-paket) |
| `@scout/prov-fixtur` | `@scout/grund-konton` läggs till | oförändrat |

Slump och avtryck kommer ur `node:crypto`, mejl går med `fetch`. `package-lock.json` skrivs bara av `npm install` i förberedelsen.

## 6. Ändringar i granser.json

```json
"rena": ["spel/*/karna", "spel/*/kontrakt", "grund/konton/regler.ts", "grund/bolag/slug.ts", "grund/bolag/behorighet.ts"]
```

`aldrig_i_webblasaren` får fyra rader: `"grund/konton/index.ts"`, `"grund/konton/kanal.ts"`, `"grund/bolag/index.ts"` och `"grund/bolag/borttagning.ts"`.

- Ägarna till de åtta `identity`-tabellerna står redan rätt. Läsarna ändras inte.
- Raderna i `dorrar` (`grund/databas/utfarda.ts`, `grund/bolag/borttagning.ts`, `grund/konton/kanal.ts`) kommer med steg 3:s öppning, som lägger in nyckeln. Här finns den inte.
- `rena` följer importerna: `regler.ts`, `roller.ts` och `visningsnamn.ts` får varken läsa klockan, `node:` eller `fel.ts`.

## 7. Förberedelsen (del 0)

1. `package.json` och `LAS-MIG.md` för båda paketen, och raderna i `prov/fixtur/package.json` och dess `LAS-MIG.md`. Sedan `npm install`.
2. `granser.json` enligt avsnitt 6.
3. `konton/typer.ts` med alla typer i `dorrar.md` 2.6, rättade enligt 3.1, och de inre i 3.3. `konton/fel.ts` och `konton/roller.ts` färdiga. `Yta`, `Roll`, `Vy`, `Ratt` och `Sprak` står i `roller.ts`, eftersom `typer.ts` läser `grund/databas` och de rena filerna inte får dra in den.
4. Varje annan fil i `grund/konton` med signatur och en kropp som kastar `KontoFel('lagring')`. Argumenten börjar med `_`, så att linten är grön. De inre funktionerna i 3.3 ingår. Rena filer (`regler.ts`, `visningsnamn.ts`) kastar ett vanligt `Error`, eftersom de inte får läsa `fel.ts`.
5. `konton/index.ts` och `konton/kanal.ts` med de exakta namnen i 3.1, och `prov/dorr.test.ts`.
6. `grund/bolag` enligt avsnitt 1: `index.ts`, `typer.ts` och `fel.ts` färdiga, listorna med innehåll, funktionerna kastar `BolagsFel('lagring')`, utom i de rena `slug.ts` och `behorighet.ts`, som kastar ett vanligt `Error`. Ingen mapp `prov/`.
   - `UPPTAGNA`: `chef`, `spelbolag`, `logga-in`, `studio`, `lobby`, `api`, `profil`, `historik`, `shared-room`, `_next`, `visning`.
   - `VYNS_RATT`: `oversikt` → `oversikt.lasa`, `spel` → `spel.lasa`, `scener` → `scen.lasa`, `rapport` → `rapport.lasa`, `team` → `team.lasa`.
   - `JOURNALHANDLINGAR`: listan i `dorrar.md` 2.7 och dessutom `account.create`, som `002-forsta-konto.sql` skriver.
7. `prov/fixtur/aktor.ts` med signaturen ur `dorrar.md` 2.2 och ett kast.
8. `npm run kontroll` är grön innan delarna börjar.

**Sidlistan** är argumentet `sidor` i `skapaApp`, med platshållare. De verkliga sidorna skrivs i etapp 5.

Varje ändrad rad i `granser.json`, `prov/fixtur/package.json` och `package-lock.json` skrivs ordagrant i kvittot, eftersom steg 3 och 5 byggs samtidigt.

## 8. Delarna

| Del | Id | Äger | Väntar på |
|---|---|---|---|
| **A Kontots grund** | `kontots-grund` | `grund/konton/{losenord,konto,kaka,aktor,session,lank,kanal}.ts`, `grund/konton/prov/{losenord,konto,kaka,aktor,session,lank,kanal}.test.ts`, `prov/fixtur/aktor.ts`, `prov/fixtur/aktor.test.ts` | B:s `begaran`, `svar` och `app` för `kanal` och `lank`. C:s `forsok` för `lank`. C:s `loggaIn` för provaktören |
| **B Skyddet** | `skyddet` | `grund/konton/{regler,visningsnamn,begaran,kropp,svar,fellogg,app,skydd}.ts`, `grund/konton/prov/{roller,regler,begaran,svar,app,skydd}.test.ts` | A:s `session` och `aktor` för `skydd`. C:s `forsok` för taket |
| **C Kontots flöden** | `kontots-floden` | `grund/konton/{forsok,nat,inloggning,registrering,scoutkonton,spelarlosenord,profil,mejl}.ts`, `grund/konton/prov/{forsok,inloggning,registrering,scoutkonton,spelarlosenord,profil,mejl}.test.ts`, de två textfilerna i `nystart/etapp-4/steg-4-konton/` | A:s `session`, `konto`, `aktor` och `lank`. B:s `regler`, `svar` och `app` |

- **Ordning inne i delarna,** så att ingen väntar länge. A: `kaka`, `losenord`, `aktor`, `session`, `konto`, sedan `lank`, `kanal` och provaktören. B: `regler`, `svar`, `app`, `begaran`, `kropp`, `fellogg`, sedan `skydd`. C: `nat`, `forsok`, `mejl`, sedan flödena. En fil sparas först när den typkontrollerar, eftersom alla står i samma arbetskopia.
- Är en annan dels fil inte klar skrivs koden och provet ändå mot signaturen. Provet körs när filen finns, och hopsättningen kör allt.
- `index.ts`, `typer.ts`, `fel.ts`, `roller.ts`, `prov/dorr.test.ts`, `LAS-MIG.md`, båda paketens `package.json`, `granser.json` och hela `grund/bolag` ändras bara av förberedelsen och hopsättningen. En del som behöver en rad där skriver den i sitt kvitto.
- Alla tre rör behörighet och får extra hög nivå.

**Klart när:** med rollen `webb` loggar det första Scoutkontot in, bjuder in en administratör till, som väljer lösenord med länken, loggar in, blir av med sitt konto och nekas vid nästa anrop. En spelare registrerar sig med provets ersättare. Rollen `spelserver` läser om spelarens session under lås men inte lösenordet. Och `npm run kontroll` är grön.

## 9. Risker och det som lämnas

| Nr | Risk | Sannolikhet 1–5 | Påverkan 1–5 | Vad planen gör |
|---:|---|---:|---:|---|
| 1 | Ett fel i `skyddad()` eller `lasOmAktor()` blir ett hål i alla ytor | 3 | 5 | En skrivning utan omläsning rullas tillbaka. Proven märkta **S**. Radvis granskning |
| 2 | Spelserverns kanal kan inte rulla tillbaka i efterhand | 2 | 5 | `provaUnderLas` är prövningen. Steg 6 gör porten `behorig` obligatorisk och steg 7 provar varje kommando |
| 3 | Registreringen möter plånbokens riktiga funktion först när steg 3 är inne | 3 | 3 | Typen `SkapaSpelare`, och provet som text |
| 4 | Delarna väntar på varandras filer | 3 | 2 | Alla inre signaturer finns från början, i en importordning utan cirklar |
| 5 | Någon låser ut ett konto genom att gissa fel | 2 | 3 | Ett enda nät räcker inte längre: det krävs minst fem nät och 50 fel. Angreppet går att upprepa varje kvart, så spärren släpper inte av sig själv så länge det pågår. Ett nytt lösenord med länk släpper den, men det första Scoutkontot har ingen e-post och kan inte få en länk. Den som är inloggad påverkas inte. Priset är att den som har många nät får 50 gissningar per kvart mot 10 förut |
| 6 | Begäran om nytt lösenord svarar långsammare när ett mejl skickas, så tiden kan avslöja att kontot finns | 2 | 2 | Som i dag. Taket är tre per konto och tio per nät |

**Till ledaren**

| Vad | Vart |
|---|---|
| Rätten i spelarens eget bevis heter **`egna_pengar.lasa`**. `spelarhistorik` och allt annat i `./rapport` som tar spelarens bevis måste godta just det ordet i `kravLasbevis` | Steg 3 |
| De två textproven till `grund/planbok/prov/`, och `@scout/grund-konton` som utvecklingsberoende i `grund/planbok/package.json` | Den av steg 3 och 4 som går in sist |
| Raderna i `dorrar` som avsnitt 6 nämner. En rutt som importerar `@scout/grund-konton/kanal` stoppas först av den regeln; `form.ts` godtar den i dag | Steg 3:s öppning |
| Ändringarna i 3.1 förs in i `dorrar.md` 2.6 och 2.7, och `account.create` i `Handling` | Ledaren |
| Ett nej har formen `{ kod, begaran }`. Spelserverns kanal bör svara likadant. Ingressen måste låta `origin` gå igenom | Steg 7 |
| Utvecklarens vy har inte `spel.lage`, så den som publicerar i studion kan inte öppna spelet. Så säger `plan-5.md`. Ska utvecklaren kunna lägga ut ett spel själv räcker ett ord i `roller.ts` | Steg 5, etapp 5 |
| Ägarens önskemål att det ska vara mycket lättare att para ihop bakgrund, bord och dealer med ett bolag. Konton gör det inte svårare: båda Scouts vyer har `scen.tilldela`, och en färdig scen ges till ett bolag med en rad i `publish.operator_scenes`. Själva flödet byggs i publiceringen och på sidorna | Steg 5, etapp 5 |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| Hela `grund/bolag`: koden, 65 gamla fall och proven av B1–B4 och O1 | Nästa körning, del D och E |
| Aktiveringen av medlemskap när lösenordet väljs | Del E, genom `efter` i `valjMedLank` |
| Rutter, sidor, returadressen efter inloggning (I7), miljövariablernas namn | Etapp 5 |
| Förarbete före transaktionen i `skyddad()`, som den första uppladdningen behöver | Etapp 5, steg 1 |
| Signerad klientadress genom ingressen | Steg 7 |
| Utdelning av rollerna `chief` och `developer` | När ägaren vill ha en spärr mellan vyerna |
| Ett riktigt mejl | Nyckel och avsändare kräver ägarens ja |
