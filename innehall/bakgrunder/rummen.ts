// Listan över rummen: varifrån bilden kommer, vad som ger rätt att visa den, och hur den ska visas. Bilderna ligger aldrig i Git.
// Källa: casino 27cce132d, scenen/rum.json. Ljuset är uträknat ur bilden så som rummet visas.
import type { Bakgrundsvisning, Ursprung, UtanFiler } from './format.ts';

export type Rum = {
  /** Kort namn i små bokstäver. Radens id i databasen är ett annat. */
  readonly id: string;
  readonly namn: string;
  readonly ursprung: Ursprung;
  /** Vägen i mappen med rummens bilder. */
  readonly fil: string;
  /** Avtrycket av originalet. En annan bild med samma namn har inte det här ursprunget och läggs aldrig in. */
  readonly sha256: string;
  readonly visning: UtanFiler<Extract<Bakgrundsvisning, { slag: 'rum' }>>;
};

const foto = (sida: string, andrat?: string): Ursprung => ({
  kalla: `Poly Haven, https://polyhaven.com/a/${sida}${andrat ? `. ${andrat}` : ''}`,
  licens: 'CC0',
});
const egen = (hur: string): Ursprung => ({ kalla: `Egen bild, ${hur}`, licens: 'Egen bild' });

export const RUMMEN: readonly Rum[] = [
  {
    id: 'panorama', namn: 'Las Vegas', fil: 'kasino/panorama.jpg', ursprung: egen('gjord med en bildmodell den 7 november 2026'),
    sha256: 'f3d13ff2009d9f19420bfece9cf173f1e3a6a976c1fc991ff88f5f6b1d6ee253',
    visning: { slag: 'rum', horisont: -10, vridning: 0, speglad: true, oskarpa: 5, ljusstyrka: 0.8,
      ljus: { riktning: [0.6684, 0.5997, -0.44], andel: 0.04, bakom: 1.048, niva: 0.78 } },
  },
  {
    id: 'la', namn: 'Skyline', fil: 'stad/la.jpg', ursprung: egen('gjord med en bildmodell den 7 november 2026'),
    sha256: '84d3a766369aec4129aef1d15d99098cac1e629b9868a61f01eea42339521920',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: true, oskarpa: 6, ljusstyrka: 0.7,
      ljus: { riktning: [-0.6354, 0.1552, -0.7564], andel: 0.04, bakom: 1.421, niva: 0.9923 } },
  },
  {
    id: 'skog', namn: 'Skogen', fil: 'natur/skog.jpg', ursprung: foto('forest_slope'),
    sha256: '2829d314e6e6ad2536cc5ddc06fb12930c3aa37f00bc35fe13e849d72c3b5900',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: true, oskarpa: 6, ljusstyrka: 0.55,
      ljus: { riktning: [0.0203, 0.9622, -0.2716], andel: 0.06, bakom: 1.238, niva: 0.8363 } },
  },
  {
    id: 'saloon', namn: 'Saloonen', fil: 'kasino/saloon.jpg', ursprung: foto('cowboy_town_saloon'),
    sha256: '1c71c4992c74aca2084e2b3efa5a605bbd1dd9c901fde38a01ef4d81f93104d3',
    visning: { slag: 'rum', horisont: -5.5, vridning: -15, speglad: false, oskarpa: 5, ljusstyrka: 0.6,
      ljus: { riktning: [0.7933, 0, -0.6088], andel: 0.1, bakom: 0.7957, niva: 0.78 } },
  },
  {
    id: 'entre', namn: 'Entréhallen', fil: 'salonger/entre.jpg', ursprung: foto('entrance_hall'),
    sha256: '84971614fa57da0e0a21ec9de339dca1d2027ecc1abf6a7b58115bf917a6daa2',
    visning: { slag: 'rum', horisont: -2, vridning: -35, speglad: false, oskarpa: 5, ljusstyrka: 0.5,
      ljus: { riktning: [0.9663, 0.1773, -0.1866], andel: 0.04, bakom: 0.9187, niva: 1.018 } },
  },
  {
    id: 'sallskap', namn: 'Sällskapsrummet', fil: 'salonger/sallskap.jpg', ursprung: foto('combination_room'),
    sha256: 'e2644dd50eb1bb050792e342d58795cb50653e2bca4eb4a4a1ab8187c62dde1c',
    visning: { slag: 'rum', horisont: -0.5, vridning: -115, speglad: false, oskarpa: 5, ljusstyrka: 0.6,
      ljus: { riktning: [0.3153, 0.0228, 0.9487], andel: 0.06, bakom: 0.5834, niva: 1.1 } },
  },
  {
    id: 'tradgard', namn: 'Trädgården', fil: 'natur/tradgard.jpg', ursprung: foto('ladybrand_heritage_house'),
    sha256: '2ed902ae83f81ba3b870b031d70b64bbacdec4ab0a1744cee16e59f951ac8d39',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: false, oskarpa: 8, ljusstyrka: 0.65,
      ljus: { riktning: [-0.336, 0, -0.9419], andel: 0.05, bakom: 2.621, niva: 0.78 } },
  },
  {
    id: 'venedig', namn: 'Venedig', fil: 'huvudval/venedig.jpg', ursprung: foto('venice_sunset'),
    sha256: 'ee42c1a0b4628643595d8bd490521a96472aa1b2ad42acc110cd3c531b78de77',
    visning: { slag: 'rum', horisont: 0, vridning: -25, speglad: false, oskarpa: 7, ljusstyrka: 0.42,
      ljus: { riktning: [0.8032, 0.3629, -0.4724], andel: 0.04, bakom: 1.636, niva: 1 } },
  },
  {
    id: 'venedig-tom', namn: 'Venedig, tom', fil: 'stad/venedig-tom.jpg', ursprung: foto('venice_sunset', 'Folket är borttaget med en bildmodell den 13 november 2026.'),
    sha256: 'db43e136548ebcc3a1880def4bf95a4e74884862723f64f0cd143ef95ca076ff',
    visning: { slag: 'rum', horisont: 0, vridning: -25, speglad: false, oskarpa: 7, ljusstyrka: 0.42,
      ljus: { riktning: [0.8032, 0.3629, -0.4723], andel: 0.04, bakom: 1.633, niva: 1.003 } },
  },
  {
    id: 'dimskog', namn: 'Dimskogen', fil: 'natur/dimskog.jpg', ursprung: foto('misty_pines'),
    sha256: 'a213e8aa3ecef026bae40c8c9df1152d8c6c198702f44a0e3a176bf5b5167463',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: false, oskarpa: 6, ljusstyrka: 0.42,
      ljus: { riktning: [-0.0949, 0.9623, 0.2548], andel: 0.06, bakom: 1.033, niva: 1.038 } },
  },
  {
    id: 'bankett', namn: 'Banketthallen', fil: 'salonger/bankett.jpg', ursprung: foto('warm_reception_dinner'),
    sha256: 'dc0142c5e33ce60fc0da358b15b1dc3e6f72ebc3a5573385bbbee44704f50a0f',
    visning: { slag: 'rum', horisont: -2.5, vridning: 0, speglad: false, oskarpa: 6, ljusstyrka: 0.5,
      ljus: { riktning: [0.4915, 0.6198, -0.6117], andel: 0.03, bakom: 0.7133, niva: 1.009 } },
  },
  {
    id: 'balsal', namn: 'Balsalen', fil: 'salonger/balsal.jpg', ursprung: foto('ballroom'),
    sha256: '829de7b7da97af8e5fc57bd58d99aa659c027e780161acc6d8d0a9e0041cc0c7',
    visning: { slag: 'rum', horisont: -1, vridning: 0, speglad: false, oskarpa: 6, ljusstyrka: 0.42,
      ljus: { riktning: [-0.2112, 0.7668, -0.6061], andel: 0.05, bakom: 1.567, niva: 0.8305 } },
  },
  {
    id: 'foaje', namn: 'Foajén', fil: 'salonger/foaje.jpg', ursprung: foto('music_hall_02'),
    sha256: '66e15242f71c982172242d5a82a71e80fd9de6e084f896bf21f57a9334753ea7',
    visning: { slag: 'rum', horisont: 0, vridning: 140, speglad: false, oskarpa: 6, ljusstyrka: 0.5,
      ljus: { riktning: [-0.3468, 0.8968, -0.2746], andel: 0.04, bakom: 0.8893, niva: 0.9445 } },
  },
  {
    id: 'monaco-natt', namn: 'Monaco, natt', fil: 'huvudval/monaco-natt.jpg', ursprung: egen('gjord med en bildmodell den 13 november 2026'),
    sha256: '575244cab49ceda9fa0e43c1231c163be61e4dc543e1654fad7bc1a02d11092b',
    visning: { slag: 'rum', horisont: -5.5, vridning: 0, speglad: false, oskarpa: 6, ljusstyrka: 0.45,
      ljus: { riktning: [0.0051, 0.489, -0.8722], andel: 0.09, bakom: 4.271, niva: 0.78 } },
  },
  {
    id: 'spelhalan', namn: 'Spelhålan', fil: 'huvudval/spelhalan.jpg', ursprung: egen('gjord med en bildmodell den 13 november 2026'),
    sha256: 'c7ac3850f147d63355a987b0ea7bad403f515228ee8f158b19fd67dda850f09a',
    visning: { slag: 'rum', horisont: -11, vridning: 0, speglad: false, oskarpa: 6, ljusstyrka: 0.8,
      ljus: { riktning: [-0.0199, 0.4774, -0.8785], andel: 0.05, bakom: 3.943, niva: 0.78 } },
  },
  {
    id: 'spelhalan-sv', namn: 'Spelhålan, svartvit', fil: 'kasino/spelhalan-sv.jpg', ursprung: egen('gjord med en bildmodell den 13 november 2026, och sedan svartvit'),
    sha256: '66e1c9161567d6624ee829215352ae23721efc15bd7e06a35eab1cd5a55add1a',
    visning: { slag: 'rum', horisont: -11, vridning: 0, speglad: false, oskarpa: 6, ljusstyrka: 0.8,
      ljus: { riktning: [-0.0226, 0.4786, -0.8777], andel: 0.05, bakom: 3.968, niva: 0.78 } },
  },
  {
    id: 'takvaning', namn: 'Takvåningen', fil: 'huvudval/takvaning.jpg', ursprung: egen('byggd och ritad i ett 3D-program den 24 december 2026'),
    sha256: 'b87733957cc6a285856ee57cbde87791a76afbc9c3c2b6eed4d887c87c3852ba',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: false, oskarpa: 0, ljusstyrka: 0.8,
      ljus: { riktning: [-0.3384, 0, -0.941], andel: 0.17, bakom: 4.279, niva: 0.78 } },
  },
  {
    id: 'brasrum', namn: 'Brasrummet', fil: 'huvudval/brasrum.jpg', ursprung: egen('byggd och ritad i ett 3D-program den 24 december 2026'),
    sha256: 'b0622619f98aa7c8eaef9e6e03a9cac874d7aba230253767de30164c5f61a3b0',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: false, oskarpa: 0, ljusstyrka: 0.8,
      ljus: { riktning: [-0.3988, 0, -0.917], andel: 0.09, bakom: 6.581, niva: 0.78 } },
  },
  {
    id: 'akvarium', namn: 'Akvariet', fil: 'huvudval/akvarium.jpg', ursprung: egen('byggd och ritad i ett 3D-program den 24 december 2026'),
    sha256: '7bcaa225b32201160cd661f962f544612aeb569846404319cd23294c8b3c52d2',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: false, oskarpa: 0, ljusstyrka: 0.8,
      ljus: { riktning: [0.0081, 0.0353, -0.9993], andel: 0.28, bakom: 7.37, niva: 0.78 } },
  },
  {
    id: 'malat-rum', namn: 'Målade rummet', fil: 'huvudval/malat-rum.jpg', ursprung: egen('gjord med en bildmodell den 3 december 2026'),
    sha256: 'fbd2d09c8e6f88717685c71c806af99a9681670e9414609645b8d0be7ba068c6',
    visning: { slag: 'rum', horisont: 0, vridning: 0, speglad: false, oskarpa: 0, ljusstyrka: 1,
      ljus: { riktning: [0.4616, 0.0237, -0.8868], andel: 0.06, bakom: 2.425, niva: 0.78 } },
  },
];

/** Rummen som inte kan läggas in, och varför. */
export const UTAN_BILD: readonly { readonly namn: string; readonly skal: string }[] = [
  { namn: 'Salong', skal: 'rummet är byggt i kod och har ingen bild' },
  { namn: 'Spelhall', skal: 'rummet är byggt i kod och har ingen bild' },
];
