'use client';

// Materialgalleriet: korten, versionerna av samma sak och Ta bort. Modellen kommer färdig från sidan
// (material-gallery.mjs); här finns bara valen och dialogerna. Ta bort på ett kort är Admins vanliga dialog
// (MaterialRemove); flera på en gång går genom samma serverkontroll, en fil i taget (material-bulk-remove.tsx).
import { useState, type ReactNode } from 'react';
import { Badge, Btn } from '../portal/ui';
import { MaterialRemove } from './material-tools';
import { MaterialReplace } from './material-replace-tool';
import { MaterialBulkRemove } from './material-bulk-remove';
import { DealerMaterialRemove } from './dealer-material-remove';
import { MaterialSceneUse } from './material-scene-dialog';
import type { SceneUseChoices } from './material-scene-use.mjs';
import type { BulkEntry } from './material-bulk-removal.mjs';
import { unusedEntries, type GalleryGroup, type GalleryItem, type GallerySection } from './material-gallery.mjs';
import './material-gallery.css';

export type { GalleryGroup, GalleryItem, GallerySection };

type Bulk = { title: string; entries: BulkEntry[]; blocked: { name: string; reason: string }[]; remaining: string[] };
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
// Det som går att ta bort, eller ersätta först (då står det under Måste ersättas först i dialogen), kan väljas.
const selectable = (item: GalleryItem) => item.source === 'library' && Boolean(item.remove || item.replace);

function Thumb({ item }: { item: GalleryItem }) {
  return <div className={`scene-thumb material-thumb${item.role === 'table' || item.role === 'detail' || item.role === 'chair' ? ' see-through' : ''}`} aria-hidden="true">
    {item.image ? <img src={item.image} alt="" loading="lazy" decoding="async" className={item.role === 'background' ? 'layer fill' : 'layer whole'} /> : <span className="admin-cover-caption">{item.kind}</span>}
  </div>;
}

// Använd i scen: en bakgrund eller ett bord i biblioteket, inte arkiverat (material-scene-use.mjs väljer scenerna).
const usable = (item: GalleryItem) => item.source === 'library' && !item.archived && (item.role === 'background' || item.role === 'table');

function Card({ item, revision, picked, onPick, scenes, onRemoveAll }: { item: GalleryItem; revision: string; picked: boolean; onPick: (key: string, on: boolean) => void; scenes: SceneUseChoices | null;
  onRemoveAll: (title: string, entries: BulkEntry[]) => void }) {
    const facts = [`${item.kind} · ${item.size} · ${item.made}`, item.uses, item.motion ? plural(item.motion, 'rörelseklipp', 'rörelseklipp') : null, item.line,
    item.source === 'dealer' ? [item.where, item.placement].filter(Boolean).join(' · ') : null].filter(Boolean) as string[];
  return <li className="material-card-item" data-material={item.key}>
    <div className={`room-card with-foot material-card${picked ? ' picked' : ''}`}>
      <div>
        <Thumb item={item} />
        {selectable(item) ? <label className="material-pick"><input type="checkbox" checked={picked} onChange={event => onPick(item.key, event.target.checked)} />
          <span className="sr-only">Välj {item.name}</span></label> : null}
        <div className="room-card-body">
          <div className="room-card-text"><span className="strong ellipsis" title={item.name}>{item.name}</span>
            {facts.map(line => <span key={line} className="small muted">{line}</span>)}</div>
          {item.badges.length || item.copies > 1 ? <div className="room-card-chips">{item.badges.map(badge => <Badge key={badge.label} tone={badge.tone}>{badge.label}</Badge>)}
            {item.copies > 1 ? <Badge tone="info" title={`Samma fil finns ${item.copies} gånger`}>Dubblett</Badge> : null}</div> : null}
        </div>
      </div>
      <div className="room-card-foot material-foot">
        {item.blocked ? <span className="small muted material-blocked">{item.blocked}</span> : null}
        {scenes && usable(item) ? <MaterialSceneUse id={item.key} name={item.name} role={item.role as 'background' | 'table'} choices={scenes} /> : null}
        {item.replace ? <MaterialReplace id={item.replace.id} name={item.replace.name} role={item.replace.role} /> : null}
        {item.remove ? <MaterialRemove name={item.name} target={{ ...item.remove, expectedRevision: revision }} /> : null}
        {item.dealerRemove ? <DealerMaterialRemove {...item.dealerRemove} name={item.name} /> : null}
        {/* Det som är sparat för en dealer som inte finns: samma kontroll och dialog som Ta bort allt (kind 'dealer-profile'). */}
        {item.profileRemove ? <Btn small onClick={() => onRemoveAll(`Ta bort det som är sparat för ${item.name}?`, unusedEntries([item], revision))}>Ta bort</Btn> : null}
      </div>
    </div>
  </li>;
}

