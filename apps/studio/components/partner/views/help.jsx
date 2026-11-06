// Hjälp och kontakt: menyn (samma källa som skalet), vad rollen får göra, orden, och Begär material (öppnas som
// e-post till Scoutgaming; inget skickas härifrån och inget hamnar i tilldelningen).
import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { Btn, Card, KV, Note, Page } from '../../portal/ui.tsx';
import { partnerPermissionWord } from '../../../lib/partner-words.mjs';
import { partnerNavigation } from '../partner-copy.mjs';

// Typerna; "Önska bakgrund" har ett eget beskrivningsfält. Begäran är bara en förfrågan.
const KINDS = [
  { id: 'background-wish', sv: 'Önska bakgrund', en: 'Wish for a background', field: ['Beskriv bakgrunden', 'Describe the background'], placeholder: ['T.ex. mörk lounge med guldtoner.', 'E.g. a dark lounge with gold tones.'],
    note: ['Scoutgaming tar fram förslag och lägger det godkända bland det ni får använda.', 'Scoutgaming makes proposals and adds the approved one to what you may use.'] },
  { id: 'background', sv: 'En ny bakgrund', en: 'A new background' }, { id: 'table', sv: 'Ny bordsgrafik', en: 'New table graphics' },
  { id: 'dealer', sv: 'En annan dealer', en: 'Another dealer' }, { id: 'room', sv: 'Ett spelbord till', en: 'Another table' },
  { id: 'limit', sv: 'Byta insatsprofil', en: 'Change limit preset' }, { id: 'pause', sv: 'Pausa eller öppna ett spelbord', en: 'Pause or open a table' },
  { id: 'key', sv: 'Ny eller roterad nyckel', en: 'New or rotated key' }, { id: 'other', sv: 'Annat', en: 'Other' },
];

// The request kinds another view may choose with `?begar=<id>` (Begär annan dealer, Begär ett spelbord till).
export const PARTNER_REQUEST_KINDS = Object.freeze(KINDS.map(item => item.id));

export function materialRequestMailto({ operator, kind, description, user, field }, language = 'sv') {
  const en = language === 'en';
  const subject = en ? `Material request from ${operator.name}: ${kind}` : `Begäran om material från ${operator.name}: ${kind}`;
  const body = [en ? `Company: ${operator.name} (${operator.slug})` : `Bolag: ${operator.name} (${operator.slug})`, en ? `Requested by: ${user}` : `Begärs av: ${user}`,
    en ? `Request: ${kind}` : `Önskemål: ${kind}`, '', ...(field ? [field + ':'] : []), description || (en ? '(describe what you need)' : '(beskriv vad ni behöver)')].join('\n');
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// `initialKind` chooses the request when another view links here (`?begar=dealer`, Begär annan dealer).
export function PartnerHelp({ snapshot, copy, language = 'sv', user, initialKind = null }) {
  const en = language === 'en', t = (sv, english) => en ? english : sv, lang = en ? 1 : 0;
  const [kindId, setKindId] = useState(() => PARTNER_REQUEST_KINDS.includes(initialKind) ? initialKind : KINDS[0].id);
  // A later link with another request chooses it without clearing what was written.
  useEffect(() => { if (PARTNER_REQUEST_KINDS.includes(initialKind)) setKindId(initialKind); }, [initialKind]);
  const [description, setDescription] = useState('');
  const kind = KINDS.find(item => item.id === kindId) ?? KINDS[0], kindLabel = en ? kind.en : kind.sv;
  const may = (snapshot.permissions ?? []).map(permission => partnerPermissionWord(permission, language));
  const role = snapshot.role?.label ?? copy.member, menu = partnerNavigation(language, snapshot.permissions);
  return <Page title={copy.help} intro={t('Vad ni får göra, orden vi använder och hur ni begär material.', 'What you may do, the words we use and how to request material.')}>
    <div className="grid main-aside">
      <Card title={t('Begär material', 'Request material')} icon={<Mail size={15} />}>
        <div className="field"><label htmlFor="help-kind">{t('Vad behöver ni?', 'What do you need?')}</label>
          <select id="help-kind" className="input" value={kindId} onChange={event => setKindId(event.target.value)}>{KINDS.map(item => <option key={item.id} value={item.id}>{en ? item.en : item.sv}</option>)}</select></div>
        <div className="field mt"><label htmlFor="help-description">{kind.field ? kind.field[lang] : t('Beskrivning', 'Description')}</label>
          <textarea id="help-description" className="input" rows={4} value={description} onChange={event => setDescription(event.target.value)} placeholder={kind.placeholder ? kind.placeholder[lang] : t('T.ex. en ljusare bakgrund till Privé-spelbordet, med vår logga.', 'E.g. a lighter background for the Privé table, with our logo.')} /></div>
        {kind.note ? <p className="small muted mt">{kind.note[lang]}</p> : null}
        <div className="actions mt"><Btn tone="primary" href={materialRequestMailto({ operator: snapshot.operator, kind: kindLabel, description, user, field: kind.field?.[lang] }, language)}><Mail size={14} aria-hidden="true" />{t('Öppna som e-post till Scoutgaming', 'Open as an email to Scoutgaming')}</Btn></div>
        <Note tone="accent">{t('Begäran öppnas som ett e-postutkast i ert e-postprogram; fyll i Scoutgamings adress och skicka. Inget ändras i era spelbord förrän Scoutgaming publicerat.', 'The request opens as an email draft in your mail program; add the Scoutgaming address and send. Nothing changes on your tables until Scoutgaming has published.')}</Note>
      </Card>
      <div className="stack">
        <Card title={t('Menyn', 'The menu')}>
          <KV items={menu.map(item => [item.label, item.description])} />
        </Card>
        <Card title={t(`Rollen ${role} får`, `The role ${role} may`)}>
          {may.length ? <ul className="small list">{may.map(item => <li key={item}>{item}</li>)}</ul> : <p className="muted">—</p>}
          <KV items={[[t('Dealer, bakgrund, bordsgrafik', 'Dealer, background, table graphics'), t('väljs bland det ni får använda', 'chosen among what you may use')],
            [t('Språk och insatsprofil', 'Language and limit preset'), t('bestäms av Scoutgaming', 'set by Scoutgaming')],
            [t('Öppet eller pausat', 'Open or paused'), t('begärs från Scoutgaming', 'requested from Scoutgaming')],
            [t('Team', 'Team'), t('administratören bjuder in redaktörer och läsare', 'the administrator invites editors and readers')]]} />
        </Card>
        <Card title={t('Orden', 'The words')}>
          <KV items={[[t('Spelbord', 'Table'), t('er ingång till ett spel, öppet eller pausat', 'your entry to a game, open or paused')], [t('Dealers och scener', 'Dealers and scenes'), t('det Scoutgaming gett er och ni får använda', 'what Scoutgaming has given you and you may use')],
            [t('Utkast och publicerad', 'Draft and published'), t('spelare ser bara det publicerade; varje publicering har ett nummer', 'players only see what is published; each publication has a number')],
            [t('Bestäms av Scoutgaming', 'Set by Scoutgaming'), t('ett val ni inte gör själva', 'a choice you do not make yourselves')]]} />
        </Card>
      </div>
    </div>
  </Page>;
}
