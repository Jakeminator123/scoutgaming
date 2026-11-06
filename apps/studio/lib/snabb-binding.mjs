// Snabbjobbets bindning mellan dealern och kedjan: croupier/jobs/<kedja>/artifacts/dealer-bindning.json i kedjans
// första jobbmapp (planjobbet, där fotot också ligger). Importen (snabb-import-route.mjs → snabb-import.mjs) sparar den
// innan dealern skapas och fyller bara på en befintlig dealer som har kedjans bindning; Skapa dealern och Försök igen
// (snabb-api.mjs) nekar redan innan något betalt köas när dealer-id:t finns i Admin utan bindningen. En annans dealer
// eller en redan publicerad dealer med samma id fylls alltså aldrig på av en ny kedja. Server only.
import { studioJobBlobKey } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

export const SNABB_BINDING_FILE = 'artifacts/dealer-bindning.json';
export const SNABB_BINDING_SCHEMA = 'snabb-dealer-bindning/1';

async function text(stream, limit = 16 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) { size += chunk.byteLength; if (size > limit) return null; chunks.push(Buffer.from(chunk)); }
  return Buffer.concat(chunks).toString('utf8');
}

/** {owned(), claim()} för dealern dealerId i kedjan kedja; files är jobbens Blob (studio-job-blob.mjs). */
export function snabbDealerBinding({ files, kedja, dealerId, now = () => new Date() }) {
  const key = studioJobBlobKey(kedja, SNABB_BINDING_FILE);
  const write = state => files.put(key, `${JSON.stringify({ schema: SNABB_BINDING_SCHEMA, kedja, dealerId, state, at: now().toISOString() })}\n`, { contentType: 'application/json' });
  return Object.freeze({
    /**
     * Sant bara när kedjans bindning finns, gäller exakt den här dealern och är bekräftad (state created): kedjan har
     * skapat dealern. En bindning som bara gjorts anspråk på (claimed, createDealer lyckades aldrig eller avbröts)
     * räknas inte, så en annan dealer med samma id fylls aldrig på.
     */
    async owned() {
      const found = await files.get(key);
      if (!found) return false;
      let value = null;
      try { const body = await text(found.stream); value = body === null ? null : JSON.parse(body); } catch { value = null; }
      return value?.schema === SNABB_BINDING_SCHEMA && value.kedja === kedja && value.dealerId === dealerId && value.state === 'created';
    },
    /** Sparar att kedjan ska skapa dealern (före createDealer). */
    async claim() { await write('claimed'); },
    /** Bekräftar att kedjan skapade dealern (efter att createDealer lyckats). */
    async confirm() { await write('created'); },
  });
}
