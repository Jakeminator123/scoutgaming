# 5.0 PR 2: sidorna och vakten

**Slutsats:** webben får en lista över sina sidor, ett skydd som varje sida måste välja, en proxy med säkerhetsregler och fyra sidor i entréns utseende: *Inloggningen öppnar snart*, *Sidan finns inte*, *Du har inte tillgång* och *Något gick fel*. Fyra delar, omkring 1 400 rader med prov (skattat). Inget nytt paket utifrån.

## 1. Innehåll

| Fil i `ytor/webb/` | Vad | Rader (skattat) |
|---|---|---:|
| `sidor.ts` | Enda listan över sidor: adress, sökfrågor, skydd och `kommer`. Ren | 60 |
| `sida.ts` | `oppenSida`, `skyddadSida` och beslutet `avgor` | 110 |
| `miljo.ts` | Läser inställningarna, säger vad som saknas och bygger `App` och databaspool. `klientadress` | 110 |
| `kakor.ts` | Webbens tre kaknamn, `harKaka` och `egnaKakor` | 25 |
| `proxy.ts` | Ny nonce och CSP per svar, tar bort interna huvuden, skriver sidans adress i `x-scout-vag`, signerar två vägar | 80 |
| `next.config.ts` | CSP flyttar till proxyn. De fyra andra rubrikerna står kvar. `authInterrupts` ger ett riktigt 403 | 5 |
| `app/api/halsa/route.ts` | `GET /api/halsa` | 20 |
| `app/logga-in/page.tsx` | Utan formulär: *Inloggningen öppnar snart*. PR 3a byter innehållet | 25 |
| `app/chef/page.tsx`, `app/spelbolag/page.tsx` | De två första skyddade adresserna: rubrik och *Kommer*. PR 3a ger dem skal | 35 |
| `app/error.tsx`, `forbidden.tsx`, `not-found.tsx`, `layout.tsx` | Fel, 403 och 404 i entréns utseende. Layouten sätter `lang` | 90 |
| `app/page.tsx` och de sex sidorna under `app/visning/` | `export default oppenSida(…)`. Annars oförändrade | 40 |
| `texter/sprak.ts`, `texter/spelare/{entre,saknad,fel,logga-in}.ts` | `valjSprak`, typen med `sv` och `en`, orden på båda språken | 110 |
| `texter/chef/oversikt.ts`, `texter/spelbolag/start.ts` | Svenska | 10 |
| `LAS-MIG.md`, `package.json` | Så lägger man till en sida, miljön, CSP | 60 |

| Utanför webben | Vad | Rader |
|---|---|---:|
| `visning/utseende/csp.ts`, dörren `./csp`, `LAS-MIG.md` | CSP som ren funktion för båda apparna | 50 |
| `verktyg/form.ts`, `form.test.ts`, `LAS-MIG.md` | Fyra regler i ett eget stycke | 170 |
| Prov, avsnitt 4 | | 400 |

**Regler för byggarna**

