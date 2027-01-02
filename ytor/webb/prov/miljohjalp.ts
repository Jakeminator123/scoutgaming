// Delas av proven för miljön och hälsan.

/** En påhittad adress, hopsatt av delar så att den aldrig ser ut som en riktig. */
export function databasadress(roll: string, tls = 'verify-full'): string {
  const inloggning = [roll, ['bara', 'ett', 'prov'].join('-')].join(':');
  return `${['postgresql', '//'].join(':')}${[inloggning, 'db.exempel.invalid'].join('@')}/prov?sslmode=${tls}`;
}

/** Datorn som kör provet kan ha egna värden. */
export function tomMiljo(): void {
  for (const namn of ['PUBLIK_ADRESS', 'WEBB_DATABAS_URL', 'VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_GIT_COMMIT_SHA', 'PORT', 'MEJL_NYCKEL', 'RESEND_API_KEY', 'MEJL_AVSANDARE']) delete process.env[namn];
}
