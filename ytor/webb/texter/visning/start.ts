// Bandet överst på varje sida i visningen, och visningens start.
export const start = {
  exempel: 'Exempel',
  besked: 'Alla namn och tal är påhittade, och inget sparas.',
  tillbaka: 'Till start',
  titel: 'Förhandsvisning',
  // Två rader: den andra står i lime.
  rubrik: ['Titta', 'runt.'],
  ingress: 'En scen är en dealer, ett bord och en bakgrund som redan hör ihop. Utvecklaren gör scenen. Bolaget väljer den och publicerar.',
  delar: 'Välj vad du vill se',
  rader: [
    { namn: 'Chefens översikt', rad: 'Pengarna, spelen och bolagen', href: '/visning/chef' },
    { namn: 'Nytt spel', rad: 'Bolaget väljer en scen och publicerar', href: '/visning/nytt-spel' },
    { namn: 'Studion', rad: 'Från underlag till färdig scen i fem steg', href: '/visning/studio' },
  ],
} as const;
