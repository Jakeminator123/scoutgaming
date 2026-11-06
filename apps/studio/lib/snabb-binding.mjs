// Snabbjobbets bindning mellan dealern och kedjan: croupier/jobs/<kedja>/artifacts/dealer-bindning.json i kedjans
// första jobbmapp (planjobbet, där fotot också ligger). Importen (snabb-import-route.mjs → snabb-import.mjs) sparar den
// (claimed) innan dealern skapas och bekräftar den (created) efteråt, och fyller bara på en befintlig dealer med kedjans
// bindning (claimed slutförs till created av samma kedja); Skapa dealern och Försök igen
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

/** {owned(), state(), ours(), claim(), confirm()} för dealern dealerId i kedjan kedja; files är jobbens Blob (studio-job-blob.mjs). */
export function snabbDealerBinding({ files, kedja, dealerId, now = () => new Date() }) {
  const key = studioJobBlobKey(kedja, SNABB_BINDING_FILE);
  const write = state => files.put(key, `${JSON.stringify({ schema: SNABB_BINDING_SCHEMA, kedja, dealerId, state, at: now().toISOString() })}\n`, { contentType: 'application/json' });
  const binding = {
    /** Kedjans id: importens createDealer skapar kedjans reserverade dealer med det (snabb-reservation.mjs). */
    kedja,
    /**
     * Sant bara när kedjans bindning finns, gäller exakt den här dealern och är bekräftad (state created): kedjan har
     * skapat dealern. En bindning som bara gjorts anspråk på (claimed, createDealer lyckades aldrig eller avbröts)
     * räknas inte, så en annan dealer med samma id fylls aldrig på.
     */
    async owned() { return await binding.state() === 'created'; },
    /**
     * Kedjans läge för dealern: 'created' (kedjan skapade den), 'claimed' (kedjan gjorde anspråk men bekräftelsen
     * hann inte skrivas, till exempel ett Blob-fel efter createDealer) eller null (ingen bindning för den här kedjan
     * och dealern). Samma kedja kan slutföra claimed → created; en annan kedja har aldrig läget.
     */
    async state() {
      const found = await files.get(key);
      if (!found) return null;
      let value = null;
      try { const body = await text(found.stream); value = body === null ? null : JSON.parse(body); } catch { value = null; }
      if (value?.schema !== SNABB_BINDING_SCHEMA || value.kedja !== kedja || value.dealerId !== dealerId) return null;
      return ['claimed', 'created'].includes(value.state) ? value.state : null;
    },
    /** Sant när kedjan har gjort anspråk på dealern eller skapat den (claimed eller created). */
    async ours() { return ['claimed', 'created'].includes(await binding.state()); },
    /** Sparar att kedjan ska skapa dealern (före createDealer). */
    async claim() { await write('claimed'); },
    /** Bekräftar att kedjan skapade dealern (efter att createDealer lyckats). */
    async confirm() { await write('created'); },
  };
  return Object.freeze(binding);
}
