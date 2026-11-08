# Versioner för material och dealers: vad varje "V" betyder (7 november 2026)

Ägare: ledaren/Jakob. Syfte: Jakobs beställning 7 november, "en underagent som beskriver respektive V (version) för bord, stolar, dealer, bakgrund och så vidare". Underlag: koden på grenen `jakob/claude-samling-17-1107` (ce2d056f7) och en läsning av produktionens Admin-API samma kväll (`GET /admin-app/api/project`, `GET /admin-app/api/videos` och `GET /admin-app/api/forge/<dealer>/studio` för de åtta dealerna). Inget skrevs i produktionen. Gallring: rapporten är en ögonblicksbild; den kan raderas när Admins märken döpts om eller förklarats.

## Kort svar

Det finns sju sorters "version" i det Jakob ser, och ingen av dem räknar upp bilden:

1. **V2 och V3 på korten i Admin** säger *vägen in*, inte bildens version. V2 = filen ligger i Admins bibliotek (`project.layerAssets`, uppladdad på Material eller via ett verktyg), V3 = filen kom in genom gamla Admins Dealer Studio och har ett servermätt V3-manifest. En helt ny bild som laddas upp i dag blir V2.
2. **V3-standarden** (`scoutgaming-media-v3`) är ett *format* för ett manifest som beskriver en fil (sha256, mått, film, bindning, bordets placering per filmbank). Det är "V3" i filnamnen `*.v3.json`.
3. **Miljöversion N** är en dealers sparade V3-uppsättning (underlag, bakgrund, bord, stol) i Scener › Arkiv. N är ett löpnummer per dealer som räknas om när en tas bort.
4. **Filmbankerna Standard och Standard 2** är dealerns Landningar (PAOW respektive Astrid 2.0), inte versioner av en standard.
5. **Publicering N** är bolagets löpnummer för det publicerade.
6. **Capability v1–v57** är vilka format spelmotorn kan läsa; det syns aldrig i Admin.
7. **v5 och v6** är dagens arbetsnamn för två sätt att *skapa* miljö och bord (3D-rendering och AI-målning på bord A:s form). De är varken materialversioner eller V-märken och borde inte synas i Admin.

Därtill finns små "v1/v2" i namn: `lobbybild v2` (löpnummer när lobbybilden görs om, `apps/admin/lib/dealers/dealer-lobby-media-api.mjs:66`), `kevin-v3` och `vera-v1` (dealer-id), `3D-bord v2` (bordets modellnamn). De är namn, inte format.

## Bakgrund

| "V" | Vad det betyder tekniskt | Var i koden |
| --- | --- | --- |
| V2 (kort i Material) | En `LayerAsset` i `project.layerAssets` med roll `background`: `schemaVersion: 1`, `sha256`, `width`, `height`, `contentType` (PNG, JPEG, WebP, MP4, WebM), högst 128 MB. Inget manifest, ingen bindning. | `packages/presentation/contracts/layer-asset-contract.mjs:5`, `:46`; kortet `apps/admin/components/admin/material-list.mjs:71` (`version: 'v2'`) |
| V3 (kort i Material) | En `studio-material` hos en dealer (`forge_dealers.profile.studioMaterials[]`), roller bakgrund, bord, stol, bara bild, högst 4 MB, med ett V3-manifest som servern mätt mot filen. | `apps/admin/lib/dealers/studio-material-versions.mjs:5`, `:10`; kortet `material-list.mjs:74–75` (`version: 'v3'`) |
| V3-manifestet (`kind: background`) | `{ schemaVersion: 1, standard: { id: 'scoutgaming-media-v3', revision: 1 }, kind, assetVersion, sha256, size, contentType, width, height, binding: { sceneCanvas: 1920 × 1080 } }`, för video också `fps`, `frames`, `durationMs`, `hasAudio` (24 fps krävs). | `packages/presentation/contracts/media-standard-v3.mjs:4–5`, `:37–53`, `:84` |
| Scenstandarden | Standardbakgrunden är **1920 × 1440** (4:3): de nedre 1920 × 1080 är 16:9-bandet där bord, dealer och kort står; 360 px huvudrum ovanför. En 16:9-bild utan huvudrum fungerar som förut. Bredare än 16:9 (till exempel 3840 × 1080) är ett **panorama** som panoreras. Väggzonen bakom dealerns huvud är [760, 60, 1160, 415] i bandet. | `packages/presentation/contracts/scene-standard.mjs:6–13`, `:28–29` |
| Följer standarden | En **bild** minst 1920 × 1080 åt båda håll (16:9, 4:3-ramen eller panorama). Video följer aldrig standarden. | `scene-standard.mjs:44–47` (`backgroundFitsBand`), `appearance-options.mjs:21`, märket `material-list.mjs:42–47` |
| Bakgrundsprofil "version 3" | Rörelseklippens profil (`schemaVersion` 1–3; 3 lägger till händelsebeskrivning). Ännu en trea som inte har med V3-standarden att göra. | `background-animation-profile.mjs:3`, `:47–48` |

