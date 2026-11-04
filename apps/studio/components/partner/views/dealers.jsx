// Dealers: de dealers Scoutgaming har tilldelat bolaget (snapshotens `assignment.dealers`, som
// servern bara skickar med presentations.read; samma behörighet nekar adressen i
// PARTNER_VIEW_PERMISSIONS). En läsvy: dealern byts per spelbord under Spelbord › Dealer och en
// annan dealer begärs under Hjälp och kontakt. Status och bild visas bara när de finns: vid vilka
// spelbord dealern står kräver tables.read, och bilden är det öppna spelbordets publicerade scen.
import React from 'react';
import { MessageSquarePlus, UserRound } from 'lucide-react';
import { workspaceSurfacePath } from '../../../../../packages/navigation/workspace-surfaces.mjs';
import { displayLabel } from '../../partner-preview-media.mjs';
import { SceneThumb } from './rooms.jsx';
import { Badge, Btn, Empty, Page } from './ui.tsx';

const isOpen = room => room.state === 'live' || room.status === 'active';

export function PartnerDealers({ snapshot, copy, language = 'sv' }) {
  const en = language === 'en', t = (sv, english) => en ? english : sv;
  const slug = snapshot.operator?.slug;
  const path = view => workspaceSurfacePath('partner', view, slug);
  const dealers = snapshot.assignment?.dealers ?? [];
  // Without tables.read the snapshot has no tables: the card then says nothing about where the dealer stands.
  const canTables = (snapshot.permissions ?? []).includes('tables.read');
  const tables = canTables ? (snapshot.tables ?? []).filter(room => room.operatorId === snapshot.operator?.id) : [];
  const request = <Btn href={path('help')} data-request-kind="dealer"><MessageSquarePlus size={15} aria-hidden="true" />{t('Begär annan dealer', 'Request another dealer')}</Btn>;
  const card = dealer => {
    const name = displayLabel(dealer.label ?? dealer.id) || dealer.id;
    const at = tables.filter(room => room.dealer?.id === dealer.id);
    // The picture is the published scene of an open table where the dealer stands; otherwise the plate.
    const shown = at.find(isOpen) ?? null;
    return <article key={dealer.id} className="room-card dealer-card" aria-label={name}>
      {shown ? <SceneThumb snapshot={snapshot} room={shown} /> : <SceneThumb snapshot={snapshot} room={{ id: '', name, state: 'none', dealer: { id: null, label: name } }} />}
      <div className="room-card-body">
        <div className="room-card-text">
          <h2 className="strong ellipsis">{name}</h2>
          {canTables ? at.length
            ? <ul className="dealer-tables">{at.map(room => <li key={room.id}>
              <a className="link-quiet" href={path('rooms') + '?room=' + encodeURIComponent(room.id)}>{room.name}</a>
              <Badge tone={isOpen(room) ? 'ok' : 'warn'} dot>{isOpen(room) ? t('öppet', 'open') : t('pausat', 'paused')}</Badge>
            </li>)}</ul>
            : <span className="small muted">{t('Inte vid något spelbord. Välj dealern under Spelbord › Dealer.', 'Not at any table. Choose the dealer under Tables › Dealer.')}</span>
            : null}
        </div>
      </div>
    </article>;
  };
  return <Page title={copy.dealers} intro={t('De dealers Scoutgaming har tilldelat er. Dealern väljs per spelbord under Spelbord › Dealer; en annan dealer begär ni från Scoutgaming.',
    'The dealers Scoutgaming has assigned to you. The dealer is chosen per table under Tables › Dealer; ask Scoutgaming for another dealer.')}
    actions={request}>
    {dealers.length ? <div className="room-grid" role="list" aria-label={copy.dealers}>{dealers.map(dealer => <div role="listitem" key={dealer.id}>{card(dealer)}</div>)}</div>
      : <Empty icon={<UserRound size={20} />} title={t('Inga dealers tilldelade ännu', 'No dealers assigned yet')}
        text={t('Dealers visas här när Scoutgaming publicerat en version med dealers till er. Begär en dealer under Hjälp och kontakt.', 'Dealers appear here once Scoutgaming has published a version with dealers for you. Request a dealer under Help and contact.')} />}
  </Page>;
}
