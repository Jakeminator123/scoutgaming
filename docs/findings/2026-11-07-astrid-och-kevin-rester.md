# Granskning: Astrid- och Kevin-rester, klientvägar, tools/ (main 6a51636c5, 7 nov 2026)

Läsande kontroll av den utomstående granskningen (gjord på 206fa2d, 6 nov) mot dagens `main` 6a51636c5. Status: **klart / delvis / kvar**. Alla bevis är `fil:rad` på 6a51636c5 eller commits. Inga filer i repot ändrade.

## 1. tools/ blandar driftkod, Atlas och CI-verktyg

| Påstående | Status | Bevis | Kvar |
|---|---|---|---|
| Render-imagen kopierar `tools/media-layout.mjs` och `tools/core-boundary.mjs` | **kvar (stämmer)** | `ops/cloud/Dockerfile.game:17` | Två driftmoduler ligger i `tools/` |
| Spelserverns kod importerar `tools/media-layout.mjs` | **kvar (stämmer)** | `services/game/storage/studio-media-runtime.mjs:4`, `services/game/storage/media-blob-index.mjs:2`. Samma import i Admin (Vercel): `apps/admin/lib/studio-media-runtime.mjs:4`, `apps/admin/lib/media-blob-index.mjs:2`, och i `ops/neon-studio/runtime-media-import.mjs:10` | `tools/media-layout.mjs` (24 rader) är ett tunt omslag kring `packages/studio-registry/server/media-layout.mjs` plus `repositoryRoot`/`readMediaLayout` |
| `core-boundary.mjs` är driftkod | **kvar (stämmer)** | `ops/cloud/start.mjs:10` (coreSha vid start), `ops/cloud/gateway.mjs:69` | — |
| Annan driftkod i tools/ | **kvar (nytt fynd)** | `tools/build-moving-speech-bank.py` är fäst som källa för GPU-prep-imagen: `services/moving-gpu-prep/sources.lock.json:11`, `services/moving-gpu-prep/Dockerfile:17`. `tools/check-migration-readiness.mjs` importeras av `ops/neon-studio/runtime-media-import-run.mjs:14`. `tools/lobby-media-auto.mjs` är ett driftskript för Admin (`apps/admin/lib/dealers/dealer-lobby-media-api.mjs:9`) | — |
| Atlas ligger i tools/ | **kvar (stämmer)** | `tools/atlas.py` (lokal start; bara omnämnd i `tools/check-all.mjs:203`), `tools/system-map.py` och `tools/system-map/` körs i CI: `.github/workflows/croupier.yml:135`, `.github/workflows/kretslopp.yml:58` | — |

**tools/-filer som läses av Dockerfiler, render.yaml, vercel.json, workflows och hookar** (rader med uttryckliga `tools/…`-sökvägar):

- Dockerfiler: `media-layout.mjs` och `core-boundary.mjs` (`ops/cloud/Dockerfile.game:17`). GPU-prep fäster `build-moving-speech-bank.py` genom `sources.lock.json`.
- render.yaml: `render-services.json` (`services/studio-worker/render.yaml:2`, som referens i en kommentar).
- vercel.json (rot och `apps/web`): inga.
- Workflows:
  - `croupier.yml`: `ci-changes`, `documentation-paths`, `precommit-checks`, `check-push-target`, `check-repo-limits`, `regression-group`, `repo-limits-allowlist.json`, `check-environment-variables`, `check-documentation`, `system-map.py`, `check-admin-build`, `check-orphan-tests` (+ `orphan-tests-exceptions.json`), `studio-isolated-qa`, `run-shared-table-qa`, `run-room-game-config-qa`, `run-engine-qa`, `check-migration-readiness`, `merge-pr`.
  - `environments.yml`: `check-environments`, `environments.json`, `check-migration-readiness`.
  - `kretslopp.yml`: `check-all`, `kretslopp-policy.json`, `system-map.py`.
  - `foreign-branch-guard.yml`: `foreign-branch-guard`.
  - `.github/actions/setup-ffmpeg`: `ci-install-ffmpeg.sh`.
