# Avbilden för dealerworkern. Kontexten är repots rot:
#   docker build --file tjanster/dealerworker/Dockerfile .
# Docker läser Dockerfile.dockerignore bredvid i stället för rotens. prov/avbild.test.ts prövar raderna i båda filerna, och
# jobbet dealerworker i CI bygger och startar avbilden med prov/avbild.ts.

# Samma Node som engines i rotens package.json. Debian 13 (trixie), för i 12 är FFmpeg äldre än det som film/ffmpeg.ts är
# provad med. Summan låser taggen för alla arkitekturer.
FROM node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

# FFmpeg och Python i låsta versioner, ur Debians arkiv för ett visst datum: den vanliga källan tar bort en version när
# nästa kommer. Raden med lib är det som Blender och Pythonpaketen läser ur systemet.
# Arkivet är den enda källan. Signaturen prövas som vanligt, men inte listans sista dag, för den har passerat.
RUN rm -f /etc/apt/sources.list.d/* \
  && echo 'deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg check-valid-until=no] http://snapshot.debian.org/archive/debian/20261225T000000Z trixie main' > /etc/apt/sources.list \
  && apt-get update -o Acquire::Retries=5 \
  && apt-get install -y --no-install-recommends -o Acquire::Retries=5 ffmpeg=7:7.1.5-0+deb13u1 \
    python3.13-venv=3.13.5-2+deb13u5 ca-certificates curl xz-utils \
    libegl1 libgl1 libgles2 libglib2.0-0t64 libsm6 libx11-6 libxext6 libxfixes3 libxi6 libxkbcommon0 libxrender1 \
  && rm -rf /var/lib/apt/lists/*

# Blender, ur den första källan som ger en hel fil med rätt avtryck. Den officiella står först, men den nekar byggmaskiner i
# molnet (403). Resten står i Blenders egen lista över speglar. Avtrycket är låset, inte källan: det kommer ur den officiella
# källans lista, och inget packas upp utan att det har prövats. Versionen byts i alla källor tillsammans med avtrycket.
# En källa som inte svarar, eller ger under 1 MB i sekunden, lämnas efter omkring en halv minut. Duger ingen stannar bygget.
RUN for kalla in \
    https://download.blender.org/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz \
    https://mirror.clarkson.edu/blender/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz \
    https://ftp.nluug.nl/graphics/blender/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz \
    https://mirrors.ocf.berkeley.edu/blender/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz \
  ; do \
    echo "Hämtar $kalla"; \
    curl --silent --show-error --fail --location --proto '=https' --proto-redir '=https' --connect-timeout 10 --speed-limit 1000000 --speed-time 15 --max-time 120 --retry 2 --retry-all-errors --retry-max-time 30 --output /tmp/blender.tar.xz "$kalla" \
    && echo 'dacb8264197a3f7fda6001285a5a506fc97ee943881261c2c3bd63c882f22e05  /tmp/blender.tar.xz' | sha256sum --check --strict \
    && { \
      mkdir /opt/blender \
      && tar --extract --xz --file /tmp/blender.tar.xz --directory /opt/blender --strip-components=1 --no-same-owner \
      && rm /tmp/blender.tar.xz; \
      exit $?; \
    }; \
    rm -f /tmp/blender.tar.xz; \
  done; \
  echo 'Ingen av källorna gav Blender med rätt avtryck.' >&2; \
  exit 1

# De tre modellerna som mätningen läser, tillsammans 42 MB. De är för stora för Git. Versionen står i adressen, och avtrycken är
# desamma som i python/bygge/lokalt.py, som prövar dem igen vid varje läsning. Ett annat avtryck stoppar bygget.
RUN set -e; mkdir /opt/matmodeller; cd /opt/matmodeller; for modell in \
    64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff:face_landmarker/face_landmarker \
    64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b:pose_landmarker/pose_landmarker_heavy \
    fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1:hand_landmarker/hand_landmarker \
  ; do \
    fil="${modell##*/}.task"; \
    curl --silent --show-error --fail --proto '=https' --connect-timeout 10 --max-time 120 --retry 5 --retry-all-errors --output "$fil" "https://storage.googleapis.com/mediapipe-models/${modell#*:}/float16/1/$fil"; \
    echo "${modell%%:*}  $fil" | sha256sum --check --strict; \
  done

# Två Pythonmiljöer, en låsfil var med avtryck per paket: mätningen och bygget kräver olika versioner av samma paket.
# Ett paket som saknas i listan eller har ett annat avtryck stoppar bygget, och inget byggs ur källkod.
COPY tjanster/dealerworker/python/matning.txt tjanster/dealerworker/python/rigg.txt /opt/python/
RUN set -e; for miljo in matning rigg; do \
    python3.13 -m venv /opt/python/$miljo; \
    /opt/python/$miljo/bin/python -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --require-hashes --requirement /opt/python/$miljo.txt; \
  done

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

# Koden ägs av root, och programmet kör som node: det kan läsa koden men inte ändra den. Tjänsten har ingen port.
# Ingen USER här: värden monterar disken ägd av root, så som-node.sh börjar som root, ger arbetsmappen till node och kör
# sedan kommandot som node.
WORKDIR /app/tjanster/dealerworker
ENTRYPOINT ["/bin/sh", "/app/tjanster/dealerworker/som-node.sh"]
CMD ["node", "start.ts"]
