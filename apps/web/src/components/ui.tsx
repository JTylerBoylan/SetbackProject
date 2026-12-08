import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-yellow-400 text-green-950 hover:bg-yellow-300 disabled:bg-yellow-400/40',
  secondary: 'bg-white/15 text-white hover:bg-white/25 disabled:bg-white/5 disabled:text-white/40',
  ghost: 'bg-transparent text-white/80 hover:bg-white/10',
  danger: 'bg-red-600 text-white hover:bg-red-500',
};

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`rounded-xl px-4 py-2.5 font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl bg-green-950/70 p-4 shadow-xl ring-1 ring-white/10 ${className}`}>
      {children}
    </div>
  );
}

/** Team colors: seats 0 & 2 are red, seats 1 & 3 are blue. */
/** Colours by team (with 3 players, by seat). */
export const TEAM_TEXT = ['text-red-300', 'text-sky-300', 'text-amber-300'] as const;
export const TEAM_BG = [
  'bg-red-500/25 ring-red-400/60',
  'bg-sky-500/25 ring-sky-400/60',
  'bg-amber-500/25 ring-amber-400/60',
] as const;

export function Dot({ on }: { on: boolean }) {
  return (
    <span
      className={`inline-block size-2 rounded-full ${on ? 'bg-green-400' : 'bg-slate-500'}`}
      title={on ? 'Connected' : 'Disconnected'}
    />
  );
}
