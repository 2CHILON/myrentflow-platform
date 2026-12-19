import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';

const variants = {
  primary: 'bg-brand text-white hover:bg-brand-dark',
  secondary: 'border border-line bg-surface text-ink hover:bg-brand-soft',
  link: 'text-brand underline underline-offset-4 hover:text-brand-dark',
};

// At least 44 pixels high: easy to hit with a thumb.
const shape = (variant: keyof typeof variants) =>
  `${variant === 'link' ? '' : 'rounded-lg px-4 font-medium'} min-h-11 transition-colors ${variants[variant]}`;

/** Looks like a button, but goes to another page. */
export function ButtonLink({
  variant = 'primary',
  className = '',
  ...rest
}: LinkProps & { variant?: keyof typeof variants; className?: string }) {
  return (
    <Link
      className={`inline-flex items-center justify-center ${shape(variant)} ${className}`}
      {...rest}
    />
  );
}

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
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy}
      className={`${shape(variant)} disabled:opacity-60 ${className}`}
      {...rest}
    >
      {busy ? 'Please wait…' : children}
    </button>
  );
}
