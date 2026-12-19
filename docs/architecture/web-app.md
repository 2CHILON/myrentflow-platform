# Web app

`apps/web` is a React app that runs in the browser and talks to the API. It holds no secrets and makes no access decisions: hiding a button is a convenience, and the API checks every request.

| Folder in `apps/web/src` | Contents |
| --- | --- |
| `api/` | the only code that calls the API, and the shapes of its answers |
| `session/` | who is signed in, and the chosen workspace |
| `layout/` | the frame around pages, and the menu |
| `pages/` | one file per page |
| `components/` | buttons, fields, cards and messages |
| `index.css` | all colours, as names such as `brand` and `muted` |

## Staying signed in

The login follows [ADR-0005](adr/0005-session-tokens.md):

- The **access token** is kept in memory only, so a script injected into the page cannot find it in the browser's storage. A reload loses it.
- The **refresh token** is in a cookie that scripts cannot read. At the start, and when the access token has expired, the app trades it for a new one.

Each refresh token works once, and the API treats a second use as theft and ends the session. So requests that fail at the same time share one refresh, and a [browser lock](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) makes other tabs wait for their turn.

## Workspaces

A workspace is one membership: a role in one organization. With one, the app opens it directly; with several, the person chooses and can switch in the menu. The choice goes to the API with every request as `X-Membership-Id`. Cached data is kept per workspace and cleared on switching, so nothing from one organization shows up in another.

Someone without a membership sees their open invitations, or can create an organization.

## Design

Phone first: pages are made for a small screen and get wider layouts from 768 pixels, where the menu moves from the bottom to the side. Text in fields is at least 16 pixels, and buttons are at least 44 pixels high.
