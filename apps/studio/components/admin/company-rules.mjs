// Bolagets regler: vad som godkänns ur serverns svar, adressnamnet och felen i ord. Ren modul utan React, så att
// gamla Admins formulär (components/company-form.ts) och nya Admins flöden delar samma regler.
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);

export function isCompanyIdentity(value) {
  return Boolean(value && identifier(value.id) && identifier(value.slug) && typeof value.name === 'string' && value.name.trim() && ['active', 'suspended'].includes(value.status));
}
export function isStandardRole(value) {
  return Boolean(value && identifier(value.id) && typeof value.label === 'string' && Array.isArray(value.permissions) && value.permissions.every(item => typeof item === 'string'));
}
export function isCompanyTeam(value) {
  return Boolean(isCompanyIdentity(value) && Array.isArray(value.roles) && value.roles.every(isStandardRole)
    && Array.isArray(value.missingRoles) && value.missingRoles.every(identifier) && Array.isArray(value.members)
    && value.members.every(member => member && identifier(member.userId) && identifier(member.roleId) && Number.isSafeInteger(member.revision) && member.revision > 0
      && ['active', 'suspended', 'invited'].includes(member.status) && (member.username === null || typeof member.username === 'string')));
}
export function suggestOperatorSlug(name) {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/g, '');
}
export function operatorMemberInput(contact) {
  const value = contact.trim();
  return value.includes('@') ? { email: value, status: 'invited' } : { username: value, status: 'active' };
}
export function companyFailure(kind, status) {
  if (status === 401 || status === 403) return 'Åtkomst nekad. Logga in som intern administratör på den här adressen.';
  if (status === 503) return 'Det går inte att spara just nu. Ingenting sparades.';
  if (kind === 'create' && status === 409) return 'Det finns redan ett bolag med det adressnamnet.';
  if (kind === 'create' && status === 422) return 'Ogiltigt adressnamn eller bolagsnamn. Använd små bokstäver, siffror och bindestreck i adressnamnet.';
  if (kind === 'member' && status === 409) return 'Ingenting sparades: kontot är redan medlem, någon annan ändrade medlemskapet, eller ändringen skulle ta bort sista administratören. Läs in teamet igen.';
  if (kind === 'member' && status === 422) return 'Kontot finns inte som partnerkonto, eller rollen saknas hos bolaget.';
  if (kind === 'member' && status === 429) return 'För många inbjudningar den här timmen. Ingenting sparades.';
  if (status === 404) return 'Bolaget finns inte längre.';
  if (kind === 'role' && status === 409) return 'Rolländringen skulle ta bort sista administratören. Läs in teamet igen.';
  return 'Ändringen kunde inte bekräftas. Läs in aktuella uppgifter innan du försöker igen.';
}

// Sista skyddet för texter ur gamla Admin: ett ord som inte hör hemma här ger hellre en allmän mening.
const OLD_WORDS = /milj[öo]|\blane\b|\brum\b|rummet|operatör|tilldeln|paket|version|release|utkast/i;
export const plainText = (text, fallback) => !text || OLD_WORDS.test(String(text)) ? fallback : String(text);
