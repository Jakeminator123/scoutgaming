#!/bin/sh
# Workerns start i imagen (Dockerfile ENTRYPOINT). Render monterar disken /var/data ägd av root, men workern kör
# som node (uid 1000). Som root skapas därför snabblägets tillstånd /var/data/snabblage och ges till node; sedan
# släpps rättigheterna med setpriv innan kommandot (CMD) startar, så workern själv kör aldrig som root.
# Misslyckas förberedelsen startar workern ändå; snabblägets steg nekar då med en tydlig felkod.
set -eu
if [ "$(id -u)" -eq 0 ]; then
  if [ -d /var/data ]; then
    { mkdir -p /var/data/snabblage && chown node:node /var/data/snabblage; } \
      || echo '{"event":"studio_worker_state_unprepared","path":"/var/data/snabblage"}' >&2
  fi
  exec setpriv --reuid=node --regid=node --init-groups -- "$@"
fi
exec "$@"
