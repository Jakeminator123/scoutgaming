# Fotografi möter 3D: lokal rumsstudie

Starta från repots rot med `node tools/room-study/serve.mjs`, öppna
`http://127.0.0.1:4317`. Använd Node-pinnen i `apps/studio/package.json`.
Ingen installation, build, inloggning eller miljövariabel behövs. Servern
serverar en uttrycklig fillista på loopback, aldrig andra arbetsfiler.

## Prova

Välj **Miljö** för att växla mellan skogen, Los Angeles-skyskrapan och
Las Vegas-kasinot. Samma dealerklipp, bord och kamera används. Miljöbyte
startar inte om klippet. Vi begränsar varje miljö till två effektfamiljer:

| Miljö | Effekt 1 | Effekt 2 |
| --- | --- | --- |
| Skog | Solljus/moln; manuell solnedgång som ljusvariant | 36 fallande löv |
| Los Angeles | Bestämt soluppgångsljus över 45 s, sedan dag | Röd digital HH:MM:SS-klocka |
| Las Vegas | Mjuk magenta/cyan neonpuls, 10 s per cykel | Analog klocka med sekundsteg |

Paus fryser både video och miljöeffekter. Minskad rörelse startar pausad.
Klockorna utgår från aktuell tid i `America/Los_Angeles` vid sidstart och
följer därefter scenens pausbara tid. De visar därför inte oavbruten väggtid
efter en paus. Ljusförloppet förändrar ljus och färg över bakgrund, bord och
dealer; solskivan och befintliga skuggor i panoramabilden är fortfarande inbakade.

De nya inomhusbilderna projiceras på en förenklad rumsyta med lodräta väggar,
plant golv och tak (`panorama-room.mjs`). Skogen behåller `GroundedSkybox`.
Rumsmåtten är visuell passning, ingen rekonstruktion av en verklig byggnad.
Bakgrunderna är AI-genererade och deras perspektiv/sömmar är inte uppmätta.
Stora sidoförflyttningar kan fortfarande avslöja perspektivfel.

| Ny bakgrund | Stor variant | Liten variant |
| --- | --- | --- |
| [Los Angeles](assets/la-panorama.jpg) | 1774 × 887, 231 259 byte | [1024 × 512](assets/la-panorama-1k.jpg), 66 638 byte |
| [Las Vegas](assets/vegas-panorama.jpg) | 1774 × 887, 567 656 byte | [1024 × 512](assets/vegas-panorama-1k.jpg), 153 162 byte |

Bilderna skapades med inbyggd `image_gen` 2026-11-07 och kodades till JPEG.
Ingen uppskalning gjordes. Automatisk kvalitet använder högst den faktiska
originalbredden 1774 i dessa två rum; skogens befintliga 4K-val finns kvar.

Promptuppsättning: **LA** — fotorealistiskt 2:1-panorama från en tom exklusiv
skyskrapa, stora fönster, Los Angeles skyline och berg i gryning, neutral sten
och trä, inga människor/bord/klockor. **Vegas** — fotorealistiskt 2:1-panorama
från ett tomt exklusivt kasino, mörkt trä/mässing, magenta/cyan neon, avlägsna
spelautomater, tom central golvyta, inga människor/bord/klockor/varumärken.
Exakta verktygsprompter och proveniens ligger i den privata studiecachens
`los-angeles/provenance.json` och `las-vegas/provenance.json`.

Verifierat i Chromium: tre miljöer × två bord, fryst bild vid paus,
oförändrat dealerklipp vid byte och 1024-val. Separata klockprov täcker
sekundbyte, stillastående tid, sommar-/vintertid och resursfrisättning.

