# Fotografi möter 3D: lokal rumsstudie

Starta från repots rot med `node tools/room-study/serve.mjs`, öppna
`http://127.0.0.1:4317`. Använd Node-pinnen i `apps/studio/package.json`.
Ingen installation, build, inloggning eller miljövariabel behövs. Servern
serverar en uttrycklig fillista på loopback, aldrig andra arbetsfiler.

## Prova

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
ett nyare val. Renderingen begränsas till cirka 30 bilder/s och högst 2200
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

En frilagd video kan färgmatchas och få en gemensam skuggmask, men ansiktets
inbakade ljus är fortfarande fotograferat. Full återbelysning kräver mer data.
Denna demo innehåller **ingen dealerintegration** och läser inga produktklipp.
Underlag i repot: `docs/media/PRESENTATION-RUNTIME.md`, särskilt medieformat och
rörligt tal. [Three.js VideoTexture](https://threejs.org/docs/pages/VideoTexture.html).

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
