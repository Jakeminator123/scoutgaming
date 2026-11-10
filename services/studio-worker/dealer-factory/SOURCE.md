# Dealer Factory i workern

Dealer Factory v1.7.0 är Jakobs eget verktyg (Python): textbeskrivning eller porträtt → referensbild och fem aleph2-block på
PAOW-banken → 38 klipp, filmad profil och Admin-export. Snabbläget kör den i steget `dealer` (`cli.py keyframe`, `generate`,
`split` och `dealer_factory.admin_export` via `skript/robot/skript/export_admin.py`).

Källan är `video-klipps-gen/dealer-factory/` i återställningsmappen `barbar-raddning/feature-scoutgaming/` på Jakobs stationära
dator, kopierad 2026-11-06 av studio-workerns underagent på Jakobs nattorder. Bara det biblioteket anropar är med: `cli.py`,
`dealer_factory/*.py` och `requirements.txt`, oförändrade. Inte med: bankerna (`bank/`, filmbanken ligger i Blob, se
[workerns README](../README.md#filmbanken-och-materialbanken)), `dealer_outputs/`, `.venv/`, `app.py` och `play.py` (lokalt UI), `player/`,
`examples/`, `docs/`, `tests/` och `tools/` (snabbläget anropar inget där), `.env.example` och inga nycklar.

I imagen ligger koden i `/opt/dealer-factory` med en egen venv (`/opt/dealer-factory/.venv`, `requirements.txt` med de låsta
versionerna i [`constraints.txt`](constraints.txt)). Adaptern kopierar koden till tillståndets `dealer-factory/` före steget,
så att fabrikens `bank/paow-v1` (en länk till den hämtade filmbanken) och `dealer_outputs/` ligger på Render-disken.

Ändrat i repot efter kopieringen (Git bär diffen): `cli.py speech-runpod` och `dealer_factory/runpod_bake.py` (ett bakat
talklipp via RunPod och `services/moving-gpu-worker`, se [workerns README](../../moving-gpu-worker/README.md#bakat-talklipp-fil-operation)),
`cli.py speech-bank`/`speech-series` och `dealer_factory/speech_series.py` (bank en gång per dealer, sedan alla repliker
i talfacken per språk, lokal Docker-GPU eller endpoint, betalda steg bakom flaggor och journal; sedan 2026-11-07 också
bank ur viloklippet och tal-kroppen, `speech-bank --talkropp` och talbasen `talkropp`),
`speech.py` (ElevenLabs röstinställningar som parameter, förvalet oförändrat), `media.py` (ffmpeg på PATH när
imageio-ffmpeg saknas) och `dealer_factory/profile.py` (konstanten för bankens profil-id heter `STANDARD_BANK_PROFILE_ID`, värdet
oförändrat). 2026-11-07 (Standard 2, filmbanken astrid2-v1): `config.py`/`bank.py` (standardbanken ur miljöns
`DEALER_FACTORY_BANK`, annars `bank/paow-v1` som förut; snabbläget sätter den till kedjans bank) och `profile.py` (bankens profil
ur `plan.json` `referenceProfile` under `reference/`, annars PAOW:s fil; `footage` och `method` namnger banken när den inte är PAOW,
PAOW:s profil oförändrad). 2026-11-07 (nyckelbilder i par): `cli.py generate --keyframes <plan.json>` och `pipeline.py` `use_keyframe_plan`/`_run_block` skickar snabblagets plan (`pipelines/snabblage/lib/nyckelbilder.mjs`): referensbilden vid 0 s och vid varje VILA-gräns, ett par 0,25 s före och på gränsen; källan förlängs med sin sista ruta (`media.py` `pad_frames`) när den sista nyckelbilden ligger bortom Runways gräns (källans längd i hela sekunder nedåt), och svaret skärs tillbaka till blockets rutor före QA. `runway_dev.py` `create_video_edit` tar hela nyckelbildslistan. Regeln: poserna låses med nyckelbilder i par (Empas prov, `scoutgaming-recovery/2026-11-07/ny-dealer/empa/nyckelbild-prov/README.md`). Utan plan är anropet som förut. 2026-11-07 (minnet i studio-workern): `media.py` `_run` begränsar ffmpeg till `SNABBLAGE_TRADAR` trådar när workern sätter den (`med_tradar`, containerns CPU-kvot); utan variabeln är anropet som förut. 2026-11-10 (talets röst): ny `dealer_factory/voice.py`; `cli.py speech`, `speech-runpod` och `speech-series` tar `--voice-profile` (dealerns sparade talprofil) och väljer `--voice-id`, annars profilen, annars `ELEVENLABS_VOICE_ID`, med en rad om rösten och källan; `speech_series.py` `take_done` kräver samma röst i bakjournalen. Tabellen nedan gäller fortfarande källmappens filer.

sha256 för filerna som de låg i källmappen vid kopieringen (Git normaliserar radsluten till LF):

| Fil | sha256 |
| --- | --- |
| `cli.py` | `e4961f0c9cfddbcc2b7a274258e30a4d34ffa00698f8258a0f857bbfb7462bea` |
| `requirements.txt` | `ff035cd40d4dc6797f0b3c566ddd8ab88db2e96dd35b9b5bb3d3848893ddd300` |
| `dealer_factory/__init__.py` | `cc2c5dac4dc11571bea16592e07185e19bab3cd0b9aef7afa612facd585c668d` |
| `dealer_factory/admin_export.py` | `5becb52e5022b51e94512dbd1ce562d8baa84c3392b1e6e98453d678bcdcb9bf` |
| `dealer_factory/bank.py` | `f8a53bc3cb2d55c638807514f8df0a3a137f0ea27570c59ba37c0fde0ddb784e` |
| `dealer_factory/config.py` | `cc8af0d6a711b2c90af249b6d4930fda58c852f2c413b3a31e3c5b85783072f4` |
| `dealer_factory/media.py` | `cef37e4663c3dc716c6bab580755d47685274e3c9b42fb6b1e23281b4b9cb1fc` |
| `dealer_factory/pipeline.py` | `9eabe3709ace4e6311f989c907f36bf0fa3d94696e73047a8564ad3bc48e0937` |
| `dealer_factory/profile.py` | `4dba87adb804d435d28d8fb53042b17e63df1c5513b8a8ebc068f163231617e0` |
| `dealer_factory/runway_dev.py` | `1dbebc1652fe266f34b67aae8eb55b02dea4ff3e8b544fded3e6c519cdd76575` |
| `dealer_factory/speech.py` | `a0431f3034e134c4b633a2fe414b933327cf9195be675afa83cb76f4984119ce` |
| `dealer_factory/utils.py` | `5abe1c342f51006bc419fc12bd2df1b39721a43b210b2e174345010365ccb121` |
