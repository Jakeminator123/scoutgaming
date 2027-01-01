# 5.0 PR 3b: glömt och välj lösenord

**Slutsats:** den som har glömt sitt lösenord ber om en länk, väljer ett nytt och loggar in. Samma sida tar emot den som är inbjuden. Tre delar, omkring 1 300 rader med prov (skattat; förplanen sa 400 utan startprogrammet och behörighetsproven). `grund/` ändras inte, och inget nytt beroende behövs. Inget riktigt mejl skickas: utan nyckel går inget.

## 1. Innehåll

| Fil i `ytor/webb/` | Vad |
|---|---|
| `sidor.ts` | `kommer` stryks på `/logga-in/valj-losenord`. `/logga-in` läser också `byt`. Ny rad sist: `/logga-in/glomt`, som läser `till`, `oppen` |
| `mejl.ts` (ny) | Avsändaren ur miljön, den lokala brevlådan, och brevet som går efter svaret |
| `miljo.ts` | `mejl()` läser miljön. `app()` får `efterSvaret(() => mejl() ?? lokalBrevlada(…))` |
| `next.config.ts` | `Referrer-Policy: strict-origin` på sidan med länken |
| `delar/jamn-tid.ts` (ny) | Svaret på en begäran kommer aldrig före en fast tid, 1 500 ms. Räcker den inte blir det en rad i loggen |
| `app/api/konto/nytt-losenord/`, `valj-losenord/` | `route.ts` och `rutt.ts` i var. `indata.ts` får två läsare |
| `app/logga-in/glomt/`, `valj-losenord/` | `page.tsx`, `formular.tsx` och `skicka.ts` i var |
| `app/logga-in/page.tsx`, `texter/spelare/logga-in.ts` | Länken *Glömt lösenordet?*. Återvägen, `till`, följer med dit och tillbaka. Med `?byt=ja` visas formuläret också för den som är inne |
| `texter/spelare/nytt-losenord.ts` (ny), `texter/fel/konto.ts` | Orden på två språk. `lankfel` och `losenordsfel` sist i felfilen |
| `LAS-MIG.md` | Ett avsnitt, och två rader under Inställningar |

| Fil i `prov/klick/` | Vad |
|---|---|
| `startprogram/brevladan.ts` (ny) | Tar emot breven från webbens process och skriver ut länken |
| `startprogram/{databasen,ytan,webben,typer}.ts`, `start.ts` | Meddelandet från processen når brevlådan. Mejlets två inställningar är tom text, så att en lokal miljöfil aldrig skickar något |
| `startat/sidan/glomt.ts` (ny), `start.test.ts` | Ett fall, näst sist: det byter bolagskontots lösenord |
| `LAS-MIG.md` | Några rader |

**Behörigheten, punkt för punkt**

1. **Samma svar för alla.** Rutten svarar 200 `{ ok: true }` för varje namn. Brevet skickas efter svaret, med Nexts `after`, så leverantörens tid syns inte. `jamnTid` döljer databasens, och gäller även nej. Ett mejl som inte går blir en rad i loggen: händelse, slag och skäl, aldrig namn, adress eller kod.
2. **Länken gäller en gång,** i 2 timmar, och en inbjudan i 72. Använd, utgången, ersatt och påhittad ger 404 `saknas` och samma mening. Sidan prövar inte länken i förväg: det vore en fråga till att ställa.
3. **Koden** tas ur adressen med `history.replaceState` så fort sidan är levande, och finns sedan bara i minnet. Den står aldrig i ett fält, en länk, ett fel eller en logg. `strict-origin` och inte `no-referrer`: båda håller koden borta, men med den andra kan en webbläsare dölja ursprunget, och då nekar rutten. Den vanliga regeln skickar hela adressen till vår egen server. Sidan har bara vanliga länkar, aldrig `next/link`.
4. **Ett nytt lösenord loggar ut kontots alla sessioner** och rör inget annat konto. Det gör `valjMedLank` redan.
5. **Taken finns:** 3 begäranden per konto och 10 per nät på en kvart. Bygg inget eget.
6. **Samma väg för bolag och Scout,** genom `valjLosenord` i `grund/bolag`. Efteråt leder *Logga in* till `/logga-in?byt=ja`. Utan `byt` hamnar den som är inne med ett annat konto på det kontots sida.

**Regler för byggarna**

