# Systemkartan: lokal Atlas

**Uppdatera och öppna** med Python 3.10+ och Git:

```text
python tools/atlas.py
```

[`atlas.py`](../atlas.py) ligger i befintliga `tools/` tillsammans med
generatorn; ingen separat `scripts/`-mapp behövs. Skriptet hittar repot från
sin egen plats, så det går också att köra med absolut sökväg från en annan
mapp. Det genererar kartan med strikt ankarkontroll och öppnar den nyskrivna
HTML-filen i standardwebbläsaren. Kör samma kommando för att uppdatera igen.
Det startar ingen server, hämtar inga Git-ändringar och kör inga produkttester.
Ingen databas läses; medieuppgifter kräver explicit underlag enligt nedan.

Alla generatorns argument fungerar även med startskriptet, exempelvis
`--media-observation`, `--environment`, `--output` och `--report`.
En karta med referensfel öppnas för granskning men behåller exitkod 1.
Ogiltiga indata öppnar inte en tidigare, inaktuell karta. Om webbläsaren
inte kan startas skrivs filens sökväg ut för manuell öppning.

Generera utan att öppna webbläsaren:

```text
python tools/system-map.py
python tools/system-map.py --strict-anchors
```

Provsviten behöver även repots pinnade Node och spelpaketets låsta
dev-beroenden. SQL-provet använder PGlite med syntetiska data:

```text
npm --prefix services/game ci --ignore-scripts --include=dev
python -m unittest discover -s test/system-map -v
```

Öppna `.cache/system-map/index.html` i en webbläsare. Filen är fristående;
inga paket, externa typsnitt, CDN:er eller server behövs. GitHub-länkar gör
nätanrop först när du öppnar dem. Lokala länkar öppnar arbetskopian.
Utdata är privat arbetsmaterial och ska inte publiceras som produktvy.

Alternativ utdata måste ligga under repots `.cache/` och sluta med `.html`.
Exit 0 betyder att kartan skrevs utan blockerande fel; varningar kan finnas.
1 betyder att kartan skrevs med referensfel, eller ankare som behöver översyn
i läget `--strict-anchors`; 2 betyder ogiltiga indata och ingen ny karta.
Olösta automatiska referenser redovisas i kartan och är inte i sig ett exitfel.

De befintliga kontrakts- och dokumentationsjobben i CI kör Pythonproven och
generatorn med `--strict-anchors`. Brutna eller tvetydiga ankare stoppar kontrollen.
Ändrade ansvar eller kodankare uppdateras i samma PR som koden;
förbrukade samband tas bort. Kontrollen låser inga produkter, filnamn eller
antal samband och kräver inte att pensionerad implementation återinförs.

### Börja här

Kartan öppnas på fliken **Börja här**: en översikt per yta (gemensamt,
spelet, Admin, Studio, jobbmotorn, tal, presentation, drift och data) med
länkar till README och sakguider. Underlaget är
[overview.json](overview.json) med `schemaVersion: 1` och en lista `areas`;
varje yta har `id`, `label`, `summary` och `links` med `label` + `path`.
Varje `path` är en relativ reposökväg utan ankare, till en fil eller en mapp,
och kontrolleras med samma hjälpare som ansvarstabellens länkar mot Git-revisionen
(HEAD) och arbetskopian; GitHub-länkarna går till samma revision. En saknad
sökväg är ett referensfel (exit 1), ett fel per sökväg med orsaken. Filen måste
vara spårad i revisionen; ogiltig struktur ger exit 2, och en ändrad arbetskopia
märks i vyn. Kartan syns inte på GitHub; [docs/README](../../docs/README.md)
speglar samma översikt, och provet `OverviewMirrorTests` jämför dem. Utan filen
öppnas Överblick.

### Spelkärna och drift

Fliken **Spelkärna & drift** har två illustrerade kartor: V3:s regler,
bordskoordinator, demo-wallet, presentation och overlay; samt webbläsare,
Vercel, Render, Neon och Blob. Välj karta i listan och klicka på en del eller
pil för fil/rad, förklaringen och befintliga provreferenser. Samma sök,
relationsfilter, tangentbordsval och zoom används som i övriga Atlas.

Kartorna byggs från `relations.json`, med `presentation: "illustrated"`.
Varje nod har `runtime`, `isolation`, `description` och en tillåten
`illustration`; varje nod måste ingå i ett samband med kodankare. SVG-formerna
är bara illustrationer. Inga kopior av produktkod eller frysta radnummer
läggs i gränssnittet. Även spårad `vercel.json` och Dockerfiles kan ge
ankare som driftkonfiguration; sekretess- och storleksgränserna gäller även dem.

Flyttade kodrader får nya länkar vid generering. Saknade eller tvetydiga
ankare markerar både pilen och dess delar för granskning och stoppar strikt
kontroll. Uppdatera eller pensionera sambandet tillsammans med kodändringen.
Beskrivningarna är fortfarande handgranskade tolkningar: samma kodrad kan
finnas kvar när beteendet runt den ändras. Ett matchande ankare betyder
varken godkänt beteendetest eller observerad deploy. Befintliga prov visas
som referenser, aldrig som gröna provresultat utan körbevis.

**Isolering har flera betydelser:** den rena regelkärnan är ett kodansvar;
koordinator, wallet och presentationsplan delar spelprocess. Overlayen kör
i spelarens webbläsare även när källfilen ligger under `services/game/public`.
Driftkartan visar repots konfiguration, inte vilka SHA:er som är live.

### Vad betyder varningarna, och kan de vara fel?

Atlas är ett läs- och granskningsverktyg. **Det ersätter varken beteendetester,
CI, säkerhetskontroller eller driftprov**, och visar inte deras körresultat.
Källankare och placeringsavvikelser visas med text och gul/orange varningar;
färgen är inget generellt besked om att produktens logik är rätt eller fel.

| Fynd | Konsekvens |
| --- | --- |
| Saknad filreferens i ansvarstabellen | Referensfel; generatorn ger exit 1. |
| Saknat eller tvetydigt kod-/regelankare | Behöver granskas; exit 1 med `--strict-anchors`, som startskriptet och CI använder. |
| Placeringsavvikelse, okänd filtyp eller olöst automatisk referens | Granskningsunderlag; stoppar inte ensamt genereringen/CI. |
| Möjligt `skip`-/`todo`-villkor i ett prov eller dess beroenden | Atlas håller tillbaka kommandoförslaget; provet tas inte bort ur den riktiga sviten. |

