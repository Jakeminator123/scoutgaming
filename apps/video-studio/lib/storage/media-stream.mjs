// Delar av mediesvaret på webben (lib/storage/blob.mjs serveMedia): Content-Range från Blob, ETag-jämförelse
// och en ström som släpper igenom exakt ett intervall medan den läses. Inget väntar in hela filen.
// Ren modul utan lager, prövas med vanliga strömmar (test/media-stream.test.mjs). Server only.

/** 'bytes a-b/total' → {start, end, total}, annars null. */
export function parseContentRange(header) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(header ?? '').trim());
  if (!match) return null;
  const [start, end, total] = match.slice(1).map(Number);
  return [start, end, total].every(Number.isSafeInteger) && start <= end && end < total ? { start, end, total } : null;
}

/** If-None-Match: en lista med starka eller svaga taggar, eller '*'. */
export function etagMatches(header, etag) {
  if (typeof header !== 'string' || !header.trim()) return false;
  return header.split(',').map(part => part.trim()).some(tag => tag === '*' || tag === etag || tag === `W/${etag}`);
}

/** Ett heltal ur ett huvud, eller null när huvudet saknas eller inte är ett heltal. */
export function headerInteger(headers, name) {
  const text = headers?.get?.(name);
  if (typeof text !== 'string' || !/^\d+$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Hoppar över `skip` byte ur källan och släpper igenom nästa `take`, bit för bit när de kommer.
 * När `take` byte är skickade avbryts källan. Slutar källan för tidigt blir strömmen ett fel
 * (`tooShort`). Med `exactEnd` ska källan sluta exakt efter skip + take byte: fler byte blir ett fel
 * (`tooLarge`) innan något av överskottet skickas. Det används när Blob inte angav någon längd.
 */
export function sliceStream(source, { skip = 0, take, exactEnd = false, tooShort = () => new Error('Mediefilen tog slut för tidigt.'), tooLarge = () => new Error('Mediefilen är större än indexet anger.') }) {
  if (!Number.isSafeInteger(skip) || skip < 0 || !Number.isSafeInteger(take) || take < 0) throw new RangeError('Ogiltigt intervall.');
  const reader = source.getReader();
  let dropped = 0, sent = 0;
  const stop = () => reader.cancel().catch(() => {});
  return new ReadableStream({
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) { if (sent < take) controller.error(tooShort()); else controller.close(); return; }
          let chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
          if (dropped < skip) { const drop = Math.min(skip - dropped, chunk.byteLength); dropped += drop; chunk = chunk.subarray(drop); }
          if (!chunk.byteLength) continue;
          const room = take - sent;
          if (chunk.byteLength > room && exactEnd) { controller.error(tooLarge()); await stop(); return; }
          if (chunk.byteLength >= room) {
            if (room) controller.enqueue(chunk.subarray(0, room));
            sent = take;
            if (exactEnd) continue; // läs vidare: källan ska ta slut här
            controller.close(); await stop(); return;
          }
          controller.enqueue(chunk); sent += chunk.byteLength;
          return;
        }
      } catch (cause) { controller.error(cause); await stop(); }
    },
    cancel(reason) { return reader.cancel(reason).catch(() => {}); },
  });
}
