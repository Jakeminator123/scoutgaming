# Studio-workern för Render. Bygg från repots rot (Render: dockerContext ".", se render.yaml):
#   docker build -f services/studio-worker/Dockerfile .
# Dockerfile.dockerignore begränsar byggkontexten till filerna nedan; inga nycklar, media eller lokala data.
# ffmpeg/ffprobe och Python 3 finns för kommande jobbtyper (klippmätning, Dealer Factory); inga
# rekommenderade paket, så imagen hålls liten.
FROM node:24.22.2-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Låsta beroenden i ett eget lager: en kodändring installerar inte om dem.
COPY services/studio-worker/package.json services/studio-worker/package-lock.json services/studio-worker/
RUN npm --prefix services/studio-worker ci --omit=dev --ignore-scripts
# Bara det workern laddar. test/image-closure.test.mjs kontrollerar listan mot importerna.
COPY packages/studio-registry/server/studio-jobs-contract.mjs packages/studio-registry/server/studio-job-blob.mjs packages/studio-registry/server/
COPY services/studio-worker/main.mjs services/studio-worker/
COPY services/studio-worker/lib/ services/studio-worker/lib/
COPY services/studio-worker/kinds/ services/studio-worker/kinds/
# Snabblägets bibliotek (källa: pipelines/snabblage/SOURCE.md); steget körs i en egen process (step.mjs).
COPY services/studio-worker/pipelines/ services/studio-worker/pipelines/
ENV NODE_ENV=production PORT=10000
# Arbetskataloger för jobben ligger i /tmp (tmpdir); de tas bort efter varje försök.
USER node
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '10000') + '/healthz').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"
CMD ["node", "services/studio-worker/main.mjs"]
