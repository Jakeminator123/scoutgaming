'use client';

// Portalens dialoger och formulärdelar, flyttade från gamla Admins kit (components/admin/kit/dialog.tsx, form.tsx,
// kit.tsx) med samma namn och props, så att en flytt är mekanisk. Beteendet är kitets: den inbyggda <dialog>
// (showModal lägger den överst, gör sidan bakom inert och ger Esc som cancel), samma första fokus och samma låsning
// medan något sparas. Bara utseendet är portalens: form.css med --sg-* ur packages/ui/tokens.css, under .partner-portal.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { clsx } from 'clsx';
import { Check, X } from 'lucide-react';
import './form.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'ink' | 'danger' | 'destructive' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';
const VARIANT: Record<ButtonVariant, string> = { primary: 'primary', secondary: '', ghost: 'ghost', ink: 'ink', danger: 'danger', destructive: 'danger-solid', link: 'fm-link' };
const SIZE: Record<ButtonSize, string> = { sm: 'small', md: '', lg: 'fm-large', icon: 'icon', 'icon-sm': 'icon small' };
/** Portalens knappklasser för en variant och storlek (också för en etikett eller länk som ser ut som en knapp). */
export function buttonClass({ variant = 'secondary', size = 'md' }: { variant?: ButtonVariant | null; size?: ButtonSize | null } = {}) {
  return clsx('btn', VARIANT[variant ?? 'secondary'], SIZE[size ?? 'md']);
}
/** En knapp med kitets props (variant, size) och allt en <button> tar. */
export function Button({ className, variant, size, type = 'button', ...props }: ComponentProps<'button'> & { variant?: ButtonVariant | null; size?: ButtonSize | null }) {
  return <button type={type} className={clsx(buttonClass({ variant, size }), className)} {...props} />;
}
/** Ett filterval som knapp: `selected` är det aktiva valet (aria-pressed sätts av anroparen). */
export function chipClass({ selected = false }: { selected?: boolean } = {}) {
  return clsx('fm-choice', selected && 'selected');
}

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={clsx('fm-label', className)} {...props} />;
}
/** Radix-kryssrutan, som i kitet. */
export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return <CheckboxPrimitive.Root className={clsx('fm-checkbox', className)} {...props}>
    <CheckboxPrimitive.Indicator className="fm-checkbox-mark"><Check size={14} strokeWidth={3} aria-hidden="true" /></CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>;
}

let sequence = 0;
type Base = { open: boolean; children?: ReactNode; onClose: () => void; busy?: boolean; className?: string; labelledBy?: string; describedBy?: string; ariaBusy?: boolean; danger?: boolean; initialFocus?: 'first' | 'cancel' };
function useNativeDialog({ open, busy = false, onClose }: { open: boolean; busy?: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const latest = useRef({ open, busy, onClose });
  latest.current = { open, busy, onClose };
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node || typeof node.showModal !== 'function') return undefined;
    const previous = typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null;
    if (!node.open) node.showModal();
    return () => {
      if (node.open) node.close();
      if (previous && typeof previous.focus === 'function' && previous.isConnected) previous.focus();
    };
  }, [open]);
  const dismiss = () => { if (!latest.current.busy) latest.current.onClose(); };
  return { dialog, dismiss, handlers: {
    onCancel: (event: { preventDefault: () => void }) => { event.preventDefault(); dismiss(); },
    onClose: () => { if (latest.current.open) latest.current.onClose(); },
  } };
}

function DialogShell({ open, children, onClose, busy, className, labelledBy, describedBy, ariaBusy, danger, initialFocus = 'first' }: Base) {
  const { dialog, dismiss, handlers } = useNativeDialog({ open, busy, onClose });
  useEffect(() => {
    if (!open) return;
    const node = dialog.current;
    const target = initialFocus === 'cancel' ? node?.querySelector<HTMLElement>('[data-dialog-cancel]') : node?.querySelector<HTMLElement>('[data-autofocus],input:not([type=hidden]):not(:disabled),select,textarea');
    target?.focus();
  }, [open, initialFocus]);
  return <dialog ref={dialog} aria-labelledby={labelledBy} aria-describedby={describedBy} aria-busy={ariaBusy || undefined} data-danger={danger || undefined} {...handlers}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}
    className={clsx('fm-dialog', className)}>
    {children}
  </dialog>;
}