0. **Bord i vyn** växlar 3D/PNG utan att ändra kameran. Under vyn finns
   **Rekommenderad frontvy**, **Flytta till plats ett** och **Låt dealern följa kameran**.
   Visa bildens kanter för att se dess faktiska plana geometri.
   Sidan startar i **PAOW:s andningsvila**. Kontrollpanelen styr grundsekvensen.
   **Spela granskat klippurval** och det manuella klippvalet är separata prov.
   Arga har 34 valbara klipp efter bildgranskning; de åtta felaktiga klippen
   för yta 5–6 serveras inte. Föregående/Nästa byter manuellt.
   Prova **Visa skugga över klipp och bord**, slå sedan av/på **Klippet följer
   scenens ljus och skugga**. Filmen kan fortsätta spela under ljusändringen.
1. Välj plats **1, 2 eller 4**. Kameran flyttas runt ett fast bord.
2. Dra för fri position mellan platserna. Välj **Vrid bara blicken** för att
   vrida kameran utan att flytta dess position. Dra upp/ned i båda lägena.
   Vänster/höger följer valt dragläge; upp/ned ändrar blicken. Hem återställer vyn.
   Skrolla, nyp med två fingrar, använd +/− eller zoomreglaget (70–180 %).
   Zoomen ändrar synfältet, inte kamerans position. Vertikal blick: −30° till +40°.
3. Växla fotomaterial, trådgeometri och material utan fotografiska kartor.
4. Byt mellan mörkt/grönt och ljust/grått. Geometrin är densamma.
5. Dra molnreglaget. Gemensamt ljus påverkar väv, läder och trä efter deras
   respektive material. Stäng av markskuggorna för att jämföra kontakten.
6. Jämför automatisk, hög, mellan och låg panoramaupplösning.
7. Dra **Solnedgång**, eller spela en övergång från dag till skymning på 45 s.
   Runt 50–60 % passerar skugggränsen över delar av bordet. Växla den vandrande
   skuggan av/på för att jämföra. Förloppet slutar i skymning, utan abrupt loop.
8. Växla **Fallande löv**. **Pausa rörelser** fryser löv, moln och solnedgång;
   manuella reglage fungerar fortfarande. **Återställ** återgår till dag.

### Lokal kortrunda

**Kontrollpanel** under vyn är öppen från start. Välj dealer, en spelyta och
testmarker utan pengar. PAOW har kalibrerad yta 4; Arga har yta 1–4 och 7.
**Ny runda** blandar 52 kort och delar två var. **Ta kort** och **Stanna** styr
de verkliga actionklippen, vändning och dealerns drag. Dealern stannar på alla
17, även mjuk 17; ess räknas som 1 eller 11. Ingen plånbok, utbetalning, split,
dubbling eller produktspelmotor ingår. **Dölj korten** avbryter provet.

`dealer-dealing.mjs` väljer klipp efter handling, yta och VILA/REDO-pose.
Argas basrörelser binds med befintliga övergångsklipp. PAOW använder ett lokalt
framåtriktat utdrag för VILA→REDO och avslutande `-v`-rörelser som återgår till
VILA. En fristående PAOW-retur saknas i det verifierade biblioteket; ingen
baklängesfilm eller gissad reservrörelse används.

Filmens fysiska kort syns under själva handrörelsen. Efter bildgranskad
handfrigång maskeras dess avgränsade kortyta och spelkortet tar över på samma
bildkoordinat. Det glider sedan in på filten och in i handen. Samma projektion
används för PNG-/3D-bordet. Videons presenterade bildtid via
`requestVideoFrameCallback` styr överlämningen; utan API används `currentTime`.
Paus/buffring kan därför inte låta korten springa före videon.

Detta är en lokal passning, inte fullständig handsegmentering. Kortmasken
bevarar hudfärg där fingrar angränsar, men tunna skuggor och kantartefakter
kan återstå. PAOW:s `posdealer-v` har även små gröna retuscher i originalet.
Stora sidovinklar visar fortfarande videons saknade kroppsdjup. Ingen
bildinterpolering eller övertoning av dubbla händer har införts.

Den tidigare AI-exempelpersonen laddas och visas inte längre. Utan ett
avkodat riktigt klipp visas ingen dealer. Byte och avbrott frigör videokällor.
Kortgeometri och animation använder befintlig Three.js; ingen ny fysikmotor.

