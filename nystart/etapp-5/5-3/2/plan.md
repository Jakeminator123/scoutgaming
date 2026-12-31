# 5.3 PR 2: chefen tar in ett bolag

**Slutsats:** chefen skapar ett bolag, lägger till och tar bort dess scener och bjuder in dess personal. Teamet syns i båda ytorna. Leveransen har de första rutterna som ändrar något under `/chef` och `/spelbolag`: sex stycken, alla `skyddad()`. Tre delar, omkring 1 420 rader med prov (skattat). `grund/`, `innehall/` och `granser.json` ändras inte. Mejlet saknas än, så ingen riktig person kan välja lösenord.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs.

| Fil | Vad | Del |
|---|---|---|
| `sidor.ts` | Team förlorar `kommer`. Två rader sist: `/chef/bolag/nytt` (`bolag.skapa`) och `/chef/bolag/[bolag]/team` (`team.lasa`), båda vyn `chef` | karna |
| `package.json`, rotens `package-lock.json` | Beroendet `@scout/innehall-scener`, som finns i repot | karna |
| `miljo.ts` | `mejl()`, som är `null` tills 5.0 PR 3b. `app()` läser samma | karna |
| `delar/med-bolag.ts` | `medBolagHosChefen` bredvid `medBolag`, och `formSist` | karna |
| `delar/inbjudan.ts` | Bjuder in, stoppar en dubblett och skickar brevet efter commit | karna |
| `delar/andring.ts` | Ett klick i webbläsaren, utan React. Efter ett oklart svar är knapparna låsta tills sidan lästs om | karna |
| `app/chef/bolag/nytt/adress.ts` | Adress ur namn, och om den duger. Samma kod i formuläret och i rutten | karna |
| `app/api/bolagskroppar.ts` | De fyra kropparna. Exakt sina fält, annars nej | karna |
| `app/api/chef/bolag/route.ts`, `…/[bolag]/{scener,team,team/medlem}/route.ts` | Chefens fyra rutter, med `rutt.ts` bredvid var och en | karna |
| `app/api/spelbolag/[bolag]/{team,team/medlem}/route.ts` | Bolagets två rutter, med `rutt.ts` | karna |
| `app/chef/bolag/nytt/{page.tsx,nytt-bolag.tsx,nytt-bolag.ts}` | Formuläret med två fält, och dess logik | nytt-bolag |
| `app/chef/bolag/page.tsx`, `[bolag]/page.tsx` | Länkarna *Nytt bolag* och *Team* | nytt-bolag |
| `app/chef/bolag/[bolag]/scener.tsx`, `scenknapp.tsx` | *Ta bort* per scen med en bekräftelse, och knappen som båda delar | nytt-bolag |
| **`app/chef/bolag/[bolag]/lagg-till.tsx`** | **Beställd av etapp 6.** Läser själv scenerna och bär sina egna ord. 6.1-3 tar bort filen, och dess import och rad i `page.tsx` | nytt-bolag |
| `texter/chef/{bolag,nytt-bolag}.ts` | Orden | nytt-bolag |
| `delar/team.ts`, `delar/teamvy.tsx`, `texter/team.ts` | Teamet: raderna, vad som får göras, formuläret. En vy för båda ytorna | team |
| `app/chef/bolag/[bolag]/team/page.tsx`, `app/spelbolag/[bolag]/team/{page.tsx,teamet.ts}` | De två sidorna, och bolagets läsning | team |

**Så fungerar det**

| Läge | Vad som händer |
|---|---|
| Nytt bolag | Namn och adress. Adressen följer namnet tills chefen skriver en egen. Den syns hel, och under fältet står att den inte går att ändra. Bolaget får Scouts valuta, som inte visas. Sedan öppnas bolagets sida |
| Adressen är upptagen, också av ett borttaget bolag | 409, *Adressen är upptagen*. En adress som en sida har (`lobby`, `studio`) är ett nej i fältet och 422 från servern |
| Adressen `nytt` | Nej i fält och rutt. Annars döljer sidan `/chef/bolag/nytt` bolaget. Räknas ur `sidor.ts` |
| Svaret kom inte fram | *Kunde inte bekräftas*. Är adressen sedan upptagen sägs att bolaget kan vara skapat, med en länk till listan |
| Lägg till en scen två gånger | 200 båda gångerna, en rad i journalen. Bara en scen med godkänd version och utan spärrad rättighet går att lägga till, och servern prövar det |
| Ta bort en scen | Bekräftelsen säger att spel som redan använder scenen fortsätter |
| Bjud in | Bolaget har inget rollval: den inbjudna blir läsare. Chefen väljer roll. Den första får *Administratör* förvalt, sedan *Läsare* |
| Samma inbjudan en gång till | 409 och inget brev, och den första länken gäller. Är inbjudan öppen erbjuds *Skicka igen*, som ger en ny länk med rollen inbjudan har. Två samtidiga *Skicka igen* ger ett brev |
| En avstängd bjuds in | 409. Beskedet säger *Släpp in* först, och *Skicka igen* visas inte |
| Mejlet är inte kopplat | Sidan säger det före och efter, och *Skicka igen* visas inte. Länken visas och loggas aldrig |
| Mejlet faller | *Inbjudan till … är sparad, men mejlet gick inte iväg*, med *Skicka igen* |
| Den som saknar eget namn | Den maskerade adressen, för den som får ändra i teamet. En läsare ser *Utan namn* |
| Oklara rättigheter | Bolagets lista över scener säger det under scenens namn, med förplanens mening |
| Avstängt bolag | Chefen ser teamet och scenerna utan knappar |
| Oläst team eller scener | *Kunde inte läsas*, aldrig ett tomt team |

