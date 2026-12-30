# 5.0 PR 3a: inloggning, rollval, återväg, utloggning och skalen

**Slutsats:** ett formulär för alla, ett rollval för Scout, en återväg som bara går till egna sidor, och skal med meny för chefen och bolaget. `/spelbolag` prövar medlemskapet. Fyra delar, omkring 1 400 rader med prov (skattat). Inget nytt paket utifrån, och `grund/` ändras inte: alla dörrar finns.

## 1. Innehåll

| Fil i `ytor/webb/` | Vad |
|---|---|
| `sidor.ts` | Nya rader: `/logga-in/roll`, `/spelbolag/[bolag]`, och med `kommer`: `/chef/bolag`, `/chef/konton`, `/spelbolag/[bolag]/rapport`, `/spelbolag/[bolag]/team`. Raden `/visning/roll` stryks |
| `adress.ts` | Ren. Känner igen en adress mot sidlistan och tvättar sökfrågorna. Flyttas ur `sida.ts` och blir strängare |
| `sida.ts` | `inloggade()`: vem besökaren redan är |
| `delar/skicka.ts` | Ett försök per klick. Ett okänt svar är aldrig lyckat |
| `delar/skal.tsx`, `delar/meny.ts` | Skalet ritar bara. Menyn räknas ur `sidor.ts` |
| `delar/utloggning.tsx` | Knappen *Logga ut*, med fel om det misslyckas |
| `app/logga-in/tillbaka.ts` | Ren. Återvägen, starten per konto och vad `/logga-in` ska visa |
| `app/logga-in/{page,formular}.tsx`, `skicka.ts` | Sidan, formuläret och händelsen bakom knappen |
| `app/logga-in/roll/page.tsx` | Rollvalet, flyttat från visningen |
| `app/chef/page.tsx` | Skal och fyra rutor med streck |
| `app/spelbolag/page.tsx`, `bolagsval.ts`, `[bolag]/page.tsx` | Listan, eller vidare om bolaget är ett. Bolagets start med menyn Spel, Rapport, Team |
| `app/forbidden.tsx` | Får *Logga ut* på en skyddad adress. Annars sitter ett konto utan bolag fast |
| `app/page.tsx` | *Logga in* öppnas. *Spela* står kvar med *Kommer* |
| `app/api/konto/{logga-in,logga-ut}/route.ts`, `app/api/konto/indata.ts` | De två rutterna och prövningen av kroppen |
| `rutt.ts` bredvid varje `route.ts`, också hälsans | Väg, metod och skydd, till provet av varje rutt |
| `texter/` | `spelare/{logga-in,utloggning,entre}.ts` och `fel/konto.ts` på två språk. `chef/{roll,meny,oversikt}.ts` och `spelbolag/{meny,start}.ts` på svenska |
| `app/visning/roll/`, `texter/visning/roll.ts` | Stryks: den riktiga sidan finns. Visningens start länkar till chefens exempel |
| `prov/klick/startat/sidan/`, `LAS-MIG.md` i webben och i `prov/klick` | Prov och dokument |

**Regler för byggarna**

