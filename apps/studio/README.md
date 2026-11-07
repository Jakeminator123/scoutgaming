# Studio

**Studio** är skapandeytan: `apps/studio` är Vercel-tjänsten `studio` på `www.scoutgaming.tech/studio` (fast basePath `/studio`, `lib/base-path.mjs`; lokalt `http://127.0.0.1:64690/studio`). Ordlistans tre ord: Studio är skapandeytan, Admin är förvaltningen och jobbmotorn är workern ([TERMINOLOGI](../../docs/TERMINOLOGI.md#9-studio)). Sedan 7 november 2026 innehåller den två saker:

1. **Ny dealer** på `/studio/snabb` (kort adress `/snabb`): en inloggad administratör gör en dealer ur ett foto och/eller en beskrivning. Avsnitt 1.
2. **Biblioteket** som snabblägets steg i [Studio-workern](../../services/studio-worker/README.md) laddar ur den här mappen (Runway-recept och jobb, V3-manifest och mätning, koordinatvalidering, klippkartans fack och tidslinje, geometri, lagret) och **exportläget** som dess lokala steg öppnar i headless Chromium. Avsnitt 2.

Den manuella **videostudion** som också låg här (sidorna Scen, Katalog, Generera och Exportera video, koordinateditorer per dealer, bakgrund och scen, dealerkatalogen, exporten till MP4 i webbläsaren, koordinatfilerna i `coordinates/`, `Starta.cmd`) är borttagen: bordsstandarden (`packages/presentation/contracts/table-standard.mjs`, `scene-standard.mjs`) och snabbkedjan gör det arbetet, och bakgrund, bord och stol ändras i Admin under Material och Miljöer. Git bär historiken (PR #971 och följande).

**Namn och adress.** Till 7 november 2026 hette mappen `apps/video-studio`, paketet `scoutgaming-video-studio`, Vercel-tjänsten `skapa` och adressen `/skapa`. Omdirigeringarna i `next.config.mjs` är tillfälliga (307) och håller gamla länkar vid liv: `/skapa` och `/skapa/<rest>` leder till `/studio/<rest>`, den korta adressen `/snabb` leder till `/studio/snabb` (webbens `next.config.mjs`), och Admins kända gamla vägar under `/studio` (`RETIRED_ADMIN_PATHS`: `admin`, `partner`, `lobby`, `control`, `login`, `administration`, de gamla verktygens dokument, `assistant-widget.js` med flera; `/studio` var Admins tekniska basväg till samma dag) leder till `/admin-app/<väg>` med metod och body bevarade, så gamla bokmärken och en spelmotor som ännu inte deployats om fungerar. Allt annat under `/studio` är Studios, också nya sidor och Nexts metadatafiler (`robots`, `icon`, `opengraph-image`). Admins gamla API-adress `/studio/api/<rest>` (utom Studios `api/media`) når aldrig den här appen på Vercel: `vercel.json` skriver om den till Admin utan omdirigering, så en jobbmotor och skript som inte följer 307 fungerar också ([CLOUD-DELIVERY](../../docs/operations/CLOUD-DELIVERY.md#admins-adresser-admin-app-och-den-gamla-studio)). Tre namn behåller det gamla ordet eftersom de är lagrade data eller panelposter: Blob-prefixet `croupier/skapa/`, variabeln `SKAPA_RUNWAY_DAILY_CREDITS` och temaklassen `skapa` i `packages/ui`. Den valfria lokala variabeln `STUDIO_APP_ROOT` hette `VIDEO_STUDIO_ROOT`.

## 1. Ny dealer: /studio/snabb

En egen sida utan paneler ([`app/snabb/`](app/snabb/page.tsx)): **Vem är dealern?** → **Så här blir det** (kostnad, tid och det som saknas i drift) → förloppet → **Klar**. Fotot förminskas i webbläsaren till högst 2048 px JPEG utan EXIF ([`lib/snabb/photo.ts`](lib/snabb/photo.ts)). Sidan anropar Admins jobbväg `/admin-app/api/jobs/snabb` (`SNABB_URL`) på samma ursprung med Admin-sessionen ([`lib/snabb/client.mjs`](lib/snabb/client.mjs); adressen ligger utanför `/studio` och går därför inte via `studioUrl()`). Admin bygger och köar kedjan och jobbmotorn kör den ([workerns README](../../services/studio-worker/README.md#snabbjobbet-en-ny-dealer)); läget ligger i kön och adressen bär kedjans id (`?kedja=`), så sidan kan stängas och öppnas igen. Sista steget lägger in dealern i Admin med klippen i klippkartans fack, och **Klar** länkar till dealern och till Sätt dealern vid ett bord. Provkörningen kör hela kedjan utan kostnad och skapar inget i Admin. Bakgrund, bord och stol görs inte här.

Roten `/studio` är en kort startsida som leder till Ny dealer och Admin. Ingen sida i Studio anropar den gamla `/studio/api/…`; den är bara ett alias för äldre anropare.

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

Nycklar och regler för Runway: alla anrop går till `https://api.dev.runwayml.com` med `X-Runway-Version: 2024-11-06`; nyckeln läses ur miljön eller `.env.local` (`lib/env.mjs`), aldrig `RUNWAY_API_KEY_DESKTOP`, och skrivs aldrig till disk, lager, journal eller logg. Ett jobb planeras först (`request.json`, exklusivt, sha256 som godkännande) och skickas sedan en gång; vid timeout eller 5xx markeras det *osäkert* och skickas aldrig om automatiskt. Resultatet mäts (ffprobe lokalt, sharp och mediabunny i webbläget) och kontrolleras mot V3 med `checkMediaStandardV3`.

**Exportläget** `/studio/scen?export=1&scene=<id>` ritar scenen i exportens mått med `window.__videoStudio.setTime(ms)` (`scene/ExportView.tsx`, `StudioScene.tsx` och lagren). Det är ingen sida för människor: `scripts/export-video.mjs` (`lib/export/render.mjs`, `server.mjs`, `plan.mjs`, `lobby.mjs`) spelar den ruta för ruta i headless Chromium och strömmar rutorna till ffmpeg (MP4 H.264, 24 fps, tal som ljudspår) och kan göra lobbymedia v47; snabblägets lokala steg entré/utgång och lobbymedia (`entreUtgang.mjs`, `lobbymedia.mjs`, `stills.mjs`) startar servern och använder det. Det läser koordinatfilerna i appens `coordinates/`, dit snabblägets steg 7 (`scen.mjs`, med `--worktree`) lägger dem, och media i `workspace/media/` som `scripts/import-media.mjs` (`npm run media:import`) kopierar dit från rötterna i den gitignorerade `studio.local.json` (mall: `studio.example.json`, även `tools.ffmpeg`/`tools.ffprobe`). På webben finns exportläget inte. I Git ligger inga koordinatfiler; proven har egna i `test/fixtures/studio-root/coordinates/`.

Kompositionen i exportläget, bakifrån och fram: bakgrund (foto i 2,5D med valfri loop, eller 3D-rum), stol, bord, dealer (grönnycklad med `sourceFit`), bordsremsa över midjan; entré och utgång är helscen. Panoreringen följer spelets `experience.pan` (`packages/presentation/contracts/background-pan.mjs`); i fast tid och export ritas alltid mitten.

## 3. Lagret under `croupier/skapa/`

På webben (`VERCEL` satt) kräver varje sida och route Admin-sessionen (`proxy.ts`, `lib/request-guard.mjs`, `lib/auth/admin-session.mjs`: `bo_jwt` eller `lab_session`, rollen admin; 401 med en sida som länkar till inloggningen, 503 utan konfiguration). Routerna kräver dessutom `Origin` = `CROUPIER_PUBLIC_ORIGIN` och `sec-fetch-site: same-origin`. Lokalt (utan `VERCEL`) svarar servern bara på 127.0.0.1.

Lagret (`lib/storage/`) skriver bara under prefixet `croupier/skapa/` i det privata Blob-lagret: `media/<sha256>.<ext>` (oföränderliga), `media/index.json`, `coordinates/<typ>/<id>.json` (etag, `If-Match`), `runway/<datum>/<jobb>/…` och `runway/<datum>/usage.json`. Allt där är verktygsutkast, inte produktens register ([lagringsguiden](../../docs/storage/BLOB-NEON.md#utkasten-under-croupierskapa)); produktens sökvägskontrakt godtar inte prefixet. Sedan den manuella studion togs bort skriver inget på Vercel dit; den enda kvarvarande routen, `GET/HEAD /studio/api/media/<sökväg>`, läser (Range, ETag `"sha256-…"`, 304). Variablerna står i [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#studio).

## 4. Köra och prova

- `npm ci` i `apps/studio`; `npm run dev` startar på `127.0.0.1:64690` och `/` leder till `/studio`.
- Prov: `npm test` (`test/*.test.mjs`); typer: `npm run typecheck`. Proven som kräver ffmpeg, Chrome eller importerade media hoppar över med en orsak. `.githooks/pre-commit-full` kör samma prov i sviten `presentation`.
- Gränser: ingen skrivning till Neon, Admin, Vercel eller Render härifrån; inga spelregler, inga kort från motorn och inga pengar. Det enda som når Admin är snabbjobbets sista steg, som Studio-workern kör.