- Hookar:
  - `post-checkout`: `main-checkout`.
  - `pre-commit`: `precommit-checks`.
  - `pre-push`: `check-push-target`, `check-repo-limits`, `precommit-checks`.
  - `pre-commit-full`: `regression-group`, `check-documentation`, `system-map.py`, `check-no-sqlite`, `check-repo-limits`, `kretslopp-policy.json`, `main-checkout`, `precommit-checks`, `check-environment-variables`, `build-runtime-media-catalog`, `rng-sample`, `core-boundary`, `run-engine-qa`.

**Lokala verktyg utan maskinkonsument** (bara människa och egna prov):

- Atlas och drift: `atlas.py`, `backup-render-state`, `blob-mirror`, `clean-worktrees`, `db-snapshot`, `gitguardian-read` och `security-status` (även via `merge-pr`), `push-github-work`, `render-deploy`, `republish-rooms`, `retention-archive` (+ `retention-policy.json`), `seed-studio-registry`, `worktree-deps`.
- Kontroller och QA: `check-provider-profile`, `check-test-credentials`, `qa-process-guard`, `run-f11-preview`, `f11-preview-ports` (`shared-room-f11-observer` används av `run-shared-table-qa`).
- Förberedelseskript och övrigt: `prepare-api-key-operator`, `prepare-ledger-backfill`, `prepare-lissabon-retirement`, `prepare-player-operator`, `prepare-shared-schema` (de nämns i SQL-kommentarer i `ops/neon-game/0xx-*.sql`), `prepare-moving-speech-sources` (rörligt tal är avstängt), `portable-workflows`.

Ingen av dem är död enligt AGENTS-regeln; de har en mänsklig läsare. `prepare-lissabon-retirement`, `prepare-ledger-backfill` och `prepare-moving-speech-sources` är kandidater för en egen förbrukningskontroll.

## 2. test/ och Render-imagen

| Påstående | Status | Bevis |
|---|---|---|
| `test/blackjack/blackjack-core.mjs` provar insatser och utbetalningar, avräkning en gång, dolda kort, skobyte och manipulerade skobevis | **stämmer** | Rad 88 "exactly one settlement", 169 funding, 225 "hidden hole card … never reach the public view", 246 "shoe transition", 278 "tampered nonce, draw, remaining shoe or action log fail verification", 344 split/double/insurance "settle once" |
| `test/` är utesluten ur Renders image | **stämmer** | `.dockerignore` (avsnittet "Not runtime inputs": `media`, `docs`, `test`, `apps`, `ops/cloud/test`). Dockerfilen kopierar bara uttryckliga sökvägar (`ops/cloud/Dockerfile.game:16-21`). `services/game/` har inga provfiler, så `COPY services/game/` tar inte med några prov |

## 3. Astrid-kopplingar

