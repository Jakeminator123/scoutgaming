// Snabbjobbets reservation av dealer-id:t: medan en riktig kedja har köat sina betalda steg (Skapa dealern) och dess
// import inte har lyckats, är kedjans dealer-id reserverat i Admin. Admins vanliga skapa-vägar (Ny dealer via Forge och
// en projektsparning som lägger till en dealer) nekar då id:t med studio_dealer_reserved, så att ingen kan ta det medan
// de betalda stegen körs. Bara kedjans egen import (createDealer med kedjans id) får skapa dealern. Reservationen läses
// ur jobbkön (croupier_studio.studio_jobs, Studio 025); utan kön finns inga reservationer. Server only.
import { StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { createStudioJobStore } from './studio-jobs-store.mjs';

export const SNABB_RESERVED_CODE = 'studio_dealer_reserved';
export const SNABB_RESERVED_MESSAGE = 'Dealer-id:t är reserverat av ett pågående snabbjobb (Ny dealer från foto). Välj ett annat namn.';

/** {reserved(ids) → Map(dealer-id → kedja)} för Studios repository och scope. */
export function createSnabbReservations({ repository, scope }) {
  let store = null;
  return Object.freeze({
    async reserved(ids) {
      const list = [...new Set((ids ?? []).filter(id => typeof id === 'string' && id))];
      // Ett repository utan Studios transaktionsklient (prov med en fejkad lagring) har ingen jobbkö och alltså inga
      // reservationer; Admins riktiga repository har den alltid (samma som jobbvägarna använder).
      if (!list.length || typeof repository?.transaction !== 'function' || typeof repository?.withTransactionClient !== 'function') return new Map();
      store ??= createStudioJobStore({ repository, scope });
      // Utan jobbkön (Studio 025 saknas, eller en lagring som inte kan fråga efter den) finns inga snabbjobb och alltså
      // inga reservationer. När kön finns nekar ett fel i själva frågan (stängt läge): sparningen eller skapandet stoppas.
      let ready = false;
      try { ready = await store.ready(); } catch { ready = false; }
      if (!ready) return new Map();
      return store.snabbReservations(list);
    },
  });
}

/**
 * Nekar (409 studio_dealer_reserved) när någon av dealerna är reserverad av ett annat snabbjobb än `kedja`.
 * Används av projektsparningen för dealers som läggs till.
 */
export async function assertSnabbDealersFree(reservations, ids, { kedja = null } = {}) {
  const reserved = await reservations.reserved(ids);
  for (const [id, owner] of reserved) if (owner !== kedja) throw Object.assign(new StudioStorageError(SNABB_RESERVED_CODE, 409), { dealerId: id });
}
