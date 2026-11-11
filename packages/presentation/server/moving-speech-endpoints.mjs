// Server-only: which drift profile (endpoint) each dealer has, read the same way by the game engine, Admin and
// tools/tal-status.mjs. Two sources during the transition:
//
//   1. the project document, dealers[].movingEndpoint (server-owned, written by Admin's job route
//      POST /admin-app/api/jobs/<id>/talplats; packages/studio-registry/server/moving-speech-registration.mjs);
//   2. the environment variable CROUPIER_STUDIO_MOVING_DRIFT_PROFILES (the reserve, written by hand).
//
// One rule, so that a dealer never has two endpoints: a dealer whose row carries the field uses the row and
// nothing else. Its env profile, if any, is dropped whole (never merged field by field), and a row that does
// not validate or cannot be used leaves the dealer WITHOUT a profile instead of falling back to the variable.
// The variable applies only to a dealer whose row has no field.
//
// A row carries no release and no bank hash. The profile built from it takes the caller's release (the engine's
// own CROUPIER_MOVING_SPEECH_RELEASE_SHA256) and the bank placeholder "document", exactly like a hand-written
// env profile with "bankHash":"document"; movingDriftConfigurationWithBank fills in the bank. A new worker
// release therefore changes no row.
import {validateDealerMovingEndpoint} from '../../studio-registry/server/moving-speech-registration.mjs';
import {MOVING_DRIFT_DEALER_ID, MOVING_DRIFT_MAX_PROFILES} from '../contracts/moving-drift/moving-drift.mjs';

const SHA = /^[a-f0-9]{64}$/;

/** dealers[].movingEndpoint per active dealer. A field that does not validate is listed under invalid
 * (never used); a dealer id that occurs twice is invalid as a whole. */
export function movingSpeechDocumentEndpoints(project) {
  const endpoints = new Map(), invalid = new Set(), seen = new Set();
  for (const dealer of Array.isArray(project?.dealers) ? project.dealers : []) {
    const dealerId = dealer?.id;
    if (typeof dealerId !== 'string' || !MOVING_DRIFT_DEALER_ID.test(dealerId)) continue;
    if (seen.has(dealerId)) { endpoints.delete(dealerId); invalid.add(dealerId); continue; }
    seen.add(dealerId);
    if (dealer.movingEndpoint === undefined || dealer.movingEndpoint === null) continue;
    try {
      const {endpointId, templateId, jobId, createdAtMs} = validateDealerMovingEndpoint(dealer.movingEndpoint);
      endpoints.set(dealerId, Object.freeze({dealerId, endpointId, templateId, jobId, createdAtMs}));
    } catch { invalid.add(dealerId); }
  }
  return {endpoints, invalid:[...invalid].sort()};
}

/** The drift profile of a document endpoint. The profile id is the dealer id (cut to the profile id's 32
 * characters): each dealer's controller catalogue holds only its own profile, and a dealer that moves from an
 * env profile named after it keeps its drift state. releaseDigest: the caller's release, or null when the
 * caller only looks the endpoint up. */
export function movingEndpointProfile(dealerId, endpointId, releaseDigest = null) {
  return Object.freeze({id:dealerId.slice(0, 32), label:dealerId, dealerId, endpointId,
    releaseDigest:typeof releaseDigest === 'string' && SHA.test(releaseDigest) ? releaseDigest : null, bankHash:'document'});
}

/**
 * Every dealer's effective drift profile.
 *   configuration  movingDriftConfiguration(env): {profiles} or null. null (drift API off or unreadable variable)
 *                  gives no profile at all: the row never turns moving speech on by itself.
 *   project        the saved project value (or null: only the variable).
 *   releaseDigest  the engine's release for profiles built from a row; without a 64-hex value they carry null and
 *                  serve only as an endpoint lookup (Admin's bank job, the served-dealer list).
 * Returns
 *   configuration  {profiles}: the effective profiles, env profiles first (their own order), then rows by age
 *   sources        Map dealerId -> 'document' | 'env' for every profile in configuration
 *   issues         [{dealerId, reason}]: a row that gives its dealer no profile
 *                    moving_speech_endpoint_invalid  the field does not validate
 *                    moving_speech_endpoint_shared   another dealer has the same endpoint (an env profile keeps it;
 *                                                    two rows both lose it)
 *                    moving_speech_endpoint_limit    more than MOVING_DRIFT_MAX_PROFILES profiles (env profiles and
 *                                                    older rows go first)
 *   differs        [{dealerId, documentEndpointId, envEndpointId}]: the row and the variable name different
 *                  endpoints for the same dealer; the row is the one used
 */
export function movingSpeechProfiles({configuration = null, project = null, releaseDigest = null} = {}) {
  const none = {configuration:Object.freeze({profiles:[]}), sources:new Map(), issues:[], differs:[]};
  if (!configuration || !Array.isArray(configuration.profiles)) return none;
  const {endpoints, invalid} = movingSpeechDocumentEndpoints(project);
  const issues = invalid.map(dealerId => ({dealerId, reason:'moving_speech_endpoint_invalid'})), differs = [];
  const rowed = new Set([...endpoints.keys(), ...invalid]);
  for (const profile of configuration.profiles) {
    const row = endpoints.get(profile.dealerId);
    if (row && row.endpointId !== profile.endpointId) differs.push({dealerId:profile.dealerId, documentEndpointId:row.endpointId, envEndpointId:profile.endpointId});
  }
  const env = configuration.profiles.filter(profile => !rowed.has(profile.dealerId));
  // An endpoint belongs to one dealer: a row that names another dealer's endpoint is not used.
  const claims = new Map();
  for (const profile of env) claims.set(profile.endpointId, (claims.get(profile.endpointId) ?? 0) + 1);
  for (const row of endpoints.values()) claims.set(row.endpointId, (claims.get(row.endpointId) ?? 0) + 1);
  const rows = [];
  for (const row of [...endpoints.values()].sort((a, b) => a.createdAtMs - b.createdAtMs || (a.dealerId < b.dealerId ? -1 : 1))) {
    if (claims.get(row.endpointId) !== 1) issues.push({dealerId:row.dealerId, reason:'moving_speech_endpoint_shared'});
    else if (env.length + rows.length >= MOVING_DRIFT_MAX_PROFILES) issues.push({dealerId:row.dealerId, reason:'moving_speech_endpoint_limit'});
    else rows.push(movingEndpointProfile(row.dealerId, row.endpointId, releaseDigest));
  }
  const sources = new Map([...env.map(profile => [profile.dealerId, 'env']), ...rows.map(profile => [profile.dealerId, 'document'])]);
  return {configuration:Object.freeze({profiles:[...env.map(profile => ({...profile})), ...rows]}), sources,
    issues:issues.sort((a, b) => a.dealerId < b.dealerId ? -1 : a.dealerId > b.dealerId ? 1 : 0), differs};
}

/** The endpoint a dealer's jobs run on (Admin's bank and line jobs), or null: the row first, then the variable. */
export function movingSpeechEndpointId({configuration, project, dealerId}) {
  const {configuration:effective} = movingSpeechProfiles({configuration, project});
  const matches = effective.profiles.filter(profile => profile.dealerId === dealerId);
  return matches.length === 1 ? matches[0].endpointId : null;
}