Verifiering 2026-11-07: 36/36 riktade Node-tester för regler, synk, posekedjor,
avbrott och resursfrisättning. Lokalt Chromium-prov vid 4× uppspelning täckte
PAOW:s yta 4 och Argas yta 1–4/7, PNG/3D i mittvyn, initialgiv, vändning,
spelarens extrakort och tre extra dealerkort med rätt avslutande PAOW-variant.
Separat långsamt pausprov bekräftade stillastående videotid/kort vid bords-
och kamerabyte, avbrott och frisläppta videokällor. Ingen AI-exempelbild begärdes.
Argas granskningstur har 108 steg och inga metadata-motsägelser i posekedjan;
en direkt begäran efter ett spärrat pos5-klipp gav 404. Dessa tester är inte
en garanti för upplevd bildfrekvens eller felfria masker på alla bildrutor.

Detta är ett teknik- och gestaltningsprov. Modellen är konstruerad för studien,
inte skannad, spelkalibrerad eller ett godkänt slutbord. Haren är borttagen.
Lövprovet använder 36 små böjda 3D-blad med tumling och sidodrift; det är
en proceduranimation, inte fotograferade eller simulerade löv. En förenklad
höjdgräns undviker att bladen faller rakt igenom bordet; ingen kollisionsmotor ingår.

## Teknik och begränsningar

Three.js **r180**, befintlig vendorversion i repot, återanvänds läsande. Ingen
fil under `services/game/public` ändras. Geometrin har bordsplan, infälld spelyta,
öppen läderring, träförkläde, två ben, fötter och tvärstag. Benens fötter möter
markplanet vid y=0. Trä använder fotograferad färg, normaler och roughness;
läder och tyg använder fotograferade normal-/roughnesskartor med valda färger.
Tygets karta är väv från denim, **inte** uppmätt blackjackfilt.

Skogen är ett verkligt 360°-foto på `GroundedSkybox`: plan projicerad mark och
en avlägsen omgivning. Projektionshöjden 8 är en visuell skala, inte ett uppmätt
kameramått. Träden har ingen individuell geometri eller djupmätning. Stora
kameraförflyttningar kan därför avslöja utdragna bilder och fel perspektiv.
Det är inte en fotogrammetrisk rekonstruktion av skogen.
En separat plan 3D-markyta med fotograferat skogsgolv, normaler och roughness
täcker panoramats utdragna stativpunkt under bordet. Kanten tonas ut mot panoramat.

En directional light ger shadow maps från bordet mot markplanet och dess
egna delar. Hemisphere-ljus och en PMREM av panoramat ger omgivningsljus.
Panoramat är **tonmappad LDR**, inte ett HDR-ljusprov. Molnet ändrar solstyrka,
omgivningsintensitet och panoramats färg. Fotots befintliga skuggor och ljusfläckar
är fortfarande inbakade, så hela skogen blir inte fysikaliskt återbelyst.

Solnedgång sänker och färgar samma solljus för bord och mark, med längre riktiga
skuggor. En gemensam mjuk skugggräns i världens x/z-koordinater läggs på
panoramat, marken och bordsmaterialen. Den är stilla i världen när kameran
flyttas. Den är **en konstnärlig skuggmask**, inte en uppmätt terrängskugga:
bergets/skogens djup, dolda ytor och fotots befintliga skuggor är okända.
För korrekta skuggor längs verkliga berg och träd krävs djup/geometri eller
separata lager med kalibrerade masker. Solljusets sänkning slutar vid skymning;
provet visar ingen fysisk solskiva eller astronomiskt beräknad solbana.

Rekommenderad väg för slutkvalitet: formge eller skanna bordet, bearbeta och
referensrendera i Blender/Cycles, exportera glTF/GLB med PBR-material och använd
Three.js för interaktionen. För större kamerarörelser behövs skannad miljö,
fler fotoprojektioner eller modeller för närliggande träd. Ett enda foto innehåller
inte de dolda sidorna. Gaussian splats är ett annat möjligt miljöspår, men har
inte implementerats eller utvärderats här.

