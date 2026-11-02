// Post-commit fan-out for native table observations. Each concern runs alone:
// a failed moving-speech observer never withholds the partner round,
// and nothing here can turn a committed command into a failure or retry.
export const NATIVE_OBSERVATION_EVENTS = Object.freeze({
  movingSpeech: 'native_observation_moving_speech_failed',
  partner: 'native_observation_partner_failed',
  publish: 'native_observation_publish_failed',
});

// Product errors carry their code as the message (e.g. player_memory_dealer_unavailable).
const SAFE_CODE = /^[a-z0-9_]{1,64}$/;

// movingSpeech is a getter because the runtime starts after the table command is built.
export function createNativeObservationPublisher({ partner,
  movingSpeech = () => null, warn = console.warn }) {
  // Only the step, an integer status and a code-shaped message are logged: never free
  // error text, player or partner identifiers.
  const report = (event, step, error) => { try {
    warn(JSON.stringify({ event, step, statusCode: Number.isInteger(error?.statusCode) ? error.statusCode : undefined,
      code: typeof error?.message === 'string' && SAFE_CODE.test(error.message) ? error.message : undefined }));
  } catch { /* Diagnostics cannot fail a committed command. */ } };
  return {
    async publish(observation) {
      try { movingSpeech()?.observeCommitted(observation); } catch (error) { report(NATIVE_OBSERVATION_EVENTS.movingSpeech, 'movingSpeech', error); }
      if (!observation.session?.partnerKeyId) return;
      try { await (await partner()).publishNativeRound(observation); } catch (error) { report(NATIVE_OBSERVATION_EVENTS.partner, 'partner', error); }
    },
    // The table calls this without an error; it logs only the event.
    onPublishError: () => report(NATIVE_OBSERVATION_EVENTS.publish),
  };
}