**Lämnas till senare**

| Vad | Till |
|---|---|
| Byta roll på en medlem (`bytMedlemsroll`). Rollen väljs vid inbjudan | PR 6 |
| Byta namn på, stänga och ta bort ett bolag, och journalen | PR 6 |
| Scenens stillbild. Den kräver filernas värd i webbens inställningar | PR 3a |
| Mejlet, och sidan där den inbjudna väljer lösenord | 5.0 PR 3b |

**Går det mot 1 500 rader** flyttas `app/api/chef/bolag/[bolag]/team/medlem` och chefens *Stäng av* och *Släpp in* till PR 6. Bolagets egna blir kvar.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut.

1. Logga in med `scout-prov`, välj *Chef*, *Bolag* och *Nytt bolag*. Skriv *Norra Kasinot*: adressen blir `norra-kasinot`. Tryck *Skapa bolag*, så öppnas bolagets sida.
2. Under *Scener*: lägg till en, ta bort den och svara på frågan.
3. *Team*, *Bjud in*: `chef@norra.test`. Personen står som `c***@norra.test`, *Inbjuden*, och sidan säger att mejl inte är påslaget än. Rollvalet byter till *Läsare*. Bjud in samma adress igen utan att röra det: *är redan inbjuden*. *Skicka igen* kommer med mejlet.
4. Logga ut. Logga in med `bolag-prov@provbolaget.test`, välj Provbolaget och *Team*: bjud in en läsare och dra tillbaka inbjudan. Bjud in samma adress igen: sidan säger att *Släpp in* kommer först. Något rollval finns inte.
5. Skriv `/spelbolag/norra-kasinot/team`: *Du har inte tillgång*, precis som för ett bolag som inte finns.

## 3. Dörrar

```ts
// delar/med-bolag.ts. Båda tar bolagets lås i en skrivande transaktion, genom bolagBakom
export type Chefslage = { tx: Tx; aktor: ScoutAktor; bolag: Bolag; bevis: Lasbevis };
export function medBolagHosChefen<T>(ratt: Ratt, gor: (p: Chefslage) => Promise<T>): (tx: Tx, aktor: ScoutAktor, p: Med) => Promise<T>;
export function formSist<I>(las: (ra: unknown) => I | null): (ra: unknown) => { las(): I };   // las() kastar BolagsFel('ogiltigt')

// miljo.ts och delar/inbjudan.ts
export function mejl(): Mejl | null;
export type Inbjudan = { epost: string; roll: Bolagsroll; igen: number | null };   // null: ny. Annars sidans sedd
export type Teamet = { team: readonly Medlem[]; adresser: ReadonlyMap<string, string>; sedd: number };
export function lasTeamet(tx: Tx, aktor: Aktor, bolagId: string, farLasaJournalen: boolean): Promise<Teamet>;
export function bjudInEnGang(
  p: { tx: Tx; aktor: Aktor; bolag: Bolag; begaran: string }, u: Inbjudan, brevet?: Mejl | null,
): Promise<() => Promise<Svar>>;                                 // svaret är { skickat: boolean }, lika när inget brev behövs

// delar/andring.ts
export type Andringslage = { laddar: boolean; last: boolean; fel: Extract<Utfall<never>, { ok: false }> | null };
export function skapaAndring<T>(val: {
  visa(lage: Andringslage): void; klar(data: T): void; las(ra: unknown): T | null; hamta?: typeof fetch;
}): { gor(vag: `/api/${string}`, kropp: object): Promise<void> };

// app/chef/bolag/nytt/adress.ts
export function adressUr(namn: string): string;                  // små bokstäver, utan accenter, bindestreck, högst 63 tecken
export function arNyAdress(varde: unknown): varde is string;     // arBolagsslug, och ingen egen sida under /chef/bolag

// app/api/bolagskroppar.ts
export function lasNyttBolag(ra: unknown): { namn: string; adress: string } | null;
export function lasScenandring(ra: unknown): { scen: string; far: boolean } | null;
export function lasInbjudan(ra: unknown): { epost: string; igen: number | null } | null;          // chefens har också roll: lasChefsinbjudan
export function lasMedlemsandring(ra: unknown): { konto: string; revision: number; lage: 'active' | 'suspended' } | null;

// delar/team.ts och delar/teamvy.tsx
export type Teamrad = { konto: string; revision: number; namn: string; du: boolean; roll: string; lage: string; kan: 'avstang' | 'dra_tillbaka' | 'slapp_in' | null };
export function teamrader(team: readonly Medlem[], jag: string, adresser: ReadonlyMap<string, string>): readonly Teamrad[];
export function forvaldRoll(team: readonly Medlem[]): Bolagsroll;
export function Teamvy(p: { rader: readonly Teamrad[]; vag: `/api/${string}/team`; farBjudaIn: boolean; forvald: Bolagsroll | null; sedd: number; mejlPa: boolean }): ReactElement;  // null: inget rollval
```