## Bildkostnad och anpassning

| Panorama | Faktiska filbytes | En RGBA8-kopia | Ren överföring vid 10 Mbit/s |
| --- | ---: | ---: | ---: |
| 4096 × 2048 AVIF | 1 032 861 | 32 MiB | 0,83 s |
| 2048 × 1024 AVIF | 306 672 | 8 MiB | 0,25 s |
| 1024 × 512 AVIF | 75 906 | 2 MiB | 0,06 s |

Sju bordsmaterialkartor tillför **473 212 byte** och tre markkartor **1 190 280 byte**.
Three.js och programmet tillkommer.
Tiderna är beräknade, inte uppmätta nätladdningar. Avkodning, latens, mipmaps,
PMREM, shadow maps och skärmbuffertar tillkommer till trafik/minne.
En 4096-bild runt 360° ger cirka **1024 källpixlar per 90°**, inte en 4K-bild
i varje blick. För skarpa breda vyer behövs högre panorama eller bildrutor
som laddas för det aktuella synfältet.

Automatik väljer 1024 vid datasparläge, 2G/3G eller högst 2 GiB rapporterat
enhetsminne; annars 2048/4096 efter visningsbredd och pixeltäthet. Nät- och
minnes-API:erna saknas i vissa webbläsare. Då är skärmen beslutsunderlaget,
inte bevis på snabb anslutning. Manuellt val finns. Om större panorama
misslyckas provas 1024; om även det misslyckas visas modellen med neutral
bakgrund och felmeddelande. Alla varianter kräver AVIF-avkodning.

Gamla panoramatexturer och PMREM frigörs vid byte; sena svar får inte ersätta
ett nyare val. Aktiva rörelser ritas i webbläsarens bildrytm, med högst 2200
renderpixlar i bredd. Paus stoppar molnklockan. Dold flik stoppar renderingen.
Minskad rörelse börjar pausad. Svaga datorer och riktiga telefoner är inte provade.

## De befintliga dealerfilmerna

Filmerna kan återanvändas, men deras fotograferade perspektiv ändras inte bara
för att videon hamnar i 3D. Att vrida blicken från samma stol ger inte en ny
bildvinkel av personen. Att flytta till en annan stol gör det, och kan då avslöja
det platta lagret. En yta som alltid vänds mot kameran döljer kanten men får
dealern att vrida sig med betraktaren, med risk för glidande händer och fel kortkontakt.

| Väg | Befintliga klipp | Kamerafrihet / begränsning |
| --- | --- | --- |
| Frilagd video bakom 3D-bordet, rekommenderat första prov | Behåll klipp, ljud och tidslinje | Blick och zoom från vald stol; begränsad sidoförflyttning som kalibreras visuellt |
| Video med djupkarta på en enkel kroppsform | Kräver tidsstabil segmentering/djup per bildruta | Små perspektivändringar; dolda sidor saknas och händer/hår kan ge artefakter |
| Synkroniserade tagningar från flera kameror | Befintlig frontvy kan vara en av vyerna | Större sittplatsbyten, men varje klipphändelse behöver kompatibla vinkelversioner |
| Riggad/skannad 3D-dealer eller volymetrisk inspelning | Befintliga klipp är referens, inte automatiskt full 3D | Störst frihet, nytt material- och animationsarbete |

Första integrationen bör låta den befintliga uppspelaren fortsätta äga klippval,
övergångar och synkroniserat tal, och föra dess redan komponerade dealerbild till
en transparent textur på ett fast plan bakom bordet. Befintlig friläggning måste
bevaras; en vanlig MP4 blir inte transparent av `VideoTexture`. Djupordning mot
bordet, handrörelser och kortankare måste kalibreras och verifieras per vy.
En scenplacering får inte ändra klippens bytes, identiteter eller bildrutebindning.

### Alla klipp i det lokala provet

