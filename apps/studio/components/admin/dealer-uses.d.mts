type Part = { bound: number; total: number };
export function dealerReadiness(coverage: { deal: Part; idle: Part; speech: Part } | null): { label: string; done: boolean }[];
export function dealerTables(catalog: { rooms: { id: string; name: string; operatorId: string; state: string; dealers: { id: string }[] }[]; operators: { id: string; name: string }[] }, dealerId: string):
  { id: string; name: string; open: boolean; company: string; href: string }[];
export function dealerScenes(project: { lanes?: { id: string; label: string; layers: { dealer: { allowed: string[] } } }[] }, dealerId: string): { id: string; name: string; href: string }[];
