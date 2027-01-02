// Rollvalet efter inloggningen, för den som arbetar på Scout.
export const roll = {
  titel: 'Välj roll',
  rubrik: 'Vad ska du göra?',
  ingress: 'Välj var du vill börja.',
  // När kontots enda del inte är byggd än.
  vantar: 'Din del öppnar snart.',
  chef: { namn: 'Chef', rad: 'Pengarna, spelen och bolagen' },
  utvecklare: { namn: 'Utvecklare', rad: 'Dealers och scener' },
  /** På en del som inte är byggd än. */
  kommer: 'Kommer',
} as const;