`.cache/room-study/clip-library/manifest.json` binder **42 unika originalklipp**
till exakt SHA-256, fil, händelse, variant och start-/slutpose. 51 registreringar
i underlaget motsvarar dessa 42 olika byteinnehåll. Samtliga 42 har hämtats
läsande, hashverifierats och kontrollerats med ffprobe: H.264, 1080 × 1920,
24 fps, utan ljud. Tillsammans är de 99 344 281 byte.

Det ursprungliga inventeringsprovet innehöll **112 steg**, 193,71 sekunder inklusive andningsvila och
VILA/REDO-bryggor. Det täckte alla 42 filer, inklusive den tysta gestfilen som
delas av talfacken. Detta är en lokal klippgenomgång; inga repliker genereras
och inga spelhändelser körs. En full loop med alla 112 naturliga klippslut har
verifierats i Chromium vid 8× hastighet, med bordsväxling under genomgången.
Det bevisade uppspelning/sekvensering, inte visuell acceptans av varje bildruta.

Efter användarens bildfynd granskades första, mellersta och sista helbilden
ur samtliga 42 klipp: **126 bilder**. Alla fyra varianter för både position 5
och 6 innehåller inbakade ridåer/publik. Dessa åtta referenser är nu uteslutna
ur serverns tillåtelselista och rundans områden. Kvarvarande 34 passerade
dessa stickprov; det är inte ett godkännande av varje bildruta. Deras
granskningsspellista får nya VILA/REDO-bryggor där borttagning kräver det.
Originalen ligger kvar orörda i den privata cachen.

PAOW:s lokala katalog har 14 poster: grundklipp, två avslutande actionvarianter
och ett härlett övergångsutdrag. SHA-256, storlek och ffprobe verifierades.
42 helbildsstickprov visade samma gröna inspelningsmiljö utan ridå/publik.
Källor, härledda hashvärden och bildmätningar finns i den privata cachen
`paow-library/manifest.json` och `paow-library/visual-cues.json`.

Servern exponerar en sanerad klipplista och bara manifestets uttryckliga
filnamn. Video läses vid behov med byteintervall; hela biblioteket laddas inte
vid sidstart. Föregående bild ligger kvar tills nästa klipp har avkodats.
Källa och metadata stannar i den ignorerade cachen, utanför Git.

Nästa klipp förladdas och får sin första bild avkodad medan det aktuella spelas.
Bufferten innehåller högst ett kommande klipp; manuellt val, egen fil och
återställning tömmer den. Oförändrad videogeometri återanvänds. Aktiva rörelser
ritas i webbläsarens bildrytm utan den tidigare separata 32 ms-gränsen.
Det skapar inga nya bildrutor i originalets 24 fps och garanterar inte 60 fps
på svag hårdvara. Någon övertoning som kan dubblera händer/kort har inte lagts in.

Kontrollerat jämförelseprov: Chrome/SwiftShader, 120 ms extra fördröjning per
videobegäran, 4× uppspelning, tio övergångar. Medianen från `ended` till nästa
`playing` var 320,6 ms före och 257,3 ms efter ändringen, cirka 20 % lägre.
Det är ett simulerat prov av laddningsuppehåll, inte en mätning på användarens
skärm eller av faktisk visad bildfrekvens. Testdata finns i den privata cachen
som `playback-before.json` och `playback-after.json`.

### Det ursprungliga idle-provet

Den lokala kopian är **Arga clownen**, `arga-clownen_vila_andning_01.mp4`,
`idle.ready` / `standard`: **1080 × 1920, 24 bilder/s, 39 bildrutor, 1,625 s,
1 111 420 byte**. Det är en befintlig andningsloop, inte en nygenererad video.
Klipplängden är uppmätt med ffprobe; detta äldre klipp har inte den nya
genereringens generella femsekunderslängd.

- SHA-256: `d767eea983f72686cc6465eea897ee5fa99f1123643097d7fd08ed218acbec6f`.
- Klippkartan i jobbet `fd159658-990a-4d2b-b8bc-f75d41e44fed` och objektet under
  `croupier/media/dealers/arga-clownen/review/uploads/422eb106-c285-5cc4-ba68-7be307b54457/`
  pekar på samma hash. Det visar ursprung och byteidentitet, inte aktuell
  liveaktivering, spelkalibrering eller visuellt godkännande.
