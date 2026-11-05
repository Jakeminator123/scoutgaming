# Render v3: byggkontext och verifiering

Spelmotorn `croupier-v3` byggs från reporoten med `ops/cloud/Dockerfile.game`:

```sh
docker build -f ops/cloud/Dockerfile.game .
```

Imagen kör `services/game/server.mjs` bakom gatewayn i `ops/cloud`. Admin, lobby och spelskal byggs på Vercel. Se [RENDER-V3](RENDER-V3.md) för tjänst och deploy och [återställningsguiden](../../docs/operations/ENVIRONMENT-RESTORATION.md#återställ-den-samlade-produkten) för kodåtergång.

| Kopieras till imagen | Roll |
| --- | --- |
| `services/game/` | Spelmotorn: konton, saldo, kort, sko och spelregler, samt talets transport i `services/game/speech/` (relä, biljett-auth, providerkällor); bygger eller startar ingen GPU-worker |
| `packages/` | Delade kontrakt, register-, medie- och publiceringstjänster |
| `ops/cloud/`, `ops/neon-game/`, `ops/neon-studio/` | Start, gateway och schemakontrakt; bygget applicerar inga migreringar |
| Uttryckliga `tools/`-moduler | Medielayoutadaptern `tools/media-layout.mjs` och kärngränsen `tools/core-boundary.mjs` (coreSha i `/__cloud/version`) enligt Dockerfilen |

`apps/`, `media/`, övriga mappar under `services/` (bland dem GPU-workrarna) och lokal bootstrapdata ingår inte; imagen installerar ett enda paket (`services/game`, där `ws` är låst). `ops/cloud/test/game-image.test.mjs` kontrollerar spelserverns importer mot COPY-listan, att varje paket, också de som laddas med `createRequire`, är ett låst beroende i manifestet som Dockerfilen installerar, och att inget löses ur någon annan tjänst än `services/game`. Manifest och låsfil kopieras före koden, så en ren källändring återanvänder beroendelagret. Produktionsberoenden installeras med `--omit=dev`; PGlite stannar utanför imagen.

Workflowet `Render v3 container check` bygger imagen två gånger med en tillfällig källändring, kräver cacheträff för den låsta installationen och kör nätverkslösa kontroller av beroenden, frånvaro av Studio och lokala medieregister samt startkonfigurationen i produktionsformen: signerad Vercel-ingress, Neon, Blob och ingen disk. Fixturvärdena ansluter inte till Neon, Blob eller någon app, och ingen image publiceras.

Det finns bara en Dockerfile för spelmotorn och en spelprocess. Den kombinerade Studio- och spelstarten är borttagen. Studio-sessioner kontrolleras av spelserverns identitetstjänst genom signerad Vercel-ingress.

Neon är registret: scoped `runtime_media_catalogs` innehåller layout, Blob-index och presentationsmetadata, och `speech_reply_records` talreplikerna. Mediebytes hämtas från privat Blob. En saknad eller felaktig katalog ersätts aldrig av filer ur imagen.

`.dockerignore` filtrerar bort Git, privata `arkiv/`, hemligheter, appdata och mediers source, staging och review. Filtreringen raderar inga lokala filer. OpenClaw och GPU-workern har egna Dockerfiler.

Ett lyckat containerbygge bevisar bara bygg- och startkontraktet. Vid leverans kontrolleras driftsatt SHA, health och det ändrade beteendet enligt [driftkartan](../../docs/operations/CLOUD-DELIVERY.md#kontrollera-en-deploy).
