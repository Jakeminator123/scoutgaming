import {PlayerProfileForm} from './player-profile-form';

type PlayerField = {label: string, value: string};
type PlayerPill = {label: string, status: string};
type PlayerLink = {href: string, label: string};

export type PlayerAreaModel = {
  surface: 'profil' | 'historik';
  eyebrow: string;
  title: string;
  intro: string;
  notice: string | null;
  fields: PlayerField[];
  pills: PlayerPill[];
  links: PlayerLink[];
  sentence: string | null;
  primary: {href: string, label: string} | null;
  empty: string | null;
  historyLines: string[];
  clientLabel: string | null;
  profileForm: {displayName: string, locale: 'sv' | 'en'} | null;
  profileNote: string | null;
  operator: {slug: string, name: string} | null;
};

function PrimaryAction({primary}: {primary: PlayerAreaModel['primary']}) {
  if (!primary) return null;
  return <a href={primary.href} className="mt-7 inline-block rounded-lg border border-border bg-secondary px-6 py-3 font-semibold text-secondary-foreground">{primary.label}</a>;
}

export function PlayerAreaDocument({model}: {model: PlayerAreaModel}) {
  return <main className="min-h-screen bg-background px-6 py-14 text-foreground">
    <div className="mx-auto max-w-3xl">
      <a href="/" className="text-sm text-muted-foreground">← Scoutgaming</a>
      <p className="mt-12 text-sm uppercase tracking-widest text-lime">{model.eyebrow}</p>
      <h1 className="mt-3 text-4xl font-semibold">{model.title}</h1>
      <p className="mt-4 text-muted-foreground">{model.intro}</p>
      {model.notice ? <p role="status" className="mt-6 inline-block rounded-full border border-border px-3 py-1 text-sm text-foreground">{model.notice}</p> : null}
      {model.profileNote ? <p role="status" className="mt-6 text-muted-foreground">{model.profileNote}</p> : null}
      {model.profileForm ? <PlayerProfileForm displayName={model.profileForm.displayName} locale={model.profileForm.locale} /> : null}
      {model.fields.length ? <dl className="mt-6 space-y-2">{model.fields.map(field => <div key={field.label} className="flex flex-wrap gap-2 text-foreground"><dt className="text-muted-foreground">{field.label}</dt><dd data-field={field.label}>{field.value}</dd></div>)}</dl> : null}
      {model.sentence ? <p className="mt-6 text-muted-foreground">{model.sentence}</p> : null}
      {model.empty ? <p role="status" className="mt-6 text-muted-foreground">{model.empty}</p> : null}
      {model.historyLines.length ? <ul className="mt-6 space-y-2 text-foreground">{model.historyLines.map(line => <li key={line}>{line}</li>)}</ul> : null}
      {model.links.length ? <nav className="mt-6 flex flex-wrap gap-4" aria-label="Spelarkonto">{model.links.map(link => <a key={link.href} href={link.href} className="text-lime underline decoration-lime/70 underline-offset-4">{link.label}</a>)}</nav> : null}
      <PrimaryAction primary={model.primary} />
      {model.pills.length ? <p className="mt-6 flex flex-wrap gap-2">{model.pills.map(pill => <span key={pill.label} className="rounded-full border border-border px-3 py-1 text-sm text-muted-foreground">{pill.label} · {pill.status}</span>)}</p> : null}
    </div>
  </main>;
}
