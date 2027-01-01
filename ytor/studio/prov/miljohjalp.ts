// Delas av proven för miljön och sidorna.

export const PUBLIK = 'https://webb.example.test';

/** En påhittad adress, hopsatt av delar så att den aldrig ser ut som en riktig. */
export function databasadress(roll: string, tls = 'verify-full'): string {
  const inloggning = [roll, ['bara', 'ett', 'prov'].join('-')].join(':');
  return `${['postgresql', '//'].join(':')}${[inloggning, 'db.exempel.invalid'].join('@')}/prov?sslmode=${tls}`;
}

/** Datorn som kör provet kan ha egna värden. */
export function tomMiljo(): void {
  for (const namn of ['PUBLIK_ADRESS', 'STUDIO_DATABAS_URL', 'FILLAGER', 'FILLAGER_NYCKEL', 'PERSONFILER_OPPNA', 'FILVARD', 'FILMFILER', 'STUDIO_PUBLIK_NYCKEL']) delete process.env[namn];
}
