// Typerna som paketets filer delar. De inre längst ner går aldrig ut genom en dörr.
import type { Bolagsroll, Teamhandling } from './behorighet.ts';

export type BolagsFelKod =
  | 'nekad' // 403
  | 'saknas' // 404
  | 'inaktuell' | 'sista_admin' | 'finns' | 'adress_upptagen' | 'borttaget' // 409
  | 'ogiltigt' // 422
  | 'lagring'; // 503

/** hus är sant för Scouts egen rad. */
export type Bolag = {
  id: string;
  slug: string;
  namn: string;
  lage: 'active' | 'suspended' | 'removed';
  hus: boolean;
  valuta: string;
  revision: number;
};

export type Medlem = {
  kontoId: string;
  visningsnamn: string;
  roll: Bolagsroll;
  lage: 'invited' | 'active' | 'suspended';
  revision: number;
  /** Det som den som läser listan får göra med medlemmen. */
  far: readonly Teamhandling[];
  /** Maskerad, ur bolagets egen journal. null när ingen inbjudan står där, och för den som inte får läsa journalen. */
  epost: string | null;
  /** När medlemmen kom till bolaget. null för den som inte får läsa journalen. */
  tillagd: Date | null;
};
/** Skiljer två medlemmar som heter likadant. */
export type Kannetecken = Pick<Medlem, 'epost' | 'tillagd'>;
export type Medlemsval = { operatorId: string; kontoId: string; expectedRevision: number; requestId: string };

/** Engelska, som övriga värden i databasen. */
export type Handling =
  | 'operator.created' | 'operator.updated' | 'operator.suspended' | 'operator.activated' | 'operator.removed'
  | 'member.invited' | 'member.added' | 'member.role' | 'member.suspended' | 'member.reactivated' | 'member.activated'
  | 'account.create' | 'account.invited' | 'account.link_sent' | 'account.role' | 'account.removed'
  | 'player.created' | 'player.blocked' | 'player.unblocked' | 'player.closed' | 'player.password'
  | 'game.created' | 'game.published' | 'game.opened' | 'game.paused' | 'game.address' | 'game.renamed' | 'game.removed'
  | 'scene.assigned' | 'scene.revoked' | 'person.erased'
  // Etapp 6. Raderna bär aldrig text, och bara game.followed bär ett bolag, se journal.ts.
  | 'scene.released' | 'game.followed' | 'clip.withdrawn' | 'clip.removed'
  | 'person.created' | 'person.consented' | 'person.withdrawn' | 'person.erasure_started'
  | 'dealer.received' | 'dealer.approved' | 'purchase.approved' | 'dealer.person_denied' | 'dealer.person_linked'
  | 'dealer.retired' | 'dealer.removed' | 'take.removed' | 'dealer.created' | 'purchase.resolution_started';

export type Journalpost = {
  nr: number;
  vid: Date;
  operatorId: string | null;
  /** null i urvalet publiceringar. */
  aktorId: string | null;
  handling: Handling;
  slag: string;
  id: string;
  fore: number | null;
  efter: number | null;
  detalj: object;
};

// Inre: bara mellan paketets filer -------------------------------------------------------------------------------

export type Medlemsrad = Readonly<{ kontoId: string; roll: Bolagsroll; lage: Medlem['lage']; revision: number }>;
/** Den som handlar, efter prövningen i provaBolag. */
export type Vem = Readonly<{ roll: Bolagsroll }> | 'scout';
