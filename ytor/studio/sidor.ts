// Den enda listan över studions sidor. prov/sidor.test.ts jämför den med filerna.
import { STEG, type Stegid } from './steg.ts';

/** Sidans adress i studion, utan /studio. */
export type Studiovag = '/' | `/${Stegid}`;
type Sidrad = { vag: Studiovag; sok: readonly string[]; skydd: { yta: 'scout'; vy: 'utvecklare'; ratt: 'innehall.lasa' } };

const rad = (vag: Studiovag): Sidrad => ({ vag, sok: [], skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' } });

/** Alla har samma skydd. Bara vyn utvecklare har rätten innehall.lasa. */
export const SIDOR: readonly Sidrad[] = [rad('/'), ...STEG.map(({ id }) => rad(`/${id}`))];

/** Webbens sida för nytt lösenord. Studion har den inte och skickar inga mejl, men grund/konton kräver raden. */
export const LANKRAD = { vag: '/logga-in/valj-losenord', sok: ['t'] } as const;