**I Admin:** Material › Bakgrund visar kort med **V2** (svagt rosa) och märket **Följer standarden** (grön) eller **Avviker: för liten (minst 1920 × 1080)** (orange); en video utan scen hamnar i en lös lista. Rörelseklipp räknas på sin bakgrunds kort ("4 rörelseklipp"). Bara det som följer standarden kan spelaren välja under Utseende.

**I produktionen nu:** åtta bakgrundskort, alla V2 (ingen dealer har en V3-bakgrund kvar som material):

| Bakgrund | Mått | Märke |
| --- | --- | --- |
| Kasinohallen (v6) | 1920 × 1440 | Följer standarden |
| Takvåningen | 1920 × 1440 | Följer standarden |
| Loungen, Lounge, Palma-boden, Nordiskt sommarhus | 1920 × 1080 | Följer standarden |
| vegas panorama, la panorama | 1774 × 887 | Avviker: för liten (minst 1920 × 1080) |

Därtill 13 rörelseklipp (video 1280 × 720, 960 × 960, 720 × 1280) som hör till Loungen, Palma-boden och Nordiskt sommarhus, och "Lounge · rörelse" som ingen scen använder.

## Bord

| "V" | Vad det betyder tekniskt | Var i koden |
| --- | --- | --- |
| V2 | `LayerAsset` roll `table`, `game: 'blackjack'`. | `layer-asset-contract.mjs:62` |
| V3 | `studio-material` roll `table` med V3-manifest `kind: table`. Manifestet får bära **`placements`**: upp till åtta rader, en per filmbank, med dealerns och bordets plan på dator och mobil, bordets landningsgeometri, `measuredAt` och `method` **`uppmätt`** eller **`förslag`**. En ny bild av bordet får ett nytt manifest. | `media-standard-v3.mjs:13–36`, `:54–58`; kontrollen `:94–97` ("Uppmätt placering för filmbanken …") |
| Standardbordet (bord A) | Filmbanken pekar ut sitt standardbord med exakt sha256: bord A, djupt brett J3 med tryck, **2048 × 928**, `9b5cd545…` (K1; först `dd38731e…`). Samma för Standard och Standard 2. Bordsstandarden (`TABLE_STANDARD`): sju platser, relingens kontur, kontaktrad 0,3925, spridning 1,7, skon som enda detalj, ingen bricka. | `filmed-profiles/registry.mjs:69–82`; `table-standard.mjs:17–22`, `:42–51` |
| Följer standarden (Material) | En **bild i exakt 2048 × 928**. Inget annat kontrolleras. | `appearance-options.mjs:23` (`tableFollowsStandard`) |
| Följer standarden (Scener) | Scenens bord är **filmbankens standardbord** (samma sha256) i 2048 × 928 **och** står på sin uppmätta plats. | `apps/admin/components/admin/scene-list.mjs:56–63` (`standardFourGaps`) |

**I Admin:** Material › Bord visar V2- och V3-kort. Ett bord märks **Följer standarden** när storleken stämmer, annars **Avviker: storleken**. Scenens märke är strängare: **Avviker: bord** när bordet inte är bord A, **Avviker: bordets plats** när placeringen inte är den uppmätta. **Återställ till standarden** rättar bord och plats.

