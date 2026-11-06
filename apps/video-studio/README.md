# Videostudio

En fristående sida där man skapar egna dealerklipp, bakgrunder, bord och stolar enligt Material V3 och sätter ihop dem till video på en 2,5D- eller 3D-bakgrund med interaktiva element. Studion följer produktens kontrakt men skriver aldrig till produktens register (Neon) eller Admin.

- **Uppdrag:** VIDEO, branch `jakob/claude-video-studio-1105`, worktree `.worktrees/video-studio-1105`. Separat uppdrag enligt [NEXT-AGENT](../../docs/NEXT-AGENT.md#aktiva-gränser); det mergas inte till `main` utan Jakobs ord.
- **Nyckel:** bara `RUNWAY_API_KEY`. `RUNWAY_API_KEY_DESKTOP` används inte.
- **Adress:** lokalt `http://127.0.0.1:64690/skapa` (roten leder dit), på webben `https://www.scoutgaming.tech/skapa` för inloggade administratörer (avsnitt 9). Studion har den fasta basePath `/skapa` (`lib/base-path.mjs`); varje `fetch`, `<a href>` och `<img src>` går via `skapaUrl()`.

## 1. Hur ett klipp blir till i Scoutgaming

Studion gör samma steg som produkten, i samma format, men lokalt.

| Steg | Vad | Produktens källa (main) |
| --- | --- | --- |
| 1. Dealerreferens | VILA-bild i dealerplanet 1080×1920, grön bakgrund `#00FF00`. V3-typ `dealer-reference`. | `apps/studio/lib/dealers/dealer-forge-catalog.mjs` (`FORGE_CANVAS`) |
| 2. Dealerklipp | Ett klipp per fack i klippkartan (tabellen nedan), 24 fps, stumt utom tal. Grönskärm, ingen alfa. V3-typ `dealer-video`. | `packages/presentation/contracts/policies/studio-contract.json`, `packages/presentation/contracts/clip-naming.mjs` |
| 3. Klippassning | `sourceFit` per klipp: skala och förskjutning per segment, R = s·C + t. Mäts med ffmpeg. | `packages/presentation/contracts/dealer-source-fit.mjs`, `packages/presentation/server/clip-fit-measurement.mjs` |
| 4. Material V3 | Bakgrund 1920×1080, bord med alfa och platsgeometri, stol med alfa och transform. Ett V3-manifest per fil. | `packages/presentation/contracts/media-standard-v3.mjs` |
| 5. Miljö | Dealerversion + bakgrund + bord + stol + geometri. | `apps/studio/lib/dealers/dealer-studio-versions.mjs`, [TERMINOLOGI](../../docs/TERMINOLOGI.md) |
| 6. Komposition | Lagerordning, se avsnitt 5. | `packages/presentation/compositor/compositor.js`, `geometry.js` |
| 7. Video | Klippen spelas i klippkartans ordning över scenen och spelas in. | Studions egen export, avsnitt 6 |

**Klippkartans fack** (blackjack, `eventId/situation`):

| Fack | Pose | Klippnamn i filen |
| --- | --- | --- |
| `idle.ready/`, standard | VILA→VILA, bara andning | `<dealer>_idle` |
| `idle.ready/`, varianter | VILA→VILA, ett beteende | `<dealer>_vila_<beteende>_<nr>` (`role: variant`, `behaviour: true`) |
| `transition.shoe/to-shoe`, `/from-shoe` | VILA→REDO, REDO→VILA | `_vila_till_redo`, `_redo_till_vila` |
| `deal.player.left/box0-1`, `.centre/box2-4`, `.right/box5-6` | REDO→REDO, varianter `i`/`v`/`iv` | `_pos1` … `_pos7`, `_pos1-iv` |
| `deal.dealer/dealer-up` | REDO→REDO | `_posdealer` |
| `deal.dealer/dealer-hole` | REDO→VILA (dolt kort slutar i VILA) | `_hole`, `_hole-i` |
| `reveal.dealer/dealer-hole` | VILA→VILA | `_flip` |
| `speak.<replik>`, `speak.other/<replik>` | VILA→VILA, tal eller tyst gest (`silentGesture`, v45) | `_<replik>_<språk>_<nr>`; en tyst gest har inget eget namnmönster utan placeras per talfack |
| `transition.scene/enter`, `/exit` | helscen 1920×1080, opak, ingen poskedja (v46) | `<dealer>-enter[-<miljö>]`; Dealer Factorys `<dealer>_scen_enter_<nr>` tolkas likadant |

Suffix: `i` börjar i VILA, `v` slutar i VILA, `iv` gör båda. Dolt kort (`deal.dealer/dealer-hole`) slutar alltid i VILA: utan suffix REDO→VILA, med `-i` VILA→VILA; dealerns öppna kort och spelarplatserna har `base`, `i`, `v` och `iv`, vändningen bara `base`. Kevins äldre `-u` och `-iu` läses som `-v` och `-iv` men är andra filmer. Filnamnet är bara ett förslag; facket avgör.

**Vilan (Jakobs beslut 2026-11-05).** Standardvilan andas bara: bröstet rör sig och händerna ligger stilla. Klipp som rör händerna, kliar sig i huvudet, blinkar, blickar eller reagerar är varianter (`role: "variant"`, `behaviour: true`) och blir aldrig standard. `lib/clipmap/timeline.mjs` (`idleRoleWarnings`) varnar i tidslinjen med *Standardvilan har ett beteende* (standard med `behaviour`) och *Beteendeklippet är standard* (standard som heter som ett beteende, samma ordregel som Admins intag: `clipIdleBehaviour` i `clip-naming.mjs`). **Använd** ger en reaktion i vilan (receptfältet `reaction`) `role: "variant"` och `behaviour: true`. Standardvilan är också källan till lobbymedia (v47: stillbild och loop ur grundloopen) och ramen för klippassningen, så ett byte av standardvila kräver ny passning och nya lobbymedia.

**Kontaktraden (v48).** Miljöns `composition.dealerSplit: {y}` delar dealern vid midjan: kroppen bakom bordet, händerna framför. Studions `body.waistY` och bordsremsan (avsnitt 5) gör samma sak lokalt.

## 2. Vilka källor studion bygger på

Utredningen 2026-11-05 jämförde alla kända versioner. Studion tar det bästa ur var och en:

| Källa | Vad som tas | Varför |
| --- | --- | --- |
| **main** (`packages/presentation`, `apps/studio/lib`) | V3-manifest, klippkarta, klippassning, geometri, kompositörens lagerordning, Runway-klienten | Det är produktens kontrakt; studion ska kunna lämna material som Admin tar emot |
| **Palma Lounge 08** (`Desktop/barbar-raddning/feature-scoutgaming/Scoutgaming-Palma-Lounge`, 2026-10-30) | 2,5D-fotoscen med klickbara element, 3D-rummet (three.js/R3F), ankarfiler med schema, bordsdeskriptorer, 25 händelser, grönnyckel i WebGL | Enda versionen med 2,5D och 3D och interaktiva element; har tester |
| **Dealer Factory v1.7.0** (`…/video-klipps-gen/dealer-factory`, 2026-10-30) | Receptet för dealerklipp: `aleph2` video-till-video på PAOW-banken, ruteexakt uppdelning, tal, Admin-export; den färdiga dealern `palma-man` (38 klipp, 10 talklipp) | Enda metoden som träffade kortmålen; image-to-video underkändes |
| **Bordsmall PAOW** (`media/_SCOUT/bord-och-bakgrunder-paow-2026-10-28/mall/bordsmatt-paow.json`) | Film-px ↔ bord-px, boxar 1–7, dealer, säkra zoner | Mest exakta bordsgeometrin (0,00 px fel på dator) |
| **Dealerverkstad-Light** (`Desktop/_croupier/videoskapare`) | Lagerkontraktet `SCENKONTRAKT.json` och klippkontrollen mot VILA/REDO | Bästa specen; själva genereringen underkändes |

Inte med: laptopdiffen `interactive-lounge-1030` (bygger på det äldre V2-spåret, krockar med capability v35 och saknar filer), Croupier Studio v8–v15 (spelaravatarer) och 3d-meshy (om oss-sidan).

**Kevin V3 och mannen i blått:** de uppladdade klippen från 4 november (96 klipp med uppmätt passning), loungen, Palma och vattenbruset ligger i preview-lagret `scoutgaming-preview-blob`. En läsande spegling med sha256 per objekt finns i `<förälder-till-repot>/scoutgaming-recovery/2026-11-05/preview-blob/` (`receipt.jsonl`). Klippkartorna och `sourceFit` ligger i previews Neon-databas `croupier_staging` (`media_records.classification`). Studion läser speglingen; den skriver aldrig till preview.

**Saknas på den här datorn:** VIDEO-brancherna (sparade som bundlar), originalfilmerna i arbetskopian `video4-environment` (med `dealer-studio/KLIPPKARTA.md`), receptet `kevin-blue-upload-1103` och demofilmerna i `video-chefen`. Allt ligger i laptopens `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-0{3,4}/`.

## 3. Mappsystemet

```
apps/video-studio/
├── README.md                 den här filen
├── Starta.cmd                dubbelklick: Node 24, npm ci, mediaimport, dev-server, öppnar /skapa/scen
├── package.json              Next 16.4.5, React 19.3.0, three, @react-three/fiber (repots versionsmatris); @vercel/blob, @neondatabase/serverless, mediabunny och sharp i Studios versioner
├── proxy.ts                  skyddet för varje sida och route (lib/request-guard.mjs)
├── app/                      sidorna och serverns routes
│   ├── page.tsx              Startsidan: en levande scen, vägarna in och koordinatfilernas läge
│   ├── scen/                 Studion: bibliotek, scen med lager, inspektör, tidslinje, dockad generering
│   ├── generera/             Genereringspanelen fristående; `anvand/` lägger ett dealerklipp i rätt fack
│   ├── katalog/              Dealers och miljöpaket som en köpare ser dem
│   ├── export/               Spela in scenen till video: lokalt med Chromium och ffmpeg, i webbläsaren med flikfångst
│   └── api/
│       ├── media/            läser ur lagret (lokalt workspace/media, på webben Blob); uploads/ på webben
│       ├── coordinates/      läser och sparar koordinatfiler
│       ├── runway/           plan, skicka, status, hämta
│       └── export/           lokala exportjobb (Chromium och ffmpeg); 503 på webben
├── scene/                    2,5D- och 3D-scenen (från Palma Lounge) och lagren; studio.css (utseendet, --vs-*), chrome.tsx (märket, menyn, scenens ljus), Cutout.tsx och key.mjs (dealern nycklad som stillbild), ScenePoster.tsx (scenen som stillbild)
├── lib/
│   ├── runway/               recept, payloadbyggare, jobbjournal (server); space-local/space-web: var journal, media och verktyg finns
│   ├── v3/                   V3-manifest för det studion skapar
│   ├── coordinates/          läsning, validering och sparning av koordinatfilerna (store.mjs)
│   ├── storage/              lagret: lokalt repots filer, på webben privat Blob under croupier/skapa/
│   ├── auth/                 Admin-sessionen på webben (bo_jwt eller lab_session mot Neon)
│   ├── media/                uppladdning (server och webbläsare) och mätning i webbläsaren
│   └── clipmap/              fack, klippnamn och sekvenser
├── coordinates/              KOORDINATFILER, i Git (bara JSON)
│   ├── backgrounds/<id>.json
│   ├── tables/<id>.json
│   ├── chairs/<id>.json
│   ├── dealers/<id>.json
│   └── scenes/<id>.json
├── scripts/
│   ├── import-media.mjs      kopierar valda källfiler till workspace/media
│   └── push-media.mjs        lägger upp workspace/media och indexet i lagret på webben (avsnitt 9)
└── workspace/                MEDIA OCH KÖRNINGAR, aldrig i Git (.gitignore)
    ├── media/
    │   ├── index.json        filnamn → sha256, storlek, mått, källa
    │   ├── backgrounds/  tables/  chairs/
    │   └── dealers/<id>/{reference,clips,speech}/
    ├── runway/<ÅÅÅÅ-MM-DD>/<jobb>/
    │   ├── request.json      exakt det som skickas (utan nyckel), skrivs FÖRE anropet
    │   ├── submit.json       task-id eller felet
    │   ├── task.json         senaste status från Runway
    │   ├── output.<ext>      resultatet
    │   └── manifest.v3.json  V3-manifestet för resultatet
    └── exports/
        ├── <ÅÅÅÅ-MM-DD>/<scen>-<tid>.mp4 + .json   videon och dess manifest (koordinater, media, sha256)
        ├── lobbymedia/<dealer>/                     lobbybild.png 720² med alfa, lobbyloop.mp4 540² (v47)
        ├── environment/<scen>/                      miljöns lobbybild (inget kontrakt än)
        └── jobs/, logs/                             exportjobb och loggar
```

Regeln: **JSON med koordinater ligger i Git, bytes gör det aldrig.** Repot är publikt; bilder, klipp och foton av verkliga personer eller rum stannar i `workspace/`. Varje koordinatfil pekar på sin bild med en sökväg relativ till `workspace/media/` och med filens sha256, så att en ändrad bild syns direkt.

Källmappar utanför repot (räddningen på skrivbordet, Palma Lounge, Dealer Factory, speglingen av preview-lagret) läses bara av `scripts/import-media.mjs`. En koordinatfil anger källan som `"source": "<rot>:<relativ sökväg>"`, till exempel `"palma:source/apps/studio/components/dealer-table-assets/olive-blackjack-v1.webp"`. Rötternas absoluta sökvägar står bara i den gitignorerade `studio.local.json` (mallen är `studio.example.json`):

```json
{ "roots": {
  "barbar": "C:/Users/<du>/Desktop/barbar-raddning",
  "palma": "C:/Users/<du>/Desktop/barbar-raddning/feature-scoutgaming/Scoutgaming-Palma-Lounge",
  "factory": "C:/Users/<du>/Desktop/barbar-raddning/feature-scoutgaming/video-klipps-gen/dealer-factory",
  "preview": "C:/Users/<du>/dev/scoutgaming-recovery/2026-11-05/preview-blob"
} }
```

Importen kopierar varje `source` till `workspace/media/<path>`, kontrollerar sha256 och skriver `workspace/media/index.json`. En fil utan `source` (till exempel ett Runway-resultat) ska redan ligga i `workspace/media/<path>`.

## 4. Koordinatfiler

Alla filer har `schemaVersion: 1`, `kind` och `id`. Ett `id` med versionssuffix (`-v1`, `-v2`) byts när geometrin ändras; den gamla filen blir kvar.

### Koordinatsystem

| System | Enhet | Används för |
| --- | --- | --- |
| Scen, dator | 1920×1080 px, eller 0–1 normaliserat | Lagerplacering, V3 `binding.sceneCanvas` |
| Scen, mobil | 1080×1920 px, eller 0–1 normaliserat | Samma i stående format |
| Dealerplan | 1080×1920 px i källklippet, 24 fps | Dealerns kropp, platser för kort (`positions`), `sourceFit` |
| Bakgrundsram | px i bakgrundsbilden (Palma: 1672×941) | Ankare för klickytor och effekter; ritas med `backgroundRect` (cover) |
| Bordsgrafik | px i bordsbilden (2048×768 eller 1920×1404) | Bordets ankare; placeras med `tableRect` |
| 3D-rum | meter | Kamera, möbler och klickbara objekt |

### `backgrounds/<id>.json`

```json
{
  "schemaVersion": 1, "kind": "background", "id": "palma-photo-front-v1",
  "label": "Min bod · bearbetat foto", "renderer": "image",
  "media": { "path": "backgrounds/palma-photo-front-v1.webp", "sha256": "<64 hex>" },
  "frame": { "width": 1672, "height": 941 },
  "anchors": {
    "lampHit": [493, 269, 89, 105],
    "projector": { "hit": [554, 42, 110, 102], "screen": [914, 267, 284, 170], "lens": [618, 88] },
    "chair": [50, 320, 355, 580]
  },
  "camera": { "horizonY": 0.47, "floorY": 0.6 },
  "pan": { "enabled": true, "rangeDesktop": 0.055, "rangeMobile": 0.72, "recenterMs": 6000, "zoom": 1.14 },
  "events": ["lamp-flicker", "curtain-breeze"]
}
```

`renderer: "three"` pekar på en rumsmodell (`"model": "palma-room-model-v1"`, i meter) i stället för en bild. Ankarnas namn och form valideras med Palma Lounges `lounge-room-contract.mjs`; rektanglar är `[x, y, bredd, höjd]` i bakgrundsramens pixlar.

`pan` (valfritt, bara `renderer: "image"`) är **Panorering**: spelaren drar bakgrunden i sidled bakom bordet. Fältet har exakt spelets form, profilens `experience.pan` (`packages/presentation/contracts/background-pan.mjs`), och valideras med samma normalisering, så en exporterad animationsprofil kan bära det oförändrat: `enabled`, `rangeDesktop` 0–0,2 och `rangeMobile` 0–0,8 (hur långt bilden flyttas åt varje håll vid fullt utslag, som andel av scenbredden; i mobil visas bildens sidor), `recenterMs` 0 eller 1000–30000 (återcentrering efter släpp; 0 betyder att bilden stannar) och `zoom` 1–1,3 (bara bakgrunden förstoras, så att den räcker till panoreringen). Vertikalt flyttas bilden högst 5,5 % av höjden. Utan fältet står bakgrunden still som tidigare. Studion har i dag ingen egen export av animationsprofilen; Admin importerar profilen i **Bakgrundens händelser** och ställer in panoreringen där.

### `tables/<id>.json`

Palma Lounges bordsdeskriptor, som redan har samma fält som spelets `blackjackTables` (`packages/presentation/contracts/composition-settings.mjs`):

```json
{
  "schemaVersion": 1, "kind": "table", "id": "olive-blackjack-v1",
  "media": { "path": "tables/olive-blackjack-v1.webp", "sha256": "<64 hex>", "width": 2048, "height": 768 },
  "pivot": { "x": 0.5, "y": 0 },
  "contactFraction": 0.2383,
  "layouts": {
    "desktop": {
      "placement": { "width": 0.8597, "x": 0, "y": 0.476 },
      "anchors": { "cardWidth": 0.04, "dealer": { "x": 0.5, "y": 0.3 },
        "seats": [ { "card": { "x": 0.17, "y": 0.285 }, "bet": { "x": 0.17, "y": 0.365 } } ] }
    },
    "mobile": { "placement": { "width": 1.18, "x": 0, "y": 0.61 }, "anchors": { "...": "3 platser" } }
  },
  "filmTemplate": null,
  "calibration": { "status": "uncalibrated" }
}
```

- `placement` är bordets bredd och läge i scenen (andel av scenbredden), som Admins fält *Bord*.
- `anchors` är normaliserade mot bordsgrafiken. Dator har 7 platser och mobil 3.
- `contactFraction` är raden där dealerns midja möter bordskanten, som andel av bordets höjd.
- `filmTemplate` kan bära PAOW-mallens omräkning mellan film-px och bord-px (`scoutgaming-table-template/1`).
- I produkten kan bordets placering för en filmbank också komma från bordsgrafikens V3-manifest (`placements[]`, filmbankens Standardbord): Admin förifyller då en ny miljö med `placement` och `anchors` därifrån ([Standardbord per filmbank](../../docs/media/PRESENTATION-RUNTIME.md#standardbord-per-filmbank)). Studion läser inte fältet.

### `chairs/<id>.json`

```json
{
  "schemaVersion": 1, "kind": "chair", "id": "lounge-chair-v1",
  "media": { "path": "chairs/lounge-chair-v1.webp", "sha256": "<64 hex>", "width": 1024, "height": 1024 },
  "layouts": {
    "desktop": { "x": 0.5, "y": 0.42, "width": 0.18 },
    "mobile": { "x": 0.5, "y": 0.47, "width": 0.42 }
  },
  "transform": null, "calibrationId": null
}
```

`x`/`y` anger stolens mittpunkt nedtill i scenen. `transform` är V3:s matris `[a, b, c, d, e, f]` när stolen är kalibrerad mot en dealerprofil (`calibrationId`).

### `dealers/<id>.json`

```json
{
  "schemaVersion": 1, "kind": "dealer", "id": "palma-man",
  "plane": { "width": 1080, "height": 1920, "fps": 24 },
  "chroma": { "color": "#00FF00", "threshold": 0.23, "softness": 0.15 },
  "body": { "crownY": 165, "handY": 915, "waistY": 814, "cropHeight": 1920 },
  "card": { "width": 79, "height": 106 },
  "positions": { "1": { "cx": 110, "cy": 1025 }, "dealer": { "cx": 540, "cy": 895 } },
  "reference": { "path": "dealers/palma-man/reference/vila.png", "sha256": "<64 hex>" },
  "clips": [
    { "slot": "idle.ready/", "path": "dealers/palma-man/clips/palma-man_idle_01.mp4",
      "sha256": "<64 hex>", "frames": 120, "sourceFit": null }
  ]
}
```

`positions` och `card` följer den filmade profilen (`packages/presentation/contracts/filmed-profiles/`). `sourceFit` följer `dealer-source-fit.mjs`.

**Fackvarianter.** Ett klipp kan ha `role: "standard"` eller `role: "variant"` (klippkartans ord; utan fält är klippet standard). Ett fack med flera klipp spelar standardklippet; varianterna är till exempel vila-beteenden (`behaviour: true`, idle-policyns `variants[]`). Dealern `robot` har grundloopen som standard och fyra vila-varianter i `idle.ready/`. Standardvilan bär aldrig `behaviour` och ska bara andas; ett beteendeklipp är alltid `role: "variant"` med `behaviour: true`. Ett klipp med `behaviour: true` men utan `role` räknas här som standard (i Dealer Factorys klippkarta som variant), så ange alltid båda; tidslinjen varnar annars (avsnitt 1, *Vilan*).

### `scenes/<id>.json`

```json
{
  "schemaVersion": 1, "kind": "scene", "id": "palma-man-i-boden",
  "background": "palma-photo-front-v1", "table": "olive-blackjack-v1",
  "chair": "lounge-chair-v1", "dealer": "palma-man",
  "view": "desktop", "tableFront": false,
  "events": { "auto": true, "pace": "normal", "ids": ["lamp-flicker"] },
  "sequence": [
    { "slot": "idle.ready/" },
    { "slot": "transition.shoe/to-shoe" },
    { "slot": "deal.player.centre/box3" },
    { "slot": "reveal.dealer/dealer-hole" },
    { "slot": "idle.ready/", "holdMs": 2000 }
  ],
  "export": { "width": 1920, "height": 1080, "fps": 24 },
  "dealerFit": { "scale": 1, "x": 0, "y": 0 }
}
```

Ett steg i `sequence` väljer klipp så här (`lib/clipmap/timeline.mjs`): `clip` (index i facket eller sökväg) går före allt; `variant` (index bland fackets varianter eller sökväg) väljer en variant; `behaviour: true` väljer en variant med fröet = stegets index; annars väljs standardklippet som håller poskedjan. Med `"idle": { "variants": true }` blandas vilans varianter in i `holdMs`-vilan: ett standardvarv, sedan en hel variant (fröet = stegets index, aldrig samma två gånger i rad) så länge båda ryms, och resten standard. Samma scen ger alltid samma tidslinje. Live loopar standardvilan (alla standardklipp i tur och ordning) med en variant efter var tredje varv; som i `holdMs`-vilan blandas bara varianter som börjar och slutar i VILA in.

`dealerFit` är Admins kompositionsfält `dealer {scale, x, y}`, framräknat av knappen *Passa dealern till bordet* (minsta kvadrat mellan dealerns `positions` och bordets `seats[].card`). Det gäller bara för just det bordet och den dealern. En skala långt från 1 betyder att bordets kortplatser ligger i fel båge mot de filmade positionerna; då ska bordets ankare rättas, inte dealern.

## 5. Lagerordning

Studion ritar bakifrån och fram:

1. **Bakgrund**: foto i 2,5D med effekter och klickytor, eller 3D-rummet. Med `pan` förstoras bakgrunden med zoomen och kan dras i sidled (pekare, pekskärm, vänster-/högerpil när bakgrunden har fokus, Home centrerar) med spelets pekarhantering (`packages/presentation/runtime/background-pan.mjs`) och geometri (`backgroundRect` med vy, `scene/pan.mjs`); effekter och klickytor följer bilden, stol, bord och dealer står still. Live återcentreras bilden efter `recenterMs`, utom med minskad rörelse. Fast tid och export ritar alltid mitten (`lookX = 0`), så exporten blir densamma varje gång. Har bakgrundsfilen `loop` (`{path, sha256, width, height, fps, frames, durationMs, hasAudio: false}`) ritas loopens video över stillbilden med samma cover-passning, alltid utan ljud: i fast tid och export seekas ruta `floor((t mod durationMs) · fps / 1000)` och ritas innan bildrutan räknas som klar, live spelar den i loop, och med minskad rörelse visas stillbilden.
2. **Stol**: bakom dealern. Spelets kompositör har ingen stol; studion lägger den här, som Dealer Studios underlagsvy.
3. **Bord**: bordsgrafiken med alfa.
4. **Kort**: motorns kort i spelet. I studion visas bara platsmarkeringar.
5. **Dealer**: grönnycklad med `sourceFit`. Ordningen gäller `tableFront: false`, spelets standard (`compositor.js`). När klockan står still (paus, spelhuvudet, stegning ruta för ruta) och i exporten seekas exakt bildruta. Med Spela sekvensen spelas klippen i stället med `play()` mot sekvensens klocka och ritas per videoruta som live, med nästa steg förladdat i det andra videoelementet; glider videon mer än en ruta från klockan rättas den med uppspelningshastigheten, en större glidning med en enstaka spolning (`scene/playback.mjs`). Klippen har en enda nyckelbildruta, så en spolning per ruta skulle avkoda om från klippets början.
6. **Bordsremsa**: bordets kant ritas igen över dealerns midja (Palma Lounge), så att händerna ser ut att vila på bordet.
7. **Förgrund**: om scenen har någon.

Entré och utgång är helscen och döljer lager 1–4, som i spelet.

## 6. Vad som skickas till Runway

Alla anrop går till `https://api.dev.runwayml.com` med headern `X-Runway-Version: 2024-11-06` och `Authorization: Bearer <RUNWAY_API_KEY>`. Lokalt läses nyckeln från miljön eller från huvudcheckoutens `.env.local`, på webben bara ur tjänstens miljö (`lib/env.mjs`, `envOnly`). Den skrivs aldrig till disk, lager, journal eller logg.

Varje jobb går i två steg:

1. **Planera:** studion bygger payloaden och skriver `request.json` i journalen (lokalt `workspace/runway/<datum>/<jobb>/`, på webben `croupier/skapa/runway/<datum>/<jobb>/` i lagret). Filen innehåller endpoint, modell, fullständig body (referensbilder ersatta av filnamn och sha256) och uppskattade credits. Den skrivs exklusivt och ändras aldrig; dess sha256 är godkännandet för just den payloaden. Inget skickas.
2. **Skicka:** först när du trycker *Skicka till Runway* för just det jobbet. `submit.json` skapas exklusivt i läget *skickas* före anropet (lokalt `wx`, på webben utan överskrivning och sedan bara med etag). Ett betalt anrop görs aldrig om automatiskt; vid timeout eller 5xx markeras jobbet *osäkert*, så att du kan kontrollera i Runway-portalen och koppla task-ID (samma regel som `apps/studio/lib/runway-client.mjs`). Bara ett säkert avvisat (4xx) eller aldrig skickat jobb kan skickas igen.

| Recept | Endpoint | Body (fält) | Används för |
| --- | --- | --- | --- |
| `background-image` | `POST /v1/text_to_image` | `model: "gen4_image"` (eller `gen4_image_turbo`), `promptText`, `ratio: "1920:1080"`, `referenceImages: [{uri, tag}]`, `seed` | Bakgrund 1920×1080 |
| `table-image` | `POST /v1/text_to_image` | som ovan, med en layoutbild (`tag: "layout"`) som visar platserna | Bord; maskas till alfa lokalt |
| `chair-image` | `POST /v1/text_to_image` | som ovan, med en stolsreferens | Stol; maskas till silhuett lokalt |
| `dealer-reference` | `POST /v1/text_to_image` | `model: "gpt_image_2_5_flare"`, `ratio: "1088:1920"`, `referenceImages: [{uri, tag:"pose"}, {uri, tag:"identity"}]` | VILA-bild på grönt |
| `dealer-clip-v2v` (rekommenderad) | `POST /v1/video_to_video` | `model: "aleph2"`, `videoUri` (block ur PAOW-banken), `promptText` (≤1000 tecken), `keyframes: [{uri, seconds: 0}]`, `outputFormat: "mp4"`, `seed` | Dealerklipp som följer bankens rörelse |
| `dealer-clip-i2v` | `POST /v1/image_to_video` | `model: "gen4_turbo"`, `promptImage`, `promptText`, `ratio: "720:1280"`, `duration: 5` eller `10`, `seed` | Vila och reaktioner; träffar inte kortmål |
| `background-loop` | `POST /v1/image_to_video` | `model` (`kling3.0_standard`, `veo3.1_fast`, `gen4.5`, `gen4_turbo`), `promptImage: [{uri, position: "first"}]` (+ `last` för kling och veo), `promptText`, `ratio`, `duration`, `audio: false` | 4–5 s rörelse i en bakgrundszon (`apps/studio/lib/ai-motion-loop.mjs`) |
| `speech` | `POST /v1/avatar_videos` | `model: "gwm1_avatars"`, `avatar: {type: "custom", avatarId}`, `speech: {type: "audio", audio}` | Talklipp |

Referensbilder under cirka 4,7 MB skickas som data-URI; större filer laddas först upp med `POST /v1/uploads`. På webben hämtas referenserna ur lagret (medieindexet ger sha256 och storlek, byten kontrolleras) och skickas bara om sökvägen fortfarande pekar på de planerade byten; lagrets gränser gäller (bild 40 MB, video 200 MB, ljud 64 MB). Status hämtas med `GET /v1/tasks/<id>`, en gång per anrop från panelen, och resultatet laddas ner utan nyckel.

**Resultatet.** Råfilen sparas först (lokalt `output.<ext>` i journalen, på webben som oföränderligt objekt och `output.json`), passas och maskas vid behov och läggs som `generated/<typ>/<sha256>.<ext>`. Den mäts av studion själv: lokalt ffprobe, på webben sharp (bilder) och mediabunny (video och ljud: mått, bildtakt och antal rutor som antal paket, utan avkodning). `checkMediaStandardV3` jämför `manifest.v3.json` med exakt den mätningen. På webben får medieindexets post `measuredBy: sharp` eller `mediabunny`, som en klientuppladdning inte skriver över. Passning (täckning och centrumbeskärning), maskning (ffmpegs colorkey med hörnfärgen) och kortmålsbilder (drawbox) görs på webben med sharp på råa pixlar efter samma regler. Priserna i credits (1 credit = 0,01 USD) följer `apps/studio/lib/dealers/dealer-forge-catalog.mjs` och kontrolleras mot Runways prislista innan studion visar dem.

I produkten görs AI-bakgrund, AI-bord och AI-stol med OpenAI (`apps/studio/lib/ai-background-api.mjs`). Studion använder Runway för allt, så att en nyckel räcker.

## 7. Skapa en video

1. `npm ci` i `apps/video-studio`, och sedan `npm run media:import`, som hämtar de källfiler som `studio.local.json` pekar på.
2. `npm run dev` och öppna `http://127.0.0.1:64690/skapa`.
3. **Scen:** välj bakgrund (foto eller 3D), bord, stol och dealer. Kontrollera dator- och mobilvy med *Visa mått*. Flytta ankare och spara; filen i `coordinates/` uppdateras.
4. **Generera** saknade delar: välj recept, se payloaden, skicka. Resultatet hamnar i journalen (lokalt `workspace/runway/…`, på webben i lagret) och kan väljas i scenen. *Använd* gör bakgrund, bord, stol och loop till ett nytt koordinatutkast och lägger ett dealerklipp i dealerfilen under sitt fack; på webben sparas dealerfilen via lagret med sin etag, som sparningen i scenen.
5. **Sekvens:** välj fack i klippkartans ordning (vila → giv → vändning → tal eller gest → vila).
6. **Export:** spela in på sidan `/export` eller med `npm run export:video -- --scene <id> [--view mobile] --start`. En headless Chromium spelar sekvensen bildruta för bildruta med fast klocka och strömmar rutorna till ffmpeg, som kodar MP4 (H.264, yuv420p, 24 fps, tal som ljudspår på rätt tid) i `workspace/exports/`, med en JSON som listar exakt vilka filer och koordinater som användes. Samma körning kan göra lobbymedia (`--lobby-media`) i produktens v47-format. På webben, och lokalt på `/export?browser=1`, exporterar sidan i stället i webbläsaren (nedan).

### Export i webbläsaren

På www.scoutgaming.tech/skapa finns varken Chromium eller ffmpeg på servern, så sidan `/export` exporterar i användarens Chrome eller Edge på datorn. Den kräver delning av fliken, Region Capture, `MediaStreamTrackProcessor` och H.264 i WebCodecs; saknas något visar sidan vad som saknas och ingen knapp (Safari och Firefox får texten). Ingen MediaRecorder och ingen webm.

**Designnot (beslut).** Exporten får inte ha en andra renderare. Lokalt skärmdumpar Chromium exportlägets DOM; i webbläsaren finns ingen väg från DOM till canvas. Att rita lagren till en duk själv skulle kopiera kompositionen (SVG-effekterna i fotot, beskärningar, kontaktskuggan, dealerns WebGL-nyckel och 3D-rummet) och avvika vid varje ändring, så den vägen är förkastad. Webbläsaren fångar i stället sin egen bild av scenen:

1. Klicket på *Exportera i webbläsaren* ber om att dela fliken (`getDisplayMedia` med `preferCurrentTab`). Chrome frågar en gång; användaren väljer **Dela**.
2. Samma `ExportView` som den lokala exporten använder visas över sidan, förminskad med sin viewBox så att den ryms i fönstret, och fångsten beskärs till den med `CropTarget.fromElement` och `track.cropTo`. Ryms scenen ritas den 1:1 (en bildpunkt per scenpixel, på jämna bildpunkter); annars så stor som får plats med exakt samma proportioner, och videon skalas upp med en varning. 3D-rummets duk räknar upp sin pixeltäthet med samma faktor, så att den ritar som lokalt.
3. Klockan stegas ruta för ruta (24 fps) med `window.__videoStudio.setTime`, som väntar ut barriären och två rAF. Ingen realtid: under scenen ligger en remsa med rutans nummer (Gray-kod i svarta och vita block, aldrig med i videon), och bara en bild från `MediaStreamTrackProcessor` som bär exakt den rutans märke kodas. Äldre, omärkta och halvritade bilder stängs. Fångsten skickar bara bilder när något ändras; uteblir en bild ritas märket om och en ny läsare kopplas på, som ger en färsk bild.
4. Bilden ritas i utdatans duk och kodas med WebCodecs (H.264, 4:2:0, cirka 0,25 bit per bildpunkt och ruta, nyckelruta varannan sekund) med tidsstämpeln ruta/24 s. Talet hämtas, avkodas och läggs i sitt läge i Web Audio (48 kHz stereo, samma lägen som `adelay`/`atrim` lokalt, ingen normalisering) och kodas som AAC. mediabunny skriver MP4 med moov först. Kan webbläsaren inte koda AAC blir videon tyst, och sidan säger det.

Planen, ljudets lägen, tidsstämplarna och manifestet räknas med samma kod som lokalt (`lib/export/plan-shared.mjs`); webbläsarens delar ligger i `lib/export/web.mjs` (rent, provat i node med fejkade bilder) och `lib/export/web-capture.ts`.

**Resultatet** spelas på sidan och laddas ner som MP4 och manifest (JSON, samma schema som lokalt med `capture` och `encoder` i stället för ffmpeg). På webben sparar *Spara i lagret* båda med samma uppladdning som inspektören (klienttoken, sha256, `measuredBy: client`) under de logiska sökvägarna `exports/<scen>/<ÅÅÅÅMMDD-HHMMSS>.mp4` och `.json` (`-mobil` som lokalt), högst 200 MB per video. Lokalt finns ingen uppladdning, bara nedladdning.

**Att tänka på:** låt fliken ligga i förgrunden och fönstret vara under exporten (ändras storleken avbryts den). Mobilvyn (1080×1920) ryms sällan 1:1 på en skärm och blir då mjukare. Det tar ungefär 0,3 s per ruta. Lobbymedia (v47) och miljöns lobbybild görs än så länge bara lokalt: produktens härledning (`deriveLobbyMediaFiles`) kör ffmpeg, och en webbläsarversion av nyckeln och utsnittet vore en andra implementation. Nästa steg är att köra samma härledning på en server med ffmpeg eller flytta den till en webbläsarsäker modul i `packages/presentation`.

## 8. Gränser

- Ingen skrivning till Neon, Admin, Vercel eller Render. Lokalt skriver studion bara i appmappen; på webben bara i Blob under `croupier/skapa/` (avsnitt 9). Studion lämnar filer och V3-manifest som kan laddas upp i Admin.
- Inga spelregler, inga kort från motorn och inga pengar. Kortplatserna visas bara som markeringar.
- OpenClaw-valen är lokala och märkta *EJ INKOPPLAT*.
- Ingen visuell acceptans: en grön kontroll betyder att filen följer formatet, inte att bilden är bra.

## 9. På webben: www.scoutgaming.tech/skapa

Samma app körs som Vercel-tjänsten `skapa` i projektet `scoutgaming` (`vercel.json`: tjänsten och omskrivningen `/skapa/:path*`). Läget följer bara `VERCEL`, som Vercel sätter; ingen egen variabel väljer läge, lagring eller skydd.

| | Lokalt (utan `VERCEL`) | På webben (`VERCEL` satt) |
| --- | --- | --- |
| Skydd | Bara 127.0.0.1: lokal värd, klientadress och ursprung (som tidigare) | `proxy.ts`: Admin-session (`bo_jwt` eller `lab_session`, rollen admin) för varje sida och route; 401 med en sida som länkar till `/admin/login?returnTo=/admin`, 503 utan konfiguration. Routerna kräver dessutom `Origin` = `CROUPIER_PUBLIC_ORIGIN`, `sec-fetch-site: same-origin` och JSON; skrivningar kontrollerar sessionen igen |
| Koordinatfiler | `coordinates/` i repot, läses och skrivs som förut | Repots filer är skrivskyddade standardvärden; sparade filer ligger i Blob `croupier/skapa/coordinates/<typ>/<id>.json`. Listningen är unionen där lagret vinner per id. Sparning kräver filens etag (`If-Match`); har filen ändrats blir det 409. Lagret lämnar alltid ut etagen i stark form (Blob kan svara `W/"…"` på ett komprimerat svar, men skriver bara över `"…"`), och `If-Match` godtas i båda formerna |
| Media | `workspace/media/` | Blob `croupier/skapa/media/<sha256>.<ext>` och indexet `croupier/skapa/media/index.json`. `/skapa/api/media/<sökväg>` slår upp sökvägen i indexet och strömmar intervallet direkt ur Blob (Range vidarebefordras, `maxDuration` 300 s); storleken kontrolleras mot indexet innan första byten. sha256 kontrolleras när filen kommer in (push-media, uppladdningens commit, Runway), inte per begäran. ETag `"sha256-<sha>"` och `If-None-Match` ger 304 utan Blob; med `?v=<sha256>` som stämmer med indexet (dealerklipp, bakgrundsloop) cachar webbläsaren svaret ett år (`immutable`), annars revalideras det (`no-cache`), eftersom push-media kan ge en sökväg nya byte. Dealern laddar nästa vilklipp i förväg och väntar upp till 30 s på första rutan med *Laddar klipp …* |
| Uppladdning | Finns inte; `npm run media:import` | Inspektören visar filer som saknas i lagret med *Ladda upp filen*: webbläsaren mäter filen (sha256, mått, rutor med mediabunny), kräver koordinatfilens sha256 och laddar upp direkt till Blob med en klienttoken (exakt nyckel, typ och storlek, 15 minuter). Servern läser tillbaka filen, kontrollerar sha256 och de första byten och skriver indexet med `measuredBy: client` |
| Runway | Som tidigare (journal i `workspace/runway/`, ffmpeg/ffprobe) | Samma flöde och regler: journalen i lagret under `croupier/skapa/runway/<datum>/<jobb>/`, referenser och resultat i medielagret, mätning med sharp och mediabunny, nyckeln bara ur tjänstens miljö. Polling styrs av panelen (en pollning per anrop); routerna som hämtar och mäter har `maxDuration` 120 s, submit 300 s. Dagens förbrukning journalförs i `croupier/skapa/runway/<datum>/usage.json` (UTC-dygn, en post per jobb) och visas i panelen. Ett dagligt tak finns bara när `SKAPA_RUNWAY_DAILY_CREDITS` är satt: då svarar ett submit som skulle passera det 429 `runway_daily_budget`. Taket är av som förval; att sätta det är Jakobs beslut |
| Export | Som tidigare; dessutom i webbläsaren på `/export?browser=1` (bara nedladdning) | Serverexporten svarar 503 (`export_server_unavailable`). Sidan `/export` exporterar i webbläsaren och sparar i lagret under `exports/<scen>/` (avsnitt 7) |

Allt under `croupier/skapa/` är verktygsutkast, inte produktens register: Studio och spelmotorn godtar bara `croupier/media/` och kan varken läsa, publicera eller radera studions objekt ([lagringsguiden](../../docs/storage/BLOB-NEON.md#sökvägar-i-blob)). Variablerna står i [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#skapa).

**Lägga upp media från datorn.** `node scripts/push-media.mjs` läser `workspace/media/index.json`, kontrollerar sha256 för varje fil, mäter video och bilder med ffprobe ur `studio.local.json` och visar planen (torrkörning). Med `BLOB_READ_WRITE_TOKEN` för rätt lager i miljön (aldrig i en fil i repot) laddar den upp filerna som oföränderliga objekt och skriver indexet med `measuredBy: ffprobe`; `--dry-run` visar bara planen även med nyckel. Skriptet skriver ut lagrets id ur nyckeln, aldrig nyckeln.

## 10. Ny dealer: /skapa/snabb (kort adress /snabb)

En egen sida utan studions paneler ([`app/snabb/`](app/snabb/page.tsx)) där en inloggad administratör gör en dealer ur ett foto och/eller en beskrivning: **Vem är dealern?** → **Så här blir det** (kostnad, tid och det som saknas i drift) → förloppet → **Klar**. Fotot förminskas i webbläsaren till högst 2048 px JPEG utan EXIF ([`lib/snabb/photo.ts`](lib/snabb/photo.ts)). Sidan anropar Studios jobbväg `/studio/api/jobs/snabb` på samma ursprung med Admin-sessionen ([`lib/snabb/client.mjs`](lib/snabb/client.mjs); som jobbklienten går adressen utanför `/skapa` och därför inte via `skapaUrl()`). Studio bygger och köar kedjan och jobbtjänsten kör den ([workerns README](../../services/studio-worker/README.md#snabbjobbet-en-ny-dealer)); läget ligger i kön och adressen bär kedjans id (`?kedja=`), så sidan kan stängas och öppnas igen. Kort adress `/snabb` är en redirect i webbens `next.config.mjs`. Sista steget lägger in dealern i Admin med klippen i klippkartans fack, och **Klar** länkar till Nytt spelbord med dealern vald (`/admin/companies?tab=spelbord&view=create&dealer=<id>`). Provkörningen kör hela kedjan utan kostnad och skapar inget i Admin. Bakgrund, bord och stol görs inte här än.
