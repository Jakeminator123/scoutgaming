// Den enda listan över studions sidor. prov/sidor.test.ts jämför den med filerna. proxy.ts läser den före varje sida, så den är ren kod.
import { STEG, type Stegid } from './steg.ts';

/** Sidans adress i studion, utan /studio. */
export type Studiovag = '/' | `/${Stegid}` | '/3-rorelser/tagningsplan' | '/bibliotek/scener' | '/3-rorelser/tagning' | '/bibliotek/dealrar';
type Sidrad = {
  vag: Studiovag;
  /** Frågorna som sidan läser ur adressen. sida.ts tar bort alla andra före prövningen, så att de aldrig stoppar någon. */
  sok: readonly string[];
  /** Säkerhetsregeln släpper fram det som 3D behöver. */
  tredimension: boolean;
  /** Säkerhetsregeln släpper fram lagrets bilder, men inte film eller 3D. Med tredimension följer bilderna redan med. */
  bilder: boolean;
  skydd: { yta: 'scout'; vy: 'utvecklare'; ratt: 'innehall.lasa' };
};

/** Det som en rad får ha för sig. Skyddet är alltid detsamma. */
type Eget = Partial<Omit<Sidrad, 'vag' | 'skydd'>>;

const rad = (vag: Studiovag, eget: Eget = {}): Sidrad => ({
  vag, sok: [], tredimension: false, bilder: false, skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, ...eget,
});

/** Det som skiljer ett steg från de andra. Steg 2 visar en docka och kontrollen av dess fil. Steg 3 spelar klippen med dockan. Frågorna i steg 4 är valen i valen.ts. */
const EGET: Partial<Record<Stegid, Eget>> = {
  '2-docka': { sok: ['dealer', 'fil'], tredimension: true },
  '4-gra-studio': { sok: ['dealer', 'bakgrund', 'bord', 'sko', 'slask'], tredimension: true },
  '3-rorelser': { tredimension: true },
};

/** Alla har samma skydd. Bara vyn utvecklare har rätten innehall.lasa. */
export const SIDOR: readonly Sidrad[] = [
  rad('/'), ...STEG.map(({ id }) => rad(`/${id}`, EGET[id])),
  rad('/3-rorelser/tagningsplan', { sok: ['dealer'] }),
  rad('/bibliotek/scener'),
  // jobb är förloppet medan filmen läses, och tagning den som visas.
  rad('/3-rorelser/tagning', { sok: ['dealer', 'jobb', 'tagning'] }),
  rad('/bibliotek/dealrar', { bilder: true }),
];

/** Webbens sida för nytt lösenord. Studion har den inte och skickar inga mejl, men grund/konton kräver raden. */
export const LANKRAD = { vag: '/logga-in/valj-losenord', sok: ['t'] } as const;