| Del | Status | Bevis i dag | Konsumenter | Om de tas bort |
|---|---|---|---|---|
| (a) `generated-speech-stream.mjs` hoppar över förberedelsen för Astrid | **kvar** | `services/game/speech/generated/generated-speech-stream.mjs:304` (`input.dealerId !== 'astrid'` släpper igenom utan dealerRuntime), `:317` (`runtime = dealerId==='astrid' ? null : dealerRuntime.prepare`), `:78` och `:161` (standardröst = `ASTRID_VOICE_PROFILE`). Grenen ger en v1-deskriptor som spelaren bara godtar för Astrid: `packages/presentation/runtime/generated-speech-player.mjs:38` | Route: chattens `streamService.prepare({dealerId: status.dealerId})` i `services/game/speech/generated/generated-speech-chat.mjs:43`. Prov: `test/speech/generated/generated-speech-stream.mjs:50,101`, `speech-journal-runtime.mjs:16`, `generated-speech-stream-player.mjs:13-17,265-324,369` | Proven använder `dealerId:'astrid'` utan dealerRuntime och måste få en stubbad `dealerRuntime` och v2-deskriptorer. Inget produktflöde behöver v1. **Risk:** v6-agenten (`jakob/claude-v6-astrid-1107`) skapar en ny dealer "Astrid". Får den id `astrid` tar grenen över talet, med fel röst och avatar `astrid_spel2x` |
| (b) `media-families.mjs` | **klart** | Raderad i 9af7a332a, i main genom Samling 2 (85e215c91). `git grep media-families` träffar inget i koden | — | — |
| (c) `scene-join.mjs` | **klart** | `services/game/public/scene-join.mjs` och provet raderade i 2800c7749 (Samling 4). Kvar finns bara aliaset `content/staging/2026-09-13/scene-joins` i `media/layout.json:28` | — | Aliaset kan prövas för radering |
| (d) `test/fixtures/presentation-bank.mjs` | **klart** | Raderad i 9af7a332a | — | — |
| (e) `BASE_DEALER_IDS` och seedprojektets dealer | **kvar** | `packages/presentation/contracts/dealer-identity.mjs:3` `['vera','astrid','amira','mei']`. `astrid` saknas i `retired` (`:6`), så `isActiveDealerId('astrid')` är sant. Används i `game-lanes.mjs:17`, `presentation-layers.mjs:114,171` (gamla paket får utelämna basdealerns post), `saved-game-policy.mjs:40,45`, `apps/admin/lib/presentation-runtime-readiness.mjs:19`, `apps/admin/lib/operator-package-api.mjs:391`, `packages/studio-registry/server/local-video-readers.mjs:11`. Dessutom hårdkodade listor i `presentation-layers.mjs:18` och `lab-speech-bridge.mjs:43` `['astrid','vera','amira','mei']`. Seed: `packages/presentation/contracts/policies/project.seed.json:5-9` (dealer astrid, 18 rader `dealerId:"astrid"`) | Seedens dealer är i produktionen bara mall: `createEmptyProject` (`studio-model.mjs:385-387`) tömmer dealers och lines, och `standardLineFor` (`:303-310`) tar raden per `eventId`. `createSeedProject` (`studio-model.mjs:389`) har **bara provkonsumenter** (cirka 100 provfiler) | Att ta bort `astrid` ur seed och `BASE_DEALER_IDS` rör cirka 183 provfiler som använder `'astrid'` som fixturdealer. Gamla v1/v2-paket som utelämnat basdealern skulle nekas, så produktionsdata måste kontrolleras först |
| (f) Talströmmens Astrid-gren ("kvar för senare") | **kvar** | Samma som (a). Hör ihop med `speech-package.mjs:77-90` (genererat lipsync-paket kräver `dealerId==='astrid'`, `avatarId 'astrid_spel2x'` och URL:er `/api/generated-speech/...`), som servern besvarar med **410**: `services/game/server.mjs:722`. Den grenen är alltså död. Samma gäller `LEGACY_ASTRID_VOICE_PROFILE` och protokollnamnet `astrid-v2` (`relay.mjs:20`, `auth.mjs:21`, `node-server.mjs:56`, `socket-core.mjs:44`, `speech-stream-client.mjs:49`) | `dealer-voice-catalog.mjs:8,12` använder röstprofilen som valbar röst "Astrid · Victoria". Det är ett beteende, inte en rest | Röstvalet bör döpas om, inte raderas. Protokollnamnet `astrid-v2` är ett trådformat; ett namnbyte kräver samtidig klient- och motorleverans |

**Nytt fynd (Astrid):**
- `PerformancePlayer.play()` kräver `take.dealer==='astrid'` (`packages/presentation/contracts/performance-contact.mjs:20`, anrop i `services/game/public/performance-player.mjs:127-128`). Ingen produktkod anropar `.play(` på PerformancePlayer: klienterna använder bara `playLocalClip`, `prepareIdleClip` och `cancel` (`local-presentation.mjs:294,605`, `app.mjs:158`).
- Kontaktvägen (`play`, `held`, `resize` och `release` i performance-player samt `selectContactTake`, `validateContinuation`, `selectSequenceTake`, `selectPlayerDelivery`, `validateSharedExtraction` och `contactCueClock` i performance-contact) ser död ut. Den låses bara av `test/presentation/runtime/performance-contact.mjs` och `test/presentation/layout/dealer-reach.mjs`.
- Obs: `contactFrame` delar namn med ett fält i filmprofilerna, så kontrollera varje export för sig.

