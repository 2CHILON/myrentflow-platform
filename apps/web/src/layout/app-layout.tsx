import { NavLink, Outlet } from 'react-router';
import { roleNames } from '../lib/format';
import { useUnreadCount } from '../pages/notifications-page';
import { useWorkspace } from '../session/workspace';
import { Account, AccountMenu } from './account';
import { Logo } from './logo';
import { menuFor } from './menu';

/** The frame around every page: menu at the bottom on phones, at the side on wider screens. */
export function AppLayout() {
  const { current } = useWorkspace();
  const unread = useUnreadCount();

  return (
    <div className="min-h-dvh md:flex">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 md:hidden print:hidden">
        <Logo compact />
        <WorkspaceSwitcher />
        <AccountMenu />
      </header>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:overflow-y-auto md:w-64 md:shrink-0 md:border-t-0 md:border-r md:p-4 print:hidden">
        <div className="hidden space-y-4 pb-6 md:block">
          <Logo />
          <WorkspaceSwitcher />
        </div>
        <nav aria-label="Main">
          <ul className="flex md:flex-col md:gap-1">
            {menuFor(current?.role).map(({ to, label, icon: Icon, inMore, onlyOnPhones }) => (
              <li
                key={to}
                className={`flex-1 ${inMore ? 'hidden md:block' : ''} ${onlyOnPhones ? 'md:hidden' : ''}`}
              >
                <NavLink
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-14 flex-col items-center justify-center gap-1 text-xs md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-lg md:px-3 md:text-base ${
                      isActive
                        ? 'font-semibold text-brand md:bg-brand-soft'
                        : 'text-muted hover:text-ink'
                    }`
                  }
                >
                  <span className="relative">
                    <Icon aria-hidden className="size-5" />
                    {to === '/notifications' && unread > 0 && (
                      <span className="absolute -top-2 left-3 rounded-full bg-brand px-1.5 py-0.5 text-xs leading-none font-semibold text-white">
                        {unread > 99 ? '99+' : unread}
                        <span className="sr-only"> unread</span>
                      </span>
                    )}
                  </span>
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto hidden border-t border-line pt-4 md:block">
          <Account />
        </div>
      </div>

      <main className="mx-auto w-full max-w-5xl space-y-5 p-4 pb-24 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}

function WorkspaceSwitcher() {
  const { memberships, current, choose } = useWorkspace();
  if (!current) return null;
  const name = (m: typeof current) =>
    `${roleNames[m.role]}, ${m.organization.name ?? 'organization'}`;

  if (memberships.length === 1) return <p className="truncate text-sm">{name(current)}</p>;
  return (
    <select
      aria-label="Workspace"
      value={current.id}
      onChange={(event) => choose(event.target.value)}
      className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-2 text-base"
    >
      {memberships.map((membership) => (
        <option key={membership.id} value={membership.id}>
          {name(membership)}
        </option>
      ))}
    </select>
  );
}
