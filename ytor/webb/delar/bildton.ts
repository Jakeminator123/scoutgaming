/** En färgton i grader, 0 till 359, för en ritad bild. Samma nyckel ger alltid samma ton. */
export function bildton(nyckel: string): number {
  let tal = 0x811c9dc5;
  for (const tecken of nyckel) tal = Math.imul(tal ^ (tecken.codePointAt(0) ?? 0), 0x01000193);
  // Rör om en gång till, annars får bord-1 och bord-3 nästan samma ton.
  tal = Math.imul(tal ^ (tal >>> 15), 0x9e3779b1);
  return ((tal ^ (tal >>> 15)) >>> 0) % 360;
}
