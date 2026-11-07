import { isOperatorSlug } from '../../../../packages/navigation/operator-slug.mjs';
import { companyFailure, isCompanyIdentity } from './company-rules.mjs';

// Nytt bolag. Servern äger alla kontroller; här finns formulärets regler och kvittot.
const ENDPOINT = '/admin-app/api/admin/operator-create';
const UNCONFIRMED = 'Bolaget kunde inte bekräftas. Se efter under Bolag innan du försöker igen.';

/** Det som stoppar formuläret innan något skickas. `new` är sidans egen adress, så ett sådant bolag gick inte att öppna. */
export function companyFormProblem({ name, slug }) {
  if (!name.trim() || !slug.trim()) return 'Fyll i bolagsnamn och adressnamn.';
  if (slug.trim() === 'new' || !isOperatorSlug(slug.trim())) return 'Adressnamnet går inte att använda. Börja med en bokstav och använd små bokstäver, siffror och bindestreck.';
  return '';
}

/**
 * Ett försök per klick. Kvittot ska gälla exakt det som skickades; servern bestämmer id:t.
 * @returns {Promise<{ok:true;operator:{id:string;slug:string;name:string;status:string}}|{ok:false;error:string}>}
 */
export async function createCompany({ name, slug, fetchImpl = fetch }) {
  const submitted = { name: name.trim(), slug: slug.trim() };
  try {
    const response = await fetchImpl(ENDPOINT, { method: 'POST', credentials: 'same-origin', redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(submitted) });
    const payload = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, error: companyFailure('create', response.status) };
    const operator = payload?.operator;
    if (!isCompanyIdentity(operator) || operator.slug !== submitted.slug || operator.name !== submitted.name) return { ok: false, error: UNCONFIRMED };
    return { ok: true, operator };
  } catch { return { ok: false, error: UNCONFIRMED }; }
}
