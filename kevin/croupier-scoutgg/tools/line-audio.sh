#!/bin/bash
# The sound of every recorded line as a small audio-only file beside the clips (Emil 13 Nov, "she never said 21"):
#   public/media/dealers/<dealer>/repliker-ljud/<lang>/<line>.m4a
# A line's voice was fetched as its whole clip (140-280 kB for a 1.5 s call) at the moment the table named the line; on
# a slow line it came too late and the call was not heard. The audio stream is copied, not coded again (the same samples
# the lip sync was made from), ~25 kB a call. Run from kevin/croupier-scoutgg after lines were added or re-recorded:
#   bash tools/line-audio.sh
set -euo pipefail
for dir in public/media/dealers/*/repliker; do
  [ -d "$dir" ] || continue
  for clip in "$dir"/*/*.mp4; do
    out="${dir}-ljud/$(basename "$(dirname "$clip")")/$(basename "${clip%.mp4}").m4a"
    [ "$out" -nt "$clip" ] && continue
    mkdir -p "$(dirname "$out")"
    ffmpeg -v error -y -i "$clip" -vn -c:a copy -movflags +faststart "$out"
  done
done
