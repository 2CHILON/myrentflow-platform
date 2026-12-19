import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line">{children}</ul>;
}

interface LinkRowProps {
  to: string;
  title: ReactNode;
  below?: ReactNode;
  beside?: ReactNode;
}

/** One line of a list that opens a page: a title, something smaller below it, a value beside it. */
export function LinkRow({ to, title, below, beside }: LinkRowProps) {
  return (
    <li>
      <Link to={to} className="flex items-center justify-between gap-4 py-3 hover:text-brand">
        <span className="min-w-0">
          <span className="font-medium wrap-anywhere">{title}</span>
          {below && <span className="block text-sm text-muted">{below}</span>}
        </span>{' '}
        <span className="shrink-0 text-right tabular-nums">{beside}</span>
      </Link>
    </li>
  );
}
