// Bolagets start, och valet för den som har flera bolag.
export const start = {
  rubrik: 'Era spel',
  snart: 'Spelen öppnar snart',
  rad: 'Då kan ni välja dealer, bakgrund och bord, publicera ett spel och se hur det går.',
} as const;

export const valj = {
  titel: 'Välj bolag',
  rubrik: 'Vilket bolag?',
  ingress: 'Du är med i flera. Välj ett.',
  roll: { admin: 'Du är administratör', member: 'Du kan titta' },
} as const;
