'use client';

// Dealers och scener: formuläret. Logiken ligger i company-selection.mjs.
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { Btn, Card, Empty, Note } from '../portal/ui';
import { allowChoices, createCompanySelection, listChoices, selectionStatus } from './company-selection.mjs';
import type { SceneChoice, SelectionStart } from './company-pages.mjs';
import { useLeaveGuard } from './leave-guard';
import './admin-companies.css';

const SCENES_HREF = '/admin/ny/scenes';

function Choice({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return <label className="choice"><input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} /><span className="choice-text">{children}</span></label>;
}

export function CompanySelectionForm({ operatorId, scenes, start }: { operatorId: string; scenes: SceneChoice[]; start: SelectionStart }) {
  const [flow] = useState(() => createCompanySelection({ operatorId, start }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const sceneIds = scenes.map(scene => scene.id);
  const status = selectionStatus(state, sceneIds);
  useLeaveGuard(status.dirty || state.saving);
  const locked = state.saving || state.reading || state.editor.needsRefresh;
  const { chosen } = state.editor;
  const dealers = [...new Set(scenes.filter(scene => chosen.includes(scene.id)).flatMap(scene => scene.dealers))];
  const footer = state.saving ? 'Sparar…' : status.problem ? status.problem : status.dirty ? 'Ändringarna är inte sparade.' : state.notice;
  const submit = (event: FormEvent) => { event.preventDefault(); void flow.save(sceneIds); };
  return <form className="stack" aria-label="Dealers och scener" aria-busy={state.saving} onSubmit={submit}>
    <Card title="Scener" aside={`${chosen.length} av ${scenes.length} valda`}>
      {scenes.length ? <fieldset className="choice-grid" aria-label="Scener som bolaget får använda" disabled={locked}>
        {scenes.map(scene => <Choice key={scene.id} checked={chosen.includes(scene.id)} onChange={on => flow.toggleScene(scene.id, on)}>
          <b>{scene.name}</b>
          <span className="small muted">{scene.dealers.join(', ') || 'Inga dealers'}</span>
          {scene.tables.length ? <span className="small muted">Används av {scene.tables.join(', ')}</span> : null}
        </Choice>)}
        {status.retired.map(id => <Choice key={id} checked onChange={on => flow.toggleScene(id, on)}><b>En borttagen scen</b><span className="small muted">Avmarkera den när berörda spelbord är borttagna.</span></Choice>)}
      </fieldset> : <Empty title="Inga scener än" text="Skapa en scen, så går den att ge bolaget." action={<Btn href={SCENES_HREF}>Till Scener</Btn>} />}
      {scenes.length ? <p className="small muted mt">{dealers.length ? `Dealers som följer med: ${dealers.join(', ')}.` : 'Ingen dealer följer med ännu.'}</p> : null}
    </Card>
    {state.view && state.editor.revision !== null ? <Card title="Bolaget får ändra själv">
      <fieldset className="choice-grid" aria-label="Bolaget får ändra själv" disabled={locked}>
        {allowChoices(state).map(choice => <Choice key={choice.key} checked={choice.on} disabled={choice.disabled} onChange={on => flow.toggleAllow(choice.key, on)}>
          <b>{choice.label}</b><span className="small muted">{choice.hint}</span>
        </Choice>)}
      </fieldset>
      {listChoices({ ...state, view: state.view }).map(group => <div className="mt" key={group.list}>
        <h3 className="small">{group.title}</h3>
        <fieldset className="choice-grid mt" aria-label={group.title} disabled={locked}>
          {group.options.map(option => <Choice key={option.id} checked={option.on} onChange={on => flow.toggleList(group.list, option.id, on)}><b>{option.label}</b></Choice>)}
        </fieldset>
      </div>)}
    </Card> : <Note>När bolaget har sina första scener går det att välja vad bolaget får ändra själv.</Note>}
    {state.error ? <Note tone="danger" role="alert">{state.error}{state.editor.needsRefresh ? <> <Btn small onClick={() => void flow.reload()}>Läs in igen</Btn></> : null}</Note> : null}
    <div className="form-foot">
      <span className="small muted" role="status">{footer}</span>
      <div className="actions">
        {status.dirty ? <Btn tone="ghost" disabled={state.saving} onClick={() => flow.undo()}>Ångra</Btn> : null}
        <Btn type="submit" tone="primary" disabled={!status.canSave}>{state.saving ? 'Sparar…' : 'Spara'}</Btn>
      </div>
    </div>
  </form>;
}