## 4. Två klientvägar i services/game/public

| Påstående | Status | Bevis |
|---|---|---|
| `app.mjs` (nativebordet och Provspel) och `shared-room-app.mjs` (delade bord) är två klientvägar | **stämmer** | `services/game/public/index.html:147` laddar `app.mjs`. `services/game/shared-room/shared-room-entry.mjs:13-18` byter till `/shared-room-app.mjs` när `sharedRoomsEnabled` och `selection.roomId` finns (`services/game/server.mjs:78,1021-1026`). Storlekar: `app.mjs` 1510 rader, `shared-room-app.mjs` 242 |
| Delade moduler `performance-player.mjs`, `local-presentation.mjs` och `local-card-overlay.mjs` | **stämmer** | `app.mjs:199-201` och `shared-room-presentation.mjs:376` laddar samma tre. Namnet `local-presentation.mjs` är kvar (missvisande) |
| Vad `app.mjs` används till efter att Provspel-vyn försvann | **delvis** | (1) Spelstart utan `table` (`roomId` sätts bara för rum i `packages/presentation/server/game-entry-selector.mjs`), när delade bord är avstängt, och vid lokal utveckling. Alla produktlänkar bär `table` (`apps/admin/client/lobby/lib/catalog.mjs:136`, `apps/admin/lib/partner-data.mjs:240`, `packages/player-catalog/room-selection.mjs:22`), så den vanliga spelaren hamnar i `shared-room-app.mjs`. (2) Provspelssessioner: `services/game/studio/studio-preview.mjs` serverar `index.html` (`server.mjs:537-545`, route `:591-599`) |
| Provspelskedjans konsumenter | **kvar men utan startare** | Det enda som skapar en session (`POST /api/studio-preview`) är `apps/admin/lib/studio-preview-client.mjs:26`. Den importeras bara av provet `apps/admin/test/composition/preview/preview-page.test.mjs:10`. Vyn (`saved-scene-preview.tsx`, `scene-preview.tsx`) raderades i 5545c0467 (Admin steg 3), som själv skrev "vyn försvann … och har ingen ny plats än". Kedjan i övrigt: `services/game/public/studio-preview-client.mjs` (används av `app.mjs:11,77-84`, `dealer-version-switcher.mjs:1,18`, `player-entry-controls.mjs:1`, `player-chat-controller.mjs:2`), `services/game/studio/studio-preview.mjs`, `services/game/games/blackjack/native/preview-table.mjs` (i `core-boundary.json:28`, alltså en del av coreSha), `packages/navigation/server/platform-routing.mjs:55-56,70`, `packages/presentation/runtime/presentation-composition.mjs:49`. Prov: `test/presentation/preview/{studio-preview,studio-preview-client,preview-table}.mjs` och `.githooks/pre-commit-full:109` |

**Ersatt och raderbart:** Provspelskedjan ovan, om Jakob inte vill ha tillbaka Provspel. Dokumenten säger fortfarande "levande" (`services/game/README.md:26`, `apps/admin/docs/README.md:412-414`, `services/game/public/README.md:3`), så de måste rättas i samma PR.

**Behövs:** `app.mjs` för solostart utan bord och för native-/partner-API-vägen. Nativeadaptern behövs också av sparade rundor (`services/game/README.md:26`). En gemensam klientväg kräver att solostarten antingen pensioneras (allt via rum) eller flyttas in i `shared-room-app.mjs`. Det är ett produktbeslut, inte en städning.

## 5. Kevin

