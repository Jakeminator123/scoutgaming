// Dealers: de dealers Scoutgaming har tilldelat bolaget (snapshotens `assignment.dealers`, som
// servern bara skickar med presentations.read; samma behörighet nekar adressen i
// PARTNER_VIEW_PERMISSIONS). En läsvy: dealern byts på spelbordets kort under Spelbord (när bolaget får) och en
// annan dealer begärs under Hjälp och kontakt. Status och bild visas bara när de finns: vid vilka
// spelbord dealern står kräver tables.read. Bilden är dealerns lobbybild (som Admins Dealers visar) när ett öppet
// spelbord erbjuder dealern, annars det öppna spelbordets publicerade scen eller plattan med initialer. När pekaren vilar
// på kortet spelar lobbybilden dealerns tysta loop (components/portal/dealer-media.tsx), samma loop som lobbyn visar.
import React from 'react';
import { MessageSquarePlus, UserRound } from 'lucide-react';
import { workspaceSurfacePath } from '../../../../../packages/navigation/workspace-surfaces.mjs';
import { roomDealerPortrait } from '../../../../../packages/presentation/contracts/room-environment.mjs';
import { LOBBY_LOOP_TYPES, LOBBY_MEDIA_ROLE, LOBBY_STILL_TYPES } from '../../../../../packages/presentation/contracts/lobby-media.mjs';
import { displayLabel } from '../../partner-preview-media.mjs';
import { availablePartnerRooms } from '../../../lib/rooms/partner-room-selection.mjs';
import { SceneThumb, shownPartnerRooms } from './rooms.jsx';
import { Badge, Btn, Empty, Page } from '../../portal/ui.tsx';
import { DealerMedia } from '../../portal/dealer-media.tsx';
import './partner-views.css';

const isOpen = room => room.state === 'live' || room.status === 'active';

// Dealerns lobbybild ur bolagets eget publicerade paket (snapshot.presentation: registeredDealers[].lobby och paketets
// portrait-material), på samma adress som lobbyn visar den (room-environment.mjs). Motorn lämnar den utan inloggning
// bara när ett öppet spelbord erbjuder dealern (public-rooms.mjs, publicCatalogLayerIds), så kortet ber bara om den då:
// ingen ny väg och ingen bild som lobbyn inte redan visar. Loopen följer samma villkor: motorn släpper den bara när
// stillbilden är en lobbybild och loopen ett tyst lobbyklipp i paketet (public-rooms.mjs portraits), och då begärs den
// först när pekaren vilar på kortet. Ger {still, loop} (loop null utan klipp), annars null.
export function partnerDealerMedia(snapshot, dealerId, atOpenTable) {
  const slug = snapshot.operator?.slug, presentation = snapshot.presentation;
  const lobby = presentation?.registeredDealers?.find(row => row?.id === dealerId)?.lobby;
  const asset = id => typeof id === 'string' ? presentation.assets?.find(row => row?.id === id) ?? null : null;
  const still = asset(lobby?.still), loop = asset(lobby?.loop);
  if (!atOpenTable || !slug || still?.role !== LOBBY_MEDIA_ROLE || !LOBBY_STILL_TYPES.includes(still.contentType)) return null;
  const playable = loop?.role === LOBBY_MEDIA_ROLE && LOBBY_LOOP_TYPES.includes(loop.contentType);
  const urls = roomDealerPortrait({ portraits: [{ id: dealerId, still: still.id, loop: playable ? loop.id : null }] }, dealerId, slug);
  return urls ? { still: urls.image, loop: urls.clip ?? null } : null;
}

// Lobbybilden på ljus studioyta (vit bakgrund eller genomskinlig, som i Admin); går den inte att läsa visas scenen.
function DealerPicture({ snapshot, room, media }) {
  const [failed, setFailed] = React.useState(false);
  if (media?.still && !failed) return <DealerMedia className="scene-thumb dealer-portrait" still={media.still} loop={media.loop} onStillError={() => setFailed(true)} />;
  return <SceneThumb snapshot={snapshot} room={room} />;
}

export function PartnerDealers({ snapshot, copy, language = 'sv' }) {
  const en = language === 'en', t = (sv, english) => en ? english : sv;
  const slug = snapshot.operator?.slug;
  const path = view => workspaceSurfacePath('partner', view, slug);
  const dealers = snapshot.assignment?.dealers ?? [];
  // Without tables.read the snapshot has no tables: the card then says nothing about where the dealer stands.
  const permissions = snapshot.permissions ?? [], canTables = permissions.includes('tables.read'), canChoose = permissions.includes('presentations.configure');
  // The same tables as Spelbord shows; only those its editor opens are links.
  const tables = canTables ? shownPartnerRooms(snapshot) : [], editable = new Set(availablePartnerRooms(snapshot).map(room => room.id));
  const request = <Btn href={path('help') + '?begar=dealer'}><MessageSquarePlus size={15} aria-hidden="true" />{t('Begär annan dealer', 'Request another dealer')}</Btn>;
  const card = dealer => {
    const name = displayLabel(dealer.label ?? dealer.id) || dealer.id;
    const at = tables.filter(room => room.dealer?.id === dealer.id);
    // The picture is the dealer's lobby still, else the published scene of an open table where the dealer stands, else the plate.
    const shown = at.find(isOpen) ?? null;
    return <article key={dealer.id} className="room-card dealer-card" aria-label={name}>
      <DealerPicture snapshot={snapshot} media={partnerDealerMedia(snapshot, dealer.id, Boolean(shown))}
        room={shown ?? { id: '', name, state: 'none', dealer: { id: null, label: name } }} />
      <div className="room-card-body">
        <div className="room-card-text">
          <h2 className="strong ellipsis">{name}</h2>
          {canTables ? at.length
            ? <ul className="dealer-tables">{at.map(room => <li key={room.id}>
              {editable.has(room.id) ? <a className="link-quiet" href={path('rooms') + '?room=' + encodeURIComponent(room.id)}>{room.name}</a> : <span className="ellipsis">{room.name}</span>}
              <Badge tone={isOpen(room) ? 'ok' : 'warn'} dot>{isOpen(room) ? t('öppet', 'open') : t('pausat', 'paused')}</Badge>
            </li>)}</ul>
            : <span className="small muted">{canChoose ? t('Inte vid något spelbord. Välj dealern på spelbordet under Spelbord.', 'Not at any table. Choose the dealer at the table under Tables.') : t('Inte vid något spelbord.', 'Not at any table.')}</span>
            : null}
        </div>
      </div>
    </article>;
  };
  return <Page title={copy.dealers} intro={t('De dealers ni får använda. Dealern väljs på spelbordet under Spelbord; en annan dealer begär ni från Scoutgaming.',
    'The dealers you may use. The dealer is chosen per table under Tables › Dealer; ask Scoutgaming for another dealer.')}
    actions={request}>
    {dealers.length ? <div className="room-grid" role="list" aria-label={copy.dealers}>{dealers.map(dealer => <div role="listitem" key={dealer.id}>{card(dealer)}</div>)}</div>
      : <Empty icon={<UserRound size={20} />} title={t('Inga dealers ännu', 'No dealers yet')}
        text={t('Dealers visas här när Scoutgaming gett er dealers att använda. Begär en dealer under Hjälp och kontakt.', 'Dealers appear here once Scoutgaming has given you dealers to use. Request a dealer under Help and contact.')} />}
  </Page>;
}
