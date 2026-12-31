// Provsidans scener. En ny scen är en rad här, en rad i start.ts och en egen fil.
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Provscenrad, Provval } from '../kontrakt.ts';

const svaren = (poster: readonly { id: string; namn: string }[]): Provval['svar'] => poster.map(({ id, namn }) => ({ id, namn }));

/** Bordet och Korten har samma val för filt och bakgrund. */
const BORDETS_VAL = [
  { id: 'filt', namn: 'Filt', svar: svaren(BORDEN) },
  { id: 'bakgrund', namn: 'Bakgrund', svar: svaren(FASTA), egenFarg: 'Visa färgen' },
] as const satisfies readonly Provval[];

/** Paketfilmen visar att filmens gröna är borta, så där är Studio förvalet. */
const FILMENS_VAL = [
  BORDETS_VAL[0],
  { ...BORDETS_VAL[1], svar: svaren([...FASTA].sort((a, b) => Number(b.id === 'studio') - Number(a.id === 'studio'))) },
  {
    id: 'genomskinlighet',
    namn: 'Filmens bakgrund',
    svar: [
      { id: 'gron', namn: 'Grön film' },
      { id: 'mask', namn: 'Film med mask' },
    ],
  },
] as const satisfies readonly Provval[];

/** Dockans tre lägen, för scenerna där hon står vid bordet. */
const DOCKANS_VAL = [
  {
    id: 'lage',
    namn: 'Läge',
    svar: [
      { id: 'dator', namn: 'Dator' },
      { id: 'telefon', namn: 'Telefon' },
      { id: 'enkel', namn: 'Enkel' },
    ],
  },
] as const satisfies readonly Provval[];

export const SCENER = [
  {
    id: 'bordet',
    namn: 'Bordet',
    text: 'Bordet från spelarnas sida. Välj filt och bakgrund.',
    val: BORDETS_VAL,
  },
  {
    id: 'korten',
    namn: 'Korten',
    text: 'Korten på bordet. Välj hur många de är och vad som händer med dem.',
    val: [
      {
        id: 'kort',
        namn: 'Kort',
        svar: [
          { id: 'tva', namn: 'Två kort var' },
          { id: 'delat', namn: 'Delat till fyra' },
          { id: 'manga', namn: 'Många kort' },
        ],
      },
      {
        id: 'visa',
        namn: 'Visa',
        svar: [
          { id: 'ligger', namn: 'Ligger' },
          { id: 'vands', namn: 'Vänds' },
          { id: 'samlas', namn: 'Samlas in' },
        ],
      },
      ...BORDETS_VAL,
    ],
  },
  {
    id: 'provdockan',
    namn: 'Provdockan',
    text: 'Det här är en provdocka. Den riktiga dealern kommer senare.',
    val: [
      {
        id: 'rorelse',
        namn: 'Rörelse',
        svar: [
          { id: 'vila', namn: 'Vila' },
          { id: 'ge-kort', namn: 'Ge ett kort' },
          { id: 'lag-hand', namn: 'Handen för lågt' },
        ],
      },
    ],
  },
  {
    id: 'paketfilmen',
    namn: 'Paketfilmen',
    text: 'En hel runda med en spelare på plats 2. Korten på bordet är våra.',
    val: FILMENS_VAL,
  },
  {
    id: 'jamfor',
    namn: 'Gammalt och nytt',
    text: 'Samma giv två gånger. Stega och jämför hur långt det är mellan hand och kort.',
    val: [
      {
        id: 'giv',
        namn: 'Giv',
        svar: [
          { id: 'P2H1C1', namn: 'Plats 2, kort 1' },
          { id: 'DC3', namn: 'Dealerns kort 3' },
        ],
      },
      {
        id: 'visa',
        namn: 'Visa',
        svar: [
          { id: 'nara', namn: 'Nära handen' },
          { id: 'hela', namn: 'Hela bordet' },
        ],
      },
    ],
  },
  {
    id: 'dealern',
    namn: 'Dealern',
    text: 'Dealern vid bordet. Välj en rörelse och tryck på Spela. Skon kommer senare, så kortet syns först under handen.',
    val: DOCKANS_VAL,
  },
  {
    // Händerna i rullistan kommer från servern, för webbläsaren når dem aldrig.
    id: 'handen',
    namn: 'En hand',
    text: 'En hel hand genom de riktiga reglerna. Välj en hand och tryck på Spela.',
    val: DOCKANS_VAL,
  },
] as const satisfies readonly [Provscenrad, ...Provscenrad[]];

export type ScenId = (typeof SCENER)[number]['id'];