- **Inget kastar vid import eller bygge.** `form.ts` kräver `export const GET = oppen(app(), …)`, så `app()` byggs när rutten laddas. Därför tar den ursprunget ur `PUBLIK_ADRESS`, annars ur `VERCEL_PROJECT_PRODUCTION_URL`, annars `http://localhost:<PORT>`. Ett trasigt värde räknas som saknat. Databasen läses först när poolen behövs, och då kastar den om ett krav saknas: sidan blir *Något gick fel*.
- **Utan ytans kaka frågas inte databasen.** Saknas kakan helt går `skyddadSida` direkt till `/logga-in?till=<adress>`. Det kan bara neka, aldrig släppa in. Så fungerar `/chef` på webben redan utan databas.
- `logga_in` ger vidareskick, `nekad` ger 403, `fel` kastar så att `error.tsx` visas med 500. Går `forbidden()` inte i det byggda programmet: rita samma sida och skriv det i kvittot.
- **Nonce kräver att sidan ritas per anrop.** `oppenSida` och `skyddadSida` läser huvuden, och layouten gör det också, så att 404 inte blir statisk. Beviset är bygget: ingen sida är märkt som statisk.
- CSP: `script-src 'self' 'nonce-…'`, aldrig `unsafe-inline`. `style-src 'self' 'unsafe-inline'` utan nonce, för dialogen och rullistan skriver egna stilar och en nonce stänger av `unsafe-inline`. `unsafe-eval` och `ws:` bara i `next dev`. Exakt en CSP-rubrik per svar.
- `matcher` hoppar över `_next/static`, `_next/image` och `icon.svg`, men aldrig förhämtningar: de behöver `x-scout-vag`.
- **`x-scout-vag` sätts bara av proxyn**, och ett inkommet värde kastas. Saknas det blir svaret `fel`.
- **`klientadress`:** på Vercel (`VERCEL=1`) bara `x-vercel-forwarded-for`, och bara om den är exakt en giltig adress. Annars `null`. Aldrig `x-forwarded-for`. Enligt Vercels dokumentation (läst 30 december) sätter plattformen båda själv för att hindra förfalskning, men bara `x-vercel-forwarded-for` står kvar när en annan proxy ligger framför. Proxyn får inte ta bort den på vägen till våra egna rutter.
- **Signera:** först `signeradVag`, och bara `kommando` och `skobevis`. Sedan `egnaKakor`, sedan `signera`. `host` ska stå kvar: Next skriver `x-forwarded-host` ur den (läst i 16.4.6). `lasIngress` kastar när bara `PUBLIK_ADRESS` är satt. Proxyn fångar det, loggar variabelns namn och låter anropet gå till 404.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Formulär, rollval, `tillbaka.ts`, skal, menyer | PR 3a |
| Vidareskicket av `/studio` till `STUDIO_ADRESS` | PR 4. Det finns inget att skicka till än. Till dess är `/studio` 404 |
| Knappen *Logga in* på entrén | PR 3a. Den står kvar med *Kommer* |
| CSP för 3D, film och bilder ur lagret, kopplat till en sida | `csp.ts` tar valen nu. Den första sidan som behöver ett lägger fältet i `sidor.ts` |
| Provet av varje roll mot en riktig databas | PR 2b och 3a |
| `arBolagsslug` och `begartBolag` | När bolagen är inne. Här läses bara listan `UPPTAGNA` |

Ordet *version* i ordlistan är redan inne på `main`. **Går det mot 1 500 rader** flyttar engelskan och `valjSprak` till PR 3a.

## 2. Det ägaren ser

`npm ci`, `npm run bygg --workspace @scout/ytor-webb`, sedan `npm exec --workspace @scout/ytor-webb -- next start --port 4440`. Ingen inställning behövs. Öppna `http://localhost:4440`.

| Adress | Då händer |
|---|---|
| `/chef` och `/spelbolag` | Hamnar på *Inloggningen öppnar snart* |
| `/finns-inte` | *Sidan finns inte*, med knappen till startsidan |
| `/chef` med en påhittad kaka | *Något gick fel*, med *Försök igen* |
| `/` och `/visning` | Som förut. Med webbläsaren på engelska är entrén på engelska |
| `/api/halsa` | 200 och `klar: false`. Namnet på det som saknas står bara i loggen |

## 3. Dörrar

