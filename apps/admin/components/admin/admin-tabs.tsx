// Flikar som vanliga länkar: varje flik är en egen sida och prövas av servern.
export function AdminTabs({ label, items }: { label: string; items: { id: string; label: string; href: string; current: boolean }[] }) {
  return <nav className="admin-tabs" aria-label={label}>{items.map(item => <a key={item.id} href={item.href} aria-current={item.current ? 'page' : undefined}>{item.label}</a>)}</nav>;
}
