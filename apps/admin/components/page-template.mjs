import React from 'react';

/**
 * @param {{
 *   eyebrow: import('react').ReactNode,
 *   title: import('react').ReactNode,
 *   intro?: import('react').ReactNode,
 *   primary?: import('react').ReactNode,
 *   status?: import('react').ReactNode,
 *   tabs?: import('react').ReactNode,
 *   children?: import('react').ReactNode,
 * }} props
 */
export function PageTemplate({ eyebrow, title, intro, primary, status, tabs, children }) {
  const actions = primary || status
    ? React.createElement('div', { className: 'sg-page-actions' }, status ?? null, primary ?? null)
    : null;
  return React.createElement('section', { className: 'sg-page' },
    React.createElement('header', { className: 'sg-page-head' },
      React.createElement('div', { className: 'sg-page-copy' },
        // A section inside a page with its own heading passes neither.
        eyebrow == null ? null : React.createElement('p', { className: 'sg-eyebrow' }, eyebrow),
        title == null ? null : React.createElement('h1', null, title),
        intro ? React.createElement('p', { className: 'sg-intro' }, intro) : null,
      ),
      actions,
    ),
    tabs ? React.createElement('div', { className: 'sg-tabs' }, tabs) : null,
    children ?? null,
  );
}
