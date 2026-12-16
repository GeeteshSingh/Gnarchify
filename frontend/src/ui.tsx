import type { ReactNode } from 'react';

/** Shared page-heading primitive: the eyebrow → title → lead stack every route uses, so the
 * type hierarchy is identical across the public pages and the workspace. */
export function PageHeading({ eyebrow, title, lead }: { eyebrow?: string; title: string; lead?: string }) {
  return (
    <header className="page-heading">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 className="page-title">{title}</h1>
      {lead && <p className="lead muted">{lead}</p>}
    </header>
  );
}

/** Section heading inside a page, on the shared title-sm step. */
export function SectionHeading({ id, children }: { id?: string; children: ReactNode }) {
  return <h2 id={id} className="section-heading">{children}</h2>;
}

/** A small, non-blocking spinner sized to its control (1em square, inherits currentColor).
 * Render it only for a genuinely pending operation, and only once the deferral window in
 * `useDeferredFlag` has elapsed so a fast call never shows it. */
export function Spinner({ label }: { label?: string }) {
  return <span className="inline-spinner" role="status" aria-live="polite" aria-label={label ?? 'Working'}>
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle className="inline-spinner-track" cx="10" cy="10" r="8" /><circle className="inline-spinner-head" cx="10" cy="10" r="8" /></svg>
  </span>;
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';
export type ButtonSize = 'default' | 'small';

/** One button primitive. `primary` is reserved for the single strongest action on a screen and
 * always uses the LiveLens blue; `secondary` is the bordered default. */
export function Button({ variant = 'secondary', size = 'default', type = 'button', className, children, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  const cls = ['button', variant === 'primary' ? 'primary' : '', variant === 'ghost' ? 'ghost' : '', size === 'small' ? 'small-button' : '', className ?? ''].filter(Boolean).join(' ');
  return <button type={type} className={cls} {...rest}>{children}</button>;
}
