import type { ReactNode } from 'react';
import { Logo } from '../../layout/logo';

/** The frame around every page before signing in. */
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-4">
      <div className="flex justify-center">
        <Logo />
      </div>
      <div className="space-y-4 rounded-xl border border-line bg-surface p-5 sm:p-8">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}
