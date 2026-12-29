#!/bin/bash
# Riggproven i Linux (WSL Ubuntu), som CI: node tools/run-*.mjs --postgres-bin <mapp>. Startas från Windows med
#   wsl -- bash /mnt/c/Users/jakem/dev/scoutgaming-arbete/facit-09a3002b/.cache/facit/riggar.sh <namn> [bord|spel|studio|motor|persistens|sigterm ...]
har=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$har/../.." && pwd); cd "$repo" || exit 1
namn=${1:-linux}; shift; val=${*:-bord spel studio motor persistens sigterm}
ut="$har/utfall/riggar-$namn"; mkdir -p "$ut"
node="$har/node-linux/bin/node"; pg="$har/pg-linux/native/bin"
# Arbetskopians .git pekar på en Windows-sökväg; bolagsriggen läser git-läget och behöver dessa två.
export GIT_OPTIONAL_LOCKS=0 GIT_DIR="$(dirname "$(dirname "$repo")")/scoutgaming/.git/worktrees/$(basename "$repo")" GIT_WORK_TREE="$repo"
kor() { n=$1; shift; s=$(date +%s.%N); timeout 900 "$node" "$@" --postgres-bin "$pg" ${filer:-} > "$ut/$n.txt" 2>&1; k=$?
  echo "{\"rigg\":\"$n\",\"kod\":$k,\"sekunder\":$(echo "$(date +%s.%N) $s" | awk '{printf "%.1f",$1-$2}')}" | tee "$ut/$n.json"; }
for v in $val; do case $v in
  bord) kor bord tools/run-shared-table-qa.mjs ;;
  spel) kor spel tools/run-room-game-config-qa.mjs ;;
  studio) kor studio tools/studio-isolated-qa.mjs ;;
  motor) for filer in test/access/engine-public-routes-http.mjs test/blackjack/table-http.mjs test/access/partner-launch-http.mjs test/access/cloud-admin-bootstrap.mjs test/access/vercel-frontend-origin.mjs test/access/game-entry-auth-http.mjs test/blackjack/blackjack-entry-http.mjs; do kor "motor-$(basename "$filer" .mjs)" tools/run-engine-qa.mjs; done; filer= ;;
  persistens) filer=.cache/facit/persistens-lokal.mjs; kor persistens tools/run-engine-qa.mjs; filer= ;;
  sigterm) s=$(date +%s); "$node" --test ops/cloud/test/shutdown.test.mjs > "$ut/sigterm.txt" 2>&1; k=$?; echo "{\"rigg\":\"sigterm\",\"kod\":$k,\"sekunder\":$(( $(date +%s) - s ))}" | tee "$ut/sigterm.json" ;;
esac; done
