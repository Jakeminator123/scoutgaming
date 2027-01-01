#!/bin/sh
# Avbildens början (ENTRYPOINT): gör i ordning disken som root och kör sedan kommandot som node. Värden monterar en ny disk
# på /data ägd av root, och där får node inte skapa sin mapp. Går det inte att byta till node körs inget.
set -eu

uid=$(id -u)
if [ "$uid" != 0 ]; then exec "$@"; fi

# Bara mappen i DEALERWORKER_MAPP, bara under /data, och inte det som ligger i den. Går vägen genom en länk skiljer de två
# svaren sig åt. Allt annat lämnas orört: går mappen inte att använda nekar programmet starten och säger varför.
onskad=${DEALERWORKER_MAPP:-}
if [ -d /data ] && mapp=$(realpath -ms -- "$onskad" 2>/dev/null) && [ "$mapp" = "$(realpath -m -- "$onskad" 2>/dev/null)" ]; then
  case $mapp in
    /data/?*)
      { mkdir -p -- "$mapp" && chown -h node:node -- "$mapp"; } 2>/dev/null \
        || echo 'Startfilen kunde inte ge DEALERWORKER_MAPP till node.' >&2
      ;;
  esac
fi

# exec, så att Node blir process 1 och får värdens SIGTERM. Utan raden med HOME hade roots hemmapp följt med.
export HOME=/home/node
exec setpriv --reuid=node --regid=node --init-groups -- "$@"
