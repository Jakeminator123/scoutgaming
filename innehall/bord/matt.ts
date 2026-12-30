// Talen för bordet: ett riktigt blackjackbord uppmätt genom en kamera, i meter och grader (se format.ts).
//
// Mätta: kamera, filt, sarg, hylla, sko, glidplatta, slask, skärkort och ringarnas mitt. Kortet och markern är verkliga
// storlekar. Antagna: ringarnas fria radie, försäkringslinjen och slaskens vägg. Golvet är en uppskattning.
//
// Källa: games 4819a13, rorelser/rigg/standarden/{space,table-live}.ts och produktion/dealerkamera.ts. Den står här och inte i
// MATT, som följer med till spelarens webbläsare. Ändras ett tal här höjs versionen. ta-in.ts visar vilka tal som skiljer sig från källan.
import type { Bordsmatt } from './format.ts';

export const MATT: Bordsmatt = {
  version: 'bord-1',
  form: 'halvcirkel',
  // Säkert på 5 % i brännvidd, 2 till 3 cm i höjd och 0,3 grader i lutning.
  kamera: {
    brannvidd: 1290.3,
    lutning: 18.13,
    roll: -0.16,
    hojd: 0.6175,
    mitt: { x: 863.5, y: 485.5 },
    bild: { bredd: 1728, hojd: 972 },
  },
  kort: { bredd: 0.063, hojd: 0.088, tjocklek: 0.0003, horn: 0.0035 },
  marker: { radie: 0.0195, hojd: 0.003145 },
  filt: { mitt: [0.002, 0, -1.5531], radie: 0.7295, bakkant: -1.5375, framkant: -0.824, djup: 0.714, bredd: 1.459 },
  sarg: { bredd: 0.065, over: 0.021, under: 0.015 },
  hylla: { kant: -0.403, djup: 0.332 },
  sko: {
    fot: { motDealern: [0.427, 0, -1.4842], motSpelarna: [0.4521, 0, -1.3844], bak: [0.7162, 0, -1.4577] },
    langd: 0.274,
    bredd: 0.103,
    hojdBak: 0.117,
    hojdFram: 0.061,
    framlutning: 56.6,
    mynningshojd: 0.003,
    baddlutning: 13.4,
    leklangd: 0.18,
    framsida: [
      [0.427, 0, -1.4842],
      [0.4521, 0, -1.3844],
      [0.4907, 0.0617, -1.3941],
      [0.4663, 0.0601, -1.4941],
    ],
  },
  glidplatta: {
    horn: [
      [0.3652, 0, -1.446],
      [0.4017, 0, -1.4618],
      [0.4311, 0, -1.3674],
      [0.3977, 0, -1.3589],
    ],
    mitt: [0.3989, 0, -1.4085],
  },
  slask: {
    fot: [
      [-0.6481, 0, -1.4543],
      [-0.5725, 0, -1.458],
      [-0.5749, 0, -1.5506],
    ],
    bredd: 0.076,
    djup: 0.093,
    hojd: 0.1575,
    vagg: 0.0015,
    korthog: 0.03,
  },
  skarkort: { mitt: [-0.5737, 0, -1.4042], bredd: 0.0479, djup: 0.0863 },
  ringar: {
    friRadie: 0.039,
    mitt: [
      [0.4991, 0, -1.1392],
      [0.3363, 0, -1.0013],
      [0.173, 0, -0.9295],
      [0.0004, 0, -0.9074],
      [-0.1711, 0, -0.9279],
      [-0.3347, 0, -0.9978],
      [-0.4967, 0, -1.1335],
    ],
  },
  forsakring: {
    radie: 0.4,
    platser: [
      [0.3094, 0, -1.2972],
      [0.2093, 0, -1.211],
      [0.1078, 0, -1.1673],
      [0.001, 0, -1.1531],
      [-0.1047, 0, -1.1676],
      [-0.2054, 0, -1.2111],
      [-0.3041, 0, -1.2956],
    ],
  },
  golv: { underFilten: 1.05, osakerhet: 0.1 },
};
