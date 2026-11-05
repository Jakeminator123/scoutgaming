// Studio-side error with an HTTP status and a stable code. Pure (no Node imports),
// so the recipe module that the browser panel also imports can throw it.
export class StudioRunwayError extends Error {
  constructor(message, status = 400, code = 'studio_runway_error') {
    super(message); this.name = 'StudioRunwayError'; this.statusCode = status; this.code = code;
  }
}
export const fail = (message, status = 400, code = 'studio_runway_error') => { throw new StudioRunwayError(message, status, code); };
