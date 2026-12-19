import { LogOut } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button';
import { ErrorMessage } from '../components/feedback';
import { initials } from '../lib/format';
import { useSession } from '../session/session';
import { useWorkspace } from '../session/workspace';

function Initials() {
  const { user } = useWorkspace();
  return (
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-semibold text-white"
    >
      {initials(user.name)}
    </span>
  );
}

/** Who is signed in, with a link to the profile and the log out button. */
export function Account() {
  const { user } = useWorkspace();
  const { signOut } = useSession();
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const closeMenu = (event: MouseEvent<HTMLElement>) =>
    event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();

  return (
    <div className="space-y-2">
      <Link
        to="/settings"
        onClick={closeMenu}
        className="flex items-center gap-3 rounded-lg p-2 hover:bg-brand-soft"
      >
        <Initials />
        <span className="min-w-0">
          <span className="block truncate font-medium">{user.name}</span>
          <span className="block text-sm text-muted">Profile and settings</span>
        </span>
      </Link>
      {error && <ErrorMessage error={error} />}
      <Button
        variant="secondary"
        busy={busy}
        className="flex w-full items-center justify-center gap-2"
        onClick={() => {
          setBusy(true);
          signOut()
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        <LogOut aria-hidden className="size-5" />
        Log out
      </Button>
    </div>
  );
}

/**
 * The same behind a round button, for phones. `popover` is built into browsers:
 * it closes by itself on Escape or a tap next to it.
 */
export function AccountMenu() {
  return (
    <>
      <button
        type="button"
        popoverTarget="account-menu"
        aria-label="Your account"
        className="shrink-0 rounded-full"
      >
        <Initials />
      </button>
      <div
        id="account-menu"
        popover="auto"
        className="fixed inset-auto top-16 right-4 w-64 rounded-xl border border-line bg-surface p-3 text-ink shadow-lg"
      >
        <Account />
      </div>
    </>
  );
}
