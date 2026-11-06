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

Approllen ändrar aldrig status: en avbrytning är en rad i `studio_job_cancellations`, och workern stoppar jobbet. Klienten visar *Avbryts* tills dess.

## Kön

- **Hämtning.** Workern tar det äldsta köade jobbet av en typ den kör, med `FOR UPDATE SKIP LOCKED` i samma sats som raden blir `running` och `attempts` räknas upp. Två workers får aldrig samma jobb. En typ som workern inte känner till ligger kvar köad.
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

## Filmbanken

Huvudagentens beslut 2026-11-05: filmbanken (PAOW-bankens indata till Dealer Factory, `paow_andas.mp4` med mera) ligger i miljöns privata lager under **`croupier/bank/<bank>/…`**, till exempel `croupier/bank/paow/`, inte under `croupier/jobs/`. Då är varje jobbmapp ett jobb, och en gallring av gamla jobb kan aldrig radera banken.

```text
croupier/bank/paow/BANK.json                                   {schema:'studio-bank/1', bank:'paow', files:[{path, size, sha256}]}
croupier/bank/paow/plan.json                                   Dealer Factorys bank/paow-v1/plan.json
croupier/bank/paow/motion_blocks/block_01.mp4 … block_05.mp4
croupier/bank/paow/pose_references/VILA.png
croupier/bank/paow/reference/paow_filmed_profile_kevin-c7138759.json
croupier/bank/paow/manifest.json                               valfri
croupier/bank/paow/paow_andas.mp4                              Kevins PAOW andas (912 188 byte, sha256 f5aa88aa…2795581)
```

Workern läser banken när ett jobb behöver den ([`lib/bank.mjs`](lib/bank.mjs)), med lagrets token från workerns egen konfiguration (`createWorkerKinds` i `kinds/index.mjs`), aldrig ur stegets miljö: varje fil i `BANK.json` kontrolleras mot storlek och sha256, skrivs atomiskt till `/var/data/snabblage/bank/paow/` och hämtas inte igen när den redan stämmer. Workern skriver aldrig i banken.

**Uppladdningen är ett engångssteg för hand** (inte gjort, ingen agent kör det utan Jakobs ja): ladda upp filerna ur Dealer Factorys `bank/paow-v1/` (de ≈ 47 MB som snabblägets README listar, inte `originals/` eller `storyboards/`) och `paow_andas.mp4` till exakt nycklarna ovan i `scoutgaming-main-media`, privat och utan slumpad ändelse, och sist `BANK.json` med varje fils sökväg, storlek och sha256. Kontrollera sha256 mot källan före uppladdningen.

## Jobbtyperna

| Typ | Vad | Payload |
| --- | --- | --- |
| `echo` | Gratis rökprov för hela kedjan: stegen, artefakten `artifacts/echo.txt`, PAKET.md | `{message, steps?: 1–5, delayMs?: 0–10000}` |
| `snabblage` | Snabbläget, ett steg per jobb | `{namn, steg, send?, indata?, val?, tvinga?}` |

En ny typ är en rad i kontraktet (validering, försök, lease, tidsgräns, betald) och en modul i [`kinds/`](kinds/index.mjs) med `run({job, journal, signal, workDir, env, log})`. Nästa typer enligt [motorkärnans plan](../../docs/plans/MOTORKARNA.md) (steg 12) är klippmätning och lobbymedia ur spelmotorn.

### Snabbläget

Biblioteket är kopierat oförändrat från VIDEO-sessionens portabla bibliotek ([källa och sha256](pipelines/snabblage/SOURCE.md)). Adaptern ([`kinds/snabblage.mjs`](kinds/snabblage.mjs)) motsvarar CLI:ts `--plan`, `--steg <steg> [--send]` och `--status`:

- `steg: 'plan'` tar `indata` (`rum`, `bord`, `stol`, `dealer` på svenska; valfria `rumEn`, `dealerEn`, `stolEn`, `etikett`, `rumsnamn`, `adminId`, `kandidater`, `zonerMax`) och sparar `plan.json` och `plan.md` som artefakter. Inget skickas.
- Övriga steg (`portratt`, `bakgrund`, `bord`, `stol`, `dealer`, `placering`, `scen`, `entre`, `loopar`, `lobbymedia`, `paket`) kräver en aktuell plan för samma `namn`. Ett betalt steg skickar bara med `send: true`; utan planeras jobben (request.json). `val` byter ett auto-val, `tvinga` tar de uttryckliga undantagen `nyckelprov`, `block` och `df-omstart`. `status` visar stegens läge.
- Foto och färdiga filer (CLI:ts `--foto`, `--bakgrund-fil`, `--stol-fil`, `--bord-fil`) tas inte emot ännu; de kräver uppladdning till jobbets mapp.
- **Förutsättningar först.** Adaptern kontrollerar stegets krav och nekar med `snabblage_requirements_missing` innan något körs eller betalas. Filmbanken hämtas bara när allt annat finns.
- **Avskalad miljö.** Steget körs i en egen Node-process ([`pipelines/snabblage/step.mjs`](pipelines/snabblage/step.mjs)) med bara `PATH`, `HOME` och tmp, och `RUNWAY_API_KEY` bara för ett betalt steg med `send`. Workerns databasadress, Blob-token och styrtoken når aldrig biblioteket eller verktygen det startar. Bibliotekets PLAN- och BETALT-rader går till jobbets journal; loggen sparas som `artifacts/snabblage-logg.txt`.
- **Tillståndet** (bibliotekets `<namn>/snabblage/` med plan, stegstatus och jobbmappar) ligger under `/var/data/snabblage` när tjänsten har en Render-disk, annars i tmp tills instansen byts.