Atlas egna Pythonprov och strikta ankarkontroll körs i kontraktssviten och
dokumentationsjobbet i CI. Övriga test-, bygg- och leveranskontroller fortsätter
via sina befintliga runners. Ett fel i kartans underlag kan alltså stoppa
dess CI-kontroll även om produktkoden är riktig.

Vid misstänkt falsklarm: följ fil/rad och faktisk konsument, jämför med
avsikten i sakguiden och rätta sedan ansvarstabellen, `relations.json`,
`organization.json` eller analyskoden där felet finns. Flyttad kod eller ett
sökmönster som matchar flera rader kan kräva ett nytt, entydigt ankare.
Ta bort ett förbrukat samband; återinför inte pensionerad kod för kartans skull.
Ett parserfel får ett litet reproducerande prov. Kör berörda beteendeprov när
produktkod ändras, samt kartans prov och strikta generering efter kartändringen.
Stäng inte av kontrollen generellt för att få grönt.

Explicita `import type` och `export type` behåller typen på grafkanten och kan
lösas till tillåtna Git-spårade deklarationer. Den nya ersättningen av filändelse
är begränsad till `.mjs` → `.d.mts`; övrig modulupplösning är oförändrad.
En körbar import, sidoeffektsimport, `require` eller dynamisk import får aldrig
lösas enbart till en deklarationsfil. Detta är avgränsad referensanalys, inte
en fullständig TypeScript-kompilator eller kontroll av exporterade typnamn.

Normaliserade mål under `.next` och `node_modules` ligger utanför inventeringen.
Atlas läser inte deras innehåll eller kontrollerar om de finns; detta gäller
även om någon har lagt till dem i Git. Referenserna finns kvar i `unknown[]`
med `boundary: generated-output` respektive `installed-dependency` och
`availability: unknown`. Samma fynd visas som **Ej analyserat** i
`reviewSummary`/Granskning, utan påstående om lyckat bygge eller installation.
En vanlig saknad lokal referens förblir **Behöver granskas**. Ett lägre antal
olösta referenser efter bättre typupplösning är inget bevis för bättre runtime.

Även det omvända är möjligt: en felaktig handskriven tolkning kan ha giltiga
kodankare. Grön kartkontroll bevisar därför inte att tolkningen eller
produktlogiken är korrekt; dynamiska körvägar kan också saknas i kartan.

## Täckning och dokument

**Täckning** inventerar samtliga tillåtna Git-spårade sökvägar, oavsett filtyp,
inklusive `docs/` och alla undermappar. Katalogfiltret är rekursivt och visar
antal filer per katalog. Sök hittar även Markdown, binärer och okända filtyper.
Varje fil har en analysnivå: JS/TS-referenser, dokumentlänkar,
kontrollreferenser eller enbart metadata. Synliga filer + undantagna filer
ska alltid motsvara antalet Git-spårade filer. Procenten avser sökvägar,
inte testtäckning eller hur komplett produktens samband är kartlagda.

Privata/Git-ignorerade eller länkade sökvägar visas bara som sammanräknade
undantag; deras namn och bytes exporteras inte. `.ignore` undantar
innehållsanalys men tillåtna spårade sökvägar finns kvar med bortvalsorsak.
Ospårade filer inventeras inte. Nya filer måste läggas i Git-index före prov.

Markdown läses inom samma sekretess- och storleksgräns. Relativa inline-länkar
och referensdefinitioner ger riktade dokument → filrelationer med radbevis.
Kodblock, inlinekod, HTML-kommentarer och råa HTML-block ger inga dokumentkanter
eller placeringsundantag. Skannern avgränsar råa block med slutmarkör eller
blankrad och maskerar taggar/attribut; vanliga Markdownlänkar före och efter
inlinekommentarer behålls. Ofullständiga taggrader utanför stycken utesluts
konservativt till nästa blankrad och kan därför dölja verkliga länkar där.
Detta är en begränsad skanner, ingen full Markdown-/HTML-/MDX-renderare.
Rubrikankare, autolänkar och dynamiskt byggda länkar analyseras inte;
den befintliga dokumentkontrollen
granskar rubrikankare separat. En dokumentlänk bevisar varken runtimeanvändning
eller att saktexten fortfarande är riktig. Oupplösta mål visas utan rå måltext.

### Placering: modell, förekomst och avvikelse

[organization.json](organization.json) är en liten ändringsbar läsmodell med
ordnade kategorier och placeringsregler. Den ersätter inga produktkontrakt,
CI-regler eller sakguider. Kategorier använder filändelse/sökväg; varje
placeringsregel har ett exakt återkontrollerat källankare. Modellen är
granskarens tolkning av källan, inte en semantisk bevismotor. Ändrad avsikt
uppdaterar regel och sakguide tillsammans; ingen struktur blir permanent låst.

- Dokumentytorna följer [dokumentklassningen](../documentation-paths.mjs).
  Maskinregister och JSON-mallar som dokumentindexet faktiskt länkar till
  återanvänds som undantagsbevis. En databasfil under `docs/` ger avvikelse.
- Testytor och komponentnära tester följer [testguiden](../../test/README.md).
  Runnerbevis och helperundantag hämtas ur de befintliga registren.
- Kontrakt, scheman och policydata får vara samlokaliserade enligt
  [ansvaret i `packages/presentation`](../../packages/presentation/README.md).
  Repoets regeldata följer dokumentindexets befintliga regel-/undantagsingång.

**Täckning** filtrerar kategori, rekursiv katalog, analysnivå och placeringsstatus.
Varje fil visar regelkälla, återfunnet undantag/registrering och konsekvensen
av ett fynd. Status är `match`, `exception`, `deviation`, `uncertain`,
`unclassified` eller `unruled`. Saknad regel är inte en godkänd placering;
oklassificerat innehåll försvinner inte ur rapporten. Kända gränser omfattar
filtyper/namn, inte automatisk bedömning av innehållets syfte. En fil med
missvisande filändelse, dynamiskt testharness eller ny kategorisering kan
kräva mänsklig granskning. Privata undantag har fortsatt inga filnamn i rapporten.

### Återgenerering och rapport till läsande granskare

