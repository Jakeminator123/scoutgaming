import { dealerVoiceDraft, dealerVoiceFromDraft } from '../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';
import { DEALER_VOICE_DEFAULT_MODEL, dealerVoiceProfileView, validElevenLabsModelId, validElevenLabsVoiceId } from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
import { applyStudioSpeechProfile } from '../../../../packages/presentation/contracts/studio-speech.mjs';

// Dealerns röst i ett formulär (sidan Röst och persona): leverantör, röst-id, modell och språk, med egna
// inställningar bakom Visa fler val. ElevenLabs sparas med rösternas egen skrivare (POST /admin-app/api/dealers/voice,
// journalförd, prövar revisionen); Cartesia sparas i projektet (PUT /admin-app/api/project), som klippkartan gjorde.

export const VOICE_PATH = '/admin-app/api/dealers/voice';
export const LANGUAGES = Object.freeze([['sv', 'Svenska'], ['en', 'English']]);
const SETTINGS = Object.freeze([['stability', 'Stabilitet'], ['similarity', 'Röstlikhet'], ['style', 'Stil']]);

/**
 * Formulärets början: den sparade rösten, annars förslaget (katalogens röst för dealern eller en slumpad röst),
 * annars ElevenLabs med förvald modell och svenska.
 */
export function voiceFormStart(dealer) {
  const saved = dealer?.speechProfile?.voice ?? null;
  if (saved) { const draft = dealerVoiceDraft(saved); return { ...draft, language: draft.language || 'sv' }; }
  const view = dealerVoiceProfileView(dealer);
  return { ...dealerVoiceDraft(null), provider: view.provider === 'cartesia' ? 'cartesia' : 'elevenlabs', voiceId: view.voiceId ?? '', modelId: view.modelId ?? DEALER_VOICE_DEFAULT_MODEL, language: 'sv' };
}

/** Det som saknas eller är fel i formuläret, i ord, eller tom sträng. Samma ord används när servern nekar. */
export function voiceFormProblem(draft) {
  if (!draft?.provider) return 'Välj röstleverantör.';
  const voiceId = draft.voiceId.trim(), modelId = draft.modelId.trim();
  if (!voiceId) return 'Röst-id saknas.';
  if (draft.provider === 'elevenlabs' && !validElevenLabsVoiceId(voiceId)) return 'Röst-id för ElevenLabs är 20 bokstäver och siffror.';
  if (!modelId) return 'Modell saknas.';
  if (draft.provider === 'elevenlabs' && !validElevenLabsModelId(modelId)) return `Modellen ska börja med eleven_, till exempel ${DEALER_VOICE_DEFAULT_MODEL}.`;
  if (draft.provider === 'cartesia' && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(voiceId)) return 'Röst-id får bara ha bokstäver, siffror, punkt, bindestreck och kolon.';
  if (draft.provider === 'elevenlabs' && draft.language && !/^[a-z]{2}$/.test(draft.language)) return 'Språket ska vara två bokstäver, till exempel sv.';
  if (draft.provider === 'elevenlabs' && draft.customSettings) {
    for (const [key, label] of SETTINGS) {
      const value = String(draft[key] ?? '').trim();
      if (value && !(Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1)) return `${label} ska vara ett tal mellan 0 och 1.`;
    }
  }
  return '';
}

/** Rösten som skickas: formulärets värden, med förvald modell om fältet lämnats tomt. */
export function voiceFromForm(draft) {
  return dealerVoiceFromDraft({ ...draft, modelId: draft.modelId.trim() || (draft.provider === 'elevenlabs' ? DEALER_VOICE_DEFAULT_MODEL : '') });
}

const ERRORS = Object.freeze({
  studio_conflict: 'Projektet har ändrats sedan det lästes. Läs in igen och försök på nytt.',
  studio_dealer_missing: 'Dealern finns inte längre i projektet.',
  studio_login_required: 'Logga in igen.',
  studio_request_rejected: 'Du saknar behörighet att ändra rösten.',
});

/** Felet i ord. En röst servern inte godtar får formulärets egen förklaring: vilket fält som är fel. */
export function voiceErrorText(code, draft) {
  if (code === 'studio_dealer_voice_invalid') return `Röstprofilen godtogs inte: ${voiceFormProblem(draft) || 'kontrollera röst-id och modell.'}`;
  return ERRORS[code] ?? 'Rösten kunde inte sparas.';
}

/** POST till rösternas skrivare. Kastar med `code` vid fel. */
export async function postDealerVoice(body, fetchImpl = fetch) {
  const response = await fetchImpl(VOICE_PATH, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.project) throw Object.assign(Error(result?.code ?? result?.error ?? 'studio_voice_failed'), { code: result?.code ?? result?.error ?? '' });
  return result.project;
}

/**
 * Sparar rösten. ElevenLabs: rösternas skrivare; efter en samtidig sparning läses projektet igen genom `refresh`
 * och sparningen görs en gång till. Cartesia: projektet sparas med rösten i talprofilen.
 * @returns {Promise<object>} det sparade projektet
 */
export async function saveVoice({ project, inventory, dealerId, voice, refresh, client, fetchImpl = fetch }) {
  if (voice.provider !== 'elevenlabs') {
    const saved = project.dealers.find(row => row.id === dealerId)?.speechProfile ?? null;
    const next = applyStudioSpeechProfile(project, inventory, dealerId, { schemaVersion: 2, state: saved?.state === 'enabled' ? 'enabled' : 'preparation', voice, reference: saved?.reference ?? null });
    try { return await client.save(next); }
    catch (cause) { throw Object.assign(Error('save'), { code: cause?.statusCode === 409 ? 'studio_conflict' : cause?.code ?? '' }); }
  }
  const post = revision => postDealerVoice({ dealerId, expectedRevision: revision, voice }, fetchImpl);
  try { return await post(project.revision); }
  catch (cause) {
    if (!refresh || cause?.code !== 'studio_conflict') throw cause;
    let fresh = null;
    try { fresh = await refresh(); } catch { fresh = null; }
    if (!fresh) throw cause;
    return post(fresh.revision);
  }
}
