import type { ReactNode } from 'react';
import { ApiError } from '../api/client';
import { Button } from './button';

export function Loading() {
  return (
    <p role="status" className="p-8 text-center text-muted">
      Loading…
    </p>
  );
}

const tones = {
  info: 'bg-brand-soft text-brand',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
};

export function Alert({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`rounded-lg p-3 ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function ErrorMessage({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="space-y-3">
      <Alert tone="bad">
        {error instanceof ApiError && error.status === 404
          ? 'We could not find this. If you have more than one workspace, try the other one.'
          : error.message}
      </Alert>
      {retry && (
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}