- **Som vid inloggningen:** `method="post"`, knappen avstängd tills sidan är levande, ett anrop i taget, lösenorden töms före anropet, inget omförsök av sig självt, och en sida ur bakåtknappens minne laddas om.
- **Välj** har lösenord och upprepning, `new-password`, 8 till 128 tecken (`LOSENORD.personal`; servern prövar igen). Upprepningen skickas aldrig. Efter ett ja byts formuläret mot *Lösenordet är valt*, och fokus flyttas dit.
- **Oklart svar** (`okant`, `lagring`): lösenordet kan redan vara valt, så sidan säger *Prova att logga in*. Kommer sedan `saknas` står den meningen kvar.
- **Utan kod i adressen** visas beskedet direkt: *Länken gäller inte längre*, med vägen till en ny. En inbjudan förnyas av den som bjöd in: `begarNyttLosenord` ger bara en länk till ett konto som har ett lösenord.
- **Begäran** säger efteråt: *Har kontot en e-postadress skickar vi en länk dit.* Sidan säger alltid att spelarkonton saknar e-post och inte kan få en länk.
- **`mejl()` kastar aldrig.** `app()` byggs vid import, så ett fel där stoppar bygget. En halv eller trasig inställning är `null`, och `skapaMejl` kräver dessutom https.
- **Den lokala brevlådan** finns bara när `INGRESS_LAGE` är `lokalt`, adressen är `http://localhost`, `VERCEL` inte är `1` och processen har en förälder att tala med (`process.send`). Länken går den vägen och aldrig genom webbens logg. `mejl()` är fortfarande `null` lokalt, så inbjudningarna beter sig som i dag.
- **Mejlets text** ändras inte: svenska, kort, utan bild och spårning, med *Scout Gaming* och webbens adress. `grund/konton/prov/mejl.test.ts` håller den.

**Lämnas till senare**

| Vad | Till |
|---|---|
| *Skicka igen* till Scouts personal och *Nytt lösenord* till en spelare. Dörrarna `skickaOm` och `sattSpelarlosenord` finns | Egen PR i 5.3 |
| Länken till en inbjudan i startprogrammets utskrift | Samma PR |
| Lösenordshanteraren på en riktig telefon | Ägarens genomgång |

## 2. Det ägaren ser

`node prov/klick/start.ts`, öppna adressen som skrivs ut.

1. *Logga in*, *Glömt lösenordet?*, skriv bolagets användarnamn ur utskriften och tryck *Skicka länk*.
2. Länken står i startprogrammets fönster. Öppna den: koden försvinner ur adressen.
3. Välj ett lösenord och tryck *Logga in*. Det nya går, det gamla inte. Samma länk igen ger *Länken gäller inte längre*.
4. Ett påhittat namn ger samma besked, men ingen länk. Scouts provkonto har ingen e-post och får inte heller någon; utskriften säger det.

Allt går i 390 punkter och med bara tangentbord. På webben går inget mejl förrän nyckeln är satt.

## 3. Dörrar

```ts
// ytor/webb/mejl.ts
export type LokaltBrev = { typ: 'lokalt-brev'; till: string; adress: string };
type Dit = { ursprung: string; lankvag: string };
export function lasMejl(miljo: Miljo, val: Dit & { hamta?: typeof fetch }): Mejl | null;
export function lokalBrevlada(miljo: Miljo, val: Dit & { sand?: (brev: LokaltBrev) => void }): Mejl | null;
/** Säger alltid skickat: true. Utfallet blir bara en rad i loggen. */
export function efterSvaret(hamtaMejl: () => Mejl | null,
  val?: { senare?: (gor: () => Promise<void>) => void; logg?: (rad: string) => void }): Mejl;
// miljo.ts, delar/jamn-tid.ts, app/api/konto/indata.ts, texter/fel/konto.ts
export function mejl(miljo?: Miljo): Mejl | null;
export function jamnTid<T>(gor: () => Promise<T>, val?: { vanta?: () => Promise<void>; logg?: (rad: string) => void }): Promise<T>;
export function lasLankbegaran(ra: unknown): { namn: string } | null;
export function lasLosenordsval(ra: unknown): { nyckel: string; losenord: string } | null;
export function lankfel(nej: Nej, sprak: Sprak): string;
export function losenordsfel(nej: Nej, sprak: Sprak): string;
// app/logga-in/glomt/skicka.ts och valj-losenord/skicka.ts
export function skapaLankbegaran(val: { visa: (lage: Begaranslage) => void; hamta?: typeof fetch }):
  { begar(namn: string): Promise<void>; oppna(): () => void };
export function skapaLosenordsval(val: { nyckel: string; visa: (lage: Valjlage) => void; hamta?: typeof fetch }):
  { valj(u: { losenord: { value: string }; upprepat: { value: string } }): Promise<void>; oppna(): () => void };
// prov/klick/startprogram/brevladan.ts. Startat får breven: Brevlada['breven'], och startaAllt tar visaBrev
export type Brevlada = { breven: readonly LokaltBrev[]; taEmot(ra: unknown): void };
export function skapaBrevlada(visa?: (brev: LokaltBrev) => void): Brevlada;
```

Båda rutterna är `POST`, `oppen`, `slag: 'skriv'`, och svarar 200 `{ ok: true }`. `nytt-losenord` tar exakt `{ namn }`, och `valj-losenord` exakt `{ nyckel, losenord }`. Nej: 400, 403, 404 (bara valet), 413, 415, 422, 429 med väntetid och 503.

## 4. Prov

