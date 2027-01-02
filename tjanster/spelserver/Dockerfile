# Avbilden för spelservern. Kontexten är repots rot:
#   docker build --file tjanster/spelserver/Dockerfile --build-arg SPELSERVER_COMMIT=<40 hex> .
# verktyg/avbild.test.ts prövar raderna mot det spelservern når, och jobbet spelserver i CI bygger och startar avbilden.

# Samma Node som engines i rotens package.json, och med den samma npm. Summan låser taggen för alla arkitekturer.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

WORKDIR /app

# Först bara paketens package.json, så att lagret med beroendena står kvar när bara koden ändras.
COPY package.json package-lock.json ./
COPY grund/bolag/package.json grund/bolag/
COPY grund/databas/package.json grund/databas/
COPY grund/ingress/package.json grund/ingress/
COPY grund/konton/package.json grund/konton/
COPY grund/planbok/package.json grund/planbok/
COPY grund/publicering/package.json grund/publicering/
COPY grund/slump/package.json grund/slump/
COPY grund/spelbord/package.json grund/spelbord/
COPY spel/blackjack/package.json spel/blackjack/
COPY tjanster/spelserver/package.json tjanster/spelserver/
COPY tjanster/sprites/package.json tjanster/sprites/

# Ur rotens låsfil, och bara det spelservern behöver när den kör: inga utvecklingsberoenden och inga skript.
RUN npm ci --workspace=@scout/tjanster-spelserver --omit=dev --ignore-scripts --no-audit --no-fund --cache=/tmp/npm && rm -rf /tmp/npm

# Det spelservern når, på samma plats som i repot: karnsumma.ts räknar coreSha över mapparna. .dockerignore i roten tar
# bort proven och speltypens klient.
COPY grund/bolag grund/bolag
COPY grund/databas grund/databas
COPY grund/ingress grund/ingress
COPY grund/konton grund/konton
COPY grund/planbok grund/planbok
COPY grund/publicering grund/publicering
COPY grund/slump grund/slump
COPY grund/spelbord grund/spelbord
COPY spel/blackjack spel/blackjack
COPY tjanster/spelserver tjanster/spelserver
COPY tjanster/sprites tjanster/sprites

# Commiten som /version svarar med. Utan argumentet är den tom, och då läser miljo.ts värdens RENDER_GIT_COMMIT.
ARG SPELSERVER_COMMIT=""
# production lyssnar på 0.0.0.0. Utan den lyssnar servern på 127.0.0.1, som ingen utanför containern når.
ENV NODE_ENV=production SPELSERVER_COMMIT=$SPELSERVER_COMMIT

# Filerna ägs av root, och processen kör som node: den kan läsa koden men inte ändra den.
USER node
WORKDIR /app/tjanster/spelserver
CMD ["node", "start.ts"]