| Påstående | Status | Bevis | Kvar |
|---|---|---|---|
| Ingen `kevin/`-mapp i main | **klart** | `git ls-files` har ingen `kevin/` | Kevins källor finns kvar som frysta data: `apps/admin/lib/dealers/dealer-import-kevin-source.json` och `…-paow.json` (levande via `apps/admin/app/api/dealers/import-proposal/route.ts`) |
| Importerade profiler Dragan, PAOW och Astrid 2 | **stämmer** | `packages/presentation/contracts/filmed-profiles/kevin-{dragan-f15b2af1,paow-c7138759,astrid2-99d6447b}.mjs`, `registry.mjs:7` `BANK_PROFILES` | — |
| `filmedProfileOrPaow` ersatt av `filmedProfileOrStandard` | **klart (namnet)** | Borttagen i 2800c7749. `git grep filmedProfileOrPaow` ger 0 träffar. Ny funktion `registry.mjs:39-42` | — |
| PAOW-reserv kvar? | **kvar (dolt beroende)** | `filmedProfileOrStandard` returnerar **PAOW-banken**, inte Standard 2, för varje dealer utan kodprofil: `registry.mjs:29` `INHERITED_FILM_BANK_ID = INHERITED_BANK.id` (PAOW), `:37-38` `inherited:'paow'`, `:41`. Bara `dragan` är koddealer (`:11-12`). Värdet är fryst eftersom publicerade rum digererar profilen (`native-room-game-material.mjs:59`, `filmed-profile.mjs:19-21`). Andra konsumenter: `native-room-filmed-planning.mjs:18`, `studio-profile.mjs:133`, `apps/admin/lib/filmed-table-template.mjs:48,116`, `filmed-chair-template.mjs:36`, `ai-image-contract.mjs:133`, `apps/admin/components/admin/lib/ai-background.mjs:87`, `snabb-api.mjs:159`, `services/studio-worker/pipelines/snabblage/lib/bord.mjs:15`, `dealer_factory/profile.py:13`. Dessutom tar `table-standard.mjs:13,50` skons läge ur PAOW-profilen | Det är ett dolt beroende: en dealer som saknar sparad `filmedProfile` får PAOW:s landningar tyst, och AI-bord och AI-stol fungerar bara för dealers utan egen profil (`ai-background.mjs:83-87`). PAOW-filen kan inte raderas så länge publicerade rum ärver den |
| Astrid 2-profilen hade etiketten Märta och `filmOf:'marta'` | **klart** | Profilens nycklar är `version,id,game,source,plane,card,positions,tracks,takes,timingEvidence`; ingen label eller filmOf, ingen "marta" (kontrollerat med node). Märta togs bort i 3e209e14c och banken kom tillbaka som Standard 2 i 67b389d5b. Etiketten är "Standard 2" i `registry.mjs:73-74` | Ingen kod beror på dealern marta. Bara `apps/admin/components/admin/lib/dealers/dealer-directory.test.mjs` nämner henne |
| Inaktuella kommentarer som kallar paow koddealer | **kvar (ord)** | `services/game/presentation/filmed-deal-selection.mjs:10`, `services/game/public/dealer-filmed-profiles.mjs:9`, `packages/presentation/server/frozen-dealer-presentation.mjs:138`, `packages/presentation/contracts/engine-signals.json:145` | Rätta orden |

## 6. Spelstart

**Klart: en kedja.**
1. `apps/web/app/game/route.ts` anropar `platformUiDocument` (`apps/web/lib/server-ui.mjs:52`).
2. Den kontrollerar sessionen mot motorn (`:73-79`) och skickar en spelare utan bolag till lobbyn (`:84`).
3. `proxyOperatorGame` hämtar `${backendOrigin}/blackjack?…` från Render (`:29`).
4. Motorn väljer klient i `services/game/server.mjs:1017-1026`.

Länkarna byggs bara av `gameStartPath` (`packages/navigation/game-entry.mjs:61`). Gamla adresser vidarebefordras permanent (`legacyGameStartRedirect`).

