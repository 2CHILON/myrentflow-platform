import type { ButtonHTMLAttributes } from 'react';

const variants = {
  primary: 'bg-brand text-white hover:bg-brand-dark',
  secondary: 'border border-line bg-surface text-ink hover:bg-brand-soft',
  link: 'text-brand underline underline-offset-4 hover:text-brand-dark',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof variants;
  /** While true the button cannot be pressed again, so nothing is sent twice. */
  busy?: boolean;
}

export function Button({
  variant = 'primary',
  busy = false,
  className = '',
  type = 'button',
  disabled,
  children,
  ...rest
}: Props) {
  // At least 44 pixels high: easy to hit with a thumb.
  const size = variant === 'link' ? 'min-h-11' : 'min-h-11 rounded-lg px-4 font-medium';
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy}
      className={`${size} transition-colors disabled:opacity-60 ${variants[variant]} ${className}`}
      {...rest}
    >
      {busy ? 'Please wait…' : children}
    </button>
  );
}