- **`valfri` skrivs på ett ställe:** raden `/logga-in/roll` i `sidor.ts`, med rätten `bolag.lasa`, som båda vyerna har. `inloggade()` läser kravet ur samma rad. Ett prov räknar raderna.
- **Ingen slinga.** `/logga-in` skickar bara vidare den vars session gäller, aldrig den som bara har en kaka. Gäller `till` en annan ytas sida än den besökaren är inloggad på visas formuläret.
- **Återvägen** godtar en sida ur `SIDOR` som är byggd och som kontot får se, och för en spelare det som `lasSpeladress` läser. Aldrig något under `/logga-in` eller `/visning`. Adressen byggs om ur listan och skickas aldrig vidare som den kom. Ett fast led går före en platshållare, och `[bolag]` ska vara ett giltigt bolagsnamn (`arBolagsslug`). Allt annat ger kontots start.
- **Start:** Scout med en byggd vy: vyn. Annars rollvalet, som bara visar kontots egna vyer. Bolag: `/spelbolag`. Spelare: `/lobby` när raden finns och är byggd, annars `/`.
- **Medlemskapet:** `/spelbolag` läser `minaBolag` i `las`. Noll bolag ger 403, ett ger vidareskick, flera ger listan. `/spelbolag/[bolag]` läser `bolagBakom(tx, aktor, slug, 'spel.lasa')`. Ett bolag som inte finns och ett som är någon annans ger samma 403.
- **Formuläret** har `method="post"` och en knapp som är avstängd tills sidan är levande. Då skickar inte heller Enter. Fälten är öppna hela tiden, så att lösenordshanteraren kan fylla i. Lösenordet töms före anropet och sparas aldrig i sidans läge.
- **Fel** skrivs ur `texter/fel/konto.ts`. `ej_inloggad` och `ogiltigt` ger samma mening vid inloggningen. `for_manga` säger hur länge man väntar.
- **Utan inställningar** (`saknade()` är inte tom) visar `/logga-in` *Det går inte att logga in just nu* och en väg till startsidan, inget formulär. Rutten svarar 503 med bara en kod.
- **Efter utloggning** går man till `/`, inte `/logga-in`: där skulle en annan ytas session skicka vidare direkt.
- Bolagets skal visar bolagets namn, inte personens. Alla inbjudna heter *Inbjuden* tills namnet går att byta (kvittot från 2c).
- Rutorna på översikten är Insats, Utbetalning, Resultat och Rundor med `—`, och en rad som säger att siffrorna kommer.
- `visning.test.ts` nekar `fetch` i hela `delar/`. Den ska i stället följa importerna från `app/visning`, så att visningen fortfarande aldrig når `skicka.ts`.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Kortet *Utvecklare* öppnas, länkarna *Till studion* och *Till chefens sidor*, återväg under `/studio`, prov med tvingade färger och 200 % text | PR 4 |
| Glömt och välj lösenord, nyckeln ur adressen | PR 3b |
| Skapa konto. Länken visas inte än | PR 5 |
| Innehållet i chefens och bolagets sidor, `medBolag`, utloggning med osparat arbete | 5.3 |

Blir leveransen över 1 500 rader flyttar länken *Byt bolag* och proven i smal bredd till PR 4.

## 2. Det ägaren ser

Kommandot är `node prov/klick/start.ts`. Adress, två användarnamn och nya lösenord skrivs ut.

1. Startsidan: *Logga in*. Scouts konto får *Vad ska du göra?* med *Chef*, och *Utvecklare* märkt *Kommer*.
2. *Chef*: menyn Översikt, Bolag, Konton, fyra rutor med streck, och *Logga ut*.
3. Öppna `/chef` utloggad och logga in: man kommer till `/chef`, utan rollval.
4. Bolagets konto får välja Provbolaget eller Scout, och ser menyn Spel, Rapport, Team.
5. Fel lösenord ger ett lugnt besked.

På webben syns inloggningssidan i sitt lugna läge tills inställningarna är satta.

## 3. Dörrar

