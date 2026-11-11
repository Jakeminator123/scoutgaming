# Dealerkedjan: från foto till dealer i spelet

Sakguide för hur en ny dealer skapas: vilka modeller som anropas, vilka format och kontroller som gäller och vad det kostar. Skriven för Jakob (produktägare) med fil:rad för den agent som ska vidare. Jakobs beställning 7 november 2026.

Texten är kontrollerad mot koden på grenen `jakob/claude-samling-17-1107` (edc0f63e2). Det som **bara finns på grenarna Samling 16/17** och inte i `main` är märkt **(gren)**. Allt annat finns i `main`. Radnummer gäller den commiten; sök på namnet om raden flyttat.

Mer detaljer: [jobbmotorns guide](../../services/studio-worker/README.md) (avsnitten Snabbjobbet, Snabbläget och Tal), [runtimeguiden](PRESENTATION-RUNTIME.md) (hur spelet spelar upp klippen) och [ordlistan](../TERMINOLOGI.md#8-jobb). Atlas har kodkedjan **Dealerkedjan: foto → dealer i spelet** (`python tools/atlas.py`, fliken Kodkedjor).

## Kort version

1. Du laddar upp ett foto (och/eller skriver en beskrivning) på **Ny dealer** (`/studio/snabb`).
2. Du väljer *omfattning*: **Grund** (det spelet behöver) eller **Utökad** (förval: Grund plus fler vilor, väntbitar och tal-kroppen). Planen räknar ut kostnaden för båda och kontrollerar att allt finns. Gratis.
3. Utan foto målar **gen4_image** ett porträtt. Med foto används fotot.
4. **gpt_image_2_5_flare** målar *referensbilden*: din person i filmbankens pose, vid bordet, på grön bakgrund.
5. Referensbilden mäts mot filmbanken. Ligger den fel flyttas och skalas den gratis; går det inte målas en ny (högst sex).
6. **aleph2** flyttar referensbildens utseende in i filmbankens rörelser, ett *block* i taget (tio block i Standard 2). Det är givklippen.
7. Efterarbetet (gratis) gör det gröna jämnt, klipper blocken till 38 givklipp och mäter varje klipp. Ett klipp som glider rättas upp till 24 px. Varje godkänt klipp börjar och slutar sedan exakt i dealerns *ankarbild* för sin pose **(gren)**.
8. **wan3** gör resten ur dealerns vilobild: grundloopen (andas), vilovarianter, den tysta gesten, tal-kroppen, väntbitar **(gren)** och till och från bord, som visar hela dealerns figur och låses i ett helfigur-ankare (**gpt_image_2_5_flare**, dealern stående) **(gren)**.
9. Leveransen mäts mot spelets regler och läggs i Admin som en ny dealer med klippkarta, Landningar och lobbymedia.
10. Talet görs efteråt med **Sätt upp tal** i Admin: dealerns egen GPU-plats hos RunPod, talbanken och replikerna, där **ElevenLabs** ger rösten och **MuseTalk** munnen. Varje tagning godkänns automatiskt och blir standard i sitt talfack.
11. **Sätt vid bord** i Admin gör scenen med standardbordet och spelbordet. Publicering är alltid ett eget steg.

En dealer tar 40–75 minuter (`SNABB_TID` i `services/studio-worker/kinds/snabb.mjs:46`) och kostar högst cirka 3 500 credits med Utökad och cirka 2 000 med Grund, alltså cirka 35 respektive 20 USD (se [Vad kostar en dealer](#vad-kostar-en-dealer)). En Grund-dealer fylls på till Utökad i efterhand för högst 900.

## Ord som används här

| Ord | Betyder |
| --- | --- |
| Filmbank | En inspelad dealer på grön skärm vars *rörelser* alla nya dealers lånar: händer, kort, sko och tider. Standard 2 (Astrid 2.0:s gröna film) och Standard (PAOW). Bankens rörelser ger Landningarna, alltså var korten hamnar. |
| Block | En bit av filmbanken som skickas till aleph2 i ett anrop: 3–5 s i Standard 2, 7–10 s i PAOW. Ett block innehåller flera klipp (till exempel giv till plats 2 med varianterna `-i`, `-v`, `-iv`). |
| VILA och REDO | Dealerns två viloställningar. VILA: händerna vilar på bordskanten. REDO: handen vid skon, redo att dra ett kort. Varje klipp börjar och slutar i en av dem, så att klippen kan skarvas. |
| Reling | Bordskantens överkant. I filmbanken ligger den på rad 737 av bildens 1920 rader. Det är kedjans viktigaste mätpunkt: allt mäts mot den. |
| Referensbild | En stillbild av den nya dealern i bankens VILA-pose. Allt utseende i givklippen kommer härifrån. |
| Ankarbild | Dealerns bild för en pose, VILA eller REDO, som varje klipp börjar och slutar i (Emils och Kevins *startbild*). Det referensbilden blir när den binder: VILA-ankaret är referensbilden som aleph2 ritar den i block_01:s första ruta, REDO-ankaret dealerns egen bästa REDO-ruta. Filerna `ankare/<namn>_vila.png` och `_redo.png` **(gren)**. |
| Nyckelbild | Ankarbilden (eller referensbilden) placerad vid en posgräns i ett aleph2-anrop: en bild som modellen ska träffa vid en viss tidpunkt i klippet, så att posen hålls. |
| Nyckel (grönnyckel) | Spelet tar bort det gröna och lägger dealern över bakgrunden (`keyAlpha`). Mörka pixlar tas aldrig bort, hur gröna de än är ([runtimeguiden](PRESENTATION-RUNTIME.md#spelbild-och-lager)). |
| Passning | Hur mycket ett klipp ska skalas och flyttas för att dealern ska ligga exakt som i grundloopen. Mäts per klipp. |
| Grund och Utökad | Klippnivåerna: hur mycket av dealerns klippserie som görs ([klippnivåerna](#klippnivåerna-grund-och-utökad)). Varje fack är *nödvändigt* (Grund), *substantiellt* (rekommenderat, Utökad) eller *rekreationellt* (en valfri variant som ingen nivå planerar). |
| Credit | Runways betalenhet. 1 credit = 0,01 USD. |
| crf | Kvalitetsinställning vid videokodning. Lägre = skarpare och större fil. 16 är mycket hög kvalitet. |
| B-rutor | Rutor som kodas med hjälp av rutor *efter* sig. Sparar plats men gör filen svårare att spola i exakt; därför kodar kedjan oftast utan dem (`-bf 0`). |
| Seed | Slumptalet en modell startar från. Samma seed och samma indata ger nästan samma resultat. |

## Steg för steg

Kedjan är ett jobb per steg i Admins jobbkö. Stegen heter *Kontroll och kostnad*, *Porträtt*, *Dealerns klipp*, *Klippkartan* och *Dealern i Admin* på sidan. Jobbmotorn (Render `scoutgaming-studio-worker`) kör dem; ett steg startar först när det före lyckats.

### 1. Foto och beskrivning

Sidan `/studio/snabb` skickar namn, beskrivning och foto (JPEG eller PNG, högst 4 MB). Admin sparar fotot i jobbets mapp i privat Blob och köar planen (`apps/admin/lib/snabb-api.mjs:221-238`). Saknas klädsel i beskrivningen får dealern *vit skjorta och svart väst* (`SNABB_KLADSEL`, `services/studio-worker/kinds/snabb.mjs:41`).

### 2. Planen (gratis)

Planen listar varje jobb, modell och pris innan något betalt skickas (`services/studio-worker/pipelines/snabblage/lib/planera.mjs:125-265`). Den väljer filmbanken (Standard 2 för nya kedjor, `STANDARD_FILMBANK` i `lib/kostnad.mjs:36`), planerar bara klippnivåns jobb och prövar det importen kommer att kräva. Saknas något kan kedjan inte startas. *Skapa dealern* köar sedan resten med ett kostnadstak (se [Kontrollerna](#kontrollerna)).

#### Klippnivåerna Grund och Utökad

Nivåerna är data i `packages/presentation/contracts/clip-tiers.mjs` (`CLIP_TIER_SLOTS`, `CLIP_TIER_PLAN`), som planen, kedjans API, omgörningen och Admins karta läser. Varje fack har en nivå (den lägsta som planerar det) och ett slag:

| Fack | Slag | Grund | Utökad |
| --- | --- | :---: | :---: |
| Grundloopen; de tio givblocken (plats 1–7 och dealerns, `-i`/`-v`/`-iv` ur samma block); dolt kort och vändning; skon; den tysta gesten; till och från bord i helfigur | nödvändig | ja | ja |
| Fabrikens vila *rör händerna* (ur blocken, gratis) | rekreationell | ja | ja |
| Vilovarianterna blinkar och kliar sig; väntbitarna 1–3; tal-kroppen | substantiell (rekommenderad) | – | ja |
| Fler kandidater: två i stället för en per del i till och från bord | | – | ja |
| Vilovarianterna blick, nickar och ler | rekreationell (valfri) | – | – (bara omgörning) |

Grund behåller två kandidater för grundloopen och gesten: utan en godkänd av dem stannar kedjan, och en omgörning kostar mer än den andra kandidaten. Utökad är exakt det kedjan gjorde före nivåerna, och en kedja utan nivå (alla från före 8 november) är Utökad med oförändrad indata-sha.

Sidan skickar nivån som fältet `omfattning` (`grund` eller `utokad`; utan fältet `utokad`) i `POST /admin-app/api/jobs/snabb` eller i `POST …/snabb/<kedja>/fortsatt`. En annan nivå vid *fortsatt* innan något betalt köats gör om planen (gratis); därefter nekas bytet (`snabb_omfattning_last`). Planens fil (`snabb-plan.json`) har `omfattning` och `nivaer` (kedjans högsta och förväntade per nivå), och kedjans vy har `omfattning` och, för en Grund-kedja, `pafyllning`.

**Fyll på** en klar Grund-dealer till Utökad med omgörningen `{klipp: ['niva:utokad']}` (`POST …/snabb/<kedja>/omgor`, först utan `send` för priset). Jobbmotorn gör bara det som dealern saknar i sitt tillstånd (`pafyllningKlipp` i `lib/dealer.mjs`); klippkartan och importen lägger in det som utkast. Efter varje klippkarta skriver jobbmotorn dealerns aktuella läge (`artifacts/pafyllning.json`, `pafyllningLage`), och kedjans vy läser bara den senaste: `pafyllning` gäller det som saknas, till kedjans kandidater, och kedjan visas som Utökad när inget saknas. En påfyllning när inget saknas nekas (`snabb_pafyllning_ingen`). Talet (`POST …/tal`) nekas med `snabb_tal_utan_talkropp` så länge en Grund-dealer saknar tal-kroppen.

### 3. Porträtt (gen4_image, bara utan foto)

Med foto används fotot direkt. Utan foto målar **gen4_image** två porträtt (1080:1440, 8 credits var), och kedjan väljer det med renast bakgrund, mest centrerad person och plaggfärg närmast beskrivningen (`lib/portratt.mjs:24-43`).

### 4. Referensbilden (gpt_image_2_5_flare)

Dealer Factory (fabriken, ett Python-verktyg i `services/studio-worker/dealer-factory`) skickar bankens VILA-bild som *pose* och porträttet eller fotot som *identitet* till **gpt_image_2_5_flare**, kvalitet `high`, format 1088:1920 (`dealer_factory/config.py:9-14`, `runway_dev.py:116-131`). Prompten säger: samma kamera, samma kroppsstorlek, händerna på bordskanten, grön bakgrund, grönt bord och skon på samma plats (`dealer_factory/pipeline.py:40-48`). Bilden skalas till dealerplanets 1080 × 1920. Modellen tar inget seed. Pris 8 credits (uppmätt 6–7).

### 5. Kontroll och korrigering av referensbilden (gratis)

Referensbilden styr var dealern hamnar i *alla* givklipp. Därför mäts den innan de dyra blocken beställs (`lib/inramning.mjs`, anropat från `lib/dealer.mjs:382`):

- **Nyckelprov:** överkroppen minst 95 % ogenomskinlig och bakgrunden minst 98 % bortnycklad (`nyckelprov`, `lib/dealer.mjs:125`).
- **Inramning:** relingen på bankens rad 737 ± 4 px och skons nedre ände ± 16 px (`BORDSKANT_TOLERANS`, `SKO_TOLERANS`, `lib/inramning.mjs:41-51`).
- **Korrigera före ny bild** (Jakob 7 november): en bild som ligger fel skalas lodrätt kring hjässan (0,85–1,15) och flyttas lodrätt (högst 120 px) tills relingen, eller fingertopparna när relingen saknas, hamnar på bankens rad. Den mäts igen (utan reling: hjässan ± 10 px och fingertopparna ± 6 px) och används om den håller (`korrigeraReferensbild`, `lib/inramning.mjs:478-484`, `:578`).
- Går det inte målas en ny bild, högst sex à 8 credits. Är alla sex beställda tar *Försök igen* den som låg närmast, korrigerad.

### 6. Blocken (aleph2)

Fabriken skickar varje block i filmbanken och referensbilden till **aleph2** (`POST /v1/video_to_video`, `dealer_factory/runway_dev.py:133-147`) med prompten "byt bara ut dealern, behåll rörelsen, korten, bordet, skon och den gröna bakgrunden exakt" (`pipeline.py:50-55`). Högst tre block körs samtidigt. Pris 28 credits per sekund.

**Nyckelbilder i par** (`lib/nyckelbilder.mjs`): aleph2 låser bara rutor som har en nyckelbild. Varje VILA-gräns i blocket får VILA-bilden en gång på gränsen och en gång 6 rutor (0,25 s) före, så att posen landar mjukt. REDO får bara gränsen.

**Ankarbilderna först** **(gren)** (`lib/dealer.mjs`, blocken; `lib/ankare.mjs`): blocket med REDO-posen (bankens `redoPose.block`, block_01) görs först, med referensbilden vid 0 s och vid VILA-gränserna som förut. Ur det tas dealerns två ankarbilder, gratis: VILA = blockets ruta 0 (fabrikens `<namn>_vila.png`) och REDO = den av rutorna kring blockets REDO-gränser (± 2) som har högst siluett-IoU mot bankens `REDO.png`. Övriga block får VILA-ankaret vid varje VILA-gräns och REDO-ankaret vid varje REDO-gräns. Källans längd och priset ändras inte. Ankarna och valet står i `ny-dealer/<namn>/ankare/ankare.json`. Gpt_image_2_5_flare behövs inte för REDO: blocket finns alltid före de övriga. Priset är tiden: de nio övriga blocken startar först när block_01 är klart (några minuter).

Runway tar högst fem nyckelbilder per anrop; överskottet beskärs, aldrig rutan 0 eller sista gränsen (`RUNWAY_NYCKELBILDER_MAX`, `:22-37`). En nyckelbild får inte ligga efter källans längd i hela sekunder, så källan förlängs med sin sista ruta och svaret skärs tillbaka. Det kostar den påbörjade sekunden.

Anropet görs i `lib/dealer.mjs` (`cli.py generate --keyframes --seed --blocks`). **Ett seed per dealer** **(gren)**: alla block i en dealer får samma seed, `dealerSeed` (de fyra första byten av sha256 över dealerns namn, 0 … 2³² − 1, `lib/ankare.mjs`), och journalen säger vilket. Förut skickades inget seed, och varje block fick en egen slumpad tolkning av referensbilden (se [Texturdrift](#texturdrift-mellan-klipp)).

### 7. Efterarbetet (gratis)

I ordning (`lib/dealer.mjs:586-644`):

1. **Golvfix:** grönt som inte är grönt under rad 1450 lagas ur bankens eget block (`patch_floor.py`).
2. **Grön enhet** (`lib/gronenhet.mjs`, `lib/py/gron_enhet.py`): det gröna närmast dealern (inom 6 px från det spelets nyckel redan tar bort) görs till exakt nyckelgrönt. Kontaktskuggan runt händer och manschetter och dess flimmer försvinner, hårtopparna rensas. Allt mer än 3 px in från skärmen skyddas (högst 0,02 grönt överskott), så att en grönaktig detalj inte äts. Relingens mätkolumner lämnas orörda, så att mätningen fungerar. En spärr lämnar klippet orört om något skulle färgas om djupt inne i dealern.
3. **Split:** fabriken klipper blocken till 38 givklipp ruta för ruta (`cli.py split`).
4. **MP4-läsaren:** spelets egen läsare prövar varje klipp; underkända kodas om utan B-rutor (`reencode_bf0.py`).
5. **Admin-export** och `verify-admin-import`. Faller den stannar dealern (`stoppad`).
6. **Ankarbilderna** **(gren)**: VILA och REDO ur de efterarbetade blocken till `ankare/` (`sakraAnkare`, `lib/ankare.mjs`). REDO behåller sin ruta när blocket ändras av grön enhet, så att ankaret är samma pose före och efter.

**Ankarsnäppningen** **(gren)** (`ankraLeverans`, `lib/dealer.mjs`; `ankraKlipp`, `lib/ankare.mjs`) görs sist i steget, efter klippkontrollen, på varje klipp den godkänt: fabrikens givklipp, vilorna, gesten, tal-kroppen och väntbitarna (till och från bord är redan tonade i VILA-änden av `lib/tillbord.mjs`, med samma funktion). De 8 första och sista rutorna tonas mot ankarbilden för klippets start- respektive slutpose (`klippPoser`), så att ruta 0 och sista rutan är ankarbildens pixlar. Det betyder:

- **Bara dealerns del.** Kortens landningsrutor ur dealerns filmade profil (kortet 78 × 106 plus 24 px, mjuk kant 12 px) tonas aldrig, så det givna kortet ligger kvar i givklippets slut.
- **Täckning och färg tillsammans.** Toningen görs i spelets nyckel (`keyAlpha`): en pixel som är dealer i den ena bilden och grönt i den andra blir en blandning som nyckeln läser som den tonade täckningen. Armen tonar då ut genomskinligt i stället för att bli grönaktig. Grönt mot grönt förblir nyckelgrönt.
- **Ingen fel pose döljs.** En ände vars siluett-IoU mot ankaret är under 0,82 (`POS_GOLV`; en fel pose ger 0,59–0,80) snäpps inte, och klippet stoppar dealern som klippkontrollen (`delvis`, gör om med omgor).
- **En kodning.** Samma mått och rutantal, H.264 yuv420p crf 16, `-preset medium`, `-bf 0`, 24 fps, utan ljud, med exakt färgomvandling (`accurate_rnd`); de inre rutorna ändras bara med omkodningens brus (0,1 i luma).
- **Spårbart.** Originalen ligger i `05-dealer/original_fore_ankring/`; `ankare.json` har per klipp siluett-IoU och bildskillnad i ändarna före och efter. Klippkontrollens, korrigeringens och grön enhets rader följer klippet till dess nya sha256, så att kontrollen gäller det som mättes före snäppningen. Omgörningens poskrav mäter originalen. Fabrikens snäppta klipp går genom Admin-exporten och `verify-admin-import` igen. Klippkartan får `ankrad: true` per klipp och `ankare` med filerna, och importen skriver det i klippets anteckning (*Ankrad*) och räknar `ankrade`.
- **Omgörningen** gör samma sak med sina nya klipp, och dess REDO-posebild är REDO-ankaret.

### 8. Klippkontrollen (gratis)

Varje levererat klipp prövas (`lib/klippkontroll.mjs`):

- **Kantremsorna** (x 0–200 och 1000–1080, utom skon) får ha högst 15 % icke-grönt i varje ruta. Fångar påhittade gardiner och möbler.
- **Relingen** var 4:e ruta får glida högst 4 px och ligga högst 4 px från VILA.
- **Skalan** i klippets båda ändar mot den pose klippet ska ha där, efter spelets passning: hjässa→reling högst 2,5 % fel, och passningen inom 0,95–1,05.
- **Korrigera före neka** (Jakob 7 november): aleph2 låter relingen glida inom en tagning. Ett klipp som glider flyttas ruta för ruta lodrätt, högst 24 px (`KORRIGERING_TAK`, `lib/inramning.mjs:271`), och prövas igen. Originalet sparas.

Ett underkänt klipp ger status *delvis*, och kedjan stannar före importen. Gör om klippet (se [Omgörning](#avbrott-återupptagning-och-omgörning)).

### 9. wan3-klippen

Allt som inte är en giv görs med **wan3** (`POST /v1/image_to_video`, `auto_1080p`, utan ljud, 20 credits/s), med dealerns VILA-bild som *både första och sista ruta*, så att klippet börjar och slutar i vilan. VILA-bilden är ruta 0 ur aleph2-block_01 (`planera.mjs:153`), inte referensbilden; det är VILA-ankaret. wan3 lovar inte pixellika ändrutor, så ankarsnäppningen gör dem exakta **(gren)**. wan3 tar inget seed: Runways schema för wan3 har inget `seed`-fält och nekar okända fält (OpenAPI, kontrollerat 7 november).

| Klipp | Längd | Kandidater | Väljs på |
| --- | --- | --- | --- |
| Grundloop (andas) | 5 s | 2 | minst avvikelse mot bankens reling, sedan lägst söm (`ANDNING_PROMPT`, `lib/dealer.mjs:46`) |
| Vilovarianter blinkar, kliar-huvud | 5 s | 2 var | rörelse där den ska synas (`BETEENDE`, `:52`). Blick, nickar och ler finns som val vid omgörning |
| Tyst gest | 5 s | 2 | liten öppen handrörelse vid bordet, aldrig mot munnen (`:60`) |
| Tal-kropp | 10 s | 2 | läpparna stängda, minst rörelse i munnen (`lib/talkropp.mjs`) |
| Väntbitar **(gren)** | 5 s, används 25 rutor | 1 var, tre bitar | andas djupt, lutar huvudet, rör fingrarna (`VANTBITAR`, `lib/dealer.mjs:68`) |
| Till och från bord **(gren)** | 5,5 s, 16:9 | 2 per wan3-del | en wan3-del och en syntetisk övergång per riktning, låsta i helfigur-ankaret; dealern går in och ut genom vänsterkanten med hela figuren; alltid planerade, körs bara om taket rymmer dem (`lib/tillbord.mjs`, se nedan) |

Alla kandidater får grön enhet och klippkontrollen och måste ha samma siluett som VILA i båda ändarna (IoU ≥ 0,94). Fabrikens egen vila blir dessutom varianten *rör händerna* gratis. Vilosekvensen (vikter per klipp: andning 30, blinkar 25 …) står i `VILA_SEKVENS` (`lib/dealer.mjs:89`, **(gren)**).

wan3 svarar med 30 rutor per sekund; kedjan gör om det till 24 genom att hoppa över rutor (150 → 120, `till24`, `lib/dealer.mjs:150`).

#### Till och från bord i helfigur **(gren)**

Jakob 7 november: "Dealern går ut och dealern går in ska båda vara med och skilja sig från resten av klippen … vi där behöver hela hennes figur och ingen maskning för bordet." Filmbanken och VILA visar dealern avskuren vid relingen, så kedjan gör först en bild av hela figuren och låser klippen i den (`lib/helfigur.mjs`, `lib/tillbord.mjs`):

1. **Helfigur-ankaret.** gpt_image_2_5_flare (1088:1920, 8 credits, två kandidater) med VILA-bilden (`@vila`: kläder, hår, glasögon) och fotot eller porträttet (`@identity`) som referenser: samma person stående, hela figuren med skor, på plant grönt utan golv, bord eller sko (`HELFIGUR_PROMPT`). Kandidaten mäts mot VILA: hela figuren i bild (hjässa och fötter minst 1 % från kanten, högst 0,2 % dealerpixlar i ramen), skalan ur huvudets bredd och hjässa → axlar (de två kvoterna högst 15 % isär) och tröjans färg (ΔE högst 18; lägst vinner). Den valda nycklas och läggs på `tom.png` i VILA:s storlek med hjässan på VILA:s rad, mitt på hennes plats: `helfigur-16x9.png`, och samma bild med dealerplanet under relingen tomt: `helfigur-dold-16x9.png`.
2. **Två delar per riktning:** en syntetisk övergång (12 rutor, 0,5 s, gratis: `syntetiskDel` tonar VILA och den dolda ankarbilden i varandra) och en wan3-del på 5 s. Från bord = VILA tonas till den dolda ankarbilden + ankaret → går ut genom vänsterkanten (sista = `tom.png`); till bord = `tom.png` → går in och ställer sig (sista = ankaret) + den dolda ankarbilden tonas till VILA. wan3-prompterna säger att kameran står stilla utan zoom och att hela figuren syns, och använder aldrig ordet "table" (det fick wan3 att rita ett eget bord).
3. **Kontroll av den syntetiska delen** (`syntetiskMatt`, gratis): toningen visar VILA och ankaret samtidigt, så den används bara när de ligger på samma plats ovanför relingen: siluett-IoU ≥ 0,90 i huvud, hals, axlar och bålens mitt. Armarna räknas inte (under axelbandet, halva avståndet hjässa → axlar under axlarna, räknas bara bålens mitt, ± 0,8 huvudbredder), eftersom de skiljer sig med avsikt. Kravet släpper igenom ankarets tillåtna skalskillnad (ungefär 0,91) men inte en förskjutning med en åttondel av huvudets bredd eller höjd, eller en bål som ligger fel under huvudet. Klarar ankaret inte kravet läggs inget klipp i facket, som när en wan3-del underkänns; dealern blir klar ändå och klippet görs om med omgor tillbord.
4. **Urval per wan3-del** (den syntetiska delen har inget urval): ≥ 0,90 mot ankaret i ankaränden, högst 0,16 % dealerpixlar i den tomma änden, och i varje ruta *grön enhet*: högst 1 % förgrund utanför dealerns största figur (påhittade föremål) och förgrunden högst 1,35 gånger VILA:s eller ankarets (zoom eller påhittat bord), och figurens nedre kant får inte hoppa mer än 15 % av bildhöjden mellan två rutor (ett klipp i klippet). Delen ska gå ut genom vänsterkanten. Ben och fötter får synas; golvregeln gäller inte här.
5. **Sammansättning** (`sammanfoga`, gratis): delarna möts i den delade rutan (120 + 12 − 1 = 131 rutor, 5,5 s). wan3-delen tonas 8 rutor mot ankaret vid skarven, dealerplanet under relingen är `tom.png` i varje ruta (med 48 px mjuk kant utanför planet), och den tomma änden tonas mot `tom.png`. Den syntetiska delen lämnas som den är: den är redan en linjär toning som börjar exakt i VILA och slutar i den dolda ankarbilden, och fler toningar ovanpå skulle göra den olinjär. Det färdiga klippet mäts igen (IoU ≥ 0,94 mot VILA i VILA-änden) och prövas av klippkontrollen.
6. **I spelet** ritar kompositorn dealerns händer framför bordet bara inom hennes eget 9:16-plan (`contourInSpan` i `packages/presentation/compositor/compositor.js`, `dealerPlaneSpan` i `contracts/dealer-framing.mjs`). Utanför planet, där hon går, står hela figuren bakom bordet: bordet döljer benen där det står, och på dator syns de under bordet och bredvid det när hon går ut. Inga sparade fält ändras, så ingen kapabilitetsversion behövs.

Varför två delar och ankaret på hennes plats (prov på Maud 7 november, 1 124 credits, `scoutgaming-recovery/2026-11-07/helfigur-inut/README.md`): ett enda 10 s-klipp VILA → tom ritade ett eget bord och zoomade, och en del från VILA direkt till en stående helfigur zoomade eller klippte (benen skulle dyka upp ur VILA:s gröna underdel). Med ankaret dolt under relingen i delen mot VILA och helt i delen där hon går blev alla fyra delarna lugna och godkända.

Varför delen mellan VILA och den dolda ankarbilden är syntetisk (ledarens beslut 8 november, val A): i Mauds omgörningar 3 och 4 zoomade wan3-delen VILA → dold cirka 2,2× och klippte sedan till en helfigur med synliga ben, och delen dold → VILA reste sig inte tillbaka i omgörning 4. Båda ändarna är halvfigurer skurna i midjan i en stor grön bild, och prompten bad om hela figuren ned till skorna fast den dolda bilden saknar ben. I spelet täcker bordet allt under relingen i planet, så det enda som syns i övergången är att armarna lyfts eller sänks. Underlag: `scoutgaming-recovery/2026-11-08/maud-placering-2/`.

### 10. Leveransen (steget Klippkartan, gratis)

Klippkartan byggs, och varje vilo-, hand- och gestklipp mäts mot grundloopen med spelmotorns egen passningsmätning (`lib/passning.mjs`, gräns 0,95–1,05 och 40 px). Ligger grundloopen fel mot bankens reling bär *dealerns ram* resten, så att hela dealern hamnar rätt (`leveransRam`, `lib/leverans.mjs:62`). Lobbybild och lobbyloop görs ur grundloopen. Allt prövas med importens egna regler innan det laddas upp (`leveransFiler`, `lib/leverans.mjs:21`).

### 11. Dealern i Admin (importen, gratis)

Admin gör i ordning: dealern, klippen, speltiden, kopplingarna (givbanken, skons övergångar, talfackens tysta gest), passningen, lobbymedia och till och från bord (`SNABB_IMPORT_PHASES`, `apps/admin/lib/dealers/snabb-import.mjs:51`). Dealern får en kopia av bankens Landningar (`kind: copy`). Inget publiceras.

### 12. Tal (Sätt upp tal i Admin)

Talet görs när dealern är klar, med **Sätt upp tal** på kortet Tal (Admin › dealern › Röst och persona): ett klick köar dealerns egen GPU-plats hos RunPod, talbanken (läppsynken) och replikerna, för ungefär 10 kr och 40 minuter. **ElevenLabs** läser replikerna med dealerns sparade röst, och **MuseTalk** (`services/moving-gpu-worker`) lägger munnen på vilan på dealerns GPU-plats; bara munnen ändras. Varje tagning godkänns automatiskt (granskaren *Talkedjan*, i Admin **Klar**) och blir standard i sitt talfack. Underkänn eller byt tagning i Admin (dealerns Klipp → talfacket).

Snabbkedjan sparar ingen röst själv: Admin föreslår en (sparad, katalogens eller en slumpad, `dealerVoiceProfileView`), men förslaget gäller först när det sparats, och utan en sparad röst från ElevenLabs går Sätt upp tal inte att trycka. Stegen, vad knappen kräver och var varje sak bestäms står i [Tal: så får en dealer tal, och en källa per sak](TAL-KALLOR.md#så-får-en-dealer-tal).

Den äldre vägen finns kvar: jobbet `tal`, som **talköraren** kör på en dator med NVIDIA-GPU och som lägger munnen på tal-kroppen ([Tal](../../services/studio-worker/README.md#tal)).

**Varför inte Runways Characters/avatars.** Den gamla talvägen (`dealer_factory/speech.py`, prövad på palma-man 29 oktober) gjorde en Runway-avatar av VILA-bilden, ett liggande talhuvud (`avatar_videos`) och klistrade sedan ansiktet på vilan med Act-Two. Det är två betalda Runway-modeller per replik som ritar om hela ansiktet, alltså ännu ett utseende. Forge i Admin (`apps/admin/lib/dealers/dealer-forge-service.mjs`) använder fortfarande `avatar_videos`. Snabbkedjan använder ingen av dem: MuseTalk på egen GPU ändrar bara munnen och kostar inget per replik.

### 13. Scen och Sätt vid bord

**Sätt vid bord** på dealerns sida i Admin gör två saker i ett steg: en scen med standardbordet och vald bakgrund, och ett spelbord med publicering (`DEALER_TABLE_STEPS`, `apps/admin/components/admin/dealer-table-flow.mjs:15`). Det stoppas om klippkartan inte är full, om standardbordet inte är uppmätt för dealerns filmbank eller om ingen bakgrund är minst 1920 × 1080 (`dealerTableHinder`, `:25-33`).

- **Scenstandarden** (`packages/presentation/contracts/scene-standard.mjs`): bakgrunden är 1920 × 1440; de nedre 1920 × 1080 är bandet där bord, dealer och kort står, och 360 px huvudrum ovanför. Väggen bakom dealerns huvud ska vara lugn. Kontaktskuggan är avstängd tills någon tittat på den i spelet.
- **Bordsstandarden** (`packages/presentation/contracts/table-standard.mjs:42-51`): bord A (djupt olivbord J3 med tryck, 2048 × 928), sju platser, relingen på rad 737, ingen markerbricka, och skon som enda detalj.
- **Skon som detaljlager bakom dealern** (capability v57) **(gren)**: skon ligger mellan bordet och dealern, så att hennes arm passerar framför den.

### 14. Publicering

Importen lägger allt som utkast. Det som når spelarna är det som publiceras: Sätt vid bord publicerar spelbordet, och ändringar i en dealer som redan står vid ett spelbord når spelarna först när bolaget publicerar igen. Taltagningar är godkända och kopplade när Sätt upp tal (eller talköraren) är klar och behöver bara publiceringen.

## Modellerna och varför

| Modell | Används till | Pris | Varför just den |
| --- | --- | --- | --- |
| gen4_image | porträtt utan foto | 8 credits per bild | billig och bra på ett neutralt porträtt |
| gpt_image_2_5_flare | referensbilden; i v6 också bakgrund och bord (arbetsnamn, se nedan) | 8 (uppmätt 6–7) | följer en posebild och en identitetsbild samtidigt |
| aleph2 | blocken: givklippen | 28 credits/s | den enda som flyttar ett utseende in i en *befintlig* rörelse. Korten, händerna och tiderna blir bankens, så Landningarna gäller utan ny mätning |
| wan3 | grundloop, vilor, gest, tal-kropp, väntbitar, till och från bord (en del per riktning) | 20 credits/s | gör klipp ur en start- och slutbild utan källvideo. Behövs där banken inte har någon rörelse att låna |
| ElevenLabs | rösten | per tecken (cirka 434 tecken för tio svenska repliker) | röstkvalitet och svenska |
| MuseTalk | läppsynk: talbanken och replikerna | GPU-tid på dealerns GPU-plats (ungefär 10 kr med Sätt upp tal); gratis med talköraren på egen GPU | ändrar bara munnen |
| Runway avatars/Act-Two | gamla talvägen och Forge, inte snabbkedjan | – | se steg 12 |

**Två utseenden.** Givklippen är aleph2:s tolkning av referensbilden. Vilorna, gesten och tal-kroppen är wan3:s tolkning av VILA-bilden (som i sin tur är aleph2:s första ruta). Två modeller ger två lite olika tolkningar av samma person, till exempel tröjans stickning och nyans. Tal-klippen lägger till MuseTalks mun.

**Vägen till färre modeller:** låt aleph2 göra vilorna också, ur filmade vilor i banken (andas, blinkar, vänta), med nyckelbilder i par. Då kommer allt utom porträttet och referensbilden från en modell. Det kräver att banken har sådana tagningar: Standard 2-banken har i dag bara block, VILA och REDO. Förr gjordes grundloopen med aleph2 ur PAOW:s andningsklipp, men med bara ruta 0 låst hamnade Arga Clownen 65 px fel; med nyckelbilder i par (som finns nu) är det värt att pröva igen (`planera.mjs:168`).

## Filmbankerna och versionerna

| Bank | Vad | Block | Används |
| --- | --- | --- | --- |
| Standard 2 (`astrid2-v1`, profil `kevin-astrid2-99d6447b`) | Astrid 2.0:s gröna tagningar från Kevins staging: duk, bord, reling och sko gröna | 10 block, 37,75 s | nya dealers sedan 7 november, i väntan på en helkroppsinspelning i samma format |
| Standard (PAOW, `kevin-paow-c7138759`) | Kevins PAOW-film | 5 block | dealers gjorda före 7 november och reserven för en dealer utan egen profil ("Ärver Standard (PAOW)") |

Källor: `services/studio-worker/pipelines/snabblage/lib/kostnad.mjs:31-36`, `packages/presentation/contracts/filmed-profiles/registry.mjs:22-31`, `packages/studio-registry/server/snabb-omgor.mjs:65-90`.

- **Kopia** (`kind: copy`): dealern lånar bankens Landningar (bordsgeometri, kortspår, tider) men binder sina egna klipp. Alla snabbkedjans dealers är kopior. Undantag: Astrid (`astrid-6`) är bankens egen dealer och får binda bankens egna bytes **(gren)** (`ownDealerIds`, `registry.mjs:78-82`).
- **Mätt profil** (`kind: measured`): en dealer med egen mätning och inga kortspår.
- **Poser:** VILA och REDO, en bild var i banken (`pose_references/VILA.png`, `REDO.png`). Landningspunkterna och kortet 78 × 106 är desamma i båda bankerna, så dealers ur båda kan dela bord.
- **Relingen** ligger på rad 737 i båda bankerna (`plan.json reling.rad`; `TABLE_STANDARD.rail`). Skons ände på rad 794.
- **Bord A måste ha en uppmätt placering för bankens profil** i Admin, annars nekas *Skapa dealern* innan något betalas (`snabb_bord_utan_placering`).
- **v5 och v6** är arbetsnamn för två sätt att skapa bakgrund och bord, inte versioner av något. v5: 3D-rendering (`tools/miljo-v5`). v6: AI-målning med gpt_image_2_5_flare på bord A:s form, på grenen `jakob/claude-v6-astrid-1107`. Alla andra "V" i Admin förklaras i [versionsrapporten](../findings/2026-11-07-versioner-for-material-och-dealers.md).

## Formaten

| Vad | Format | Var |
| --- | --- | --- |
| Dealerplanet (alla stående klipp) | 1080 × 1920, 24 rutor/s, H.264 yuv420p, utan ljud | `lib/dealer.mjs:150-175` |
| Kodning i kedjan | crf 16, `-preset medium`, `-bf 0` (inga B-rutor) för wan3-klippen, grön enhet, korrigerade klipp och till och från bord | `lib/dealer.mjs:157`, `lib/gronenhet.mjs:9`, `lib/inramning.mjs:462` |
| Ankarsnäppningen **(gren)** | samma, en kodning, och exakt färgomvandling (`-sws_flags accurate_rnd+full_chroma_int`) | `lib/ankare.mjs` |
| Fabrikens givklipp (split) | crf 16, `-preset slow`, **med** B-rutor (ingen `-bf 0`); bara klipp som spelets MP4-läsare underkänner kodas om utan | `dealer_factory/media.py:140-141`, `lib/dealer.mjs:616-618` |
| Filmbankens block | H.264 Constrained Baseline nivå 4.0, inga B-rutor, en I-ruta per block | [jobbmotorns guide](../../services/studio-worker/README.md#filmbanken-och-materialbanken) |
| Bithastighet (ledarens mätning 7 november) | Mauds klipp 3,4–4,1 Mbit/s, bankens tagningar 5,7, Emils 7 | – |
| Till och från bord | 1920 × 1080 (16:9), 131 rutor (en syntetisk övergång à 12 och en wan3-del à 120 som delar ankarrutan) **(gren)**; dealerplanet centrerat (x 656–1264) med grön kant | `lib/tillbord.mjs:1-40` |
| Referensbilden | målas 1088 × 1920, skalas till 1080 × 1920 | `dealer_factory/config.py:13` |
| Scenramen | 1920 × 1440, band 1920 × 1080 nederst | `scene-standard.mjs:27-29` |
| Bordet | bord A 2048 × 928, PNG med genomskinlighet | `table-standard.mjs:22` |
| Grön nyckel | spelet tar bort grönt men aldrig mörka pixlar (G under 0,18–0,32) | [runtimeguiden](PRESENTATION-RUNTIME.md#spelbild-och-lager) |

**Skuggor i klippen.** Händernas och kortens skuggor på det gröna bordet finns i banken, och aleph2 behåller dem eftersom den kopierar bankens rörelse. Grön enhet tar bort kontaktskuggan närmast händer och manschetter, men en större mörk skugga är för mörk för nyckeln och kan synas. Provet med en *slät* bank (relingen och skuggorna målade gröna i banken) gav renare kanter men ingen bättre skala ([slät bank](../findings/2026-11-07-slat-gron-bank-prov.md)).

## Kontrollerna

| Kontroll | När | Vad händer om den faller | Var |
| --- | --- | --- | --- |
| Det importen kräver | i planen, före allt betalt | kedjan kan inte startas | `snabbImportPreflight` |
| Kostnadstak | före varje betalt steg | nekas (`snabb_kostnadstak`) innan anropet | `services/studio-worker/kinds/snabb-cap.mjs` |
| Referensbildens nyckel och inramning | före blocken | korrigeras, annars ny bild (högst sex), annars stopp | `lib/inramning.mjs` |
| Nyckelbilder i par | varje aleph2-anrop | högst fem; resten beskärs och står i journalen | `lib/nyckelbilder.mjs` |
| Klippkontrollen | varje klipp | rättas upp till 24 px, annars *delvis* och stopp före importen | `lib/klippkontroll.mjs` |
| Ankarbildens pose **(gren)** | varje godkänt klipp före snäppningen | ände under siluett-IoU 0,82 mot ankaret: snäpps inte, *delvis* | `lib/dealer.mjs` `ankraLeverans` |
| Kandidaternas urval | wan3-klippen | sämsta kandidater väljs bort; grundloopen levereras aldrig underkänd | `lib/dealer.mjs` |
| Passning i spelet | steget Klippkartan | klippet står som "inte mätt" i Admin | `lib/passning.mjs` |
| Importens plan | före uppladdning | stoppar före importen | `lib/leverans.mjs:21` |

**Kostnadstaket** är 2 500 credits eller planens högsta, när den är större (i dag alltid; `SNABB_TAK_MINST`, `apps/admin/lib/snabb-api.mjs:107`). Jobbmotorn räknar det som redan betalats i hela kedjan plus det steget kan betala. Till och från bord körs bara om de ryms (`services/studio-worker/kinds/snabb.mjs:166`).

### Avbrott, återupptagning och omgörning

- **Ett betalt jobb startas aldrig om av sig självt.** Allt som skickats till Runway står i journalen (PLAN och BETALT) med sitt task-id.
- **Försök igen** köar stegen efter det sista som lyckats. Fabriken hämtar ett block som redan har task-id i stället för att betala igen.
- **Jobbmotorn startas om** när en merge rör dess moduler (till exempel `packages/presentation`), också mitt i ett betalt steg. Jobbet avslutas då som `studio_worker_restarted` efter 240 s utan livstecken. Kontrollera pågående jobb före en sådan merge.
- **Block utan task-id** efter ett avbrott: kedjan stannar och ber om kontroll i Runway-portalen; först därefter körs den vidare med undantaget `df-omstart` (`lib/dealer.mjs:559`).
- **Omgörning** (`/studio/snabb`, *Gör om*): ett enskilt klipp, ett helt block, grundloopen, en vilovariant, en väntbit, gesten, tal-kroppen (`talkropp`, två kandidater, 400) eller till och från bord, eller påfyllningen till Utökad (`niva:utokad`, ensam). Sidan visar priset först. Ett nytt klipp ersätter det gamla bara om det håller; i Admin blir det ett utkast. Blockomgörning får seed 7000 + omgörningens nummer, ett enskilt klipp seed 4242 (`lib/dealer.mjs:1058`, `:1423`).

## Texturdrift mellan klipp

Jakobs fråga 7 november: varför ser tröjans stickning och nyans lite olika ut mellan klipp?

**Orsaken.** Varje block och varje wan3-klipp genereras för sig. Alla utgår från samma referensbild (eller VILA-bilden ur den), men modellen målar om tyget i varje anrop. I dag:

- blocken skickades **utan seed**, alltså med ett nytt slumptal per block; nu har alla block i en dealer samma seed **(gren)**,
- wan3 tar inget seed (Runways schema),
- givklippen kommer från aleph2 och vilorna från wan3: två modeller, två tolkningar,
- inget jämför eller matchar färg och textur mellan klipp. Spelets färganpassning (bakgrundens svartpunkt och scentonen, `roomGradeFromPixels` och `toneGain` i `packages/presentation/compositor/compositor.js`) gäller hela dealern mot scenen, inte klipp mot klipp.

**Det som dämpar i dag:** samma referensbild för allt; nyckelbilder i par låser utseendet vid varje VILA-gräns, och **(gren)** ankarbilderna vid varje VILA- och REDO-gräns i blocken efter block_01; ankarsnäppningen gör varje godkänt klipps första och sista ruta till samma ankarbild, så att två klipp alltid möts i samma pixlar (texturen *mitt i* ett klipp är fortfarande modellens); ett seed per dealer för blocken; grön enhet gör det gröna lika i alla klipp.

**Mätt på Empas klipp** (PAOW, 7 november, offline med hans posebilder som ankare; inget betalt): se [Ankarbilderna på Empa](#ankarbilderna-på-empa).

**Det som skulle dämpa mer (inte beslutat, inte gjort):**

1. Omgörningen har kvar sitt eget seed (7000 + nummer, 4242): en omgörning ska ge ett annat utfall än det som underkändes.
2. Färg- och texturmatchning per klipp mot grundloopen, på samma sätt som grön enhet gör för grönt: mät plaggets medelfärg och kontrast i VILA-rutan och dra varje klipp mot den.
3. En modell för allt: aleph2 även för vilorna (se [Vägen till färre modeller](#modellerna-och-varför)).

## Vad kostar en dealer

Standard 2, med foto, högsta möjliga (taket). Förväntat är det Runway brukar debitera.

| Del | Modell | Högst (credits) | Förväntat |
| --- | --- | ---: | ---: |
| Referensbild (1–6 bilder) | gpt_image_2_5_flare | 48 | 6 |
| 10 block | aleph2 | 1 150 | 1 148 |
| Grundloop (2 kandidater) | wan3 | 200 | 200 |
| Blinkar och kliar-huvud (2 + 2) | wan3 | 400 | 400 |
| Tyst gest (2) | wan3 | 200 | 200 |
| Tal-kropp (2 × 10 s) | wan3 | 400 | 400 |
| Väntbitar (3) **(gren)** | wan3 | 300 | 300 |
| Helfigur-ankaret (2 bilder) **(gren)** | gpt_image_2_5_flare | 16 | 12 |
| Till och från bord (2 riktningar × 1 wan3-del × 2), alltid planerade **(gren)** | wan3 | 400 | 400 |
| **Dealerns klipp** | | **3 114** | **3 066** |
| Porträtt utan foto (2) | gen4_image | + 16 | + 16 |
| Talet | ElevenLabs | cirka 434 tecken per språk | |
| Läppsynk | MuseTalk | 0 | 0 |

Utan helfigur (till och från bord som ett klipp per riktning, 400) är summan 3 098, och utan väntbitarna (som i `main`) 2 798. En kedja på PAOW kostar 26 mer (fem längre block, 1 176). Efterarbete, kontroller, klippkarta och import är gratis. Källa: `lib/kostnad.mjs:7-48`, `lib/planera.mjs:33-42`, `snabb-omgor.mjs:79-90`.

### Per nivå

| Nivå | Dealerns klipp, högst | Förväntat | Kedjan utan foto (+ porträtt) | Dealerns jobb |
| --- | ---: | ---: | ---: | ---: |
| Grund | 1 806 | 1 760 | 1 822 | 23 |
| Utökad (förval, tabellen ovan) | 3 114 | 3 066 | 3 130 | 35 |
| Påfyllning Grund → Utökad (omgörningen, en kandidat per vilovariant, ingen andra till och från bord) | 900 | 900 | | 7 |

Grund på Standard 2: referensbild 48, block 1 150, grundloop 200, gest 200, helfigur-ankaret 8 och till och från bord 200 (en kandidat per wan3-del; delen mellan VILA och ankaret är syntetisk). Grund ligger under det minsta kostnadstaket (2 500). På PAOW: 1 832 och 3 140. Planens tabell *Kostnad per nivå* (`plan.md`) och `nivaer` i `plan.json` räknas för varje dealer (`nivaKostnad`, `lib/planera.mjs:269`).

## Vad vi lärt oss 7 november

- **Maud: referensbilden.** Alla sex referensbilder hade relingen 27–98 px för lågt. Gratis korrigering (skala och flytt) i stället för en ny bild. Slät bank-provet visade att det är korrigeringen, inte banken, som får skalan rätt.
- **Maud: nyckelbilder.** Mauds block 01, 09 och 10 fick 10, 7 och 6 nyckelbilder, och Runway svarade 400. Taket är nu fem per anrop (#1176, i `main`).
- **Maud: jobbmotorn startades om** mitt i ett betalt steg. Återupptagning via task-id och journal; `df-omstart` bara efter kontroll i Runway-portalen.
- **Kevins metod med inbakad bakgrund.** Kevins klipp är filmade i bakgrundens egen geometri med bordet inbakat och ruta 0 identisk byte för byte: ingen passning behövs och inga skarvar syns. Vår väg (lager: bakgrund, bord, dealer) låter vilken dealer som helst sitta vid vilket bord som helst, priset är skarvar och passning per klipp ([Kevins staging mot main](../findings/2026-11-07-kevin-staging-vs-main.md)). Vilosekvensen, väntbitarna och att vilan landar i VILA är portade från Kevin **(gren)**.
- **Slät bank** (relingen och skuggorna gröna i banken): renare nyckel, inga skuggband, men aleph2 ritade en stolsrygg i ett block och figuren blev inte mindre. Rekommendationen är slät bank *med* sko och korrigeringen kvar; inte beslutat ([provet](../findings/2026-11-07-slat-gron-bank-prov.md)).
- **Gesten** pekade förut på munnen, vilket läses som "sch" i talfacken. Nu en lugn handrörelse vid bordet.

## Det koden visar att vi borde ändra

Förslag, inte beslut. I prioritetsordning:

1. **Färgomvandlingen i grön enhet.** `lib/py/gron_enhet.py` avkodar till RGB och kodar tillbaka utan `accurate_rnd`; ffmpegs förval mörkar då luman cirka 1,8 steg per varv (uppmätt på Empas pos2-iv: −1,84 i Y, med flaggan 0,01). Ankarsnäppningen har flaggan; grön enhet borde få den också (ett varv mindre mörkning, och skarven mot ett oförarbetat klipp försvinner). Ett seed per dealer för blocken är gjort **(gren)**.
2. **Samma kodning för alla klipp.** Fabrikens split (`dealer_factory/media.py:140`) kodar givklippen med B-rutor och `-preset slow`, medan allt annat i kedjan kodas utan B-rutor. Bara de klipp spelets MP4-läsare underkänner kodas om (`reencode_bf0.py`). `-bf 0` i `cut_frames` ger en profil för alla klipp och tar bort ett omkodningssteg. Blocken kodas dessutom om tre till fyra gånger i crf 16 (Runway → ibland golvfix → grön enhet → split → ibland korrigering), vilket kostar skärpa i varje led.
3. **Ett utseende i stället för två.** Vilorna, gesten och tal-kroppen görs av wan3 ur VILA-bilden, givklippen av aleph2 ur referensbilden, och inget matchar färg eller textur mellan dem. Antingen färgmatchning per klipp mot grundloopen (som grön enhet gör för grönt), eller aleph2 också för vilorna ur filmade vilor i banken.

Därtill: wan3:s 30 rutor per sekund görs om till 24 genom att hoppa över var femte ruta (`till24`, `lib/dealer.mjs:150`), vilket kan ge ojämn rörelse, och jobbmotorns guide säger på två ställen "fem aleph2-block" och äldre totalsummor (2 370, 2 770) som inte längre stämmer för Standard 2.

## Det som bara finns på grenarna

På `jakob/claude-samling-16-1107` och `-17-1107`, inte i `main` (7 november kväll):

- väntbitarna, vilosekvensen ur snabbkedjan och Kevins viktade urval med variationsminne,
- vilan landar i VILA och sena tagningar glider ikapp,
- skon som detaljlager bakom dealern (capability v57),
- Astrid (`astrid-6`) som Standard 2:s egen dealer,
- till och från bord i helfigur, alltid med (helfigur-ankaret och två delar per riktning, grenen `jakob/claude-helfigur-inut-1107`),
- kostnaden 3 114 (före helfigur 2 798).

På `jakob/claude-ankarbilder-1107` (bygger på Samling 17): ankarbilderna, REDO-blocket först, ankarsnäppningen och ett seed per dealer.

## Ankarbilderna på Empa

Offlineprov 7 november **(gren)**, gratis: ankarsnäppningen (`ankraKlipp`) på Empas 43 levererade dealerplansklipp (PAOW, `scoutgaming-recovery/2026-11-07/ny-dealer/empa/klipp`), med hans VILA- och REDO-posebild ur nyckelbildsprovet som ankare. Inget klipp låg under poskravet 0,82.

| Mått | Före | Efter |
| --- | --- | --- |
| Siluett-IoU i klippets ändar mot ankaret (86 ändar) | 0,832–0,983, median 0,894 | 0,952–0,985, median 0,984 (kodningens golv; kortet står kvar i givändarna) |
| Bildskillnad mellan två klipp i följd (medel-\|Δ\| i luma, 17 skarvar i givsekvensen och REDO-kedjor) | 0,25–7,39, median 2,31 | 0,36–1,12, median 0,56 |
| Siluett-IoU över skarven | 0,848–0,998, median 0,94 | 0,965–0,999, median 0,995 |
| Inre rutor mot originalet | | 0,1 (omkodningens brus) |
| Tid per klipp | | cirka 2,4 s (hela dealern cirka 2 minuter) |

De sämsta skarvarna efteråt (0,9–1,1, IoU 0,965) är REDO-skarvar där det givna kortet ligger i det ena klippets ände och inte i det andras (spelet ritar kortet själv) och vilan efter vändningen. Grön enhet går igenom på de snäppta klippen utan spärr. En ände långt från ankaret (IoU 0,83) tonar under åtta rutor med en genomskinlig arm: det är priset för att skarven blir exakt, och skälet till att nyckelbilderna i blocken ska föra ändarna nära ankaret först.

## Var koden ligger

| Del | Fil |
| --- | --- |
| Sidan och API:t | `apps/studio/app/snabb/page.tsx`, `apps/admin/lib/snabb-api.mjs`, `packages/studio-registry/server/snabb-chain.mjs` |
| Kedjans steg i jobbmotorn | `services/studio-worker/kinds/snabb.mjs`, `kinds/snabb-cap.mjs` (taket) |
| Plan och priser | `services/studio-worker/pipelines/snabblage/lib/planera.mjs`, `kostnad.mjs` |
| Porträtt | `lib/portratt.mjs` |
| Dealersteget (referensbild, block, efterarbete, wan3, omgörning) | `lib/dealer.mjs` |
| Fabriken (referensbild, aleph2, split, export, tal) | `services/studio-worker/dealer-factory/dealer_factory/pipeline.py`, `runway_dev.py`, `media.py`, `speech_series.py` |
| Inramning, korrigering, klippkontroll | `lib/inramning.mjs`, `lib/klippkontroll.mjs` |
| Nyckelbilder, grön enhet | `lib/nyckelbilder.mjs`, `lib/gronenhet.mjs`, `lib/py/gron_enhet.py` |
| Ankarbilder, ankarsnäppning, seed **(gren)** | `lib/ankare.mjs`, `lib/dealer.mjs` (`ankarna`, `ankraLeverans`, blocken) |
| Tal-kropp, till och från bord | `lib/talkropp.mjs`, `lib/tillbord.mjs` |
| Leverans och passning | `lib/leverans.mjs`, `lib/passning.mjs` |
| Importen | `apps/admin/lib/dealers/snabb-import.mjs`, `snabb-import-plan.mjs` |
| Tal: Sätt upp tal och Bygg tal | `apps/admin/lib/tal-route.mjs`, `talplats-route.mjs`, `services/studio-worker/kinds/talplats.mjs`, `kinds/talbank.mjs`, `kinds/repliker.mjs` ([TAL-KALLOR](TAL-KALLOR.md)) |
| Talköraren (den äldre vägen) | `services/studio-worker/tools/tal-korare.mjs`, `tal-jobb.mjs`, `tal-upload.mjs` |
| Filmbanker, scen och bord | `packages/presentation/contracts/filmed-profiles/registry.mjs`, `scene-standard.mjs`, `table-standard.mjs` |
| Sätt vid bord | `apps/admin/components/admin/dealer-table-flow.mjs` |
