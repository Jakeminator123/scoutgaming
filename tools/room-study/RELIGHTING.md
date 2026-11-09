# Lokalt prov av dealerbelysning

Status 2026-11-07: ett kört färg-/ljusmaskprov, **inte neural återbelysning**.
Detta är en fristående studie i `.cache/room-study/relight-study/`.
Produktkod, originalvideo och godkända mediebytes ändras inte.

## Kör det avgränsade provet igen

Från denna worktrees rot, med redan installerad FFmpeg:

```powershell
& .\.cache\room-study\relight-study\run-study.ps1
```

Skriptet binder sig till `.cache/room-study/real-dealer/idle.mp4` med SHA-256
`d767eea983f72686cc6465eea897ee5fa99f1123643097d7fd08ed218acbec6f`.
Det nekar ett annat klipp eller tillkommet ljud. Det kontrollerar källans hash
före/efter och jämför samtliga bildrutors PTS och duration.
FFmpeg kör högst fyra trådar per decoder/filter/encoder. Ingen installation,
modellhämtning, uppladdning eller nätkontakt görs av skriptet.

| Artefakt i studiecachen | Innehåll |
| --- | --- |
| `idle-preprocessed-warm-left.mp4` | 1080 × 1920, 24 fps, 39 bildrutor, 1,625 s; samma bildutsnitt och tidsstämplar |
| `compare-original-left-preprocessed-right.mp4` | Granskningskopia: original vänster, prov höger, båda skalade likformigt till 540 × 960 |
| `face-first-middle-last.png` | Övre halvan av jämförelsen; rader för originalbildruta 0, 19, 38 |
| `verification.json` | Käll-/resulthash, dimensioner, bildruteantal, alla PTS/duration och avgränsningar |
| `preprocess-filter.txt` | Exakta FFmpeg-uttryck, reproducerbara av `run-study.ps1` |

## Vad provet faktiskt gör

Två fasta mjuka fält i bildkoordinater ändrar RGB-kanalernas förstärkning:
varmare vänsterljus och svagt svalare högerljus. En grön-dominansmask försöker
undanta green screen. Detta är färgbehandling i kodad färgrymd och H.264-omkodning.
Det återskapar inte normaler, djup, material, verklig ljustransport eller skuggor.
Originalets ljus/skuggor finns kvar. Fälten följer inte huvudrörelser; gröna kanter
kan påverkas. Varken exakt matting eller fysikaliskt korrekt färg är visad.

Det provade klippet visar en person med clownmask och starkt färgat hår.
Resultat för mänskliga ansikten kan därför inte förutsättas gälla maskmaterialet.
Ett kort ljudlöst idle visar inte tal, läppsynk, klippövergångar eller stabilitet
under stora rörelser. 100 % tidsstämpeltäckning gäller endast dessa 39 bildrutor.

## Kontrollerad lokal kapacitet

- NVIDIA GeForce RTX 3060: 12 288 MiB VRAM, drivrutin 621.14 (`nvidia-smi`).
- Installerad och registrerad Python: 3.13.11 i `C:\Program Files\Python313`.
  Den miljön har NumPy/OpenCV men saknar torch, diffusers, transformers och onnxruntime.
- Ingen `.venv`/`venv` i denna checkout. Kontrollerade standardplatser för ComfyUI
  och Torch Hub saknas. Hugging Face-cachen har MiniLM, inga relighting-vikter.
- Inventeringen var avgränsad till registrerad Python, dessa kända platser och
  relevanta direkt under `dev`; andra diskar och miljöer har inte genomsökts.
- Ett neuralprov kunde därför inte köras med redan tillgängliga beroenden.
  12 GB-kortets verkliga kapacitet för modellerna är **inte uppmätt**.

## Primärkällor och nästa konkreta neuralprov

**Comprehensive Relighting (CVPR 2025)** är den mer direkta referensen för
mänsklig video med styrd belysning och bakgrundsanpassning. Den använder normal-
baserad shading, ljuskonditionering och en temporal modul med feature-blandning.
Störningar i mask/normaler påverkar tidsstabiliteten. Den officiella projektsidan
länkar paper/material, men ingen körbar kod eller modellhämtning kunde verifieras
där. Referensen ger alltså inte en färdig lokal runtime.
[Projekt](https://junyingw.github.io/paper/relighting/),
[metod och begränsningar](https://arxiv.org/html/2504.03011v1).

**Light-A-Video (ICCV 2025)** har en offentlig implementation. Dess CLA och PLF
angriper varierande ljuskällor och flimmer mellan bildrutor. För ett första
neuralprov är detta den mer konkreta kodbasen. Officiell standardväg använder
Python 3.10 och IC-Light, RealisticVision samt AnimateDiff Motion Adapter;
modellhämtning sker automatiskt i standardkoden. Ingen av dessa hämtningar eller
installationer har gjorts här.
[Officiell kod och runtime](https://github.com/bcmi/Light-A-Video),
[beroenden](https://github.com/bcmi/Light-A-Video/blob/main/requirements.txt),
[papper](https://openaccess.thecvf.com/content/ICCV2025/papers/Zhou_Light-A-Video_Training-free_Video_Relighting_via_Progressive_Light_Fusion_ICCV_2025_paper.pdf).

Den oförändrade demonstrationen passar **inte** mediekontraktet:
`lav_relight.py` skriver 8 fps (rad 209); `utils/tools.py` använder center crop
(rad 8–20, 72–93), och exempelkonfigurationen är 512 × 512. För denna källvideo
skulle 39 bildrutor exporterade vid 8 fps bli 4,875 s i stället för 1,625 s.
[Exportkod](https://github.com/bcmi/Light-A-Video/blob/main/lav_relight.py#L209),
[inläsning](https://github.com/bcmi/Light-A-Video/blob/main/utils/tools.py#L8),
[exempelkonfiguration](https://github.com/bcmi/Light-A-Video/blob/main/configs/relight/car.yaml).

Nästa avgränsade steg, efter separat mandat för beroenden/modellhämtning:

1. Förbered en isolerad kompatibel Python/CUDA-miljö och lokala verifierade
   vikter; provkör sedan med nätåtkomst avstängd. Mät VRAM på detta 12 GB-kort.
2. Använd samma 39 bildrutor. Börja med en likformigt skalad 288 × 512-proxy
   (samma 9:16-format), utan beskärning, bildinterpolering eller ändrad fps.
   Skala inte upp och kalla det återvunnen originaldetalj.
3. Ange en konkret ljusreferens från det valda rummet och önskad ljusriktning.
   LAV kräver inte nya multikameratagningar för ett försök. En stabil foreground-
   mask behövs om bakgrunden ska skiljas ut; normaler/ljuskoefficienter behövs för
   den geometristyrda Comprehensive-metoden, inte som ett påhittat LAV-krav.
4. Anpassa läsare/export till källans bildgeometri och sparade tidslinje.
   Återanvänd kontrollen av varje bildrutas PTS och duration. Bedöm därefter
   maskens material, ansikts-/handdetaljer, flimmer och rörelser i hela provet.
   Nästa talprov måste även behålla ljudströmmen och verifieras för läppsynk.

Inga resurser startas i bakgrunden av denna studie; FFmpeg avslutas efter provet.
Studien är inte inkopplad som produktpipeline och har ingen leveransacceptans.
