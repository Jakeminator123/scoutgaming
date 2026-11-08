# `apps/admin`: utvecklarreferens

Användarsteg står i [användarguiden](docs/README.md) och orden i
[TERMINOLOGI](../../docs/TERMINOLOGI.md). Läget står i
[överlämningen](../../docs/NEXT-AGENT.md).

## Vad tjänsten gör

- Next.js-tjänsten `admin` i Vercel-projektet `scoutgaming`. Den serverar
  Admin (`/admin`), Partnerportalen (`/partner`), lobbyn (`/lobby`) och deras
  API:er. `/admin-app` är tjänstens tekniska basePath och API:ernas adress
  (`/admin-app/api/…`); `vercel.json` skriver om de publika sidorna till
  `/admin-app` innan Next ser dem. Den gamla basvägen `/studio/…` är sedan
  7 november 2026 Studio (`apps/studio`), som leder Admins gamla sidor under
  den vidare till `/admin-app`; Admins gamla API-adress `/studio/api/…` (utom
  Studios `/studio/api/media/…`) skriver `vercel.json` fortfarande om till
  Admin, utan omdirigering, se [CLOUD-DELIVERY](../../docs/operations/CLOUD-DELIVERY.md#admins-adresser-admin-app-och-den-gamla-studio).
- [`client/`](client/README.md) är lobbyklienten med eget
  React-/TypeScript-bygge till `design-preview-build/`. Den hör till Admins
  npm-paket: ett `package.json`, en låsfil och ett `node_modules` i `apps/admin`.
  Admin byggs bara av Next. Verktygen som flyttades oförändrade från gamla Admin
  (klippkartans kedja, placeringsverktyget, dialogerna) ligger i
  `components/admin/tools/`, kitet i `components/admin/kit/`, deras
  webbläsarmoduler i `components/admin/lib/` och verktygsytans stilmall i
  `components/admin/tool-css/`.
- Spelmotorn är `services/game` på Render `croupier-v3`. Neon är
  produktregistret och privat Blob lagrar mediebytes. Checkouten har inget
  lokalt produktregister och ingen diskreserv.
- `/control`, `/lab` och `/labb` svarar bara med redirect till motsvarande
  `/admin`-sida (`packages/navigation/control-flow.mjs`,
  `admin-workspace-routes.mjs`, `proxy.ts` och
  `lib/legacy-studio-document.mjs`); `/bo` är borta. Bygg inga nya flöden där.

## Funktionsmappar

Alla beteendeprov under `test/` är grupperade efter funktion; se
[testguiden](test/README.md) för Admin, åtkomst, media, komposition, bolag,
presentation och övriga grupper. Roten innehåller bara guiden; delade
hjälpare ligger i `test/fixtures/`.

Dealerns import, fabrik, filmprofil, röst, mediebibliotek och livscykel finns
i [`lib/dealers/`](lib/dealers/). Frysta importmanifest hör till samma modulgrupp;
deras identiteter och innehåll ändras inte av mappindelningen.
Motsvarande beteendeprov, inklusive dealergruppernas ägarskap och revisioner,
finns i [`test/dealers/`](test/dealers/). Delade register- och presentationskontrakt
ligger fortsatt i `packages/`.

Spelbordets val, skapande, spelinställningar, insatsprofiler och publicering finns
i [`lib/rooms/`](lib/rooms/), med klienternas typdeklarationer bredvid modulerna.
[`test/rooms/`](test/rooms/) provar samma flöden samt spelbordets livscykel, behörighet,
revisioner och rollback. Bolagets paket, gemensam livscykel och runtimekoppling
ligger kvar i de delade adaptrarna; publika API-adresser är oförändrade.

Partnerportalens inloggning, bolagslista, sessionsknappar och teamadapter ligger
i [`components/partner/`](components/partner/README.md). Materialvalsredigeraren (`partner-appearance`) och
journaladaptern delas med Admin och ligger kvar direkt i `components/`.
Roulettens klippbindning, startredigering och mediegranskning samlas med sina
deklarationer och beteendeprov i [`components/admin/lib/roulette/`](components/admin/lib/roulette/).

## Starta och bygga

```powershell
# Skriver den publicerade lobbyns adress; startar inga lokala servrar.
node apps/admin/start.mjs --no-open
```

Node och verktygsversioner enligt [versionsmatrisen](../../START-HERE.md#köra-och-testa)
och `npm ci` i `apps/admin`. Den SQLite-baserade offlinefixturen (`--offline`,
`--skip-build`) och lägena `--check` och `--cloud-storage`
är pensionerade och avvisas. Isolerade prov körs i staging eller i CI:s
isolerade Postgres.

Next.js 16 skiljer sig från äldre Next-versioner; läs guiden i
`node_modules/next/dist/docs/` före ändringar i routing, serverkomponenter,
Next-API:er eller `next.config.mjs`. Där är `agentRules: false` satt, så
`next dev` skriver ingen egen `AGENTS.md` i appen.

Lobbyns klientbygge byggs om när källan ändras med:

```powershell
npm --prefix apps/admin run dev:client
```

`npm --prefix apps/admin run prepare:preview` kopierar renderarmodulerna
`compositor.js` och `geometry.js` till `/preview/`. `.next/`, `node_modules/`, `preview-build/`,
`design-preview-build/` är genererade och Git-ignorerade.

## Var saker ägs

| Ansvar | Källa | Kontroll |
| --- | --- | --- |
| Event-ID, källtyper och klippbegrepp | `packages/presentation/contracts/policies/studio-contract.json` | `test/composition/scenes/studio-contract.test.mjs` |
| Projektschema, seed och validering | `packages/presentation/contracts/` (`schemas/`, `policies/`, `studio-model.mjs`) | `validateProject` och kontraktstester |
| Runtime-katalogens källor (utan presentationsbank sedan 2026-10-28) | `media/layout.json`, `media/blob-index.json`, `media/catalog/*.json` | `node tools/build-runtime-media-catalog.mjs --check` |
| Uppmätta kortspår | `services/game/public/card-presentation/` | `test/presentation/layout/local-card-overlay.mjs` i reporoten och browsergranskning |
| Medieorkestrering och läsare | `packages/studio-registry/server/`; bindning i `packages/presentation/server/` | Paketens tester |
| Director-, tal- och sociala kontrakt | `packages/director/`; Admins miljöläsning i `lib/director-settings.mjs` | `packages/director`-tester |
| Adresser och bolagssluggar | `packages/navigation/` | Navigationstester |
| Lobbykatalogen | `packages/player-catalog/` | Katalogtester |
| Sparade projekt, policy och mediemetadata | Neon (`croupier_studio`) med revisionslås och historik | Admin-API:ts konfliktprov |

Repot bygger ingen presentationsbank: katalogbygget skriver alltid den tomma presentationen. Den registerlagrade katalogen läses tills den ersätts enligt [lagringsguidens avvecklingsordning](../../docs/storage/BLOB-NEON.md#avveckling-av-produktdata-och-original).

## Mappar

```text
app/          Next.js-sidor och API-rutter (app/api/…)
client/       lobbyklienten (eget bygge)
components/   React-komponenter: Admin (admin/, med verktygen, kitet och deras moduler), Partnerportalen (partner/) och layoutdelar (portal/)
lib/          serveradaptrar: lagring, behörighet, observation, tal
policies/     guide till projektets gemensamma startregler
test/         Admin-, API- och lagringsprov
tools/        byggsteg för förhandsvisning och klient
docs/         användarguiden (Admins Hjälp länkar hit); ordlistan ligger i rotens docs/
```

Se också [policies](policies/README.md).

## Klippval och OpenClaw

Spelmotorn anger händelsen; dealer och exakt situation väljer talfack eller
klippfack. Klippvalet har fem lägen:

- `off` spelar standardklippet utan modell.
- `rules` väljer den högst prioriterade tillåtna varianten utan modell.
- `random` lottar mellan standard och uttryckligen slumpaktiverade varianter vars villkor matchar.
- `shadow` tar emot modellens råd men spelar standard.
- `active` tillåter bara ett godkänt variant-ID för exakt händelse, dealer och utkastrevision.

Fel, timeout eller otillåtet råd ger standard. Kort, regler, saldo och
utbetalningar är aldrig OpenClaws ansvar. `POST /api/presentation/decision`
delar samma pågående eller sparade beslut för ett oförändrat `requestId`;
ändrat innehåll ger 409. Cachen gäller en Node-process.

Admin når Director med `LAB_REMOTE_URL` och `LAB_REMOTE_TOKEN` (serversidan,
ingen `NEXT_PUBLIC_*`). `OPENCLAW_MODEL_API_KEY` stannar på Gatewayen. Alla
nycklar och var de sätts står i
[ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md). Director-tjänsten
och dess blueprint ligger i `services/openclaw/lab/`;
[OpenClaw-guiden](../../docs/AI/openclaw/README.md) har källorna.

## Spelmotorns presentationskontrakt

- Spelmotorn publicerar sex presentationstyper: `speak`, `deal`, `reveal`,
  `turn`, `settle`, `idle`. Klippkartans 16 grupper är visningsgrupper över
  dem, inte nya motorhändelser.
- `settle` är inte `speak`: resultatgruppen ersätter aldrig motorns exakta
  `speak.line`. `speak.other` samlar flera repliker och kan inte vara en
  gemensam talvideo.
- Plats 1–7 är `box0`–`box6`. Vänster, mitten och höger (0–1, 2–4, 5–6) är
  tekniska grupper; välj den exakta platsen.
- Dolt kort förblir `null` i publika vyer. Ett variantbeslut ändrar aldrig
  publicerade fakta.

`node --test apps/admin/test/presentation/engine-compatibility.test.mjs` provar den
riktiga presentationsfunktionen (`services/game/presentation/partner-presentation.mjs`) med
syntetiska publika vyer. Det är inget spel- eller videotest.

## Partnerreferens (diagnostik)

`/api/inputs/reference` (`lib/partner-reference.mjs`) provar motorns
partner-API (`docs/games/partner-api.md`) som en partner: behörighet och spelöppning. Den är valfri, gör inga
spelhandlingar och kräver `BETTALOTTO_PARTNER_*`-nycklarna i processmiljön. Adressen
`BETTALOTTO_PARTNER_BASE_URL` har inget förval: den är en lokal server eller exakt
`CROUPIER_GAME_ORIGIN` (se
[ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md)).
`lib/partner-observer.mjs` kontrollerar bara att nycklarna och adressen är
giltiga; den öppnar ingen anslutning.

## Prov

```powershell
npm --prefix apps/admin test
npm --prefix apps/admin run typecheck
npm --prefix apps/admin run build
```

- `sh .githooks/pre-commit --full` kör produktens sviter; en svit körs med
  `sh .githooks/pre-commit-full <svit>`. Högst fyra testarbetare.
- `node tools/check-orphan-tests.mjs` visar JS/TS-prov som ingen körlista tar
  med; `tools/orphan-tests-exceptions.json` namnger manuella prov med skäl.
- Admin-kommandot hittar `*.test.mjs` rekursivt under `test/` och
  `components/`; CI kör samma filer i två parallella halvor per undermapp
  (`studio-a`, `studio-b`), med högst fyra testarbetare.
- Prov använder isolerade filer och simulerade modelltransporter, aldrig
  riktiga spelare eller modellnycklar. Lägg nya kontroller i ett befintligt
  beteendeprov när det räcker; behåll negativa prov för hemliga fält, åtkomst
  och ägarskap.
