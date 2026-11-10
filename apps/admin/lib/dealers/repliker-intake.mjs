// Replikjobbets inlämning i Admin (jobbtypen repliker): workern (services/studio-worker/kinds/repliker.mjs) har lagt varje
// färdigt klipp privat i dealerns mediamapp och lämnar listan; här blir de dealerns taltagningar på samma sätt som när
// talköraren laddar upp dem (services/studio-worker/tools/tal-upload.mjs), men med Admins egna serverfunktioner i stället
// för HTTP med en webbläsarsession:
//
//   registrering  uppladdningens kontrollerade registrering (studio-upload-service.mjs registerStored: bytes, sha256, storlek
//                 och MP4-huvud ur privat Blob, sedan posten) som alternativ med kind speech, talfackets händelse och
//                 situation, recordedSpeech (källa och granskning pending) och anteckningen med rösten (takeNotes)
//   speltid       Admins Mät speltid (studio-media-api.mjs measureMediaTiming), där servern godkänner en bakad tagning
//   standard      talfackens standard i EN projektsparning, och bara när språkets standarder då alla har dealerns röst
//                 (mixedVoiceStandards); en delvis lyckad körning lämnar alltså de gamla standarderna kvar
//
// Inget tas på workerns ord utom vilken röst den använde: postens id och sökväg räknas ur dealern och klippets sha256,
// replikens text ska vara Admins egen (recorded-line-texts.mjs), och rutorna ska stämma med Admins mätning. Samma leverans
// två gånger registrerar inget nytt. Ett anrop gör en begränsad del (budgetMs); workern anropar igen tills done är sant.
import { StudioStorageError } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { replikMediaId, replikMediaPath } from '../../../../packages/studio-registry/server/repliker-contract.mjs';
import { validateVideoMetadata } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { DEFAULT_DEALER_COMPOSITING } from '../../../../packages/presentation/contracts/dealer-compositing.mjs';
import { speechSlotEventId } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { RECORDED_LINE_TEXTS } from '../../../../packages/presentation/contracts/recorded-line-texts.mjs';
import { dealerRecordedVoice, foldTakeStandards, mixedVoiceStandards, nextTakeId, takeNotes } from '../../../../packages/presentation/contracts/recorded-take-voice.mjs';

/** Hur länge ett anrop får arbeta; routens maxDuration (app/api/jobs) ligger väl över. */
export const REPLIKER_INTAKE_BUDGET_MS = 45_000;
const fail = (code, statusCode = 503) => { throw new StudioStorageError(code, statusCode); };
const live = rows => (Array.isArray(rows) ? rows : []).filter(row => row && !row.deletion && !row.classification?.archived);
/** En tagnings eget fel (den nekas, de andra går vidare); allt annat är ett fel i anropet. */
class TakeRefused extends Error { constructor(code) { super(code); this.code = code; } }
const refuse = code => { throw new TakeRefused(code); };

/**
 * runtime (tal-route.mjs talRuntime): loadProject() → projektet med revision, inventory() → {videos},
 * saveProject(next, {expectedRevision, actor}), getMedia(id), registerStored(record, {actor, request, stillAuthorized}) och
 * measure({id, sha256, expectedRevision, actor, signal, authorized}).
 */
