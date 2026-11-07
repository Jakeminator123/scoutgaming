from __future__ import annotations

# Runway Dev API (api.dev.runwayml.com). Fältnamnen nedan är kontrollerade mot
# OpenAPI-specen version 2024-11-06 (hämtad 2026-10-29).
API_HOST = "https://api.dev.runwayml.com"
API_VERSION = "2024-11-06"

# Modeller
IMAGE_MODEL = "gpt_image_2_5_flare"   # POST /v1/text_to_image
VIDEO_MODEL = "aleph2"                # POST /v1/video_to_video (max 30 s indata)

# Bildformat för referensbilden: närmaste 9:16 i modellens ratio-lista.
IMAGE_RATIO = "1088:1920"
IMAGE_QUALITY = "high"

# Kostnad (1 kredit = 0,01 USD). aleph2 = 0,28 USD/s enligt Runways modellsida.
VIDEO_CREDITS_PER_SECOND = 28
IMAGE_CREDITS_ESTIMATE = 8  # uppmätt: 6 (text) / 7 (text + identitetsbild)

# Miljövariabler som accepteras för API-nyckeln, i prioritetsordning.
API_KEY_ENV_NAMES = ("RUNWAY_API_KEY", "RUNWAY_API_KEY_DESKTOP", "RUNWAY_API_SECRET", "RUNWAYML_API_SECRET")

# Bank. Snabbläget anger kedjans filmbank (paow-v1 eller astrid2-v1, samma format) i miljön, så att även anrop
# utan --bank (profile_from_current_files i Admin-exporten) läser samma bank som blocken gjordes på.
DEFAULT_BANK_DIRNAME = "bank/paow-v1"
BANK_ENV = "DEALER_FACTORY_BANK"
PLAN_FILENAME = "plan.json"

# Slutklipp i den ordning de exporteras. Namnen följer repots clip-naming.mjs
# (<dealer>_pos1-iu.mp4 osv.).
_TARGETS = ["pos1", "pos2", "pos3", "pos4", "pos5", "pos6", "pos7", "posdealer"]
FINAL_ASSET_ORDER = [
    "idle",
    *[f"{t}{sfx}" for t in _TARGETS for sfx in ("", "-i", "-v", "-iv")],   # Kevins fyra varianter per giv
    "hole", "hole-i", "flip",
    "vila_till_redo", "redo_till_vila",   # skoövergångar, klipps ur pos1-iv
]
# Inga valfria grupper längre: fabriken ger alltid hela Kevin-uppsättningen (38 klipp).
OPTIONAL_ASSET_ORDER: list[str] = []

POLL_SECONDS = 8
MAX_PARALLEL_BLOCKS = 3  # Runway-tiern tillåter 3 samtidiga aleph2-jobb; fler blir THROTTLED
HTTP_TIMEOUT = 120
UPLOAD_TIMEOUT = 600
