# Etapp 6: betalda och långa jobb, samtycke och radering

Underlag för planen. Gammal kod: commit 09a3002b. Ny kod: `main` 7aa5d8329. "Läst" = sett i koden. "Antagande" = inte prövat. Inget är kört.

## Slutsats

- Gamla kön garanterar **en hämtning och ett försök**, inte **ett jobb per beställning**. Den allmänna köningen har inget dubblettskydd.
- Nya schemat har `jobs`, `purchases` och `purchase_limits` men ingen kod (`grund/jobb` finns inte) och **ingen beställningsnyckel**. `UNIQUE (job_id, step)` hindrar inte att två jobb köper samma sak.
- Samtycke och radering av en person fanns **inte** i den gamla koden. Schemat förbereder dem, funktionerna saknas.

| Tal | Värde | Märkning |
|---|---:|---|
| Jobbtyper | 7 (6 betalda) | räknat |
| Lägen för ett jobb | 5 | räknat |
| Lägen för ett nytt köp | 5 | räknat |
| Rader i flyttlistans "Etapp 6, steg 3" | 7 | räknat |
| Livstecken / avbryt vid tappat livstecken | 30 s / 90 s | läst |
| Död process städas / lease för betalt jobb | 240 s / 900 s | läst |

## 1. En start, två klick

| Skydd | Hur (läst) | Håller mot |
|---|---|---|
| Hämtning | En sats: `FOR UPDATE SKIP LOCKED`, sätter `running`, `attempts+1`, `worker_id` (`queue.mjs`, `claim`) | Två workers |
| Inhägnad | Varje senare skrivning kräver `worker_id`, försöksnummer och `running` | Sen skrivning från en worker som tappat jobbet |
| Ett försök | `maxAttempts: 1` för alla betalda typer. Fel, stopp och död ger `failed`, aldrig omkö | Automatisk omstart |
| Kedja, nytt namn | Rådgivande lås och namnkontroll (`studio-jobs-store.mjs`, `enqueueMany`) | Två dealers med samma id |
| Kedja, fortsätt | Jobb-id räknas ur kedja, steg och försök. Andra klicket ger 409 | Två klick |
| Tal och GPU | Lås per typ och dealer, "upptagen"-kontroll, en GPU-plats i taget i miljön | Två klick, två dealers |
| **Allmänna köningen** | `enqueue`: nytt slumpat id, ingen kontroll. Typen `snabblage` (betald) går den vägen | **Inget: två klick ger två jobb** |
| Kostnadstak | Snabbjobbet räknar BETALT i kedjans journaler plus stegets högsta pris, nekar före anrop. Oläsbar journal nekar | Överdrag inom en kedja |
| PLAN före anrop | Stegprocessen skickar PLAN på stdout och väntar inte på att den sparats (`snabblage.mjs`, `record`) | **Inte garanterat.** Skrivfel dödar processen i efterhand |
| Okänt utfall | Repliker: skickas aldrig om. Snabbläget: `sending`/`submitted` på workerns disk skickas inte om och reserveras mot taket | Dubbelköp efter nätfel |

## 2. Typer, lägen, kostnad

| Typ | Betald | Köas av | Tidsgräns |
|---|---|---|---:|
| `echo` (rökprov, 3 försök) | nej | allmänna | 2 min |
| `snabblage` | ja | allmänna | 4 h |
| `snabb` (kedja av steg, `efter`) | ja | egen väg | 4 h |
| `tal` (körs på egen GPU-dator) | ja | egen väg | 6 h |
| `talbank` | ja | egen väg | 1 h |
| `repliker` | ja | egen väg | 2 h |
| `talplats` (skapa eller ta bort GPU-plats) | ja | egen väg | 30 min |

**Lägen:** `queued` → `running` → `succeeded`, `failed` eller `cancelled`; `running` → `queued` bara om försök finns kvar.

- Avbryt är en egen rad. Köat jobb blir `cancelled` vid nästa städning, körande vid nästa livstecken. Ett redan skickat anrop kan ändå debiteras.
- Ett kedjesteg avbryts utan kostnad om föregående inte lyckades.
- `progress`: högst 40 steg, 16 384 tecken. `payload`: samma gräns.

**Kostnad:** inga kolumner i kön. Journalen i privat Blob har rader PLAN (planerat) och BETALT (faktiskt, leverantörens uppgifts-id), i krediter. GPU-kostnaden är en uppskattning (sekunder × pris). Ingen dygnsgräns i Studio-kön (antagande: söktes i de lästa filerna).