| Rutt (alla `POST`) | Rätt | Kropp | Svar |
|---|---|---|---|
| `/api/chef/bolag` | `bolag.skapa` | `namn`, `adress` | `{ adress }` |
| `/api/chef/bolag/[bolag]/scener` | `scen.tilldela` | `scen`, `far` | `{ ok: true }` |
| `/api/chef/bolag/[bolag]/team` | `team.administrator`, `tak: 'inbjudan'` | `epost`, `roll`, `igen` | `{ skickat }` |
| `/api/chef/bolag/[bolag]/team/medlem` | `team.lage` | `konto`, `revision`, `lage` | `{ ok: true }` |
| `/api/spelbolag/[bolag]/team` | `medBolag('team.bjud_in')`, `tak: 'inbjudan'` | `epost`, `igen` | `{ skickat }` |
| `/api/spelbolag/[bolag]/team/medlem` | `medBolag('team.lage')` | `konto`, `revision`, `lage` | `{ ok: true }` |

- **Rätten före formen.** `skyddad()` läser kroppen före `gor`. En främling hade då fått 422 i stället för 404, och kontomatrisen fallit. Därför går kroppen under `[bolag]` genom `formSist`, och `las()` anropas inne i `medBolag`.
- **En dubblett** hittas under bolagets lås, på raden som `bjudIn` skriver i journalen: `account.link_sent` är en ny länk till en öppen inbjudan. Är `igen` null kastas `inbjuden` och allt rullas tillbaka.
- **Fel roll:** säger `bjudIn` `finns` prövas den andra rollen en gång, bara för chefen. Går den är inbjudan öppen, och den behåller sin roll. Går inte den heller är svaret `finns`.
- **Två *Skicka igen*:** fick personen en länk efter `sedd` kastas `inaktuell`.
- `route.ts` läser bara `.ts`, aldrig `.tsx` eller `next/*`. Annars går den inte att köra i databasprovet.

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `prov/klick/startat/sidan/bolagsskrivning.test.ts` | nytt | 8 | **Rutterna själva mot databasen, som rollen `webb`,** med riktiga inloggningar. Se nedan |
| `app/chef/bolag/prov/chef-bolag.test.ts` | `admin-company-pages`, 2 av 25 (rad 48, 54) | 5 | Adress ur namn, `nytt` och upptagna ord, det som skickas är det som visas, och ett oklart svar följt av *upptagen* |
| `delar/prov/team.test.ts` | `admin-company-pages`, 6 av 25 (rad 83, 93, 100, 111, 116, 136), och `partner-team-loader`, 6 av 10 | 8 | Bara det som `far` tillåter, revisionen följer med, förvald roll, orden för läge och roll, inbjuden två gånger. Tolv gamla fall blir åtta: flera prövar samma regel |
| `delar/prov/andring.test.ts`, `prov/bolagskroppar.test.ts` | nytt | 4 | Ett klick i taget, låst efter ett oklart svar, och en kropp med ett fält för mycket (`roll` från bolaget) är ett nej |
| `prov/klick/startat/sidan/start.test.ts`, med koden i `bolagen.ts` | `partner-team-loader`, 3 av 10 | 2 | I Chrome: stegen i avsnitt 2, frågan om osparat vid länk, bakåt och utloggning, *Bekräfta* låst medan den körs, fokus tillbaka, 390 och 1280 punkter |
| `delar/prov/meny.test.ts`, `app/logga-in/prov/tillbaka.test.ts` | finns | 0 | Team är öppet. En rad ändras i var |

