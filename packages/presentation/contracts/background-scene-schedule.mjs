/** Active-scene time only. The caller freezes this clock while paused/hidden. */
export const DEFAULT_SCENE_SCHEDULE = Object.freeze({ intervalSeconds: 1800, jitterPercent: 20, chancePercent: 100 });
export function normalizeSceneSchedule(value) {
  if (!value || !Number.isFinite(value.intervalSeconds) || value.intervalSeconds < 1 || value.intervalSeconds > 86400
    || !Number.isFinite(value.jitterPercent) || value.jitterPercent < 0 || value.jitterPercent > 90
    || !Number.isFinite(value.chancePercent) || value.chancePercent < 0 || value.chancePercent > 100) {
    throw new TypeError('Automatik behöver intervall 1–86400 sekunder, tidsvariation 0–90 % och sannolikhet 0–100 %.');
  }
  return { intervalSeconds: value.intervalSeconds, jitterPercent: value.jitterPercent, chancePercent: value.chancePercent };
}
export function scheduleDelayMs(schedule, random = Math.random) {
  return schedule.intervalSeconds * 1000 * (1 + (random() * 2 - 1) * schedule.jitterPercent / 100);
}
/** At most one start per tick; missed intervals never form a catch-up queue. */
export function advanceSceneSchedule(state, schedule, nowMs, durationMs, random = Math.random) {
  if (state?.nextAtMs == null) return { ...state, on: state?.on ?? false, nextAtMs: nowMs + scheduleDelayMs(schedule, random) };
  if (nowMs < state.nextAtMs || nowMs < (state.untilMs ?? 0)) return state;
  const starts = schedule.chancePercent >= 100 || schedule.chancePercent > 0 && random() * 100 < schedule.chancePercent;
  const nextAtMs = nowMs + Math.max(scheduleDelayMs(schedule, random), starts ? durationMs : 0);
  return starts ? { on: true, untilMs: nowMs + durationMs, sequence: (state.sequence ?? 0) + 1, nextAtMs }
    : { ...state, on: false, nextAtMs };
}
