# Snabblägets bibliotek i workern

Kopia av snabblägets portabla bibliotek, byggt av VIDEO-sessionens underagent 2026-11-05 på Jakobs order. Källan är
`<återställningsmappen>/2026-11-05/ny-dealer/skript/snabblage/` på Jakobs stationära dator: `lib/` och `mallar/` är kopierade
oförändrade (Git normaliserar radsluten till LF), medan källmappens CLI `snabblage.mjs` och dess `README.md` stannar där.
README:n är kravlistan för varje steg (Python, ffmpeg, Dealer Factory, Chromium, filmbanken) och planen för `jakob-3`.

Workern kör biblioteket genom jobbtypen `snabblage` ([adaptern](../../kinds/snabblage.mjs)) och [stegprocessen](step.mjs),
som motsvarar CLI:ts `--plan`, `--steg <steg> [--send]` och `--status`. Ändra biblioteket här i Git från och med nu; källmappen
är referens och gallras när webbflödet har tagit över ([workerns README](../../README.md#snabbläget)).

sha256 (början) för källfilerna som de låg i källmappen vid kopieringen (Windows-radslut):

| Fil | sha256 |
| --- | --- |
| `lib/bakgrund.mjs` | `eeadb8e62da9aef3` |
| `lib/beskrivning.mjs` | `ac76c56e23f2e5ac` |
| `lib/bord.mjs` | `7628bd243034c5cc` |
| `lib/dealer.mjs` | `b0c6a4412f030a67` |
| `lib/entreUtgang.mjs` | `fddc1f9dd46fceec` |
| `lib/index.mjs` | `7301f2eedf3b7176` |
| `lib/jobb.mjs` | `c95dbbe1a078d0ae` |
| `lib/kostnad.mjs` | `01811b003ad02761` |
| `lib/lobbymedia.mjs` | `180d3b3f4bdf7fa9` |
| `lib/loopar.mjs` | `6fb534ef7eaf64bc` |
| `lib/matning.mjs` | `30550c51549fbac7` |
| `lib/paket.mjs` | `f97f8af4c946cf62` |
| `lib/placering.mjs` | `9726dad30454ea07` |
| `lib/planera.mjs` | `8a2c0af8ac7ed91e` |
| `lib/portratt.mjs` | `f27f77d7660245d2` |
| `lib/scen.mjs` | `4cd9daa70a5e47c5` |
| `lib/stol.mjs` | `52ecdec1e3ab4c8b` |
| `lib/studiojobb.mjs` | `60327083d52a040f` |
| `lib/util.mjs` | `5b508cb827112ab1` |
| `lib/v3.mjs` | `d0c25a8c06ffb0cd` |
| `lib/py/stol_frilagg.py` | `e0e9388f5bb3fe23` |
| `mallar/bord-3d-v2-n2.table.json` | `c6a3428dc1dcd4bd` |
| `mallar/scen-nordisk-vera.scene.json` | `24ece3325ae04f98` |
| `mallar/stol-sn4.chair.json` | `c28f9b94b022964b` |
| `README.md` | `39952f0609d68316` |
| `snabblage.mjs` | `76280982d9cdca6b` |