```ts
// adress.ts
export function hittaSida(adress: string): { rad: Sidrad; adress: string } | null; // byggd ur listan, bara sidans egna frågor
export function egenAdress(rad: Pick<Sidrad, 'vag' | 'sok'>, adress: string): string | null;

// app/logga-in/tillbaka.ts
export type Inloggad = { yta: Yta; vyer: readonly Vy[] };
export function start(inne: Inloggad): string;
export function landning(inne: Inloggad, till: string | null): string; // giltig återväg, annars start
export type Lage = { slag: 'stangt' } | { slag: 'vidare'; till: string } | { slag: 'formular' };
export function avgorLage(v: { klar: boolean; till: string | null; inne: readonly Inloggad[] }): Lage;

// sida.ts. Tom lista utan kaka, utan giltig session och vid fel
export function inloggade(huvuden: Headers): Promise<readonly Inloggad[]>;

// delar/skicka.ts
export type Utfall<T> = { ok: true; data: T } | { ok: false; kod: KontoFelKod | 'okant'; vanta?: number };
export function skicka<T>(vag: `/api/${string}`, kropp: object, las: (ra: unknown) => T | null,
  val?: { metod?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; hamta?: typeof fetch }): Promise<Utfall<T>>;
export function ettITaget<A extends unknown[]>(gor: (...a: A) => Promise<void>): (...a: A) => Promise<void>;

// delar/meny.ts, delar/skal.tsx, delar/utloggning.tsx
export function menyFor(yta: 'chef', aktuell: string): readonly Menyval[];
export function menyFor(yta: 'spelbolag', aktuell: string, bolag: string): readonly Menyval[];
export function Skal(p: { hem: string; vem: string; yta: Yta; meny?: readonly Menyval[]; hoger?: ReactNode; children: ReactNode }): ReactNode;
export function Utloggning(p: { yta: Yta; sprak?: Sprak }): ReactNode;

// texter/fel/konto.ts och rutt.ts bredvid en rutt
export function feltext(utfall: { kod: string; vanta?: number }, sprak: Sprak): string; // okänd kod ger den allmänna texten
export const RUTT = { vag: '/api/konto/logga-in', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad; // typen står i sidor.ts
```

`POST /api/konto/logga-in` tar exakt `{ namn, losenord }` och ger `{ yta, vyer }`. `POST /api/konto/logga-ut` tar exakt `{ yta }` och ger `{ ok: true }`. Båda är `oppen` med `slag: 'skriv'`.

## 4. Prov

**Ur gamla scoutgaming** (fallen är räknade i källan)

| Prov | Hit | Resten |
|---|---:|---|
| `studio-login` | 6 av 12 | 4 till PR 3b, 2 utgår |
| `studio-login-client` | 9 av 10 | 1 till PR 3b |
| `studio-login-form` | 3 av 4 | 1 prövade bara sin egen fixtur |
| `partner-login` | 5 av 6 | 1 utgår med de tre dörrarna. Rad 167 går att ta nu, så 5.3 slipper den |
| `game-entry`, rad 119 och 148; `blackjack-entry-http`, rad 79 | 3 | – |
| `partner-session-actions` | 4 av 9 | 4 utgår: byta konto och två samtidiga kakor. Rad 157 till 5.3 |
| `workspace-surface-pages`, rad 85, 150, 184, 291 och 343 | 5 | – |
| `workspace-surfaces`, rad 57, 70 och 103; `partner-permission-matrix`, rad 200 och 214; `partner-admin-workspace`, rad 365 | 6 | Rad 6 till PR 4, rad 113 till 5.3 |

Av de övriga uppskjutna är `studio-native-runtime` mött i PR 2, `studio-admin-contract` utgår, `player-registration` går till PR 5 och `table-address-api` till 5.2 PR 3. De 41 fallen skrivs om till färre och tätare.

| Nytt prov | Fäller |
|---|---|
| `app/logga-in/prov/tillbaka.test.ts` | Annan värd, `//`, `\`, `/\`, `..`, kodade tecken, styrtecken, `#`, dubbel eller okänd fråga, okänd sida, sida som kommer, annan ytas sida, `/logga-in` själv. Fel start för någon av de sex kontotyperna |
| `delar/prov/skicka.test.ts` | Omförsök, 200 med fel form, HTML, omdirigering och avbrott som räknas som lyckat. Serverns text i utfallet. Två anrop vid dubbelklick |
| `app/logga-in/prov/skicka.test.ts` | Lösenordet kvar i fältet före anropet, ett sent svar som byter sida, olika text för fel namn och fel lösenord |
| `prov/rutter.test.ts` | Rutt utan `rutt.ts`, eller med annat skydd än koden. Kropp med ett fält för mycket. **Utan inställningar:** annat än 503, ett namn eller värde i svaret |
| `prov/sidor.test.ts`, `prov/sida.test.ts` | `valfri` på en andra rad. Menyval utan rad. `inloggade()` som frågar databasen utan kaka |
| `prov/feltext.test.ts` | En kod utan text på något språk |

