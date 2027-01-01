// En rutts egen rad, RUTT i rutt.ts bredvid route.ts. Den säger samma skydd som koden, till provet av varje rutt.
import type { Ratt } from '@scout/grund-konton/regler';

export type Ruttrad = {
  /** Vägen i studion, utan /studio. */
  vag: `/api/${string}`;
  /** En rutt med GET svarar också på HEAD. */
  metod: 'GET' | 'POST' | 'PUT';
  skydd: { yta: 'scout'; vy: 'utvecklare'; ratt: Ratt };
};
