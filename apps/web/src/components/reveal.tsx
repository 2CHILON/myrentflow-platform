import type { ReactNode } from 'react';

/** Hides something rarely needed behind a line of text, such as a form that undoes a step. */
export function Reveal({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="print:hidden">
      <summary className="min-h-11 cursor-pointer py-2.5 text-brand underline underline-offset-4">
        {label}
      </summary>
      <div className="space-y-3 pt-2 pb-3">{children}</div>
    </details>
  );
}
