# ny-dealers skript i workern

Snabblägets bibliotek anropar skript som låg i `ny-dealer/` på Jakobs stationära dator (`<återställningsmappen>/2026-11-05/ny-dealer/`).
De är kopierade hit 2026-11-06 av studio-workerns underagent på Jakobs nattorder, med samma relativa sökvägar som i `ny-dealer/`.
Adaptern ([`kinds/snabblage.mjs`](../../../kinds/snabblage.mjs), `prepareState`) speglar mappen till tillståndets rot
(`/var/data/snabblage/`) före steget, så att biblioteket hittar dem under `roots.nyDealer` som på Jakobs dator och
`robot-import.mjs` läser `<namn>/` och `material/` bredvid sig själv.

| Fil | Steg | Ändring |
| --- | --- | --- |
| `robot/skript/scan_key.py`, `vera-stopp2/patch_floor.py` | dealer (golvkontroll och golvfix, numpy) | oförändrade |
| `robot/skript/timing_check.mjs`, `export_admin.py`, `verify-admin-import.scratch.mjs` | dealer (efterarbetet) | oförändrade |
| `robot/skript/reencode_bf0.py` | dealer (efterarbetet) | 2026-11-07: bankens `plan.json` ur `DEALER_FACTORY_BANK` (kedjans filmbank, paow-v1 eller astrid2-v1), annars `bank/paow-v1` som förut |
| `robot/skript/build_klippkarta_robot.mjs`, `add_roles.mjs`, `add_scene.mjs` | scen, paket (klippkartan) | oförändrade |
| `robot-import.mjs` | paket (`--validate`, offline) | `--repo` och `--ffprobe` ges av biblioteket; Studios lokala material och PAOW-bordets koordinatfil läses ur `<repo>/apps/studio` (2026-11-07; källan pekade på en worktree, `.worktrees/video-studio-1105/apps/video-studio`, som inte finns) |
| `skript/entre-utgang/prep.py`, `finish.py` | entre | Linux: `os.path.join` i stället för `D + r'\fil'`, ffmpeg ur `FFMPEG` eller PATH |
| `skript/entre-utgang/write_v3_full.mjs` | entre | Linux: videostudion ur `SNABBLAGE_STUDIO_APP` och ffprobe ur `FFPROBE` (annars PATH) i stället för den fasta worktree-sökvägen och `studio.local.json`. Variablerna sätts inte ännu: entre körs inte i workern (kräver videostudions server), och den som kopplar in steget sätter dem och registrerar dem i miljöförteckningen |
| `skript/entre-utgang/stills.mjs` | entre | Linux: `--app` eller `SNABBLAGE_STUDIO_APP` i stället för den fasta worktree-sökvägen |

Materialbilderna som stegen läser (`material/36-…`, `37-…`, `38-…`, `31-…`) är media och ligger i Blob som banken
`croupier/bank/snabblage-material/` ([workerns README](../../../README.md#filmbanken-och-materialbanken)), inte här.

sha256 för källfilerna som de låg i `ny-dealer/` vid kopieringen (före Linux-rättningarna; Git normaliserar radsluten till LF):

| Fil | sha256 |
| --- | --- |
| `robot-import.mjs` | `f9ad37f4f41df9101b70ca6b23aa4f6f89c305f326ee0d799749557cdba77399` |
| `robot/skript/add_roles.mjs` | `b9106d599de04014ce5676295479c4c819b5d08b9e311019ae67ded8eda1a4b3` |
| `robot/skript/add_scene.mjs` | `098233fe301a60fbb67a1350e4764399f001e409b23f90051b6c45c27266ad33` |
| `robot/skript/build_klippkarta_robot.mjs` | `c220f3c19ed0c3ad0aaf437c1d8efba46ea669b07e98383ea83395189048bb0d` |
| `robot/skript/export_admin.py` | `7b29c3eded1a694185a4663b0336663d441c997b39a105fac98155665879bb56` |
| `robot/skript/reencode_bf0.py` | `7cf41541583c81927be5cd15cdd0584328b9fabbc67527a1fa9e0191bcbea741` |
| `robot/skript/scan_key.py` | `aceb930e9be2d4a716137871ec63acdb0fa92001f8ce0e29f99d74d379ec30c4` |
| `robot/skript/timing_check.mjs` | `ffc783d0985431a828ee44f32aeab2042df4e8aca957724e629cd7067574e28c` |
| `robot/skript/verify-admin-import.scratch.mjs` | `220fe64f44a3b07293f4b32c06719dd03f977a6ce3cb83995e49933b01267004` |
| `vera-stopp2/patch_floor.py` | `ba921a94727960c14f3b3cd5a49e9cb1a64b203cb5ec8904c5a2f0d748f9f7fc` |
| `skript/entre-utgang/finish.py` | `b60a9684f4d2ca46b2939c82849f0d4061bcc041222e8c68f839a007c4d14005` |
| `skript/entre-utgang/prep.py` | `36837685e03dc1f5e3719804e3493ae271ca065eef477fc4c735e460664e50ab` |
| `skript/entre-utgang/stills.mjs` | `787cd5f3714f9e500ace354e70826d9e9edda14e8db56456b064316b8afff72d` |
| `skript/entre-utgang/write_v3_full.mjs` | `20511b53b8400b7d58848e3d3d295bcad513df17b22681cfd4f9ece4cfef1203` |
