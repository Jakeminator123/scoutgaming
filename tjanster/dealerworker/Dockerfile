# Avbilden för dealerworkern. Kontexten är repots rot:
#   docker build --file tjanster/dealerworker/Dockerfile .
# Docker läser Dockerfile.dockerignore bredvid i stället för rotens. prov/avbild.test.ts prövar raderna i båda filerna, och
# jobbet dealerworker i CI bygger och startar avbilden med prov/avbild.ts.

# Samma Node som engines i rotens package.json. Debian 13 (trixie), för i 12 är FFmpeg äldre än det som film/ffmpeg.ts är
# provad med. Summan låser taggen för alla arkitekturer.
FROM node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

# FFmpeg i en låst version, ur Debians arkiv för ett visst datum: den vanliga källan tar bort en version när nästa kommer.
# Arkivet är den enda källan. Signaturen prövas som vanligt, men inte listans sista dag, för den har passerat.
RUN rm -f /etc/apt/sources.list.d/* \
  && echo 'deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg check-valid-until=no] http://snapshot.debian.org/archive/debian/20261225T000000Z trixie main' > /etc/apt/sources.list \
  && apt-get update -o Acquire::Retries=5 \
  && apt-get install -y --no-install-recommends -o Acquire::Retries=5 ffmpeg=7:7.1.5-0+deb13u1 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Först bara paketens package.json, så att lagret med beroendena står kvar när bara koden ändras.
COPY package.json package-lock.json ./
COPY grund/bolag/package.json grund/bolag/
COPY grund/databas/package.json grund/databas/
COPY grund/filer/package.json grund/filer/
COPY grund/jobb/package.json grund/jobb/
COPY grund/konton/package.json grund/konton/
COPY grund/publicering/package.json grund/publicering/
COPY innehall/bakgrunder/package.json innehall/bakgrunder/
COPY innehall/bord/package.json innehall/bord/
COPY innehall/dockor/package.json innehall/dockor/
COPY innehall/filmklipp/package.json innehall/filmklipp/
COPY innehall/personer/package.json innehall/personer/
COPY innehall/rigg/package.json innehall/rigg/
COPY innehall/rorelser/package.json innehall/rorelser/
COPY innehall/rorelsescheman/package.json innehall/rorelsescheman/
COPY innehall/scener/package.json innehall/scener/
COPY tjanster/dealerworker/package.json tjanster/dealerworker/

# Ur rotens låsfil, och bara det dealerworkern behöver när den kör: inga utvecklingsberoenden och inga skript.
RUN npm ci --workspace=@scout/tjanster-dealerworker --omit=dev --ignore-scripts --no-audit --no-fund --cache=/tmp/npm && rm -rf /tmp/npm

# Paketen som package.json drar in, i alla led, på samma plats som i repot. Ignorefilen tar bort proven.
COPY grund/bolag grund/bolag
COPY grund/databas grund/databas
COPY grund/filer grund/filer
COPY grund/jobb grund/jobb
COPY grund/konton grund/konton
COPY grund/publicering grund/publicering
COPY innehall/bakgrunder innehall/bakgrunder
COPY innehall/bord innehall/bord
COPY innehall/dockor innehall/dockor
COPY innehall/filmklipp innehall/filmklipp
COPY innehall/personer innehall/personer
COPY innehall/rigg innehall/rigg
COPY innehall/rorelser innehall/rorelser
COPY innehall/rorelsescheman innehall/rorelsescheman
COPY innehall/scener innehall/scener
COPY tjanster/dealerworker tjanster/dealerworker

# Platsen för disken. Mapparna för jobben och filerna väljs i miljön, utan förval: utan disk fick arbetaren ett nytt namn
# vid varje start.
RUN mkdir /data && chown node:node /data

# Bara den här. En värd kan ge sina miljövariabler som byggargument, så ett ARG kunde baka in en hemlighet i avbilden.
ENV NODE_ENV=production

# Koden ägs av root, och processen kör som node: den kan läsa koden men inte ändra den. Tjänsten har ingen port.
USER node
WORKDIR /app/tjanster/dealerworker
CMD ["node", "start.ts"]