Generatorn skriver även `.cache/system-map/report.json` med
`reportSchemaVersion: 1`. Rapporten och HTML innehåller samma filtrerade
underlag: Git-SHA, datum, ändrade filer, alla synliga filer/analysnivåer,
placeringsstatus, regelbevis, undantagsantal, dokument-/kodrelationer,
versionskällor och eventuell daterad medieobservation. `--report` väljer en
annan JSON-fil under `.cache/`; observationsfilen kan inte skrivas över.
Vyns **Exportera hela granskningsunderlaget** exporterar samma snapshot.
Externa läsande granskare ska behålla revision, datum, undantag och osäkerheter.

### Granskning och maskinläsbar sammanfattning

Vyn **Granskning** och `report.json.reviewSummary` använder exakt samma
genererade underlag. Tre kategorier prioriteras: `map-error` (fel i kartans
referenser/ankare), `review-needed` (tolkning eller underlag att granska) och
`not-analyzed` (en viss analys, regel eller ett körresultat saknas).
Färg kompletteras med text, kategorifilter och sökning. Välj ett fynd för
fil/rad, bevislänk, befintlig kontrollpåverkan och vägen till konsumenterna.
Noll kartfel är **inte** ett grönt totalbesked om produkten.

Sammanfattningens kontrakt har `schemaVersion: 1`:

| Fält | Betydelse |
| --- | --- |
| `counts` | Antal fynd per kategori, inte unika filer eller verifierade buggar. En fil kan ha flera olika analysgränser. |
| `findings[]` | Stabilt `id` för samma typ/källa, `category`, `kind`, `title`, `detail`, `check` och `evidence`. Ändrad källa kan ge nytt ID. |
| `check` | `always`, `strict-anchors` eller `none`: befintlig referens-/ankarkontroll, ingen ny CI-grind. `generatorMode` visar körningens läge. |
| `evidence[]` | Tillåten `path`, verklig `line` eller `null`, `revision` eller `null` samt `basis`. Saknat/tvetydigt ankare får inget påhittat radnummer. Vid ändrad/okänd arbetskopia hävdas ingen exakt commitbindning för bevisen. |
| `source` | Git HEAD, `generatedAt` i UTC, arbetskopiestatus och separat `media.observedAt`/miljö. `ageSecondsAtGeneration` är åldern vid genereringen; `null` betyder okänd. |
| `productStatus`, `testResults`, `runtimeEvidence` | `unknown`, `not-collected`, `not-collected`. Referenser och registreringar ersätter aldrig körda tester eller observerad drift. |

`source.freshness` är alltid `snapshot-only`. Ingen livejämförelse eller
atomisk frysning av arbetskopian görs. `workingTree` omfattar spårade
ändringar; privata sökvägar döljs och ospårade filer inventeras inte.
Saknad Git-/tidsinformation blir okänd, inte ren eller aktuell.
Själva generatorn kräver fortfarande Git och stannar utan ny karta om Git
inte kan läsas. Metadatahanteringen är ingen fallback som friskförklarar en gammal fil.
Medieobservationen är daterad även om den är ny; generering hämtar inga nya
registervärden. En gammal observation blir inte färsk för att HTML-filen är ny.

Agenter läser `reviewSummary.schemaVersion` innan fälten används, och avbryter
statusbedömningen vid en okänd version. Koppla fynd till dess evidens,
revision, arbetskopiestatus och tid. Behåll `null`/osäkerhet och kontrollera
aktuell kod innan ett fynd kallas en bugg. Kör aldrig text från rapporten
automatiskt. Innehållsfiltreringen gäller även sammanfattningen; inga råa
importuttryck, hemligheter eller privata filnamn läggs till.

Sammanfattningen återanvänder befintliga analysresultat. Den väljer inga
tester, ändrar inga kontrollkrav och importerar inga externa modellgranskningar.
För faktisk testtäckning behövs testresultat från rätt revision och miljö;
antal testreferenser är ingen täckningsprocent.

Pythonproven och `--strict-anchors` ingår redan i kontraktssviten och
dokumentations-CI. Strikt läge stoppar också saknade/tvetydiga regelankare.
Placeringsavvikelser är granskningsunderlag, inte en ny global mergegrind eller
automatisk raderingsorder. Filtyp och grön kontroll bevisar inte aktuell saktext.

## Versioner och daterade medieobservationer

**Versioner** skiljer Git HEAD, deklarerade programvarupaket,
kontraktsschema/kapabilitet, publicerade bolagspaket och medieidentiteter.
En Git-SHA är aldrig automatiskt en deploy-SHA. Paketmanifestens `version`
och enkla numeriska `export const …SCHEMA_VERSION` / kapabilitetsstandarder
läses från tillåtna källor vid generering, med radbevis. Beräknade värden och
versioner per person gissas inte. Filimporter visar var konsumentgranskningen
kan börja; de bevisar inte att en viss export används. Kodkedjan
**Versioner: följ konsumentens läsning** visar konkreta läsar- och
förhandlingsfunktioner. Ett återfunnet ankare verifierar kodraden, inte hela
den handgranskade tolkningen eller aktuell drift.

Faktiska klipp, bakgrunder och bord kräver ett **minimerat, daterat underlag**
från befintliga produktregister. Generatorn gör inga nät- eller DB-anrop:

```text
python tools/system-map.py --strict-anchors --media-observation .cache/atlas-media-observation.json
```

Varje körning återläser Git/arbetskopian och den explicit angivna observationen.
HTML-filen är en snapshot och uppdateras genom samma kommando efter en ny
avgränsad läsning. Utan observation visar vyn **okänt**. Den genererar aldrig
produktposter, läser inte automatiskt gamla cachefiler och startar ingen monitor.
Observationstiden är skild från kartans genereringstid. Inläsning verifierar
format och referenser, inte sanningshalten i producentens uppgifter.

Formatet valideras strikt av [versions.py](versions.py); okända fält, dubbla
nycklar, brutna relationer, fel typer, framtida tider och filer utanför
`.cache/` nekas. Filen får vara högst 2 MB. Tillåtna fält:

