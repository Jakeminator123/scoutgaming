'use client';
// Draghandtag i scenen för det valda lagret. Ändringarna går till utkastet i studion och sparas
// först med Spara (PUT /api/coordinates/<typ>/<id>).
import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { ChairDoc, DealerDoc, Layout, TableDoc } from '../lib/coordinates/types.mjs';
import type { SceneGeometry } from './StudioScene';
import { clampUnit, planeToScene, round, sceneToPlane, sceneToTablePoint } from './geometry.mjs';

export type Selection = 'background' | 'table' | 'chair' | 'dealer';
export type SceneEdits = { onTable?: (doc: TableDoc) => void; onChair?: (doc: ChairDoc) => void; onDealer?: (doc: DealerDoc) => void; onSeat?: (index: number) => void };
type Drag = { pointer: number; startX: number; startY: number; apply: (x: number, y: number, dx: number, dy: number) => void };

function svgPoint(event: ReactPointerEvent<SVGElement>) {
  const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as unknown as SVGSVGElement);
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: p.x, y: p.y };
}

export function EditHandles({ selection, geometry, table, chair, dealer, layout, edits }: { selection: Selection; geometry: SceneGeometry; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null; layout: Layout; edits: SceneEdits }) {
  const drag = useRef<Drag | null>(null);
  const [W, H] = geometry.dims;
  const begin = (apply: Drag['apply']) => (event: ReactPointerEvent<SVGElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = svgPoint(event);
    drag.current = { pointer: event.pointerId, startX: p.x, startY: p.y, apply };
  };
  const move = (event: ReactPointerEvent<SVGElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const p = svgPoint(event);
    d.apply(p.x, p.y, p.x - d.startX, p.y - d.startY);
  };
  const end = () => { drag.current = null; };
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  if (selection === 'table' && table && geometry.table && edits.onTable) {
    const t = geometry.table, layoutDoc = table.layouts[layout];
    const setLayout = (patch: Partial<typeof layoutDoc>) => edits.onTable!({ ...table, layouts: { ...table.layouts, [layout]: { ...layoutDoc, ...patch } } });
    const start = layoutDoc.placement;
    const anchors = layoutDoc.anchors;
    const toPoint = (x: number, y: number) => { const q = sceneToTablePoint(t.rect, x, y); return { x: round(clampUnit(q.x), 5), y: round(clampUnit(q.y), 5) }; };
    const setSeat = (index: number, key: 'card' | 'bet') => (event: ReactPointerEvent<SVGElement>) => { edits.onSeat?.(index); grab(index, key)(event); };
    const grab = (index: number, key: 'card' | 'bet') => begin((x, y) => setLayout({ anchors: { ...anchors, seats: anchors.seats.map((seat, i) => i === index ? { ...seat, [key]: toPoint(x, y) } : seat) } }));
    return <g className="vs-handles" data-handles="table">
      <rect x={t.rect[0]} y={t.rect[1]} width={t.rect[2]} height={t.rect[3]} className="vs-handle-body" {...handlers}
        onPointerDown={begin((_x, _y, dx, dy) => setLayout({ placement: { ...start, x: round(start.x + dx / W, 5), y: round(start.y + dy / H, 5) } }))}><title>Flytta bordet</title></rect>
      <circle cx={t.dealer.x} cy={t.dealer.y} r={14} className="vs-handle vs-handle-dealer" {...handlers} onPointerDown={begin((x, y) => setLayout({ anchors: { ...anchors, dealer: toPoint(x, y) } }))}><title>Dealerns kort</title></circle>
      {t.seats.map((seat, index) => <g key={index}>
        <circle cx={seat.card.x} cy={seat.card.y} r={13} className="vs-handle vs-handle-card" {...handlers} onPointerDown={setSeat(index, 'card')}><title>{`Plats ${index + 1}: kort`}</title></circle>
        <circle cx={seat.bet.x} cy={seat.bet.y} r={11} className="vs-handle vs-handle-bet" {...handlers} onPointerDown={setSeat(index, 'bet')}><title>{`Plats ${index + 1}: insats`}</title></circle>
      </g>)}
    </g>;
  }
  if (selection === 'chair' && chair && geometry.chair && edits.onChair) {
    const start = chair.layouts[layout], r = geometry.chair;
    return <g className="vs-handles" data-handles="chair">
      <rect x={r[0]} y={r[1]} width={r[2]} height={r[3]} className="vs-handle-body" {...handlers}
        onPointerDown={begin((_x, _y, dx, dy) => edits.onChair!({ ...chair, layouts: { ...chair.layouts, [layout]: { ...start, x: round(start.x + dx / W, 5), y: round(start.y + dy / H, 5) } } }))} />
    </g>;
  }
  if (selection === 'dealer' && dealer && geometry.dealer && edits.onDealer) {
    const p = geometry.dealer, positions = dealer.positions ?? {};
    return <g className="vs-handles" data-handles="dealer">
      {Object.entries(positions).map(([name, pos]) => { const q = planeToScene(p, pos.cx, pos.cy); return <circle key={name} cx={q.x} cy={q.y} r={12} className="vs-handle vs-handle-position" {...handlers}
        onPointerDown={begin((x, y) => { const c = sceneToPlane(p, x, y); edits.onDealer!({ ...dealer, positions: { ...positions, [name]: { ...pos, cx: Math.round(c.cx), cy: Math.round(c.cy) } } }); })}><title>{`Position ${name}`}</title></circle>; })}
    </g>;
  }
  return null;
}
