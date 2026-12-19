import type { ReactNode } from 'react';

/** Names with their values, one per line, such as on a receipt. Empty values are left out. */
export function Details({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="divide-y divide-line">
      {rows
        .filter(([, value]) => value !== null && value !== undefined)
        .map(([label, value], index) => (
          // Two deductions can have the same name, so the place in the list is the key.
          <div key={index} className="flex justify-between gap-4 py-2">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right tabular-nums wrap-anywhere">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