```ts
// sidor.ts
export type Skydd = 'oppen' | { yta: 'scout'; vy: Vy | 'valfri'; ratt: Ratt } | { yta: 'operator' | 'player' };
export type Sidrad = { vag: string; sok: readonly string[]; skydd: Skydd; kommer?: true }; // kommer: filen finns inte än
export const SIDOR: readonly [...]; // as const satisfies readonly Sidrad[]
export type Oppenvag; export type Skyddadvag; // räknas ur SIDOR
export const LANKVAG = '/logga-in/valj-losenord'; // sok: ['t'], kommer: skapaApp kräver raden redan nu
// sida.ts
export type Sidindata = { delar: Readonly<Record<string, string>>; sok: URLSearchParams; sprak: Sprak };
export type Nextsida = (p: { params: Promise<…>; searchParams: Promise<…> }) => Promise<ReactNode>;
export function oppenSida(vag: Oppenvag, rita: (p: Sidindata) => ReactNode | Promise<ReactNode>): Nextsida;
export function skyddadSida<V extends Skyddadvag, T = undefined>(vag: V,
  rita: (p: Sidindata & { aktor: AktorFor<YtaFor<V>>; data: T }) => ReactNode | Promise<ReactNode>,
  las?: (tx: Tx, aktor: AktorFor<YtaFor<V>>, p: Sidindata) => Promise<T>): Nextsida;
export type Beslut<A, T> = { visa: { aktor: A; data: T } } | { till: string } | { nej: 'nekad' | 'fel' };
export function avgor(krav, huvuden: Headers, prova: (vag: string) => Promise<Sidutfall>): Promise<Beslut>; // utan Next
// miljo.ts
export function saknade(miljo?: Miljo): readonly string[];          // bara namn på variabler
export function app(): App;                                       // en per process, kastar aldrig
export function pool(): Promise<Databaspool>;                     // samma pool, för öppna sidor (5.2 PR 2)
export function klientadress(huvuden: Headers, miljo?: Miljo): string | null;
// kakor.ts
export const KAKNAMN: Readonly<Record<Yta, string>>;
export function harKaka(huvuden: Headers, yta: Yta): boolean;
export function egnaKakor(huvuden: Headers): Headers;             // ny kopia med bara webbens tre
// texter/sprak.ts
export type Tvasprakig<T> = Readonly<Record<Sprak, T>>;
export function valjSprak(huvuden: Headers, profil?: Sprak): Sprak; // profil, webbläsaren, svenska
// @scout/visning-utseende/csp, ny rad i exports
export type Cspval = { nonce: string; utveckling?: boolean; tredimension?: boolean; bord?: string; lager?: string };
export function csp(val: Cspval): string;                         // bord: värd för wss, lager: publika lagrets värd
```

**Hälsan:** `{ tjanst: 'webb', version, commit, klar }`. **Miljön:** krav är `WEBB_DATABAS_URL` (rollen `webb`) och `PUBLIK_ADRESS`. Tillval är `SPELSERVER_ADRESS` och `INGRESS_HEMLIGHET`.

**De fyra reglerna i `form.ts`,** en funktion var, efter de befintliga:

1. `page.*` har `export default skyddadSida(` eller `oppenSida(`, importerad ur appens `sida.ts` utan nytt namn.
2. `layout`, `template`, `loading`, `default`, `error`, `global-error`, `not-found`, `forbidden` och `unauthorized` importerar aldrig `sida.ts`, `miljo.ts` eller `@scout/grund-*`. Rena typer går bra.
3. Kod som svarar själv nekas: `sitemap`, `robots`, `manifest`, `icon`, `apple-icon`, `opengraph-image`, `twitter-image`. En fast bild går bra.
4. `proxy.ts` svarar aldrig själv: inget `new Response`, `new NextResponse`, `Response.json` eller `NextResponse.json`. `middleware.ts` nekas.

## 4. Prov

| Flyttas ur gamla scoutgaming | Fall | Till |
|---|---:|---|
| `operator-slug-reserved` | 1 av 2, det andra väntar på bolagen | `prov/sidor.test.ts` |
| `next-page-navigation`, rad 41 och 75 | 2 | `prov/sida.test.ts` |
| `workspace-surface-pages`, rad 59 och 120 | 2 | `prov/sida.test.ts` |
| `platform-ui`, rad 292, 393 och 706 | 3. Ur 393 bara att ett fel aldrig visar innehåll | `prov/sida.test.ts`, `prov/proxy.test.ts` |
| `studio-proxy-ingress`, rad 36 | 1 av 2, det andra gällde roulette | `prov/proxy.test.ts` |
| `game-framing` | 2 | `prov/proxy.test.ts` |
| `admin-pages`, rad 12 och 28 | 2 | `prov/proxy.test.ts`, `visning/utseende/prov/csp.test.ts` |

| Nytt prov | Fall | Fäller |
|---|---:|---|
| `sidor.test.ts` | 4 | Sida utan rad, rad utan sida, fel adress i `oppenSida('…')`, en `developer` med rätt till en `/chef`-rad |
| `sida.test.ts` | 4 | Ingen kaka som ändå frågar databasen. Kaka utan databas som ger annat än `fel`. En inkommen adress som når `till`. 403 som blir inloggning |
| `miljo.test.ts` | 5 | Bygge utan inställningar som kastar. Ett värde i loggen. **En egenskriven `x-forwarded-for` som ändrar adressen.** `x-vercel-forwarded-for` utanför Vercel, eller med två värden |
| `halsa.test.ts` | 2 | Annat än 200 utan inställningar. Namnet på en variabel i svaret |
| `proxy.test.ts` | 5 | Samma nonce två gånger. Förfalskade `x-scout-*`. Främmande kaka i det signerade anropet. En tredje väg som signeras. Bara `PUBLIK_ADRESS` satt som kastar |
| `kakor.test.ts`, `sprak.test.ts` | 1 + 2 | Kaknamn som skiljer sig från `grund/konton/kaka.ts` (läst som text). Fel språk |
| `csp.test.ts` | 3 | `unsafe-inline` eller `unsafe-eval` för skript i det byggda programmet, ett val som läcker till en annan sida |
| `form.test.ts` | 4 | Ett per regel, med omdöpt import och ord i en kommentar |