**I produktionen nu:** 3 V2-bord och 14 V3-bord.

| Kort | V | Dealer | Mått | Placering i manifestet | Märke |
| --- | --- | --- | --- | --- | --- |
| Bord A | V2 | – | 2048 × 928 | (inget manifest) | Följer standarden |
| Svarta bordet, Gröna bordet (v6) | V2 | – | 2048 × 928 | (inget manifest) | Följer standarden |
| Bord A | V3 | Orbit | 2048 × 928 | PAOW: uppmätt | Följer standarden |
| Bord A | V3 | Vera | 2048 × 928 | Standard 2: uppmätt | Följer standarden |
| Bord A · djupt olivbord med tryck | V3 | Orbit | 2048 × 928 | PAOW: uppmätt | Följer standarden |
| Svarta bordet, Gröna bordet | V3 | Astrid | 2048 × 928 | Standard 2: förslag | Följer standarden |
| Djupt olivbord J3, J3 med bricka (3 kort), Djupt nordiskt bord J3 (2 kort) | V3 | Orbit, Vera | 2048 × 928 | PAOW: uppmätt | Följer standarden |
| Robot · 3D-bord, Vera · 3D-bord, Vera · Nordiskt bord N2 | V3 | Orbit, Vera | 1920 × 1080 | ingen | Avviker: storleken |

Bord A finns alltså tre gånger (en V2, två V3), och Svarta och Gröna bordet två gånger var. Korten är samma bytes; V3-korten bär placeringen.

## Stol

| "V" | Vad det betyder tekniskt | Var i koden |
| --- | --- | --- |
| V3 (enda) | Stol finns bara som `studio-material` roll `chair` med V3-manifest `kind: chair`, bundet till ett bord (`tableId`) och en kalibrering. Stolar laddas inte upp längre: en scen har dealer, bakgrund, bord och detaljer, ingen stol. | `studio-material-versions.mjs:5`; `media-standard-v3.mjs:90–91`; `material-list.mjs:20–25` (`CHAIR_NOTE`) |

**I Admin:** Material › Stol visar V3-kort utan standardmärke (standarden mäter inte stolar) och texten "Stolar laddas inte upp … Stolarna här hör till äldre scener i Arkivet."

**I produktionen nu:** åtta V3-stolar hos Kevin (1), Orbit (3) och Vera (4), alla 1024 × 1536 eller 1088 × 1456. Namnen bär resterna av gamla mätningar, till exempel "Robot · Fåtölj S1 konjakläder · 3D-bord v2 (V3, x 0,4468 y 0,90 bredd 0,35)"; Admin klipper bort parentesen och ordet "v2".

## Detalj (sko, bricka)

| "V" | Vad det betyder tekniskt | Var i koden |
| --- | --- | --- |
| V2 (enda) | `LayerAsset` roll `detail`, bara bild. Scenen placerar den i `lane.composition.details[]` med `kind` **`sko`** eller **`bricka`** på dealerns plan. Skon är standardens enda detalj och står **bakom dealern** (`behind: true`), på x 0,68, y 0,30, bredd 0,44 av planet 1080 × 1920. Brickan är ingen del av standarden, men en scen som har en får behålla den. | `layer-asset-contract.mjs:10–12`; `scene-details.mjs:12`; `registry.mjs:63–68` |

**I Admin:** Material › Detaljer (inget standardmärke). På scenens sida syns detaljen och dess plats.

**I produktionen nu:** inga detaljer. Ingen av de elva scenerna har en sko eller bricka (`composition.details` är tom överallt), trots att standarden har skon.

## Dealer (filmbank, profil, underlag, miljöversion)

