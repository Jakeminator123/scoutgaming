// Spelbord (skiss 6, Jakob 11 november 2026): bolagets spelbord i en lista till vänster och det valda spelbordets kort till
// höger, samma kort som i Admin (components/table-card.tsx): öppet eller pausat, bakgrund och bord från början, nivå och
// språk, och en rad längst ned med det som ändrats och Publicera. På telefon visas listan eller spelbordet.
// Bolagets standard (bolagets egna förval, panel och marker, historiken) öppnas under listan och använder bolagets
// utseendeutkast som förut (components/partner-appearance.tsx).
import React from 'react';
import { ChevronRight, Plus, Spade } from 'lucide-react';
import { PartnerAppearanceLoader, brandingApiBase } from '../../partner-appearance-loader.mjs';
import { PartnerJournal } from '../../partner-journal-loader.mjs';
import { PartnerTableCard } from '../../table-card.tsx';
import { loadPreviewMedia, choiceInitials, displayLabel } from '../../partner-preview-media.mjs';
import { availablePartnerRooms, initialPartnerRoomSelection } from '../../../lib/rooms/partner-room-selection.mjs';
import { partnerLaneState } from '../../../lib/partner-package-view.mjs';
import { resolveRoomBranding } from '../../../../../packages/operators/contracts/branding.mjs';
import { workspaceSurfacePath } from '../../../../../packages/navigation/workspace-surfaces.mjs';
import { Btn, Badge, Crumbs, Empty, Note, Page, Tip } from '../../portal/ui.tsx';
import './partner-views.css';

const PRESETS = { casual: 'Casual', prive: 'Privé', high: 'High' };
const languageWord = (value, en) => value === 'sv' ? (en ? 'Swedish' : 'svenska') : value === 'en' ? (en ? 'English' : 'engelska') : value;

// Vad spelaren möter på spelbordet nu: publicerad bakgrund och bordsgrafik ur paketet.
function publishedLayers(snapshot, room) {
  const presentation = snapshot.presentation;
  const lane = presentation?.lanes?.find(row => row.id === room.presentationId);
  if (!lane) return null;
  const branding = resolveRoomBranding({ ...snapshot.branding, lane: snapshot.branding?.lane ?? presentation.lanes[0]?.id }, room.id, lane.id);
  const state = partnerLaneState(lane, branding, presentation.assets ?? [], presentation.registeredDealers ?? []);
  return { background: state.layers.background.enabled ? state.layers.background.selected : null, table: state.layers.table.enabled ? state.layers.table.selected : null };
}

// Öppna och pausade spelbord; arkiverade och andra bolags spelbord visas aldrig (Spelbord och Dealers).
export const shownPartnerRooms = availablePartnerRooms;

// Scenens bild i listan: bakgrund, dealerns vila och bordsgrafik ur samma frysta förhandsvisning som kortet läser.
// Utan bild: en lugn platta med dealerns initialer.
export function SceneThumb({ snapshot, room }) {
  const [payload, setPayload] = React.useState(null);
  const revision = Number(snapshot.packageRevision ?? snapshot.operator?.packageRevision);
  const dealerId = room.dealer?.id ?? null;
  React.useEffect(() => {
    let live = true;
    if (room.state === 'live' && dealerId) void loadPreviewMedia({ operatorSlug: snapshot.operator.slug, roomId: room.id, dealerId, packageRevision: revision }).then(value => { if (live) setPayload(value); });
    return () => { live = false; };
  }, [snapshot.operator.slug, room.id, room.state, dealerId, revision]);
  const layers = payload ? publishedLayers(snapshot, room) : null;
  const background = layers?.background ? payload.media.backgrounds.find(row => row.id === layers.background) : null;
  const table = layers?.table ? payload.media.tables.find(row => row.id === layers.table) : null;
  // A keyed dealer clip (alpha) sits on the scene; a green-screen clip is never shown raw.
  const dealer = payload?.media.dealer?.compositing?.mode === 'alpha' ? payload.media.dealer : null;
  const media = (row, className) => row ? row.contentType.startsWith('video/') ? <video className={className} src={row.src + '#t=0.5'} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} /> : <img className={className} src={row.src} alt="" loading="lazy" /> : null;
  return <div className="scene-thumb" data-ready={payload ? 'true' : 'false'} aria-hidden="true">
    {media(background, 'layer bg')}
    {dealer ? <video className="layer dealer" src={dealer.src + '#t=0.5'} muted playsInline preload="metadata" tabIndex={-1} /> : null}
    {media(table, 'layer table')}
    {!background && !dealer ? <span className="plate">{choiceInitials(room.dealer?.label ?? room.name)}</span> : null}
  </div>;
}