**Det som kör i dagens image:** `plan` och `status`. Alla andra steg nekas med en lista över vad som saknas:

| Krav | Steg | Läge i imagen |
| --- | --- | --- |
| ffmpeg/ffprobe | nästan alla | finns |
| Python 3 med numpy, Pillow och scipy | stol, dealer, entre | Python finns, modulerna saknas |
| Dealer Factory v1.7.0 med venv (`/opt/dealer-factory`) | dealer | saknas |
| Videostudions lib (`apps/video-studio/lib/runway`, `v3`, `coordinates`, `export`) och Runway-klienten (`apps/studio/lib/runway-client.mjs`) | bakgrund, stol, scen, entre, loopar, lobbymedia, alla betalda med `send` | saknas |
| Repots kontrakt (`packages/presentation/…`) och robotskripten | bakgrund, dealer, placering, scen, loopar, paket | saknas |
| Materialmapparna 36–39 och robotens skript (ur `ny-dealer/material`) | bakgrund, bord, stol, placering, paket | saknas; behöver ett eget hem i Blob som banken |
| Filmbanken `croupier/bank/paow/` | dealer | läsaren finns, banken är inte uppladdad |
| git, headless Chromium, `next start` | scen, entre, lobbymedia | saknas |
| Linux-rättning av återanvända skript (`entre-utgang/prep.py`, `finish.py`, `write_v3_full.mjs`, 37-mappens kedja) | entre, ny bordsstil | inte gjord |
| Render-disk `/var/data` | alla steg efter plan | inte tillagd (kommentar i `render.yaml`) |

## Drift

- **Tjänsten** `scoutgaming-studio-worker` (`srv-dbmgohdbedkc73e2lc90`, https://scoutgaming-studio-worker.onrender.com) skapades 2026-11-06 via Renders API med inställningarna i [`render.yaml`](render.yaml): webbtjänst, Docker från repots rot, Starter i Frankfurt, `healthCheckPath: /healthz`, `maxShutdownDelaySeconds: 60`. Den deployar `main` av sig själv när en sökväg i `buildFilter` ändras (`autoDeployTrigger: commit`); en annan commit deployas med `node tools/render-deploy.mjs --service scoutgaming-studio-worker --commit <sha> --production`. `RUNWAY_API_KEY` är inte satt, eftersom dagens image inte kör något betalt steg.
- **Före första start** (gjort i produktionen 2026-11-06): rollen och Studio 025 i [rollguidens ordning](../../docs/operations/DATABASE-ROLES.md#studio-workerns-roll), sedan miljövariablerna. Workern startar bara som sin egen roll och nekar `RUNWAY_API_KEY_DESKTOP`.
- **Kontroll efter start:** `GET /healthz` ska svara `{ok: true, state: 'idle'}`; `GET /status` med `Authorization: Bearer <STUDIO_WORKER_TOKEN>` visar läge och räknare. Köa sedan ett eko-jobb i Admin (`POST /studio/api/jobs` med `{"kind":"echo","payload":{"message":"hej","steps":2}}`) och läs `GET /studio/api/jobs/<id>` tills status är `succeeded` och `files/PAKET.md` finns. Första rökprovet 2026-11-06: eko-jobbet köades 23:09:50Z, hämtades efter 20 s och var klart på 6 s med `PAKET.md` och `artifacts/echo.txt`.
- **Loggar** är en rad JSON per händelse med fasta fält (händelse, jobbets id, typ, försök, status, felkod); aldrig payload, nycklar eller adresser.
- **Kostnad** (Renders prislista som den sett ut till och med 2025; kontrollera i panelen före skapandet): Starter 7 USD/månad (512 MB, 0,5 CPU) räcker för kön, eko-jobbet och snabblägets plan. Standard 25 USD/månad (2 GB, 1 CPU) behövs när ffmpeg-, Python- eller Dealer Factory-steg körs här. En disk kostar 0,25 USD per GB och månad. Runway-kostnaden per snabblägessteg står i stegets plan.

## Prov

```powershell
node --test --test-concurrency=4 services/studio-worker/test/*.test.mjs   # slinga, journal, adapter, image, Render-underlag
node --test test/storage/studio-job-queue.mjs                            # kön och rollerna på PGlite
node --test apps/studio/test/jobs/studio-jobs-api.test.mjs               # Studio-API:t
```

Proven är registrerade i `.githooks/pre-commit-full` (sviterna `access`, `database` och `admin`). Att två workers med `SKIP LOCKED` får olika jobb utan att vänta visas av `tools/studio-isolated-qa.mjs` på CI:s PostgreSQL, eftersom PGlite har en session. Imagen byggs i den rådgivande workflowen `.github/workflows/studio-worker-container.yml` när dess indata ändras (som spelmotorns), och `test/image.test.mjs` kontrollerar Dockerfilens COPY-rader mot det `main.mjs` och snabblägets steg laddar.