| Begrepp | Vad det betyder tekniskt | Var i koden |
| --- | --- | --- |
| Filmbank | En registrerad filmad profil: bordsgeometri, sko, landningar och kortspår som flera dealers delar. **Standard 2** = Astrid 2.0:s gröna film (`kevin-astrid2-99d6447b`), banken nya dealers görs av. **Standard** = PAOW (`kevin-paow-c7138759`), reserven för dealers utan egen profil. Dragan är en tredje bank utan standardbord. Siffran i "Standard 2" är bankens namn, inte en version. | `filmed-profiles/registry.mjs:22–31`, `:78–82` |
| Landningar (`filmedProfile`) | `kind: 'copy'` med `base` = bankens id: geometri, kortspår och tider är bankens, bara klippen är dealerns. `kind: 'measured'`: egen mätning (planet 1080 × 1920 i 24 fps), inga kortspår, ingen filmbank. Utan profil: ärver PAOW, och Admin skriver "Ärver Standard (PAOW)". | `filmed-profiles/studio-profile.mjs:4–9`, `:128–142`; `apps/admin/components/admin/dealer-page.mjs:28` |
| Underlag | Miljöversionens `source`: ett foto eller en tyst video (V3-typerna `dealer-reference`, `dealer-video`). Koden kallar det `dealerVersion` i bindningen. | `media-standard-v3.mjs:5`, `:43–45`, `:89` |
| Miljöversion N | `studioVersions[]` med `standardVersion: 3`, löpnumret `sequence` (= plats i listan, räknas om), `source`, `background`, `table`, `chair`, `framing` och V3-manifest per del. Status är alltid kandidat: ingen godkänns, ingen binder ett spelbord. | `apps/admin/lib/dealers/dealer-studio-versions.mjs:1–2`, `:25`; `apps/admin/components/admin/lib/dealers/dealer-version-status.mjs:5` |

**I Admin:** Scener › **Arkiv** visar miljöversionerna som **V3**-kort med kontrollens ord **Uppmätt**, **Avvikelse** eller **Ej verifierad** (`dealer-studio-status.mjs:8–9`), inte "Kandidat"; det ordet finns kvar bara i texten "Miljöversion N är sparad som kandidat" i Spara och publicera (`dealer-release.mjs:123`). Kortet länkar till `?flik=miljo` på dealerns sida, men den fliken finns inte i nya Admin: adressen leder till dealerns klipp (`old-links.mjs:28`, `:35–38`). Gamla Admins Miljöer-sida listade V3 först (`v3-environments.mjs:5–7`); nya Scener visar scenerna först och Arkivet hopfällt sist.

**I produktionen nu:**

| Dealer | Landningar | Filmbank | Miljöversioner i Arkiv |
| --- | --- | --- | --- |
| Kevin (`kevin-v3`) | copy | Standard (PAOW) | 2 (Kevin · referens, Kevin · stabil vila) |
| Mannen i blått, Arga Clownen, Jakob, Empa | copy | Standard (PAOW) | 0 |
| Vera (`vera-v1`) | copy | Standard (PAOW) | 5 |
| Orbit (`robot`) | copy | Standard (PAOW) | 4 |
| Astrid (`astrid-6`, v6) | measured | ingen | 0 |

Alla elva miljöversioner står som **Ej verifierad**. **Ingen dealer i produktionen kopierar Standard 2**: alla sju kopior bygger på PAOW, och Astrid är egen mätning. Standard 2 finns i dag bara som bank i koden och som bord A:s uppmätta placering hos Vera. Klippen: 632 i registret (506 tillgängliga), varav Astrid 56, Orbit 91 och Vera 78.

## Scen och publicering

| Begrepp | Vad det betyder | Var i koden |
| --- | --- | --- |
| Scen (V2-kort) | `project.lanes[]`: dealer, bakgrund, bord, placering och detaljer. Admin märker *alla* scener V2 ("en scen gjord här"). Kallades V2 när V3-miljöerna byggdes. | `scene-list.mjs:76–84`; `apps/admin/app/admin/scenes/page.tsx:23–24` |
| Följer standarden / Avviker: … | Tre villkor: bordet är filmbankens standardbord i 2048 × 928, bakgrunden följer standarden, bordet står på sin uppmätta plats. Det som brister listas: **bord**, **bakgrund**, **bordets plats** ("Avviker: bord och bordets plats"). | `scene-list.mjs:56–70` |
| Publicering N | Bolagets löpnummer i `operator_packages.package_revision`; varje publicerande ändring höjer det. | [TERMINOLOGI](../TERMINOLOGI.md) avsnitt 6; Partnerportalen `apps/admin/components/partner-appearance.tsx:198`, `:292`, `:297` |
| Senast sparade | Utkastets `revision` (till exempel `studio-e16404c5…`): ett nummer för konflikter, inte för människor. | TERMINOLOGI avsnitt 6 |

