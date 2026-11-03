// Only trusted server code that has measured the uploaded bytes imports this
// capability. JSON project writes cannot construct it or register measured facts.
export const layerMeasurementAuthority=Symbol('verified-layer-measurement');
