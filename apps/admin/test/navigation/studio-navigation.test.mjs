import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { studioNavigationContextFromQuery } from '../../lib/studio-navigation.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// The partner directory shares the portal's shell and primitives (components/portal), compiled like the portal's views.
function loadPartnerDirectory() {
  const source = new URL('../../components/partner/partner-workspace.tsx', import.meta.url), load = jsxRequire(source);
  return jsxRequire(source, { './partner-session-actions': load('./partner-session-actions.tsx') })('./partner-workspace.tsx');
}

test('level-two entrance lists real supplied partners and preserves the administrator login', () => {
  const { PartnerWorkspace } = loadPartnerDirectory();
  const operators = [{ slug: 'johnsspelbolag', name: 'Johnsspelbolag' }, { slug: 'sg-test', name: 'SG test game provider' }];
  const html = renderToStaticMarkup(React.createElement(PartnerWorkspace, { user: 'jakob', operators, accessClass: 'internal-admin' }));
  const links = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(match => match[1]);
  for(const operator of operators)assert.ok(links.some(href=>href.endsWith('/'+operator.slug)));
  assert.match(html, /Johnsspelbolag/);
  assert.doesNotMatch(html, /Demo North|Demo South|demo-north|demo-south|partner\/login|Kundinloggning.*återstår/);

});

test('level-two member entrance is scoped and empty access never selects a fixture', () => {
  const { PartnerWorkspace } = loadPartnerDirectory();
  const render = operators => renderToStaticMarkup(React.createElement(PartnerWorkspace, { user: 'john', operators, accessClass: 'partner' }));
  const member = render([{ slug: 'johnsspelbolag', name: 'Johnsspelbolag' }]);
  assert.match(member, /href="\/partner\/johnsspelbolag"/);
  assert.doesNotMatch(member, /href="\/(?:admin|lobby|control|play)"|sg-test|Demo North|Demo South|Intern administratör/);
  for (const operators of [[], [{ slug: 'login', name: 'Invalid destination' }], [{ slug: '../sg-test', name: 'Invalid destination' }]]) {
    const empty = render(operators);
    assert.match(empty, /Inga tillgängliga bolag/);
    assert.doesNotMatch(empty, /href="\/partner\/[^\"]+"|Invalid destination/);
  }
});

test('unavailable search params leave Studio navigation unselected', () => {
  assert.deepEqual(studioNavigationContextFromQuery(null), {});
  assert.deepEqual(studioNavigationContextFromQuery(undefined), {});
  assert.deepEqual(studioNavigationContextFromQuery(new URLSearchParams()), {});
  assert.deepEqual(studioNavigationContextFromQuery(new URLSearchParams('dealer=vera&event=speak.goodluck&lane=explicit-layout&token=private')), { dealerId: 'vera', eventId: 'speak.goodluck', laneId: 'explicit-layout' });
});