**games** (`motor/forlagor/budget.py`, läst): 100 krediter per köp, 400 per rullande dygn. Ett oklart eller pågående köp frigör aldrig sin reservation. Det ska följa med.

## 3. Omstart mitt i ett jobb

| Händelse | Vad händer | Betalt jobb |
|---|---|---|
| Stopp (SIGTERM) | 15 s att bli klart, sedan avbryt, journal (3 s), avslut; tvingad exit 50 s | `failed` |
| Stopp medan jobbet just hämtas | `release`: `queued`, försöket räknas av | Ofarligt, inget har startat |
| Ohanterat fel | Jobbet avslutas med felkoden | `failed` |
| Processen dör (t.ex. minnet) | Ny process på samma tjänst tar det efter 240 s, annars leasen 900 s | `failed`, BETALT kan saknas |
| Tre livstecken i rad misslyckas | Workern avbryter själv efter 90 s, före 240 s | `failed` |
| Någon annan har tagit jobbet | Workern skriver inget | - |

Efter `failed` avgör en människa utifrån journal och disk om något köas igen.

## 4. Flyttlistan, "Etapp 6, steg 3"

| Dagens fil | Till | Sätt | Det som ska överleva |
|---|---|---|---|
| `apps/admin/lib/studio-jobs-store.mjs` | `grund/jobb` | skriv om | enqueue, enqueueMany, get, list, requestCancel; två klick ger ett jobb |
| `packages/studio-registry/server/studio-jobs-contract.mjs` | `grund/jobb` | skriv om | Ett försök för betalt; hemligheter bort ur feltexten |
| `services/studio-worker/lib/queue.mjs` | `grund/jobb` | skriv om | Högst en worker; inhägnaden |
| `test/fixtures/studio-job-queue-sql-checks.mjs` | `grund/jobb/prov` | skriv om | Vanliga `test()` mot `jobs` |
| `services/studio-worker/lib/config.mjs` | `tjanster/dealerworker`, `grund/databas` | skriv om | Stoppbudget, stabil workernyckel, rollkontroll (SQL i `grund/databas`) |
| `services/studio-worker/kinds/snabblage.mjs` | `tjanster/dealerworker/jobb` | skriv om | Bara stegstarten: inga hemligheter till Python, dödas i tid, håller sig inom minnet |
| `services/studio-worker/lib/runner.mjs` | `tjanster/dealerworker/jobb` | skriv om | Omkö bara med försök kvar; journalen blir `jobs.progress` och `purchases` |

- Noterna: kontraktet har ingen egen rad i tabellen men går in i `grund/jobb` tillsammans med kön; `config.mjs` delas; `studio.jobs` står oprövad tills 6:3.
- "Skriv om" gäller en kopia i nya trädet. **GPU-workern, den gamla kön och alla jobbtyper i läppsynkkedjan står kvar orörda.** Ingen leverans stänger, raderar eller ändrar dem. Listan själv säger att strykningen väntar på ägarens ord. Nya `grund/jobb` får bara inte typerna.
- Fel text i gamla koden: `studioJobErrorText` rensar styrtecken och kortar, men tar **inte** bort hemligheter fast kommentaren lovar det.

## 5. Avgöranden för planen

| Nr | Beslut | Skäl |
|---:|---|---|
| 1 | Sidan skickar en beställningsnyckel. Jobb-id räknas ur nyckel och steg. Krock ger tillbaka det befintliga jobbet | Ger "två klick, ett jobb" utan ny kolumn |
| 2 | Dessutom lås och "upptagen" per mål (dealer och rörelse) | Två flikar har olika nycklar |
| 3 | Studion skriver jobb och köp i **samma transaktion**, efter ägarens ja med visat högsta pris | Dealerworkern får inte skapa köp (läst i `03-rattigheter.sql`) |
| 4 | Workern byter `approved` → `submitted` villkorat (`WHERE state='approved'`, inhägnat mot jobbet) och sparar **före** anropet | Lagar PLAN-luckan |
| 5 | `submitted` utan uppgifts-id efter omstart blir `unknown`. Med uppgifts-id hämtas resultatet, inget nytt köp | Aldrig dubbelköp |
| 6 | Dygnstaket räknas under radlås på `purchase_limits`; `unknown` räknas med `credits_max`; saknad rad nekar | Två samtidiga köp får inte båda rymmas |
| 7 | Jobbtyper är en tabell i kontraktet (försök, lease, tidsgräns, betald). Rörelser läses ur paketets format: inget antal, ingen id-lista, ingen filtyp i koden | Ägaren ändrar filerna |
| 8 | `payload`, `progress` och `last_error` bär bara id:n och koder | Jobbrader raderas aldrig |

