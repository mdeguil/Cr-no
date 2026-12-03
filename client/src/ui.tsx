import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ROLE_LABEL, STATUS_LABEL, type Role, type Status } from './api';

/* ---------- Boutons ---------- */

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-ink-2',
  secondary: 'border border-line bg-white text-ink hover:border-ink-2',
  danger: 'border border-no/40 bg-white text-no hover:bg-no-bg',
  ghost: 'text-ink-2 hover:text-ink hover:bg-line/50',
};

export function Button({ variant = 'primary', className = '', ...props }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-semibold transition-colors
        disabled:cursor-not-allowed disabled:opacity-45 ${VARIANT[variant]} ${className}`}
    />
  );
}

/* ---------- Étiquettes ---------- */

const STATUS_STYLE: Record<Status, string> = {
  pending: 'bg-wait-bg text-wait',
  confirmed: 'bg-ok-bg text-ok',
  rejected: 'bg-no-bg text-no',
  cancelled: 'bg-off-bg text-off',
};
const STATUS_DOT: Record<Status, string> = { pending: '◔', confirmed: '●', rejected: '✕', cancelled: '○' };

/** Le statut est toujours écrit : la couleur et le symbole ne font que le renforcer. */
export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${STATUS_STYLE[status]}`}>
      <span aria-hidden>{STATUS_DOT[status]}</span>{STATUS_LABEL[status]}
    </span>
  );
}

export function RoleTag({ role }: { role: Role }) {
  return <span className="rounded border border-line px-1.5 py-px text-[12px] font-semibold uppercase tracking-wide text-ink-2">{ROLE_LABEL[role]}</span>;
}

export function Initials({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const letters = name.replace(/\(.*\)/, '').split(/[\s.]+/).filter((w) => /^[A-ZÀ-Ý]/.test(w)).slice(-2).map((w) => w[0]).join('');
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-ink font-bold text-white ${size === 'lg' ? 'size-12 text-lg' : 'size-8 text-[13px]'}`}>
      {letters || '?'}
    </span>
  );
}

/* ---------- Mise en page ---------- */

export function PageTitle({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">{title}</h1>
        {hint && <p className="mt-1 text-[15px] text-ink-2">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-line bg-white ${className}`}>{children}</section>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-white/60 px-6 py-10 text-center">
      <p className="text-[17px] font-semibold">{title}</p>
      {children && <div className="mt-2 text-[15px] text-ink-2">{children}</div>}
    </div>
  );
}

/* ---------- Messages de retour (toasts) ---------- */

interface Toast { id: number; ok: boolean; text: string }
const ToastContext = createContext<(ok: boolean, text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const close = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((ok: boolean, text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, ok, text }]);
    // Une erreur reste plus longtemps : il faut le temps de la lire et de corriger.
    setTimeout(() => close(id), ok ? 4500 : 9000);
  }, [close]);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div aria-live="polite" className="fixed inset-x-3 bottom-3 z-50 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5">
        {toasts.map((t) => (
          <div key={t.id} role={t.ok ? 'status' : 'alert'}
            className={`flex w-full max-w-sm items-start gap-3 rounded-lg border bg-white px-4 py-3 text-[15px] shadow-lg sm:w-96
              ${t.ok ? 'border-ok/40' : 'border-no/50'}`}>
            <span aria-hidden className={`mt-0.5 font-bold ${t.ok ? 'text-ok' : 'text-no'}`}>{t.ok ? '✓' : '!'}</span>
            <p className="flex-1">{t.text}</p>
            <button onClick={() => close(t.id)} className="text-ink-2 hover:text-ink" aria-label="Fermer le message">✕</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------- Confirmation ---------- */

/** <dialog> natif : piège le focus, se ferme avec Échap, et rend le focus à l'élément d'origine. */
export function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel = 'Revenir', danger, onConfirm, onClose }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean;
  onConfirm: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(92vw,28rem)] rounded-xl border border-line p-0 text-ink">
      <div className="p-6">
        <h2 className="text-[20px] font-bold">{title}</h2>
        <div className="mt-3 text-[15px] text-ink-2">{children}</div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} autoFocus>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}
