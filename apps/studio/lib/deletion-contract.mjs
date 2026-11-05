// Ta bort (Jakobs beslut Q7): det som aldrig raderas, i varje kontroll- och raderingssvar så att dialogen kan säga det.
export const DELETION_KEEPS=Object.freeze(['journal','ledger','publicationHistory']);
export const deletionKeeps=()=>[...DELETION_KEEPS];