**Att lösa före 6.7:** `purchases.person_id` är `NOT NULL`. Ett köp utan person (skelett på en neutral 3D-yta) går inte att bokföra. Behåll kravet tills 6.7; behövs neutralt köp blir det en ny databasfil, med ledarens nummer.

## 6. Samtycke och radering

| Del | Gamla koden | games | Nya schemat (läst) | Saknas |
|---|---|---|---|---|
| Samtycke | Finns inte (sökt på samtycke och consent) | `medgivande` gäller köpet, inte personen (ur `studio-och-kort.md`) | `person_consents`: scope, dokument, given, återkallad (slutgiltig) | Funktion i `innehall/personer`, prövad vid beställning **och** jobbstart |
| Radera person | Finns inte. Bara radering per fil eller dealer | Kortet märks `raderat` och göms; nekas vid öppna köp och körande jobb | `persons` active → erasing → erased, bara framåt; `assets.delete_requested_at`/`deleted_at`; `games.paused_by='erasure'` | Hela jobbet, pausen, leverantörernas filer |
| Uppladdning | - | - | `upload_permits` kräver person för slaget `personer`; aldrig publikt lager | Raderingen väntar tills sista tillståndet gått ut |

Ur gamla filraderingen värt att behålla: märk `pending` först, pröva alla användningar, matcha avtryck, gör om efter avbrott, rör aldrig journal eller ledger.

Ordning för raderingen (förslag): `erasing` (stoppar nya tillstånd, jobb och köp) → pausa spel → avbryt jobb och reda ut `unknown`-köp → radera hos leverantörer → radera filer → `erased`. Antagande, inte prövat: dealerworkerns roll räcker inte i dag för alla stegen; pröva mot rättighetsmatrisen i 6.3.

## 7. Skyddsprov som måste följa med

**Kön** (`grund/jobb/prov`, mot riktig PostgreSQL med två anslutningar)
1. Två workers får aldrig samma jobb; äldsta tillgängliga av känd typ; okänd typ ligger kvar.
2. Tappad worker: livstecken ger "förlorat", avslut ändrar inget.
3. Fel med försök kvar köas med fördröjning; sista försöket blir `failed`.
4. Betalt jobb utan livstecken blir `failed`, aldrig `queued`.
5. Död process med samma nyckel städas efter 240 s; annan tjänsts jobb och färska livstecken rörs inte.
6. Efterföljande steg hämtas först när föregående lyckats och avbryts annars.

**Köning och köp** (nya, 1-6 saknar motsvarighet i gamla proven eller schemat)
1. Samma nyckel två gånger, samtidigt: ett jobb, en köprad.
2. Två nycklar, samma mål, samtidigt: en nekas.
3. Workern dör före, under och efter anropet: högst ett anrop till leverantören (fejkad leverantör räknar).
4. `unknown` körs aldrig om och räknas mot taket.
5. Två samtidiga köp som tillsammans spränger dygnstaket: ett nekas. Saknad takrad nekar.
6. Utan giltigt samtycke: inget jobb, inget köp; återkallat mellan köning och start stoppar.
7. Studion kan inte ändra status; workern kan inte köa eller skapa köp.

**Workern** (ur `services/studio-worker/test/`, finns inte som egna rader i flyttlistan)
1. Avbryt stoppar vid nästa livstecken; tre missade livstecken stoppar jobbet.
2. Stopp: kort jobb blir klart, långt avbryts; ordningen i tidsbudgeten håller.
3. Lagringsfel stoppar före nästa betalda anrop.
4. Loggar och feltext bär aldrig payload, nycklar eller adresser (nytt för feltexten).
5. Stegprocessen får inga hemligheter utöver den leverantörsnyckel steget kräver.

**API** (ur `apps/admin/test/jobs/studio-jobs-api.test.mjs`): 401 utan session, 403 vid fel roll eller ursprung; avbryt bokförs en gång, 409 på avslutat jobb.

**Radering:** en hel person raderas på prov; avbruten radering återupptas; inget spel med dealern går att öppna; inga rader i `jobs` eller journal bär personuppgifter.