**Ur gamla scoutgaming:** 6 fall, skrivs om. `studio-login` rad 56, 69, 100 och 153, `studio-login-client` rad 51, `partner-set-password` rad 272. Regeln i `grund/` har redan sina prov: utgången länk, två samtidiga val, sessionerna och taken.

| Nytt eller ändrat prov | Fäller |
|---|---|
| `prov/mejl.test.ts` | Halv, trasig eller http-inställning som kastar eller ger en avsändare. Lokal brevlåda med ett tecken på molnet. Svar som väntar på leverantören. Namn, adress, nyckel eller kod i loggen |
| `delar/prov/jamn-tid.test.ts` | Svar eller nej före väntan. Ett arbete som tog längre utan en rad i loggen. Väntan styrs av provet, aldrig av klockan |
| `app/logga-in/prov/lank.test.ts` | En väg till *Glömt* och tillbaka som tappar lobbyn, bordet eller *Skapa konto* |
| `prov/rutter.test.ts` | Ett fält för mycket, en annan sajt, ett vanligt formulär, `?t=` på rutten, och kod eller lösenord i svar eller logg utan inställningar |
| `prov/proxy.test.ts`, `prov/feltext.test.ts` | Fel regel på sidan med länken. Ett `saknas` som säger varför, eller ett oklart svar som säger att det misslyckades |
| `prov/skicka.test.ts` under `glomt/` och `valj-losenord/` | Två anrop vid dubbelt tryck, anrop trots en brist, upprepningen i kroppen, lösenord kvar i fälten, omförsök, sent svar |
| `startprogram/webben.test.ts`, `brevladan.test.ts`, `start.test.ts` | Mejlets nyckel ur datorns miljö som når webben. Ett främmande meddelande som skrivs ut |

**Ett fall i `startat/sidan/start.test.ts`,** mot den riktiga databasen, under tio sekunder. Det väntar på text och på `breven`, aldrig på en tid.

- **I Chrome, med tangentbord:** hela vägen i avsnitt 2, i 390 och 1280 punkter. Ingen begäran efter sidan själv har koden i adress eller `Referer`. Med Scouts kaka i samma fönster visar *Logga in* ändå formuläret, och bolagskontot landar hos bolaget.
- **Över nätet:** känt och okänt namn ger samma status, kropp och huvuden, och den fjärde begäran 429 för båda utan ett brev till. Två samtidiga val ger ett 200 och ett 404. Använd och påhittad länk ger samma svar. Bolagskontots äldre session är slut, och Scouts lever.

Matrisen tar med de två sidorna och de två rutterna av sig själv, mot alla sju konton.

## 5. Beroenden, delade filer och till ledaren

Inga nya beroenden. `package.json`, `granser.json`, låsfilen och `ci.yml` ändras inte. **Delade filer med få rader, alla i kvittot:** `sidor.ts`, `texter/fel/konto.ts`, `start.test.ts` och `prov/klick/LAS-MIG.md`.

**Till ledaren**

1. **Två namn i webbens inställningar,** bara i produktionen: `MEJL_NYCKEL` och `MEJL_AVSANDARE` (en ren adress på en domän som är godkänd hos mejltjänsten). Det gamla repot hade andra namn. De nya är valda med flit: finns de gamla kvar någonstans slår en merge aldrig på utskick.
2. **Att sätta dem är ett eget ja från ägaren.** Då går också chefens och bolagets inbjudningar iväg. Stäng av klickspårning hos mejltjänsten: den skriver om länken, och då passerar koden dem. Innan de är satta säger sidan ändå att en länk skickas om kontot har en e-postadress.
3. **Koden står i den första sidhämtningens adress,** som plattformens egen logg kan visa. Den gäller en gång i två timmar. Vill ledaren ha bort den helt flyttas den till efter `#`, som ett ändrat kontrakt i `grund/konton`.
4. **Scouts första konto har ingen e-post,** så *Glömt* ger det ingen länk, inte heller i produktionen. Ingen dörr kan lägga till en.
5. **Webbens region ska vara Frankfurt,** där databasen ligger. `vercel.json` anger ingen. Den fasta tiden räcker till omkring 120 ms per anrop till databasen. Ligger webben längre bort säger svarstiden om kontot finns, och loggen får raden `fast_tid_rackte_inte`.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `karna` | `sidor.ts`, `mejl.ts`, `miljo.ts`, `next.config.ts`, `delar/jamn-tid.ts`, `app/api/konto/`, `texter/fel/konto.ts` och deras prov | Inget. **Skriver först av allt** raderna i `sidor.ts` och signaturerna ovan, med typerna |
| `sidorna` | `app/logga-in/`, `texter/spelare/`, webbens `LAS-MIG.md` | Läser dörrarna från `karna` |
| `klickprov` | `prov/klick/` | Typen `LokaltBrev`, skriven en gång till: webben är inget paket. Kör sitt fall i en egen fil utanför repot när de andra är klara |

`prov/sidor.test.ts` är rött tills `sidorna` är klar. Går det mot 1 500 rader kortas proven som upprepar `grund/`, inte flödet.
