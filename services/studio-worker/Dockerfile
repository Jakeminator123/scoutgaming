# Studio-workern för Render. Bygg från repots rot (Render: dockerContext ".", se render.yaml):
#   docker build -f services/studio-worker/Dockerfile .
# Dockerfile.dockerignore begränsar byggkontexten till filerna nedan; inga nycklar, media eller lokala data.
# ffmpeg/ffprobe och Python 3 (med venv) för snabblägets steg; inga rekommenderade paket.
FROM node:24.22.2-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*
# Python-modulerna för snabblägets skript (numpy, Pillow, scipy; låsta versioner) i en egen venv och ett eget lager.
COPY services/studio-worker/pipelines/snabblage/requirements.txt /opt/snabblage-py/requirements.txt
RUN python3 -m venv /opt/snabblage-py \
    && /opt/snabblage-py/bin/pip install --no-cache-dir --disable-pip-version-check -r /opt/snabblage-py/requirements.txt
# Dealer Factory v1.7.0 (källa: services/studio-worker/dealer-factory/SOURCE.md): venv med fabrikens requirements och de
# låsta versionerna i ett eget lager, koden ovanpå. Adaptern kopierar koden till tillståndet före steget dealer.
COPY services/studio-worker/dealer-factory/requirements.txt services/studio-worker/dealer-factory/constraints.txt /opt/dealer-factory/
RUN python3 -m venv /opt/dealer-factory/.venv \
    && /opt/dealer-factory/.venv/bin/pip install --no-cache-dir --disable-pip-version-check -r /opt/dealer-factory/requirements.txt -c /opt/dealer-factory/constraints.txt
COPY services/studio-worker/dealer-factory/cli.py /opt/dealer-factory/
COPY services/studio-worker/dealer-factory/dealer_factory/ /opt/dealer-factory/dealer_factory/
WORKDIR /app
# Låsta beroenden i ett eget lager: en kodändring installerar inte om dem. /app/node_modules pekar på dem, så att repots
# moduler (sharp och mediabunny för robot-import.mjs och Studios intagskontroll) hittar samma låsta paket.
COPY services/studio-worker/package.json services/studio-worker/package-lock.json services/studio-worker/
RUN npm --prefix services/studio-worker ci --omit=dev --ignore-scripts && ln -s services/studio-worker/node_modules node_modules
# Repots kod som snabblägets steg laddar (test/image.test.mjs kontrollerar listan mot importerna): kontrakten, Studios lib
# och videostudions lib och scen. Ingen app byggs och ingen server startas.
COPY packages/presentation/ packages/presentation/
COPY packages/shared/ packages/shared/
COPY packages/studio-access/ packages/studio-access/
COPY packages/operators/ packages/operators/
COPY packages/director/ packages/director/
COPY packages/studio-registry/server/ packages/studio-registry/server/
COPY apps/admin/lib/ apps/admin/lib/
COPY apps/studio/lib/ apps/studio/lib/
COPY apps/studio/scene/ apps/studio/scene/
# Talbanken (kinds/talbank.mjs): motorns källmängd och bankmanifest (exakt de filer som laddas, inte hela spelmotorn), CPU-poolens
# byggare (bara stdlib och ffmpeg) och den rörliga talworkerns release, som bankjobbets bindning ska ha.
COPY services/game/speech/moving/moving-speech-bank.mjs services/game/speech/moving/moving-speech-bank-artifacts.mjs services/game/speech/moving/moving-speech-bank-manifest.mjs services/game/speech/moving/moving-speech-limits.mjs services/game/speech/moving/moving-speech-pcm.mjs services/game/speech/moving/moving-speech-plan.mjs services/game/speech/moving/moving-speech-timing.mjs services/game/speech/moving/
COPY services/game/storage/blob-media.mjs services/game/storage/
COPY tools/build-moving-speech-bank.py tools/
COPY services/moving-gpu-worker/release.json services/moving-gpu-worker/
# GPU-platsen (kinds/talplats.mjs): mallen för en ny endpoint och bokföringen av workerns images, där den enda versionen för
# releasen ovan är den en ny endpoint får.
COPY services/moving-gpu-worker/endpoint.json services/moving-gpu-worker/
COPY docs/operations/images.json docs/operations/
# Workern. test/image.test.mjs kontrollerar listan mot importerna.
COPY services/studio-worker/main.mjs services/studio-worker/entrypoint.sh services/studio-worker/
COPY services/studio-worker/lib/ services/studio-worker/lib/
COPY services/studio-worker/kinds/ services/studio-worker/kinds/
COPY services/studio-worker/tools/moving-bank-blob.mjs services/studio-worker/tools/
# Snabblägets bibliotek och ny-dealers skript (källa: pipelines/snabblage/SOURCE.md och skript/SOURCE.md); steget körs i en
# egen process (step.mjs).
COPY services/studio-worker/pipelines/ services/studio-worker/pipelines/
ENV NODE_ENV=production PORT=10000
# Arbetskataloger för jobben ligger i /tmp (tmpdir); de tas bort efter varje försök. Snabblägets tillstånd ligger på
# Render-disken /var/data/snabblage när tjänsten har den (render.yaml). Render monterar disken ägd av root, så
# entrypoint.sh startar som root, ger node tillståndsmappen och släpper rättigheterna (setpriv) före CMD: workern kör
# som node (uid 1000), aldrig som root.
ENTRYPOINT ["/bin/sh", "/app/services/studio-worker/entrypoint.sh"]
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '10000') + '/healthz').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"
CMD ["node", "services/studio-worker/main.mjs"]
