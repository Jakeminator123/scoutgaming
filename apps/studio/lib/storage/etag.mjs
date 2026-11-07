// Etag-formen på ett ställe. Lagrets etag är alltid stark. Blobs get() ger ETag-huvudet från CDN:et, och
// när svaret komprimeras blir det svagt: W/"<samma tagg>" (uppmätt 2026-11-06 på media/index.json; head()
// gav "<samma tagg>"). Innehållsversionen är densamma, men put({ifMatch}) jämför starkt och nekar W/-formen
// (BlobPreconditionFailedError, 409). Därför lämnar lagret bara ut den starka formen, och en klients
// If-Match godtas i båda formerna. Bara prefixet W/ tas bort: själva taggen jämförs tecken för tecken,
// så två olika versioner kan aldrig bli lika.

/** Den starka formen: inledande W/ borttaget. null för allt som inte är en sträng. */
export const strongEtag = value => (typeof value === 'string' ? value.trim().replace(/^W\//, '') : null);

// Blob ger etag med eller utan citattecken beroende på anrop (ETag-huvudet vid läsning, JSON vid skrivning).
const opaque = value => strongEtag(value)?.replace(/^"(.*)"$/, '$1') ?? null;
/** Samma version: lika tagg efter W/ och citattecken; en tom tagg är aldrig lika. */
export const sameEtag = (a, b) => Boolean(opaque(a)) && opaque(a) === opaque(b);
