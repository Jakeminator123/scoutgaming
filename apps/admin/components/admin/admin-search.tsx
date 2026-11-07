'use client';

// Sökrutan. Admins CSP stoppar vanliga formulär (form-action 'none'), så sökningen är en vanlig sidladdning och
// servern filtrerar. Listan når aldrig klientens JavaScript.
import type { FormEvent } from 'react';
import { searchHref } from './admin-accounts.mjs';

export function AdminSearch({ base, value, label, placeholder }: { base: string; value: string; label: string; placeholder?: string }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    window.location.assign(searchHref(base, new FormData(event.currentTarget).get('q')));
  }
  return <form className="admin-search" role="search" onSubmit={submit}>
    <input className="input" type="search" name="q" defaultValue={value} maxLength={80} aria-label={label} placeholder={placeholder} autoComplete="off" />
    <button type="submit" className="btn">Sök</button>
  </form>;
}