/** En modal med titel, en kort beskrivning, innehåll och åtgärderna i foten. */
export function Dialog({ open, title, description, children, footer, onClose, busy = false, size = 'md', ariaBusy, danger, initialFocus, closeLabel = 'Stäng' }: { open: boolean; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; onClose: () => void; busy?: boolean; size?: 'md' | 'lg' | 'xl'; ariaBusy?: boolean; danger?: boolean; initialFocus?: 'first' | 'cancel'; closeLabel?: string }) {
  const [id] = useState(() => 'dialog-' + (++sequence));
  return <DialogShell open={open} onClose={onClose} busy={busy} labelledBy={id + '-title'} describedBy={id + '-body'} ariaBusy={ariaBusy} danger={danger} initialFocus={initialFocus}
    className={size === 'md' ? undefined : size}>
    {open ? <div className="fm-dialog-frame">
      <div className="fm-dialog-head"><h2 id={id + '-title'} className="fm-dialog-title">{title}</h2>{description && <p className="fm-dialog-description">{description}</p>}</div>
      <div id={id + '-body'} className="fm-dialog-body">{children}</div>
      {footer && <div className="fm-dialog-foot">{footer}</div>}
      {/* Sist i tabbordningen, så att dialogen öppnar på sitt första fält eller sin första åtgärd, inte på stängknappen. */}
      <Button variant="ghost" size="icon-sm" aria-label={closeLabel} disabled={busy} onClick={onClose} className="fm-dialog-close"><X size={16} aria-hidden="true" /></Button>
    </div> : null}
  </DialogShell>;
}

export type ConfirmDialogProps = {
  open: boolean; title: string;
  /** En kort mening som säger konsekvensen. */
  description?: ReactNode;
  /** Konkreta konsekvenser, en rad var. */
  consequences?: ReactNode[];
  children?: ReactNode;
  /** En kontroll hos servern pågår i dialogen; bekräftelsen väntar. */
  checking?: boolean; checkingLabel?: string; error?: string;
  /** Den bekräftade åtgärden pågår; dialogen kan inte stängas. */
  busy?: boolean; busyLabel?: string;
  /** Utan etikett informerar dialogen bara och erbjuder avbryt. */
  confirmLabel?: string; confirmDisabled?: boolean; cancelLabel?: string;
  /** Destruktiv stil på huvudknappen. Standard på. */
  danger?: boolean;
  onConfirm: () => void; onCancel: () => void;
};
/**
 * Bekräftelse med konsekvensrader. En destruktiv dialog börjar på det säkra valet. En lång lista (Ta bort på ett material
 * som arton spelbord har) rullar inne i dialogen: titeln, ett fel och knapparna stannar i fönstret.
 */
export function ConfirmDialog({ open, title, description, consequences = [], children, checking = false, checkingLabel = 'Kontrollerar…', error = '', busy = false, busyLabel = 'Sparar…', confirmLabel, confirmDisabled = false, cancelLabel = 'Avbryt', danger = true, onConfirm, onCancel }: ConfirmDialogProps) {
  const [id] = useState(() => 'confirm-dialog-' + (++sequence));
  return <DialogShell open={open} onClose={onCancel} busy={busy} labelledBy={id + '-title'} describedBy={id + '-body'} ariaBusy={busy || checking} danger={danger} initialFocus="cancel">
    {open ? <div className="fm-confirm">
      <h2 id={id + '-title'} className="fm-dialog-title">{title}</h2>
      <div id={id + '-body'} className="fm-confirm-body">
        {checking ? <p role="status" className="fm-checking"><span className="fm-spinner" aria-hidden="true" />{checkingLabel}</p> : <>
          {description ? <p>{description}</p> : null}
          {consequences.length > 0 && <ul className="fm-consequences">{consequences.map((row, index) => <li key={index}>{row}</li>)}</ul>}
          {children}
        </>}
      </div>
      {/* Utanför den rullande delen: ett fel efter Bekräfta syns utan att man rullar till slutet av listan. */}
      {error ? <p role="alert" className="fm-error">{error}</p> : null}
      <div className="fm-confirm-actions">
        <Button data-dialog-cancel="" disabled={busy} onClick={onCancel}>{cancelLabel}</Button>
        {confirmLabel ? <Button variant={danger ? 'destructive' : 'primary'} disabled={busy || checking || confirmDisabled} onClick={onConfirm}>{busy ? busyLabel : confirmLabel}</Button> : null}
      </div>
    </div> : null}
  </DialogShell>;
}