**I produktionen nu:** elva scener. Åtta följer standarden (Arga Clownen × 2, Empa, Mannen i blått, Orbit och Vera × 3). **Kevin · Palma** avviker på bakgrund (ingen bakgrund vald), och v6-scenerna **Astrid · Kasinohallen** och **Astrid · Gröna bordet** avviker på bord och bordets plats, eftersom Svarta och Gröna bordet inte är bord A:s bytes fast de har bord A:s mått och alfa. Vilka scener som står vid spelbord och bolagens publiceringsnummer läste jag inte (rapporten använde bara projektets och dealernas läsvägar).

## Kapabilitet

Capability-versionen är det format spelmotorn i drift säger att den kan läsa (`X-Presentation-Capability-Version`, förval 2). Admin skriver ett nytt fält först när motorn annonserar versionen. Den visas aldrig i Admin. Källa: `packages/presentation/capability-contract.mjs` (kommentarerna och nyckeln varje version lägger till; där kommentar saknas är raden tolkad ur nyckelns namn).

| v | Lade till |
| --- | --- |
| 1 | Grundformatet: registrerade dealers, kompositering per klipp |
| 2 | Bolagsägda spelbord (förvalet när ingen version begärs) |
| 3–4 | Sparat dealerregister med vila; vila och dealerhändelser frysta i publiceringen |
| 5–7 | Papperskorg för dealers, arkivera spelbord, arkivera dealer tar med scener och spelbord |
| 8 | Regler för bakgrundens uppspelning |
| 9 | Roulettebord (europeisk, en nolla) |
| 10–11 | Dealerkategorier; papperskorg för material |
| 12 | Genomskinlig media (PNG, VP9) och roulettens klippfack |
| 13–15 | Spelbordets spel låst; kategorier behålls i papperskorgen; roulettens vila och start |
| 16 | Blackjackbordets geometri per bordsgrafik |
| 17 | Inspelat tal med granskad tagning; sexton givvarianter |
| 18 | Komprimering (gzip, brotli) |
| 19–21 | Insatsen under korten; talfack; landnings- och insatsankare |
| 22 | Handpositionerna VILA och REDO i klippen |
| 23 | Spelinställningar som utkast |
| 24 | Bordets uppspelning och slumpad timer på bakgrundsklipp |
| 25–27 | Autoskala; kortvisning per bord och format; responsiva spelknappar |
| 28 | Vilosekvens |
| 29–30 | Bytebundna tidslinjer och större kuvert; tal med eget ljudspår i MP4 |
| 31–32 | Filmens topologi fryst med spelbordet; viloklipp som förslag |
| 33 | Lobbybild per scen (`illustration`) |
| 34–35 | Dealerns egna Landningar frysta; källtagning för påskarvade returer |
| 36 | Permanent radering av material |
| 37 | Publicerat standardutseende |
| 38–39 | Scen och dealer kan pensioneras utan att frysta spelbord går sönder |
| 40 | Bakgrundsupplevelse (rörelseklipp, profil version 3) |
| 41 | Pensionerad presentation |
| 42–43 | Villkor för chattklipp; uppmätta givvarianter |
| 44 | Passning (`sourceFit`) |
| 45 | Tyst gest i talfack |
| 46 | Dealer kommer in / går ut (helscensklipp 16:9) |
| 47 | Lobbymedia (`portrait`) |
| 48 | Kontaktraden (`dealerSplit`) |
| 49 | Panorering |
| 50–51 | Större publicering: kuvert 122 880 och sedan 262 144 tecken, 1 MiB JSON, 100 000 värden |
| 52 | Detaljer (skon) och materialrollen `detail` |
| 53 | Spridning av platserna på dator |
| 54 | Kommer in / går ut på grönskärm genom dealerlagret |
| 55 | Bordsstandarden: sju mobilplatser, relingens kontur, detaljen `bricka` |
| 56 | Panoreringens djup |
| 57 | Detalj bakom dealern (`behind`) |

