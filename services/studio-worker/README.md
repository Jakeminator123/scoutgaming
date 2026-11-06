# Studio-workern

Kör Studio-jobb på begäran utanför Vercel: Admin eller /skapa köar ett jobb, workern hämtar det ur kön i Neon, kör det i en egen arbetskatalog och skriver journal och artefakter i privat Blob. Byggd 2026-11-05 på Jakobs uppdrag. I UI heter det *Jobb*, aldrig worker ([ordlistan](../../docs/TERMINOLOGI.md#8-jobb)).

```text
Admin / /skapa ──POST /studio/api/jobs──▶ Studio (approllen) ──INSERT──▶ Neon croupier_studio.studio_jobs
                                                                              │ SELECT … FOR UPDATE SKIP LOCKED
Admin ◀──GET /studio/api/jobs/<id>[/files/…]── Studio ◀── Blob croupier/jobs/<id>/ ◀── workern (egen roll)
```

## Delar

| Del | Fil |
| --- | --- |
| Kön (Studio 025) | [`ops/neon-studio/025-studio-jobs.sql`](../../ops/neon-studio/025-studio-jobs.sql): `studio_jobs` och `studio_job_cancellations` |
| Kontraktet (typer, payload, Blob-nycklar, progress) | [`packages/studio-registry/server/studio-jobs-contract.mjs`](../../packages/studio-registry/server/studio-jobs-contract.mjs) |
| Jobbens filer i Blob | [`packages/studio-registry/server/studio-job-blob.mjs`](../../packages/studio-registry/server/studio-job-blob.mjs) |
| Studio-API:t | [`apps/studio/lib/studio-jobs-api.mjs`](../../apps/studio/lib/studio-jobs-api.mjs) och [`studio-jobs-store.mjs`](../../apps/studio/lib/studio-jobs-store.mjs) |
| Klienten (Admin och /skapa) | [`apps/studio/client/admin/lib/jobs.mjs`](../../apps/studio/client/admin/lib/jobs.mjs), [`apps/video-studio/lib/jobs/client.mjs`](../../apps/video-studio/lib/jobs/client.mjs) |
| Workern | [`main.mjs`](main.mjs), [`lib/`](lib/) (miljö, kö, slinga, journal, filmbank, HTTP, logg), [`kinds/`](kinds/) (jobbtyperna), [`pipelines/snabblage/`](pipelines/snabblage/SOURCE.md) |
| Roller | [`ops/neon-studio/roles/02-worker-role.sql`](../../ops/neon-studio/roles/02-worker-role.sql), [`03-worker-grants.sql`](../../ops/neon-studio/roles/03-worker-grants.sql), [rollguiden](../../docs/operations/DATABASE-ROLES.md#studio-workerns-roll) |
| Drift | [`Dockerfile`](Dockerfile), [`Dockerfile.dockerignore`](Dockerfile.dockerignore), [`render.yaml`](render.yaml), [miljövariablerna](../../docs/operations/ENVIRONMENT-VARIABLES.md#studio-workern-scoutgaming-studio-worker) |

## Studio-API:t

Samma Admin-session, scope och ursprungsregler som övriga Admin-vägar: rollen `admin` eller `superadmin`, skrivningar bara från samma ursprung. Utan Studio 025 svarar alla vägar 503 `studio_migration_required` och ingenting köas.

| Väg | Svar |
| --- | --- |
| `GET /studio/api/jobs` | de senaste 50 jobben, nyast först |
| `POST /studio/api/jobs` med `{kind, payload}` | 201 `{job}`; 400 `studio_job_invalid` eller `studio_job_kind_unknown`, 401 utan session, 403 fel roll, scope eller ursprung |
| `GET /studio/api/jobs/<id>` | `{job}` med status, försök, steg (`progress`), fel och `files` (adresserna nedan); 404 `studio_job_not_found` |
| `GET /studio/api/jobs/<id>/files/<namn>` | `journal.json`, `PAKET.md` eller `artifacts/<fil>` ur jobbets mapp, med `Content-Security-Policy: sandbox`; lagrets privata adress lämnar aldrig servern |
| `POST /studio/api/jobs/<id>/cancel` | 202 `{job}` med `cancelRequestedAt`; 409 `studio_job_finished` |
| `POST /studio/api/jobs/snabb/foto` | snabbjobbets foto som rå JPEG eller PNG (högst 4 MB, typen kontrolleras ur filens första byte) → 201 `{foto}` i en ny jobbmapp |
| `POST /studio/api/jobs/snabb` | `{etikett, beskrivning?, foto?, prov}` → 201 `{kedja}`; köar bara planen, med ett ledigt dealer-id ur namnet |
| `GET /studio/api/jobs/snabb[/<kedja>]` | de senaste kedjorna (`{kedjor, riktigOppen}`) eller en kedja med stegen, deras status, jobb och filadresser |
| `POST /studio/api/jobs/snabb/<kedja>/fortsatt` | *Skapa dealern* och *Försök igen*: köar stegen efter det sista som lyckats → 202; 409 `snabb_pagar`/`snabb_klar`, 422 `snabb_riktig_stangd`/`snabb_saknas_i_drift` |
| `POST /studio/api/jobs/snabb/<kedja>/cancel` | begär avbrytning av kedjans oavslutade jobb → 202 |
| `POST /studio/api/jobs/<id>/import` | bara workern, med `Authorization: Bearer <STUDIO_WORKER_ADMIN_TOKEN>` och ingen session: snabbjobbets import för ett körande importsteg vars föregående jobb är kedjans lyckade klippkarta → `{done, phase, counts, summary, warnings}`; 401 med fel nyckel, 503 `studio_snabb_import_unconfigured` utan nyckel i Admin |

Approllen ändrar aldrig status: en avbrytning är en rad i `studio_job_cancellations`, och workern stoppar jobbet. Klienten visar *Avbryts* tills dess.

## Kön

- **Hämtning.** Workern tar det äldsta köade jobbet av en typ den kör, med `FOR UPDATE SKIP LOCKED` i samma sats som raden blir `running` och `attempts` räknas upp. Två workers får aldrig samma jobb. En typ som workern inte känner till ligger kvar köad.
- **Kedjor.** Ett jobb med `efter` i payload (snabbjobbet) hämtas först när det jobbet har lyckats; städningen avbryter köade jobb vars föregående jobb misslyckats, avbrutits eller inte finns, led för led i samma varv.
- **Livstecken.** Var 30:e sekund uppdateras `heartbeat_at` och `progress` (stegen). Varje skrivning efter hämtningen är inhägnad med `worker_id`, försöksnumret och `running`, så en worker vars jobb redan tagits över inte kan skriva över det.
- **Avbrutet försök.** Ett körande jobb utan livstecken i `lease_seconds` köas igen när försök finns kvar (med väntan 30 s, 60 s, 120 s … högst 15 min) och blir annars `failed`; en begärd avbrytning vinner. Samma väntan gäller ett fel som får ett nytt försök: lagringsfel, tidsgränsen och nedstängning.
- **Typernas gränser** står i kontraktet: `echo` har tre försök, lease 300 s och tidsgräns 120 s; `snabblage` är betalt och har **ett** försök, lease 900 s och tidsgräns 4 h. Ett betalt jobb startas aldrig om av sig självt; journalens PLAN och BETALT visar vad som redan har betalats innan någon köar steget igen.
- **Slingan.** Utan jobb glesas hämtningen ut från 5 s till 60 s; efter databas- eller lagringsfel väntar den upp till 5 min. Saknas 025 väntar den 60 s åt gången. `POST /wake` väcker den direkt.
- **SIGTERM.** Pågående försök får 15 s att bli klart och avbryts annars; ett snabblägessteg dödas inom 5 s, journalens sista skrivning får 3 s och sedan köas jobbet om när typen tillåter det. Workern avslutar senast efter 50 s, och `render.yaml` ber Render om 60 s (`maxShutdownDelaySeconds`) före SIGKILL; budgeten står i `SHUTDOWN` i `lib/config.mjs`. Varje väntan i slingan avbryts av stoppet, även när SIGTERM kommer mitt i ett databasanrop. Ett jobb som hämtas medan workern stängs startar aldrig: det lämnas tillbaka till kön med försöket avräknat. Ett ohanterat fel loggas med kod (`worker_crashed`) och stänger ner på samma sätt.
- **Databasen.** Neons pooler (PgBouncer) godtar inga startparametrar som `statement_timeout`, så poolen skickar inga; varje sats i kön körs i en egen transaktion med `SET LOCAL statement_timeout` och `lock_timeout`.

## Journal och filer i Blob

```text
croupier/jobs/<jobb-id>/journal.json         schema studio-job-journal/1: försök, steg, PLAN/BETALT/NOTERING, artefakter med storlek och sha256
croupier/jobs/<jobb-id>/PAKET.md             läsbar sammanfattning när försöket är slut
croupier/jobs/<jobb-id>/artifacts/<fil>      jobbets utdata (kända typer: json, md, txt, png, jpg, webp, mp4, webm, wav, mp3, zip)
```

Inget under `croupier/jobs/` är produktens material: `validatePrivateMedia` godtar det inte, så Studio och spelmotorn varken publicerar, spelar upp eller raderar filerna. Det som ska användas laddas upp i Admin. Se [lagringsguiden](../../docs/storage/BLOB-NEON.md#studio-jobben-under-croupierjobs-och-filmbanken-under-croupierbank).

## Filmbanken och materialbanken

Huvudagentens beslut 2026-11-05: filmbanken (PAOW-bankens indata till Dealer Factory, `paow_andas.mp4` med mera) ligger i miljöns privata lager under **`croupier/bank/<bank>/…`**, till exempel `croupier/bank/paow/`, inte under `croupier/jobs/`. Då är varje jobbmapp ett jobb, och en gallring av gamla jobb kan aldrig radera banken.

```text
croupier/bank/paow/BANK.json                                   {schema:'studio-bank/1', bank:'paow', files:[{path, size, sha256}]}
croupier/bank/paow/plan.json                                   Dealer Factorys bank/paow-v1/plan.json
croupier/bank/paow/motion_blocks/block_01.mp4 … block_05.mp4
croupier/bank/paow/pose_references/VILA.png
croupier/bank/paow/reference/paow_filmed_profile_kevin-c7138759.json
croupier/bank/paow/manifest.json                               valfri
croupier/bank/paow/paow_andas.mp4                              Kevins PAOW andas (912 188 byte, sha256 f5aa88aa…2795581)
croupier/bank/snabblage-material/BANK.json                     samma format; ny-dealers material som stegen läser (28 filer, 9,4 MB):
croupier/bank/snabblage-material/36-nordisk-bakgrund/layout/…  layout-info.json och L1–L4 (bakgrund)
croupier/bank/snabblage-material/37-nordiskt-bord/…            N1–N6 och N2R: -bord.png, -bord.png.v3.json, -matt.json (bord)
croupier/bank/snabblage-material/38-nordisk-stol/skript/s1-siluett-gra-pa-gront.png, 31-stolskandidater/S1-stol-alfa.png (stol)
```

Workern läser banken när ett jobb behöver den ([`lib/bank.mjs`](lib/bank.mjs)), med lagrets token från workerns egen konfiguration (`createWorkerKinds` i `kinds/index.mjs`), aldrig ur stegets miljö: varje fil i `BANK.json` kontrolleras mot storlek och sha256, skrivs atomiskt till `/var/data/snabblage/bank/paow/` och hämtas inte igen när den redan stämmer. Workern skriver aldrig i banken.

Materialbilderna är media och ligger därför i Blob, inte i Git (repot är publikt); skripten de kom med ligger i Git ([`pipelines/snabblage/skript/`](pipelines/snabblage/skript/SOURCE.md)). Materialbanken hämtas till `/var/data/snabblage/material/` av stegen `bakgrund`, `bord` och `stol`.

**Uppladdningen är ett engångssteg för hand** (gjort 2026-11-06 på Jakobs ja: paow 10 filer, 47,9 MB; snabblage-material 28 filer, 9,4 MB; varje fil kontrollerad mot `BANK.json` efteråt) med [`tools/upload-bank.mjs`](tools/upload-bank.mjs). Skriptet har filernas storlek och sha256 låsta (paow också mot fabrikens `SHA256SUMS.txt`), torrkör som förval (bara lokal kontroll, inget nätverk), laddar med `--apply` upp privat utan slumpad ändelse, hoppar över en fil som redan finns med samma sha256 (läst ur lagret) och skriver `BANK.json` sist. Kräver `npm --prefix services/studio-worker ci` för `@vercel/blob`:

```powershell
node services/studio-worker/tools/upload-bank.mjs --bank paow --source <barbar-raddning>\feature-scoutgaming\video-klipps-gen\dealer-factory --andas <återställningsmappen>\2026-11-05\ny-dealer\skript\vila-andning\bank-andas-x1\motion_blocks\paow_andas.mp4
node services/studio-worker/tools/upload-bank.mjs --bank snabblage-material --source <återställningsmappen>\2026-11-05\ny-dealer\material
# sedan samma två med: --apply --env-file .env.local --token-env BLOB_READ_WRITE_TOKEN --expect-store store_2JzgrF9f6fNlHVTZ
```

## Jobbtyperna

| Typ | Vad | Payload |
| --- | --- | --- |
| `echo` | Gratis rökprov för hela kedjan: stegen, artefakten `artifacts/echo.txt`, PAKET.md | `{message, steps?: 1–5, delayMs?: 0–10000}` |
| `snabblage` | Snabbläget, ett steg per jobb | `{namn, steg, send?, indata?, val?, tvinga?}` |
| `snabb` | Snabbjobbet (`/skapa/snabb`): en dealer ur foto och/eller beskrivning, en kedja med ett steg per jobb | `{kedja, nr, efter, steg, namn, etikett, prov, beskrivning?, foto?, tak?}`, byggd av Studio |

En ny typ är en rad i kontraktet (validering, försök, lease, tidsgräns, betald) och en modul i [`kinds/`](kinds/index.mjs) med `run({job, journal, signal, workDir, env, log})`. Nästa typer enligt [motorkärnans plan](../../docs/plans/MOTORKARNA.md) (steg 12) är klippmätning och lobbymedia ur spelmotorn.

### Snabbjobbet (en ny dealer)

Sidan [`/skapa/snabb`](../../apps/video-studio/app/snabb/page.tsx) (kort adress `/snabb`) skickar namn, beskrivning och foto till `/studio/api/jobs/snabb` ([`snabb-api.mjs`](../../apps/studio/lib/snabb-api.mjs)); Studio bygger kedjan ([`snabb-chain.mjs`](../../packages/studio-registry/server/snabb-chain.mjs)) och köar den som jobb av typen `snabb` ([`kinds/snabb.mjs`](kinds/snabb.mjs)). Webbläsaren väljer aldrig stegen eller taket: den allmänna `POST /studio/api/jobs` nekar typen (`studio_job_kind_chain`). Läget ligger i kön, så sidan kan stängas. Dealer-id:t (`namn`, också kedjans mapp i tillståndet) reserveras i samma transaktion som planen köas, under ett rådgivande lås, bland alla `snabb`- och `snabblage`-jobb.

| Steg | Kostar | Gör |
| --- | --- | --- |
| `plan` | 0 | Hämtar fotot ur planjobbets mapp (`artifacts/foto.jpg`, skrivet av Studio), kör bibliotekets plan och skriver `artifacts/snabb-plan.json`: kedjans kostnad (porträtt och dealer), ungefärlig tid och det som saknas för en riktig körning (verktyg, filmbanken, `RUNWAY_API_KEY`) utan att något hämtas. Scenens beskrivningar som biblioteket kräver är fasta förval; bakgrund, bord och stol körs inte. |
| `portratt` | 0 med foto, annars gen4_image | Bibliotekets steg; porträttet sparas som `artifacts/portratt.png` (eller `.jpg`). |
| `dealer` | högst ≈ 2 370 credits | Bibliotekets steg (fem aleph2-block, grundloopen och varianterna med wan3, VILA först och sist, och till och från bord, 400 credits, frivilliga och bara när kostnadstaket rymmer dem, se nedan); bara status `klar` räknas som lyckat (`stoppad`, till exempel en referensbild som hamnar fel mot bordet i alla försök, och `delvis` blir ett fel med en läsbar mening). **Spärren före blocken** ([`lib/inramning.mjs`](pipelines/snabblage/lib/inramning.mjs)): referensbilden mäts med spelets mätning mot filmbankens VILA (bordskanten 740 ± 4 px, skons nedre ände ± 8 px) och nyckelprovet; en underkänd bild görs om (högst sex bilder à 8 credits, `dealer-referensbild`, `dealer-referensbild-2` …) innan de cirka 1 100 credits för blocken beställs, och underkänns alla stoppas dealern. Blockens inramning mäts efteråt (`delsteg.json` `efterarbete.blockInramning`). Grundloopens slutkontroll mäter relingen mot filmbanken i första, mittersta och sista rutan (vandring högst 4 px), och resten mot filmbanken sparas som `delsteg.json` `grundloop` (dealerns ram). Referensbilden, standardvilan och till/från bord sparas för förhandsvisning. |
| `klippkarta` | 0 | `byggKlippkarta` utan scenens material och leveransen till jobbets mapp ([`lib/leverans.mjs`](pipelines/snabblage/lib/leverans.mjs)). Vilka filer som följer med avgör importens egen kravlista (`snabbLeveransFiles` i [`snabb-import-plan.mjs`](../../apps/studio/lib/dealers/snabb-import-plan.mjs)): `klippkarta.json`, `vila.json`, `filmed-profile.json`, `dealer-manifest.json`, varje klipp (även vila.json-rader utanför klippkartan, `vila/<fil>`) som `<sha256>.mp4`, V3-manifesten (`<sha256>.v3.json`; klippkartans `v3Manifest` krävs) och förteckningen `leverans.json`. Före uppladdningen mäts varje vilo-, hand- och gestklipp mot grundloopen med spelmotorns mätning (samma som Admins Mät passning) i [`lib/passning.mjs`](pipelines/snabblage/lib/passning.mjs); resultatet följer med som `passning.json` (ett klipp utan mätbart avsnitt, till exempel ett REDO-klipp utan syskon i samma ruta, står i `omatta`). Mätningen görs i dealerns ram: grundloopens lodräta rest mot filmbankens bordskant (`leveransRam`, identitet inom 4 px) blir grundloopens passning och följer med varje klipp, så att dealern hamnar på filmbankens rad mot Standardbordet; `passning.json` bär ramen som `ram`. Ett mätt segment med skala utanför 0,95–1,05 eller förskjutning över 40 px mot grundloopen är en felmätning och klippet står i `omatta` (`clip_fit_implausible`). Därefter tar workern fram lobbybild (720², JPEG eller PNG med alfa som härledningen ger; typen och filändelsen, `lobby-still.jpg` eller `lobby-still.png`, följer `files.still.contentType`) och lobbyloop (540² MP4 utan ljud) ur grundloopen med spelmotorns egen härledning (`deriveLobbyMediaFiles`, samma som Admins automatiska lobbymedia) och lägger dem i jobbets mapp med `lobbymedia.json` (går det inte blir leveransen ändå klar). Leveransen prövas med importens `planSnabbImport` innan den laddas upp: det som importens plan skulle neka stoppar här, före importsteget (importen prövar därutöver bytes, landningar och kopplingar mot Admin). |
| `import` | 0 | Workern anropar Admins importväg (`POST /studio/api/jobs/<id>/import`, Bearer `STUDIO_WORKER_ADMIN_TOKEN`, ursprung `CROUPIER_PUBLIC_ORIGIN`) tills den svarar `done`. Admin-servern ([`snabb-import.mjs`](../../apps/studio/lib/dealers/snabb-import.mjs)) gör det `robot-import.mjs` gjorde för dealern, med sina egna funktioner i stället för HTTP: skapar dealern, registrerar klippen ur leveransen (Blob till Blob, deterministiska id, så ett nytt försök aldrig ger kopior), mäter speltid, importerar landningarna, sätter vilopolicyn (grundloop och varianter), skons övergångar, givbanken och talfackens tysta gest, och sparar workerns uppmätta passning på varje klipp (ett klipp utan giltig mätning får ingen passning och visas i Admin som inte mätt). Sist sparas och binds workerns lobbybild och lobbyloop på dealern med Admins egen väg (`createLobbyMediaBinder` i [`dealer-lobby-media-api.mjs`](../../apps/studio/lib/dealers/dealer-lobby-media-api.mjs), kedjans aktör i stället för en session) när dealern saknar lobbymedia och filerna är gjorda ur den sparade grundloopen; ett fel där ger en varning och stoppar inte importen. Varje anrop arbetar högst 45 s och fortsätter där förra slutade. Sidan ber också om Admins automatiska lobbymedia när dealern är klar; den svarar då att de redan finns. |

- **Ordningen.** Varje jobb bär `efter` (föregående jobb). Workern hämtar ett jobb först när det i `efter` har lyckats, och städningen avbryter de köade stegen efter ett steg som misslyckats eller avbrutits (`studio_job_chain_stopped`). En worker utan typen `snabb` lämnar jobben köade.
- **Kostnadstak.** *Skapa dealern* köar stegen efter planen med `tak` = 2 500 credits, eller planens högsta kostnad när den är större (`SNABB_TAK_MINST` i `apps/studio/lib/snabb-api.mjs`, Jakobs beslut 6 november); sidan visar båda. Före varje betalt steg räknar workern det som faktiskt har dragits i hela kedjan (BETALT i kedjans journaler, alla försök och även misslyckade jobb; biblioteksjobbet står i radens eget fält `job`, aldrig bara i anteckningen; ett osäkert eller oläsbart belopp räknas aldrig som 0 utan med jobbets högsta pris enligt planen, eller hela stegets pris när jobbet inte går att identifiera; inte skickat och avvisat med 4xx skrivs med 0) plus allt steget kan skicka och betala vid nästa körning enligt tillståndet på disken ([`kinds/snabb-cap.mjs`](kinds/snabb-cap.mjs): snabblägets jobb som inte är avslutade, Dealer Factorys referensbild tills den finns, och varje block som inte är klart med den nuvarande referensbilden, även ett block som redan kostat och skickas om, och alla block som en ny referensbild gjort inaktuella), och nekar (`snabb_kostnadstak`) innan något anrop görs om summan är större än taket eller journalerna inte går att läsa. Till och från bord (`dealer-tillbord-*` och `dealer-franbord-*`, högst 400 credits) är frivilliga och ingår inte i den summan: dealersteget kör dem bara när betalt + resten av steget + parets reservation ryms under taket; annars hoppas paret över (`tillbord: { status: 'overhoppad' }`, en rad i journalen) och dealern blir klar utan dem. Saknades något i drift när planen gjordes köar *Kontrollera igen* (samma väg) en ny plan i stället för de betalda stegen.
- **Det importen kräver prövas före allt betalt.** Planen kör importens `snabbImportPreflight` (samma modul och samma regler som importen: dealer-id:t, den tysta gesten för talfacken, dealersteget och antalet vilovarianter) och lägger det som inte håller i listan över det som saknas, så att en riktig kedja inte kan starta.
- **Dealern är bunden till kedjan.** Importen sparar `croupier/jobs/<kedja>/artifacts/dealer-bindning.json` (`claimed`) innan dealern skapas och bekräftar den (`created`) när den är skapad; en befintlig dealer fylls bara på när bindningen är kedjans egen: `created`, eller `claimed` när bekräftelsen aldrig hann skrivas efter att dealern skapats (samma kedja slutför då claimed → created). En dealer utan kedjans bindning fylls aldrig på. Medan en riktig kedja har köat sina betalda steg och dess import inte har lyckats är dealer-id:t reserverat i Admin (så länge något av kedjans jobb är köat eller körs, och därefter i 24 timmar så att Försök igen behåller id:t; en avbruten kedja släpper det direkt) ([`snabb-reservation.mjs`](../../apps/studio/lib/snabb-reservation.mjs)): Ny dealer (Forge) och en projektsparning som lägger till dealern nekas med `studio_dealer_reserved` (409), och bara kedjans egen import får skapa den. *Skapa dealern* och *Försök igen* nekar (`snabb_dealer_upptagen`) innan något betalt köas när dealer-id:t har tagits av en annan dealer.
- **Försök igen** köar nya jobb för stegen efter det sista som lyckats (deterministiska id, så samma begäran två gånger ger 409). Ett lyckat steg köas aldrig igen, och biblioteket skickar aldrig om ett Runway-anrop: ett avbrutet dealersteg återupptas utan ny kostnad för det som redan är klart.
- **Provkörning** (`prov: true`) kör samma kedja utan att något betalt skickas och slutar som klar: planen på riktigt, porträttet och dealern som bibliotekets obetalda steg (med foto läses filmbanken då också), klippkartan som ett gratis ersättningssteg och importen hoppas över utan anrop och utan nyckel, så inget skapas i Admin. Riktiga körningar är öppna (`SNABB_RIKTIG_OPPEN` i `snabb-chain.mjs`; med false nekar Studio dem med `snabb_riktig_stangd`).

### Snabbläget

Biblioteket är kopierat oförändrat från VIDEO-sessionens portabla bibliotek ([källa och sha256](pipelines/snabblage/SOURCE.md)). Adaptern ([`kinds/snabblage.mjs`](kinds/snabblage.mjs)) motsvarar CLI:ts `--plan`, `--steg <steg> [--send]` och `--status`:

- `steg: 'plan'` tar `indata` (`rum`, `bord`, `stol`, `dealer` på svenska; valfria `rumEn`, `dealerEn`, `stolEn`, `etikett`, `rumsnamn`, `adminId`, `kandidater`, `zonerMax`) och sparar `plan.json` och `plan.md` som artefakter. Inget skickas.
- Övriga steg (`portratt`, `bakgrund`, `bord`, `stol`, `dealer`, `placering`, `scen`, `entre`, `loopar`, `lobbymedia`, `paket`) kräver en aktuell plan för samma `namn`. Ett betalt steg skickar bara med `send: true`; utan planeras jobben (request.json). `val` byter ett auto-val, `tvinga` tar de uttryckliga undantagen `nyckelprov`, `inramning` (referensbilden används trots att den ligger fel mot bordet; resten bärs då av dealerns ram), `block` och `df-omstart`. `status` visar stegens läge.
- `steg: 'omgor'` med `klipp` (1–8 av `grundloop`, `tillbord`, `pos1`–`pos7` och `posdealer` med `-i`/`-v`/`-iv`, `hole`, `hole-i`, `flip`, `vila_till_redo`, `redo_till_vila`) gör om enskilda klipp för en dealer som redan finns i tillståndet, utan resten av kedjan. Grundloopen görs som i steget `dealer` (wan3, två kandidater à 100 credits); `tillbord` gör ett kandidatpar till och från bord (en kandidat per riktning, 200 credits, se nedan), också för en dealer vars plan är äldre än till och från bord; ett blockklipp görs om med aleph2 på bara sitt segment ur filmbanken (28 credits/s) med dealerns posebild för segmentets startpose vid sekund 0 (`<namn>_vila.png` eller `<namn>_redo.png`). Runway tar ingen aleph2-källa under 2 s, så ett segment som är kortare (givklippen på 39 rutor, `vila_till_redo`, `redo_till_vila`, `hole`, `posdealer-v`) skickas med blockets följande rutor till 49 rutor (2,04 s, högst 58 och förväntat 56 credits), och klippet skärs ur svarets början; en källa som inte når 2 s (blocket tar slut) stoppas i planeringen utan anrop. En påbörjad omgörning spärrar en ny med andra klipp bara medan något av dess jobb kan vara skickat och ohämtat; annars avslutas den och den nya får nästa nummer. Ett nytt klipp ersätter det gamla bara när det håller (VILA- respektive posebildens siluett i första och sista rutan, golvet grönt); det gamla sparas i `05-dealer/ersatt/omgor<nr>/`, fabrikens klipp exporteras igen (ny sha256 i den filmade profilen) och prövas med verify-admin-import, och de nya filerna sparas som jobbets artefakter. Utan `send` planeras jobben bara och kostnaden står i stegets status. En avbruten omgörning återupptas med samma `klipp` utan nya anrop. Ett omgjort blockklipp ska också ligga i dealerns ram (relingen och skon på filmbankens läge plus grundloopens rest, ingen vandring). Steget lägger inget i Admin själv: `POST /studio/api/jobs/snabb/<kedja>/omgjorda` (en klar riktig kedja, kedjans bekräftade dealer) köar en ny klippkarta och en ny import, och importen ersätter de omgjorda klippens fack i dealerns klippkarta som utkast (de gamla posterna ligger kvar orörda; landningar och kopplingar sparas i en och samma projektsparning, så ett misslyckat byte lämnar klippkartan som den var). Publicering är ett eget steg i Admin.
- Foto och färdiga filer (CLI:ts `--foto`, `--bakgrund-fil`, `--stol-fil`, `--bord-fil`) tas inte emot ännu; de kräver uppladdning till jobbets mapp.
- **Förutsättningar först.** Adaptern kontrollerar stegets krav och nekar med `snabblage_requirements_missing` innan något körs eller betalas. Filmbanken hämtas bara när allt annat finns.
- **Avskalad miljö.** Steget körs i en egen Node-process ([`pipelines/snabblage/step.mjs`](pipelines/snabblage/step.mjs)) med bara `PATH`, `HOME` och tmp, och `RUNWAY_API_KEY` bara för ett betalt steg med `send`. Workerns databasadress, Blob-token och styrtoken når aldrig biblioteket eller verktygen det startar. Bibliotekets PLAN- och BETALT-rader går till jobbets journal; loggen sparas som `artifacts/snabblage-logg.txt`.
- **Tillståndet** (bibliotekets `<namn>/snabblage/` med plan, stegstatus och jobbmappar) ligger under `/var/data/snabblage` när tjänsten har en Render-disk, annars i tmp tills instansen byts.

**Det som kör i imagen** (2026-11-06): `plan`, `status`, `portratt`, `bakgrund`, `bord` (filmbankens Standardbord ur registret, ur materialbanken på exakt sha256), `stol`, `dealer`, `omgor`, `placering`, `scen` (koordinatfilerna i `07-scen/koordinater`, ingen worktree), `loopar` och `paket`. `entre` och `lobbymedia` nekas med `snabblage_requirements_missing` och listan nedan. Adaptern speglar före steget ny-dealers skript ([källa](pipelines/snabblage/skript/SOURCE.md)) och Dealer Factorys kod ([källa](dealer-factory/SOURCE.md)) till tillståndet; fabrikens `bank/paow-v1` är en länk till den hämtade filmbanken.

| Krav | Steg | Läge i imagen |
| --- | --- | --- |
| ffmpeg/ffprobe | nästan alla | finns (Debian bookworm) |
| Python med numpy, Pillow och scipy (`/opt/snabblage-py`, låsta i [`requirements.txt`](pipelines/snabblage/requirements.txt)) | stol, dealer, entre | finns |
| Dealer Factory v1.7.0 med venv (`/opt/dealer-factory`, låst i [`constraints.txt`](dealer-factory/constraints.txt)) | dealer | finns |
| Videostudions lib och scen (`apps/video-studio/lib`, `scene`) och Runway-klienten (`apps/studio/lib/runway-client.mjs`) | bakgrund, bord, stol, dealer, scen, loopar, alla betalda med `send` | finns |
| Repots kontrakt (`packages/presentation` m.fl.), Studios lib och `sharp`/`mediabunny` (`/app/node_modules` → workerns låsta beroenden) | bakgrund, dealer, placering, scen, loopar, paket | finns |
| ny-dealers skript (`robot/skript`, `vera-stopp2`, `robot-import.mjs`, `skript/entre-utgang`) med Linux-rättningar | dealer, scen, paket, entre | finns |
| Materialbanken `croupier/bank/snabblage-material/` | bakgrund, bord, stol | uppladdad 2026-11-06; `bord` hämtade alla 28 filer i workern |
| Filmbanken `croupier/bank/paow/` | dealer | uppladdad 2026-11-06; hämtas första gången av ett `dealer`-steg |
| Render-disk `/var/data` (5 GB) | alla steg efter plan | finns (`studio-worker-data`); planen är Standard |
| `RUNWAY_API_KEY` | betalda steg med `send` | satt (samma värde som `.env.local`); stegprocessen får den bara med `send: true` |
| Videostudions server (`next start` i en worktree med `apps/video-studio` och dess beroenden) och headless Chromium | entre (stillbilder), lobbymedia (export) | saknas: kräver en byggd Next-app (next, react, three) och Chromium, långt mer än resten av imagen |
| Ny bordsstil (37-mappens kedja: three.js, headless Chrome och Meshy-GLB) | bord med en stil som inte finns renderad | saknas; steget stannar med `03-bord/stil.json` som på Jakobs dator |

`placering` före `dealer` läser Veras VILA-bild ur `ny-dealer/vera/`, som inte finns i workern: kör stegen i ordning.

## Drift

- **Tjänsten** `scoutgaming-studio-worker` (`srv-dbmgohdbedkc73e2lc90`, https://scoutgaming-studio-worker.onrender.com) skapades 2026-11-06 via Renders API med inställningarna i [`render.yaml`](render.yaml): webbtjänst, Docker från repots rot, Frankfurt (nu Standard med disken nedan), `healthCheckPath: /healthz`, `maxShutdownDelaySeconds: 60`. Den deployar `main` av sig själv när en sökväg i `buildFilter` ändras (`autoDeployTrigger: commit`); en annan commit deployas med `node tools/render-deploy.mjs --service scoutgaming-studio-worker --commit <sha> --production`. `RUNWAY_API_KEY` är satt sedan 2026-11-06 (Jakobs ja); stegprocessen får den bara för ett betalt steg med `send: true`.
- **Före första start** (gjort i produktionen 2026-11-06): rollen och Studio 025 i [rollguidens ordning](../../docs/operations/DATABASE-ROLES.md#studio-workerns-roll), sedan miljövariablerna. Workern startar bara som sin egen roll och nekar `RUNWAY_API_KEY_DESKTOP`.
- **Kontroll efter start:** `GET /healthz` ska svara `{ok: true, state: 'idle'}`; `GET /status` med `Authorization: Bearer <STUDIO_WORKER_TOKEN>` visar läge och räknare. Köa sedan ett eko-jobb i Admin (`POST /studio/api/jobs` med `{"kind":"echo","payload":{"message":"hej","steps":2}}`) och läs `GET /studio/api/jobs/<id>` tills status är `succeeded` och `files/PAKET.md` finns. Första rökprovet 2026-11-06: eko-jobbet köades 23:09:50Z, hämtades efter 20 s och var klart på 6 s med `PAKET.md` och `artifacts/echo.txt`.
- **Loggar** är en rad JSON per händelse med fasta fält (händelse, jobbets id, typ, försök, status, felkod); aldrig payload, nycklar eller adresser.
- **Plan: Standard krävs** för snabblägets mediesteg (Renders prislista som den sett ut till och med 2025; kontrollera i panelen): Starter 7 USD/månad (512 MB, 0,5 CPU) räcker bara för kön, eko-jobbet och `plan`/`status`. Standard 25 USD/månad (2 GB, 1 CPU). Uppskattat minne per steg (workern ≈ 80 MB plus stegets Node-process ≈ 100 MB): portratt, bord, placering ≈ 200–300 MB; bakgrund, loopar ≈ 300–400 MB (bildavkodning 1920×1080 RGBA, utsnitt); stol ≈ 400 MB (numpy/scipy på 1088×1456); paket ≈ 400–600 MB (`robot-import.mjs` med sharp och arbetstrådar); dealer ≈ 1–1,5 GB i topp (Dealer Factory, ffmpeg libx264 1080×1920 med `-preset slow`, golvfix med numpy, upp till tre parallella block). entre (`finish.py` håller 120 rutor 1920×1080 som flyttal, ≈ 3 GB) skulle kräva Pro (4 GB) men körs inte här ännu. En disk kostar 0,25 USD per GB och månad; en dealer tar ≈ 0,5–1 GB (fabrikens `dealer_outputs` och leveransen), banker och skript ≈ 60 MB. Runway-kostnaden per snabblägessteg står i stegets plan.
- **Disken** `studio-worker-data` på `/var/data` (5 GB) håller tillståndet mellan stegjobben. Render monterar den ägd av root; imagens [`entrypoint.sh`](entrypoint.sh) skapar `/var/data/snabblage`, ger den till `node` och släpper rättigheterna med `setpriv` innan workern startar, så workern kör som `node` (uid 1000). En tjänst med disk deployas med kort nedtid (ingen nolltidsdeploy) och kan bara ha en instans. En deploy under ett pågående betalt steg avbryter det (SIGTERM, 20 s); betalda steg körs inte om av sig själva. Repots moduler som imagen kopierar (`packages/presentation`, `apps/studio/lib`, `apps/video-studio/lib` m.fl.) ligger avsiktligt utanför `buildFilter`, så att en ändring där inte startar om workern mitt i ett jobb; de når workern vid nästa deploy av den.
- **Imagen** är ≈ 0,9–1 GB okomprimerad (uppskattning: bas och ffmpeg ≈ 450 MB, numpy/scipy/Pillow ≈ 170 MB, imageio-ffmpeg med eget ffmpeg ≈ 70 MB, sharp ≈ 30 MB, repots kod ≈ 5 MB); den rådgivande workflowen skriver ut den faktiska storleken.

## Prov

```powershell
node --test --test-concurrency=4 services/studio-worker/test/*.test.mjs   # slinga, journal, adapter, image, Render-underlag
node --test test/storage/studio-job-queue.mjs                            # kön och rollerna på PGlite
node --test apps/studio/test/jobs/studio-jobs-api.test.mjs               # Studio-API:t
```

Proven är registrerade i `.githooks/pre-commit-full` (sviterna `access`, `database` och `admin`). Att två workers med `SKIP LOCKED` får olika jobb utan att vänta visas av `tools/studio-isolated-qa.mjs` på CI:s PostgreSQL, eftersom PGlite har en session. Imagen byggs i den rådgivande workflowen `.github/workflows/studio-worker-container.yml` när dess indata ändras (som spelmotorns), och `test/image.test.mjs` kontrollerar Dockerfilens COPY-rader mot det `main.mjs` och snabblägets steg laddar.

### Till bord och från bord (dealerklipp på grön skärm)

Steget `dealer` gör sedan 2026-11-06 också klippen för facken `transition.scene/enter` (Dealer kommer in, "till bord") och `transition.scene/exit` (Dealer går ut, "från bord") som dealerklipp på grön skärm i filmbankens inramning, inte som helscensklipp med bakgrund ([`lib/tillbord.mjs`](pipelines/snabblage/lib/tillbord.mjs)):

- **Format:** 16:9, 1920×1080. Dealerns aktörsplan i kompositorn är 16:9 och `dealerFrameRect` ritar källan centrerad efter dess egen bredd, så ett stående klipp fyller bara mitten av planet och dealern skulle försvinna tvärt vid planets kant. Ett 16:9-klipp fyller hela planet, och dealern går ut ur bilden utan snitt.
- **Indata:** `vila-16x9.png`, `<namn>_vila.png` skalad till bildens höjd (608×1080) och centrerad (x 656–1264) med radens bakgrundsgrönt åt båda sidor, så att dealern får exakt samma storlek och läge i planet som i de stående klippen. `tom.png` är samma bild med dealern bortnycklad (radens bakgrundsgrönt där siluetten var; kortskon står kvar).
- **Generering:** wan3 `auto_1080p` (kedjans enda format för wan3 är `auto_720p` och `auto_1080p`; bildformatet följer ändbilderna, så 16:9-ändbilder ger 1920×1080), 5 s, utan ljud, två kandidater per riktning: till bord med första ruta = tom och sista = VILA, från bord tvärtom. Dealern går in och ut genom bildens vänsterkant (bort från skon). Priset är detsamma som stående, 20 credits/s: 4 × 100 = **400 credits per dealer**; planens högsta för kedjan blir 2 370 credits (taket 2 500). Paret körs bara när kostnadstaket rymmer det efter det som redan betalats och resten av dealersteget; annars hoppas det över och dealern blir klar utan det.
- **Urval:** siluett-IoU ≥ 0,94 mot VILA i VILA-änden, ≤ 0,16 % dealerpixlar i den tomma änden över hela 16:9-bilden (samma yta som 0,5 % av dealerplanet), golvet ≤ 1 % i dealerplanets bredd och att dealern går ut genom bildens kant; bland godkända högst IoU. Klarar ingen kandidat kraven läggs inget klipp i facket.
- **Ankare:** de 8 rutorna närmast VILA-änden tonas mot `vila-16x9.png`, så att klippet ritat i planet möter grundloopens VILA exakt (högst 0,25 px avvikelse per sida).
- **Utdata:** `scen/<namn>_scen_{enter,exit}_01.mp4` (1920×1080, 24 fps, 120 rutor, `-bf 0`) med V3-manifest, i klippkartan som `plane: dealer`, `fullScene: false`, `frivillig: true`.
- **Frivilliga:** ett underkänt, misslyckat eller överhoppat par stoppar aldrig dealern. Importen lägger dem inte in i Admin än: spelklienten spelar i dag bara opaka helscensklipp i facket (intaget skriver varje `transition.scene`-klipp som opakt), så ett grönt klipp som bands skulle täcka bordet. De ligger i leveransen tills klienten kan rita dem genom dealerlagret.