| Objekt | Fält och betydelse |
| --- | --- |
| Rot | `schemaVersion: 1`, `observedAt` i UTC (`YYYY-MM-DDTHH:mm:ssZ`), `environment`: `production`, `preview` eller syntetisk `fixture`; `source`, `coverage`, `assets`, `consumers`, `relations` |
| `source` | `kind: neon-readonly-projection`. Antingen `readerPath` under `tools/system-map/`, `readerRevision` = full Git-SHA och `projectionSha256: null`; eller `readerPath: null`, `readerRevision: null` och `projectionSha256` = SHA256 av exakt query/projektion. Producenten ansvarar för källbindningen; queryhash är inte Git-SHA eller liveversion. |
| `coverage` | `operatorIds`, `roomIds`, `assetIds`: explicita tekniska urval. `checkedRelations`: kontrollerade relationstyper. `completeness`: `partial` eller `scoped` inom angivet urval, aldrig global fullständighet. |
| `assets[]` | `key`: unik nyckel endast i snapshoten. `id`: produktens id. `kind`: `video`, `background` eller `table`. `recordRevision`, `projectRevision`, `sha256`: respektive observerat värde eller `null`. En projektändring är inte automatiskt en ny version av varje mediepost. Samma id med olika revision/hash får skilda nycklar. |
| `consumers[]` | `key`, `id`, `operatorId`; `kind`: `published-package`, `room-config` eller `draft`. `packageRevision`: positivt heltal eller `null`. `configVersion`: teknisk revision eller `null`. |
| `relations[]` | `asset` och `consumer` pekar på snapshotnycklar. `kind`: `frozen-package`, `room-config` eller `draft-selection`, måste ingå i `checkedRelations` och stämma med konsumenttypen. |

Tekniska id/revisioner begränsas till 128 tecken (`A–Z`, `a–z`, siffror,
punkt, kolon, bindestreck, understreck). SHA256 är 64 hextecken. Exportera
inga namn/etiketter, adresser, URL:er, sökvägar till media, råa profiler,
bindningspayloads, användardata eller nycklar. Producenten ska projektera
fält före export, inte dumpa råa register och låta HTML-vyn dölja dem.

En kant betyder **observerad registerreferens inom urvalet**. Avsaknad av
kant betyder inte oanvänd. Observerad hash är ingen kontroll av lagrade
bytes, uppspelning eller visuell acceptans. Ändrade bytes kräver ny relevant
acceptans. Ointegrerade versiongrupps-, derivat- och kalibreringsförslag
ingår inte i produktbilden. Uppdateringsvägen återanvänder produktregistret;
snapshoten är privat förbrukningsmaterial, ingen databas eller releasehistorik.

### Avgränsad läsexport från Neon

[`export-observation.mjs`](export-observation.mjs) är ett separat, uttryckligt
CLI-kommando. Kör det från en ren, committad checkout med repots pinnade Node
och befintliga beroenden i `services/game`. HTML-generatorn importerar aldrig
exportören och har ingen databasanslutning, bakgrundsuppdatering eller polling.
Exportören använder befintlig `pg` och produktens validerande avkodare för
frysta presentationer; den skapar inget produktregister.