## v5 och v6: arbetsnamn, inte versioner

Båda är *sätt att skapa* en bakgrund och ett bord. Resultatet laddas upp som vanligt material (V2) och kan få ett V3-manifest; ingenting i koden eller Admin heter v5 eller v6.

| | v5 | v6 |
| --- | --- | --- |
| Var | [tools/miljo-v5/README.md](../../tools/miljo-v5/README.md) (main efter #1175) | `tools/miljo-v6/` på grenen `jakob/claude-v6-astrid-1107`; redovisning i återställningsmappen `2026-11-07/v6/README.md` |
| Hur | Lokal 3D-rendering (three.js) ur ett recept efter förebilden blackjack-studio: rummet ur ett panorama, bordet ur 3D-geometri, samma kamera och ljus | AI-målning (`gpt_image_2_5_flare`) med Jakobs referensbild: en tom kasinohall, och bord A:s form målad om till ett svart och ett grönt bord med bord A:s alfa byte för byte |
| Bakgrund | `bakgrund.png` 1920 × 1440 (Skogen, LA, Vegas): följer standarden; ej uppladdad | Kasinohallen 1920 × 1440: följer standarden, i produktionen |
| Bord | `bord.png` **2305 × 846** med egen kontur: Material skulle säga *Avviker: storleken*, scenen *Avviker: bord och bordets plats* | Svarta bordet och Gröna bordet 2048 × 928: Material säger *Följer standarden*, scenen *Avviker: bord och bordets plats* |
| Placering | `förslag` för Standard 2 och PAOW; manifestet bär en `contour` som V3 inte tillåter | `förslag` för Standard 2 |
| Dealer | Vera passad in för kontroll, ingen ny dealer | Astrid (`astrid-6`) med egen mätning, ingen filmbank |

**Förslag till namn i Admin** (ordlistan: ett namn per sak, inga versionsnummer i materialnamn): materialet heter efter vad det är, "Skogen", "LA", "Vegas", "Kasinohallen", "Svarta bordet", "Gröna bordet". Hur det gjordes visas, om alls, som en tyst rad på kortet: **"Renderad i 3D"** (v5) och **"Målad på bord A"** (v6), mot **"Uppladdad"** för resten. Verktygsmapparna kan heta `tools/miljo-3d/` och `tools/miljo-malad/` när de ändå flyttas; v5 och v6 behöver inte överleva i någon text Jakob läser.

## (a) Vad betyder märket du ser

| Märket | Var | Betyder | Betyder inte |
| --- | --- | --- | --- |
| **V2** (rosa kort) | Material, Scener | Filen eller scenen är gjord i Admin: biblioteket `layerAssets` eller en scen i `project.lanes`. Inget manifest. | Inte "andra versionen av bilden". En ny uppladdning i dag blir V2. |
| **V3** (blått kort) | Material, Scener › Arkiv | Filen kom in via gamla Dealer Studio med ett servermätt V3-manifest, eller är en dealers sparade miljöversion | Inte "nyare" eller "bättre" än V2, och inte godkänd |
| **Följer standarden** (grön) | Material | Bakgrund: bild ≥ 1920 × 1080. Bord: bild i 2048 × 928 | Inte att bordet är bord A eller står rätt |
| **Följer standarden** (grön) | Scener | Bord A på sin uppmätta plats och en bakgrund ≥ 1920 × 1080 | Inte att scenen har skon |
| **Avviker: för liten (minst 1920 × 1080)** | Material, Scener, Sätt vid bord | Bakgrunden skalas upp och blir suddig; spelaren kan inte välja den | |
| **Avviker: storleken / video** | Material | Bordet är inte 2048 × 928, eller bakgrunden är en video | |
| **Avviker: bord** | Scener | Bordet är inte filmbankens standardbord (bord A:s exakta bytes), även om det har rätt mått | Inte att bordet är trasigt |
| **Avviker: bordets plats** | Scener | Bordet står inte där placeringen är uppmätt för dealerns filmbank | |
| **Uppmätt / Avvikelse / Ej verifierad** | Scener › Arkiv | V3-kontrollens sämsta del för en miljöversion | Inget godkännande |
| **Kandidat** | Bara text i Spara och publicera | Miljöversionen är sparad men varken godkänd eller använd | |
| **Publicering N** | Partnerportalen (Admin skriver "Publicerad version N → M") | Bolagets löpnummer för det spelare ser | |

## (b) Förvirrande saker som borde döpas om eller förklaras

1. **V2/V3 på materialkort säger vägen in, inte versionen.** En ny bild blir V2, och samma bild kan stå som både V2 och V3 (bord A tre gånger, Svarta och Gröna bordet två gånger var). Förslag: ta bort V-märket på Material och visa i stället **"Uppmätt för Standard 2"** på det bord vars manifest har en uppmätt placering, annars inget. Slå ihop V2- och V3-kort med samma sha256 till ett kort. (`apps/admin/components/admin/admin-cards.tsx:10–15`, `material-list.mjs:70–75`)
2. **"Följer standarden" betyder olika saker på Material och Scener.** Svarta och Gröna bordet är gröna på Material och orange i sina scener. Förslag: på Material skriv **"Rätt storlek"** för bord, och spara "Följer standarden" för bord A (sha256 = standardbordet). (`appearance-options.mjs:23` mot `scene-list.mjs:60`)
3. **Alla scener är "V2".** Märket säger inget när alla har det, och Scener-sidans förklaring ("V2 är en scen gjord här, V3 en sparad version från dealerns sida") förutsätter att man vet vad dealerns sida var. Förslag: inget märke på scener, och Arkivet får rubriken "Gamla miljöversioner (kan inte användas av spelbord)". (`scenes/page.tsx:24`)
4. **Arkivkortens länk leder fel.** `?flik=miljo` finns inte längre och leder till dealerns klipp. Förslag: gör korten till enbart visning med Ta bort, eller visa versionens delar på en egen sida. (`apps/admin/components/admin/lib/scenes/v3-environments.mjs:17–21`, `old-links.mjs:28`)
5. **Användarguiden beskriver fliken Miljö** (Nytt underlag, Spara ny version, Utgå från denna version), som inte finns i nya Admin. (`apps/admin/docs/README.md:190–218`)
6. **"Standard" och "Standard 2" ser ut som versioner** av samma standard och blandas ihop med V2. Förslag: kalla bankerna efter filmen, **"PAOW"** och **"Astrid 2.0"**, och skriv "standardbanken" bara om den som nya dealers görs av.
7. **Ingen dealer i produktionen använder Standard 2.** Alla sju kopior bygger på PAOW, och dealerns sida säger det inte. Förslag: visa filmbanken på dealerns sida ("Landningar: PAOW").
8. **Admin klipper bort "v2" ur namn.** `displayName` tar bort varje fristående V2/V3, så "3D-bord v2" blir "3D-bord" och "lounge möblerad v2" blir "lounge möblerad", medan "lobbybild v2" och "stol v1" står kvar. (`apps/admin/components/admin/admin-list-view.mjs:23`) Förslag: byt namnen i datat i stället för att klippa i visningen.
9. **"Publicerad version" i Admin, "Publicering N" i Partnerportalen.** Dealerns publiceringsruta säger "Publicerad version 12 → 13". (`apps/admin/components/admin/dealer-publish.tsx:194–195`) Förslag: "Publicering 12 → 13".
10. **"Kandidat" syns inte, men Uppmätt/Avvikelse/Ej verifierad gör det**, på kort som aldrig kan användas. Alla elva står som Ej verifierad. Förslag: ett ord, "Sparad", eller inget märke alls i Arkivet.
11. **Gamla Admins etikett "Äldre (V2)"** lever kvar i det lånade verktygets kit (`apps/admin/components/admin/kit/kit.tsx:85`) medan nya Admin skriver "V2". Förslag: samma ord överallt, eller inget.
12. **Ingen scen har skon**, fast skon är standardens enda detalj, och märket "Följer standarden" kontrollerar inte detaljer. Antingen räknas skon in i märket, eller så förklarar Scener-sidan att skon läggs till separat.
