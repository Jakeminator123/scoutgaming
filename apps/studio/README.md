# Studio

**Studio** är skapandeytan: `apps/studio` är Vercel-tjänsten `studio` på `www.scoutgaming.tech/studio` (fast basePath `/studio`, `lib/base-path.mjs`; lokalt `http://127.0.0.1:64690/studio`). Ordlistans tre ord: Studio är skapandeytan, Admin är förvaltningen och jobbmotorn är workern ([TERMINOLOGI](../../docs/TERMINOLOGI.md#9-studio)). Sedan 7 november 2026 innehåller den två saker:

1. **Ny dealer** på `/studio/snabb` (kort adress `/snabb`): en inloggad administratör gör en dealer ur ett foto och/eller en beskrivning. Avsnitt 1.
2. **Biblioteket** som snabblägets steg i [Studio-workern](../../services/studio-worker/README.md) laddar ur den här mappen (Runway-recept och jobb, V3-manifest och mätning, koordinatvalidering, klippkartans fack och tidslinje, geometri, lagret) och **exportläget** som dess lokala steg öppnar i headless Chromium. Avsnitt 2; specifikationerna som biblioteket följer (klippkartans fack, koordinatfilerna, kompositionen och Runway-jobben) står i avsnitt 5–8.

Den manuella **videostudion** som också låg här (sidorna Scen, Katalog, Generera och Exportera video, koordinateditorer per dealer, bakgrund och scen, dealerkatalogen, exporten till MP4 i webbläsaren, koordinatfilerna i `coordinates/`, `Starta.cmd`) är borttagen: bordsstandarden (`packages/presentation/contracts/table-standard.mjs`, `scene-standard.mjs`) och snabbkedjan gör det arbetet, och bakgrund, bord och stol ändras i Admin under Material och Miljöer. Git bär historiken (PR #971 och följande).

**Namn och adress.** Till 7 november 2026 hette mappen `apps/video-studio`, paketet `scoutgaming-video-studio`, Vercel-tjänsten `skapa` och adressen `/skapa`. Omdirigeringarna i `next.config.mjs` är tillfälliga (307) och håller gamla länkar vid liv: `/skapa` och `/skapa/<rest>` leder till `/studio/<rest>`, den korta adressen `/snabb` leder till `/studio/snabb` (webbens `next.config.mjs`), och Admins kända gamla vägar under `/studio` (`RETIRED_ADMIN_PATHS`: `admin`, `partner`, `lobby`, `control`, `login`, `administration`, de gamla verktygens dokument med flera; `/studio` var Admins tekniska basväg till samma dag) leder till `/admin-app/<väg>` med metod och body bevarade, så gamla bokmärken och en spelmotor som ännu inte deployats om fungerar. Allt annat under `/studio` är Studios, också nya sidor och Nexts metadatafiler (`robots`, `icon`, `opengraph-image`). Admins gamla API-adress `/studio/api/<rest>` (utom Studios `api/media`) når aldrig den här appen på Vercel: `vercel.json` skriver om den till Admin utan omdirigering, så en jobbmotor och skript som inte följer 307 fungerar också ([CLOUD-DELIVERY](../../docs/operations/CLOUD-DELIVERY.md#admins-adresser-admin-app-och-den-gamla-studio)). Tre namn behåller det gamla ordet eftersom de är lagrade data eller panelposter: Blob-prefixet `croupier/skapa/`, variabeln `SKAPA_RUNWAY_DAILY_CREDITS` och temaklassen `skapa` i `packages/ui`. Den valfria lokala variabeln `STUDIO_APP_ROOT` hette `VIDEO_STUDIO_ROOT`.

## 1. Ny dealer: /studio/snabb

En egen sida utan paneler ([`app/snabb/`](app/snabb/page.tsx)) i sex namngivna steg: **Foto** (foto och/eller beskrivning) → **Namn och röst** (rösten väljs i Admin under Röst och persona) → **Omfattning** (Grund; Utökad är inte öppen än) och körning (prov eller riktig) → **Kör** (kontrollen med kostnad, tid och det som saknas i drift, sedan förloppet) → **Granska** (den klara dealern med klippen; gör om ett klipp ligger hopfällt) → **Sätt vid bord** (länken till Admin, först på den klara sidan). De tre första stegen är ett utkast i webbläsaren; Fortsätt i Omfattning skapar kedjan och köar bara den gratis kontrollen. Fotot förminskas i webbläsaren till högst 2048 px JPEG utan EXIF ([`lib/snabb/photo.ts`](lib/snabb/photo.ts)). Sidan anropar Admins jobbväg `/admin-app/api/jobs/snabb` (`SNABB_URL`) på samma ursprung med Admin-sessionen ([`lib/snabb/client.mjs`](lib/snabb/client.mjs); adressen ligger utanför `/studio` och går därför inte via `studioUrl()`). Admin bygger och köar kedjan och jobbmotorn kör den ([workerns README](../../services/studio-worker/README.md#snabbjobbet-en-ny-dealer)); läget ligger i kön och adressen bär kedjans id (`?kedja=`), så sidan kan stängas och öppnas igen. Sista steget lägger in dealern i Admin med klippen i klippkartans fack, och **Klar** länkar till dealern och till Sätt dealern vid ett bord. Provkörningen kör hela kedjan utan kostnad och skapar inget i Admin. Bakgrund, bord och stol görs inte här.

Roten `/studio` är en kort startsida i samma ram och kolumn som Ny dealer ([`app/studio-shell.tsx`](app/studio-shell.tsx)), med Ny dealer och Till Admin. Studio har produktens standardtema (bläck och lime ur `packages/ui/tokens.css`, rubriker i Big Shoulders); Studios `--vs-*` i [`scene/studio.css`](scene/studio.css) läser `--sg-*`. Oinloggad visar proxyn en grind i samma stil med knappen Logga in (`lib/request-guard.mjs`). Ingen sida i Studio anropar den gamla `/studio/api/…`; den är bara ett alias för äldre anropare.

## 2. Biblioteket och exportläget

Studio-workern (`services/studio-worker`, imagen kopierar `apps/studio/lib/` och `scene/`) laddar dessa moduler med sökväg; [`services/studio-worker/test/image.test.mjs`](../../services/studio-worker/test/image.test.mjs) kontrollerar att allt som laddas finns och kopieras:

| Mapp | Används av workern till |
| --- | --- |
| `lib/runway/` | Recepten (`recipes.mjs`), jobben plan → skicka → hämta → V3 (`jobs.mjs`, `submit.mjs`, `journal.mjs`, `space-local.mjs`, `space-web.mjs`, `budget.mjs`, `references.mjs`, `tools.mjs`, `web-media.mjs`) för bakgrund, stol och loopar |
| `lib/v3/` | V3-manifest och mätning (`manifest.mjs`, `measure.mjs`) för allt som skapas |
| `lib/coordinates/` | Validering av koordinatfilerna (`validate.mjs`, `table-geometry.mjs`, `room-contract.mjs`), lagret (`store.mjs`, `media.mjs`) |
| `lib/clipmap/` | Klippkartans fack (`slots.mjs`) och scenens tidslinje (`timeline.mjs`) |
| `scene/geometry.mjs`, `scene/events.mjs` | Dealerns placering mot bordet, händelsekatalogen |
| `lib/storage/`, `lib/env.mjs`, `lib/platform.mjs` | Lagret (lokalt `workspace/`, på webben privat Blob under `croupier/skapa/`), Runway-nyckeln, läget |

Runway-jobbens regler står i avsnitt 8.

**Exportläget** `/studio/scen?export=1&scene=<id>` ritar scenen i exportens mått med `window.__videoStudio.setTime(ms)` (`scene/ExportView.tsx`, `StudioScene.tsx` och lagren). Det är ingen sida för människor: `scripts/export-video.mjs` (`lib/export/render.mjs`, `server.mjs`, `plan.mjs`, `lobby.mjs`) spelar den ruta för ruta i headless Chromium och strömmar rutorna till ffmpeg (MP4 H.264, 24 fps, tal som ljudspår) och kan göra lobbymedia v47; snabblägets lokala steg entré/utgång och lobbymedia (`entreUtgang.mjs`, `lobbymedia.mjs`, `stills.mjs`) startar servern och använder det. Det läser koordinatfilerna i appens `coordinates/`, dit snabblägets steg 7 (`scen.mjs`, med `--worktree`) lägger dem, och media i `workspace/media/` som `scripts/import-media.mjs` (`npm run media:import`) kopierar dit från rötterna i den gitignorerade `studio.local.json` (mall: `studio.example.json`, även `tools.ffmpeg`/`tools.ffprobe`). På webben finns exportläget inte. I Git ligger inga koordinatfiler; proven har egna i `test/fixtures/studio-root/coordinates/`.

**Media.** JSON med koordinater kan ligga i en mapp, bytes aldrig i Git: repot är publikt, och bilder, klipp och foton av verkliga personer eller lokaler stannar i den gitignorerade `workspace/`. Varje koordinatfil pekar på sin fil med en sökväg relativ till `workspace/media/` och filens sha256. En post kan ange sin källa som `"source": "<rot>:<relativ sökväg>"`; `scripts/import-media.mjs` kopierar varje källa till `workspace/media/<path>`, kontrollerar sha256 och skriver `workspace/media/index.json` (sökväg → sha256, storlek, mått, källa). En post utan källa (till exempel ett Runway-resultat) ska redan ligga i `workspace/media/`.

**Exporten.** `npm run export:video -- --scene <id> [--view mobile] --start` spelar sekvensen bildruta för bildruta med fast klocka och kodar MP4 (H.264, yuv420p, 24 fps, tal som ljudspår på rätt tid) i `workspace/exports/<ÅÅÅÅ-MM-DD>/<scen>-<tid>.mp4`, med en JSON som listar exakt vilka koordinatfiler och media (sha256) som användes. `--lobby-media` gör samtidigt lobbymedia i produktens v47-format (`workspace/exports/lobbymedia/<dealer>/`: lobbybild 720² med alfa, lobbyloop 540²). Kompositionen står i avsnitt 7.

## 3. Lagret under `croupier/skapa/`

På webben (`VERCEL` satt) kräver varje sida och route Admin-sessionen (`proxy.ts`, `lib/request-guard.mjs`, `lib/auth/admin-session.mjs`: `bo_jwt` eller `lab_session`, rollen admin; 401 med en sida som länkar till inloggningen, 503 utan konfiguration). Routerna kräver dessutom `Origin` = `CROUPIER_PUBLIC_ORIGIN` och `sec-fetch-site: same-origin`. Lokalt (utan `VERCEL`) svarar servern bara på 127.0.0.1.

Lagret (`lib/storage/`) skriver bara under prefixet `croupier/skapa/` i det privata Blob-lagret: `media/<sha256>.<ext>` (oföränderliga), `media/index.json`, `coordinates/<typ>/<id>.json` (etag, `If-Match`), `runway/<datum>/<jobb>/…` och `runway/<datum>/usage.json`. Allt där är verktygsutkast, inte produktens register ([lagringsguiden](../../docs/storage/BLOB-NEON.md#utkasten-under-croupierskapa)); produktens sökvägskontrakt godtar inte prefixet. Sedan den manuella studion togs bort skriver inget på Vercel dit; den enda kvarvarande routen, `GET/HEAD /studio/api/media/<sökväg>`, läser (Range, ETag `"sha256-…"`, 304). Variablerna står i [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#studio).

## 4. Köra och prova

- `npm ci` i `apps/studio`; `npm run dev` startar på `127.0.0.1:64690` och `/` leder till `/studio`.
- Prov: `npm test` (`test/*.test.mjs`); typer: `npm run typecheck`. Proven som kräver ffmpeg, Chrome eller importerade media hoppar över med en orsak. `.githooks/pre-commit-full` kör samma prov i sviten `presentation`.
- Gränser: ingen skrivning till Neon, Admin, Vercel eller Render härifrån; inga spelregler, inga kort från motorn och inga pengar. Det enda som når Admin är snabbjobbets sista steg, som Studio-workern kör.
- Ingen visuell acceptans: en grön V3-kontroll (`lib/v3/`) betyder att filen följer formatet, inte att bilden är bra.

## 5. Klippkartans fack

Blackjackfacken (`eventId/situation`, `lib/clipmap/slots.mjs`), i klippkartans ordning. Klippen är 24 fps i dealerplanet 1080×1920 på grönt (`#00FF00`), stumma utom tal.

| Fack | Pose | Klippnamn |
| --- | --- | --- |
| `idle.ready/`, standard | VILA→VILA, bara andning | `<dealer>_idle` |
| `idle.ready/`, varianter | VILA→VILA, ett beteende | `<dealer>_vila_<beteende>_<nr>` (`role: variant`, `behaviour: true`) |
| `transition.shoe/to-shoe`, `/from-shoe` | VILA→REDO, REDO→VILA | `_vila_till_redo`, `_redo_till_vila` |
| `deal.player.left/box0-1`, `.centre/box2-4`, `.right/box5-6` | REDO→REDO, varianter `i`/`v`/`iv` | `_pos1` … `_pos7`, `_pos1-iv` |
| `deal.dealer/dealer-up` | REDO→REDO | `_posdealer` |
| `deal.dealer/dealer-hole` | REDO→VILA | `_hole`, `_hole-i` |
| `reveal.dealer/dealer-hole` | VILA→VILA | `_flip` |
| `speak.<replik>`, `speak.other/<replik>` | VILA→VILA, tal eller tyst gest | `_<replik>_<språk>_<nr>` |
| `transition.scene/enter`, `/exit` | helscen 1920×1080, opak | `<dealer>-enter[-<miljö>]` |

Suffix: `i` börjar i VILA, `v` slutar i VILA, `iv` gör båda; dolt kort slutar alltid i VILA. Filnamnet är bara ett förslag; facket i dealerfilen avgör. Standardvilan andas bara (Jakobs beslut 2026-11-05); ett klipp som rör händerna, blinkar eller reagerar är en variant (`role: "variant"`, `behaviour: true`), och tidslinjen varnar när det inte stämmer (`idleRoleWarnings`, samma ordregel som `clipIdleBehaviour` i `packages/presentation/contracts/clip-naming.mjs`).

## 6. Koordinatfilerna

Schemat som `lib/coordinates/validate.mjs` prövar och `types.d.mts` beskriver, och som snabblägets steg 7 skriver mot. Varje fil har `schemaVersion: 1`, `kind` och `id` och ligger i `coordinates/<typ>/<id>.json`; ett `id` med versionssuffix (`-v1`) byts när geometrin ändras. Media anges som `{path, sha256}` relativt `workspace/media/`.

| System | Enhet | Används för |
| --- | --- | --- |
| Scen | 1920×1080 (dator) eller 1080×1920 (mobil) px, eller 0–1 | Lagerplacering, V3 `binding.sceneCanvas` |
| Dealerplan | 1080×1920 px, 24 fps | Dealerns kropp, `positions`, `sourceFit` |
| Bakgrundsram | px i bakgrundsbilden (`frame`) | Ankare för klickytor och effekter; ritas med `backgroundRect` (cover) |
| Bordsgrafik | px i bordsbilden | Bordets ankare; placeras med `tableRect` |
| 3D-rum | meter | Kamera, möbler och klickbara objekt |

- `backgrounds/<id>.json`: `renderer` `"image"` (med `media`, `frame`, `anchors` som rektanglar `[x, y, bredd, höjd]` eller punkter i ramen, `camera`, `events`) eller `"three"` (`model`, en rumsmodell i meter); ankarna valideras mot rumskontraktet (`room-contract.mjs`). Valfritt `pan` har exakt spelets form, `experience.pan` i `packages/presentation/contracts/background-pan.mjs` (`enabled`, `rangeDesktop` 0–0,2, `rangeMobile` 0–0,8, `recenterMs` 0 eller 1000–30000, `zoom` 1–1,3, valfritt `depth` 0–1). Valfritt `loop` (`{path, sha256, width, height, fps, frames, durationMs, hasAudio: false}`) är bakgrundsloopen (avsnitt 7).
- `tables/<id>.json`: bordsdeskriptorn med samma fält som spelets `blackjackTables` (`packages/presentation/contracts/composition-settings.mjs`): `media` med mått, `pivot`, `contactFraction` (raden där dealerns midja möter bordskanten, andel av bordets höjd), `layouts.desktop|mobile` med `placement` (bredd och läge som andel av scenbredden) och `anchors` (normaliserade mot bordsgrafiken: `cardWidth`, `dealer`, `seats[]` med `card` och `bet`; dator 7 platser, mobil 3), `filmTemplate` och `calibration`. Geometrin räknas i `table-geometry.mjs`.
- `chairs/<id>.json`: `media`, `layouts.desktop|mobile` (`x`, `y` = mittpunkt nedtill i scenen, `width`), `transform` (V3:s matris `[a, b, c, d, e, f]`) och `calibrationId`.
- `dealers/<id>.json`: `plane` (1080×1920, 24 fps), `chroma`, `body` (`crownY`, `handY`, `waistY`, `cropHeight`), `card`, `positions` (som den filmade profilen i `packages/presentation/contracts/filmed-profiles/`), `reference` och `clips[]` med `slot`, `path`, `sha256`, `frames`, `sourceFit` (`dealer-source-fit.mjs`) och valfritt `role` (`standard`/`variant`) och `behaviour`. Ett fack med flera klipp spelar standardklippet.
- `scenes/<id>.json`: `background`, `table`, `chair`, `dealer` (id), `view`, `tableFront`, `events`, `sequence[]` (steg med `slot` och valfritt `clip`, `variant`, `behaviour`, `holdMs`), valfritt `idle: {variants: true}`, `export` (`width`, `height`, `fps`) och `dealerFit` (Admins `dealer {scale, x, y}` för just det bordet och den dealern). `lib/clipmap/timeline.mjs` väljer klipp per steg: `clip` före allt, sedan `variant`, sedan `behaviour: true` (fröet = stegets index), annars standardklippet som håller poskedjan; samma scen ger alltid samma tidslinje.

## 7. Kompositionen och bakgrundsloopen

Exportläget ritar bakifrån och fram (`scene/StudioScene.tsx`):

1. **Bakgrund**: foto i 2,5D med effekter, eller 3D-rummet. Med `pan` förstoras bakgrunden med zoomen och följer spelets geometri (`backgroundRect` med vy, `scene/pan.mjs`); bordsplanet följer panoreringens djup (`scenePanShift`). Fast tid och export ritar alltid mitten, så exporten blir densamma varje gång. Med `loop` ritas loopens video över stillbilden med samma cover-passning, alltid utan ljud: i fast tid seekas ruta `floor((t mod durationMs) · fps / 1000)` och ritas innan bildrutan räknas som klar (`scene/loop.mjs`, `BackgroundLoop.tsx`).
2. **Stol**: bakom dealern (spelets kompositör har ingen stol).
3. **Bord**: bordsgrafiken med alfa.
4. **Kort**: bara platsmarkeringar; ritas inte i exporten.
5. **Dealer**: grönnycklad med `sourceFit`, exakt bildruta per steg. Ordningen gäller `tableFront: false`, spelets standard (`packages/presentation/compositor/compositor.js`); med `tableFront: true` ritas dealern före bordet.
6. **Bordsremsa**: bordets kant ritas igen över dealerns midja (`body.waistY`), som miljöns `composition.dealerSplit` (v48).

Entré och utgång (`transition.scene/*`) är helscen, opaka över allt, och döljer lager 1–4, som i spelet.

## 8. Runway-jobben

Alla anrop går till `https://api.dev.runwayml.com` med `X-Runway-Version: 2024-11-06` och `Authorization: Bearer <RUNWAY_API_KEY>`. Nyckeln läses ur miljön, lokalt även ur appens eller huvudcheckoutens `.env.local` (`lib/env.mjs`; `envOnly` läser bara miljön), aldrig `RUNWAY_API_KEY_DESKTOP`, och skrivs aldrig till disk, lager, journal eller logg. I workern får stegprocessen nyckeln bara för ett betalt steg.

1. **Planera**: payloaden skrivs som `request.json` i journalen (lokalt `workspace/runway/<datum>/<jobb>/`, i webbläget `croupier/skapa/runway/<datum>/<jobb>/`) med endpoint, modell, body (referensbilder som filnamn och sha256) och uppskattade credits. Filen skrivs exklusivt och ändras aldrig; dess sha256 är godkännandet för just den payloaden.
2. **Skicka**: en gång. `submit.json` skapas exklusivt före anropet; vid timeout eller 5xx markeras jobbet *osäkert* och skickas aldrig om automatiskt (samma regel som `apps/admin/lib/runway-client.mjs`). Bara ett säkert avvisat (4xx) eller aldrig skickat jobb kan skickas igen.
3. **Hämta**: status med `GET /v1/tasks/<id>`; råfilen sparas först, passas och maskas vid behov och mäts av biblioteket självt (ffprobe lokalt, sharp och mediabunny i webbläget). `checkMediaStandardV3` jämför `manifest.v3.json` med exakt den mätningen.

| Recept (`lib/runway/recipes.mjs`) | Endpoint | Används för |
| --- | --- | --- |
| `background-image`, `table-image`, `chair-image` | `POST /v1/text_to_image` | Bakgrund 1920×1080; bord och stol maskas till alfa lokalt |
| `dealer-reference` | `POST /v1/text_to_image` | VILA-bild på grönt |
| `dealer-clip-v2v` | `POST /v1/video_to_video` (`aleph2`) | Dealerklipp som följer filmbankens rörelse |
| `dealer-clip-i2v` | `POST /v1/image_to_video` | Vila och reaktioner; träffar inte kortmål |
| `background-loop` | `POST /v1/image_to_video` | 4–5 s rörelse i en bakgrundszon, utan ljud |
| `speech` | `POST /v1/avatar_videos` | Talklipp |

Referensbilder under cirka 4,7 MB skickas som data-URI, större laddas upp med `POST /v1/uploads`. Priserna i credits (1 credit = 0,01 USD) följer `apps/admin/lib/dealers/dealer-forge-catalog.mjs`. Det dagliga taket (`lib/runway/budget.mjs`, `SKAPA_RUNWAY_DAILY_CREDITS`) gäller bara bibliotekets webbläge, som ingen driftsatt tjänst kör längre.