- Kopian ligger gitignorerad i `.cache/room-study/real-dealer/idle.mp4`;
  `source.json` bredvid bär ursprungsuppgifterna utan nycklar. Bara denna MP4
  exponeras som `/local-media/dealer-idle.mp4` av loopbackservern.
- På en annan checkout behöver kopian finnas på samma lokala sökväg.
  Annars visas ingen dealer och ett meddelande. Webbsidan hämtar aldrig
  produktmedia, nycklar eller annan data från molnet.

`green-screen.mjs` frilägger klippet under uppspelning med grön dominans,
mjuk alfakant och reducerat färgspill. Det är en lokal anpassning av principerna
i repots kompositör, inte en ersättning för produktens fulla friläggning.
Hela bildhöjden används nu så att händer och kort nedanför idle-utsnittet
finns kvar. En liten statisk mask döljer kortskon i just andningsloopen;
övriga klipp behåller den eftersom en fast mask annars kan kapa handen.
Mörkgrönt från det gamla bordets nederdel friläggs utan västens mörkerskydd.
Ingen mask eller geometri ändrar originalfilens bytes.

**Passa mage och händer mot bordet** är ett avstängningsbart jämförelseprov.
I originalfilmen slutar västen runt källrad 800 medan händerna når cirka 918.
Den tidigare lodräta bilden passade händerna till bordet och lyfte därmed
västens nederkant cirka 0,12 scenenheter. En enda höjdkoordinat kunde inte
passa både den lodräta bålen och händerna på det gamla horisontella bordet.

`dealer-surface.mjs` fördelar nu bilden på en lodrät överdel och en horisontell
nederdel vid 41,8 % av bildhöjden för 3D-bordet. Projektion från en fast
referenskamera bevarar bilden framifrån. För PNG projiceras bilden i stället
till samma lutande bildplan som bordet. Detta förbättrar frontkontakten men
är **inte återvunnet kroppsdjup**: lyfta armar som korsar delningen och sidovyer
kan fortfarande deformeras. Nio pose-stickprov stöder delning runt rad 800;
det är inte individuellt kalibrerat för alla klipp. Avstängt läge visar det
tidigare glappet. Modellen byter inte form med den faktiska betraktarens blick.

Samma färgjustering och skuggfält i världens koordinater påverkar bordet och
filmen medan den spelas. **Klippet följer scenens ljus och skugga** kan stängas
av för att jämföra med klippet utan dessa två justeringar. Scenens tonmappning
är fortfarande aktiv. Personen har ännu inga yt-normaler och kastar ingen
egen kroppsskugga: ursprungsfilmens ansiktsljus och inbakade skuggor finns kvar.

