# Fotografi möter 3D: lokal rumsstudie

Starta från repots rot med `node tools/room-study/serve.mjs`, öppna
`http://127.0.0.1:4317`. Använd Node-pinnen i `apps/studio/package.json`.
Ingen installation, build, inloggning eller miljövariabel behövs. Servern
serverar en uttrycklig fillista på loopback, aldrig andra arbetsfiler.

## Prova

1. Välj plats **1, 2 eller 4**. Kameran flyttas runt ett fast bord.
2. Dra för fri position mellan platserna. Välj **Vrid bara blicken** för att
   vrida kameran utan att flytta dess position. Piltangenter flyttar; Hem väljer 4.
3. Växla fotomaterial, trådgeometri och material utan fotografiska kartor.
4. Byt mellan mörkt/grönt och ljust/grått. Geometrin är densamma.
5. Dra molnreglaget. Gemensamt ljus påverkar väv, läder och trä efter deras
   respektive material. Stäng av markskuggorna för att jämföra kontakten.
6. Jämför automatisk, hög, mellan och låg panoramaupplösning.

Detta är ett teknik- och gestaltningsprov. Modellen är konstruerad för studien,
inte skannad, spelkalibrerad eller ett godkänt slutbord. Ingen hare eller
vindanimation ingår efter Jakobs återkoppling på det tidigare bildprovet.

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
