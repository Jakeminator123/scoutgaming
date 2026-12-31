// Grinden för filer med en verklig person. Servern prövar den i varje steg av uppladdningen. Formuläret frågar bara.
// Egen fil: proxyn, sidorna och bygget ska aldrig behöva känna till inställningen.

/** Bara exakt ja öppnar. Saknas värdet, eller är det något annat, är grinden stängd. */
export const personfilerOppna = (miljo: Readonly<Record<string, string | undefined>> = process.env): boolean => miljo.PERSONFILER_OPPNA === 'ja';