**I det byggda programmet, i slutkontrollen**, på port 4440 utan inställningar, i 390 och 1366 px:

- `/`, alla sidor under `/visning`, `/logga-in`, 404 och felsidan har **tom konsol**. Dialogen, rullistan, tipstexten och kvittot öppnas. De tre typsnitten är laddade.
- Statuskoderna: 200, 307 från `/chef`, 404, 500 med påhittad kaka. Exakt en CSP-rubrik, och ny nonce vid varje svar.
- En klickad länk mellan två sidor, inte bara omladdning.
- Skärmbilder av 404, felsidan och inloggningen bredvid entrén, utanför Git.

`npm run kontroll` och `npm run bygg` ska vara gröna.

## 5. Beroenden, gränser och till ledaren

`ytor/webb/package.json` får `@scout/grund-databas`, `@scout/grund-konton` och `@scout/grund-ingress`, och `@scout/grund-bolag` som `devDependencies` för provet mot `UPPTAGNA`. Allt är repots egna paket. `package-lock.json` ändras bara i posten `ytor/webb`. **`granser.json` ändras inte:** ytorna får redan läsa nedåt, och `miljo.ts` och `sida.ts` når aldrig webbläsaren, eftersom kedjan går genom `grund/databas`.

**Till ledaren**

1. Före databasen kopplas in: sätt `PUBLIK_ADRESS` och `WEBB_DATABAS_URL` i webbens projekt. Är bara `PUBLIK_ADRESS` satt svarar kanalen att bordet inte är tillgängligt, som i dag.
2. `VERCEL` måste vara synlig för programmet (inställningen för systemvariabler). Annars är adressen okänd och alla delar samma tak vid inloggningen. Kontrollera det i PR 3a.
3. Kaknamnen står på två ställen, eftersom `grund/konton` inte släpper ut dem. Ett prov håller ihop dem. Bättre: en rad i dörren i nästa ändring av `grund/konton`.
4. Alla sidor ritas nu per anrop i stället för att ligga färdiga. Det är priset för nonce.
5. Det signerade vidareskicket är provat som funktion, inte mot en spelserver. Det görs i 5.2 PR 1.
6. PR 2b: databasens eget certifikat på den egna datorn går genom `NODE_EXTRA_CA_CERTS`, så webben behöver ingen inställning för det.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `karna` | `ytor/webb/`: `package.json`, `sidor.ts`, `sida.ts`, `miljo.ts`, `kakor.ts`, `texter/sprak.ts`, `app/api/halsa/`, och deras prov i `prov/`. `package-lock.json` | Inget. **Skriver först av allt** `package.json`, `sidor.ts`, `kakor.ts`, `texter/sprak.ts` och signaturerna i `sida.ts` |
| `vakten` | `ytor/webb/proxy.ts`, `next.config.ts`, `prov/proxy.test.ts`. `visning/utseende/`: `csp.ts`, `package.json`, `LAS-MIG.md`, `prov/csp.test.ts` | Läser `kakor.ts`. Börjar med `csp.ts` |
| `sidorna` | `ytor/webb/app/` utom `app/api/`, `ytor/webb/texter/` utom `sprak.ts`, `ytor/webb/LAS-MIG.md` | Läser `sida.ts` och `sprak.ts`. Börjar med texterna |
| `regler` | `verktyg/form.ts`, `verktyg/form.test.ts`, `verktyg/LAS-MIG.md` | Inget. Provar mot egna små träd. *Repot följer formen* blir grönt när `sidorna` är klar |

Bara `karna` kör `npm install --ignore-scripts`. Provet av listan mot filerna blir grönt när `sidorna` är klar. Ändras en signatur skriver delen det i sitt kvitto.