**`bolagsskrivning.test.ts`** startar bara databasen, som `bolagsgrans.test.ts`:

1. **S** Varje rutt mot utloggad, spelare, fel yta, läsare, annat bolag, okänt bolag och avstängt bolag. Efter varje nej är bolag, medlemmar, scener, länkar och journal oförändrade.
2. **S** A mot B, mot ett okänt och mot ett avstängt bolag ger samma status och kropp, också med en trasig kropp.
3. **S** Två samtidiga tryck på samma bolag: ett 200 och ett 409, ett bolag och en journalrad. Valutan är Scouts. `nytt`, `chef` och versaler ger 422.
4. Samma scen läggs till två gånger samtidigt, och tas bort två gånger: en journalrad var. En okänd och en ej godkänd scen ger nej.
5. **S** Två samtidiga inbjudningar: ett 200 och ett 409, en medlem, och länken i databasen är den första. `igen` byter den. Två samtidiga `igen`, också från chefen och bolaget, ger ett brev. Den sjätte på en timme ger 429.
6. Bolagets administratör når aldrig en annan administratör, och kan inte dela ut rollen.
7. En gammal revision ger 409 och ändrar inget.
8. Med ett mejl i minnet: länken finns bara i brevet, aldrig i svar eller logg. Den inbjudna väljer lösenord med den och ser teamet som läsare. Faller mejlet blir svaret `skickat: false`, och inbjudan står kvar.

S ska ses falla en gång. Provets certifikat ges till Node med `tls.setDefaultCACertificates` före importen av rutterna, `PUBLIK_ADRESS` och `WEBB_DATABAS_URL` sätts i provets egen process, och poolen i `miljo.ts` stängs efteråt. Kontomatrisen i `start.test.ts` prövar de sex rutterna och tre sidorna mot sju konton av sig själv, också en utvecklare mot chefens rutter.

## 5. Beroenden och gränser

`@scout/innehall-scener` läggs i `ytor/webb/package.json`, för `lasAllaScener` och `lasScenval`. Paketet finns i repot, så inget nytt laddas ner. `granser.json` ändras inte: ytorna får läsa `innehall`. `npm run granser` avgör. Inga yttre beroenden.

**Till ledaren**

- **Väntar på mejlet (5.0 PR 3b):** `mejl()` i `miljo.ts` och sidan `/logga-in/valj-losenord`. Till dess kan ingen inbjuden logga in.
- **Önskad dörr i `grund/bolag`:** `Medlem` får `epost: string | null`, maskerad med `maskeraEpost`, i alla lägen. Till dess läser webben den ur journalens senaste 100 rader, så den som bjöds in tidigare än så, och allt en läsare ser, är *Utan namn*.
- **Fel roll går inte att rätta före PR 6.** Den som bjöds in med fel roll kan dras tillbaka, men *Släpp in* ger tillbaka samma roll. `bytMedlemsroll` tar dessutom bara en aktiv medlem.
- **Scenens namn i fixturen ändras inte.** Tre prov läser `scen-1`: `prov/fixtur/innehall.test.ts`, `grund/publicering/prov/tilldelning.test.ts` och `innehall/scener/prov/scenval.test.ts`. En egen liten PR kan ge dem riktiga namn.
- `nytt` stoppas i webben. Det kunde i stället stå i `UPPTAGNA` i `grund/bolag/slug.ts`.
- **Avvikelser från förplanen:** *Byt roll* går till PR 6. Flyttlistan säger ingen e-post i teamets lista: den maskerade visas, annars går två inbjudna inte att skilja åt. *Skicka igen* visas först när mejlet är kopplat, för till dess kan den inte lyckas och varje försök räknas mot taket. Chefens inbjudan kräver `team.administrator`, som i startprogrammet, eftersom chefen väljer rollen. Besked visas i rutan där man tryckte, för `Kvittoplats` sitter inte i webbens layout.
- **Delade filer, varje ändrad rad i kvittot:** `sidor.ts`, `package.json`, `package-lock.json`, `miljo.ts`, `delar/prov/meny.test.ts`, `start.test.ts` och båda `LAS-MIG.md`.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `karna` | Rutterna, skyddet, inbjudan och databasprovet. **Skriver först av allt** `sidor.ts`, beroendet, `adress.ts`, `bolagskroppar.ts` och signaturerna i `delar/` | 560 |
| `nytt-bolag` | Nytt bolag, scenerna och klickprovet | 460 |
| `team` | Teamet i båda ytorna. **Skriver först** `texter/team.ts`, som klickprovet läser | 400 |

De andra två läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills alla sidor finns. `start.test.ts` körs inte lokalt utan i CI. Startprogrammet och skärmbilderna körs en gång, i hopsättningen.