Den som kör exporten verifierar först Neon-projekt, branch, endpoint, databas och
metadata-scope mot avsedd miljö. [Miljöförteckningen](../../docs/operations/ENVIRONMENT-VARIABLES.md#databasidentiteter-bakom-adresserna)
anger målidentiteterna. Spara det granskade urvalet privat under `.cache/`.
Exempelmall, **ersätt endpoint och id med verifierade värden**:

```json
{"schemaVersion":1,"environment":"preview","hostname":"ep-exempel.eu-central-1.aws.neon.tech",
 "database":"croupier_staging","environmentId":"staging_k06_k07","workspaceId":"croupier",
 "operatorIds":["bolag-id"],"roomIds":["rum-id"]}
```

`operatorIds` och `roomIds` är explicita listor (högst 64 respektive 256),
aldrig jokertecken. Tomma listor betyder enbart nuvarande medie- och lagerregister
i angivet scope. Varje valt spelbord måste tillhöra ett valt bolags senaste publicering.
Målfilen innehåller inga lösenord eller anslutnings-URL:er. Sätt
`CROUPIER_PREVIEW_DATABASE_URL` respektive `CROUPIER_GAME_DATABASE_URL` till
miljöns **approlls**adress i terminalen eller privat `.env.local`, aldrig till
GitHub-secreten med samma namn: den ska efter rollbytet hålla läsrollen, som bara
får `SELECT` på migreringsledgrarna och `operator_packages`, medan exporten även
läser bolag, dokument, medieregister och delade bordskonfigurationer
([databasroller](../../docs/operations/DATABASE-ROLES.md#migreringar-och-readiness-efter-bytet)).
Exporten skriver aldrig ut adressen.

```text
node --env-file=.env.local tools/system-map/export-observation.mjs --environment preview --target .cache/atlas-preview-target.json --output .cache/atlas-preview.json
python tools/system-map.py --strict-anchors --environment preview --media-observation .cache/atlas-preview.json --output .cache/atlas-preview/index.html --report .cache/atlas-preview/report.json
```

Välj `production` och separata mål-/utdatafiler för produktion. Ingen fallback
mellan miljöernas variabler finns. CLI-miljö, målfil, URL-värd/databas och
databasens egen identitet måste stämma. URL:en måste använda Neon-host och TLS;
exporten skriver inte om den. Målfilen är den bindning som den som kör exporten har verifierat,
**inte en automatisk kontroll mot Neons kontrollplan**. Approllen blir inte en
begränsad läsroll. Alla queries körs i en `REPEATABLE READ READ ONLY`-transaktion
med 15 s statement-timeout, 3 s låstimeout och avslutande rollback. Tiden kommer
från transaktionen; anslutningen har 10 s timeout. Committad läsarkod och ren
spårad arbetskopia krävs för `readerRevision`.

| Täckning i exportformat 2 | Exakt innebörd |
| --- | --- |
| Nuvarande register | Alla medieposter utan `deletion` samt projektets bakgrunds-/bordstillgångar i valt environment/workspace. Projekt- och mediepostrevisioner hålls isär. |
| Publiceringar | Senaste publicering per valt bolag och varje äldre publicering som valda spelbord refererar. Den befintliga produktavkodaren validerar det komprimerade presentationskontraktet i minnet; råa profiler, namn och URL:er exporteras inte. |
| Spelbord | Ägarskap från senaste publiceringens egna `rooms`; unika konfigurationer via publiceringens bindning, `shared_table_config_heads` och det lagrade spelbordets `configVersion`. Detta visar lagrade referenser, inte att ett spelbord eller en spelare kör nu. |
| Material på spelbord | Exakta id/hash i konfigurationens `material.media`; bakgrund/bord från den frysta banans **tillåtna lista**. Det senare är inte bevis på renderat val. |
| Utanför | Utkast, obundna historiska paket/konfigurationer, andra scopes, faktisk uppspelning och Blob-bytes. Frånvaro betyder inte oanvänd eller raderbar. |

Format 2 behåller fälten ovan och lägger till strikt validerade `target`
(`environmentId`, `workspaceId`, `database`, hash av endpoint/databas och
`verification: caller-pinned-endpoint-and-scope`) samt `evidence`
(`kind: stored-reference`, `transaction: repeatable-read-read-only`,
`runtimeObserved: false`). `coverage.boundaries` låser de fem täckningsgränserna
ovan; `completeness: scoped` betyder fullständigt **inom just dessa gränser**.
Konsumentens `selections` visar `latest-package`/`room-bound-package` eller
`package-binding`/`config-head`/`persisted-room`. Gamla format-1-underlag behåller
sin befintliga innebörd. Format 2 kräver explicit `--environment` även vid
HTML-generering; saknad eller fel miljö avvisas innan tidigare HTML/rapport skrivs.

Överskriden radgräns (5 000 poster/objekt, 15 000 relationer), saknat begärt
scope/paket/rum/konfiguration, fel hash eller ogiltigt presentationskontrakt
avbryter hela exporten. Saknad eller icke-listformad rumauktoritet i ett valt
bolags senaste paket ger `atlas_export_room_authority_unavailable`, även om
gamla `administration.rooms` finns kvar. En tom `rooms`-lista ger inga spelbord.
Äldre mediepaket behöver däremot inga egna spelbord när konfigurationerna har
bundits genom giltig aktuell rumauktoritet. Ingen tyst trunkering eller
partiell ersättning görs.
Endast en observation för samma miljö får ersättas, atomiskt under `.cache/`,
högst 2 MB och utan länkade sökvägar. En rapport eller målfil är ingen giltig
ersättningsfil. SQL testar inte auth-/RLS-policy, nät/TLS, Blob-tillgänglighet,
deploy eller mänsklig AV-acceptans; sådana livekontroller är separata steg.

## Kretslopp

Ett kommando: `python tools/atlas.py --check` kör först kretsloppets läsande
kontroller (`node tools/check-all.mjs`, som skriver `.cache/check-all/report.json`,
`report.md` och `summary.txt`) och bygger sedan kartan med utfallet inbakat;
`--no-open` låter webbläsaren vara. Utan `--check` visar kartan den senast
sparade rapporten. Varningar stoppar inte kartan; en kontroll som inte kunde
köras ger exitkod 1 efter att kartan ändå skrivits.

Kodkedjan **Kretslopp: register → kontroll → varning** byggs av
[kretslopp.py](kretslopp.py) ur `tools/kretslopp-policy.json` och rapporten.
Noderna är registren, kontrollerna, rapporten och Atlas; varje kontroll visar
senaste utfall (inga varningar, antal varningar, hoppad med skälet *verktyget
saknas* eller *körs bara lokalt*, *rapporten kunde inte läsas*, kunde inte köras)
eller **ingen körning** när rapporten saknas, med knappar till verktyget och
registren. En JSON-rapport utan sitt kontrakt (policyns `format` och `expects`:
`schemaVersion` och listor) blir varningen `unreadable` och räknas som en
kontroll som inte kunde köras (exitkod 1): utfallet är okänt, aldrig grönt.
Samma kort finns överst i **Prov & kontroller**, och **Granskning** får fynden
`kretslopp-not-run`, `kretslopp-warnings`, `kretslopp-failed` (kontroller som
avbröts) och `kretslopp-stale` (rapporten skrevs på en annan revision än kartan).
En graf i `relations.json` med samma id som en genererad graf (`kretslopp`,
`environments`) är ett kartfel; den genererade läggs inte till.
Atlas kör inga kontroller själv, återskapar inga varningar och friskförklarar
ingen gammal rapport. Regeln står i [START-HERE](../../START-HERE.md#så-håller-sig-repot-rent).

### Miljöer och brancher

Kodkedjan **Miljöer: branch → Vercel → Render → Neon → Blob** byggs av
[environments.py](environments.py). Brancherna läses ur den lokala kopian av
`origin` (`git for-each-ref`, ingen hämtning) och får ägare från
`inbox/people.json` (personens `branch`, eller personens namn som del av
branchnamnet, som `codex/kevin-*`) och `tools/repository-policy.json`
(`environmentBranches`). En branch utan match blir fyndet `branch-owner-unknown`
i **Granskning**. Varje ägare är en nod med sin branchlista.

Miljöernas koppling, Blob-räkningarna och teamets lager kommer från den sparade
rapportens post för kontrollen `environments` (`tools/check-environments.mjs`, som
`tools/check-all.mjs` kör när filen finns och sparar under `checks[].data`).
Atlas läser detta kontrakt, och allt som saknas visas som **okänt**:

```json
{"schemaVersion": 1, "warnings": [],
 "environments": [{"id": "production", "label": "Produktion", "branch": "main",
   "vercel": {"project": "scoutgaming", "domain": "www.scoutgaming.tech", "projectId": "prj_…"},
   "render": [{"service": "croupier-v3", "host": "croupier-v3.onrender.com", "serviceId": "srv-…"}],
   "neon": {"project": "croupier-production", "branch": "br-…", "database": "scoutgaming_main", "projectId": "…"},
   "blob": {"store": "scoutgaming-main-media", "storeId": "store_…", "size": 1283541464, "count": 1130,
            "region": "arn1", "projects": ["scoutgaming"], "registryPaths": 2, "registryFound": 2,
            "objects": 1130, "bytes": 1283541464, "roles": {"dealers": {"objects": 310, "bytes": 600000000}},
            "dealers": {"kevin-v3": {"objects": 250, "bytes": 400000000}},
            "outside": {"objects": 7, "bytes": 1000, "examples": ["old/x.bin"]}}}],
 "branches": [{"name": "main", "owner": "jakob", "environment": "production"}],
 "stores": [{"id": "store_…", "name": "scoutgaming-main-media", "type": "blob", "region": "arn1", "size": 1283541464,
             "count": 1130, "projects": [{"projectId": "prj_…", "name": "scoutgaming"}], "environment": "production"}]}
```

`render` får vara ett objekt eller en lista. `size`/`count` är lagrets storlek
och antal objekt enligt Vercels lagerlista, `projects` de kopplade projekten;
`registryPaths`/`registryFound` är hur många av `media/blob-index.json`:s
sökvägar miljökontrollen hittade med registrets storlek; `objects`/`bytes`,
`roles` (per toppnivåroll under `croupier/media/`, `game` och `site` per steg som
`game/runtime`, i kontrollens visningsordning som Atlas behåller), `dealers` (per dealer-id) och
`outside` (utanför sökvägskontraktet, med högst tre exempelsökvägar) är
listningens räkningar när miljöns Blob-token fanns. De äldre fälten
`files`/`folders`/`observedAt`/`source` (Vercel CLI-räkning) visas om de finns.
Blob-noden visar storlek, antal objekt, kopplat projekt och roll-raderna i
detaljpanelen. `stores` är teamets alla lager: ett lager vars `environment` är en
miljö i rapporten visas på miljöns rad (en integrationspost vid Neon-noden), ett
lager utan miljö får en egen nod under miljöerna i Blob-kolumnen (okänt lager), och
ett lager för en miljö som rapporten inte tar med (en körning med `--environment`)
får en egen nod märkt med miljön, inte som okänt lager.
Övriga fält som kontrollen skriver (commit, roller) visas inte i grafen men får
finnas.

Vyns `state` säger varför miljödata finns eller saknas, och `stateNote` säger
det i klartext: `read`, `not-run` (ingen sparad körning), `missing` (verktyget
saknas i arbetskopian), `skipped-local` (kontrollen körs bara lokalt och
rapporten kom från CI), `unreadable` (verktyget svarade utan sitt kontrakt) och
`failed` (kunde inte köras). De tre första ger fyndet `environments-unknown`
(inte analyserat) i **Granskning**, de två sista `environments-unreadable`
(granskning behövs).
Inget i vyn bevisar deploy, driftstatus eller att en branch är mergad.

## Aktuella läsarvägar och livscykellås

Grafen **Anrop och data** visar driftens anrop: Admin, Partnerportalen och lobbyn (`apps/admin`), spelstarten
(`apps/web`), Studio med Ny dealer (`apps/studio`, `/studio`), spelmotorn, jobbmotorn (`services/studio-worker`),
Director och Gateway mot Neon och Blob. Studio köar jobb genom Admins jobb-API (`/admin-app/api/jobs`); jobbmotorn hämtar
dem ur kön i Neon, skriver under `croupier/jobs/` och anropar Admin bara för snabbjobbets import. **Appar och delade bibliotek**
visar importerna till `packages/*`, bland annat `packages/navigation` och spelslumpen `packages/game-rng`.

**Täckning.** Varje mapp under `apps/`, `services/` och `packages/` har en nod i grafen **Appar och delade bibliotek**
(`shared`) som ingår i minst ett samband med kodankare; en nod i en undermapp täcker mappen (`services/openclaw/lab`).
[`test_shared_coverage.py`](../../test/system-map/test_shared_coverage.py) läser mapparna ur Git och fäller när en ny
app, tjänst eller ett nytt paket saknar nod. En mapp som avsiktligt saknar nod registreras med motivering i provets
`EXCEPTIONS`; ett undantag för en mapp som inte finns eller redan har nod fäller också.

Grafen **Lagers livscykel och delad skrivgrind** följer serverstödet för arkiverade
bakgrunds-/bordslager: plan/revision → pending → Blob → deleted. Paketwriter och
repository delar lås och kontrollerar tombstones. Det stänger inte automatiskt
spelbord, tar inte bort frysta publiceringar och bevisar ingen genomförd dataradering.
Kodankare och befintliga prov är läsarvägar; deploy och faktisk radering kräver
sina egna aktuella bevis. Godkända mediatyper följer lagerkontraktet; en
generisk kodkedja bevisar inte att varje konsument eller typgrind är uppdaterad.

## Housekeeping

Atlas skriver bara regenererbar utdata till `.cache/system-map`; den får raderas när
som helst. Vilka lokala mappar agenter använder och när de tas bort står i
[START-HERE](../../START-HERE.md#lokala-mappar). Material som inte kan återskapas hör
till återställningsmappen bredvid huvudcheckouten,
`<förälder-till-repot>/scoutgaming-recovery/<datum>/`, enligt
[resursreglerna](../../AGENTS.md#lokala-resurser-och-privat-material).

`retention-archive.mjs` kräver en uttrycklig checkout-relativ `--data-dir` och
begränsar urvalet till dess `history`/`observations`. Utan `--apply` visar det
förslaget; arkivering och återställning kräver ett aktivt val. Policyn gäller inte
`.cache`, handoffs, worktrees eller produktens Neon-/Blob-data. Hookens
`retention-archive`-registrering kör verktygets prov, inte automatisk arkivering.

## Underlag och underhåll

### Från vald koppling till prov och kontroll

Välj en pil i **Kodkedjor** och öppna dess berörda filer. Filvyn visar
direkta konsumenter, beroenden och testimporter. En import från ett prov är
en sökingång; HTTP-, browser-, data- och byggvägar kan finnas utan sådan kant.
Frånvaro i kartan betyder aldrig död kod eller saknad beteendetäckning.

**Prov & kontroller** samlar befintliga provreferenser med spårade agentregler,
Git-hookar, GitHub-workflows, utvalda leveransverktyg och ignoreringsfiler.
Sök fungerar även på dessa filer. Välj fil eller pil för riktning och radbevis.
Dokumenthänvisningar och literala sökvägar märks separat från JS/TS-importer;
de bevisar inte exekvering, körordning eller fullständig kontrolltäckning.

Provregistreringar läses ur `.githooks/pre-commit-full`. Endast kända former
av `run_node_tests`, direkta `run_check … node <provfil>` och Python unittest
discover blir kommandon. Registrerade globbar matchas mot tillåtna spårade
provfiler. Ett riktat Node-kommando har samma runner men vald fil och två
testarbetare; hela svitens befintliga kommando finns separat. Filnamn ensamt
ger aldrig ett körkommando. Radbevis visar både registrering och, för Node
test-runnern, dess definition. Ett prov som kontrollerar en registrering är
ett annat bevis än registreringen själv.

Motorsvitens HTTP-prov och filer som refererar till browser-fixturen får
inga kopierbara vanliga Node-/hookkommandon: de kan annars lyckas genom att
hoppa över proven. Vyn visar det särskilda harnesskravet och återfunna
radbevis i registret, provfilen och CI. Atlas väljer inte PostgreSQL-binärer,
laddar inte ned en driver och sätter inga miljövariabler. Detta är kända
förutsättningar, ingen fullständig analys av alla möjliga skip-villkor.

Dessutom hålls kommandon tillbaka när den lexikala analysen hittar möjliga
`skip`-/`todo`-villkor i provfilen eller dess statiskt upplösta JS/TS-beroenden.
Det fångar exempelvis PostgreSQL-konfiguration, plattformskrav och opt-in i
hjälpare utan en lista över särskilda provfilnamn. Vyn visar villkorets rad,
identifierade miljövariabelnamn/plattformsläsningar och importkedjans radbevis;
inga värden läses. Kommentarer och strängar räknas inte som villkor. Urvalet
är avsiktligt försiktigt och kan kräva manuell granskning även när ett villkor
inte skulle köras. Olösta/dynamiska beroenden och godtycklig kontrollkod kan
fortfarande dölja förutsättningar; kommandoförslagen är inte komplett verifiering.
Om något registrerat prov i en svit har sådana villkor hålls även svitens
vanliga hookkommando tillbaka; andra prov kan fortfarande få riktade kommandon.

Kommandona kan markeras och kopieras. **Atlas kör inga kommandon.** Kontrollera
paketversion, beroenden och isolerad provmiljö i svitens dokumentation före
manuell körning. Ett framtida körgränssnitt behöver separat utformning för
avgränsning, miljö, behörighet och resultat; den lokala HTML-filen har ingen
sådan backend och visar inga påhittade provresultat.

Ignorevyn visar regler i filordning och respektive verktygs innebörd, inte
innehåll eller matchlistor från ignorerade filer. `.gitignore` styr normalt
oregistrerade Gitfiler, `.ignore` textsökning, `.cursorignore` Cursors AI-åtkomst
och `.dockerignore` byggkontext. Dessa är olika gränser och inga OS-behörigheter.
Personliga `.codex`-/`.claude`-inställningar, `.env`, cache och privata arkiv
inventeras inte. Det är alltså inte en karta över alla lokala agentinställningar.

### Leveranskontroller

Atlas-grafen **Leverans och verifiering** följer dessa körbara samband:

```text
CI-klassificerare → jobbmatris → svitregistret → beteendeprov
Git-event/objekt → storleksgrind
exakt PR-head + testad bas + aktuell main → mergegrind
```

[CI-klassificeraren](../ci-changes.mjs) väljer fem ben i full scope.
Studios prov körs ensamma i två parallella halvor (`studio-a`, `studio-b`); Admin och contracts kör på databasbenet.
CSS och OpenClaw-deploy behåller två ben och samma sviter som tidigare:
Studio/Admin/contracts samt access/presentation. Provfiler och upptäckt kommer
fortsatt från [svitregistret](../../.githooks/pre-commit-full); bygg-, PostgreSQL-,
policy- och talsteg följer sina sviter. [Urvalsproven](../../test/delivery/ci-changes.mjs)
kontrollerar partitionen, stegens ägare och fallback vid okända indata.
Omfördelningen är inte i sig en uppmätt tidsvinst. Jämför CI:s jobbtider och
grupptider på jämförbara körningar; lokala Git-fixturprov mäter inte denna effekt.

[Storleksgrinden](../check-repo-limits.mjs) läser Git-objekt: dokument har den
generella gränsen 1 MiB, med exakt krympande undantagslista. Push och CI granskar
även mellanliggande objekt; ett raderat stort mellanobjekt försvinner inte ur
kontrollen. Nya/växande mediebinärer och okända eventintervall stoppas fortsatt.

[Mergegrinden](../merge-pr.mjs) nekar samma ändrade fil och kod/kod i samma
paketrot när main har flyttat sedan testad bas. Den skyddar integration som
PR:ens CI ännu inte har provat. Dokument/kod kan passera först efter den
betrodda kontrollen av det kombinerade trädet, bunden till full main- och head-SHA.
Ingen ny kod/kod-lättnad har belagts: Atlas saknar fullständig upplösning av
dynamiska imports, HTTP/SQL, filinläsning och gemensamt tillstånd. Använd därför
normal uppdatering från main och ny CI vid paketöverlapp; en utebliven grafkant
är inget oberoendebevis.

### Kartans källor

- `START-HERE.md`, avsnitt Systemkarta: fyra tabellkolumner anger ansvar,
  kodingångar, drift/data och beteenden att verifiera. Uppdatera sakunderlaget
  där när kontraktet ändras. Markdownlänkar verifieras som Git-spårade sökvägar.
- `overview.json`: startvyn **Börja här**, se ovan.
- `relations.json`: det obligatoriska manifestet för handgranskade kedjor, med
  `version: 1` och en `graphs`-lista. Saknad fil eller ogiltig struktur ger exit 2
  utan ny karta. Varje graf har ett unikt `id` samt `title`, `category`, `nodes` och `edges`;
  `note` är valfri text. En nod har `id`, `label`, `place`,
  `col` och `row`. En riktad kant har `id`, `source`, `target`, `kind`, `label`,
  `explanation`, `conditional` och minst ett `evidence` med `path` + `match`.
  `match` är en granskad kodrad. Generatorn söker exakt efter den med yttre
  blanksteg borttagna; en enda träff krävs. Raden flyttas automatiskt när kod
  läggs före den. Noll eller flera träffar ger **behöver översyn**, inget
  påhittat radnummer, commitlänk eller aktuellt bevis. Vanlig generering ger en
  tydlig varning och exit 0 om inga andra fel finns; `--strict-anchors` ger exit 1.
  Dokumentations-CI och fullsvitens kontraktskontroll använder `--strict-anchors`:
  brutna kodankare ska rättas eller pensioneras tillsammans med ändringen.
  Återinför inte borttagen produktkod för att bevara en förbrukad relation.
  Även beteendeneutrala citatteckensändringar kan bryta den exakta matchningen.
  Granska innebörden innan ankaret uppdateras.
  Nod- och kant-id är unika inom grafen; kanter måste peka på dess noder.
  Ett bevis får ha `symbol`, ett handgranskat funktions-/symbolnamn som
  orientering. Radmatchningen verifierar inte namnuppslagning eller bindning.
  `col` och `row` är heltal och `conditional` en boolesk flagga. Tomma eller
  saknade `evidence` godtas inte. Förbrukade samband och grafer får tas bort;
  valideringen kräver inga bestämda namn eller antal.
- `graph.py`: inventering och begränsad lexikal JS/TS-parser. Git-spårade
  filer i arbetskopian används; nya ospårade filer ingår inte. `.ignore`,
  `.gitignore`, privata mappar och symlänkar utesluts före filinnehåll läses.
  Ändrade filer markeras och får inte länkar som hävdar oförändrad HEAD.
- `controls.py`: avgränsad läsning av spårade kontrollfiler inom samma
  sekretess-/ignoregräns. Agentregler (`AGENTS.md`, `CLAUDE.md`, Copilot och
  `.cursor/rules/*.mdc`), `.githooks`, GitHub YAML och uttryckligen angivna
  leveransverktyg analyseras för literala sökvägar. Samma underlag tillåter
  handgranskade exakta ankare direkt i YAML och hookar. Ignorefiler exporterar
  sina regler, övriga kontrollfiler bara sökväg/rad, aldrig källtextutdrag.
- `catalogue.py`: fullständig tillåten filinventering och begränsad
  Markdown-länkanalys. `versions.py`: källdeklarationer och strikt
  validering av ett explicit minimerat medieunderlag.
- `organization.py` och `organization.json`: källbelagd placeringsmodell,
  förekomst och återanvända undantags-/registreringsbevis.
- `template.html`, `style.css`, `app.js`: lokal vy. All data bäddas in med
  säker JSON-kodning; godtyckliga källtextutdrag och olösta uttryck exporteras
  inte. UI-text från dokument/manifest ska alltid vara escaped/textContent.

Granska `relations.json` som kod: lägg inga nycklar, användarvärden eller
privata strängar i `match`. Manifestet lagras i Git. Ursprungliga samband
kommer från den tidigare lokala sambandskartan, men dess gamla SHA och
radnummer återanvänds inte som aktuella bevis.

## Omfång och bevisnivåer

| Underlag | Vad kartan visar | Vad det inte bevisar |
| --- | --- | --- |
| Ansvarstabell | Ansvar/kontrakt → kodingångar och dokumenterade provkrav | Att prov körts eller att alla krav har prov |
| Handgranskat samband | Import, anrop, HTTP/WS eller data med återfunna kodankare | Att anropet verkligen körs, aktuell flagga eller driftacceptans |
| Automatisk JS/TS-referens | Import/export-from, literal `import()` och `require()` → fil | Full AST, bindning, transitive anrop, runtime- eller testtäckning |
| Testområde | En test-/stödfil importerar en fil; `fixtures`/`helpers` märks stöd | Ett relevant beteendeprov, körbar testfil eller godkänt provresultat |
| Kontrollreferens | Literal sökväg/dokumentlänk i utvald kontrollfil med fil/rad | Full shell-/YAML-semantik, aktiva GitHub-inställningar eller genomförd kontroll |
| Provregistrering | Spårad provfil matchar känd registrering och runner i befintligt svitregister | Att provmiljön är redo, provet körts eller beteendet täcks |
| Övrig kod/config och filtrerade importmål | Spårade sökvägar, bortvalsorsak och inkommande import från analyserad JS/TS | Lästa bytes, analyserade utgående samband eller runtimeanvändning för målfilen |

JS/TS-analysen omfattar `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`
och `.cts` under `apps/`, `packages/`, `services/`, `test/`, `tools/`, `ops/`.
Filer över 1 MB, binära och icke UTF-8-filer hoppas över och räknas.
Övrig kod/config inventeras som sökvägar utan att innehållet analyseras.
`.ignore` filtrerar innehållsanalys, inte spårad existens: ett importerat
JSON-manifest kan visas som nod med inkommande kant och bortvalsorsak utan
att dess bytes läses. Samma innehållsfilter gäller alias-/paketkonfiguration
och kontrollfiler. Git-ignorerade filer, privata mappar, ospårade filer och
symlänkar undantas fortsatt från kartan. Binära importmål kan visas med
enbart spårad sökväg. GEMINI och Windsurfs spårade regler ingår i Agentregler;
det bevisar inte att en viss agentsession faktiskt har läst dem.

Parsern hoppar över kommentarer, strängar, regex och mallsträngars innehåll.
Detta är avsiktligt en begränsad lexikal inventering, inte en JS-kompilator.
Beräknade imports, escapes, URL-specifikationer, JSONC/ärvda tsconfig-alias,
villkorade paketexports och mål utanför den tillåtna inventeringen kan förbli olösta.
`require` kan vara ombundet lokalt. Externa/inbyggda paket räknas separat.
Frånvaro av statisk kant betyder **aldrig död kod**.

För varje ändrat ansvar: granska dess dokumenterade beteenden, följ riktiga
testkonsumenter och komplettera relevanta beteendeprov i deras befintliga svit.
Lägg inte till tester enbart för att öka kartans referensantal.

## Kontrollera en kartändring

Kör Pythonproven ovan och generera mot aktuell arbetskopia. Öppna översikt,
kodkedja, kodnät och prov/kontroller; prova sök, filgranne, en riktad kant,
relationstyp, zoom/pan och Anpassa. Kontrollera läsbarhet på smal skärm.
Öppna även Täckning med en djup dokumentmapp och Versioner både utan
underlag och med en syntetisk observation med flera revisioner av samma id.
Kontrollera mediepost → konsument → mediepost, full hash och okända fält.
Kontrollera även att SVG-ytan fyller kartans behållare: en sida utan
horisontellt överflöde kan ändå få fel zoom om själva ritytan är för låg.
Provsviten använder egna tillfälliga Git-repon under `.cache/system-map-tests`;
den läser ingen produktdatabas och anropar inga externa tjänster.
DOM-provet kör det genererade JavaScript-gränssnittet mot en liten DOM-dubbel:
klick, filter, källvägar, rapportexport och tillgång/konsument-navigering.
Det är funktionell interaktionskontroll, ingen verklig browser-/layoutacceptans.
