'use client';

import { type PointerEvent, type ReactNode, useRef } from 'react';
import { DRAGET, stoppet } from './dragning.ts';

/**
 * En lugn rad med stora bilder som rullar i sidled, ut till skärmens kant. Den går att svepa, att dra med musen och att tabba igenom:
 * webbläsaren rullar själv fram det som får fokus. Barnen är radens <li>.
 */
export function Dragrad({ namn, children }: { namn: string; children: ReactNode }) {
  const rad = useRef<HTMLUListElement>(null);
  const tag = useRef<{ x: number; fran: number; drar: boolean } | null>(null);

  const ta = (h: PointerEvent): void => {
    tag.current = h.pointerType === 'mouse' && h.button === 0 ? { x: h.clientX, fran: rad.current!.scrollLeft, drar: false } : null;
  };
  const flytta = (h: PointerEvent): void => {
    const [har, del] = [tag.current, rad.current!];
    if (!har || h.buttons === 0) return;
    const flyttat = har.x - h.clientX;
    if (!har.drar && Math.abs(flyttat) < DRAGET) return;
    if (!har.drar) {
      har.drar = true;
      del.setPointerCapture(h.pointerId);
      // Annars hoppar raden till närmaste bild medan man drar.
      del.style.scrollSnapType = 'none';
    }
    del.scrollLeft = har.fran + flyttat;
  };
  const slapp = (): void => {
    const [har, del] = [tag.current, rad.current!];
    if (!har?.drar) return;
    const forsta = (del.firstElementChild as HTMLElement | null)?.offsetLeft ?? 0;
    const lagen = Array.from(del.children, (ett) => (ett as HTMLElement).offsetLeft - forsta);
    const langst = del.scrollWidth - del.clientWidth;
    const lugnt = matchMedia('(prefers-reduced-motion: reduce)').matches;
    del.addEventListener('scrollend', () => del.style.removeProperty('scroll-snap-type'), { once: true });
    del.scrollTo({ left: Math.min(langst, stoppet(lagen, del.scrollLeft, del.scrollLeft - har.fran)), behavior: lugnt ? 'auto' : 'smooth' });
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Draget är en genväg för musen: allt i raden nås med tabb och svep
    <ul
      ref={rad}
      aria-label={namn}
      onPointerDown={ta}
      onPointerMove={flytta}
      onPointerUp={slapp}
      onPointerCancel={slapp}
      // Ett drag är inget tryck på bilden man råkade börja på.
      onClickCapture={(h) => {
        if (tag.current?.drar) h.preventDefault();
        tag.current = null;
      }}
      onDragStart={(h) => h.preventDefault()}
      className="flex snap-x snap-mandatory scroll-px-kant gap-5 overflow-x-auto overscroll-x-contain px-kant pb-2 [scrollbar-width:none] sm:gap-7"
    >
      {children}
    </ul>
  );
}