## 7. Granskningens råd, och vad som är gjort

| Råd | Status |
|---|---|
| Ta bort Astrid som teknisk bas | **delvis.** Kamera, transkribering och basdealer (#1006), presentationsbank och mediefamiljer (9af7a332a) och scen-join (2800c7749) är borta. Kvar: talgrenen (3a/f), `BASE_DEALER_IDS`/seed/hårdkodade listor (3e) och kontaktvägen i PerformancePlayer (nytt fynd) |
| Avveckla förbrukade lokala kedjor | **delvis.** Provspelskedjan saknar startare men står kvar (4). Generated-lipsync-paket mot 410-route (3f) |
| Filmprofilerna som vanliga data | **delvis.** Banker och registret är data plus `studio-profile` (sparad kopia per dealer). Men reserven är hårdkodad PAOW (`registry.mjs:37-42`), och `dragan` är koddealer |
| Generella gameflow-funktioner | **delvis.** Förladdning och kortlandning är generella (`local-presentation.mjs`, `playLocalClip`), men lab-bryggan (`lab-speech-bridge.mjs:43`) och lagervalideringen (`presentation-layers.mjs:18`) har fasta dealerlistor |
| En gemensam klientväg | **kvar.** Två entréer (4) |
| Radera rester med referenser | **delvis.** Atlas är strikt i CI. Dokument som fortfarande kallar Provspel levande: `services/game/README.md:26`, `apps/admin/docs/README.md:412-414`, `services/game/public/README.md:3`. Miljöflaggorna för Astrid är borta (`docs/operations/ENVIRONMENT-VARIABLES.md:153` noterar det) |

## Uppdrag i prioritetsordning (ett per PR)

**Rester som inget använder (radera):**

1. **Talströmmens Astrid-gren och död lipsync-validering (radera; brådskar före v6-dealern "Astrid").**
   - Rör: `generated-speech-stream.mjs:78,161,304,317` (kräv dealerRuntime, bara v2), `generated-speech-player.mjs:38` (ta bort v1), `speech-package.mjs:1,74-90` (generated-lipsync-grenen mot 410-routen), `astrid-voice-profile.mjs` (`LEGACY_…` bort; döp `ASTRID_VOICE_PROFILE` till en neutral standardröst och behåll röstvalet i `dealer-voice-catalog.mjs:8,12`), `public-modules.mjs:8`.
   - Prov: `test/speech/generated/generated-speech-stream.mjs`, `speech-journal-runtime.mjs` (stubbad dealerRuntime, nytt dealer-id), `generated-speech-stream-player.mjs` (v1-fallen bort), `test/speech/playback/speech-package-contract.mjs`.
   - Risk: motordeploy krävs. Öppna PR #1164 rör `generated-speech-chat.mjs` (konfliktrisk; ta den efter #1164). Protokollnamnet `astrid-v2` lämnas, eftersom det är trådformat.
2. **Provspelskedjan (radera, efter Jakobs ja att Provspel inte ska tillbaka).**
   - Rör: `apps/admin/lib/studio-preview-client.{mjs,d.mts}`, `services/game/studio/studio-preview.mjs`, `services/game/games/blackjack/native/preview-table.mjs` (+ `core-boundary.json:28`), `services/game/server.mjs:537-545,591-599,1208`, `services/game/public/studio-preview-client.mjs` och preview-grenarna i `app.mjs:11,77-84`, `dealer-version-switcher.mjs`, `player-entry-controls.mjs`, `player-chat-controller.mjs`, `platform-routing.mjs:55-56,70`, `presentation-composition.mjs:49`, `presentation-api.mjs:180`, `.githooks/pre-commit-full:109`, dokumenten ovan.
   - Prov: `test/presentation/preview/*` och `apps/admin/test/composition/preview/preview-page.test.mjs`. Ändra de prov som importerar `createStudioPreviewClient`, till exempel `test/speech/generated/generated-speech-stream-player.mjs:8`.
   - Risk: coreSha ändras (motordeploy).
3. **Kontaktvägen i PerformancePlayer (radera efter en konsumentkontroll per export).**
   - Rör: `performance-player.mjs:14-15,95,127-250` (`play`/`held`/`resize`/`release`; behåll `playLocalClip`/`prepare*`/`cancel`), `performance-contact.mjs` (exporterna utan produktkonsument; `take.dealer==='astrid'` `:20`), `dealer-reach.mjs` om den bara används där.
   - Prov: `test/presentation/runtime/performance-contact.mjs`, `test/presentation/layout/dealer-reach.mjs`, delar av `test/presentation/runtime/performance-player-source.mjs`.
   - Risk: medel. `contactFrame` är ett vanligt fältnamn i profilerna, så rör det inte. `local-film-player.mjs` behövs fortfarande av `playLocalClip`.

**Beteenden andra dealers behöver (generalisera):**

4. **Dealeroberoende listor: `BASE_DEALER_IDS`, seed och hårdkodade dealerlistor.**
   - Steg 1 (litet): `lab-speech-bridge.mjs:43` → `isDealerId` (Lab-chatten nekar i dag nya dealers som Maud), `presentation-layers.mjs:18`. Lägg `astrid` i `retired` (`dealer-identity.mjs:6`) eller spärra id:t för nya dealers, så att v6-dealern inte kan ta `astrid`.
   - Steg 2 (stort, separat PR): byt seedens fixturdealer (`project.seed.json:5-9` och lines) till en neutral mall och flytta `createSeedProject` till test/fixtures. Prov: cirka 183 provfiler med `'astrid'`. Gör det mekaniskt med ett skript.
   - Risk: `BASE_DEALER_IDS` skyddar gamla paket och rum (`presentation-layers.mjs:114,171`, `saved-game-policy.mjs:40-45`). Läs produktionens paket och rum (Neon, läsande) innan listan krymper.
5. **Standardreserven: PAOW blir uttrycklig data.**
   - Rör: `registry.mjs:29-42`. Behåll frysta `inherited:'paow'` för publicerade rum, men låt nya dealers aldrig landa i reserven tyst: `snabb-import` ska alltid spara `filmedProfile`, och Admin ska visa "ärver Standard (PAOW)". Skon i `table-standard.mjs:50` tas ur `STANDARD_FILM_BANK_ID`:s detaljer i stället för PAOW-filen.
   - AI-bord/stol (`ai-image-contract.mjs:133`, `ai-background.mjs:87`) ska läsa dealerns sparade studioprofil.
   - Rätta kommentarerna i `filmed-deal-selection.mjs:10`, `dealer-filmed-profiles.mjs:9`, `frozen-dealer-presentation.mjs:138` och `engine-signals.json:145`.
   - Prov: `test/presentation/filmed/standard-bank-filmed-profile.mjs`, `apps/admin/test/dealers/dealer-filmed-profile.test.mjs`.
   - Risk: profileSha256 i publicerade rum. Ändra inget fryst värde.
6. **Driftkod ur tools/ (flytt).**
   - Flytta `repositoryRoot`/`readMediaLayout` in i `packages/studio-registry/server/media-layout.mjs` och `coreSha` till `ops/cloud/` eller `services/game/games/`. Uppdatera importerna (`services/game/storage/*`, `apps/admin/lib/*`, `ops/cloud/start.mjs:10`, `ops/neon-studio/runtime-media-import.mjs:10`), `Dockerfile.game:17`, `ops/cloud/test/game-image.test.mjs`, `.githooks/pre-commit-full:148` och Atlasankare.
   - Risk: låg i kod, men både motor- och Vercel-bygget påverkas; följ `apps/admin/test/media/registry/media-layout-bundle.test.mjs`.

Ett senare uppdrag, efter produktbeslut: en gemensam klientväg. Det kräver beslut om solostart utan bord (pensionera eller flytta in i `shared-room-app.mjs`) och därefter att `local-presentation.mjs` döps om.
