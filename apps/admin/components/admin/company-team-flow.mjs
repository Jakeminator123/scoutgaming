import { PARTNER_MEMBER_STATUS_TONES, partnerMemberStatusWord, partnerPermissionWord, partnerRoleWord } from '../../lib/partner-words.mjs';
import { companyFailure, isCompanyTeam, operatorMemberInput } from './company-rules.mjs';

// Bolagets team. Varje skrivning svarar med hela teamet, så sidan ritas av det servern bekräftat. Servern har ingen
// borttagning av medlemmar: Stäng av är det som tar bort åtkomsten, och raden står kvar som avstängd.
const API = '/admin-app/api/admin';
const UNCONFIRMED = 'Ändringen kunde inte bekräftas. Läs in teamet igen innan du fortsätter.';
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

export const roleWord = role => capital(partnerRoleWord(role.id, role.label));
export const memberName = member => member.username ?? `konto ${member.userId}`;
export const memberStatus = status => ({ label: capital(partnerMemberStatusWord(status)), tone: PARTNER_MEMBER_STATUS_TONES[status] ?? '' });
export const rolePermissions = role => role.permissions.map(permission => partnerPermissionWord(permission)).join(', ') || 'Inga behörigheter.';

/** Första medlemmen föreslås bli administratör, övriga läsare. */
export function defaultInviteRole(operator) {
  const wanted = operator.members.length ? 'partner-viewer' : 'partner-admin';
  return operator.roles.some(role => role.id === wanted) ? wanted : operator.roles[0]?.id ?? '';
}

/** Det som stoppar inbjudan innan något skickas. */
export function inviteProblem(operator, contact) {
  const value = contact.trim().toLowerCase();
  if (!value) return 'Ange e-post eller användarnamn. Ingenting har skickats.';
  return operator.members.some(member => member.username?.toLowerCase() === value) ? 'Den finns redan i teamet. Ingenting har skickats.' : '';
}

/**
 * Åtgärderna i medlemmens meny, med bekräftelsens text. En inbjuden medlem har inga: servern tar bara emot
 * aktiv och avstängd, så den ändras först när inbjudan är använd.
 */
export function memberActions(operator, member) {
  if (operator.status !== 'active' || member.status === 'invited') return [];
  const who = memberName(member);
  const roles = operator.roles.filter(role => role.id !== member.roleId).map(role => ({ id: `role:${role.id}`, label: `Byt roll till ${roleWord(role)}`, tone: '',
    next: { roleId: role.id, status: member.status }, notice: `Rollen för ${who} är sparad.`, title: `Byt roll för ${who}?`, confirmLabel: 'Byt roll',
    consequences: [`Ny roll: ${roleWord(role)}.`, 'Gäller direkt och loggas i journalen.'] }));
  const status = member.status === 'active'
    ? { id: 'suspend', label: 'Stäng av', tone: 'danger', next: { roleId: member.roleId, status: 'suspended' }, notice: `${who} är avstängd.`, title: `Stäng av ${who}?`, confirmLabel: 'Stäng av',
      consequences: ['Medlemmen kan inte längre logga in i Partnerportalen.', 'Raden står kvar som avstängd och kan återaktiveras.', 'Loggas i journalen.'] }
    : { id: 'reactivate', label: 'Återaktivera', tone: '', next: { roleId: member.roleId, status: 'active' }, notice: `${who} är återaktiverad.`, title: `Återaktivera ${who}?`, confirmLabel: 'Återaktivera',
      consequences: ['Medlemmen kan logga in igen med sin roll.', 'Loggas i journalen.'] };
  return [...roles, status];
}

/** Ett bolags team. Efter ett fel som kan bero på gammal läsning står skrivningarna still tills sidan lästs in igen. */
export function createCompanyTeam({ operator, standardRoles = [], fetchImpl = fetch }) {
  let state = Object.freeze({ operator, busy: false, error: '', notice: '', stale: false });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };

  async function post(action, body, kind, notice) {
    if (state.busy || state.stale || state.operator.status !== 'active') return null;
    const id = state.operator.id;
    set({ busy: true, error: '', notice: '' });
    try {
      const response = await fetchImpl(`${API}/${action}`, { method: 'POST', credentials: 'same-origin', redirect: 'error',
        headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => null);
      if (!response.ok) { set({ busy: false, error: companyFailure(kind, response.status), stale: [401, 403, 404, 409].includes(response.status) || response.status >= 500 }); return null; }
      if (!isCompanyTeam(payload?.operator) || payload.operator.id !== id) { set({ busy: false, error: UNCONFIRMED, stale: true }); return null; }
      set({ busy: false, operator: payload.operator, notice });
      return payload.operator;
    } catch { set({ busy: false, error: UNCONFIRMED, stale: true }); return null; }
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async invite(contact, roleId) {
      const { id, name } = state.operator, problem = inviteProblem(state.operator, contact);
      if (problem) { set({ error: problem, notice: '' }); return null; }
      const person = operatorMemberInput(contact);
      return post('operator-membership', { operatorId: id, ...person, roleId }, 'member', person.email ? `Inbjudan till ${name} är registrerad.` : `${person.username} är medlem i ${name}.`);
    },
    change(member, next, notice) {
      return post('operator-membership', { operatorId: state.operator.id, userId: member.userId, roleId: next.roleId, status: next.status, expectedRevision: member.revision }, 'member', notice);
    },
    async restoreRoles() {
      for (const roleId of state.operator.missingRoles) {
        const role = standardRoles.find(item => item.id === roleId);
        if (role && !await post('operator-role', { operatorId: state.operator.id, roleId, permissions: role.permissions }, 'role', `Standardrollen ${roleWord(role)} finns nu.`)) return;
      }
    },
  };
}
