// Technical capacity, not a new authorization. For an existing budget ID the
// journal uses the lower durable limit until an explicit, funded amendment.
// Migrations 015/017 change only schema capacity; they grant no budget or refund.
// Raised 45 → 150 USD on 21 October 2026 at Jakob's instruction (budget must
// not be what stops a demo evening); migration 019 widens the schema checks.
export const MOVING_BUDGET_MAX_MICRO_USD = 150000000;
// Provider-wide coverage includes retained windows; durable grants remain capped above.
// This technical capacity never authorizes an amendment or releases reservations.
// Raised 50 → 75 USD on 19 October 2026 at Jakob's instruction so that the
// retained earlier windows (47 USD) leave room for further diagnosed trials.
// Raised again 75 → 250 USD on 21 October 2026 so the 150 USD grant plus the
// retained earlier windows fit under provider-wide coverage.
export const MOVING_PROVIDER_BUDGET_MAX_MICRO_USD = 250000000;
// The trial mandate that began on 17 October 2026. Each dealer has its own
// cumulative budget `<dealerId>-test-20261017` in this series, so the first
// dealer's durable ID and amendments (`dragan-test-20261017`) are unchanged.
// A new dealer's ID starts at the initial grant; the UTC daily ceiling is the
// environment's GPU day and stays shared by every dealer.
export const MOVING_TRIAL_BUDGET_SERIES = 'test-20261017';
export function movingTrialBudget(dealerId) {
  if (typeof dealerId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(dealerId)) throw Error('invalid_moving_budget_dealer');
  return Object.freeze({
    budgetId: `${dealerId}-${MOVING_TRIAL_BUDGET_SERIES}`, totalBudgetMicroUsd: MOVING_BUDGET_MAX_MICRO_USD,
    initialBudgetMicroUsd: 13200000,
    // Daily ceiling 20 → 40 USD on 19 October 2026 (Jakob: run the trial evening
    // at test cost). Sixteen 1.20 USD reservations had filled the UTC day.
    // Daily ceiling 40 → 60 USD on 21 October 2026 (migration 019).
    // Daily ceiling 60 → 80 USD on 7 November 2026 (Jakob; migration 027).
    reserveMicroUsd: 1200000, currentDailyBudgetMicroUsd: 80000000,
  });
}
const id = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const money = (value, minimum = 0, maximum = MOVING_BUDGET_MAX_MICRO_USD) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
export function validMovingBudgetAmendment(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = ['amendmentId','budgetId','actor','authorizationId','evidenceSha256','observedAtMs',
    'expectedLimitMicroUsd','expectedReservedMicroUsd','expectedReservationCount','newLimitMicroUsd',
    'globalLimitMicroUsd','providerSpentMicroUsd','otherReservedMicroUsd','windowReserveMicroUsd'];
  if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value,key))) return false;
  if (!uuid.test(value.amendmentId) || !id.test(value.budgetId) || !id.test(value.actor)
    || !id.test(value.authorizationId) || !hash.test(value.evidenceSha256)
    || !Number.isSafeInteger(value.observedAtMs) || value.observedAtMs < 0
    || !Number.isSafeInteger(value.expectedReservationCount) || value.expectedReservationCount < 1) return false;
  if (!['expectedLimitMicroUsd','newLimitMicroUsd','windowReserveMicroUsd'].every(key => money(value[key],1))
    || !money(value.expectedReservedMicroUsd)
    || !money(value.globalLimitMicroUsd,1,MOVING_PROVIDER_BUDGET_MAX_MICRO_USD)
    || !['providerSpentMicroUsd','otherReservedMicroUsd'].every(key => money(value[key],0,MOVING_PROVIDER_BUDGET_MAX_MICRO_USD))) return false;
  return value.expectedReservedMicroUsd <= value.expectedLimitMicroUsd
    && value.newLimitMicroUsd > value.expectedLimitMicroUsd && value.newLimitMicroUsd <= value.globalLimitMicroUsd
    && value.newLimitMicroUsd-value.expectedReservedMicroUsd <= value.windowReserveMicroUsd
    && value.providerSpentMicroUsd+value.otherReservedMicroUsd+value.windowReserveMicroUsd <= value.globalLimitMicroUsd;
}
export function freshMovingBudgetAmendment(value, now) {
  return validMovingBudgetAmendment(value) && Number.isSafeInteger(now)
    && value.observedAtMs <= now && now-value.observedAtMs <= 300000;
}