function Group({ group, children, onUnused }: { group: GalleryGroup; children: ReactNode; onUnused: () => void }) {
  const used = group.items.filter(item => item.sceneCount > 0).length;
  return <li className="material-group" aria-label={`${group.name}, ${plural(group.items.length, 'version', 'versioner')}`}>
    <div className="material-group-head">
      <div><h3>{group.name}</h3>
        <p className="small muted">{plural(group.items.length, 'version', 'versioner')} · {used ? `${used} används i scener` : 'Ingen används i en scen'}{group.sameFile ? ' · flera är samma fil' : ''}</p></div>
      {group.unused.length ? <Btn small onClick={onUnused} data-action="remove-unused">Ta bort de oanvända ({group.unused.length})</Btn> : null}
    </div>
    <ul className="room-grid material-grid">{children}</ul>
  </li>;
}

/** `unused` är filtret Används inte: då finns Ta bort allt som inte används, för biblioteksfilerna i listan. `scenes`: scenerna Använd i scen
 * kan sätta materialet i (material-scene-use.mjs sceneUseChoices), null när de inte kunde räknas. */
export function MaterialGallery({ sections, revision, unused = false, scenes = null }: { sections: GallerySection[]; revision: string; unused?: boolean; scenes?: SceneUseChoices | null }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set()), [bulk, setBulk] = useState<Bulk | null>(null);
  const all = sections.flatMap(section => [...section.groups.flatMap(group => group.items), ...section.singles]);
  const onPick = (key: string, on: boolean) => setPicked(current => { const next = new Set(current); if (on) next.add(key); else next.delete(key); return next; });
  const entry = (item: GalleryItem): BulkEntry => ({ key: item.key, name: item.name, target: { ...item.remove!, expectedRevision: revision } });
  const chosen = all.filter(item => picked.has(item.key));
  const removeChosen = () => setBulk({ title: `Ta bort ${plural(chosen.length, 'valt material', 'valda material')}?`, entries: chosen.filter(item => item.remove).map(entry),
    blocked: chosen.filter(item => !item.remove).map(item => ({ name: item.name, reason: item.blocked ?? 'Kan inte tas bort här.' })), remaining: [] });
  const removeUnused = (group: GalleryGroup) => setBulk({ title: `Ta bort de oanvända versionerna av ${group.name}?`, entries: group.unused.map(entry), blocked: [],
    remaining: group.keep.map(item => item.dealer ? `${item.name} (hos ${item.dealer})` : item.name) });
  // Ta bort allt som inte används: biblioteksfilerna, dealernas sparade material och det som är sparat för dealers som inte
  // finns, var och en med sin egen kontroll. Dialogen säger hur många som tas bort och vilka som blir kvar och varför.
  const loose = unused ? unusedEntries(all, revision) : [];
  const removeLoose = () => setBulk({ title: 'Ta bort allt som inte används?', entries: loose, blocked: [], remaining: [] });
  const removeAll = (title: string, entries: BulkEntry[]) => setBulk({ title, entries, blocked: [], remaining: [] });
  const card = (item: GalleryItem) => <Card key={item.key} item={item} revision={revision} picked={picked.has(item.key)} onPick={onPick} scenes={scenes} onRemoveAll={removeAll} />;
  return <>
    {loose.length ? <div className="actions"><Btn small onClick={removeLoose} data-action="remove-all-unused">Ta bort allt som inte används ({loose.length})</Btn></div> : null}
    {sections.map(section => <section key={section.id} className="material-section" aria-labelledby={`material-${section.id}`}>
      <h2 id={`material-${section.id}`}>{section.label}</h2>
      <ul className="room-grid material-grid" aria-label={section.label}>
        {section.groups.map(group => <Group key={group.key} group={group} onUnused={() => removeUnused(group)}>{group.items.map(card)}</Group>)}
        {section.singles.map(card)}
      </ul>
    </section>)}
    {chosen.length ? <div className="material-selection" role="region" aria-label="Valda material">
      <span className="strong">{plural(chosen.length, 'valt', 'valda')}</span>
      <Btn small onClick={removeChosen} data-action="remove-selected">Ta bort valda</Btn>
      <Btn small tone="ghost" onClick={() => setPicked(new Set())}>Avmarkera</Btn>
    </div> : null}
    <MaterialBulkRemove open={Boolean(bulk)} title={bulk?.title ?? ''} entries={bulk?.entries ?? []} blocked={bulk?.blocked ?? []} remaining={bulk?.remaining ?? []}
      onClose={done => { setBulk(null); if (done) setPicked(new Set()); }} />
  </>;
}
