// Chefens översikt i visningen.
export const chef = {
  titel: 'Översikt',
  meny: { oversikt: 'Översikt', bolag: 'Bolag', konton: 'Konton' },
  tillStudion: 'Till studion',
  rubrik: 'Översikt',
  ingress: 'Allt spel är med demokrediter. Senaste 7 dagarna, i hela kronor.',
  tal: { insats: 'Insats', utbetalning: 'Utbetalning', resultat: 'Resultat', rundor: 'Rundor' },
  vantar: {
    rubrik: 'Väntar på dig',
    pausat: (antal: number) => (antal === 1 ? 'Ett spel är pausat' : `${antal} spel är pausade`),
    oppna: (antal: number) => (antal === 1 ? 'Öppna spelet' : 'Öppna alla'),
    inget: 'Inget just nu. Alla spel är öppna.',
  },
  spel: {
    rubrik: 'Spelen',
    rad: (bolag: string, rundor: string) => `${bolag} · ${rundor} rundor`,
    oppet: 'Öppet',
    pausat: 'Pausat',
    pausa: 'Pausa',
    oppna: 'Öppna',
  },
  bolag: {
    rubrik: 'Bolagen',
    rad: (insats: string, rundor: string) => `Insats ${insats} kr · ${rundor} rundor`,
    resultat: 'Resultat',
    kronor: (tal: string) => `${tal} kr`,
  },
} as const;
