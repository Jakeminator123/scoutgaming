// Studio-jobb från /skapa: samma klient som Admin (apps/admin/client/admin/lib/jobs.mjs). Sidan på
// www.scoutgaming.tech/skapa delar ursprung med Studio, så webbläsaren skickar Admin-sessionen (kakan
// bo_jwt, Path=/) till /admin-app/api/jobs och Studio kontrollerar roll, scope och ursprung där. Lokalt
// (127.0.0.1, utan VERCEL) finns ingen Studio bakom sidan; där svarar anropen med ett fel.
// Snabblägets sida (/skapa/snabb) kommer i en egen PR och köar jobbtypen 'snabblage' härifrån.
export {
  STUDIO_JOBS_URL, StudioJobRequestError, cancelStudioJob, enqueueStudioJob, isStudioJobDone, listStudioJobs,
  readStudioJob, studioJobErrorMessage, studioJobStatusText,
} from '../../../admin/client/admin/lib/jobs.mjs';