Denna demo innehåller **ingen integration med produktens dealeruppspelare**;
produktens spelmotor, tal och övergångskomposition testas inte här. Den lokala
kortpanelen styr en separat träningsrunda utan pengar.
Videon är ljudlös och kan gå i följd eller loopa ett valt klipp.
`Prova lokal PNG eller video` kan även läsa en användarvald fil direkt i
webbläsaren via en tillfällig blob-URL; inga uppladdningar görs. Friläggning och
ytpassning ovan gäller de listade riktiga klippen. Andra MP4-filer
förblir opaka; PNG/WebM med alfa kan redan vara frilagda. AI-stillbilden finns
inte längre i gränssnittet.
Byte av fil eller **Dölj dealern** pausar videon, frigör texturen
och återkallar blob-URL:en.
Paus, dold flik och dold dealer stoppar det lokala videoprovet.
Scenens **Återställ** behåller vald dealer men återställer vy och ljus.
Underlag i repot: `docs/media/PRESENTATION-RUNTIME.md`, särskilt medieformat och
rörligt tal. [Three.js VideoTexture](https://threejs.org/docs/pages/VideoTexture.html).

### Nästa steg för mer trovärdigt ljus

Under **Jämför ett förberett ljusprov · idle** finns en lokal före/efter-video.
Den visar ett redan kört FFmpeg-prov med färg och fasta mjuka ljusmasker;
det är inte neural återbelysning. Originalets 39 bildrutor och samtliga
tidsstämplar/durationer är bevarade i varianten. Jämförelsefilen är förminskad.
[Ljusstudien](RELIGHTING.md) redovisar exakt metod, lokal kapacitet och vad
som återstår för ett verkligt AI-prov. Inga modeller installerades eller
hämtades; inga klipp skickades till en genereringstjänst.

Ett idle-klipp kan fortsätta vara video. Första steget ovan färgmatchar och
lägger gemensam skugga på bildytan. Ett förberett alternativ är tidsstabila
omljussatta videovarianter för dag, moln och skymning; ett annat är uppskattat
djup och normaler per bildruta för styrbar ytrespons. Det kräver ny visuell
kontroll av identitet, hår, händer, tidsstabilitet och klippövergångar.
[Comprehensive Relighting, CVPR 2025](https://openaccess.thecvf.com/content/CVPR2025/html/Wang_Comprehensive_Relighting_Generalizable_and_Consistent_Monocular_Human_Relighting_and_Harmonization_CVPR_2025_paper.html)
visar forskning om återbelysning av människor från monokulära bilder/video;
ingen sådan modell har körts eller kvalitetsbedömts i denna studie.
För en faktiskt ny sidovy behövs dessutom nya vyer eller en geometrisk
rekonstruktion. Omljussättning ensam skapar inte säkra dolda sidor.

### PNG jämfört med 3D

PNG-bordet visas på ett fast plan, med en mjuk kontaktmarkering på golvet.
Det har inga verkliga sidoytor och kastar ingen geometriskt korrekt bordsskugga.
Det får samma färgton och vandrande skuggmask som resten av scenen, men dess
fotografiska ljusfläckar är inbakade. En bra frontvy är därför inte bevis på
att det fungerar från plats ett. PNG-bordet och 3D-modellen är olika utformningar;
jämförelsen visar teknikerna, inte exakt samma objekt återgivet två gånger.

Första produktprovet bör hålla dealer och PNG-bord vid samma kalibrerade frontvy,
med fri blick och zoom. Med 3D-bord kan kameran röra sig, men dealerfilmen är
fortfarande platt. Varken PNG eller GLB återskapar den filmade personens dolda sidor.
Hand- och kortkontakt behöver kontrolleras på riktiga klipp innan någon vy godkänns.

## Lokala jämförelsebilder

- [PNG-bord](assets/table-photo.png): återanvänd AI-genererad bild från det
  tidigare lokala provet, 1774 × 887 RGBA, 1 874 762 byte. Inte ett fotografi.
- [Exempelperson](assets/dealer-example.png): tidigare bild med det inbyggda
  bildgenereringsverktyget (`imagegen`), 1024 × 1536 RGBA, 1 424 232 byte.
  Fiktiv person, ingen befintlig produktdealer. Den laddas eller serveras inte
  längre; därmed försvinner blinkningen före första riktiga klippet.
- PNG-bordet tillför cirka 1,87 MB och 6 MiB för en RGBA-kopia. Det laddas även
  om 3D-bordet väljs; panoramats kvalitetsval gäller inte bordets PNG.

Prompt för exempelpersonen (inbyggt verktyg, `transparent_background: true`):

> Use case: photorealistic-natural. Asset type: transparent PNG cutout for a local
> 3D casino room layout demonstration. Create ONE fictional adult male casino
> dealer, age about 40, standing facing straight toward the camera. Full body
> from hair to shoes fully visible, centered, realistic average human proportions,
> black tailored waistcoat, white long-sleeved shirt, slim black tie, charcoal
> trousers, dark shoes. Friendly professional neutral face with detailed natural
> skin, no glamour retouching. Forearms reach gently forward at waist height,
> relaxed open hands as if about to deal at a table, but NO TABLE and no cards,
> no objects. Camera directly in front, natural 70mm photographic perspective,
> camera at chest height, no tilted pose. Soft neutral daylight from upper
> camera-left, no dramatic lighting, no cast background shadow. Premium realistic
> editorial portrait photograph, crisp fabric and skin detail, not a 3D rendering
> or illustration. Genuine transparent alpha background with clean hair edges,
> no scenery, no text or logo, no checkerboard painted into image. Tight portrait
> canvas with 4 percent clear margin around the entire figure.

## Inspirationslänkar

- [Immersive Web-mallen](https://immersive-web-sdk-starter-app.vercel.app/) är
  en WebXR-startpunkt för VR/AR. [Källprojektet](https://github.com/meta-quest/iwsdk-v0-template/)
  beskriver SDK och användning. Det är ett möjligt framtida headsetspår,
  inte i sig en lösning för dealerfilmernas saknade sidovyer.
- [v0 IRL](https://v0-irl-landing-template-is.vercel.app/) är användarens
  visuella referens för ett naturligt kort. I webbläsaren visas det hängande
  kortet; sidans nätladdning använder `card.glb`, `card-base-dark.png` och en
  lanyard-textur. Det är en 3D-modell med bildmaterial, samma grundidé som här.
  Ingen kod eller tillgång därifrån har kopierats till denna studie.

## Produktens befintliga bildkrav, lästa men inte ändrade

- `apps/studio/lib/ai-image-contract.mjs`: AI-bakgrund 1920 × 1080, högst
  700 KiB per förslag. Inspirationsbilder begränsas till 1536 px längsta kant.
- `apps/studio/lib/ai-background-api.mjs`: `renderAiProposal` skalar bakgrunden;
  `encodeWithin` sänker kvalitet och till sist mått för bytebudgeten.
- `packages/presentation/contracts/layer-asset-contract.mjs`: uppladdningens
  gräns är 16384 px per kant och 128 MiB, inte rekommenderad arbetsstorlek.
- `packages/presentation/contracts/media-standard-v3.mjs`: scenbindning
  1920 × 1080 är separat från bildens mått. En större textur kräver inte
  större spelkoordinater. Faktiska produktbilder har inte inventerats live.

Ett vanligt foto 3800 × 2160 kräver cirka **31,31 MiB** som RGBA8. Fyra gånger
fler pixlar än 1900 × 1080 betyder inte fyra gånger högre upplevd kvalitet.
Studien är inte ansluten till Admin, spelmotor, Neon, Blob eller publicering.

## Bild- och kodkällor

- [Forest Slope](https://polyhaven.com/a/forest_slope), Andreas Mischok,
  tonmappat original 8192 × 4096. Förminskat och AVIF-kodat med Sharp.
- [Wood Table](https://polyhaven.com/a/wood_table), Dimitrios Savva.
- [Brown Leather](https://polyhaven.com/a/brown_leather), Rob Tuytel.
- [Forest Floor](https://polyhaven.com/a/forest_floor): färg, normaler och roughness
  från 1K-JPG, konverterade till WebP kvalitet 85. Källor följer
  `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/forest_floor/forest_floor_<diff|nor_gl|rough>_1k.jpg`.
- [Denim Fabric](https://polyhaven.com/a/denim_fabric). Ursprungliga 1K-kartor
  minskade till 512 × 512, WebP kvalitet 90. Exakta nedladdningsadresser
  finns i `material-sources.json`.
- Alla Poly Haven-tillgångar har [CC0-licens](https://polyhaven.com/license/).
- `vendor/GroundedSkybox.js` kommer från Three.js r180, MIT, med ändrad
  importväg; licensen ligger bredvid. [Upstream](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/objects/GroundedSkybox.js).

## Tekniska referenser

- [Three.js: GroundedSkybox](https://threejs.org/docs/pages/GroundedSkybox.html)
- [Three.js: skuggor](https://threejs.org/manual/pages/shadows.html)
- [Three.js: material](https://threejs.org/manual/pages/materials.html)
- [MDN: WebGL och minnesbudget](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)
- [MDN: Network Information API](https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API)
