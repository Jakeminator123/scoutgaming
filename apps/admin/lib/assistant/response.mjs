export function assistantFailure(code, statusCode = 400) { throw Object.assign(Error(code), { code, statusCode }); }
export async function assistantJson(response, max = 100000) {
  const reader = response.body?.getReader(); if (!reader) assistantFailure('assistant_invalid_response', 503);
  let size = 0; const chunks = [];
  try { for (;;) { const {value,done} = await reader.read(); if (done) break;
    size += value.byteLength; if (size > max) { await reader.cancel(); assistantFailure('assistant_response_too_large', 503); }
    chunks.push(Buffer.from(value)); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { reader.releaseLock(); }
}
