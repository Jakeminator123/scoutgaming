'use client';

// Bolagets team på portalens delar: tabellen, ⋯-menyn och bekräftelsen som i components/partner/views/team.jsx.
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import type { OperatorDirectoryEntry, OperatorDirectoryMember } from '../../lib/studio-native-runtime.mjs';
import { ActionMenu, Badge, Btn, Card, ConfirmDialog, Note, Row, Rows } from '../portal/ui';
import { createCompanyTeam, defaultInviteRole, memberActions, memberName, memberStatus, roleWord, rolePermissions, type MemberAction } from './company-team-flow.mjs';
import type { StandardOperatorRole } from './company-rules.mjs';
import { useLeaveGuard } from './leave-guard';
import './admin-companies.css';

type Pending = MemberAction & { member: OperatorDirectoryMember };

export function CompanyTeamPanel({ operator, standardRoles }: { operator: OperatorDirectoryEntry; standardRoles: StandardOperatorRole[] }) {
  const [flow] = useState(() => createCompanyTeam({ operator, standardRoles }));
  const { operator: team, busy, error, notice, stale } = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const [contact, setContact] = useState(''), [role, setRole] = useState(''), [pending, setPending] = useState<Pending | null>(null);
  useLeaveGuard(Boolean(contact.trim()) || busy);
  const readOnly = team.status !== 'active', locked = busy || stale || readOnly;
  const inviteRole = team.roles.some(item => item.id === role) ? role : defaultInviteRole(team);
  const roleName = (id: string) => { const found = team.roles.find(item => item.id === id); return found ? roleWord(found) : id; };

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (locked || !inviteRole) return;
    if (await flow.invite(contact, inviteRole)) setContact('');
  }

  return <div className="grid main-aside">
    <div className="stack">
      {readOnly ? <Note tone="warn" role="status">Bolaget är avstängt. Teamet visas i läsläge.</Note> : null}
      {error ? <Note tone="danger" role="alert">{error}{stale ? <> <Btn small onClick={() => window.location.reload()}>Läs in igen</Btn></> : null}</Note> : null}
      {notice ? <Note tone="accent" role="status">{notice}</Note> : null}
      {team.missingRoles.length ? <Note tone="warn">Standardroller saknas: {team.missingRoles.map(id => roleWord({ id, label: id })).join(', ')}. <Btn small disabled={locked} onClick={() => void flow.restoreRoles()}>Skapa saknade roller</Btn></Note> : null}
      <Card title="Medlemmar" aside={`${team.members.length} ${team.members.length === 1 ? 'medlem' : 'medlemmar'}`}>
        {team.members.length ? <div className="scroll-x"><table className="table">
          <thead><tr>{['Medlem', 'Roll', 'Status', 'Åtgärder'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{team.members.map(member => {
            const status = memberStatus(member.status), actions = memberActions(team, member), who = memberName(member);
            return <tr key={member.userId}>
              <td className="name-cell"><b className="ellipsis">{who}</b></td>
              <td>{roleName(member.roleId)}</td>
              <td><Badge tone={status.tone} dot>{status.label}</Badge></td>
              <td className="num">{actions.length ? <ActionMenu name={who} small disabled={locked} actions={actions.map(action => ({ id: action.id, label: action.label, tone: action.tone, onSelect: () => setPending({ ...action, member }) }))} /> : <span className="faint">—</span>}</td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="muted">Teamet är tomt. Bjud in bolagets första administratör.</p>}
        <form className="actions invite-form mt" aria-label="Bjud in" onSubmit={event => void invite(event)}>
          <div className="field"><label htmlFor="team-contact">E-post eller användarnamn</label>
            <input id="team-contact" className="input" autoComplete="off" spellCheck={false} maxLength={254} value={contact} disabled={locked} onChange={event => setContact(event.target.value)} /></div>
          <div className="field"><label htmlFor="team-role">Roll</label>
            <select id="team-role" className="input" value={inviteRole} disabled={locked || !team.roles.length} onChange={event => setRole(event.target.value)}>{team.roles.map(item => <option key={item.id} value={item.id}>{roleWord(item)}</option>)}</select></div>
          <Btn type="submit" tone="primary" disabled={locked || !inviteRole || !contact.trim()}>{busy ? 'Sparar…' : 'Bjud in'}</Btn>
        </form>
        <p className="small muted mt">En ny e-postadress får ett aktiveringsmejl. Ett befintligt partnerkonto kopplas utan mejl.</p>
      </Card>
    </div>
    <Card title="Rollerna"><Rows>{team.roles.map(item => <Row key={item.id} title={roleWord(item)} text={rolePermissions(item)} />)}</Rows></Card>
    <ConfirmDialog open={Boolean(pending)} title={pending?.title ?? ''} consequences={pending?.consequences ?? []} confirmLabel={pending?.confirmLabel} danger={pending?.tone === 'danger'}
      onCancel={() => setPending(null)} onConfirm={() => { const chosen = pending; setPending(null); if (chosen) void flow.change(chosen.member, chosen.next, chosen.notice); }} />
  </div>;
}
