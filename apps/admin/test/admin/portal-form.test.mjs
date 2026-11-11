import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// Portalens dialoger (components/portal/form.tsx): samma beteende som gamla Admins kit (kit/dialog.tsx), med portalens klasser.
const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
const form = jsxRequire(new URL('../../components/portal/form.tsx', import.meta.url))('./form.tsx');
const { ConfirmDialog, Dialog, Button, buttonClass, chipClass } = form;
const html = props => renderToStaticMarkup(React.createElement(ConfirmDialog, { open: true, title: 'Radera Vila 1?', onConfirm() {}, onCancel() {}, ...props }));

test('en öppen bekräftelse namnger titel och innehåll för hjälpmedel och börjar på det säkra valet', () => {
  const out = html({ description: 'Klippet flyttas till arkivet.', consequences: ['Används: Grundloop'], confirmLabel: 'Radera' });
  const [, id] = out.match(/aria-labelledby="([^"]+)-title"/);
  assert.match(out, new RegExp(`<h2 id="${id}-title"`)); assert.match(out, new RegExp(`aria-describedby="${id}-body"`)); assert.match(out, new RegExp(`<div id="${id}-body"`));
  assert.match(out, /Används: Grundloop/);
  assert.ok(out.indexOf('>Avbryt<') < out.indexOf('>Radera<'), 'avbryt står före den destruktiva knappen');
  assert.match(out, /<button[^>]*class="btn danger-solid"[^>]*>Radera</, 'destruktiv som standard');
  assert.match(out, /data-dialog-cancel=""[^>]*>Avbryt</, 'avbryt får första fokus');
  assert.doesNotMatch(out.match(/<dialog[^>]*>/)[0].replace(/\sclass="[^"]*"/, ''), /\sopen/, 'modalen öppnas med showModal, inte attributet open');
});

test('en stängd dialog ritar inget innehåll och en dialog utan bekräftelseknapp informerar bara', () => {
  assert.match(html({ open: false, confirmLabel: 'Radera' }), /^<dialog [^>]*><\/dialog>$/);
  const informing = html({ error: 'Ett publicerat bolagspaket behöver klippet.', cancelLabel: 'Behåll i arkivet' });
  assert.match(informing, /role="alert"[^>]*>Ett publicerat bolagspaket/); assert.match(informing, />Behåll i arkivet</);
  assert.equal((informing.match(/<button/g) ?? []).length, 1);
});

test('kontrollen ersätter konsekvenserna och låser bekräftelsen; pågående åtgärd byter namn och låser avbryt', () => {
  const checking = html({ checking: true, checkingLabel: 'Kontrollerar…', consequences: ['Dold rad'], confirmLabel: 'Radera' });
  assert.match(checking, /role="status"[^>]*>.*Kontrollerar…/); assert.doesNotMatch(checking, /Dold rad/); assert.match(checking, /aria-busy="true"/);
  assert.match(checking, /<button[^>]*disabled=""[^>]*>Radera</);
  const busy = html({ busy: true, busyLabel: 'Raderar…', confirmLabel: 'Radera' });
  assert.match(busy, /<button[^>]*disabled=""[^>]*>Avbryt</); assert.match(busy, />Raderar…</); assert.doesNotMatch(busy, />Radera</);
  const plain = html({ confirmLabel: 'Ersätt', confirmDisabled: true, danger: false });
  assert.match(plain, /<button[^>]*class="btn primary"[^>]*disabled=""[^>]*>Ersätt</);
});

test('dialogen har titel, beskrivning, fot och en stängknapp sist som låses medan något pågår', () => {
  const out = renderToStaticMarkup(React.createElement(Dialog, { open: true, title: 'Ersätt Hall', description: 'Originalet finns kvar.', size: 'lg', busy: true, onClose() {},
    footer: React.createElement(Button, { variant: 'primary' }, 'Visa vad som ändras') }, 'Innehåll'));
  assert.match(out, /<dialog[^>]*class="fm-dialog lg"/);
  assert.match(out, /aria-labelledby="(dialog-\d+)-title"[^>]*aria-describedby="\1-body"/);
  assert.ok(out.indexOf('Visa vad som ändras') < out.indexOf('aria-label="Stäng"'), 'stängknappen står sist i tabbordningen');
  assert.match(out, /<button[^>]*aria-label="Stäng"[^>]*disabled=""/);
  assert.match(renderToStaticMarkup(React.createElement(Dialog, { open: false, title: 'X', onClose() {} })), /^<dialog [^>]*><\/dialog>$/);
});

test('knapparnas och filtervalens klasser följer kitets varianter', () => {
  assert.equal(buttonClass(), 'btn');
  assert.equal(buttonClass({ variant: 'ghost', size: 'sm' }), 'btn ghost small');
  assert.equal(buttonClass({ variant: 'destructive' }), 'btn danger-solid');
  assert.equal(buttonClass({ variant: 'ghost', size: 'icon-sm' }), 'btn ghost icon small');
  assert.equal(chipClass({ selected: true }), 'fm-choice selected'); assert.equal(chipClass(), 'fm-choice');
  assert.match(renderToStaticMarkup(React.createElement(Button, { size: 'sm', 'data-action': 'delete' }, 'Ta bort')), /^<button type="button" class="btn small" data-action="delete">Ta bort<\/button>$/);
});