export function PartnerRoomWorkspace({ snapshot, copy, language = 'sv', apiBase, onSaved, onDirtyChange, onTableChange, initialRoomId, initialRoomScope, selection: controlledSelection, onSelectionChange, list = false, active = true, notify }) {
  const en = language === 'en', t = (sv, english) => en ? english : sv;
  const [localSelection, setLocalSelection] = React.useState(() => initialPartnerRoomSelection(snapshot, initialRoomId, initialRoomScope));
  const selection = controlledSelection ?? localSelection;
  const rooms = availablePartnerRooms(snapshot), roomId = selection.roomId;
  const unavailable = selection.unavailable || roomId !== '' && !rooms.some(room => room.id === roomId);
  // Ett spelbords osparade val följer inte med till ett annat spelbord: fråga först.
  // reportDirty behåller sin identitet mellan renderingarna och anropar alltid den senaste onDirtyChange.
  const dirty = React.useRef({ value: false, onDirtyChange, report: null });
  dirty.current.onDirtyChange = onDirtyChange;
  dirty.current.report ??= value => { dirty.current.value = value; dirty.current.onDirtyChange?.(value); };
  const reportDirty = dirty.current.report;
  const setRoomId = id => {
    if (id !== roomId && dirty.current.value && typeof window !== 'undefined' && !window.confirm(copy.unsavedLeave)) return;
    (onSelectionChange ?? setLocalSelection)({ roomId: id, unavailable: false });
  };
  // Historiken läser bolagets publiceringar (GET /journal?kind=publications) med reports.read.
  const canJournal = (snapshot.permissions ?? []).includes('reports.read');
  const selectedRoom = rooms.find(room => room.id === roomId) ?? null;
  const listHref = workspaceSurfacePath('partner', 'rooms', snapshot.operator?.slug);
  const helpHref = workspaceSurfacePath('partner', 'help', snapshot.operator?.slug);
  const base = brandingApiBase(apiBase);
  const details = room => [room?.settings?.limitPreset ? PRESETS[room.settings.limitPreset] ?? room.settings.limitPreset : null, room?.settings?.language ? languageWord(room.settings.language, en) : null].filter(Boolean).join(' · ');
  const row = room => {
    const open = room.state === 'live' || room.status === 'active', current = !list && !unavailable && room.id === roomId;
    return <button type="button" className="room-row room-pick" data-open={open ? 'true' : undefined} aria-current={current ? 'true' : undefined} onClick={() => setRoomId(room.id)} aria-label={t(`Öppna ${room.name}`, `Open ${room.name}`)}>
      <SceneThumb snapshot={snapshot} room={room} />
      <span className="room-row-text"><Tip content={room.name}><span className="strong ellipsis">{room.name}</span></Tip><span className="small muted ellipsis">{details(room) || displayLabel(room.dealer?.label ?? '') || '—'}</span>
        <Badge tone={open ? 'ok' : 'warn'} dot>{open ? t('Öppet', 'Open') : t('Pausat', 'Paused')}</Badge></span>
    </button>;
  };
  const journal = canJournal && /^(?:\/admin-app)?\/api\/partner$/.test(base)
    ? <PartnerJournal base={base} operatorSlug={snapshot.operator.slug} operatorId={snapshot.operator.id} language={language} kind="publications" /> : null;
  const company = !unavailable && roomId === '';
  const back = <Crumbs items={[{ label: copy.rooms, href: listHref }, { label: company ? t('Bolagets standard', 'Company default') : selectedRoom?.name ?? '' }]} />;
  // Bolagets panel, marker och förval för bolagets scen; spelborden har sina egna kort.
  const companyEditor = company ? <PartnerAppearanceLoader apiBase={apiBase} operatorId={snapshot.operator.id} operatorSlug={snapshot.operator.slug} language={language} active={active}
    onDirtyChange={reportDirty} onSaved={onSaved} onNotice={notify} header={{ title: t('Bolagets standard', 'Company default'), crumbs: <span className="rooms-back">{back}</span> }} history={journal}
    sceneLinks={snapshot.accessClass === 'internal-admin'} /> : null;
  const card = selectedRoom && !company ? <PartnerTableCard key={selectedRoom.id} operatorId={snapshot.operator.id} operatorSlug={snapshot.operator.slug} apiBase={base} language={language}
    room={{ id: selectedRoom.id, name: selectedRoom.name, state: selectedRoom.state ?? (selectedRoom.status === 'active' ? 'live' : selectedRoom.status), laneId: selectedRoom.presentationId }} helpHref={helpHref} crumbs={<span className="rooms-back">{back}</span>}
    onDirtyChange={reportDirty} onPublished={(receipt, fresh) => { if (receipt) onSaved?.(receipt); if (fresh) onTableChange?.(fresh); }} /> : null;
  // Förhandsvisningen tonar mjukt vid byte mellan Dator och Mobil: ett klick på dess val startar om övergången
  // (rooms-transition i partner-views.css). Bara utseende; valet och kortet är orörda.
  const [flip, setFlip] = React.useState('a');
  const onPreviewClick = event => { if (event.target instanceof Element && event.target.closest('.tcard-preview [role="group"] button:not([aria-pressed="true"])')) setFlip(value => value === 'a' ? 'b' : 'a'); };
  return <Page title={copy.rooms} intro={t('Välj ett spelbord för att ändra bakgrund, bord, nivå och språk. Publicera, så syns det för spelarna efter pågående runda.', 'Choose a table to change background, table, level and language. Publish, and players see it after the round in play.')}
    actions={<Btn href={helpHref + '?begar=room'}><Plus size={15} aria-hidden="true" />{t('Begär ett spelbord till', 'Request another table')}</Btn>}>
    <div className="rooms-split" data-view={list ? 'list' : 'room'}>
      <div className="rooms-list">
        {rooms.length ? <div className="room-rows" role="list" aria-label={copy.rooms}>{rooms.map(room => <div role="listitem" key={room.id}>{row(room)}</div>)}</div>
          : <Empty chip={null} icon={<Spade size={20} />} title={t('Inga spelbord ännu', 'No tables yet')} text={t('Scoutgaming skapar och publicerar bolagets spelbord.', 'Scoutgaming creates and publishes the company tables.')} />}
        {rooms.length ? <div className="room-default"><button type="button" className="link-quiet" aria-current={company ? 'true' : undefined} onClick={() => setRoomId('')}>{t('Bolagets standard', 'Company default')}<ChevronRight size={14} aria-hidden="true" /></button>
          <span className="small muted">{t('Panel och marker för alla spelbord, och bolagets förval.', 'Panel and chips for every table, and the company defaults.')}</span></div> : null}
      </div>
      <div className="rooms-detail" data-flip={flip} onClickCapture={onPreviewClick}>
        {unavailable ? <><Crumbs items={[{ label: copy.rooms, href: listHref }, { label: t('Inte tillgängligt', 'Not available') }]} />
          <Note tone="danger" role="alert">{t('Det begärda spelbordet är inte tillgängligt för bolaget. Välj ett spelbord i listan.', 'The requested table is not available for the company. Choose a table from the list.')}</Note>
          <div><Btn href={listHref}>{t('Till spelborden', 'To the tables')}</Btn></div></> : null}
        {companyEditor}
        {card}
      </div>
    </div>
  </Page>;
}