export function createReplikerIntake({ runtime, now = Date.now } = {}) {
  if (['loadProject', 'inventory', 'saveProject', 'getMedia', 'registerStored', 'measure'].some(name => typeof runtime?.[name] !== 'function')) fail('studio_native_unavailable');
  return Object.freeze({
    /**
     * job är det körande replikjobbet, delivery workerns kontrollerade leverans (validateReplikerDelivery). stillAuthorized
     * svarar true så länge jobbet körs och ingen bett om avbrytning; den prövas före varje skrivning.
     * Svar: {done, tagningar: [{replik, status: 'ny'|'fanns'|'fel', id?, rutor?, granskning?, standard?, fel?}], halls}.
     */
    async run({ job, delivery, request, signal, stillAuthorized, budgetMs = REPLIKER_INTAKE_BUDGET_MS } = {}) {
      const { dealerId, sprak } = job.payload, actor = job.createdBy, texts = RECORDED_LINE_TEXTS[sprak] ?? {};
      const authorized = async () => { if (await stillAuthorized() !== true) fail('studio_request_rejected', 403); return true; };
      const deadline = now() + budgetMs;
      let units = 0;
      // Det första skrivande arbetet i ett anrop startar alltid; därefter bara medan budgeten räcker.
      const mayStart = () => { if (signal?.aborted) fail('studio_media_inspection_cancelled', 408); if (units > 0 && now() >= deadline) return false; units += 1; return true; };
      const pending = () => ({ done: false });
      let videos = null;
      const videosNow = async () => (videos ??= live((await runtime.inventory())?.videos));
      const project = await runtime.loadProject();
      const dealer = (project?.dealers ?? []).find(row => row.id === dealerId);
      if (!dealer) fail('studio_dealer_missing', 409);

      const rows = [];
      for (const take of delivery.tagningar) {
        const row = { replik: take.replik };
        rows.push(row);
        try {
          // Replikens text är Admins egen: en worker med en äldre textkälla får aldrig en tagning deklarerad med fel text.
          if (texts[take.replik] !== take.text) refuse('text_avviker');
          let eventId;
          try { eventId = speechSlotEventId(take.replik); } catch { refuse('replik_okand'); }
          const id = replikMediaId(dealerId, take.sha256);
          let record = await runtime.getMedia(id);
          if (record) {
            if (record.deletion || record.classification?.archived || record.classification?.dealerId !== dealerId || record.classification?.situation !== take.replik
              || record.sha256 !== take.sha256 || record.size !== take.size) refuse('post_upptagen');
            row.status = 'fanns';
          } else {
            if (!mayStart()) return pending();
            const all = await videosNow();
            // Samma bytes kan bara ha en användning i registret.
            if (all.some(video => video.sha256 === take.sha256 && video.id !== id)) refuse('bytes_finns');
            const mine = all.filter(video => video.classification?.dealerId === dealerId);
            const slot = mine.filter(video => video.classification?.eventId === eventId && (video.classification?.situation ?? '') === take.replik);
            const takeId = nextTakeId('take-1', slot.filter(video => video.classification?.recordedSpeech?.language === sprak).map(video => video.classification.recordedSpeech.takeId));
            // Friläggningen följer dealerns befintliga klipp i samma fack (den tysta gesten), annars vilan.
            const sibling = slot.find(video => video.classification?.compositing) ?? mine.find(video => video.classification?.eventId === 'idle.ready' && video.classification?.compositing) ?? null;
            const recordedSpeech = { schemaVersion: 2, sourceKind: 'embedded-mp4-av', dealerId, lineId: take.replik, takeId, language: sprak, exactText: take.text,
              videoSha256: take.sha256, fps: 24, frameCount: take.rutor, videoTrackId: 1, audioTrackId: 2, entryPose: 'VILA', exitPose: 'VILA',
              source: { status: 'pending' }, review: { status: 'pending' } };
            let classification;
            try {
              classification = validateVideoMetadata({ label: `${dealer.label ?? dealer.name ?? 'Dealer'} · ${take.replik} ${sprak} · ${takeId} · ${take.sha256.slice(0, 8)}`.slice(0, 120),
                notes: takeNotes(take.text, delivery.rost), dealerId, kind: 'speech', eventId, situation: take.replik, role: 'alternative', playback: 'once',
                compositing: structuredClone(sibling?.classification.compositing ?? DEFAULT_DEALER_COMPOSITING), recordedSpeech }, { forWrite: true });
            } catch { refuse('klassning_nekad'); }
            // Bytes som saknas eller inte stämmer i lagret ger studio_upload_bytes_unavailable: workern ombeds försöka igen.
            await runtime.registerStored({ id, sha256: take.sha256, size: take.size, contentType: 'video/mp4', classification, pathname: replikMediaPath(dealerId, take.sha256) },
              { actor, request, stillAuthorized: authorized });
            videos = null;
            record = await runtime.getMedia(id);
            if (!record) fail('studio_media_missing', 409);
            row.status = 'ny';
          }
          if (!record.mediaTiming) {
            if (!mayStart()) return pending();
            record = await runtime.measure({ id, sha256: record.sha256, expectedRevision: record.revision, actor, signal, authorized });
            videos = null;
          }
          row.id = id;
          row.rutor = record.mediaTiming?.video?.frameCount ?? null;
          row.granskning = record.classification?.recordedSpeech?.review?.status ?? 'pending';
          if (row.rutor !== take.rutor) refuse('speltid_avviker');
        } catch (error) {
          // En nekad tagning (fel bytes, fel format, fel text) stoppar inte de andra; lås och samtidiga skrivningar går vidare
          // till routen, som ber workern försöka igen.
          const own = error instanceof TakeRefused, permanent = [400, 404, 413, 415, 422].includes(error?.statusCode);
          if (!own && !permanent) throw error;
          row.status = 'fel';
          row.fel = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'nekad';
        }
      }

      // Standarden: en sparning för alla godkända tagningar, och inte på ett språk där standarderna då skulle blanda röster.
      const approved = rows.filter(row => row.status !== 'fel' && row.granskning === 'approved').map(row => row.id);
      let halls = {};
      if (approved.length) {
        for (let attempt = 1; ; attempt += 1) {
          const current = await runtime.loadProject(), all = await videosNow();
          const slotOf = id => all.find(video => video.id === id)?.classification ?? fail('studio_media_missing', 409);
          const fold = held => foldTakeStandards({ project: current, videos: all, dealerId, videoIds: approved, slotOf, held });
          let { next, outcome } = fold();
          // Dealerns röst nu, ur talprofilen: en profil som bytts eller tagits bort under jobbet håller allt.
          const voice = dealerRecordedVoice((current?.dealers ?? []).find(row => row.id === dealerId));
          const set = [...outcome].filter(([, result]) => result === 'satt').map(([id]) => id);
          const mixed = voice.ok ? mixedVoiceStandards({ dealerId, next, videos: all, outcome, rost: voice.voice }) : { held: set, saknas: set.length ? { [sprak]: [] } : {} };
          if (mixed.held.length) ({ next, outcome } = fold(new Set(mixed.held)));
          if ([...outcome.values()].includes('satt')) {
            if (!mayStart()) return pending();
            await authorized();
            try { await runtime.saveProject(next, { expectedRevision: current.revision, actor }); }
            catch (error) { if (error?.statusCode === 409 && attempt < 3) { videos = null; continue; } throw error; }
          }
          for (const row of rows) if (outcome.has(row.id)) row.standard = outcome.get(row.id);
          halls = mixed.saknas;
          break;
        }
      }
      return { done: true, tagningar: rows, halls };
    },
  });
}