**Mot det startade programmet**, i `start.test.ts`, för två filer som bygger webben samtidigt förstör för varandra:

- **Varje rad i `sidor.ts` och varje rutt mot sju konton** genom den riktiga inloggningen: ingen, spelare, bolag, bolag utan medlemskap, `chief`, `developer`, `admin`. Provet lägger in de konton som saknas i den egna databasen. Kontot utan medlemskap nekas på `/spelbolag` och på `/spelbolag/provbolaget`, och provet faller om prövningen tas bort.
- **I Chrome:** båda provkontona, fel lösenord, rollvalet, återvägen, utloggningen, och bakåtknappen efter den. Två ytor inloggade samtidigt: bara den enas kaka försvinner. Enter med avstängda skript lämnar ingen uppgift i adressen. Tom konsol, utom det väntade svaret 401.
- **Utan inställningar:** samma bygge startas en gång till med tom databasadress. `/` och `/logga-in` ger 200, utan formulär, och `/api/halsa` säger `klar: false`.

Jobbet `klick-sidan` har 4 minuter. Skriv den uppmätta tiden i kvittot. Provet använder startprogrammets egna portar, 4440 till 4449. Sidor som öppnas för hand får 4550 till 4559.

## 5. Beroenden, delade filer och till ledaren

`ytor/webb/package.json` får `@scout/grund-publicering`, och `@scout/grund-bolag` flyttas från `devDependencies` till `dependencies`. `package-lock.json` ändras bara i posten `ytor/webb`. Båda är repots egna paket. **`granser.json` ändras inte:** ytorna får läsa nedåt, och bara de rena dörrarna `./adress`, `./slug` och `./regler` når webbläsaren.

Lobbyn ändrar troligen också `sidor.ts`, `app/page.tsx` och `texter/spelare/entre.ts`. Håll raderna få, och skriv var och en i kvittot.

**Till ledaren**

1. Produktionen behöver `PUBLIK_ADRESS` och `WEBB_DATABAS_URL` (rollen `webb`) i webbens projekt, en databas med schemat och Scouts första konto. `VERCEL` ska vara synlig för programmet, annars delar alla besökare samma tak för försök. Finns bara det ena av de två första ligger sidan kvar i sitt lugna läge.
2. `PUBLIK_ADRESS` måste vara den adress besökaren använder. Inloggningens rutt är den första som kräver det: en annan värd får 403, fast hälsan svarar 200.
3. Dörren för att byta visningsnamn på ett bolagskonto saknas fortfarande. Den stoppar inget här.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `karna` | Listan, adressen, återvägen, `skicka.ts` i `delar/`, rutterna, `package.json` | Inget. **Skriver först av allt** `package.json`, raderna i `sidor.ts` och signaturerna i avsnitt 3 som är dess egna |
| `inloggning` | Inloggningssidan, formuläret, felen, entrén | Läser dörrarna från `karna` |
| `skalen` | Skal, meny, utloggning, rollval, chefen, bolaget, 403, visningen | Läser dörrarna från `karna`. Börjar med signaturerna i `delar/` |
| `klickprov` | `prov/klick/` | Skriver proven mot avsnitt 1 till 3. Kör dem när de andra är klara |

Bara `karna` kör `npm install --ignore-scripts`. `sidor.test.ts` blir grönt när `skalen` är klar. Ändras en signatur skriver delen det i sitt kvitto.
